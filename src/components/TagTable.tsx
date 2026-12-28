import {
  ColumnDef,
  ColumnSizingState,
  ExpandedState,
  flexRender,
  getCoreRowModel,
  getExpandedRowModel,
  useReactTable,
} from '@tanstack/react-table'
import { useEffect, useMemo, useRef, useState } from 'react'
import TagRow from './TagRow'
import ValueCell from './ValueCell'
import type { DicomElement, DicomNode, TableDicomRow } from '../types/dicom'
import { findTagOccurrences } from '../data/batchEdit'
import { canBatchEdit, privateElementLookup } from '../data/privateTags'
import { valuePreview } from '../data/valuePreview'

const SEARCH_DEBOUNCE_MS = 150
const MAX_SEARCH_RESULTS = 200
const INDENT_WIDTH = 18
const MAX_TAG_INDENT_DEPTH = 8

type Props = {
  fileMeta: DicomNode[]
  nodes: DicomNode[]
  filePath?: string
  /** The open document the nodes are from: it stays the same when Save As changes the path. */
  documentId?: string
  selectedPath?: string[]
  onChange: (path: string[], value: string) => void
  onSelect: (path: string[]) => void
  onBatchEdit: (element: DicomElement) => void
}

export default function TagTable({ fileMeta, nodes, filePath, documentId, selectedPath, onChange, onSelect, onBatchEdit }: Props) {
  const tableScrollRef = useRef<HTMLDivElement>(null)
  const [expanded, setExpanded] = useState<ExpandedState>({})
  const [query, setQuery] = useState('')
  const [debouncedQuery, setDebouncedQuery] = useState('')
  const [pendingScrollPath, setPendingScrollPath] = useState<string[]>()
  const [columnSizing, setColumnSizing] = useState<ColumnSizingState>({})
  const [contextMenu, setContextMenu] = useState<{ element: DicomElement; x: number; y: number }>()
  const contextMenuRef = useRef<HTMLDivElement>(null)
  const selectedElement = useMemo(() => selectedPath
    ? findTagOccurrences(nodes, selectedPath[selectedPath.length - 1]).find((match) => samePath(match.element.path, selectedPath))?.element
    : undefined, [nodes, selectedPath])
  // Rows inside collapsed sequences and items are only built once expanded, so that
  // files with thousands of items (e.g. RT Structure Set contours) open quickly (#20).
  const rows = useMemo(() => toTableRows(nodes, fileMeta, expanded), [expanded, fileMeta, nodes])
  const searchResults = useMemo(
    () => searchRows(nodes, fileMeta, debouncedQuery),
    [debouncedQuery, fileMeta, nodes],
  )
  const searching = query.trim() !== debouncedQuery.trim()

  useEffect(() => {
    if (!contextMenu) return
    function dismiss(event: MouseEvent) {
      if (!contextMenuRef.current?.contains(event.target as Node)) setContextMenu(undefined)
    }
    function escape(event: KeyboardEvent) {
      if (event.key === 'Escape') setContextMenu(undefined)
    }
    const dismissOnScroll = () => setContextMenu(undefined)
    window.addEventListener('mousedown', dismiss)
    window.addEventListener('keydown', escape)
    window.addEventListener('scroll', dismissOnScroll, true)
    return () => {
      window.removeEventListener('mousedown', dismiss)
      window.removeEventListener('keydown', escape)
      window.removeEventListener('scroll', dismissOnScroll, true)
    }
  }, [contextMenu])

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(query)
    }, SEARCH_DEBOUNCE_MS)

    return () => window.clearTimeout(timer)
  }, [query])

  useEffect(() => {
    setQuery('')
    setDebouncedQuery('')
    setPendingScrollPath(undefined)
    setContextMenu(undefined)
  }, [filePath])

  // Read by the cells when they render, not built into the columns: new columns remount
  // every cell (closing an open value dialog), which Save As, changing the path, must
  // not do.
  const openFile = useRef({ filePath, documentId })
  openFile.current = { filePath, documentId }

  const columns = useMemo<ColumnDef<TableDicomRow>[]>(
    () => [
      {
        accessorKey: 'tag',
        header: 'Tag',
        size: 200,
        minSize: 130,
        maxSize: 520,
        cell: ({ row, getValue }) => (
          <div
            className="flex min-w-0 items-center"
            style={{ paddingLeft: `${tagIndent(row.original.depth)}px` }}
          >
            {row.getCanExpand() ? (
              <button
                className={`mr-1 h-5 w-5 shrink-0 rounded ${
                  row.original.kind === 'Sequence' || row.original.kind === 'FileMeta'
                    ? 'text-slate-100 hover:bg-white/10'
                    : row.original.kind === 'Item'
                      ? 'text-blue-800 hover:bg-blue-100'
                      : 'text-slate-700 hover:bg-slate-200'
                }`}
                onClick={(event) => {
                  event.stopPropagation()
                  onSelect(row.original.path)
                  row.toggleExpanded()
                }}
                title={row.getIsExpanded() ? 'Collapse' : 'Expand'}
              >
                {row.getIsExpanded() ? '▼' : '▶'}
              </button>
            ) : (
              <span className="mr-1 w-5 shrink-0" />
            )}
            <span className="dicom-value-font min-w-0 truncate text-xs" title={String(getValue())}>
              {String(getValue())}
            </span>
          </div>
        ),
      },
      {
        accessorKey: 'description',
        header: 'Description',
        size: 260,
        minSize: 140,
        maxSize: 640,
        cell: ({ getValue }) => <span className="block truncate">{String(getValue())}</span>,
      },
      {
        accessorKey: 'vr',
        header: 'VR',
        size: 70,
        minSize: 52,
        maxSize: 120,
        cell: ({ row }) => (
          <span
            className="font-mono text-xs"
            title={
              row.original.kind === 'Element' && row.original.inferred_vr
                ? `Stored VR: ${row.original.vr}. Inferred from ${row.original.description === '[Private]' ? 'printable private value' : 'the private creator'}.`
                : undefined
            }
          >
            {row.original.kind === 'Element'
              ? row.original.inferred_vr ?? row.original.vr
              : row.original.kind === 'Sequence'
                ? 'SQ'
                : ''}
          </span>
        ),
      },
      {
        accessorKey: 'value',
        header: 'Value',
        size: 500,
        minSize: 220,
        maxSize: 1200,
        cell: ({ row }) =>
          row.original.kind === 'Element' ? (
            <ValueCell
              element={row.original as DicomElement}
              filePath={openFile.current.filePath}
              documentId={openFile.current.documentId}
              onCommit={(value) => onChange(row.original.path, value)}
            />
          ) : row.original.kind === 'Item' ? (
            <span className="inline-flex items-center rounded bg-blue-100 px-2 py-0.5 text-xs font-medium text-blue-800">
              {row.original.childCount} {row.original.childCount === 1 ? 'tag' : 'tags'}
            </span>
          ) : row.original.kind === 'Sequence' ? (
            <span className="inline-flex items-center rounded bg-white/15 px-2 py-0.5 text-xs font-medium text-white ring-1 ring-white/20">
              {row.original.items.length} {row.original.items.length === 1 ? 'item' : 'items'}
            </span>
          ) : (
            <span className="inline-flex items-center rounded bg-white/15 px-2 py-0.5 text-xs font-medium text-white ring-1 ring-white/20">
              {row.original.childCount} element{row.original.childCount === 1 ? '' : 's'}
            </span>
          ),
      },
      {
        accessorKey: 'length',
        header: 'Length',
        size: 110,
        minSize: 78,
        maxSize: 180,
        cell: ({ getValue }) => {
          const value = Number(getValue())
          if (!Number.isFinite(value)) return null
          return <span className="font-mono text-xs">{value === 4294967295 ? 'Undefined' : value}</span>
        },
      },
    ],
    [onChange],
  )

  const table = useReactTable({
    data: rows,
    columns,
    state: { expanded, columnSizing },
    onExpandedChange: setExpanded,
    onColumnSizingChange: setColumnSizing,
    columnResizeMode: 'onChange',
    getRowId: (row) => row.rowId,
    getSubRows: (row) => row.subRows,
    getRowCanExpand: (row) => row.original.canExpand === true,
    getCoreRowModel: getCoreRowModel(),
    getExpandedRowModel: getExpandedRowModel(),
  })

  useEffect(() => {
    if (!pendingScrollPath) return
    const row = tableScrollRef.current?.querySelector<HTMLElement>(
      `[data-row-path="${rowPathKey(pendingScrollPath)}"]`,
    )
    if (!row) return

    const scrollContainer = tableScrollRef.current
    const header = scrollContainer?.querySelector<HTMLElement>('thead')
    if (!scrollContainer) return

    scrollContainer.scrollTo({
      top: row.offsetTop - (header?.offsetHeight ?? 0),
      behavior: 'smooth',
    })
    setPendingScrollPath(undefined)
  }, [pendingScrollPath, table.getRowModel().rows])

  if (nodes.length === 0) {
    return (
      <div className="flex h-full items-center justify-center rounded border border-dashed border-slate-300 bg-white text-sm text-slate-500">
        Open a DICOM file to inspect and edit tags.
      </div>
    )
  }

  return (
    <div className="flex h-full flex-col overflow-hidden rounded border border-slate-300 bg-white shadow-sm">
      <div className="border-b border-slate-200 bg-slate-50 p-3">
        <div className="flex items-center gap-2">
          <button
            className="shrink-0 rounded bg-blue-700 px-3 py-1.5 text-sm text-white hover:bg-blue-600 disabled:opacity-45"
            disabled={!selectedElement || !canBatchEdit(selectedElement)}
            title="Select an editable standard tag. Private tags do not support batch editing."
            onClick={() => { if (selectedElement && canBatchEdit(selectedElement)) onBatchEdit(selectedElement) }}
          >
            Batch Edit
          </button>
          <input
            className="w-full rounded border border-slate-300 px-3 py-1.5 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search tag key or tag name, e.g. (0010,0010), 300A00B0, PatientName"
          />
          {query ? (
            <button
              className="rounded px-2 py-1 text-xs text-slate-600 hover:bg-slate-200"
              onClick={() => setQuery('')}
            >
              Clear
            </button>
          ) : null}
        </div>
        {query.trim() ? (
          <div className="mt-2 rounded border border-slate-200 bg-white">
            <div className="flex items-center justify-between border-b border-slate-200 px-3 py-1.5 text-xs text-slate-600">
              <span>
                {searching
                  ? 'Searching...'
                  : `${searchResults.length} result${searchResults.length === 1 ? '' : 's'}${searchResults.length === MAX_SEARCH_RESULTS ? '+' : ''}`}
              </span>
              <span>
                {searchResults.length === MAX_SEARCH_RESULTS
                  ? `Showing first ${MAX_SEARCH_RESULTS}. Refine the query to narrow results.`
                  : 'Click a result to reveal it in the table.'}
              </span>
            </div>
            {searching ? (
              <div className="px-3 py-3 text-sm text-slate-500">Searching...</div>
            ) : searchResults.length > 0 ? (
              <div className="max-h-44 overflow-auto">
                {searchResults.map((result) => (
                  <button
                    key={result.path.join('/')}
                    className={`grid w-full grid-cols-[150px_220px_1fr] gap-3 border-b border-slate-100 px-3 py-2 text-left text-xs last:border-b-0 hover:bg-blue-50 ${
                      samePath(result.path, selectedPath) ? 'bg-blue-50' : ''
                    }`}
                    onClick={() => {
                      setExpanded((current) => ({
                        ...(current === true ? {} : current),
                        ...expandedStateForPath(toTableRows(nodes, fileMeta, true), result.path),
                      }))
                      setPendingScrollPath(result.path)
                      onSelect(result.path)
                    }}
                  >
                    <span className="dicom-value-font font-semibold text-slate-900">{result.tag}</span>
                    <span className="truncate text-slate-700">{result.description}</span>
                    <span className="min-w-0 truncate text-slate-500">
                      {result.pathLabel} · {result.value}
                    </span>
                  </button>
                ))}
              </div>
            ) : (
              <div className="px-3 py-3 text-sm text-slate-500">No matching tags.</div>
            )}
          </div>
        ) : null}
      </div>
      <div ref={tableScrollRef} className="min-h-0 flex-1 overflow-auto">
        <table
          className="table-fixed border-collapse text-sm"
          style={{ width: `${table.getTotalSize()}px` }}
        >
          <colgroup>
            {table.getVisibleLeafColumns().map((column) => (
              <col key={column.id} style={{ width: `${column.getSize()}px` }} />
            ))}
          </colgroup>
          <thead className="sticky top-0 z-10 bg-slate-900 text-left text-xs uppercase tracking-wide text-white">
            {table.getHeaderGroups().map((headerGroup) => (
              <tr key={headerGroup.id}>
                {headerGroup.headers.map((header) => (
                  <th
                    key={header.id}
                    className="relative select-none border-r border-slate-700 px-3 py-2 last:border-r-0"
                    style={{ width: `${header.getSize()}px` }}
                  >
                    <div className="truncate pr-2">
                      {flexRender(header.column.columnDef.header, header.getContext())}
                    </div>
                    {header.column.getCanResize() ? (
                      <div
                        className={`absolute right-0 top-0 h-full w-1 cursor-col-resize touch-none bg-transparent hover:bg-blue-400 ${
                          header.column.getIsResizing() ? 'bg-blue-400' : ''
                        }`}
                        onDoubleClick={() => header.column.resetSize()}
                        onMouseDown={header.getResizeHandler()}
                        onTouchStart={header.getResizeHandler()}
                        title="Drag to resize. Double click to reset."
                      />
                    ) : null}
                  </th>
                ))}
              </tr>
            ))}
          </thead>
          <tbody>
            {table.getRowModel().rows.map((row) => (
              <TagRow
                key={row.id}
                row={row}
                selected={samePath(row.original.path, selectedPath)}
                onSelect={onSelect}
                onBatchContextMenu={(element, x, y) => setContextMenu({ element, x, y })}
              />
            ))}
          </tbody>
        </table>
      </div>
      {contextMenu ? (
        <div ref={contextMenuRef} role="menu" className="fixed z-40 rounded border border-slate-200 bg-white p-1 shadow-lg" style={{ left: Math.max(8, Math.min(contextMenu.x, window.innerWidth - 220)), top: Math.max(8, Math.min(contextMenu.y, window.innerHeight - 60)) }}>
          <button autoFocus role="menuitem" className="rounded px-4 py-2 text-sm hover:bg-blue-50" onClick={() => { onBatchEdit(contextMenu.element); setContextMenu(undefined) }}>Batch edit this tag…</button>
        </div>
      ) : null}
    </div>
  )
}

