import { useMemo, useRef, useState } from 'react'
import { directionProblems, patientPositionProblem, possibleOxrayNotice, roomCamera, roomScene, sourceArc } from '../data/beamDirection'
import { apply, visibleFaces } from '../data/scene3d'
import type { Face, Vec3 } from '../data/scene3d'
import type { RtPlanBeam, RtPlanControlPoint } from '../types/dicom'

type Props = {
  beam: RtPlanBeam
  controlPoint: RtPlanControlPoint
}

const CAMERAS = [
  { name: 'Oblique', yaw: -40, pitch: 25 },
  { name: 'Front', yaw: 0, pitch: 0 },
  { name: 'Top', yaw: 0, pitch: 90 },
]

// SVG units per length in the scene.
const UNIT = 100
const CENTER: Vec3 = [0, -0.3, -0.05]

type Point = [number, number]

const pointList = (points: Point[]) => points.map((point) => point.map((value) => value.toFixed(2)).join(',')).join(' ')

/** Faces of a 3D figure, with the origin of the scene at (0, 0). */
export function FigureFaces({ faces, unit }: { faces: Face[]; unit: number }) {
  return (
    <g stroke="rgb(0 0 0 / 0.6)" strokeWidth="0.7" strokeLinejoin="round">
      {faces.map((face, index) => (face.kind === 'circle' ? (
        <circle key={index} data-part={face.name} cx={face.center[0] * unit} cy={-face.center[1] * unit} r={face.radius * unit} fill={face.color} />
      ) : (
        <polygon
          key={index}
          data-part={face.name}
          points={pointList(face.points.map(([right, up]) => [right * unit, -up * unit]))}
          fill={face.color}
        />
      )))}
    </g>
  )
}

/** An arrow head at the end of a line, or undefined for a line that is seen end-on. */
function arrowHead(from: Point, to: Point, size: number): Point[] | undefined {
  if (Math.hypot(to[0] - from[0], to[1] - from[1]) < size / 4) return undefined
  const angle = Math.atan2(to[1] - from[1], to[0] - from[0])
  const side = (turn: number): Point => [to[0] - size * Math.cos(angle + turn), to[1] - size * Math.sin(angle + turn)]
  return [to, side(0.45), side(-0.45)]
}

