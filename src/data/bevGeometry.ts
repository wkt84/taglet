import type {
  RtPlanBeam,
  RtPlanBeamLimitingDeviceDefinition,
  RtPlanBeamLimitingDevicePosition,
  RtPlanControlPoint,
} from '../types/dicom'

function beamReach(beam: RtPlanBeam) {
  let reach = 0
  for (const controlPoint of beam.control_points) {
    for (const device of controlPoint.devices) {
      for (const position of device.positions) {
        reach = Math.max(reach, Math.abs(position))
      }
    }
  }
  for (const device of beam.devices) {
    for (const boundary of device.leaf_position_boundaries) {
      reach = Math.max(reach, Math.abs(boundary))
    }
  }
  return reach
}

/**
 * Half width (mm) of the area shown at 100%. It covers every beam of the plan, so that
 * the same zoom means the same physical scale for all of them.
 */
export function planExtent(beams: RtPlanBeam[]) {
  const reach = beams.reduce((max, beam) => Math.max(max, beamReach(beam)), 100)
  return Math.ceil(reach / 50) * 50
}

/** The two jaw positions of an axis in ascending order, or undefined if the plan does not give them. */
export function jawPositions(controlPoint: RtPlanControlPoint, axis: 'X' | 'Y'): [number, number] | undefined {
  const names = [`ASYM${axis}`, axis]
  const device = controlPoint.devices.find((item) => names.includes(item.device_type.toUpperCase()))
  if (device?.positions.length !== 2) return undefined
  const [first, second] = device.positions
  return [Math.min(first, second), Math.max(first, second)]
}

/**
 * The boundaries of each leaf pair, or undefined if the plan does not give them or its numbers
 * of leaf pairs, positions and boundaries do not agree. They are never estimated: guessed leaves would look like the real aperture.
 */
export function leafPairBoundaries(
  definition: RtPlanBeamLimitingDeviceDefinition | undefined,
  device: RtPlanBeamLimitingDevicePosition,
): [number, number][] | undefined {
  const pairCount = device.positions.length / 2
  const boundaries = definition?.leaf_position_boundaries ?? []
  if (pairCount === 0 || !Number.isInteger(pairCount) || boundaries.length !== pairCount + 1) return undefined
  if (typeof definition?.number_of_pairs === 'number' && definition.number_of_pairs !== pairCount) return undefined
  return Array.from({ length: pairCount }, (_, index) => [boundaries[index], boundaries[index + 1]])
}

/** The axis along which the leaves of an MLC move, or undefined for other devices. */
export function mlcAxis(deviceType: string): 'X' | 'Y' | undefined {
  return /^MLC([XY])/.exec(deviceType.toUpperCase())?.[1] as 'X' | 'Y' | undefined
}

export function findDeviceDefinition(beam: RtPlanBeam, deviceType: string) {
  const normalized = deviceType.toUpperCase()
  return beam.devices.find((device) => device.device_type.toUpperCase() === normalized)
    ?? beam.devices.find((device) => normalized.startsWith(device.device_type.toUpperCase()))
}

export type FieldBounds = { x: [number, number]; y: [number, number] }

// Leaf pairs closer than this (mm) are closed: machines keep a small gap between closed leaves.
const CLOSED_LEAF_GAP = 1

function overlap(a: [number, number], b: [number, number]): [number, number] {
  return [Math.max(a[0], b[0]), Math.min(a[1], b[1])]
}

/**
 * The rectangle around the opening of the jaws and all MLC layers, in the plane of the
 * isocenter, or undefined if it is closed or the plan does not say where it ends.
 */
export function fieldBounds(beam: RtPlanBeam, controlPoint: RtPlanControlPoint): FieldBounds | undefined {
  const open: [number, number] = [-Infinity, Infinity]
  const jaws = { x: jawPositions(controlPoint, 'X') ?? open, y: jawPositions(controlPoint, 'Y') ?? open }
  let bounds: FieldBounds = jaws
  for (const device of controlPoint.devices) {
    const axis = mlcAxis(device.device_type)
    if (!axis) continue
    const pairs = leafPairBoundaries(findDeviceDefinition(beam, device.device_type), device)
    if (!pairs) return undefined
    const [along, across] = axis === 'X' ? [jaws.x, jaws.y] : [jaws.y, jaws.x]
    let layer: { along: [number, number]; across: [number, number] } | undefined
    pairs.forEach((pair, index) => {
      const leaves = overlap([device.positions[index], device.positions[index + pairs.length]], along)
      const width = overlap([Math.min(...pair), Math.max(...pair)], across)
      if (leaves[1] - leaves[0] < CLOSED_LEAF_GAP || width[1] <= width[0]) return
      layer = layer ? {
        along: [Math.min(layer.along[0], leaves[0]), Math.max(layer.along[1], leaves[1])],
        across: [Math.min(layer.across[0], width[0]), Math.max(layer.across[1], width[1])],
      } : { along: leaves, across: width }
    })
    if (!layer) return undefined
    bounds = {
      x: overlap(bounds.x, axis === 'X' ? layer.along : layer.across),
      y: overlap(bounds.y, axis === 'X' ? layer.across : layer.along),
    }
  }
  const isOpen = [bounds.x, bounds.y].every(([low, high]) => high > low && Number.isFinite(high - low))
  return isOpen ? bounds : undefined
}