function samePath(left: string[], right?: string[]) {
  if (!right) return false
  return left.length === right.length && left.every((part, index) => part === right[index])
}

function pathStartsWith(path: string[], prefix: string[]) {
  return prefix.length <= path.length && prefix.every((part, index) => part === path[index])
}

function normalizedTagKey(value: string) {
  return value.replace(/[^0-9A-Fa-f]/g, '').toUpperCase()
}

function compactSearchText(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]/g, '')
}

function displayPath(path: string[]) {
  return path
    .map((part) => {
      const itemMatch = /^Item#(\d+)$/.exec(part)
      return itemMatch ? `Item #${Number(itemMatch[1]) + 1}` : part
    })
    .join(' / ')
}

function rowPathKey(path: string[]) {
  return path.map((part) => encodeURIComponent(part)).join('/')
}

function tagIndent(depth: number) {
  return Math.min(depth, MAX_TAG_INDENT_DEPTH) * INDENT_WIDTH
}

function rowValue(row: TableDicomRow) {
  if (row.kind === 'Element') return valuePreview(row.value).text || '-'
  if (row.kind === 'Sequence') return `${row.items.length} item${row.items.length === 1 ? '' : 's'}`
  if (row.kind === 'FileMeta') return `${row.childCount} element${row.childCount === 1 ? '' : 's'}`
  return `${row.childCount} tag${row.childCount === 1 ? '' : 's'}`
}

