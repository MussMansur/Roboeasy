'use client'

import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {Workshop,WorkshopLinks} from './workshop-entry'
import Link from 'next/link'
import { AlertTriangle, ArrowLeft, Box, Check, Circle, Code2, Download, Eraser, FilePenLine, FolderOpen, Grid3x3, Lightbulb, Share2, Maximize2, Minimize2, Play, Plus, Redo2, RotateCcw, RotateCw, ShieldAlert, ShieldCheck, SlidersHorizontal, Square, Terminal, Trash2, Undo2, Unplug, Volume2, VolumeX, Wand2, X } from 'lucide-react'
import { toast } from 'sonner'

import { Bench, type Selection, removeSelection } from '@/components/electronics/bench'
import { Bench3D } from '@/components/electronics/bench3d'
import { CodeEditor } from '@/components/electronics/code-editor'
import { LessonProgress, LessonRail } from '@/components/electronics/lesson-rail'
import { ShortcutsButton, ShortcutsDialog } from '@/components/electronics/shortcuts-dialog'
import { PartArt, formatOhms } from '@/components/electronics/part-art'
import { ProjectsDialog } from '@/components/electronics/projects-dialog'
import { RobotTest } from './robot-test'
import { RobotBuilder } from './robot-builder'
import { exampleSketch, storeRobot } from '@/lib/electronics/robot-workspace'
import { roverExample } from '@/lib/electronics/rover'
import { roverText } from '@/lib/i18n/rover'
import { Button, buttonVariants } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Hint } from '@/components/ui/tooltip'
import { BB, BENCH, BOARDS, BOARD_IDS, type BoardId, type CircuitDoc, DEFAULT_PROPS, P, LED_COLORS, type LedColor, MODULES, PART_TYPES, type Part, type PartType, RESISTOR_VALUES, boardOf } from '@/lib/electronics/board'
import { decimal } from '@/lib/electronics/board-facts'
import { canRedo, canUndo, createHistory, record, redo, replace, sameLayout, undo } from '@/lib/electronics/history'
import { type PrecheckIssue, checkWiring, precheck } from '@/lib/electronics/precheck'
import { historyKey, typingTarget } from '@/lib/electronics/scene-keys'
import { MISSION_IDS, type MissionId, createChecker, getMission } from '@/lib/electronics/missions'
import { type Fault, type FrameState, Simulation } from '@/lib/electronics/sim'
import { CodeError } from '@/lib/electronics/lang'
import { loadProgress, saveProgress } from '@/lib/electronics/progress'
import { loadProjects, saveProject, decodeShare, encodeShare, sketchFileName } from '@/lib/electronics/my-projects'
import { type ProjectId, getProject } from '@/lib/electronics/projects'
import { getProjectsText } from '@/lib/i18n/electronics-projects'
import type { Locale } from '@/lib/i18n/config'
import type { ElectronicsText } from '@/lib/i18n/electronics'
import { cn } from '@/lib/utils'

type Workspace = { code: string; doc: CircuitDoc }
type Status = 'stopped' | 'running' | 'error' | 'shorted'

const ESP32_START = `void setup() {
  Serial.begin(115200);
  pinMode(LED_BUILTIN, OUTPUT); // GPIO2
}

void loop() {
  digitalWrite(LED_BUILTIN, HIGH);
  delay(500);
  digitalWrite(LED_BUILTIN, LOW);
  delay(500);
}
`
const FREE_START: Record<BoardId, Workspace> = {
  uno: { code: getMission('blink').starter.code, doc: { board: 'uno', parts: [], wires: [] } },
  esp32: { code: ESP32_START, doc: { board: 'esp32', parts: [], wires: [] } },
}
/** Where a workspace is saved: each mission, and the free build of each board. */
const workKey = (mission: MissionId | 'free', board: BoardId) => (mission === 'free' ? (board === 'uno' ? 'free' : `free:${board}`) : mission)

const fill = (text: string, params: Record<string, string | number>) => text.replace(/\{(\w+)\}/g, (_, k: string) => String(params[k] ?? ''))

export function errorText(e: CodeError, t: ElectronicsText): string {
  const params = { ...e.params }
  if (params.what === 'name') params.what = t.errors.name
  const errors = t.errors as Record<string, string>
  // Pin errors have a version for each board.
  const boardKey = params.board && params.board !== 'uno' ? `${e.code}_${params.board}` : null
  const key = e.code === 'expected' && !params.got ? 'expectedEnd' : boardKey && errors[boardKey] ? boardKey : e.code
  return fill(errors[key] ?? e.code, params)
}

export function faultText(f: Fault, t: ElectronicsText): string {
  return fill(t.faults[f.code], { ma: f.ma ?? '', pin: f.pin ?? '' })
}

/** One line of «Check before power-up» in plain words. */
export function issueText(issue: PrecheckIssue, doc: CircuitDoc, t: ElectronicsText): string {
  if (issue.code === 'fault' && issue.fault) return faultText(issue.fault, t)
  const part = issue.part ? doc.parts.find((p) => p.id === issue.part) : undefined
  const name = part ? t.parts[part.type] : ''
  const legs = (issue.legs ?? []).map((l) => (part && t.legs[`${part.type}.${l}`]) ?? fill(t.precheck.leg, { id: l })).join(', ')
  return fill(t.precheck.issues[issue.code] ?? issue.code, { part: name, legs, pin: issue.pin ?? '' })
}

/** What each part covers on the bench at rotation 0, from its first leg: [left, top, right, bottom] in px. */
const FOOTPRINT: Record<PartType, [number, number, number, number]> = {
  led: [-6, -30, 16, 4],
  resistor: [-2, -10, 42, 10],
  button: [-6, -2, 26, 32],
  pot: [-6, -32, 26, 4],
  ldr: [-4, -24, 24, 4],
  buzzer: [-2, -34, 32, 2],
  rgb: [-6, -34, 36, 6],
  servo: [-52, -6, 60, 124],
  ultrasonic: [-62, -90, 92, 4],
  pir: [-44, -108, 64, 4],
  dht: [-16, -80, 36, 4],
  lcd: [-34, -104, 184, 4],
  joystick: [-18, -146, 58, 4],
  motor: [-12, -60, 128, 4],
  neopixel: [-14, -38, 142, 4],
  seg7: [-34, -64, 94, 4],
  relay: [-16, -102, 60, 4],
  soil: [-16, -110, 36, 4],
  gas: [-14, -76, 34, 4],
  ir: [-16, -92, 36, 4],
}

/** The footprint of a placed part, turned with it. */
function footprintOf(p: Pick<Part, 'type' | 'x' | 'y' | 'rot'>): [number, number, number, number] {
  let [l, t, r, b] = FOOTPRINT[p.type]
  for (let i = 0; i < p.rot; i++) [l, t, r, b] = [-b, l, -t, r]
  return [p.x + l, p.y + t, p.x + r, p.y + b]
}

/** Where to put a new part: the free spot nearest to the breadboard that overlaps nothing. */
function parkingSpot(doc: CircuitDoc, type: PartType): { x: number; y: number } {
  const board = boardOf(doc).rect
  const taken: [number, number, number, number][] = [
    [board.x - 6, board.y - 6, board.x + board.w + 6, board.y + board.h + 6],
    [BB.x - 6, BB.y - 6, BB.x + BB.w + 6, BB.y + BB.h + 6],
    ...doc.parts.map((p) => {
      const [l, t, r, b] = footprintOf(p)
      return [l - 6, t - 6, r + 6, b + 6] as [number, number, number, number]
    }),
  ]
  let best: { x: number; y: number; d: number } | null = null
  for (let y = 0; y <= BENCH.h; y += P) {
    for (let x = 0; x <= BENCH.w; x += P) {
      const [l, t, r, b] = footprintOf({ type, x, y, rot: 0 })
      if (l < 4 || t < 4 || r > BENCH.w - 4 || b > BENCH.h - 4) continue
      if (taken.some(([L, T, R, B]) => l < R && r > L && t < B && b > T)) continue
      const d = Math.hypot(x - (BB.x + BB.w / 2), (y - (BB.y + BB.h)) * 1.4)
      if (!best || d < best.d) best = { x, y, d }
    }
  }
  if (best) return { x: best.x, y: best.y }
  // The bench is full: stack it a little to the side of the last part.
  const n = doc.parts.length
  return { x: 340 + (n % 6) * 40, y: Math.min(BENCH.h - 20, 300 + Math.floor(n / 6) * 30) }
}

