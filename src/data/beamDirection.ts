// The direction of a beam, in the coordinate systems of IEC 61217:
// - fixed (the room): origin at the isocenter, +X to the right when facing the gantry from the
//   foot end of the couch, +Y to the gantry, +Z up
// - gantry: turned around fixed Y by the gantry angle, with the source at +Z
// - head: turned by the gimbal of OXRAY, otherwise the same as the gantry
// All rotations are right-handed. Lengths in the room are relative to the source-axis distance.

import { fieldBounds } from './bevGeometry.ts'
import {
  MANNEQUIN,
  add,
  apply,
  multiply,
  partsExtent,
  rotationX,
  rotationY,
  rotationZ,
  scale,
  transpose,
} from './scene3d.ts'
import type { Mat3, Part, Placement, Vec3 } from './scene3d.ts'
import type { RtPlanBeam, RtPlanControlPoint, RtPlanNumber } from '../types/dicom'

const IDENTITY: Mat3 = [1, 0, 0, 0, 1, 0, 0, 0, 1]

/** DICOM patient coordinates (+x left, +y back, +z head) to the couch, by Patient Position. */
const PATIENT_TO_COUCH: Record<string, Mat3 | undefined> = {
  HFS: [1, 0, 0, 0, 0, 1, 0, -1, 0],
  HFP: [-1, 0, 0, 0, 0, 1, 0, 1, 0],
  FFS: [-1, 0, 0, 0, 0, -1, 0, -1, 0],
  FFP: [1, 0, 0, 0, 0, -1, 0, 1, 0],
}

// The gimbal of OXRAY turns the head by up to 3 degrees around a point 960 mm from the
// isocenter, which moves the beam by about 50 mm there.
const GIMBAL_MAX_ANGLE = 3
const GIMBAL_PIVOT: Vec3 = [0, 0, 0.96]

/** An angle within -180 to 180 degrees: small negative angles are stored as e.g. 357. */
export function signedAngle(angle: number) {
  const signed = ((((angle + 180) % 360) + 360) % 360) - 180
  return Number(signed.toFixed(4))
}

function numberProblem(name: string, number: RtPlanNumber, required: boolean) {
  if (number.unreadable) return `${name} cannot be read`
  return required && typeof number.value !== 'number' ? `${name} is missing` : undefined
}

/** Why the direction of the beam at a control point cannot be shown. Nothing is assumed to be 0. */
export function directionProblems(beam: RtPlanBeam, controlPoint: RtPlanControlPoint): string[] {
  const problems = [
    numberProblem('Gantry Angle', controlPoint.gantry_angle, true),
    numberProblem(beam.has_gimbal ? 'Ring Angle (Patient Support Angle)' : 'Patient Support Angle', controlPoint.couch_angle, true),
  ]
  const unsupported: [string, RtPlanNumber][] = [
    ['Table Top Eccentric Angle', controlPoint.table_top_eccentric_angle],
    ['Table Top Pitch Angle', controlPoint.table_top_pitch_angle],
    ['Table Top Roll Angle', controlPoint.table_top_roll_angle],
    ['Gantry Pitch Angle', controlPoint.gantry_pitch_angle],
  ]
  for (const [name, number] of unsupported) {
    problems.push(numberProblem(name, number, false)
      ?? (signedAngle(number.value ?? 0) !== 0 ? `${name} other than 0 is not supported (${number.value}°)` : undefined))
  }
  const gimbal: [string, RtPlanNumber][] = [
    ['Gimbal Pan Angle', controlPoint.gimbal_pan_angle],
    ['Gimbal Tilt Angle', controlPoint.gimbal_tilt_angle],
  ]
  for (const [name, number] of gimbal) {
    problems.push(numberProblem(name, number, false)
      ?? (Math.abs(signedAngle(number.value ?? 0)) > GIMBAL_MAX_ANGLE
        ? `${name} is outside ±${GIMBAL_MAX_ANGLE}° (${number.value}°)` : undefined))
  }
  return problems.filter((problem) => problem !== undefined)
}

