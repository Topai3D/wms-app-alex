import type { ReactElement } from 'react'

// Small isometric SVG kit for the mobile preview, matching the yellow/grey/cardboard illustrations in assets/illustrations.
type Mat = readonly [top: string, left: string, right: string]
type Face = { pts: [number, number][]; fill: string }
type V3 = [number, number, number]

const M = {
  amber: ['#FCD34D', '#F59E0B', '#D97706'],
  card: ['#EDC48E', '#D9A066', '#B9814A'],
  grey: ['#CBD5E1', '#94A3B8', '#64748B'],
  dark: ['#64748B', '#475569', '#334155'],
  white: ['#FFFFFF', '#F1F5F9', '#E2E8F0'],
} satisfies Record<string, Mat>
const tape = '#F6E7D2'

const proj = ([x, y, z]: V3): [number, number] => [(x - y) * 0.866, (x + y) * 0.5 - z]
const poly = (pts: V3[], fill: string): Face => ({ pts: pts.map(proj), fill })

function box(x: number, y: number, z: number, w: number, d: number, h: number, m: Mat): Face[] {
  const X = x + w, Y = y + d, Z = z + h
  return [poly([[x, Y, z], [X, Y, z], [X, Y, Z], [x, Y, Z]], m[1]),
    poly([[X, y, z], [X, Y, z], [X, Y, Z], [X, y, Z]], m[2]),
    poly([[x, y, Z], [X, y, Z], [X, Y, Z], [x, Y, Z]], m[0])]
}

// extrude a flat outline upwards; only sides facing the viewer are drawn, back to front, then the top
function prism(outline: [number, number][], z: number, h: number, m: Mat): Face[] {
  const area = outline.reduce((a, [x1, y1], i) => { const [x2, y2] = outline[(i + 1) % outline.length]; return a + x1 * y2 - x2 * y1 }, 0)
  const sides = outline.flatMap(([ax, ay], i) => {
    const [bx, by] = outline[(i + 1) % outline.length]
    const nx = area > 0 ? by - ay : ay - by, ny = area > 0 ? ax - bx : bx - ax
    if (nx + ny <= 0) return []
    return [{ depth: ax + ay + bx + by, face: poly([[ax, ay, z], [bx, by, z], [bx, by, z + h], [ax, ay, z + h]], nx > ny ? m[2] : m[1]) }]
  }).sort((a, b) => a.depth - b.depth).map(s => s.face)
  return [...sides, poly(outline.map(([x, y]) => [x, y, z + h]), m[0])]
}

const circle = (cx: number, cy: number, r: number, n = 32) =>
  Array.from({ length: n }, (_, i) => [cx + r * Math.cos(i / n * 2 * Math.PI), cy + r * Math.sin(i / n * 2 * Math.PI)] as [number, number])

// arrow lying on the floor along x; dir 1 points to +x
function arrow(x0: number, x1: number, y: number, w: number, dir: 1 | -1): [number, number][] {
  const [tail, tip] = dir === 1 ? [x0, x1] : [x1, x0], head = (tip - tail) * 0.4, neck = tip - head
  const pts: [number, number][] = [[tail, y - w / 2], [neck, y - w / 2], [neck, y - w], [tip, y], [neck, y + w], [neck, y + w / 2], [tail, y + w / 2]]
  return pts
}

function gear(cx: number, cy: number, r: number, teeth = 8) {
  return Array.from({ length: teeth * 4 }, (_, i) => {
    const a = (i / (teeth * 4)) * 2 * Math.PI, rr = i % 4 === 1 || i % 4 === 2 ? r : r * 0.78
    return [cx + rr * Math.cos(a), cy + rr * Math.sin(a)] as [number, number]
  })
}