interface LabProps {
  lang: Locale
  t: ElectronicsText
}

const start = (id: MissionId | 'free', board: BoardId = 'uno'): Workspace => structuredClone(id === 'free' ? FREE_START[board] : getMission(id).starter)
const isMission = (id: string | null): id is MissionId => (MISSION_IDS as readonly string[]).includes(id ?? '')
const isBoard = (id: string | null): id is BoardId => (BOARD_IDS as readonly string[]).includes(id ?? '')

export function Lab({ lang, t }: LabProps) {
  const [mission, setMission] = useState<MissionId | 'free'>('free')
  const [work, setWork] = useState<Workspace>(FREE_START.uno)
  const board: BoardId = work.doc.board ?? 'uno'
  const [done, setDone] = useState<Set<string>>(new Set())
  const [selection, setSelection] = useState<Selection>(null)
  const [status, setStatus] = useState<Status>('stopped')
  const [error, setError] = useState<CodeError | null>(null)
  const [frame, setFrame] = useState<FrameState | null>(null)
  const [serial, setSerial] = useState('')
  const [faults, setFaults] = useState<Fault[]>([])
  const [goals, setGoals] = useState<boolean[]>([])
  const [sound, setSound] = useState(true)
  const [input, setInput] = useState('')
  const [loaded, setLoaded] = useState(false)
  const [view, setView] = useState<'3d' | '2d'>('3d')
  const [tab, setTab] = useState<'code' | 'part'>('code')
  const [full, setFull] = useState(false)
  /** «Check before power-up»: null hides the panel; `ran` says the circuit was started anyway. */
  const [check, setCheck] = useState<{ issues: PrecheckIssue[]; ran: boolean } | null>(null)
  const [keysOpen, setKeysOpen] = useState(false)
  const [missionTab, setMissionTab] = useState<'overview' | 'pins' | 'example' | 'params'>('overview')
  const [touch, setTouch] = useState(false)
  const [projectsOpen, setProjectsOpen] = useState(false)
  const [robotOpen, setRobotOpen] = useState(false)
  const [workshop,openWorkshop]=useState(false)
  useEffect(()=>openWorkshop(new URLSearchParams(location.search).has('workshop')),[])
  const [building, setBuilding] = useState(false)
  const robot = roverText(lang)
  /** The name of the project on the bench (for sharing and the .ino file). */
  const [projectName, setProjectName] = useState('')
  const pt = useMemo(() => getProjectsText(lang), [lang])
  const boot = useRef<{ shared: ReturnType<typeof decodeShare>; ready: ReturnType<typeof getProject>; toasted: boolean } | null>(null)
  /** Undo / redo of the bench (parts and wires); live controls like a pressed button are not steps. */
  const history = useRef(createHistory<CircuitDoc>(FREE_START.uno.doc))
  const [steps, setSteps] = useState({ undo: false, redo: false })
  const syncSteps = () => setSteps({ undo: canUndo(history.current), redo: canRedo(history.current) })
  const resetHistory = (doc: CircuitDoc) => {
    history.current = createHistory(doc)
    syncSteps()
  }
  const workspace = useRef<HTMLDivElement>(null)
  /** The 3D bench draws every simulation frame itself; React state follows at 20 Hz (every frame for the 2D schematic). */
  const push3d = useRef<((f: FrameState | null, running: boolean) => void) | null>(null)
  const viewRef = useRef(view)
  viewRef.current = view
  const editCode = useCallback((code: string) => setWork((w) => ({ ...w, code })), [])

  const sim = useRef<Simulation | null>(null)
  const raf = useRef(0)
  const checker = useRef<ReturnType<typeof createChecker> | null>(null)
  const docRef = useRef(work.doc)
  const serialRef = useRef('')
  const audio = useRef<{ ctx: AudioContext; osc: OscillatorNode | null; gain: GainNode } | null>(null)
  const soundRef = useRef(sound)
  const missionRef = useRef(mission)
  const boardRef = useRef(board)
  boardRef.current = board
  docRef.current = work.doc
  soundRef.current = sound
  missionRef.current = mission

  // The mission comes from ?mission= (the page itself is static); saved work and finished missions live in this browser.
  useEffect(() => {
    const query = new URLSearchParams(window.location.search)
    const param = query.get('mission')
    const id = isMission(param) ? param : 'free'
    const b = id === 'free' && isBoard(query.get('board')) ? (query.get('board') as BoardId) : 'uno'
    const saved = loadProgress()
    setDone(new Set(saved.done))
    // A shared link (#p=…) or a ready project (?project=…) opens in the free build.
    // Read once: the URL is cleaned below, and in development React runs this effect twice.
    if (!boot.current) {
      const shared = decodeShare(window.location.hash)
      const ready = getProject(query.get('project') ?? '')
      if (window.location.hash.includes('p=') && !shared) toast.error(getProjectsText(lang).sharedBroken)
      boot.current = { shared, ready, toasted: false }
    }
    const { shared, ready } = boot.current
    const incoming = shared?.work ?? (ready ? { code: ready.code, doc: ready.doc } : null)
    const first = incoming ? structuredClone(incoming) : (saved.work[workKey(id, b)] ?? start(id, b))
    setMission(incoming ? 'free' : id)
    setWork(first)
    resetHistory(first.doc)
    if (incoming) {
      const name = shared ? shared.name : getProjectsText(lang).projects[ready!.id].title
      setProjectName(name)
      if (shared && !boot.current.toasted) toast.success(getProjectsText(lang).sharedOpened, { description: name || undefined })
      boot.current.toasted = true
      const url = new URL(window.location.href)
      url.hash = ''
      url.searchParams.delete('project')
      url.searchParams.delete('mission')
      const board = first.doc.board ?? 'uno'
      if (board === 'uno') url.searchParams.delete('board')
      else url.searchParams.set('board', board)
      window.history.replaceState(null, '', url)
    }
    setLoaded(true)
    if (id === 'free' && query.get('build') === '3d') setBuilding(true)
    setTouch(window.matchMedia('(pointer: coarse)').matches)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (!loaded) return
    const key = workKey(mission, board)
    const id = window.setTimeout(() => saveProgress((p) => ({ ...p, work: { ...p.work, [key]: work } })), 400)
    return () => window.clearTimeout(id)
  }, [work, mission, board, loaded])

  const silence = useCallback(() => {
    const a = audio.current
    if (a?.osc) {
      a.osc.stop()
      a.osc.disconnect()
      a.osc = null
    }
  }, [])

  const playTone = useCallback(
    (freq: number | null) => {
      const a = audio.current
      if (!a) return
      if (!freq || !soundRef.current) return silence()
      if (!a.osc) {
        a.osc = a.ctx.createOscillator()
        a.osc.type = 'square'
        a.osc.connect(a.gain)
        a.osc.start()
      }
      a.osc.frequency.setValueAtTime(freq, a.ctx.currentTime)
    },
    [silence],
  )

  const stop = useCallback(() => {
    cancelAnimationFrame(raf.current)
    sim.current = null
    silence()
    setFrame(null)
    setStatus((s) => (s === 'running' ? 'stopped' : s))
  }, [silence])

  useEffect(() => stop, [stop])

  // Full screen covers the three panels; Esc (handled by the browser) leaves it.
  useEffect(() => {
    const onChange = () => setFull(document.fullscreenElement === workspace.current && workspace.current !== null)
    document.addEventListener('fullscreenchange', onChange)
    return () => document.removeEventListener('fullscreenchange', onChange)
  }, [])
  const toggleFull = () => {
    if (document.fullscreenElement) void document.exitFullscreen()
    else void workspace.current?.requestFullscreen?.().catch(() => {})
  }

  const run = () => {
    stop()
    // Check before power-up: the list shows, the run goes on (mistakes teach too).
    const found = precheck(docRef.current, work.code)
    setCheck(found.length ? { issues: found, ran: true } : null)
    setError(null)
    setFaults([])
    setSerial('')
    serialRef.current = ''
    let s: Simulation
    try {
      s = new Simulation(work.code, docRef.current)
    } catch (e) {
      if (e instanceof CodeError) {
        setError(e)
        setStatus('error')
        return
      }
      throw e
    }
    sim.current = s
    checker.current = missionRef.current === 'free' ? null : createChecker(missionRef.current)
    setGoals([])
    if (!audio.current && typeof AudioContext !== 'undefined') {
      const ctx = new AudioContext()
      const gain = ctx.createGain()
      gain.gain.value = 0.04
      gain.connect(ctx.destination)
      audio.current = { ctx, osc: null, gain }
    }
    void audio.current?.ctx.resume()
    setStatus('running')
    let last = performance.now()
    let lastUi = 0
    const tick = (now: number) => {
      const current = sim.current
      if (!current) return
      const dt = Math.min(50, Math.max(1, now - last))
      last = now
      const f = current.step(dt)
      push3d.current?.(f, true)
      if (viewRef.current === '2d' || now - lastUi >= 50) {
        lastUi = now
        setFrame(f)
      }
      const out = current.board.serialOut
      if (out) {
        current.board.serialOut = ''
        serialRef.current = (serialRef.current + out).slice(-8000)
        setSerial(serialRef.current)
      }
      if (f.faults.length) setFaults((list) => [...list, ...f.faults])
      playTone(f.tones[0]?.freq ?? null)
      if (checker.current) {
        const g = checker.current({ frame: f, doc: docRef.current, serial: serialRef.current })
        setGoals((prev) => (prev.length === g.length && prev.every((v, i) => v === g[i]) ? prev : g))
        const id = missionRef.current
        if (id !== 'free' && g.length && g.every(Boolean)) {
          checker.current = null
          setDone((d) => {
            if (d.has(id)) return d
            const next = new Set(d).add(id)
            saveProgress((p) => ({ ...p, done: [...next] }))
            toast.success(t.lab.missionDone, { description: t.missions[id].title })
            return next
          })
        }
      }
      if (current.status.kind === 'error') {
        setError(current.status.error)
        setStatus('error')
        silence()
        return
      }
      if (current.status.kind === 'shorted') {
        setStatus('shorted')
        silence()
        setFrame({ ...f, leds: {}, builtin: 0 })
        return
      }
      raf.current = requestAnimationFrame(tick)
    }
    raf.current = requestAnimationFrame(tick)
  }

  const changeDoc = (doc: CircuitDoc) => {
    const h = history.current
    const step = !sameLayout(h.present, doc)
    history.current = step ? record(h, doc) : replace(h, doc)
    if (step) syncSteps()
    setWork((w) => ({ ...w, doc }))
    sim.current?.board.setDoc(doc)
    // An open check follows the bench (the wiring part; the dry run comes with the next run).
    if (step) setCheck((c) => (c ? { issues: checkWiring(doc), ran: false } : c))
  }

  const travel = (to: 'undo' | 'redo') => {
    const h = to === 'undo' ? undo(history.current) : redo(history.current)
    if (h === history.current) return
    history.current = h
    syncSteps()
    setSelection(null)
    setWork((w) => ({ ...w, doc: h.present }))
    sim.current?.board.setDoc(h.present)
    setCheck((c) => (c ? { issues: checkWiring(h.present), ran: false } : c))
  }
  const travelRef = useRef(travel)
  travelRef.current = travel
  // Ctrl/⌘ + Z and Ctrl + Y (or Ctrl + Shift + Z), except while typing: the code editor has its own undo.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const k = historyKey(e)
      // Not while typing, and not behind an open dialog.
      if (!k || typingTarget(e.target) || (e.target as HTMLElement | null)?.closest?.('[role="dialog"]')) return
      e.preventDefault()
      travelRef.current(k)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const chooseMission = (id: MissionId | 'free') => {
    if (id === mission) return
    stop()
    setStatus('stopped')
    setError(null)
    setSelection(null)
    setGoals([])
    setMission(id)
    setMissionTab('overview')
    setCheck(null)
    setProjectName('')
    const next = loadProgress().work[workKey(id, 'uno')] ?? start(id)
    setWork(next)
    resetHistory(next.doc)
    const url = new URL(window.location.href)
    url.searchParams.delete('board')
    if (id === 'free') url.searchParams.delete('mission')
    else url.searchParams.set('mission', id)
    window.history.replaceState(null, '', url)
  }

  /** The free build has its own bench for each board. */
  const chooseBoard = (b: BoardId) => {
    if (b === board) return
    stop()
    setStatus('stopped')
    setError(null)
    setSelection(null)
    saveProgress((p) => ({ ...p, work: { ...p.work, [workKey('free', board)]: work } }))
    const next = loadProgress().work[workKey('free', b)] ?? start('free', b)
    setWork(next)
    resetHistory(next.doc)
    setCheck(null)
    const url = new URL(window.location.href)
    if (b === 'uno') url.searchParams.delete('board')
    else url.searchParams.set('board', b)
    window.history.replaceState(null, '', url)
  }

  /** Puts a whole project (circuit and code) on the free bench. */
  const openProject = (next: Workspace, name: string, _ready?: ProjectId): boolean => {
    const cur = docRef.current
    if ((cur.parts.length || cur.wires.length) && !window.confirm(pt.confirmOpen)) return false
    stop()
    setStatus('stopped')
    setError(null)
    setSelection(null)
    setGoals([])
    setCheck(null)
    setMission('free')
    setMissionTab('overview')
    const copy = structuredClone(next)
    setWork(copy)
    resetHistory(copy.doc)
    setProjectName(name)
    const url = new URL(window.location.href)
    url.searchParams.delete('mission')
    url.searchParams.delete('project')
    const b = copy.doc.board ?? 'uno'
    if (b === 'uno') url.searchParams.delete('board')
    else url.searchParams.set('board', b)
    window.history.replaceState(null, '', url)
    toast.success(pt.opened, { description: name })
    return true
  }

  const share = async () => {
    const url = new URL(window.location.href)
    url.searchParams.delete('mission')
    url.hash = encodeShare(work, projectName)
    try {
      await navigator.clipboard.writeText(url.toString())
      toast.success(pt.shareDone)
    } catch {
      window.history.replaceState(null, '', url)
      toast(pt.shareFail)
    }
  }

  const download = () => {
    const blob = new Blob([work.code], { type: 'text/plain;charset=utf-8' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = sketchFileName(projectName || (mission === 'free' ? 'sketch' : mission))
    document.body.append(a)
    a.click()
    a.remove()
    window.setTimeout(() => URL.revokeObjectURL(a.href), 1000)
  }

  const replaceWith = (next: Partial<Workspace>) => {
    if (!window.confirm(t.lab.confirmReplace)) return
    stop()
    setSelection(null)
    const copy = structuredClone(next)
    if (copy.doc) {
      // «Build it for me» is one step back with Undo.
      history.current = record(history.current, copy.doc)
      syncSteps()
    }
    setWork((w) => ({ ...w, ...copy }))
  }

  const addPart = (type: PartType) => {
    const doc = docRef.current
    let n = doc.parts.length + 1
    while (doc.parts.some((p) => p.id === `${type}${n}`)) n++
    const part: Part = { id: `${type}${n}`, type, ...parkingSpot(doc, type), rot: 0, props: { ...DEFAULT_PROPS[type] } }
    changeDoc({ ...doc, parts: [...doc.parts, part] })
    setSelection({ kind: 'part', id: part.id })
  }

  const setProps = (id: string, props: Part['props']) => changeDoc({ ...work.doc, parts: work.doc.parts.map((p) => (p.id === id ? { ...p, props: { ...p.props, ...props } } : p)) })

  const send = () => {
    if (!input || !sim.current) return
    sim.current.board.send(`${input}\n`)
    setInput('')
  }

  const selectedPart = selection?.kind === 'part' ? work.doc.parts.find((p) => p.id === selection.id) : undefined
  const selectedWire = selection?.kind === 'wire' ? work.doc.wires.find((w) => w.id === selection.id) : undefined
  const missionText = mission === 'free' ? null : t.missions[mission]
  const uniqueFaults = useMemo(() => {
    const seen = new Set<string>()
    return faults.filter((f) => {
      const key = `${f.code}${f.part ?? ''}${f.pin ?? ''}`
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
  }, [faults])

  const statusChip = {
    stopped: { text: t.lab.stopped, cls: 'bg-surface-2 text-muted-foreground' },
    running: { text: t.lab.running, cls: 'bg-(--ok-bg) text-success' },
    error: { text: t.lab.error, cls: 'bg-(--danger-bg) text-destructive' },
    shorted: { text: t.lab.shorted, cls: 'bg-(--danger-bg) text-destructive' },
  }[status]

  const running = status === 'running'
  const metGoals = goals.filter(Boolean).length
  const missionInfo = useMemo(() => (mission === 'free' ? null : getMission(mission)), [mission])
  const missionPins = missionInfo?.pins ?? []
  const usesBuiltin = Boolean(missionInfo && /LED_BUILTIN|\b13\b/.test(missionInfo.solution.code) && !missionPins.includes('uno.D13'))
  /** The pins of the open mission ring on the bench while its «Pinout» tab is open. */
  const highlight = missionInfo && missionTab === 'pins' ? missionPins : undefined
  const iconBtn = 'inline-flex size-9 cursor-pointer items-center justify-center rounded-(--radius-sm) text-foreground transition-colors hover:bg-surface-2 disabled:cursor-not-allowed disabled:opacity-40'
  const toolBtn = 'inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-(--radius-sm) px-2.5 text-sm font-bold text-foreground transition-colors hover:bg-surface-2 disabled:cursor-not-allowed disabled:opacity-40'

  if(workshop)return <Workshop lang={lang}/>
  return (
    <div className="mx-auto grid w-full max-w-[1680px] grid-cols-[minmax(0,1fr)] gap-4 px-3 py-5 sm:px-5 md:py-6">
      <header className="grid gap-3">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="grid gap-1.5">
            <Link href={`/${lang}/electronics`} className="inline-flex w-fit items-center gap-1.5 text-sm font-bold text-muted-foreground hover:text-foreground">
              <ArrowLeft className="size-4" aria-hidden="true" />
              {t.lab.backToHub}
            </Link>
            <h1 className="m-0 text-3xl md:text-4xl">{t.lab.title}</h1>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" data-testid="robot-build" onClick={() => {
              stop()
              chooseMission('free')
              setBuilding(true)
            }}>{robot.build}</Button>
            <Button size="sm" onClick={() => setProjectsOpen(true)} data-testid="projects-button">
              <FolderOpen aria-hidden="true" />
              {pt.open}
            </Button>
            <LessonProgress t={t} done={MISSION_IDS.filter((id) => done.has(id)).length} />
            <ShortcutsButton t={t} onClick={() => setKeysOpen(true)} />
          </div>
        </div>
        <WorkshopLinks lang={lang} board={board}/>
        <nav aria-label={t.lab.missions} className="flex min-w-0 items-start gap-2">
          <button
            type="button"
            onClick={() => chooseMission('free')}
            aria-current={mission === 'free' ? 'true' : undefined}
            className={cn(
              'inline-flex min-h-10 shrink-0 cursor-pointer items-center gap-1.5 rounded-(--radius-pill) border-(length:--stroke-thin) border-outline px-3.5 text-sm font-bold transition-colors',
              mission === 'free' ? 'bg-primary text-primary-foreground shadow-(--shadow-press)' : 'bg-card hover:bg-surface-2',
            )}
            data-lesson="free"
          >
            <Box className="size-4" aria-hidden="true" />
            {t.lab.free}
          </button>
          <span className="mt-2 h-6 w-px shrink-0 bg-border" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <LessonRail t={t} lang={lang} done={done} current={mission} onChoose={chooseMission} />
          </div>
        </nav>
      </header>
      <ShortcutsDialog t={t} open={keysOpen} onOpenChange={setKeysOpen} groups={['scene', 'bench', 'edit', 'other']} />
      <ProjectsDialog open={projectsOpen} onOpenChange={setProjectsOpen} lang={lang} t={t} pt={pt} current={work} onOpen={openProject} />
      {mission === 'free' && (
        <Card flat className="flex-row flex-wrap items-center gap-3 p-3 sm:p-3">
          <div className="min-w-0 flex-1 basis-64">
            <strong>{t.lab.boards[board]} · L9110S · {board === 'esp32' ? 'HC-SR04P' : 'HC-SR04'} · IR</strong>
            <p className="m-0 text-sm text-muted-foreground">{robot.hint}</p>
          </div>
          <Button size="sm" variant="secondary" data-testid="robot-example" onClick={() => {
            if (!work.doc.parts.length && !work.doc.wires.length && work.code !== FREE_START[board].code && !window.confirm(pt.confirmOpen)) return
            if (openProject(roverExample(board), robot.example + ' · ' + t.lab.boards[board])) setTab('code')
          }}>{robot.example}</Button>
          <Button size="sm" variant="secondary" data-testid="robot-open" onClick={() => { stop(); setRobotOpen(true) }}>
            <Play aria-hidden="true" />{robot.title}
          </Button>
        </Card>
      )}
      {building && <RobotBuilder doc={work.doc} change={changeDoc} lang={lang} t={t} steps={steps} travel={travel} chooseBoard={chooseBoard}
        save={(name) => {
          if (loadProjects().some(p => p.name === name) && !window.confirm(t.lab.confirmReplace)) return
          const saved = saveProject(name, work)
          if (!loadProjects().some(p => p.id === saved.id)) return toast.error(robot.storage)
          setProjectName(name)
          toast.success(robot.savedRobot)
        }}
        sample={() => {
          if (work.code !== FREE_START[board].code && !window.confirm(t.lab.confirmReplace)) return
          editCode(exampleSketch(work.doc))
          toast.success(robot.sketch + ' · C++')
        }}
        close={() => {
          setBuilding(false)
          const url = new URL(window.location.href)
          url.searchParams.delete('build')
          window.history.replaceState(null, '', url)
        }}
        launch={() => {
          if (!storeRobot(work)) { toast.error(robot.storage); return }
          window.location.assign('/' + lang + '/arena?robot=' + board)
        }}/>}
      {robotOpen && <RobotTest doc={work.doc} code={work.code} edit={editCode} change={changeDoc}
        close={() => setRobotOpen(false)} t={t} lang={lang}
        message={e => fill(t.lab.errorLine, { line: e.line, text: errorText(e, t) })}
        fault={f => faultText(f, t)} />}

      {missionText && mission !== 'free' && missionInfo && (
        <Card flat className="gap-3 p-4" data-testid="mission-card">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="grid min-w-0 flex-1 gap-1">
              <h2 className="m-0 text-xl">{missionText.title}</h2>
              <p className="m-0 text-muted-foreground">{missionText.story}</p>
            </div>
            <Button size="sm" className="w-fit shrink-0" onClick={() => replaceWith({ doc: missionInfo.solution.doc })}>
              <Wand2 aria-hidden="true" />
              {t.lab.buildForMe}
            </Button>
          </div>
          <Tabs value={missionTab} onValueChange={(v) => setMissionTab(v as typeof missionTab)} className="gap-2.5">
            <TabsList aria-label={missionText.title}>
              {(['overview', 'pins', 'example', 'params'] as const).map((id) => (
                <TabsTrigger key={id} value={id} data-testid={`mission-tab-${id}`}>
                  {t.lessons.tabs[id]}
                </TabsTrigger>
              ))}
            </TabsList>
            <TabsContent value="overview" className="grid gap-2 md:grid-cols-[minmax(0,1fr)_auto] md:items-start">
              <p className="m-0 max-w-3xl">{missionText.overview}</p>
              <details className="text-sm md:max-w-80">
                <summary className="inline-flex cursor-pointer items-center gap-1.5 font-bold">
                  <Lightbulb className="size-4" aria-hidden="true" />
                  {t.lab.hint}
                </summary>
                <p className="m-0 mt-2 text-muted-foreground">{missionText.hint}</p>
              </details>
            </TabsContent>
            <TabsContent value="pins" className="grid gap-2">
              <p className="m-0 text-sm text-muted-foreground">{missionPins.length ? t.lessons.pinsLead : t.lessons.noPins}</p>
              <dl className="m-0 grid gap-x-6 gap-y-1.5 sm:grid-cols-2 lg:grid-cols-3" data-testid="mission-pins">
                {usesBuiltin && (
                  <div className="flex items-baseline gap-2 border-l-4 border-(--yellow) pl-2.5">
                    <dt className="font-mono text-sm font-bold">D13</dt>
                    <dd className="m-0 text-sm">{t.lessons.builtin}</dd>
                  </div>
                )}
                {missionPins.map((terminal) => {
                  const label = BOARDS[board].headers.find((h) => h.terminal === terminal)?.label ?? terminal
                  return (
                    <div key={terminal} className="flex items-baseline gap-2 border-l-4 border-(--yellow) pl-2.5" data-pin={terminal}>
                      <dt className="font-mono text-sm font-bold">{label}</dt>
                      <dd className="m-0 text-sm">{missionText.pins[label] ?? t.lessons.power[label] ?? ''}</dd>
                    </div>
                  )
                })}
              </dl>
            </TabsContent>
            <TabsContent value="example" className="grid gap-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="m-0 text-sm text-muted-foreground">{t.lessons.exampleLead}</p>
                <Button size="sm" onClick={() => replaceWith({ code: missionInfo.solution.code })} data-testid="open-example">
                  <FilePenLine aria-hidden="true" />
                  {t.lessons.openInEditor}
                </Button>
              </div>
              <pre
                className="m-0 max-h-64 overflow-auto rounded-(--radius-md) border-(length:--stroke-thin) border-(--code-border) bg-(--code-bg) p-3 font-mono text-sm leading-relaxed text-[#e6e9ef]"
                tabIndex={0}
                aria-label={t.lessons.tabs.example}
              >
                {missionInfo.solution.code}
              </pre>
            </TabsContent>
            <TabsContent value="params">
              <dl className="m-0 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-sm">
                <dt className="font-bold text-muted-foreground">{t.lessons.paramsBoard}</dt>
                <dd className="m-0 font-bold">{t.lab.boards[missionInfo.params?.board ?? 'uno']}</dd>
                <dt className="font-bold text-muted-foreground">{t.lessons.paramsLogic}</dt>
                <dd className="m-0 font-mono font-bold">
                  {decimal(BOARDS[missionInfo.params?.board ?? 'uno'].logicV, lang)} {t.compare.units.v}
                </dd>
                <dt className="font-bold text-muted-foreground">{t.lessons.paramsParts}</dt>
                <dd className="m-0">
                  {missionInfo.params?.parts.length ? (
                    <ul className="m-0 grid list-none gap-1 p-0">
                      {missionInfo.params.parts.map((row) => (
                        <li key={row.type}>
                          <span className="font-bold">{t.parts[row.type]}</span> × {row.count}
                          {row.ohms && <span className="font-mono text-muted-foreground"> · {row.ohms.map(formatOhms).join(', ')}</span>}
                          {row.colors && <span className="text-muted-foreground"> · {row.colors.map((c) => t.colors[c as LedColor]).join(', ')}</span>}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <span className="text-muted-foreground">{t.lessons.builtin}</span>
                  )}
                </dd>
              </dl>
            </TabsContent>
          </Tabs>
          <div>
            <div className="mb-2 flex items-center gap-3">
              <h3 className="m-0 text-sm font-extrabold tracking-wide text-muted-foreground uppercase">{t.lab.goals}</h3>
              <div className="h-2 max-w-48 flex-1 overflow-hidden rounded-full bg-surface-2" aria-hidden="true">
                <div className="h-full rounded-full bg-success transition-[width] duration-500 motion-reduce:transition-none" style={{ width: `${(metGoals / missionText.goals.length) * 100}%` }} />
              </div>
              <span className="font-mono text-sm font-bold tabular-nums">
                {metGoals}/{missionText.goals.length}
              </span>
            </div>
            <ul className="m-0 grid list-none gap-x-6 gap-y-1.5 p-0 lg:grid-cols-2">
              {missionText.goals.map((g, i) => (
                <li key={g} className="flex items-start gap-2" data-goal={i} data-met={goals[i] ? 'true' : 'false'}>
                  {goals[i] ? <Check className="mt-0.5 size-5 shrink-0 text-success" aria-hidden="true" /> : <Circle className="mt-0.5 size-5 shrink-0 text-muted-foreground" aria-hidden="true" />}
                  <span className={goals[i] ? 'font-bold' : undefined}>{g}</span>
                </li>
              ))}
            </ul>
          </div>
        </Card>
      )}

      <div
        ref={workspace}
        className={cn(
          'grid grid-cols-[minmax(0,1fr)] gap-3 xl:grid-cols-[236px_minmax(0,1fr)_minmax(340px,420px)]',
          full ? 'h-dvh overflow-auto bg-background p-3 xl:overflow-hidden' : 'xl:h-[min(80vh,780px)] xl:min-h-[600px]',
        )}
        data-testid="lab-workspace"
      >
        {/* ── Left: the board and the parts box ── */}
        <aside className="grid min-h-0 min-w-0 content-start gap-3 rounded-(--radius-md) border-(length:--stroke-thin) border-border bg-card p-3 xl:grid-rows-[auto_minmax(0,1fr)]" aria-label={t.lab.parts}>
          <div className="grid gap-2" role="group" aria-label={t.lab.board}>
            <h2 className="m-0 text-xs font-extrabold tracking-wide text-muted-foreground uppercase">{t.lab.board}</h2>
            <div className="grid grid-cols-2 gap-1.5">
              {(mission === 'free' ? BOARD_IDS : [board]).map((b) => (
                <button
                  key={b}
                  type="button"
                  onClick={() => chooseBoard(b)}
                  aria-pressed={board === b}
                  disabled={mission !== 'free'}
                  className={cn(
                    'grid cursor-pointer justify-items-center gap-1 rounded-(--radius-sm) border-(length:--stroke-thin) px-2 py-2 text-xs font-extrabold transition-colors disabled:cursor-default',
                    board === b ? 'border-primary bg-primary/10 text-foreground' : 'border-border hover:bg-surface-2',
                  )}
                  data-board={b}
                >
                  <BoardIcon id={b} />
                  {t.lab.boards[b]}
                </button>
              ))}
            </div>
          </div>
          <div className="grid min-h-0 content-start gap-2">
            <h2 className="m-0 text-xs font-extrabold tracking-wide text-muted-foreground uppercase">{t.lab.components}</h2>
            <div className="-mx-1 flex min-h-0 gap-1.5 overflow-x-auto px-1 pb-1 xl:grid xl:grid-cols-1 xl:gap-1 xl:overflow-x-visible xl:overflow-y-auto xl:pb-0">
              {PART_TYPES.map((type) => (
                <button
                  key={type}
                  type="button"
                  onClick={() => addPart(type)}
                  className="relative grid w-[88px] shrink-0 cursor-pointer justify-items-center gap-1 rounded-(--radius-sm) border-(length:--stroke-thin) border-border bg-background p-1.5 text-center xl:w-auto text-[11px] leading-tight font-bold transition-colors hover:border-outline hover:bg-surface-2 xl:flex xl:items-center xl:gap-2.5 xl:border-transparent xl:bg-transparent xl:px-2 xl:py-1 xl:text-left xl:text-[13px]"
                  title={fill(t.lab.addPart, { name: t.parts[type] })}
                  data-add={type}
                >
                  <span className="grid size-12 shrink-0 place-items-center rounded-(--radius-xs) bg-surface-2/70 xl:size-11">
                    <PartPreview type={type} />
                  </span>
                  {/* The name is the visible text with «Add:» in front for screen readers (WCAG 2.5.3). */}
                  <span className="line-clamp-2">
                    <span className="sr-only">{fill(t.lab.addPart, { name: '' })}</span>
                    {t.parts[type]}
                  </span>
                  <Plus className="ml-auto size-4 shrink-0 text-muted-foreground max-xl:hidden" aria-hidden="true" />
                </button>
              ))}
            </div>
          </div>
        </aside>

        {/* ── Centre: the toolbar and the bench ── */}
        <section className="flex min-h-0 min-w-0 flex-col gap-2" aria-label={t.lab.bench}>
          <div className="flex flex-wrap items-center gap-1 rounded-(--radius-md) border-(length:--stroke-thin) border-border bg-card p-1.5">
            {running ? (
              <Button size="sm" variant="primary" onClick={() => (stop(), setStatus('stopped'))}>
                <Square aria-hidden="true" />
                {t.lab.stop}
              </Button>
            ) : (
              <Button size="sm" variant="primary" onClick={run} data-testid="run">
                <Play aria-hidden="true" />
                {t.lab.run}
              </Button>
            )}
            <button type="button" className={toolBtn} onClick={run} disabled={status === 'stopped' || status === 'error'} aria-label={t.lab.restart} title={t.lab.restart}>
              <RotateCcw className="size-4" aria-hidden="true" />
              <span className="max-2xl:hidden">{t.lab.restart}</span>
            </button>
            <span className={cn('ml-1 rounded-(--radius-pill) px-3 py-1 text-xs font-extrabold', statusChip.cls)} role="status" data-testid="status">
              {statusChip.text}
            </span>
            {frame && (
              <span className="px-1 font-mono text-xs text-muted-foreground tabular-nums" aria-label={t.lab.time}>
                {(frame.t / 1000).toFixed(1)} s
              </span>
            )}
            <span className="flex-1" />
            <Hint label={`${t.lab.undo} (Ctrl+Z)`}>
              <button type="button" className={iconBtn} onClick={() => travel('undo')} disabled={!steps.undo} aria-label={t.lab.undo} aria-keyshortcuts="Control+Z" data-testid="undo">
                <Undo2 className="size-4" aria-hidden="true" />
              </button>
            </Hint>
            <Hint label={`${t.lab.redo} (Ctrl+Y)`}>
              <button type="button" className={iconBtn} onClick={() => travel('redo')} disabled={!steps.redo} aria-label={t.lab.redo} aria-keyshortcuts="Control+Y Control+Shift+Z" data-testid="redo">
                <Redo2 className="size-4" aria-hidden="true" />
              </button>
            </Hint>
            <button
              type="button"
              className={toolBtn}
              onClick={() => setCheck({ issues: precheck(docRef.current, work.code), ran: false })}
              aria-label={t.precheck.check}
              title={t.precheck.check}
              data-testid="precheck-button"
            >
              <ShieldCheck className="size-4" aria-hidden="true" />
              <span className="max-2xl:hidden">{t.precheck.check}</span>
            </button>
            <div className="inline-flex rounded-(--radius-sm) bg-surface-2 p-0.5" role="group" aria-label={t.lab.viewLabel}>
              {(['3d', '2d'] as const).map((v) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => setView(v)}
                  aria-pressed={view === v}
                  className={cn('inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-(--radius-xs) px-2.5 text-xs font-extrabold transition-colors', view === v ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground')}
                  data-testid={`view-${v}`}
                >
                  {v === '3d' ? <Box className="size-4" aria-hidden="true" /> : <Grid3x3 className="size-4" aria-hidden="true" />}
                  {v === '3d' ? t.lab.view3d : t.lab.view2d}
                </button>
              ))}
            </div>
            <button
              type="button"
              className={toolBtn}
              onClick={() => {
                if (work.doc.wires.length && window.confirm(t.lab.confirmClearWires)) {
                  changeDoc({ ...work.doc, wires: [] })
                  setSelection(null)
                }
              }}
              disabled={!work.doc.wires.length}
              aria-label={t.lab.clearWires}
              title={t.lab.clearWires}
            >
              <Unplug className="size-4" aria-hidden="true" />
              <span className="max-2xl:hidden">{t.lab.clearWires}</span>
            </button>
            <button
              type="button"
              className={toolBtn}
              onClick={() => {
                if (window.confirm(t.lab.confirmClear)) {
                  changeDoc({ ...work.doc, parts: [], wires: [] })
                  setSelection(null)
                }
              }}
              aria-label={t.lab.clearBench}
              title={t.lab.clearBench}
            >
              <Eraser className="size-4" aria-hidden="true" />
            </button>
            <button type="button" className={toolBtn} onClick={() => setSound((v) => !v)} aria-pressed={sound} aria-label={t.lab.sound} title={t.lab.sound}>
              {sound ? <Volume2 className="size-4" aria-hidden="true" /> : <VolumeX className="size-4" aria-hidden="true" />}
            </button>
            <button type="button" className={toolBtn} onClick={toggleFull} aria-pressed={full} aria-label={full ? t.lab.exitFullscreen : t.lab.fullscreen} title={full ? t.lab.exitFullscreen : t.lab.fullscreen}>
              {full ? <Minimize2 className="size-4" aria-hidden="true" /> : <Maximize2 className="size-4" aria-hidden="true" />}
            </button>
          </div>

          {check && (
            <section aria-labelledby="precheck-title" className="grid gap-2 rounded-(--radius-sm) border-(length:--stroke-thin) border-outline bg-card p-2.5" data-testid="precheck">
              <div className="flex items-start justify-between gap-2">
                <h2 id="precheck-title" className="m-0 inline-flex items-center gap-1.5 text-sm">
                  {check.issues.length ? <ShieldAlert className="size-4 text-(--warn-text)" aria-hidden="true" /> : <ShieldCheck className="size-4 text-success" aria-hidden="true" />}
                  {t.precheck.title}
                </h2>
                <Hint label={t.precheck.close}>
                  <button type="button" className={cn(iconBtn, 'size-7')} onClick={() => setCheck(null)} aria-label={t.precheck.close}>
                    <X className="size-4" aria-hidden="true" />
                  </button>
                </Hint>
              </div>
              <p className="m-0 text-sm text-muted-foreground" role="status">
                {check.issues.length ? fill(t.precheck.found, { n: check.issues.length }) : t.precheck.ok}
                {check.ran && check.issues.length > 0 && ` ${t.precheck.runAnyway}`}
              </p>
              {check.issues.length > 0 && (
                <ul className="m-0 grid max-h-36 list-none gap-1.5 overflow-y-auto p-0">
                  {check.issues.map((issue, i) => (
                    <li key={`${issue.code}${issue.part ?? ''}${issue.wire ?? ''}${issue.pin ?? ''}${i}`}>
                      <button
                        type="button"
                        onClick={() => issue.target && setSelection(issue.target)}
                        disabled={!issue.target}
                        className="flex w-full cursor-pointer items-start gap-2 rounded-(--radius-sm) bg-(--warn-bg) p-2 text-left text-sm font-bold text-(--warn-text) transition-shadow hover:shadow-(--shadow-press) disabled:cursor-default"
                        data-issue={issue.code}
                      >
                        <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                        {issueText(issue, work.doc, t)}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}
          {error && (
            <p className="m-0 flex items-start gap-2 rounded-(--radius-sm) border-(length:--stroke-thin) border-destructive bg-(--danger-bg) p-2.5 text-sm font-bold text-destructive" role="alert" data-testid="code-error">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              {fill(t.lab.errorLine, { line: error.line, text: errorText(error, t) })}
            </p>
          )}
          {uniqueFaults.length > 0 && (
            <ul className="m-0 grid max-h-28 list-none gap-1.5 overflow-y-auto p-0" aria-label={t.lab.faults} data-testid="faults">
              {uniqueFaults.map((f) => (
                <li key={`${f.code}${f.part}${f.pin}`} className="flex items-start gap-2 rounded-(--radius-sm) bg-(--warn-bg) p-2 text-sm font-bold text-(--warn-text)" data-fault={f.code}>
                  <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                  {faultText(f, t)}
                </li>
              ))}
            </ul>
          )}

          <div className="min-h-0 flex-1">
            {view === '3d' ? (
              <Bench3D doc={work.doc} onChange={changeDoc} frame={frame} running={running} selection={selection} onSelect={setSelection} onInspect={() => setTab('part')} t={t} pushRef={push3d} highlight={highlight} fill />
            ) : (
              <div className="h-full overflow-auto">
                <Bench doc={work.doc} onChange={changeDoc} frame={frame} running={running} selection={selection} onSelect={setSelection} t={t} highlight={highlight} />
              </div>
            )}
          </div>
          <p className="m-0 text-xs text-muted-foreground">{view === '3d' ? t.lab.howTo3d : t.lab.howTo}</p>
          {view === '3d' && (
            <p className="m-0 text-xs font-bold text-muted-foreground" data-testid="scene-hint">
              {touch ? t.keys.touchHint : t.keys.sceneHint}
            </p>
          )}
        </section>

        {/* ── Right: code and serial monitor, or the selected part ── */}
        <section className="flex min-h-0 min-w-0 flex-col gap-2 rounded-(--radius-md) border-(length:--stroke-thin) border-border bg-card p-2" aria-label={t.lab.code}>
          <div className="flex gap-1 rounded-(--radius-sm) bg-surface-2 p-0.5" role="tablist" aria-label={t.lab.code}>
            {(['code', 'part'] as const).map((id) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={tab === id}
                onClick={() => setTab(id)}
                className={cn('relative inline-flex h-8 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-(--radius-xs) text-sm font-extrabold transition-colors', tab === id ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground')}
                data-testid={`tab-${id}`}
              >
                {id === 'code' ? <Code2 className="size-4" aria-hidden="true" /> : <SlidersHorizontal className="size-4" aria-hidden="true" />}
                {id === 'code' ? t.lab.code : t.lab.partTab}
                {id === 'part' && selection && tab !== 'part' && <span className="size-2 rounded-full bg-primary" aria-hidden="true" />}
              </button>
            ))}
          </div>

          <div className={cn('min-h-0 flex-1 flex-col gap-2', tab === 'code' ? 'flex' : 'hidden')} role="tabpanel">
            <div className="flex flex-wrap items-center justify-end gap-1">
              <button type="button" className={toolBtn} onClick={() => void share()} data-testid="share-project">
                <Share2 className="size-4" aria-hidden="true" />
                {pt.share}
              </button>
              <button type="button" className={toolBtn} onClick={download} title={pt.downloadHint} data-testid="download-ino">
                <Download className="size-4" aria-hidden="true" />
                {pt.download}
              </button>
            </div>
            <div className="h-[420px] min-h-0 xl:h-auto xl:flex-1">
              <CodeEditor value={work.code} onChange={editCode} errorLine={error?.line ?? null} label={t.lab.code} loading={t.lab.loadingEditor} />
            </div>
            <div className="grid gap-1.5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="m-0 inline-flex items-center gap-1.5 text-sm">
                  <Terminal className="size-4" aria-hidden="true" />
                  {t.lab.serial}
                </h2>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    serialRef.current = ''
                    setSerial('')
                  }}
                >
                  {t.lab.clear}
                </Button>
              </div>
              <SerialOutput text={serial} empty={t.lab.serialEmpty} className="h-36" />
              <form
                className="flex gap-2"
                onSubmit={(e) => {
                  e.preventDefault()
                  send()
                }}
              >
                <input
                  className="min-h-9 min-w-0 flex-1 rounded-(--radius-sm) border-(length:--stroke-thin) border-border bg-background px-3 font-mono text-sm"
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  placeholder={t.lab.sendPlaceholder}
                  aria-label={t.lab.sendPlaceholder}
                  disabled={!running}
                />
                <Button size="sm" type="submit" disabled={!running || !input}>
                  {t.lab.send}
                </Button>
              </form>
            </div>
          </div>

          <div className={cn('min-h-0 flex-1 content-start gap-2 overflow-y-auto p-1', tab === 'part' ? 'grid' : 'hidden')} role="tabpanel" data-testid="inspector">
            {selectedPart ? (
              <PartInspector part={selectedPart} frame={frame} t={t} setProps={setProps} running={running} />
            ) : selectedWire ? (
              <>
                <h2 className="m-0 text-base">{t.lab.wire}</h2>
                <label className="grid gap-1 text-sm font-bold">
                  {t.lab.wireColor}
                  <span className="flex flex-wrap gap-1.5">
                    {['#d93025', '#202124', '#e8710a', '#f9ab00', '#188038', '#1a73e8', '#9334e6', '#ffffff'].map((c) => (
                      <button
                        key={c}
                        type="button"
                        className={cn('size-7 cursor-pointer rounded-full border-2', selectedWire.color === c ? 'border-ring' : 'border-border')}
                        style={{ background: c }}
                        aria-label={c}
                        onClick={() => changeDoc({ ...work.doc, wires: work.doc.wires.map((w) => (w.id === selectedWire.id ? { ...w, color: c } : w)) })}
                      />
                    ))}
                  </span>
                </label>
              </>
            ) : (
              <p className="m-0 text-sm text-muted-foreground">{t.lab.nothingSelected}</p>
            )}
            {selection && (
              <div className="flex flex-wrap gap-2 pt-1">
                {selectedPart && (
                  <Button size="sm" onClick={() => changeDoc({ ...work.doc, parts: work.doc.parts.map((p) => (p.id === selectedPart.id ? { ...p, rot: ((p.rot + 1) % 4) as Part['rot'] } : p)) })}>
                    <RotateCw aria-hidden="true" />
                    {t.lab.rotate}
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="danger"
                  onClick={() => {
                    changeDoc(removeSelection(work.doc, selection))
                    setSelection(null)
                  }}
                >
                  <Trash2 aria-hidden="true" />
                  {t.lab.remove}
                </Button>
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  )
}

/** A tiny drawing of each board for the board picker. */
function BoardIcon({ id }: { id: BoardId }) {
  if (id === 'esp32')
    return (
      <svg viewBox="0 0 48 30" className="h-7 w-11" aria-hidden="true">
        <rect x="4" y="5" width="40" height="20" rx="2" fill="#1d1f24" />
        <rect x="30" y="8" width="12" height="14" rx="1" fill="#b9bec7" />
        <path d="M34 10h6M34 13h6M34 16h6M34 19h6" stroke="#8a919c" strokeWidth="1" />
        {Array.from({ length: 10 }, (_, i) => (
          <g key={i}>
            <rect x={7 + i * 2.6} y="5.5" width="1.4" height="1.4" fill="#d9b44a" />
            <rect x={7 + i * 2.6} y="23" width="1.4" height="1.4" fill="#d9b44a" />
          </g>
        ))}
        <rect x="1" y="12" width="5" height="6" rx="1" fill="#c9ced6" />
      </svg>
    )
  return (
    <svg viewBox="0 0 48 30" className="h-7 w-11" aria-hidden="true">
      <rect x="3" y="3" width="42" height="25" rx="2.5" fill="#00878f" />
      <rect x="0" y="6" width="8" height="7" rx="1" fill="#c9ced6" />
      <rect x="0" y="19" width="7" height="6" rx="1" fill="#1d1f24" />
      <rect x="20" y="14" width="18" height="5" rx="1" fill="#1d1f24" />
      {Array.from({ length: 12 }, (_, i) => (
        <rect key={i} x={15 + i * 2.4} y="4.5" width="1.6" height="2" fill="#1d1f24" />
      ))}
      {Array.from({ length: 10 }, (_, i) => (
        <rect key={i} x={19 + i * 2.4} y="24.5" width="1.6" height="2" fill="#1d1f24" />
      ))}
    </svg>
  )
}

export function SerialOutput({ text, empty, className }: { text: string; empty: string; className?: string }) {
  const ref = useRef<HTMLPreElement>(null)
  useEffect(() => {
    const el = ref.current
    if (el) el.scrollTop = el.scrollHeight
  }, [text])
  return (
    <pre
      ref={ref}
      className={cn('m-0 h-44 overflow-auto rounded-(--radius-md) border-(length:--stroke-thin) border-(--code-border) bg-(--code-bg) p-3 font-mono text-[#e6e9ef] text-sm leading-relaxed whitespace-pre-wrap', className)}
      aria-live="off"
      data-testid="serial"
    >
      {text ? text.replace(/\r\n/g, '\n') : <span className="text-(--ink-200)">{empty}</span>}
    </pre>
  )
}

export const PartPreview = memo(function PartPreview({ type }: { type: PartType }) {
  const part: Part = { id: 'preview', type, x: 0, y: 0, rot: 0, props: DEFAULT_PROPS[type] }
  const box: Record<PartType, string> = {
    led: '-6 -30 22 34',
    resistor: '-2 -10 44 20',
    button: '-6 -2 32 34',
    pot: '-6 -32 32 36',
    ldr: '-4 -24 28 28',
    buzzer: '-2 -34 34 36',
    servo: '-40 -6 100 70',
    ultrasonic: '-62 -82 154 84',
    rgb: '-6 -34 42 40',
    pir: '-44 -108 108 112',
    dht: '-16 -80 52 84',
    lcd: '-34 -104 218 108',
    joystick: '-18 -96 76 100',
    motor: '-12 -60 140 64',
    neopixel: '-14 -38 156 42',
    seg7: '-34 -64 128 68',
    relay: '-16 -102 76 106',
    soil: '-16 -100 52 104',
    gas: '-14 -50 48 54',
    ir: '-12 -78 44 82',
  }
  return (
    <svg viewBox={box[type]} className="h-9 w-12" aria-hidden="true">
      <PartArt part={part} />
    </svg>
  )
})

export function PartInspector({ part, frame, t, setProps, running }: { part: Part; frame: FrameState | null; t: ElectronicsText; setProps: (id: string, p: Part['props']) => void; running: boolean }) {
  const range = (label: string, value: number, min: number, max: number, step: number, onInput: (v: number) => void, shown: string) => (
    <label className="grid gap-1 text-sm font-bold">
      <span className="flex justify-between gap-2">
        {label}
        <span className="font-mono tabular-nums">{shown}</span>
      </span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onInput(Number(e.target.value))} className="w-full accent-(--color-primary)" />
    </label>
  )
  return (
    <>
      <h2 className="m-0 text-base">
        {t.parts[part.type]}
        {frame?.burned.includes(part.id) && <span className="ml-2 text-sm text-destructive">· {t.lab.burned}</span>}
      </h2>
      {part.type === 'led' && (
        <>
          <label className="grid gap-1 text-sm font-bold">
            {t.lab.color}
            <select className="min-h-9 rounded-(--radius-sm) border-(length:--stroke-thin) border-border bg-card px-2" value={part.props.color} onChange={(e) => setProps(part.id, { color: e.target.value as LedColor })}>
              {LED_COLORS.map((c) => (
                <option key={c} value={c}>
                  {t.colors[c]}
                </option>
              ))}
            </select>
          </label>
          {running && frame && (
            <p className="m-0 text-sm">
              {t.lab.current}: <span className="font-mono">{(frame.ledMa[part.id] ?? 0).toFixed(1)} mA</span>
            </p>
          )}
        </>
      )}
      {part.type === 'resistor' && (
        <label className="grid gap-1 text-sm font-bold">
          {t.lab.resistance}
          <select className="min-h-9 rounded-(--radius-sm) border-(length:--stroke-thin) border-border bg-card px-2" value={part.props.ohms} onChange={(e) => setProps(part.id, { ohms: Number(e.target.value) })}>
            {RESISTOR_VALUES.map((v) => (
              <option key={v} value={v}>
                {formatOhms(v)}
              </option>
            ))}
          </select>
        </label>
      )}
      {part.type === 'button' && (
        <Button
          size="sm"
          className="w-fit"
          onPointerDown={() => setProps(part.id, { pressed: true })}
          onPointerUp={() => setProps(part.id, { pressed: false })}
          onPointerLeave={() => part.props.pressed && setProps(part.id, { pressed: false })}
          onKeyDown={(e) => (e.key === ' ' || e.key === 'Enter') && setProps(part.id, { pressed: true })}
          onKeyUp={() => setProps(part.id, { pressed: false })}
          aria-pressed={Boolean(part.props.pressed)}
        >
          {t.lab.press}
        </Button>
      )}
      {part.type === 'pot' && range(t.lab.knob, part.props.pos ?? 0.5, 0, 1, 0.01, (v) => setProps(part.id, { pos: v }), `${Math.round((part.props.pos ?? 0.5) * 100)}%`)}
      {part.type === 'ldr' && range(t.lab.light, part.props.light ?? 0.5, 0, 1, 0.01, (v) => setProps(part.id, { light: v }), `${Math.round((part.props.light ?? 0.5) * 100)}%`)}
      {part.type === 'pir' && (
        <label className="flex items-center gap-2 text-sm font-bold">
          <input type="checkbox" checked={Boolean(part.props.motion)} onChange={(e) => setProps(part.id, { motion: e.target.checked })} className="size-4 accent-(--color-primary)" />
          {t.lab.motion}
        </label>
      )}
      {part.type === 'dht' && (
        <>
          {range(t.lab.temp, part.props.temp ?? 24, -10, 50, 1, (v) => setProps(part.id, { temp: v }), `${part.props.temp ?? 24} °C`)}
          {range(t.lab.humidity, part.props.humidity ?? 45, 0, 100, 1, (v) => setProps(part.id, { humidity: v }), `${part.props.humidity ?? 45} %`)}
        </>
      )}
      {part.type === 'joystick' && (
        <>
          {range(t.lab.stickX, part.props.jx ?? 0.5, 0, 1, 0.01, (v) => setProps(part.id, { jx: v }), `${Math.round((part.props.jx ?? 0.5) * 100)}%`)}
          {range(t.lab.stickY, part.props.jy ?? 0.5, 0, 1, 0.01, (v) => setProps(part.id, { jy: v }), `${Math.round((part.props.jy ?? 0.5) * 100)}%`)}
          <Button
            size="sm"
            className="w-fit"
            onPointerDown={() => setProps(part.id, { pressed: true })}
            onPointerUp={() => setProps(part.id, { pressed: false })}
            onPointerLeave={() => part.props.pressed && setProps(part.id, { pressed: false })}
            aria-pressed={Boolean(part.props.pressed)}
          >
            {t.lab.press}
          </Button>
        </>
      )}
      {part.type === 'ultrasonic' &&
        range(t.lab.distance, part.props.distance ?? 30, 2, 450, 1, (v) => setProps(part.id, { distance: v }), `${part.props.distance ?? 30} ${t.lab.cm}`)}
      {part.type === 'soil' && range(t.lab.moisture, part.props.moisture ?? 0.5, 0, 1, 0.01, (v) => setProps(part.id, { moisture: v }), `${Math.round((part.props.moisture ?? 0.5) * 100)}%`)}
      {part.type === 'gas' && range(t.lab.gas, part.props.gas ?? 0.05, 0, 1, 0.01, (v) => setProps(part.id, { gas: v }), `${Math.round((part.props.gas ?? 0.05) * 100)}%`)}
      {part.type === 'ir' && (
        <label className="flex items-center gap-2 text-sm font-bold">
          <input type="checkbox" checked={Boolean(part.props.near)} onChange={(e) => setProps(part.id, { near: e.target.checked })} className="size-4 accent-(--color-primary)" data-testid="ir-near" />
          {t.lab.near}
        </label>
      )}
      {part.type === 'motor' && running && frame && (
        <p className="m-0 text-sm">
          {t.lab.speed}: <span className="font-mono">{Math.round((frame.motors?.[part.id] ?? 0) * 100)}%</span>
        </p>
      )}
      {part.type === 'relay' && running && frame && <p className="m-0 text-sm font-bold">{frame.relays?.[part.id] ? t.lab.relayOn : t.lab.relayOff}</p>}
    </>
  )
}