export function patientPositionProblem(beam: RtPlanBeam) {
  if (!beam.patient_position) return 'Patient Position is missing'
  return PATIENT_TO_COUCH[beam.patient_position] ? undefined : `Patient Position ${beam.patient_position} is not supported`
}

/** Head to gantry. A positive pan moves the beam to +X of the gantry, a positive tilt to -Y. */
function gimbalRotation(controlPoint: RtPlanControlPoint): Mat3 {
  return multiply(
    rotationY(-(controlPoint.gimbal_pan_angle.value ?? 0)),
    rotationX(-(controlPoint.gimbal_tilt_angle.value ?? 0)),
  )
}

/**
 * DICOM patient coordinates to the BEV as seen from the source (right, up, towards the
 * source), or undefined if the plan does not give the direction or the patient position.
 */
export function patientToBev(beam: RtPlanBeam, controlPoint: RtPlanControlPoint): Mat3 | undefined {
  const patientToCouch = PATIENT_TO_COUCH[beam.patient_position ?? '']
  if (!patientToCouch || directionProblems(beam, controlPoint).length > 0) return undefined
  const headToFixed = multiply(rotationY(controlPoint.gantry_angle.value!), gimbalRotation(controlPoint))
  return multiply(transpose(headToFixed), multiply(rotationZ(controlPoint.couch_angle.value!), patientToCouch))
}

const PATIENT_AXES = [['R', 'L'], ['A', 'P'], ['F', 'H']]

/** The patient direction closest to each edge of the BEV. */
export function orientationLabels(patientToView: Mat3) {
  const right = patientToView.slice(0, 3)
  const up = patientToView.slice(3, 6)
  const closest = (direction: number[], other = -1) => [0, 1, 2]
    .filter((axis) => axis !== other)
    .reduce((best, axis) => (Math.abs(direction[axis]) > Math.abs(direction[best]) + 1e-9 ? axis : best))
  let rightAxis = closest(right)
  let upAxis = closest(up)
  // Both edges can be closest to the same axis when the view is oblique.
  if (rightAxis === upAxis) {
    if (Math.abs(right[rightAxis]) >= Math.abs(up[upAxis])) upAxis = closest(up, rightAxis)
    else rightAxis = closest(right, upAxis)
  }
  const label = (value: number, axis: number) => PATIENT_AXES[axis][value >= 0 ? 1 : 0]
  return {
    right: label(right[rightAxis], rightAxis),
    left: label(-right[rightAxis], rightAxis),
    top: label(up[upAxis], upAxis),
    bottom: label(-up[upAxis], upAxis),
  }
}

type Step = { gantry: number; ring: number }

/** The gantry (and ring) angles that a beam goes through, or why they are not known. */
function gantrySteps(beam: RtPlanBeam): { steps: Step[]; directions: Set<string> } | { problem: string } | undefined {
  const steps: Step[] = []
  const directions = new Set<string>()
  let previous: RtPlanControlPoint | undefined
  for (const controlPoint of beam.control_points) {
    const gantry = controlPoint.gantry_angle.value
    const couch = controlPoint.couch_angle.value
    if (typeof gantry !== 'number' || typeof couch !== 'number') return undefined
    const ring = beam.has_gimbal ? -couch : 0
    if (!previous) {
      steps.push({ gantry, ring })
      previous = controlPoint
      continue
    }
    const last = steps[steps.length - 1]
    const clockwise = (((gantry - last.gantry) % 360) + 360) % 360
    let turn = 0
    if (clockwise > 1e-6 && clockwise < 360 - 1e-6) {
      const direction = previous.gantry_rotation_direction
      if (direction === 'CW') turn = clockwise
      else if (direction === 'CC') turn = clockwise - 360
      else return { problem: 'Gantry Rotation Direction is missing' }
      directions.add(direction)
    }
    // The ring only turns by up to 60 degrees to each side, so it takes the shorter way.
    const ringTurn = signedAngle(ring - last.ring)
    const count = Math.max(1, Math.ceil(Math.max(Math.abs(turn), Math.abs(ringTurn)) / 3))
    for (let index = 1; index <= count; index += 1) {
      steps.push({ gantry: last.gantry + (turn * index) / count, ring: last.ring + (ringTurn * index) / count })
    }
    previous = controlPoint
  }
  return { steps, directions }
}