const SCENES: Record<string, () => Face[]> = {
  dashboard: () => [...box(0, 0, 0, 44, 44, 3, M.white),
    ...box(5, 5, 3, 15, 15, 14, M.amber), ...box(24, 5, 3, 15, 15, 7, M.grey),
    ...box(5, 24, 3, 15, 15, 7, M.grey), ...box(24, 24, 3, 15, 15, 20, M.amber)],
  reports: () => [...box(0, 0, 0, 50, 18, 3, M.white),
    ...box(4, 5, 3, 9, 9, 10, M.grey), ...box(20, 5, 3, 9, 9, 20, M.amber), ...box(36, 5, 3, 9, 9, 32, M.amber)],
  issues: () => [...box(0, 0, 0, 26, 26, 22, M.card), ...box(11, 0, 22, 4, 26, 0.6, [tape, tape, tape]),
    ...prism(arrow(30, 58, 13, 10, 1), 6, 5, M.amber)],
  transfers: () => [...box(0, 0, 0, 18, 18, 16, M.card), ...box(7, 0, 16, 4, 18, 0.6, [tape, tape, tape]),
    ...prism(arrow(23, 55, 9, 11, 1), 1, 5, M.amber),
    ...box(58, 0, 0, 18, 18, 16, M.card), ...box(65, 0, 16, 4, 18, 0.6, [tape, tape, tape])],
  requisitions: () => [...box(0, 0, 0, 32, 4, 42, M.card),
    poly([[4, 4.1, 3], [28, 4.1, 3], [28, 4.1, 36], [4, 4.1, 36]], '#FFFFFF'),
    ...[30, 24, 18, 12].map(z => poly([[8, 4.2, z], [24, 4.2, z], [24, 4.2, z + 1.6], [8, 4.2, z + 1.6]], '#94A3B8')),
    ...box(10, -1, 36, 12, 6, 8, M.amber)],
  movements: () => [...prism(circle(14, 14, 22), 0, 6, M.amber), ...prism(circle(14, 14, 17.5), 6, 0.5, M.white),
    ...box(13, 2, 6.5, 2, 12, 1.2, M.dark), ...box(14, 13, 6.5, 10, 2, 1.2, M.dark), ...prism(circle(14, 14, 2.2, 12), 6.5, 1.6, M.amber)],
  map: () => {
    const rack = (y: number) => [...box(4, y, 2, 2, 9, 26, M.dark),
      ...[3, 12, 21].flatMap(z => [...box(6, y, z, 40, 9, 1.5, M.grey),
        ...(z < 21 ? [...box(10, y + 1.5, z + 1.5, 9, 6, 7, M.card), ...box(24, y + 1.5, z + 1.5, 9, 6, 5, M.amber)] : [...box(30, y + 1.5, z + 1.5, 10, 6, 6, M.card)])]),
      ...box(46, y, 2, 2, 9, 26, M.dark)]
    return [...box(0, 0, 0, 52, 46, 2, M.white), ...rack(5), ...rack(28)]
  },
  settings: () => [...prism(gear(0, 0, 24), 0, 7, M.amber), ...prism(circle(0, 0, 7), 7, 0.5, M.dark),
    ...prism(gear(26, 26, 13, 6), 0, 6, M.grey), ...prism(circle(26, 26, 4, 16), 6, 0.5, M.dark)],
}

export function IsoIcon({ name, className }: { name: string; className?: string }): ReactElement | null {
  const scene = SCENES[name]
  if (!scene) return null
  const faces = scene(), all = faces.flatMap(f => f.pts), pad = 3
  const xs = all.map(p => p[0]), ys = all.map(p => p[1])
  const minX = Math.min(...xs) - pad, minY = Math.min(...ys) - pad
  return <svg viewBox={`${minX} ${minY} ${Math.max(...xs) + pad - minX} ${Math.max(...ys) + pad - minY}`} className={className} aria-hidden>
    <g stroke="#1E293B" strokeWidth={1} strokeLinejoin="round">
      {faces.map((f, i) => <polygon key={i} points={f.pts.map(p => p.join(',')).join(' ')} fill={f.fill} />)}
    </g>
  </svg>
}
