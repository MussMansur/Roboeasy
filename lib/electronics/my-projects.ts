/**
 * «My projects»: circuits with their code saved in this browser, and links
 * that carry a whole project in the URL fragment (it never reaches a server).
 * A shared link is someone else's data, so it is checked before it is used.
 */

import { validMechanism } from './linkage'
import { BOARD_IDS, type BoardId, type CircuitDoc, LED_COLORS, PART_TYPES, type Part, type PartProps, type Wire } from './board'

const KEY = 'roboeasy:electronics:projects:v1'
const MAX_PROJECTS = 60
const MAX_CODE = 30_000
const MAX_PARTS = 80
const MAX_WIRES = 200

export interface Workspace {
  code: string
  doc: CircuitDoc
}

export interface SavedProject {
  id: string
  name: string
  savedAt: number
  work: Workspace
}

export function loadProjects(): SavedProject[] {
  try {
    const raw = window.localStorage.getItem(KEY)
    const list = raw ? (JSON.parse(raw) as unknown) : []
    if (!Array.isArray(list)) return []
    return list.flatMap((x) => {
      const p = x as Partial<SavedProject>
      const work = p.work ? cleanWorkspace(p.work) : null
      return work && typeof p.id === 'string' && typeof p.name === 'string'
        ? [{ id: p.id, name: p.name.slice(0, 60), savedAt: Number(p.savedAt) || 0, work }]
        : []
    })
  } catch {
    return []
  }
}

function store(list: SavedProject[]) {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(list.slice(0, MAX_PROJECTS)))
  } catch {
    // Storage is full or blocked: the list just is not kept.
  }
}

