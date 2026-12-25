// Small shaded 3D figures (boxes and spheres), drawn as SVG from back to front.

export type Vec3 = readonly [number, number, number]
/** 3 x 3 matrix, row by row. */
export type Mat3 = readonly [number, number, number, number, number, number, number, number, number]
export type Placement = { rotation: Mat3; offset?: Vec3 }
export type Part = { name: string; color: string; place?: Placement } & (
  | { kind: 'box'; min: Vec3; max: Vec3 }
  | { kind: 'sphere'; center: Vec3; radius: number }
)
/** A visible face in screen coordinates (right, up). */
export type Face = { name: string; color: string; depth: number } & (
  | { kind: 'polygon'; points: [number, number][] }
  | { kind: 'circle'; center: [number, number]; radius: number }
)

const radians = (degrees: number) => (degrees * Math.PI) / 180

export function rotationX(degrees: number): Mat3 {
  const c = Math.cos(radians(degrees))
  const s = Math.sin(radians(degrees))
  return [1, 0, 0, 0, c, -s, 0, s, c]
}

export function rotationY(degrees: number): Mat3 {
  const c = Math.cos(radians(degrees))
  const s = Math.sin(radians(degrees))
  return [c, 0, s, 0, 1, 0, -s, 0, c]
}

export function rotationZ(degrees: number): Mat3 {
  const c = Math.cos(radians(degrees))
  const s = Math.sin(radians(degrees))
  return [c, -s, 0, s, c, 0, 0, 0, 1]
}

export function multiply(a: Mat3, b: Mat3): Mat3 {
  const cell = (row: number, column: number) => (
    a[row * 3] * b[column] + a[row * 3 + 1] * b[3 + column] + a[row * 3 + 2] * b[6 + column]
  )
  return [cell(0, 0), cell(0, 1), cell(0, 2), cell(1, 0), cell(1, 1), cell(1, 2), cell(2, 0), cell(2, 1), cell(2, 2)]
}

/** The inverse of a rotation. */
export function transpose(m: Mat3): Mat3 {
  return [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]]
}

export function apply(m: Mat3, [x, y, z]: Vec3): Vec3 {
  return [
    m[0] * x + m[1] * y + m[2] * z,
    m[3] * x + m[4] * y + m[5] * z,
    m[6] * x + m[7] * y + m[8] * z,
  ]
}

export function add(a: Vec3, b: Vec3): Vec3 {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
}

export function scale(m: Mat3, factor: number): Mat3 {
  return m.map((value) => value * factor) as unknown as Mat3
}

function placed(place: Placement | undefined, point: Vec3): Vec3 {
  if (!place) return point
  const rotated = apply(place.rotation, point)
  return place.offset ? add(rotated, place.offset) : rotated
}

const BOX_FACES: { normal: Vec3; corners: Vec3[] }[] = [
  { normal: [-1, 0, 0], corners: [[0, 0, 0], [0, 1, 0], [0, 1, 1], [0, 0, 1]] },
  { normal: [1, 0, 0], corners: [[1, 0, 0], [1, 0, 1], [1, 1, 1], [1, 1, 0]] },
  { normal: [0, -1, 0], corners: [[0, 0, 0], [0, 0, 1], [1, 0, 1], [1, 0, 0]] },
  { normal: [0, 1, 0], corners: [[0, 1, 0], [1, 1, 0], [1, 1, 1], [0, 1, 1]] },
  { normal: [0, 0, -1], corners: [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0]] },
  { normal: [0, 0, 1], corners: [[0, 0, 1], [0, 1, 1], [1, 1, 1], [1, 0, 1]] },
]

function shaded(color: string, shade: number) {
  const channels = [1, 3, 5].map((start) => Math.round(Number.parseInt(color.slice(start, start + 2), 16) * shade))
  return `rgb(${channels.join(', ')})`
}

/**
 * The faces of the parts that a camera sees, from back to front. The camera turns the
 * coordinates of the scene into (right, up, towards the viewer), without perspective.
 */