const ARC_RADIUS = 1.05
const RING_ARC_RADIUS = 1.25

/** The way of the source around the isocenter in the room, for beams that move. */
export function sourceArc(beam: RtPlanBeam): { path?: Vec3[]; problem?: string } {
  const result = gantrySteps(beam)
  if (!result) return {}
  if ('problem' in result) return { problem: `Arc not shown: ${result.problem}` }
  const { steps } = result
  const moves = steps.some((step) => Math.abs(step.gantry - steps[0].gantry) > 1e-6 || Math.abs(step.ring - steps[0].ring) > 1e-6)
  if (!moves) return {}
  const radius = beam.has_gimbal ? RING_ARC_RADIUS : ARC_RADIUS
  return {
    path: steps.map((step) => apply(multiply(rotationZ(step.ring), rotationY(step.gantry)), [0, 0, radius])),
  }
}

/** The gantry angles of an arc, e.g. "181° → 179° CW". */
export function arcText(beam: RtPlanBeam) {
  const angles = beam.control_points.map((controlPoint) => controlPoint.gantry_angle.value)
  if (angles.some((angle) => typeof angle !== 'number') || new Set(angles).size < 2) return undefined
  const result = gantrySteps(beam)
  const directions = result && 'directions' in result ? [...result.directions] : []
  return `${angles[0]}° → ${angles[angles.length - 1]}°${directions.length > 0 ? ` ${directions.join('/')}` : ''}`
}

const box = (name: string, color: string, min: Vec3, max: Vec3, place?: Placement): Part => (
  { kind: 'box', name, color, min, max, place }
)

const HEAD_FRONT = 0.55
const COUCH_TOP = -0.19
const COUCH_FOOT_END = -2
const COUCH_HEAD_END = 0.6
const COUCH_PIECES = 13
const RING_PIECES = 24
const RING_INNER = 1
const RING_OUTER = 1.15

function ringParts(ring: Mat3): Part[] {
  const half = RING_OUTER * Math.tan(Math.PI / RING_PIECES)
  return [
    ...Array.from({ length: RING_PIECES }, (_, index) => box(
      'ring', '#b0bec5', [-half, -0.22, RING_INNER], [half, 0.22, RING_OUTER],
      { rotation: multiply(ring, rotationY((360 * index) / RING_PIECES)) },
    )),
    box('ring-base', '#90a4ae', [-0.45, -0.3, -1.25], [0.45, 0.3, -RING_OUTER], { rotation: ring }),
  ]
}

/** The mannequin on the couch: its chest at the isocenter, unless it would not fit on the couch. */
function patientParts(patientToCouch: Mat3, couch: Mat3): Part[] {
  const toCouch = scale(patientToCouch, 1.7)
  const chest = apply(toCouch, [0, 0, 0.15])
  const extent = partsExtent(MANNEQUIN, toCouch)
  let along = -chest[1]
  if (extent.max[1] + along > COUCH_HEAD_END - 0.03) along = COUCH_HEAD_END - 0.03 - extent.max[1]
  else if (extent.min[1] + along < COUCH_FOOT_END + 0.03) along = COUCH_FOOT_END + 0.03 - extent.min[1]
  const place: Placement = {
    rotation: multiply(couch, toCouch),
    offset: apply(couch, [-chest[0], along, COUCH_TOP - extent.min[2]]),
  }
  return MANNEQUIN.map((part) => ({ ...part, name: 'patient', place }))
}

