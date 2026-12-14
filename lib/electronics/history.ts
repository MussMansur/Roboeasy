/**
 * Undo and redo for the lab bench: a pure stack of past and future states.
 * Each function returns a new history; nothing is mutated. The oldest state
 * is dropped when the stack is deeper than `limit`.
 */

import type { CircuitDoc } from './board'

/**
 * True when two bench states differ only in live controls (a knob, a button,
 * a light level, a distance), not in what stands where, how it is wired or
 * which part it is (an LED's colour, a resistor's value). Such changes are not
 * steps of the history: holding a button must not fill the undo list.
 */
export function sameLayout(a: CircuitDoc, b: CircuitDoc): boolean {
  if (JSON.stringify(a.robot) !== JSON.stringify(b.robot)) return false
  if ((a.board ?? 'uno') !== (b.board ?? 'uno') || a.parts.length !== b.parts.length || a.wires.length !== b.wires.length) return false
  for (let i = 0; i < a.parts.length; i++) {
    const p = a.parts[i]
    const q = b.parts[i]
    if (p.props.unmounted !== q.props.unmounted || p.props.reversed !== q.props.reversed) return false
    if (p.props.wheelMm !== q.props.wheelMm || p.props.leftDrive !== q.props.leftDrive || p.props.facing !== q.props.facing) return false
    if (p.id !== q.id || p.type !== q.type || p.x !== q.x || p.y !== q.y || p.rot !== q.rot || p.props.color !== q.props.color || p.props.ohms !== q.props.ohms)
      return false
  }
  for (let i = 0; i < a.wires.length; i++) {
    const v = a.wires[i]
    const w = b.wires[i]
    if (v.id !== w.id || v.a !== w.a || v.b !== w.b || v.color !== w.color) return false
  }
  return true
}

export interface History<T> {
  past: T[]
  present: T
  future: T[]
  limit: number
}

export const HISTORY_LIMIT = 100

export function createHistory<T>(present: T, limit = HISTORY_LIMIT): History<T> {
  return { past: [], present, future: [], limit: Math.max(1, limit) }
}

/** A new state after an action: the old one goes to the past, the redo list is cleared. */
export function record<T>(h: History<T>, next: T): History<T> {
  if (Object.is(next, h.present)) return h
  const past = [...h.past, h.present]
  if (past.length > h.limit) past.splice(0, past.length - h.limit)
  return { ...h, past, present: next, future: [] }
}

/** Replaces the present without a step in the history (a knob turned, a button held). */
export function replace<T>(h: History<T>, next: T): History<T> {
  return Object.is(next, h.present) ? h : { ...h, present: next }
}

export const canUndo = <T>(h: History<T>) => h.past.length > 0
export const canRedo = <T>(h: History<T>) => h.future.length > 0

export function undo<T>(h: History<T>): History<T> {
  if (!h.past.length) return h
  const previous = h.past[h.past.length - 1]
  return { ...h, past: h.past.slice(0, -1), present: previous, future: [h.present, ...h.future] }
}

export function redo<T>(h: History<T>): History<T> {
  if (!h.future.length) return h
  const [next, ...rest] = h.future
  return { ...h, past: [...h.past, h.present], present: next, future: rest }
}
