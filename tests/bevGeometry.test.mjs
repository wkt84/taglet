import assert from 'node:assert/strict'
import test from 'node:test'
import { fieldBounds, jawPositions, leafPairBoundaries, planExtent } from '../src/data/bevGeometry.ts'

const controlPoint = (devices) => ({ devices: Object.entries(devices).map(([device_type, positions]) => ({ device_type, positions })) })
const beam = (controlPoints, boundaries = []) => ({
  control_points: controlPoints.map(controlPoint),
  devices: boundaries.length ? [{ device_type: 'MLCX', leaf_position_boundaries: boundaries }] : [],
})

test('the extent covers every beam and control point of the plan, in 50 mm steps', () => {
  const small = beam([{ X: [-50, 50], Y: [-50, 50] }])
  assert.equal(planExtent([]), 100)
  assert.equal(planExtent([small]), 100)
  assert.equal(planExtent([small, beam([{ X: [-50, 50] }, { X: [-130, 20] }])]), 150)
  assert.equal(planExtent([small, beam([{ X: [-50, 50] }], [-200, 0, 200])]), 200)
  assert.equal(planExtent([beam([{ X: [-50, 50] }], [-200, 0, 200]), small]), 200)
})

test('jaw positions are given only when the plan has both of them', () => {
  assert.deepEqual(jawPositions(controlPoint({ ASYMX: [-30, 40] }), 'X'), [-30, 40])
  assert.deepEqual(jawPositions(controlPoint({ Y: [50, -50] }), 'Y'), [-50, 50])
  assert.equal(jawPositions(controlPoint({ ASYMY: [-30, 40] }), 'X'), undefined)
  assert.equal(jawPositions(controlPoint({ X: [30] }), 'X'), undefined)
  assert.equal(jawPositions(controlPoint({ X: [] }), 'X'), undefined)
})

test('leaf boundaries are used only when they match the number of leaves', () => {
  const definition = (leaf_position_boundaries) => ({ device_type: 'MLCX', leaf_position_boundaries })
  const device = (positions) => ({ device_type: 'MLCX', positions })
  assert.deepEqual(leafPairBoundaries(definition([-10, 0, 10]), device([-1, -2, 1, 2])), [[-10, 0], [0, 10]])
  assert.equal(leafPairBoundaries(definition([-10, 0]), device([-1, -2, 1, 2])), undefined)
  assert.equal(leafPairBoundaries(definition([-10, 0, 10, 20]), device([-1, -2, 1, 2])), undefined)
  assert.equal(leafPairBoundaries(definition([-10, 0, 10]), device([-1, -2, 1])), undefined)
  assert.equal(leafPairBoundaries(definition([]), device([])), undefined)
  assert.equal(leafPairBoundaries(undefined, device([-1, 1])), undefined)
  const withPairs = (number_of_pairs) => ({ ...definition([-10, 0, 10]), number_of_pairs })
  assert.equal(leafPairBoundaries(withPairs(3), device([-1, -2, 1, 2])), undefined)
  assert.equal(leafPairBoundaries(withPairs(2), device([-1, -2, 1, 2])).length, 2)
  assert.equal(leafPairBoundaries(withPairs(null), device([-1, -2, 1, 2])).length, 2)
})

test('the field is the opening of the jaws and all MLC layers', () => {
  const plan = (devices, boundaries = { MLCX: [-20, -10, 0, 10, 20] }) => {
    const point = controlPoint(devices)
    return [{
      control_points: [point],
      devices: Object.entries(boundaries).map(([device_type, leaf_position_boundaries]) => ({ device_type, leaf_position_boundaries })),
    }, point]
  }
  const jaws = { X: [-50, 60], Y: [-15, 40] }
  assert.deepEqual(fieldBounds(...plan(jaws, {})), { x: [-50, 60], y: [-15, 40] })
  assert.deepEqual(fieldBounds(...plan({ ...jaws, MLCX: [-70, -5, 0, 0, -30, 8, 0.5, 0] })), { x: [-50, 8], y: [-15, 0] })
  // No X jaw: the leaves close the field on both sides.
  assert.deepEqual(fieldBounds(...plan({ Y: [-50, 50], MLCX: [-5, -5, -5, -5, 5, 5, 5, 5] })), { x: [-5, 5], y: [-20, 20] })
  assert.deepEqual(fieldBounds(...plan({ ...jaws, MLCY: [-5, -6, 7, 8] }, { MLCY: [-10, 0, 10] })), { x: [-10, 10], y: [-6, 8] })
  const layers = { MLCX1: [-10, 0, 10], MLCX2: [-5, 5, 15] }
  assert.deepEqual(
    fieldBounds(...plan({ ...jaws, MLCX1: [-20, -20, 20, 20], MLCX2: [-30, -30, 10, 10] }, layers)),
    { x: [-20, 10], y: [-5, 10] },
  )
  // Each layer is open, but on different sides of each row: nothing is open in both.
  const sameRows = { MLCX1: [-10, 0, 10], MLCX2: [-10, 0, 10] }
  assert.equal(fieldBounds(...plan({ ...jaws, MLCX1: [-10, 0, 0, 10], MLCX2: [0, -10, 10, 0] }, sameRows)), undefined)
  assert.deepEqual(
    fieldBounds(...plan({ ...jaws, MLCX1: [-10, 0, 0, 10], MLCX2: [-5, -10, 10, 0] }, sameRows)),
    { x: [-5, 0], y: [-10, 0] },
  )
  assert.equal(fieldBounds(...plan({ ...jaws, MLCX: [0, 0, 0, 0, 0, 0, 0, 0] })), undefined)
  assert.equal(fieldBounds(...plan({ Y: [-50, 50] }, {})), undefined)
  assert.equal(fieldBounds(...plan({ ...jaws, MLCX: [-5, -5, 5, 5] }, {})), undefined)
})
