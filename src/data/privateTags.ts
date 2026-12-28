import type { DicomElement, DicomNode } from '../types/dicom'

export function isPrivateTag(tag: string) {
  const match = /^\(([0-9A-Fa-f]{4}),[0-9A-Fa-f]{4}\)$/.exec(tag)
  return Boolean(match && Number.parseInt(match[1], 16) % 2 === 1)
}

export function canBatchEdit(element: DicomElement) {
  return element.editable && !isPrivateTag(element.tag)
}

/** Known private elements by group, private creator and the last two digits of the element. */
const PRIVATE_NAMES: Record<string, { name: string; vr: string } | undefined> = {
  '30FF|HITACHI|00': { name: 'GimbalPanAngle', vr: 'DS' },
  '30FF|HITACHI|01': { name: 'GimbalTiltAngle', vr: 'DS' },
}

/**
 * The name and VR of a private element, if the private creator that reserves its block in
 * the same data set or item is known.
 */
export function knownPrivateElement(tag: string, siblings: DicomNode[]) {
  const [, group, block, element] = /^\((\w{4}),(\w{2})(\w{2})\)$/.exec(tag.toUpperCase()) ?? []
  if (!group || block === '00' || !isPrivateTag(tag)) return undefined
  const creator = siblings.find((node) => node.tag.toUpperCase() === `(${group},00${block})`)
  if (creator?.kind !== 'Element') return undefined
  return PRIVATE_NAMES[`${group}|${creator.value.trim().toUpperCase()}|${element}`]
}
