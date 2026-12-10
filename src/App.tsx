import { useEffect, useMemo, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { getCurrentWebview } from '@tauri-apps/api/webview'
import { getVersion } from '@tauri-apps/api/app'
import AddTagDialog from './components/AddTagDialog'
import BatchEditDialog from './components/BatchEditDialog'
import AboutDialog from './components/AboutDialog'
import BevViewer from './components/BevViewer'
import ConfirmDeleteDialog from './components/ConfirmDeleteDialog'
import DocumentTabs from './components/DocumentTabs'
import ImageViewer from './components/ImageViewer'
import RtStructViewer from './components/RtStructViewer'
import TagTable from './components/TagTable'
import TimingBadge from './components/TimingBadge'
import Toolbar from './components/Toolbar'
import UpdateChecker from './components/UpdateChecker'
import { useDicomFile } from './hooks/useDicomFile'
import type { DicomElement, DicomNode } from './types/dicom'

function fileName(path?: string) {
  if (!path) return undefined
  return path.split(/[\\/]/).pop()
}

function samePath(left: string[], right: string[]) {
  return left.length === right.length && left.every((part, index) => part === right[index])
}

function addTargetPathFromSelection(path?: string[]) {
  if (!path) return []
  let itemIndex = -1
  for (let index = path.length - 1; index >= 0; index -= 1) {
    if (path[index].startsWith('Item#')) {
      itemIndex = index
      break
    }
  }
  return itemIndex === -1 ? [] : path.slice(0, itemIndex + 1)
}

function targetLabel(path: string[]) {
  if (path.length === 0) return 'Root dataset'

  return path
    .map((part) => {
      const itemMatch = /^Item#(\d+)$/.exec(part)
      return itemMatch ? `Item #${Number(itemMatch[1]) + 1}` : part
    })
    .join(' / ')
}

function tagsAtPath(nodes: DicomNode[], parentPath: string[]): string[] {
  if (parentPath.length === 0) return nodes.map((node) => node.tag)

  for (const node of nodes) {
    if (node.kind === 'Element') continue

    for (const [index, item] of node.items.entries()) {
      const itemPath = [...node.path, `Item#${index}`]
      if (samePath(itemPath, parentPath)) return item.map((child) => child.tag)

      const nested = tagsAtPath(item, parentPath)
      if (nested.length > 0) return nested
    }
  }

  return []
}

function findNodeByPath(nodes: DicomNode[], path?: string[]): DicomNode | { kind: 'Item'; path: string[] } | undefined {
  if (!path) return undefined

  for (const node of nodes) {
    if (samePath(node.path, path)) return node
    if (node.kind === 'Element') continue

    for (const [index, item] of node.items.entries()) {
      const itemPath = [...node.path, `Item#${index}`]
      if (samePath(itemPath, path)) return { kind: 'Item', path: itemPath }
      const nested = findNodeByPath(item, path)
      if (nested) return nested
    }
  }

  return undefined
}

function nodeDeleteLabel(node: DicomNode | { kind: 'Item'; path: string[] } | undefined) {
  if (!node) return undefined
  if (node.kind === 'Item') return `${targetLabel(node.path)}（この Item 内のタグをすべて含む）`
  return `${node.tag} ${node.description}`
}

type PendingDelete = {
  path: string[]
  label: string
  item: boolean
}

export default function App() {
  const dicom = useDicomFile()
  const [addingTag, setAddingTag] = useState(false)
  const [batchElement, setBatchElement] = useState<DicomElement>()
  const [showingImageViewer, setShowingImageViewer] = useState(false)
  const [showingBevViewer, setShowingBevViewer] = useState(false)
  const [showingRtStructViewer, setShowingRtStructViewer] = useState(false)
  const [showingAbout, setShowingAbout] = useState(false)
  const [pendingDelete, setPendingDelete] = useState<PendingDelete>()
  const [appVersion, setAppVersion] = useState<string>()
  const openPaths = dicom.openPaths
  const selectedPath = dicom.selectedPath
  const addTargetPath = useMemo(() => addTargetPathFromSelection(selectedPath), [selectedPath])
  const existingTagsForTarget = useMemo(
    () => tagsAtPath(dicom.nodes, addTargetPath),
    [addTargetPath, dicom.nodes],
  )
  const selectedNode = useMemo(
    () => findNodeByPath(dicom.nodes, selectedPath),
    [dicom.nodes, selectedPath],
  )
  const canAddItem = selectedNode?.kind === 'Sequence'
  const canDeleteSelected = Boolean(
    selectedPath
      && selectedNode
      && (selectedNode.kind === 'Item' || selectedNode.tag !== '(7FE0,0010)'),
  )
  const title = useMemo(() => {
    const name = fileName(dicom.filePath)
    return name ? `Taglet - ${name}` : 'Taglet'
  }, [dicom.filePath])

  useEffect(() => {
    setBatchElement(undefined)
  }, [dicom.activeDocumentId])

  useEffect(() => {
    getVersion()
      .then(setAppVersion)
      .catch(() => {})
  }, [])

  useEffect(() => {
    let canceled = false
    let unlistenDrop: (() => void) | undefined
    let unlistenOpenFiles: (() => void) | undefined

    async function openDroppedPaths(paths: string[]) {
      const opened = await openPaths(paths.filter(Boolean))
      if (opened) {
        setAddingTag(false)
        setShowingImageViewer(false)
        setShowingBevViewer(false)
        setShowingRtStructViewer(false)
      }
    }

    invoke<string[]>('take_launch_file_paths')
      .then((paths) => {
        if (!canceled) void openDroppedPaths(paths)
      })
      .catch(() => {})

    getCurrentWebview()
      .onDragDropEvent((event) => {
        if (event.payload.type === 'drop') {
          void openDroppedPaths(event.payload.paths)
        }
      })
      .then((unlisten) => {
        unlistenDrop = unlisten
        if (canceled) unlisten()
      })
      .catch(() => {})

    listen<string[]>('taglet://open-files', (event) => {
      void openDroppedPaths(event.payload)
    })
      .then((unlisten) => {
        unlistenOpenFiles = unlisten
        if (canceled) unlisten()
      })
      .catch(() => {})

    return () => {
      canceled = true
      unlistenDrop?.()
      unlistenOpenFiles?.()
    }
  }, [openPaths])

  return (
    <main className="flex h-screen flex-col bg-slate-100 text-slate-900">
      <UpdateChecker />
      <TimingBadge filePath={dicom.filePath} nodes={dicom.nodes} />
      <Toolbar
        title={title}
        {...dicom}
        closeFile={() => {
          const closed = dicom.closeFile()
          if (closed) {
            setAddingTag(false)
            setShowingImageViewer(false)
            setShowingBevViewer(false)
            setShowingRtStructViewer(false)
          }
          return closed
        }}
        openAddTagDialog={() => setAddingTag(true)}
        addItem={() => {
          if (selectedPath && canAddItem) dicom.addItem(selectedPath)
        }}
        canAddItem={canAddItem}
        deleteSelectedTag={() => {
          if (!selectedPath || !canDeleteSelected) return
          const label = nodeDeleteLabel(selectedNode)
          setPendingDelete({
            path: selectedPath,
            label: label ?? 'selected tag',
            item: selectedNode?.kind === 'Item',
          })
        }}
        canDeleteSelectedTag={canDeleteSelected}
        openImageViewer={() => setShowingImageViewer(true)}
        openBevViewer={() => setShowingBevViewer(true)}
        openRtStructViewer={() => setShowingRtStructViewer(true)}
        openAboutDialog={() => setShowingAbout(true)}
      />
      <DocumentTabs
        documents={dicom.documents}
        activeDocumentId={dicom.activeDocumentId}
        loading={dicom.loading}
        onSelect={(id) => {
          void dicom.selectDocument(id).then((selected) => {
            if (selected) {
              setAddingTag(false)
              setShowingImageViewer(false)
              setShowingBevViewer(false)
              setShowingRtStructViewer(false)
            }
          })
        }}
        onClose={(id) => {
          const closed = dicom.closeDocument(id)
          if (closed) {
            setAddingTag(false)
            setShowingImageViewer(false)
            setShowingBevViewer(false)
            setShowingRtStructViewer(false)
          }
        }}
      />
      {dicom.error ? (
        <div role="alert" className="whitespace-pre-line border-b border-red-200 bg-red-50 px-4 py-2 text-sm text-red-700">
          {dicom.error}
        </div>
      ) : null}
      <section className="min-h-0 flex-1 overflow-hidden p-4">
        <TagTable
          fileMeta={dicom.fileMeta}
          nodes={dicom.nodes}
          filePath={dicom.filePath}
          documentId={dicom.activeDocumentId}
          selectedPath={selectedPath}
          onChange={dicom.updateNodeValue}
          onSelect={dicom.setSelectedPath}
          onBatchEdit={setBatchElement}
        />
      </section>
      {batchElement && dicom.activeDocumentId ? (
        <BatchEditDialog
          element={batchElement}
          documents={dicom.documents}
          activeDocumentId={dicom.activeDocumentId}
          error={dicom.error}
          onApply={dicom.batchUpdateValues}
          onClose={() => setBatchElement(undefined)}
        />
      ) : null}
      {addingTag ? (
        <AddTagDialog
          existingTags={existingTagsForTarget}
          targetLabel={targetLabel(addTargetPath)}
          rootTarget={addTargetPath.length === 0}
          onClose={() => setAddingTag(false)}
          onAdd={(node) => {
            if (dicom.addTag(addTargetPath, node)) {
              setAddingTag(false)
            }
          }}
        />
      ) : null}
      {showingImageViewer ? <ImageViewer onClose={() => setShowingImageViewer(false)} /> : null}
      {showingBevViewer ? <BevViewer onClose={() => setShowingBevViewer(false)} /> : null}
      {showingRtStructViewer ? <RtStructViewer onClose={() => setShowingRtStructViewer(false)} /> : null}
      {showingAbout ? <AboutDialog version={appVersion} onClose={() => setShowingAbout(false)} /> : null}
      {pendingDelete ? (
        <ConfirmDeleteDialog
          label={pendingDelete.label}
          subject={pendingDelete.item ? 'Item' : 'タグ'}
          onCancel={() => setPendingDelete(undefined)}
          onConfirm={() => {
            dicom.deleteNodeByPath(pendingDelete.path)
            setPendingDelete(undefined)
          }}
        />
      ) : null}
      {dicom.warning ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-4">
          <div className="w-full max-w-md rounded bg-white shadow-xl">
            <div className="border-b border-amber-200 bg-amber-50 px-4 py-3">
              <h2 className="text-base font-semibold text-amber-950">DICOM Warning</h2>
            </div>
            <div className="px-4 py-4 text-sm leading-6 text-slate-700">
              {dicom.warning}
            </div>
            <div className="flex justify-end border-t border-slate-200 px-4 py-3">
              <button
                className="rounded bg-slate-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-slate-700"
                onClick={dicom.dismissWarning}
              >
                OK
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </main>
  )
}
