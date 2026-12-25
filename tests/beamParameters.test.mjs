import assert from 'node:assert/strict'
import test from 'node:test'
import { beamParameters, controlPointParameters, deliveredFraction, numberText } from '../src/data/beamParameters.ts'

const number = (value, inherited = false) => ({ value, inherited, unreadable: false })
const none = number(null)
const unreadable = { value: null, inherited: false, unreadable: true }

const point = (weight, others = {}) => ({
  control_point_index: 0, devices: [], isocenter_position: none, cumulative_meterset_weight: number(weight),
  ...Object.fromEntries([
    'nominal_beam_energy', 'dose_rate_set', 'source_to_surface_distance', 'table_top_vertical_position',
    'table_top_longitudinal_position', 'table_top_lateral_position', 'gantry_angle', 'collimator_angle', 'couch_angle',
    'table_top_eccentric_angle', 'table_top_pitch_angle', 'table_top_roll_angle', 'gantry_pitch_angle',
    'gimbal_pan_angle', 'gimbal_tilt_angle',
  ].map((name) => [name, none])),
  ...others,
})
const group = (fraction_group_number, meterset, dose = none) => ({ fraction_group_number, beam_meterset: meterset, beam_dose: dose })
const beam = (weights, metersets, others = {}) => ({
  has_gimbal: false, devices: [], control_points: weights.map((weight) => point(weight)), metersets,
  dosimeter_unit: 'MU', source_axis_distance: none, final_cumulative_meterset_weight: number(2), number_of_control_points: none,
  number_of_wedges: none, number_of_compensators: none, number_of_boli: none, number_of_blocks: none, ...others,
})
const values = ({ main, more }, name) => [...main, ...more].find((parameter) => parameter.name === name)?.values
const metersets = (plan, index) => {
  const parameters = controlPointParameters(plan, index)
  return ['Cumulative Percent', 'Cumulative Meterset', 'Meterset to Next'].map((name) => values(parameters, name))
}

test('metersets are calculated from the cumulative weights', () => {
  const plan = beam([0, 0.5, 2], [group(1, number(300))])
  assert.deepEqual(metersets(plan, 0), [['0%'], ['0 MU'], ['75 MU']])
  assert.deepEqual(metersets(plan, 1), [['25%'], ['75 MU'], ['225 MU']])
  assert.deepEqual(metersets(plan, 2), [['100%'], ['300 MU'], ['-']])
  const calculated = controlPointParameters(plan, 1).main.filter((parameter) => parameter.calculated)
  assert.deepEqual(calculated.map(({ name }) => name), ['Cumulative Percent', 'Cumulative Meterset', 'Meterset to Next'])
})

test('nothing is calculated from weights that the plan does not give', () => {
  for (const final of [none, number(0), number(-1), unreadable]) {
    const plan = beam([0, 1], [group(1, number(300))], { final_cumulative_meterset_weight: final })
    assert.deepEqual(metersets(plan, 1), [['-'], ['-'], ['-']])
  }
  const plan = beam([0, null, 2], [group(1, number(300))])
  assert.equal(deliveredFraction(plan, plan.control_points[1]), undefined)
  assert.deepEqual(metersets(plan, 0), [['0%'], ['0 MU'], ['-']])
  // The fraction does not need the meterset of the beam.
  assert.deepEqual(metersets(beam([0, 1], []), 1), [['50%'], ['-'], ['-']])
  assert.deepEqual(metersets(beam([0, 1], [group(1, unreadable)]), 1), [['50%'], ['-'], ['-']])
})

test('fraction groups with different metersets are listed one by one', () => {
  const different = beam([0, 1], [group(1, number(300), number(2)), group(2, number(100), number(2))])
  assert.deepEqual(values(beamParameters(different), 'Beam Meterset'), ['Fraction Group 1: 300 MU', 'Fraction Group 2: 100 MU'])
  assert.deepEqual(values(beamParameters(different), 'Beam Dose'), ['2 Gy'])
  assert.deepEqual(metersets(different, 1)[1], ['Fraction Group 1: 150 MU', 'Fraction Group 2: 50 MU'])
  const same = beam([0, 1], [group(1, number(300)), group(2, number(300))])
  assert.deepEqual(values(beamParameters(same), 'Beam Meterset'), ['300 MU'])
  const partly = beam([0, 1], [group(1, number(300)), group(2, none)])
  assert.deepEqual(values(beamParameters(partly), 'Beam Meterset'), ['Fraction Group 1: 300 MU', 'Fraction Group 2: -'])
})

test('units come from the plan', () => {
  const energy = (radiation_type) => {
    const plan = beam([0], [], { radiation_type })
    plan.control_points[0].nominal_beam_energy = number(6)
    return values(controlPointParameters(plan, 0), 'Energy')[0]
  }
  assert.deepEqual([energy('PHOTON'), energy('ELECTRON'), energy('PROTON'), energy(null)], ['6 MV', '6 MeV', '6', '6'])
  const minutes = beam([0], [group(1, number(3))], { dosimeter_unit: 'MINUTE' })
  assert.deepEqual(values(beamParameters(minutes), 'Beam Meterset'), ['3 MINUTE'])
  assert.deepEqual(values(beamParameters(beam([0], [group(1, number(3))], { dosimeter_unit: null })), 'Beam Meterset'), ['3'])
})

test('missing, unreadable and inherited values are told apart', () => {
  assert.equal(numberText(none, '°'), '-')
  assert.equal(numberText(number(0), '°'), '0°')
  assert.equal(numberText(number(5, true), '°'), '5° (inherited)')
  assert.equal(numberText(unreadable, '°'), 'Unreadable')
  assert.equal(numberText({ ...unreadable, inherited: true }), 'Unreadable (inherited)')
  const plan = beam([0], [])
  const isocenter = (isocenter_position) => {
    plan.control_points[0].isocenter_position = isocenter_position
    return values(controlPointParameters(plan, 0), 'Isocenter')[0]
  }
  assert.deepEqual([none, unreadable, number([1, 2, 3], true)].map(isocenter), ['-', 'Unreadable', '1, 2, 3 mm (inherited)'])
})

test('the ring and gimbal are shown for OXRAY only', () => {
  const plan = beam([0], [], { has_gimbal: true })
  Object.assign(plan.control_points[0], { couch_angle: number(20), gimbal_pan_angle: number(357.5) })
  const parameters = controlPointParameters(plan, 0)
  assert.deepEqual([values(parameters, 'Ring'), values(parameters, 'Couch'), values(parameters, 'Gimbal Pan')], [['20°'], undefined, ['-2.5°']])
  assert.equal(values(controlPointParameters({ ...plan, has_gimbal: false }, 0), 'Gimbal Pan'), undefined)
})
