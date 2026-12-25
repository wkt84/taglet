import { useEffect, useMemo, useRef, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { arcText, orientationLabels, patientToBev, signedAngle } from '../data/beamDirection'
import { findDeviceDefinition, jawPositions, leafPairBoundaries, mlcAxis, planExtent } from '../data/bevGeometry'
import { MANNEQUIN, visibleFaces } from '../data/scene3d'
import type {
  RtPlanBeam,
  RtPlanBevInfo,
  RtPlanControlPoint,
  RtPlanNumber,
} from '../types/dicom'
import BeamDirectionView, { FigureFaces } from './BeamDirectionView'

type Props = {
  onClose: () => void
}

type BevView = {
  zoom: number
  pan: { x: number; y: number }
}

const FIT_VIEW: BevView = { zoom: 1, pan: { x: 0, y: 0 } }

function valueText(value: unknown) {
  if (value === undefined || value === null || value === '') return '-'
  return String(value)
}

function numberText(number: RtPlanNumber | undefined, signed = false) {
  const value = number?.value
  const text = number?.unreadable ? 'Unreadable' : valueText(signed && typeof value === 'number' ? signedAngle(value) : value)
  return number?.inherited && text !== '-' ? `${text} (inherited)` : text
}

function beamLabel(beam: RtPlanBeam) {
  const number = beam.beam_number ?? beam.beam_index + 1
  return `Beam ${number}${beam.beam_name ? ` - ${beam.beam_name}` : ''}`
}

function controlPointLabel(controlPoint: RtPlanControlPoint) {
  const index = controlPoint.nominal_index ?? controlPoint.control_point_index
  return `Control Point ${index}`
}

function pointsToSvg(value: number, extent: number, size: number) {
  return size / 2 + (value / extent) * (size / 2)
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value))
}

function zoomBy(value: number, factor: number) {
  return clamp(value * factor, 0.5, 8)
}

function gridValues(extent: number, step: number) {
  const start = Math.ceil(-extent / step) * step
  const end = Math.floor(extent / step) * step
  const values = []
  for (let value = start; value <= end; value += step) {
    values.push(value)
  }
  return values
}

type BevCanvasProps = {
  beam: RtPlanBeam
  controlPoint: RtPlanControlPoint
  extent: number
  view: BevView
  onViewChange: (update: (view: BevView) => BevView) => void
}

