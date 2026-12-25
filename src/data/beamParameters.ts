// The parameters of a beam as text, and the metersets calculated from them.

import { signedAngle } from './beamDirection.ts'
import { mlcAxis } from './bevGeometry.ts'
import type { RtPlanBeam, RtPlanControlPoint, RtPlanNumber } from '../types/dicom'

export type Parameter = {
  name: string
  /** One entry per line. */
  values: string[]
  /** Not in the file, but calculated from it. */
  calculated?: boolean
}

function round(value: number) {
  return Number(value.toFixed(4))
}

export function numberText(number: RtPlanNumber, unit = '') {
  const text = number.unreadable ? 'Unreadable'
    : typeof number.value === 'number' ? `${number.value}${unit}` : undefined
  if (text === undefined) return '-'
  return number.inherited ? `${text} (inherited)` : text
}

const signed = (number: RtPlanNumber): RtPlanNumber => (
  typeof number.value === 'number' ? { ...number, value: signedAngle(number.value) } : number
)

const text = (value: string | null | undefined) => value || '-'

function dosimeterUnit(beam: RtPlanBeam) {
  return beam.dosimeter_unit ? ` ${beam.dosimeter_unit}` : ''
}

/** The number of each fraction group, but only once if it is the same in all of them. */
function byFractionGroup(beam: RtPlanBeam, field: 'beam_meterset' | 'beam_dose') {
  const groups = beam.metersets.map((meterset) => ({
    name: `Fraction Group ${meterset.fraction_group_number ?? '?'}: `,
    number: meterset[field],
  }))
  const same = groups.every(({ number }) => (
    number.value === groups[0].number.value && number.unreadable === groups[0].number.unreadable
  ))
  return same ? groups.slice(0, 1).map((group) => ({ ...group, name: '' })) : groups
}

/**
 * The part of the beam (0 to 1) delivered up to a control point, or undefined if the plan
 * does not give both cumulative meterset weights.
 */
export function deliveredFraction(beam: RtPlanBeam, controlPoint: RtPlanControlPoint | undefined) {
  const weight = controlPoint?.cumulative_meterset_weight.value
  const final = beam.final_cumulative_meterset_weight.value
  return typeof weight === 'number' && typeof final === 'number' && final > 0 ? weight / final : undefined
}

function metersetTexts(beam: RtPlanBeam, fraction: number | undefined) {
  if (fraction === undefined) return ['-']
  const texts = byFractionGroup(beam, 'beam_meterset').map(({ name, number }) => (
    `${name}${typeof number.value === 'number' ? `${round(number.value * fraction)}${dosimeterUnit(beam)}` : '-'}`
  ))
  return texts.length > 0 ? texts : ['-']
}

