import assert from 'node:assert/strict'
import test from 'node:test'
import { PRIVATE_DICTIONARY } from '../src/data/privateDictionary.ts'
import { privateElementLookup } from '../src/data/privateTags.ts'

const element = (tag, value = '', vr = 'LO') => ({ kind: 'Element', tag, vr, value, description: '[Private]', path: [tag], length: 0, editable: true })
const names = (nodes) => {
  const lookup = privateElementLookup(nodes)
  return nodes.map((node) => lookup(node.tag)?.name)
}

test('private elements are named by the creator of their block', () => {
  assert.deepEqual(
    names([element('(30FF,0010)', 'HITACHI '), element('(30FF,1000)'), element('(30FF,1001)'), element('(30FF,1002)')]),
    [undefined, 'GimbalPanAngle', 'GimbalTiltAngle', undefined],
  )
  // The block is the one that the creator reserves, not always 10.
  assert.deepEqual(
    names([element('(30FF,0010)', 'OTHER'), element('(30FF,0011)', 'HITACHI'), element('(30FF,1000)'), element('(30FF,1100)')]),
    [undefined, undefined, undefined, 'GimbalPanAngle'],
  )
  assert.deepEqual(privateElementLookup([element('(4001,0010)', 'RAYSEARCHLABS 2.0')])('(4001,102a)'), { name: 'TomoPlanSOPInstanceUID', vr: 'UI' })
})

test('elements without a known creator in the same item are not named', () => {
  assert.deepEqual(names([element('(30FF,1000)')]), [undefined])
  assert.deepEqual(names([element('(30FF,0010)', ''), element('(30FF,1000)')]), [undefined, undefined])
  assert.deepEqual(names([element('(4001,0010)', 'HITACHI'), element('(4001,1012)')]), [undefined, undefined])
  assert.deepEqual(names([element('(4001,0010)', 'RAYSEARCHLABS 1.0'), element('(4001,1012)')]), [undefined, undefined])
  // A creator is LO.
  for (const vr of ['SH', 'UN']) assert.deepEqual(names([element('(30FF,0010)', 'HITACHI', vr), element('(30FF,1000)')]), [undefined, undefined])
  // Standard tags never are.
  assert.deepEqual(names([element('(300A,0010)', 'HITACHI'), element('(300A,1000)')]), [undefined, undefined])
})

test('the dictionary has a name and a VR for every element', () => {
  for (const [key, elements] of Object.entries(PRIVATE_DICTIONARY)) {
    assert.match(key, /^[0-9A-F]{3}[13579BDF]\|[^a-z]+$/)
    for (const [number, [name, vr]] of Object.entries(elements)) {
      assert.match(number, /^[0-9A-F]{2}$/)
      assert.match(name, /^[A-Z][A-Za-z]+$/)
      assert.match(vr, /^[A-Z]{2}$/)
    }
  }
})