function BevCanvas({ beam, controlPoint, extent, view, onViewChange }: BevCanvasProps) {
  const size = 560
  const dragStartRef = useRef<{ x: number; y: number }>()
  const { zoom, pan } = view
  const changeZoom = (factor: number) => onViewChange((value) => ({ ...value, zoom: zoomBy(value.zoom, factor) }))
  const mlcDevices = controlPoint.devices.filter((device) => mlcAxis(device.device_type))
  // Without a collimator angle the field is drawn unrotated, and the patient is not shown with it.
  const collimatorValue = controlPoint.collimator_angle.value
  const collimatorAngle = collimatorValue ?? 0
  const patientToView = typeof collimatorValue === 'number' ? patientToBev(beam, controlPoint) : undefined
  const labels = patientToView && orientationLabels(patientToView)
  const jawX = jawPositions(controlPoint, 'X')
  const jawY = jawPositions(controlPoint, 'Y')
  // Without jaw positions the band runs across the whole view, and no edge is drawn on that axis.
  const left = jawX ? pointsToSvg(jawX[0], extent, size) : 0
  const right = jawX ? pointsToSvg(jawX[1], extent, size) : size
  const top = jawY ? pointsToSvg(-jawY[1], extent, size) : 0
  const bottom = jawY ? pointsToSvg(-jawY[0], extent, size) : size
  const mlcLeaves = mlcDevices.map((device) => (
    leafPairBoundaries(findDeviceDefinition(beam, device.device_type), device)
  ))
  const notices = [
    ...(typeof collimatorValue === 'number' ? [] : ['Collimator angle: missing or unreadable, field drawn unrotated']),
    ...(jawX ? [] : ['X jaw: not drawn (no valid positions in the plan)']),
    ...(jawY ? [] : ['Y jaw: not drawn (no valid positions in the plan)']),
    ...mlcDevices.flatMap((device, index) => (
      mlcLeaves[index] ? [] : [`${device.device_type}: not drawn (leaf boundaries are missing or do not match the positions)`]
    )),
  ]
  const svgRotationAngle = -collimatorAngle
  const viewBoxSize = size / zoom
  const viewBoxX = (size - viewBoxSize) / 2 - pan.x
  const viewBoxY = (size - viewBoxSize) / 2 - pan.y
  const grid = gridValues(extent, 10)

  return (
    <div className="relative h-full w-full bg-slate-950">
      <div className="absolute right-3 top-3 z-10 flex items-center gap-1 rounded bg-slate-900/85 p-1 text-xs text-slate-100 shadow">
        <button className="rounded px-2 py-1 hover:bg-slate-700" onClick={() => changeZoom(1.25)}>+</button>
        <button className="rounded px-2 py-1 hover:bg-slate-700" onClick={() => changeZoom(0.8)}>-</button>
        <button
          className="rounded px-2 py-1 hover:bg-slate-700"
          onClick={() => onViewChange(() => FIT_VIEW)}
        >
          Fit
        </button>
        <span className="px-2 text-slate-300">{Math.round(zoom * 100)}%</span>
      </div>
      <svg
        className="h-full w-full touch-none select-none bg-slate-950"
        viewBox={`${viewBoxX} ${viewBoxY} ${viewBoxSize} ${viewBoxSize}`}
        role="img"
        onWheel={(event) => {
          event.preventDefault()
          changeZoom(event.deltaY < 0 ? 1.12 : 1 / 1.12)
        }}
        onPointerDown={(event) => {
          dragStartRef.current = { x: event.clientX, y: event.clientY }
          event.currentTarget.setPointerCapture(event.pointerId)
        }}
        onPointerMove={(event) => {
          if (!dragStartRef.current) return
          const bounds = event.currentTarget.getBoundingClientRect()
          const unitPerPixel = viewBoxSize / Math.max(1, Math.min(bounds.width, bounds.height))
          const dx = event.clientX - dragStartRef.current.x
          const dy = event.clientY - dragStartRef.current.y
          dragStartRef.current = { x: event.clientX, y: event.clientY }
          onViewChange((value) => ({
            ...value,
            pan: { x: value.pan.x + dx * unitPerPixel, y: value.pan.y + dy * unitPerPixel },
          }))
        }}
        onPointerUp={(event) => {
          dragStartRef.current = undefined
          event.currentTarget.releasePointerCapture(event.pointerId)
        }}
        onPointerCancel={() => {
          dragStartRef.current = undefined
        }}
      >
        <rect width={size} height={size} fill="#020617" />
        <g transform={`rotate(${svgRotationAngle} ${size / 2} ${size / 2})`}>
          {grid.map((value) => {
            const position = pointsToSvg(value, extent, size)
            const major = value % 50 === 0
            return (
              <g key={`grid-${value}`}>
                <line x1={position} y1="0" x2={position} y2={size} stroke={major ? '#475569' : '#1e293b'} strokeWidth={major ? 1 : 0.5} />
                <line x1="0" y1={pointsToSvg(-value, extent, size)} x2={size} y2={pointsToSvg(-value, extent, size)} stroke={major ? '#475569' : '#1e293b'} strokeWidth={major ? 1 : 0.5} />
              </g>
            )
          })}
          <line x1={size / 2} y1="0" x2={size / 2} y2={size} stroke="#64748b" strokeWidth="1.5" />
          <line x1="0" y1={size / 2} x2={size} y2={size / 2} stroke="#64748b" strokeWidth="1.5" />
          {mlcDevices.map((mlcDevice, deviceIndex) => {
            const normalizedType = mlcDevice.device_type.toUpperCase()
            const axis = mlcAxis(normalizedType)
            const leafBoundaries = mlcLeaves[deviceIndex]
            const fill = deviceIndex % 2 === 0 ? '#f59e0b66' : '#a855f766'
            if (!axis || !leafBoundaries) return null
            const mlcPairs = leafBoundaries.length

            return Array.from({ length: mlcPairs }, (_, index) => {
              const bank1 = mlcDevice.positions[index]
              const bank2 = mlcDevice.positions[index + mlcPairs]
              const [boundary1, boundary2] = leafBoundaries[index]
              if (axis === 'Y') {
                const leafLeft = clamp(
                  Math.min(pointsToSvg(boundary1, extent, size), pointsToSvg(boundary2, extent, size)),
                  0,
                  size,
                )
                const leafRight = clamp(
                  Math.max(pointsToSvg(boundary1, extent, size), pointsToSvg(boundary2, extent, size)),
                  0,
                  size,
                )
                const apertureTop = clamp(
                  Math.min(pointsToSvg(-bank1, extent, size), pointsToSvg(-bank2, extent, size)),
                  0,
                  size,
                )
                const apertureBottom = clamp(
                  Math.max(pointsToSvg(-bank1, extent, size), pointsToSvg(-bank2, extent, size)),
                  0,
                  size,
                )
                return (
                  <g key={`${normalizedType}-${index}`}>
                    <rect x={leafLeft} y={0} width={Math.max(0, leafRight - leafLeft)} height={Math.max(0, apertureTop)} fill={fill} />
                    <rect x={leafLeft} y={apertureBottom} width={Math.max(0, leafRight - leafLeft)} height={Math.max(0, size - apertureBottom)} fill={fill} />
                  </g>
                )
              }

              const leafTop = clamp(
                Math.min(pointsToSvg(-boundary1, extent, size), pointsToSvg(-boundary2, extent, size)),
                0,
                size,
              )
              const leafBottom = clamp(
                Math.max(pointsToSvg(-boundary1, extent, size), pointsToSvg(-boundary2, extent, size)),
                0,
                size,
              )
              const apertureLeft = clamp(
                Math.min(pointsToSvg(bank1, extent, size), pointsToSvg(bank2, extent, size)),
                0,
                size,
              )
              const apertureRight = clamp(
                Math.max(pointsToSvg(bank1, extent, size), pointsToSvg(bank2, extent, size)),
                0,
                size,
              )
              return (
                <g key={`${normalizedType}-${index}`}>
                  <rect x={0} y={leafTop} width={Math.max(0, apertureLeft)} height={Math.max(0, leafBottom - leafTop)} fill={fill} />
                  <rect x={apertureRight} y={leafTop} width={Math.max(0, size - apertureRight)} height={Math.max(0, leafBottom - leafTop)} fill={fill} />
                </g>
              )
            })
          })}
          {jawX || jawY ? (
            <rect
              x={left}
              y={top}
              width={Math.max(1, right - left)}
              height={Math.max(1, bottom - top)}
              fill="#38bdf82a"
              stroke={jawX && jawY ? '#38bdf8' : 'none'}
              strokeWidth="2"
            />
          ) : null}
          {jawX && !jawY ? jawX.map((value, index) => {
            const position = pointsToSvg(value, extent, size)
            return <line key={index} data-jaw="X" x1={position} y1="0" x2={position} y2={size} stroke="#38bdf8" strokeWidth="2" />
          }) : null}
          {jawY && !jawX ? jawY.map((value, index) => {
            const position = pointsToSvg(-value, extent, size)
            return <line key={index} data-jaw="Y" x1="0" y1={position} x2={size} y2={position} stroke="#38bdf8" strokeWidth="2" />
          }) : null}
        </g>
        {collimatorAngle ? (
          <text x="12" y="44" fill="#cbd5e1" fontSize="13">
            Collimator {collimatorAngle} deg
          </text>
        ) : null}
        <text x="12" y="24" fill="#cbd5e1" fontSize="13">
          +/- {extent} mm
        </text>
      </svg>
      {labels ? (
        <div className="pointer-events-none text-sm font-semibold text-white" data-testid="bev-orientation">
          {([
            ['top', labels.top, 'left-1/2 top-2 -translate-x-1/2'],
            ['bottom', labels.bottom, 'bottom-2 left-1/2 -translate-x-1/2'],
            ['left', labels.left, 'left-2 top-1/2 -translate-y-1/2'],
            ['right', labels.right, 'right-2 top-1/2 -translate-y-1/2'],
          ]).map(([edge, label, position]) => (
            <span key={edge} data-edge={edge} className={`absolute rounded bg-slate-900/85 px-1.5 ${position}`}>{label}</span>
          ))}
        </div>
      ) : null}
      <div className="pointer-events-none absolute bottom-3 left-3 flex max-w-[45%] flex-col items-start gap-2">
        {notices.length > 0 ? (
          <ul className="rounded bg-slate-900/85 px-2 py-1 text-xs text-amber-200">
            {notices.map((notice) => <li key={notice}>{notice}</li>)}
          </ul>
        ) : null}
        {patientToView ? (
          <svg className="h-24 w-24 rounded bg-slate-900/85" viewBox="-60 -60 120 120" role="group" aria-label="Patient seen from the source">
            <FigureFaces faces={visibleFaces(MANNEQUIN, patientToView)} unit={100} />
          </svg>
        ) : null}
      </div>
    </div>
  )
}