export function visibleFaces(parts: readonly Part[], camera: Mat3): Face[] {
  const faces: Face[] = []
  for (const part of parts) {
    if (part.kind === 'sphere') {
      const center = apply(camera, placed(part.place, part.center))
      const size = part.place ? Math.hypot(...apply(part.place.rotation, [1, 0, 0])) : 1
      faces.push({
        kind: 'circle',
        name: part.name,
        color: shaded(part.color, 1),
        depth: center[2],
        center: [center[0], center[1]],
        radius: part.radius * size,
      })
      continue
    }
    for (const face of BOX_FACES) {
      const normal = apply(camera, part.place ? apply(part.place.rotation, face.normal) : face.normal)
      const facing = normal[2] / (Math.hypot(...normal) || 1)
      if (facing <= 1e-6) continue
      const points = face.corners.map((corner) => apply(camera, placed(part.place, [
        corner[0] ? part.max[0] : part.min[0],
        corner[1] ? part.max[1] : part.min[1],
        corner[2] ? part.max[2] : part.min[2],
      ])))
      faces.push({
        kind: 'polygon',
        name: part.name,
        color: shaded(part.color, 0.45 + 0.55 * facing),
        depth: points.reduce((sum, point) => sum + point[2], 0) / points.length,
        points: points.map(([right, up]) => [right, up]),
      })
    }
  }
  return faces.sort((a, b) => a.depth - b.depth)
}

const box = (name: string, color: string, min: Vec3, max: Vec3): Part => ({ kind: 'box', name, color, min, max })

/** A person about 1 high in DICOM patient coordinates (+x left, +y back, +z head). */
export const MANNEQUIN: readonly Part[] = [
  box('torso', '#ffcc80', [-0.13, -0.07, -0.05], [0.13, 0.07, 0.3]),
  box('arm-right', '#ffb74d', [-0.2, -0.05, -0.02], [-0.14, 0.05, 0.28]),
  box('arm-left', '#ffb74d', [0.14, -0.05, -0.02], [0.2, 0.05, 0.28]),
  box('leg-right', '#ffa726', [-0.12, -0.06, -0.5], [-0.02, 0.06, -0.05]),
  box('leg-left', '#ffa726', [0.02, -0.06, -0.5], [0.12, 0.06, -0.05]),
  // The feet and the nose point to the front of the body.
  box('foot-right', '#ffa726', [-0.12, -0.14, -0.53], [-0.02, 0.06, -0.5]),
  box('foot-left', '#ffa726', [0.02, -0.14, -0.53], [0.12, 0.06, -0.5]),
  box('nose', '#ff8a65', [-0.025, -0.135, 0.38], [0.025, -0.09, 0.42]),
  { kind: 'sphere', name: 'head', color: '#ffe0b2', center: [0, 0, 0.4], radius: 0.1 },
]

/** The lowest and highest coordinates of parts on each axis after a rotation (which may scale). */
export function partsExtent(parts: readonly Part[], rotation: Mat3): { min: Vec3; max: Vec3 } {
  const min = [Infinity, Infinity, Infinity]
  const max = [-Infinity, -Infinity, -Infinity]
  for (const part of parts) {
    const points: Vec3[] = []
    let margin = 0
    if (part.kind === 'sphere') {
      points.push(part.center)
      margin = part.radius * Math.hypot(...apply(rotation, [1, 0, 0]))
    } else {
      for (const x of [part.min[0], part.max[0]]) {
        for (const y of [part.min[1], part.max[1]]) {
          for (const z of [part.min[2], part.max[2]]) points.push([x, y, z])
        }
      }
    }
    for (const point of points) {
      apply(rotation, point).forEach((value, axis) => {
        min[axis] = Math.min(min[axis], value - margin)
        max[axis] = Math.max(max[axis], value + margin)
      })
    }
  }
  return { min: min as unknown as Vec3, max: max as unknown as Vec3 }
}
