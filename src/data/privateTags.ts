import { PRIVATE_DICTIONARY } from './privateDictionary.ts'
import type { DicomElement, DicomNode } from '../types/dicom'

export function isPrivateTag(tag: string) {
  const match = /^\(([0-9A-Fa-f]{4}),[0-9A-Fa-f]{4}\)$/.exec(tag)
  return Boolean(match && Number.parseInt(match[1], 16) % 2 === 1)
}

export function canBatchEdit(element: DicomElement) {
  return element.editable && !isPrivateTag(element.tag)
}

/**
 * Looks up the name and VR of the private elements among the nodes of one data set or item.
 * Only the private creator in the same data set or item tells what a private element is, and only
 * when its VR is LO, as in the check before saving. Implicit VR files give LO for creators.
 */
export function privateElementLookup(nodes: DicomNode[]) {
  let creators: Map<string, string> | undefined
  return (tag: string) => {
    const [, group, block, element] = /^\(([0-9A-F]{4}),([1-9A-F][0-9A-F])([0-9A-F]{2})\)$/i.exec(tag) ?? []
    if (!group || !isPrivateTag(tag)) return undefined
    creators ??= new Map(nodes.flatMap((node): [string, string][] => (
      node.kind === 'Element' && node.vr === 'LO' && isPrivateTag(node.tag) ? [[node.tag.toUpperCase(), node.value.trim().toUpperCase()]] : []
    )))
    const creator = creators.get(`(${group},00${block})`.toUpperCase())
    const known = creator && PRIVATE_DICTIONARY[`${group.toUpperCase()}|${creator}`]?.[element.toUpperCase()]
    return known ? { name: known[0], vr: known[1] } : undefined
  }
}
