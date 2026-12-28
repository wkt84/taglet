import assert from 'node:assert/strict'
import test from 'node:test'
import {
  arcText, directionProblems, orientationLabels, patientPositionProblem, patientToBev, possibleOxrayNotice, roomCamera, roomScene, signedAngle, sourceArc,
} from '../src/data/beamDirection.ts'
import { apply, visibleFaces } from '../src/data/scene3d.ts'

const angle = (value) => ({ value, inherited: false, unreadable: false })
const unreadable = { value: null, inherited: false, unreadable: true }

function controlPoint({ gantry = 0, couch = 0, collimator = 0, direction = null, ...others } = {}) {
  return {
    control_point_index: 0,
    gantry_angle: angle(gantry), couch_angle: angle(couch), collimator_angle: angle(collimator),
    gantry_rotation_direction: angle(direction),
    table_top_eccentric_angle: angle(null), table_top_pitch_angle: angle(null), table_top_roll_angle: angle(null),
    gantry_pitch_angle: angle(null), gimbal_pan_angle: angle(null), gimbal_tilt_angle: angle(null),
    devices: [{ device_type: 'X', positions: [-100, 100] }, { device_type: 'Y', positions: [-50, 50] }],
    ...others,
  }
}
const beam = (points, others = {}) => ({
  beam_index: 0, patient_position: 'HFS', source_axis_distance: angle(1000), has_gimbal: false, devices: [],
  control_points: points.map(controlPoint), ...others,
})
const labels = (point, others) => {
  const plan = beam([point], others)
  const { top, right, bottom, left } = orientationLabels(patientToBev(plan, plan.control_points[0]))
  return [top, right, bottom, left].join('')
}
const near = (actual, expected, tolerance = 1e-9) => actual.forEach((value, index) => (
  assert.ok(Math.abs(value - expected[index]) <= tolerance, `${actual} is not ${expected}`)
))

test('the edges of the BEV are the patient directions seen from the source', () => {
  // Top, right, bottom, left.
  assert.equal(labels({ gantry: 0 }), 'HLFR')
  assert.equal(labels({ gantry: 90 }), 'HPFA')
  assert.equal(labels({ gantry: 180 }), 'HRFL')
  assert.equal(labels({ gantry: 270 }), 'HAFP')
  assert.equal(labels({ gantry: 0 }, { patient_position: 'HFP' }), 'HRFL')
  assert.equal(labels({ gantry: 0 }, { patient_position: 'FFS' }), 'FRHL')
  assert.equal(labels({ gantry: 0 }, { patient_position: 'FFP' }), 'FLHR')
  // The couch turns counterclockwise seen from above: the head moves to the left of the view.
  assert.equal(labels({ gantry: 0, couch: 90 }), 'LFRH')
  assert.equal(labels({ gantry: 0, couch: 270 }), 'RHLF')
})

test('the patient is not oriented without a supported position', () => {
  for (const patient_position of [null, undefined, '', 'HFDL']) {
    const plan = beam([{}], { patient_position })
    assert.equal(patientToBev(plan, plan.control_points[0]), undefined)
    assert.ok(patientPositionProblem(plan))
    const names = roomScene(plan, plan.control_points[0]).parts.map((part) => part.name)
    assert.ok(!names.includes('patient') && names.includes('couch'))
  }
  assert.equal(patientPositionProblem(beam([{}])), undefined)
})

test('angles that are missing, unreadable or not supported are reported, not taken as 0', () => {
  const problems = (point, others) => {
    const plan = beam([point], others)
    return directionProblems(plan, plan.control_points[0])
  }
  assert.deepEqual(problems({}), [])
  assert.deepEqual(problems({ gantry: null }), ['Gantry Angle is missing'])
  assert.deepEqual(problems({ couch_angle: unreadable }), ['Patient Support Angle cannot be read'])
  assert.deepEqual(problems({ gimbal_pan_angle: angle(1) }, { has_gimbal: true }), ['Gimbal Tilt Angle is missing'])
  assert.deepEqual(problems({ couch: null, gimbal_pan_angle: angle(0), gimbal_tilt_angle: angle(0) }, { has_gimbal: true }), ['Ring Angle (Patient Support Angle) is missing'])
  assert.deepEqual(problems({ table_top_pitch_angle: angle(360), gantry_pitch_angle: angle(0) }), [])
  assert.equal(problems({ table_top_pitch_angle: angle(1) }).length, 1)
  assert.equal(problems({ table_top_roll_angle: unreadable }).length, 1)
  assert.deepEqual(problems({ gimbal_pan_angle: angle(357), gimbal_tilt_angle: angle(3) }), [])
  assert.deepEqual(problems({ gimbal_pan_angle: angle(356) }), ['Gimbal Pan Angle is outside ±3° (356°)'])
  assert.deepEqual(problems({ gimbal_tilt_angle: unreadable }), ['Gimbal Tilt Angle cannot be read'])
})

