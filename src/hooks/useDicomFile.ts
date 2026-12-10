import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { open, save } from '@tauri-apps/plugin-dialog'
import type { DicomElement, DicomNode, ValidationResult } from '../types/dicom'
import { decodeOpenedFile, type WireFileContent } from '../data/openedFile'
import { applyBatchValueChanges, validateBatchValueChanges, type BatchValueChange } from '../data/batchEdit'
import { appendItem, deleteNodeAtPath, withoutItemSources } from '../data/nodeTree'
import { recordOpen } from '../data/timings'
import { withValue } from '../data/fullValues'

export type DicomDocument = {
  id: string
  filePath: string
  fileMeta: DicomNode[]
  nodes: DicomNode[]
  dirty: boolean
  selectedPath?: string[]
}

const SOP_CLASS_UID = '(0008,0016)'
const SOP_INSTANCE_UID = '(0008,0018)'
const FILE_META_INFORMATION_GROUP_LENGTH = '(0002,0000)'
const MEDIA_STORAGE_SOP_CLASS_UID = '(0002,0002)'
const MEDIA_STORAGE_SOP_INSTANCE_UID = '(0002,0003)'
const LONG_VR_HEADER_BYTES = new Set(['OB', 'OD', 'OF', 'OL', 'OV', 'OW', 'SQ', 'SV', 'UC', 'UN', 'UR', 'UT', 'UV'])

function updateNode(nodes: DicomNode[], path: string[], nextValue: string): DicomNode[] {
  return nodes.map((node) => {
    if (node.kind === 'Element') {
      return samePath(node.path, path) ? withValue(node, nextValue) : node
    }

    return {
      ...node,
      items: node.items.map((item) => updateNode(item, path, nextValue)),
    }
  })
}

function rootElementValue(nodes: DicomNode[], tag: string) {
  const node = nodes.find((current): current is DicomElement => (
    current.kind === 'Element' && current.tag === tag
  ))
  return node?.value
}

function dicomUiLength(value: string) {
  return value.length + (value.length % 2)
}

function fileMetaGroupLength(fileMeta: DicomNode[]) {
  return fileMeta.reduce((total, node) => {
    if (node.kind !== 'Element' || node.tag === FILE_META_INFORMATION_GROUP_LENGTH) return total

    const headerLength = LONG_VR_HEADER_BYTES.has(node.vr) ? 12 : 8
    return total + headerLength + node.length
  }, 0)
}

function syncFileMetaFromNodes(fileMeta: DicomNode[], nodes: DicomNode[]) {
  const sopClassUid = rootElementValue(nodes, SOP_CLASS_UID)
  const sopInstanceUid = rootElementValue(nodes, SOP_INSTANCE_UID)

  const updated = fileMeta.map((node) => {
    if (node.kind === 'Sequence') return node
    if (node.tag === MEDIA_STORAGE_SOP_CLASS_UID && sopClassUid !== undefined) {
      return { ...node, value: sopClassUid, length: dicomUiLength(sopClassUid) }
    }
    if (node.tag === MEDIA_STORAGE_SOP_INSTANCE_UID && sopInstanceUid !== undefined) {
      return { ...node, value: sopInstanceUid, length: dicomUiLength(sopInstanceUid) }
    }
    return node
  })

  const groupLength = fileMetaGroupLength(updated)
  return updated.map((node) => (
    node.kind === 'Element' && node.tag === FILE_META_INFORMATION_GROUP_LENGTH
      ? { ...node, value: String(groupLength), length: 4 }
      : node
  ))
}

function reason(error: unknown) {
  return error instanceof Error ? error.message : String(error)
}

function samePath(left: string[], right: string[]) {
  return left.length === right.length && left.every((part, index) => part === right[index])
}

function tagExists(nodes: DicomNode[], tag: string) {
  return nodes.some((node) => node.tag === tag)
}

function sortByTag(nodes: DicomNode[]) {
  return [...nodes].sort((left, right) => left.tag.localeCompare(right.tag))
}

function isItemPath(path: string[], target: string[]) {
  return samePath(path, target)
}

