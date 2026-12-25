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