export default function BevViewer({ onClose }: Props) {
  const [info, setInfo] = useState<RtPlanBevInfo>()
  const [beamIndex, setBeamIndex] = useState(0)
  const [controlPointIndex, setControlPointIndex] = useState(0)
  // Kept here rather than in BevCanvas so that all beams of the plan share the zoom and position.
  const [view, setView] = useState(FIT_VIEW)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string>()

  useEffect(() => {
    let canceled = false
    setLoading(true)
    setError(undefined)
    invoke<RtPlanBevInfo>('get_rt_plan_bev_info')
      .then((value) => {
        if (!canceled) {
          setInfo(value)
          setBeamIndex(0)
          setControlPointIndex(0)
          setView(FIT_VIEW)
        }
      })
      .catch((error) => {
        if (!canceled) setError(String(error))
      })
      .finally(() => {
        if (!canceled) setLoading(false)
      })

    return () => {
      canceled = true
    }
  }, [])

  const selectedBeam = info?.beams[beamIndex]
  const extent = useMemo(() => planExtent(info?.beams ?? []), [info])
  const selectedControlPoint = selectedBeam?.control_points[controlPointIndex]
  const arc = useMemo(() => (selectedBeam ? arcText(selectedBeam) : undefined), [selectedBeam])
  const deviceSummary = useMemo(
    () => selectedControlPoint?.devices.map((device) => (
      `${device.device_type}: ${device.positions.length}${device.inherited ? ' inherited' : ''}`
    )).join(', '),
    [selectedControlPoint],
  )

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
      <div className="flex h-[82vh] w-full max-w-6xl flex-col rounded bg-white shadow-xl">
        <div className="flex items-center border-b border-slate-200 px-4 py-3">
          <h2 className="flex-1 text-base font-semibold">BEV Viewer</h2>
          <button className="rounded px-2 py-1 text-sm text-slate-600 hover:bg-slate-100" onClick={onClose}>
            Close
          </button>
        </div>

        <div className="grid min-h-0 flex-1 grid-cols-[1fr_340px] gap-4 p-4">
          <section className="flex min-h-0 items-center justify-center overflow-hidden rounded border border-slate-300 bg-slate-950 text-slate-300">
            {loading ? (
              <span className="text-sm">Loading RT Plan...</span>
            ) : error ? (
              <span className="max-w-md text-sm text-red-300">{error}</span>
            ) : info?.supported && selectedControlPoint ? (
              <BevCanvas
                beam={selectedBeam}
                controlPoint={selectedControlPoint}
                extent={extent}
                view={view}
                onViewChange={setView}
              />
            ) : (
              <div className="max-w-md text-center text-sm">
                <div className="font-medium">BEV is not available.</div>
                <div className="mt-2 text-slate-400">{info?.unsupported_reason ?? 'Unknown reason'}</div>
              </div>
            )}
          </section>

          <aside className="min-h-0 overflow-auto rounded border border-slate-200">
            <div className="border-b border-slate-200 bg-slate-50 px-3 py-2 text-sm font-semibold">
              Plan Controls
            </div>
            <div className="space-y-4 p-3 text-sm">
              <label className="block text-xs text-slate-600">
                Beam
                <select
                  className="mt-1 w-full rounded border border-slate-300 px-2 py-1 text-sm"
                  disabled={!info?.supported}
                  value={beamIndex}
                  onChange={(event) => {
                    setBeamIndex(Number(event.target.value))
                    setControlPointIndex(0)
                  }}
                >
                  {info?.beams.map((beam, index) => (
                    <option key={beam.beam_index} value={index}>
                      {beamLabel(beam)}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block text-xs text-slate-600">
                Control Point
                <select
                  className="mt-1 w-full rounded border border-slate-300 px-2 py-1 text-sm"
                  disabled={!selectedBeam}
                  value={controlPointIndex}
                  onChange={(event) => setControlPointIndex(Number(event.target.value))}
                >
                  {selectedBeam?.control_points.map((controlPoint, index) => (
                    <option key={controlPoint.control_point_index} value={index}>
                      {controlPointLabel(controlPoint)}
                    </option>
                  ))}
                </select>
              </label>

              {selectedBeam && selectedControlPoint ? (
                <section>
                  <div className="mb-2 font-semibold">Beam Direction</div>
                  <BeamDirectionView beam={selectedBeam} controlPoint={selectedControlPoint} />
                </section>
              ) : null}

              <section>
                <div className="mb-2 font-semibold">Geometry</div>
                <dl className="grid grid-cols-[130px_1fr] gap-x-3 gap-y-2">
                  <dt className="text-slate-500">Modality</dt>
                  <dd>{valueText(info?.modality)}</dd>
                  <dt className="text-slate-500">Beam Number</dt>
                  <dd>{valueText(selectedBeam?.beam_number)}</dd>
                  <dt className="text-slate-500">Beam Name</dt>
                  <dd>{valueText(selectedBeam?.beam_name)}</dd>
                  <dt className="text-slate-500">Patient Position</dt>
                  <dd>{valueText(selectedBeam?.patient_position)}</dd>
                  <dt className="text-slate-500">Gantry</dt>
                  <dd>{numberText(selectedControlPoint?.gantry_angle)}</dd>
                  {arc ? (
                    <>
                      <dt className="text-slate-500">Arc</dt>
                      <dd>{arc}</dd>
                    </>
                  ) : null}
                  <dt className="text-slate-500">Collimator</dt>
                  <dd>{numberText(selectedControlPoint?.collimator_angle)}</dd>
                  <dt className="text-slate-500">{selectedBeam?.has_gimbal ? 'Ring' : 'Couch'}</dt>
                  <dd>{numberText(selectedControlPoint?.couch_angle)}</dd>
                  {selectedBeam?.has_gimbal ? (
                    <>
                      <dt className="text-slate-500">Gimbal Pan</dt>
                      <dd>{numberText(selectedControlPoint?.gimbal_pan_angle, true)}</dd>
                      <dt className="text-slate-500">Gimbal Tilt</dt>
                      <dd>{numberText(selectedControlPoint?.gimbal_tilt_angle, true)}</dd>
                    </>
                  ) : null}
                  <dt className="text-slate-500">Devices</dt>
                  <dd>{valueText(deviceSummary)}</dd>
                </dl>
              </section>
            </div>
          </aside>
        </div>
      </div>
    </div>
  )
}