export type RoomScene = {
  parts: Part[]
  /** The central axis, from the head to the plane of the isocenter. */
  axis: [Vec3, Vec3]
  /** The corners of the field at the head and in the plane of the isocenter. */
  field?: { near: Vec3[]; far: Vec3[] }
}

/** The treatment room at a control point. Only for control points without directionProblems. */
export function roomScene(beam: RtPlanBeam, controlPoint: RtPlanControlPoint): RoomScene {
  const couchAngle = controlPoint.couch_angle.value!
  // Turning the ring by an angle is the same geometry as turning the couch the other way.
  const ring = beam.has_gimbal ? rotationZ(-couchAngle) : IDENTITY
  const couch = beam.has_gimbal ? IDENTITY : rotationZ(couchAngle)
  const gantry = multiply(ring, rotationY(controlPoint.gantry_angle.value!))
  const gimbal = gimbalRotation(controlPoint)
  const swing = apply(gimbal, GIMBAL_PIVOT)
  const head: Placement = {
    rotation: multiply(gantry, gimbal),
    offset: apply(gantry, [GIMBAL_PIVOT[0] - swing[0], GIMBAL_PIVOT[1] - swing[1], GIMBAL_PIVOT[2] - swing[2]]),
  }
  const headPoint = (point: Vec3) => add(apply(head.rotation, point), head.offset!)
  const patientToCouch = PATIENT_TO_COUCH[beam.patient_position ?? '']

  const parts: Part[] = [
    ...(beam.has_gimbal ? [
      ...ringParts(ring),
      box('head', '#ffd54f', [-0.2, -0.2, HEAD_FRONT], [0.2, 0.2, RING_INNER], head),
    ] : [
      box('stand', '#b0bec5', [-0.55, 1.05, -1.25], [0.55, 1.35, 0.55]),
      box('arm', '#90a4ae', [-0.16, 0.2, 0.7], [0.16, 1.05, 0.95], { rotation: gantry }),
      box('head', '#ffd54f', [-0.2, -0.2, HEAD_FRONT], [0.2, 0.2, 0.95], head),
    ]),
    // In pieces, so that sorting the faces by depth puts the couch behind the patient.
    ...Array.from({ length: COUCH_PIECES }, (_, index) => {
      const length = (COUCH_HEAD_END - COUCH_FOOT_END) / COUCH_PIECES
      const start = COUCH_FOOT_END + index * length
      return box('couch', '#546e7a', [-0.27, start, COUCH_TOP - 0.05], [0.27, start + length, COUCH_TOP], { rotation: couch })
    }),
    box('couch', '#455a64', [-0.18, -1.5, -1.25], [0.18, -1, COUCH_TOP - 0.05], { rotation: couch }),
    ...(patientToCouch ? patientParts(patientToCouch, couch) : []),
  ]

  const collimatorAngle = controlPoint.collimator_angle.value
  const distance = beam.source_axis_distance.value
  const bounds = fieldBounds(beam, controlPoint)
  let field: RoomScene['field']
  if (bounds && typeof collimatorAngle === 'number' && distance && distance > 0) {
    const collimator = rotationZ(collimatorAngle)
    const corners = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([x, y]) => (
      apply(collimator, [bounds.x[x] / distance, bounds.y[y] / distance, 0])
    ))
    field = {
      near: corners.map(([x, y]) => headPoint([x * (1 - HEAD_FRONT), y * (1 - HEAD_FRONT), HEAD_FRONT])),
      far: corners.map(headPoint),
    }
  }
  return { parts, axis: [headPoint([0, 0, HEAD_FRONT]), headPoint([0, 0, 0])], field }
}

/** A camera on the room: from the foot end of the couch, turned around the vertical axis, then tilted down. */
export function roomCamera({ yaw, pitch }: { yaw: number; pitch: number }): Mat3 {
  return multiply(rotationX(pitch), multiply([1, 0, 0, 0, 0, 1, 0, -1, 0], rotationZ(yaw)))
}