export default function BeamDirectionView({ beam, controlPoint }: Props) {
  const [camera, setCamera] = useState({ yaw: CAMERAS[0].yaw, pitch: CAMERAS[0].pitch })
  const dragRef = useRef<{ x: number; y: number }>()
  const problems = useMemo(() => directionProblems(beam, controlPoint), [beam, controlPoint])
  const arc = useMemo(() => sourceArc(beam), [beam])
  const scene = useMemo(
    () => (problems.length === 0 ? roomScene(beam, controlPoint) : undefined),
    [beam, controlPoint, problems],
  )

  const oxrayText = possibleOxrayNotice(beam, scene !== undefined)
  const oxrayNotice = oxrayText ? (
    <div className="mb-2 rounded border border-amber-300 bg-amber-50 px-2 py-1.5 text-xs text-amber-800">{oxrayText}</div>
  ) : null

  if (!scene) {
    return (
      <div>
        {oxrayNotice}
        <div className="rounded bg-slate-900 p-3 text-xs text-amber-200" data-testid="beam-direction-problems">
          <div className="font-medium">The beam direction cannot be shown.</div>
          <ul className="mt-1 list-inside list-disc">
            {problems.map((problem) => <li key={problem}>{problem}</li>)}
          </ul>
        </div>
      </div>
    )
  }

  const rotation = roomCamera(camera)
  const center = apply(rotation, CENTER)
  const project = (point: Vec3): Point => {
    const [right, up] = apply(rotation, point)
    return [right * UNIT, -up * UNIT]
  }
  const faces = visibleFaces(scene.parts, rotation)
  const [axisStart, axisEnd] = scene.axis.map(project)
  const axisHead = arrowHead(axisStart, axisEnd, 12)
  const near = scene.field?.near.map(project)
  const far = scene.field?.far.map(project)
  const arcPoints = arc.path?.map(project)
  // The arc behind the isocenter is drawn fainter. Neighbouring pieces share a point.
  const arcPieces: { back: boolean; points: Point[] }[] = []
  arc.path?.slice(1).forEach((point, index) => {
    const back = apply(rotation, point)[2] + apply(rotation, arc.path![index])[2] < -1e-9
    const last = arcPieces[arcPieces.length - 1]
    if (last && last.back === back) last.points.push(arcPoints![index + 1])
    else arcPieces.push({ back, points: [arcPoints![index], arcPoints![index + 1]] })
  })
  const arcEnd = arcPoints?.[arcPoints.length - 1]
  const arcTail = arcEnd && [...arcPoints].reverse().find(([x, y]) => Math.hypot(x - arcEnd[0], y - arcEnd[1]) > 6)
  const arcHead = arcEnd && arcTail && arrowHead(arcTail, arcEnd, 11)
  const notices = [patientPositionProblem(beam), arc.problem].filter((notice) => notice !== undefined)

  return (
    <div>
      {oxrayNotice}
      <svg
        className="h-60 w-full touch-none select-none rounded bg-slate-900"
        style={{ cursor: 'grab' }}
        viewBox={`${center[0] * UNIT - 150} ${-center[1] * UNIT - 145} 300 290`}
        role="group"
        aria-label="Beam direction"
        onPointerDown={(event) => {
          dragRef.current = { x: event.clientX, y: event.clientY }
          event.currentTarget.setPointerCapture(event.pointerId)
        }}
        onPointerMove={(event) => {
          if (!dragRef.current) return
          const dx = event.clientX - dragRef.current.x
          const dy = event.clientY - dragRef.current.y
          dragRef.current = { x: event.clientX, y: event.clientY }
          setCamera((value) => ({
            yaw: value.yaw + dx * 0.5,
            pitch: Math.min(90, Math.max(-90, value.pitch + dy * 0.5)),
          }))
        }}
        onPointerUp={(event) => {
          dragRef.current = undefined
          event.currentTarget.releasePointerCapture(event.pointerId)
        }}
        onPointerCancel={() => {
          dragRef.current = undefined
        }}
      >
        <FigureFaces faces={faces} unit={UNIT} />
        {/* The beam and its arc are drawn over the room, so that nothing hides them. */}
        {arcPieces.map((piece, index) => (
          <polyline
            key={index}
            data-testid="beam-arc"
            points={pointList(piece.points)}
            fill="none"
            stroke="#34d399"
            strokeWidth="2.5"
            opacity={piece.back ? 0.5 : 1}
          />
        ))}
        {arcPoints ? <circle cx={arcPoints[0][0]} cy={arcPoints[0][1]} r="4" fill="#34d399" /> : null}
        {arcHead ? <polygon points={pointList(arcHead)} fill="#34d399" /> : null}
        {near && far ? (
          <g data-testid="beam-field">
            {far.map((corner, index) => {
              const next = (index + 1) % far.length
              return <polygon key={index} points={pointList([near[index], near[next], far[next], corner])} fill="#38bdf855" />
            })}
            <polygon points={pointList(far)} fill="none" stroke="#38bdf8" strokeWidth="1" />
          </g>
        ) : null}
        <line
          data-testid="beam-axis"
          x1={axisStart[0]}
          y1={axisStart[1]}
          x2={axisEnd[0]}
          y2={axisEnd[1]}
          stroke="#ffffff"
          strokeWidth="2.5"
        />
        {axisHead ? (
          <polygon points={pointList(axisHead)} fill="#ffffff" />
        ) : (
          <circle cx={axisEnd[0]} cy={axisEnd[1]} r="5" fill="none" stroke="#ffffff" strokeWidth="2" />
        )}
        {beam.has_gimbal ? (
          <circle data-testid="isocenter" cx="0" cy="0" r="2.5" fill="#f87171" stroke="#ffffff" strokeWidth="0.7" />
        ) : null}
      </svg>
      <div className="mt-2 flex gap-1">
        {CAMERAS.map(({ name, yaw, pitch }) => (
          <button
            key={name}
            className="rounded border border-slate-300 px-2 py-0.5 text-xs text-slate-700 hover:bg-slate-100"
            onClick={() => setCamera({ yaw, pitch })}
          >
            {name}
          </button>
        ))}
      </div>
      {notices.map((notice) => (
        <div key={notice} className="mt-2 text-xs text-amber-700">{notice}</div>
      ))}
    </div>
  )
}