function searchRows(nodes: DicomNode[], fileMeta: DicomNode[], query: string) {
  const textNeedle = query.trim().toLowerCase()
  const compactNeedle = compactSearchText(query)
  const tagNeedle = normalizedTagKey(query)
  if (!textNeedle && !tagNeedle) return []
  // Every row, collapsed or not.
  const rows = toTableRows(nodes, fileMeta, true)

  const results: Array<{
    tag: string
    description: string
    value: string
    path: string[]
    pathLabel: string
  }> = []

  function visit(nextRows: TableDicomRow[]) {
    for (const row of nextRows) {
      if (results.length >= MAX_SEARCH_RESULTS) return
      const tagMatch = tagNeedle.length > 0 && normalizedTagKey(row.tag).includes(tagNeedle)
      const nameMatch = textNeedle.length > 0
        && (row.description.toLowerCase().includes(textNeedle)
          || compactSearchText(row.description).includes(compactNeedle))
      if (tagMatch || nameMatch) {
        results.push({
          tag: row.tag,
          description: row.description,
          value: rowValue(row),
          path: row.path,
          pathLabel: displayPath(row.path),
        })
      }
      if (row.subRows) visit(row.subRows)
    }
  }

  visit(rows)
  return results
}

function expandedStateForPath(rows: TableDicomRow[], path: string[]) {
  const next: Record<string, boolean> = {}

  function visit(nextRows: TableDicomRow[], ancestors: string[]): boolean {
    for (const row of nextRows) {
      if (samePath(row.path, path)) {
        for (const rowId of ancestors) next[rowId] = true
        return true
      }

      if (row.subRows && pathStartsWith(path, row.path)) {
        if (visit(row.subRows, [...ancestors, row.rowId])) return true
      }
    }
    return false
  }

  visit(rows, [])
  return next
}