/** The parameters of a control point: those looked at most, and the rest. */
export function controlPointParameters(beam: RtPlanBeam, index: number): { main: Parameter[]; more: Parameter[] } {
  const point = beam.control_points[index]
  const delivered = deliveredFraction(beam, point)
  const next = deliveredFraction(beam, beam.control_points[index + 1])
  const toNext = delivered !== undefined && next !== undefined ? next - delivered : undefined
  const energyUnit = { PHOTON: ' MV', ELECTRON: ' MeV' }[beam.radiation_type ?? ''] ?? ''
  const isocenter = point.isocenter_position
  const couch = beam.has_gimbal ? 'Ring' : 'Couch'
  const parameter = (name: string, number: RtPlanNumber, unit = ''): Parameter => ({ name, values: [numberText(number, unit)] })
  const jaws = point.devices.filter((device) => !mlcAxis(device.device_type))

  return {
    main: [
      parameter('Gantry', point.gantry_angle, '°'),
      parameter('Collimator', point.collimator_angle, '°'),
      parameter(couch, point.couch_angle, '°'),
      ...(beam.has_gimbal ? [
        parameter('Gimbal Pan', signed(point.gimbal_pan_angle), '°'),
        parameter('Gimbal Tilt', signed(point.gimbal_tilt_angle), '°'),
      ] : []),
      parameter('Energy', point.nominal_beam_energy, energyUnit),
      parameter('Cumulative Weight', point.cumulative_meterset_weight),
      { name: 'Cumulative Percent', values: [delivered === undefined ? '-' : `${round(delivered * 100)}%`], calculated: true },
      { name: 'Cumulative Meterset', values: metersetTexts(beam, delivered), calculated: true },
      { name: 'Meterset to Next', values: metersetTexts(beam, toNext), calculated: true },
    ],
    more: [
      parameter('Dose Rate', point.dose_rate_set, beam.dosimeter_unit === 'MU' ? ' MU/min' : ''),
      { name: 'Gantry Direction', values: [text(point.gantry_rotation_direction)] },
      { name: 'Collimator Direction', values: [text(point.collimator_rotation_direction)] },
      { name: `${couch} Direction`, values: [text(point.couch_rotation_direction)] },
      parameter('Gantry Pitch', point.gantry_pitch_angle, '°'),
      parameter('Table Eccentric', point.table_top_eccentric_angle, '°'),
      parameter('Table Pitch', point.table_top_pitch_angle, '°'),
      parameter('Table Roll', point.table_top_roll_angle, '°'),
      parameter('Table Vertical', point.table_top_vertical_position, ' mm'),
      parameter('Table Longitudinal', point.table_top_longitudinal_position, ' mm'),
      parameter('Table Lateral', point.table_top_lateral_position, ' mm'),
      {
        name: 'Isocenter',
        values: [isocenter.unreadable || !isocenter.value
          ? numberText({ ...isocenter, value: null })
          : `${isocenter.value.join(', ')} mm${isocenter.inherited ? ' (inherited)' : ''}`],
      },
      parameter('SSD', point.source_to_surface_distance, ' mm'),
      ...jaws.map((device) => ({
        name: `Jaw ${device.device_type}`,
        values: [`${device.positions.join(', ')} mm${device.inherited ? ' (inherited)' : ''}`],
      })),
      {
        name: 'Devices',
        values: [text(point.devices.map((device) => (
          `${device.device_type}: ${device.positions.length}${device.inherited ? ' inherited' : ''}`
        )).join(', '))],
      },
    ],
  }
}

/** The parameters that are the same for the whole beam: those looked at most, and the rest. */
export function beamParameters(beam: RtPlanBeam, arc: string | undefined): { main: Parameter[]; more: Parameter[] } {
  const parameter = (name: string, number: RtPlanNumber, unit = ''): Parameter => ({ name, values: [numberText(number, unit)] })
  const perGroup = (name: string, field: 'beam_meterset' | 'beam_dose', unit: string): Parameter => {
    const values = byFractionGroup(beam, field).map((group) => `${group.name}${numberText(group.number, unit)}`)
    return { name, values: values.length > 0 ? values : ['-'] }
  }
  const fluence = [beam.fluence_mode, beam.fluence_mode_id ? `(${beam.fluence_mode_id})` : undefined]

  return {
    main: [
      { name: 'Beam Number', values: [beam.beam_number?.toString() ?? '-'] },
      { name: 'Beam Name', values: [text(beam.beam_name)] },
      { name: 'Patient Position', values: [text(beam.patient_position)] },
      ...(arc ? [{ name: 'Arc', values: [arc] }] : []),
      perGroup('Beam Meterset', 'beam_meterset', dosimeterUnit(beam)),
      { name: 'Radiation Type', values: [text(beam.radiation_type)] },
      { name: 'Fluence Mode', values: [text(fluence.filter(Boolean).join(' '))] },
      { name: 'Machine', values: [text(beam.machine_name)] },
    ],
    more: [
      { name: 'Description', values: [text(beam.description)] },
      { name: 'Beam Type', values: [text(beam.beam_type)] },
      { name: 'Delivery Type', values: [text(beam.treatment_delivery_type)] },
      perGroup('Beam Dose', 'beam_dose', ' Gy'),
      { name: 'Dosimeter Unit', values: [text(beam.dosimeter_unit)] },
      parameter('Final Weight', beam.final_cumulative_meterset_weight),
      parameter('Control Points', beam.number_of_control_points),
      parameter('SAD', beam.source_axis_distance, ' mm'),
      parameter('Wedges', beam.number_of_wedges),
      parameter('Compensators', beam.number_of_compensators),
      parameter('Boli', beam.number_of_boli),
      parameter('Blocks', beam.number_of_blocks),
      { name: 'Applicator', values: [text(beam.applicator_id)] },
    ],
  }
}