/** Saves a project; a project with the same name is replaced (newest first). */
export function saveProject(name: string, work: Workspace): SavedProject {
  const clean = name.trim().slice(0, 60) || 'Project'
  const list = loadProjects().filter((p) => p.name !== clean)
  const project: SavedProject = {
    id: `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    name: clean,
    savedAt: Date.now(),
    work: structuredClone(work),
  }
  store([project, ...list])
  return project
}

export function removeProject(id: string) {
  store(loadProjects().filter((p) => p.id !== id))
}

// ── Checking data that came from outside ────────────────────────────────

const num = (v: unknown, min: number, max: number): number | undefined =>
  typeof v === 'number' && Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : undefined
const ID = /^[A-Za-z][\w-]{0,30}$/
const TERMINAL = /^[A-Za-z][\w-]{0,30}\.[\w.+-]{1,12}$/

function cleanProps(raw: unknown): PartProps {
  const p = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const out: PartProps = {}
  if (typeof p.unmounted === 'boolean') out.unmounted = p.unmounted
  if (typeof p.reversed === 'boolean') out.reversed = p.reversed
  if (p.wheelMm === 60 || p.wheelMm === 80) out.wheelMm = p.wheelMm
  if (p.auxiliary === true) out.auxiliary = true
  if (typeof p.leftDrive === 'boolean') out.leftDrive = p.leftDrive
  if (p.facing === 0 || p.facing === 90 || p.facing === 180 || p.facing === 270) out.facing = p.facing
  if (typeof p.color === 'string' && (LED_COLORS as string[]).includes(p.color)) out.color = p.color as PartProps['color']
  for (const [k, min, max] of [
    ['ohms', 1, 10_000_000],
    ['pos', 0, 1],
    ['light', 0, 1],
    ['distance', 0, 500],
    ['temp', -40, 80],
    ['humidity', 0, 100],
    ['jx', 0, 1],
    ['jy', 0, 1],
    ['moisture', 0, 1],
    ['gas', 0, 1],
  ] as const) {
    const v = num(p[k], min, max)
    if (v !== undefined) out[k] = v
  }
  for (const k of ['pressed', 'motion', 'near'] as const) if (typeof p[k] === 'boolean') out[k] = p[k]
  return out
}

/** A workspace with only what the lab understands, or null when it is not one. */
export function cleanWorkspace(raw: unknown): Workspace | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as { code?: unknown; doc?: unknown }
  if (typeof r.code !== 'string' || r.code.length > MAX_CODE || !r.doc || typeof r.doc !== 'object') return null
  const d = r.doc as { board?: unknown; parts?: unknown; wires?: unknown }
  if (!Array.isArray(d.parts) || !Array.isArray(d.wires) || d.parts.length > MAX_PARTS || d.wires.length > MAX_WIRES) return null
  const parts: Part[] = []
  for (const x of d.parts as Record<string, unknown>[]) {
    if (!x || typeof x.id !== 'string' || !ID.test(x.id) || !(PART_TYPES as string[]).includes(x.type as string)) return null
    const xx = num(x.x, -100, 1000)
    const yy = num(x.y, -100, 700)
    if (xx === undefined || yy === undefined) return null
    parts.push({
      id: x.id,
      type: x.type as Part['type'],
      x: Math.round(xx),
      y: Math.round(yy),
      rot: ((Number(x.rot) | 0) & 3) as Part['rot'],
      props: cleanProps(x.props),
    })
  }
  const wires: Wire[] = []
  for (const x of d.wires as Record<string, unknown>[]) {
    if (!x || typeof x.id !== 'string' || x.id.length > 80 || typeof x.a !== 'string' || typeof x.b !== 'string' || !TERMINAL.test(x.a) || !TERMINAL.test(x.b))
      return null
    const color = typeof x.color === 'string' && /^#[0-9a-f]{6}$/i.test(x.color) ? x.color : '#1a73e8'
    wires.push({ id: x.id, a: x.a, b: x.b, color })
  }
  const board: BoardId = (BOARD_IDS as string[]).includes(d.board as string) ? (d.board as BoardId) : 'uno'
  if (new Set(parts.map(p => p.id)).size !== parts.length) return null
  const doc: CircuitDoc = { board, parts, wires }
  if ('robot' in d) {
    const m = d.robot as NonNullable<CircuitDoc['robot']>
    if (!m || ![m.frame,m.board,m.caster,m.wheels].every(v => typeof v === 'boolean') ||
      ![2,3,4].includes(m.axle) || ![-4,-2,0].includes(m.boardX) || ![-3,0,3].includes(m.sonarZ)) return null
    const {frame, board: installed, caster, wheels, axle, boardX, sonarZ} = m
    let layout: typeof m.layout
    if (m.layout) {
      const ids = new Set(['@board', '@gps', '@gyro', ...parts.map(p => p.id)])
      layout = Object.fromEntries(Object.entries(m.layout).filter(([id]) => ids.has(id)))
      if (Object.values(layout).some(xy => !Array.isArray(xy) ||
        xy.length !== 2 || !xy.every(Number.isFinite))) return null
    }
    const mechanisms = Object.fromEntries(Object.entries(m.mechanisms ?? {}).filter(([id]) =>
      parts.some(p => p.id === id && (p.type === 'servo' || p.props.auxiliary))))
    if (!Object.values(mechanisms).every(validMechanism)) return null
    doc.robot = { ...(Object.keys(mechanisms).length && { mechanisms }), ...(layout && { layout }), ...(m.gps === true && { gps: true }), ...(m.gyro === true && { gyro: true }), frame, board: installed, caster, wheels, axle, boardX, sonarZ}
  }
  return { code: r.code, doc }
}

// ── Links ───────────────────────────────────────────────────────────────

const toBase64Url = (bytes: Uint8Array) => {
  let s = ''
  for (const b of bytes) s += String.fromCharCode(b)
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}
const fromBase64Url = (text: string) => {
  const s = atob(text.replace(/-/g, '+').replace(/_/g, '/'))
  return Uint8Array.from(s, (c) => c.charCodeAt(0))
}

/** The URL fragment that carries a project: `#p=` and the project as base64url JSON. */
export function encodeShare(work: Workspace, name = ''): string {
  return `p=${toBase64Url(new TextEncoder().encode(JSON.stringify({ v: 1, name: name.slice(0, 60), code: work.code, doc: work.doc })))}`
}

/** Reads a fragment made by encodeShare; null when it is not a (valid) project. */
export function decodeShare(hash: string): { name: string; work: Workspace } | null {
  const m = /(?:^|[#&])p=([A-Za-z0-9_-]{8,200000})/.exec(hash)
  if (!m) return null
  try {
    const data = JSON.parse(new TextDecoder().decode(fromBase64Url(m[1]))) as { v?: unknown; name?: unknown; code?: unknown; doc?: unknown }
    if (data.v !== 1) return null
    const work = cleanWorkspace(data)
    return work ? { name: typeof data.name === 'string' ? data.name.slice(0, 60) : '', work } : null
  } catch {
    return null
  }
}

/** A file name for the sketch: Latin letters, digits and dashes. */
export function sketchFileName(name: string): string {
  const base = name
    .normalize('NFKD')
    .replace(/[^\w\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .toLowerCase()
    .slice(0, 40)
  return `${base || 'sketch'}.ino`
}