function insertNode(
  nodes: DicomNode[],
  parentPath: string[],
  node: DicomNode,
): { nodes: DicomNode[]; added: boolean; duplicate: boolean } {
  if (parentPath.length === 0) {
    if (tagExists(nodes, node.tag)) {
      return { nodes, added: false, duplicate: true }
    }
    return {
      nodes: sortByTag([...nodes, { ...node, path: [node.tag] }]),
      added: true,
      duplicate: false,
    }
  }

  let added = false
  let duplicate = false
  const nextNodes = nodes.map((current) => {
    if (current.kind === 'Element') return current

    return {
      ...current,
      items: current.items.map((item, index) => {
        if (added || duplicate) return item

        const itemPath = [...current.path, `Item#${index}`]
        if (isItemPath(itemPath, parentPath)) {
          if (tagExists(item, node.tag)) {
            duplicate = true
            return item
          }

          added = true
          return sortByTag([...item, { ...node, path: [...parentPath, node.tag] }])
        }

        const nested = insertNode(item, parentPath, node)
        added = nested.added
        duplicate = nested.duplicate
        return nested.nodes
      }),
    }
  })

  return { nodes: nextNodes, added, duplicate }
}

export function useDicomFile() {
  const [documents, setDocuments] = useState<DicomDocument[]>([])
  const documentsRef = useRef<DicomDocument[]>([])
  const [activeDocumentId, setActiveDocumentId] = useState<string>()
  const activeDocumentIdRef = useRef<string>()
  activeDocumentIdRef.current = activeDocumentId
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string>()
  const [warnings, setWarnings] = useState<string[]>([])
  // What saving reports although the file was saved (e.g. a previous version that
  // could not be removed), shown as the warnings of opening are.
  const showSaveWarnings = useCallback((saveWarnings: string[] | null) => {
    if (saveWarnings && saveWarnings.length > 0) setWarnings((current) => [...current, ...saveWarnings])
  }, [])
  const activeDocument = useMemo(
    () => documents.find((document) => document.id === activeDocumentId),
    [activeDocumentId, documents],
  )
  const filePath = activeDocument?.filePath
  const fileMeta = activeDocument?.fileMeta ?? []
  const nodes = activeDocument?.nodes ?? []
  const dirty = activeDocument?.dirty ?? false

  useEffect(() => {
    documentsRef.current = documents
  }, [documents])

  // Documents being saved. They are not edited until the save finishes: the save sends
  // the nodes as they were, and afterwards the file's items are numbered as shown
  // (see `withoutItemSources`), which edits made meanwhile would not follow.
  const savingRef = useRef(new Set<string>())
  const SAVING_MESSAGE = 'The file is being saved. Edit it again after saving finishes.'

  const updateDocument = useCallback((id: string, update: (document: DicomDocument) => DicomDocument) => {
    setDocuments((current) => {
      const next = current.map((document) => (
        document.id === id ? update(document) : document
      ))
      documentsRef.current = next
      return next
    })
  }, [])

  const setBackendCurrentPath = useCallback(async (path?: string) => {
    await invoke('set_current_dicom_file', { path: path ?? null })
  }, [])

  // The ref follows at once, for tasks that run before the next render.
  const activate = useCallback((id?: string) => {
    activeDocumentIdRef.current = id
    setActiveDocumentId(id)
  }, [])

  // Make the active document the backend's current file again.
  const setBackendToActive = useCallback(() => {
    const active = documentsRef.current.find((document) => document.id === activeDocumentIdRef.current)
    return setBackendCurrentPath(active?.filePath)
  }, [setBackendCurrentPath])

  // The backend's current file is the one the viewers read (and Save As saves from).
  // Opening, selecting, closing and saving files set it, so they run one at a time, in
  // order, and each ends with the active file current: otherwise one could set it after
  // another made a different file active (e.g. a file opened from the system while
  // saving after a batch edit). The page is busy while any is waiting.
  const backendQueue = useRef<Promise<unknown>>(Promise.resolve())
  const [queuedTasks, setQueuedTasks] = useState(0)
  const withBackendFile = useCallback(<T,>(task: () => Promise<T>): Promise<T> => {
    setQueuedTasks((count) => count + 1)
    const run = async () => {
      try {
        return await task()
      } finally {
        await setBackendToActive().catch(() => {})
        setQueuedTasks((count) => count - 1)
      }
    }
    const result = backendQueue.current.then(run, run)
    backendQueue.current = result.catch(() => {})
    return result
  }, [setBackendToActive])

  const selectDocument = useCallback(async (id: string) => {
    const document = documentsRef.current.find((current) => current.id === id)
    if (!document) return false

    setError(undefined)
    try {
      await withBackendFile(async () => {
        await setBackendCurrentPath(document.filePath)
        activate(id)
      })
      return true
    } catch (error) {
      setError(String(error))
      return false
    }
  }, [activate, setBackendCurrentPath, withBackendFile])

  // Open the file at `path`, or select it if it is open. Run in the backend file queue.
  const openPathNow = useCallback(async (path: string) => {
    const existing = documentsRef.current.find((document) => document.filePath === path)
    if (existing) {
      await setBackendCurrentPath(existing.filePath)
      activate(existing.id)
      return
    }

    const started = performance.now()
    const loaded = decodeOpenedFile(await invoke<WireFileContent>('open_dicom_file', { path }))
    const received = performance.now()
    // Before the state changes, which ends the timing once the nodes are shown.
    recordOpen(path, started, received, loaded.open_ms)
    const id = crypto.randomUUID()
    setDocuments((current) => {
      const next = [
        ...current,
        { id, filePath: path, fileMeta: loaded.file_meta, nodes: loaded.nodes, dirty: false },
      ]
      documentsRef.current = next
      return next
    })
    activate(id)
    if (loaded.warnings.length > 0) {
      setWarnings((current) => [...current, ...loaded.warnings])
    }
  }, [activate, setBackendCurrentPath])

  const openPath = useCallback(async (path: string) => {
    setError(undefined)
    setLoading(true)
    try {
      await withBackendFile(() => openPathNow(path))
      return true
    } catch (error) {
      setError(String(error))
      return false
    } finally {
      setLoading(false)
    }
  }, [openPathNow, withBackendFile])

  const openPaths = useCallback(async (paths: string[]) => {
    let opened = false
    for (const path of paths) {
      if (await openPath(path)) opened = true
    }
    return opened
  }, [openPath])

  const openFile = useCallback(async () => {
    setError(undefined)
    setLoading(true)
    try {
      const selected = await open({
        multiple: true,
        title: 'Open DICOM file',
      })

      const paths = Array.isArray(selected)
        ? selected
        : typeof selected === 'string'
          ? [selected]
          : []
      if (paths.length === 0) return false

      return await openPaths(paths)
    } catch (error) {
      setError(String(error))
      return false
    } finally {
      setLoading(false)
    }
  }, [openPaths])

  // Save an open document as it is now, over its file. Throws why it was not saved.
  const saveDocument = useCallback(async (id: string) => {
    const document = documentsRef.current.find((current) => current.id === id)
    if (!document) throw new Error('The file is no longer open.')
    if (savingRef.current.has(id)) throw new Error('The file is already being saved.')
    const savedNodes = document.nodes
    savingRef.current.add(id)
    try {
      await setBackendCurrentPath(document.filePath)
      const saveWarnings = await invoke<string[] | null>('save_dicom_file', {
        path: document.filePath,
        nodes: savedNodes,
      })
      showSaveWarnings(saveWarnings)
      // The saved file's items are the shown ones, in order.
      updateDocument(id, (current) => (
        current.nodes === savedNodes
          ? { ...current, nodes: withoutItemSources(current.nodes), dirty: false }
          : current
      ))
    } finally {
      savingRef.current.delete(id)
    }
  }, [setBackendCurrentPath, showSaveWarnings, updateDocument])

  const saveFile = useCallback(async () => {
    if (!activeDocument) return
    // Already being saved (e.g. by Save As): its loading state is the other save's.
    if (savingRef.current.has(activeDocument.id)) return
    setError(undefined)
    setLoading(true)
    try {
      await withBackendFile(() => saveDocument(activeDocument.id))
    } catch (error) {
      setError(String(error))
    } finally {
      setLoading(false)
    }
  }, [activeDocument, saveDocument, withBackendFile])

  const saveFileAs = useCallback(async () => {
    if (!activeDocument) return
    setError(undefined)
    setLoading(true)
    // Only release the edit lock this save took: another save may hold it.
    let locked = false
    try {
      const destination = await save({
        defaultPath: activeDocument.filePath,
        filters: [{ name: 'DICOM', extensions: ['dcm', 'dicom'] }],
      })
      if (!destination) return

      // The document as it is now: it may have been edited while the dialog was open.
      const current = documentsRef.current.find((document) => document.id === activeDocument.id)
      if (!current) return
      if (savingRef.current.has(activeDocument.id)) {
        setError(SAVING_MESSAGE)
        return
      }
      const savedNodes = current.nodes
      savingRef.current.add(activeDocument.id)
      locked = true
      await withBackendFile(async () => {
        // Saving as sets the destination current; the document is renamed to it.
        await setBackendCurrentPath(current.filePath)
        const saveWarnings = await invoke<string[] | null>('save_dicom_file_as', { path: destination, nodes: savedNodes })
        showSaveWarnings(saveWarnings)
        updateDocument(activeDocument.id, (document) => ({
          ...document,
          filePath: destination,
          ...(document.nodes === savedNodes
            ? { nodes: withoutItemSources(document.nodes), dirty: false }
            : {}),
        }))
      })
    } catch (error) {
      setError(String(error))
    } finally {
      if (locked) savingRef.current.delete(activeDocument.id)
      setLoading(false)
    }
  }, [activeDocument, setBackendCurrentPath, showSaveWarnings, updateDocument, withBackendFile])

  const closeDocument = useCallback((id = activeDocumentId) => {
    if (!id) return false
    const closingIndex = documents.findIndex((document) => document.id === id)
    const closing = documents[closingIndex]
    if (!closing) return false
    if (closing.dirty && !window.confirm('Discard unsaved changes and close this file?')) return false

    const nextDocuments = documents.filter((document) => document.id !== id)
    const nextActive = id === activeDocumentId
      ? nextDocuments[Math.min(closingIndex, nextDocuments.length - 1)]
      : activeDocument

    documentsRef.current = nextDocuments
    setDocuments(nextDocuments)
    activate(nextActive?.id)
    setError(undefined)
    // Only makes the active document current, in turn (see `withBackendFile`).
    void withBackendFile(async () => {}).catch(() => {})
    return true
  }, [activate, activeDocument, activeDocumentId, documents, withBackendFile])

  const closeFile = useCallback(() => closeDocument(), [closeDocument])

  const updateNodeValue = useCallback((path: string[], value: string) => {
    if (!activeDocumentId) return
    if (savingRef.current.has(activeDocumentId)) {
      setError(SAVING_MESSAGE)
      return
    }
    updateDocument(activeDocumentId, (document) => {
      const nodes = updateNode(document.nodes, path, value)
      return {
        ...document,
        nodes,
        fileMeta: syncFileMetaFromNodes(document.fileMeta, nodes),
        dirty: true,
      }
    })
  }, [activeDocumentId, updateDocument])

  const addTag = useCallback((parentPath: string[], node: DicomNode) => {
    if (!activeDocument) return false
    setError(undefined)
    if (savingRef.current.has(activeDocument.id)) {
      setError(SAVING_MESSAGE)
      return false
    }
    const result = insertNode(activeDocument.nodes, parentPath, node)

    if (result.duplicate) {
      setError(`${node.tag} already exists in the selected target.`)
      return false
    }
    if (!result.added) {
      setError('Could not find the selected Sequence item. Adding tags to this target is not available.')
      return false
    }

    updateDocument(activeDocument.id, (document) => ({
      ...document,
      nodes: result.nodes,
      fileMeta: syncFileMetaFromNodes(document.fileMeta, result.nodes),
      dirty: true,
    }))
    return true
  }, [activeDocument, updateDocument])

  /**
   * Apply batch edit changes, and with `save`, save the files they change. Returns
   * whether the changes were applied; files that could not be saved stay unsaved, and
   * the error says which and why.
   */
  const batchUpdateValues = useCallback(async (changes: BatchValueChange[], options: { save?: boolean } = {}) => {
    setError(undefined)
    if (changes.length === 0) return false
    if (changes.some((change) => savingRef.current.has(change.documentId))) {
      setError(SAVING_MESSAGE)
      return false
    }
    const snapshot = documentsRef.current
    const changed: string[] = []
    try {
      await validateBatchValueChanges(snapshot, changes, (vr, value) => invoke<ValidationResult>('validate_value', { vr, value }))
      if (documentsRef.current !== snapshot || changes.some((change) => savingRef.current.has(change.documentId))) {
        throw new Error('The open files changed during validation. Review the preview and try again.')
      }
      const next = snapshot.map((document) => {
        const edits = changes.filter((change) => change.documentId === document.id
          && (change.previousIsPreview === true || change.value !== change.previousValue))
        if (edits.length === 0) return document
        changed.push(document.id)
        const nodes = applyBatchValueChanges(document.nodes, edits)
        return { ...document, nodes, fileMeta: syncFileMetaFromNodes(document.fileMeta, nodes), dirty: true }
      })
      documentsRef.current = next
      setDocuments(next)
    } catch (error) {
      setError(String(error))
      return false
    }
    if (!options.save || changed.length === 0) return true

    // One file at a time, as one task of the backend file queue (saving sets the
    // backend's current file).
    setLoading(true)
    const failures: string[] = []
    await withBackendFile(async () => {
      for (const id of changed) {
        try {
          await saveDocument(id)
        } catch (error) {
          // The whole path: files in different folders can have the same name.
          const path = documentsRef.current.find((document) => document.id === id)?.filePath ?? ''
          failures.push(`${path}: ${reason(error)}`)
        }
      }
    })
    setLoading(false)
    if (failures.length > 0) {
      setError([
        `Saved ${changed.length - failures.length} of ${changed.length} changed files. The others are still unsaved (*):`,
        ...failures.map((failure) => `- ${failure}`),
      ].join('\n'))
    }
    return true
  }, [saveDocument, withBackendFile])

  const addItem = useCallback((sequencePath: string[]) => {
    if (!activeDocumentId) return
    if (savingRef.current.has(activeDocumentId)) {
      setError(SAVING_MESSAGE)
      return
    }
    updateDocument(activeDocumentId, (document) => {
      const result = appendItem(document.nodes, sequencePath)
      if (!result.itemPath) return document
      return { ...document, nodes: result.nodes, selectedPath: result.itemPath, dirty: true }
    })
  }, [activeDocumentId, updateDocument])

  const deleteNodeByPath = useCallback((path: string[]) => {
    if (!activeDocumentId) return
    if (savingRef.current.has(activeDocumentId)) {
      setError(SAVING_MESSAGE)
      return
    }
    updateDocument(activeDocumentId, (document) => {
      const nodes = deleteNodeAtPath(document.nodes, path)
      return {
        ...document,
        nodes,
        fileMeta: syncFileMetaFromNodes(document.fileMeta, nodes),
        selectedPath: undefined,
        dirty: true,
      }
    })
  }, [activeDocumentId, updateDocument])

  const setSelectedPath = useCallback((path?: string[]) => {
    if (!activeDocumentId) return
    updateDocument(activeDocumentId, (document) => ({ ...document, selectedPath: path }))
  }, [activeDocumentId, updateDocument])

  const dismissWarning = useCallback(() => {
    setWarnings((current) => current.slice(1))
  }, [])

  return useMemo(
    () => ({
      documents,
      activeDocument,
      activeDocumentId,
      filePath,
      fileMeta,
      nodes,
      // Also while files wait to be opened or saved (see `withBackendFile`).
      loading: loading || queuedTasks > 0,
      dirty,
      error,
      warning: warnings[0],
      dismissWarning,
      openFile,
      openPath,
      openPaths,
      selectDocument,
      closeDocument,
      closeFile,
      saveFile,
      saveFileAs,
      updateNodeValue,
      batchUpdateValues,
      addTag,
      addItem,
      deleteNodeByPath,
      selectedPath: activeDocument?.selectedPath,
      setSelectedPath,
    }),
    [
      activeDocument,
      activeDocumentId,
      addTag,
      batchUpdateValues,
      closeDocument,
      closeFile,
      addItem,
      deleteNodeByPath,
      dismissWarning,
      documents,
      dirty,
      error,
      filePath,
      fileMeta,
      loading,
      nodes,
      openFile,
      queuedTasks,
      openPath,
      openPaths,
      saveFile,
      saveFileAs,
      selectDocument,
      setSelectedPath,
      updateNodeValue,
      warnings,
    ],
  )
}