test('the beam in the room follows the gantry, and its field the collimator', () => {
  const scene = (point, others) => {
    const plan = beam([point], others)
    return roomScene(plan, plan.control_points[0])
  }
  near(scene({ gantry: 0 }).axis[0], [0, 0, 0.55])
  near(scene({ gantry: 90, couch: 30 }).axis[0], [0.55, 0, 0])
  near(scene({ gantry: 270 }).axis[1], [0, 0, 0])
  const { near: head, far } = scene({ gantry: 0 }).field
  near(far[2], [0.1, 0.05, 0])
  near(head[2], [0.045, 0.0225, 0.55])
  near(scene({ gantry: 0, collimator: 90 }).field.far[2], [-0.05, 0.1, 0])
  assert.equal(scene({ collimator: null }).field, undefined)
  assert.equal(scene({}, { source_axis_distance: angle(null) }).field, undefined)
})

test('the gimbal moves the beam away from the isocenter', () => {
  const end = (point) => {
    const plan = beam([{ gimbal_pan_angle: angle(0), gimbal_tilt_angle: angle(0), ...point }], { has_gimbal: true })
    return roomScene(plan, plan.control_points[0]).axis[1]
  }
  // 960 mm x sin 3 degrees; to the left of a supine patient (+X), and to the feet (-Y).
  near(end({ gimbal_pan_angle: angle(3) }), [0.0502, 0, 0.0013], 1e-4)
  near(end({ gimbal_pan_angle: angle(357) }), [-0.0502, 0, 0.0013], 1e-4)
  near(end({ gimbal_tilt_angle: angle(3) }), [0, -0.0502, 0.0013], 1e-4)
  // At gantry 90 a positive pan points to the floor.
  near(end({ gantry: 90, gimbal_pan_angle: angle(3) }), [0.0013, 0, -0.0502], 1e-4)
})

test('the ring of OXRAY turns against the couch angle, which leaves the couch in place', () => {
  const plan = beam([{ gantry: 90, couch: 20, gimbal_pan_angle: angle(0), gimbal_tilt_angle: angle(0) }], { has_gimbal: true })
  const scene = roomScene(plan, plan.control_points[0])
  // The head is on the left and foot side of a supine patient.
  const turn = (20 * Math.PI) / 180
  near(scene.axis[0], [0.55 * Math.cos(turn), -0.55 * Math.sin(turn), 0])
  assert.ok(scene.parts.some((part) => part.name === 'ring') && !scene.parts.some((part) => part.name === 'stand'))
  near(scene.parts.find((part) => part.name === 'couch').place.rotation, [1, 0, 0, 0, 1, 0, 0, 0, 1])
  // The BEV is the same as with a couch turned by the angle.
  assert.deepEqual(
    patientToBev(plan, plan.control_points[0]),
    patientToBev({ ...plan, has_gimbal: false }, plan.control_points[0]),
  )
})