/** Whether the row is expanded in `expanded` (`true` expands every row). */
function isExpanded(expanded: ExpandedState, rowId: string) {
  return expanded === true || expanded[rowId] === true
}

/**
 * The table rows, with the rows inside sequences, items and the file meta information
 * only for those expanded (`true` builds them all).
 */
function toTableRows(nodes: DicomNode[], fileMeta: DicomNode[], expanded: ExpandedState): TableDicomRow[] {
  const rows = toDatasetRows(nodes, expanded)
  if (fileMeta.length === 0) return rows
  const fileMetaId = 'FileMetaInformation'

  return [
    {
      kind: 'FileMeta',
      tag: 'File Meta',
      description: 'File Meta Information',
      length: Number.NaN,
      path: ['FileMetaInformation'],
      rowId: fileMetaId,
      depth: 0,
      childCount: fileMeta.length,
      canExpand: fileMeta.length > 0,
      subRows: isExpanded(expanded, fileMetaId) ? toDatasetRows(fileMeta, expanded, 1) : [],
    },
    ...rows,
  ]
}

function toDatasetRows(
  nodes: DicomNode[],
  expanded: ExpandedState,
  depth = 0,
  itemIndex?: number,
): TableDicomRow[] {
  const privateElement = privateElementLookup(nodes)
  return nodes.map((node, index) => {
    const rowId = `${node.path.join('/')}:${index}`
    // Taken from the creator every time, so that the name follows edits of the creator.
    const known = privateElement(node.tag)
    const description = known ? `[Private] ${known.name}` : node.description
    if (node.kind === 'Element') {
      return {
        ...node,
        description,
        ...(known && node.vr === 'UN' ? { inferred_vr: `${known.vr}?` } : {}),
        rowId,
        depth,
        itemIndex,
      }
    }

    return {
      ...node,
      description,
      rowId,
      depth,
      itemIndex,
      canExpand: node.items.length > 0,
      subRows: !isExpanded(expanded, rowId) ? [] : node.items.map((item, sequenceItemIndex) => {
        const itemPath = [...node.path, `Item#${sequenceItemIndex}`]
        const itemRowId = `${itemPath.join('/')}`
        return {
          kind: 'Item',
          tag: `Item #${sequenceItemIndex + 1}`,
          description: `${description} item ${sequenceItemIndex + 1}`,
          length: item.length,
          path: itemPath,
          rowId: itemRowId,
          depth: depth + 1,
          itemIndex: sequenceItemIndex,
          childCount: item.length,
          canExpand: item.length > 0,
          subRows: isExpanded(expanded, itemRowId)
            ? toDatasetRows(item, expanded, depth + 2, sequenceItemIndex)
            : [],
        }
      }),
    }
  })
}