test('arcs go the way of the rotation direction', () => {
  const middle = (points, others) => {
    const { path } = sourceArc(beam(points, others))
    return path[Math.floor(path.length / 2)]
  }
  // From below over the top, and the other way round over the floor.
  assert.ok(middle([{ gantry: 181, direction: 'CW' }, { gantry: 179, direction: 'NONE' }])[2] > 1)
  assert.ok(middle([{ gantry: 10, direction: 'CW' }, { gantry: 350 }])[2] < -1)
  assert.ok(middle([{ gantry: 10, direction: 'CC' }, { gantry: 350 }])[2] > 1)
  assert.deepEqual(sourceArc(beam([{ gantry: 10 }, { gantry: 10 }])), {})
  // The same angle again is a full turn, unless the direction is NONE.
  for (const [direction, x] of [['CW', 1.05], ['CC', -1.05]]) {
    const { path } = sourceArc(beam([{ gantry: 0, direction }, { gantry: 0, direction: 'NONE' }]))
    near(path[(path.length - 1) / 4], [x, 0, 0])
    near(path[(path.length - 1) / 2], [0, 0, -1.05])
    near(path[path.length - 1], path[0])
  }
  assert.deepEqual(sourceArc(beam([{ gantry: 0, direction: 'NONE' }, { gantry: 0 }])), {})
  assert.deepEqual(sourceArc(beam([{ gantry: 10 }, { gantry: 200 }])), { problem: 'Arc not shown: Gantry Rotation Direction is missing' })
  assert.deepEqual(sourceArc(beam([{ gantry: 10, direction: 'CW' }, { gantry: null }])), {})
  // The couch turns under the arc, but the ring takes the source with it.
  assert.deepEqual(sourceArc(beam([{ couch: 0 }, { couch: 40 }])), {})
  const ring = sourceArc(beam([{ gantry: 90, couch: 350 }, { gantry: 90, couch: 10 }], { has_gimbal: true })).path
  assert.ok(ring[0][1] > 0.2 && ring[ring.length - 1][1] < -0.2)
  assert.ok(ring.every(([x]) => x > 1.2))
})

test('the text of an arc gives its ends and directions', () => {
  assert.equal(arcText(beam([{ gantry: 181, direction: 'CW' }, { gantry: 0, direction: 'CW' }, { gantry: 179, direction: 'NONE' }])), '181° → 179° CW')
  assert.equal(arcText(beam([{ gantry: 0, direction: 'CW' }, { gantry: 90, direction: 'CC' }, { gantry: 0 }])), '0° → 0° CW/CC')
  assert.equal(arcText(beam([{ gantry: 10 }, { gantry: 20 }])), '10° → 20°')
  assert.equal(arcText(beam([{ gantry: 10 }, { gantry: 10 }])), undefined)
  assert.equal(arcText(beam([{ gantry: 0, direction: 'CW' }, { gantry: 0, direction: 'NONE' }])), '0° → 0° CW')
  assert.equal(arcText(beam([{ gantry: 0, direction: 'NONE' }, { gantry: 0 }])), undefined)
})

test('signed angles', () => {
  assert.deepEqual([0, 357, 2.5, 357.62, 360, 180].map(signedAngle), [0, -3, 2.5, -2.38, 0, -180])
})

test('the camera starts at the foot end of the couch, and faces come from back to front', () => {
  // Right, up, towards the viewer.
  near(apply(roomCamera({ yaw: 0, pitch: 0 }), [1, 2, 3]), [1, 3, -2])
  near(apply(roomCamera({ yaw: 0, pitch: 90 }), [1, 2, 3]), [1, 2, 3])
  const box = (name, y) => ({ kind: 'box', name, color: '#ffffff', min: [0, y, 0], max: [1, y + 1, 1] })
  const faces = visibleFaces([box('front', 0), box('back', 5)], roomCamera({ yaw: 0, pitch: 0 }))
  assert.deepEqual(faces.map((face) => face.name), ['back', 'front'])
})

test('a machine named OXRAY without gimbal angles gets a notice, but stays a conventional linac', () => {
  const named = (machine_name, has_gimbal = false) => beam([{ couch: 20 }], { machine_name, has_gimbal })
  assert.match(possibleOxrayNotice(named('OXRAY'), true), /machine name: OXRAY.*Drawn as a conventional linac/)
  // Without a figure, nothing is said about how it is drawn.
  assert.match(possibleOxrayNotice(named('OXRAY'), false), /machine name: OXRAY.*no gimbal angles\.$/)
  assert.ok(possibleOxrayNotice(named('Room2_oxray'), true))
  assert.equal(possibleOxrayNotice(named('OXRAY', true), true), undefined)
  assert.equal(possibleOxrayNotice(named('LINAC'), true), undefined)
  assert.equal(possibleOxrayNotice(named(null), true), undefined)
  const plan = named('OXRAY')
  const names = roomScene(plan, plan.control_points[0]).parts.map((part) => part.name)
  assert.ok(names.includes('stand') && !names.includes('ring'))
})
