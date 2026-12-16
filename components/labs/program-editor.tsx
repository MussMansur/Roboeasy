'use client'

/**
 * The program of a lab step: Python text for SPIKE (a plain textarea with
 * line numbers, the running line and the error line marked), or WeDo icon
 * blocks for WeDo (the same editor as the WeDo lessons). The program is kept
 * as text in the step's config (`program`): WeDo blocks as JSON.
 */

import { useMemo, useRef } from 'react'
import { Undo2 } from 'lucide-react'

import { buttonVariants } from '@/components/ui/button'
import { WedoEditor } from '@/components/wedo/wedo-editor'
import type { Lang, LabsText } from '@/lib/i18n/labs'
import { getWedoText } from '@/lib/i18n/wedo'
import { parseWedoProgram } from '@/lib/wedo/schema'
import type { WedoOp, WedoStep } from '@/lib/wedo/types'
import { cn } from '@/lib/utils'

interface Props {
  lang: 'python' | 'wedo' | 'arduino' | 'esp32'
  /** The step's own note under the editor (what the program can use). */
  note?: string
  value: string
  onChange: (s: string) => void
  onReset: () => void
  /** Python: the line running now; WeDo: the block path. */
  active: number | string | null
  errorLine: number | null
  tx: LabsText
  palette?: string[]
  start?: string
  uiLang: Lang
}

const LINE = 24 // px, matches leading-6

export function ProgramEditor({ lang, value, onChange, onReset, active, errorLine, tx, palette, start, uiLang, note }: Props) {
  if (lang === 'wedo') return <WedoProgramEditor value={value} onChange={onChange} active={typeof active === 'string' ? active : null} palette={palette} start={start} uiLang={uiLang} />
  const text = note ?? (lang === 'arduino' ? tx.editorNoteCpp : lang === 'esp32' ? tx.editorNoteEsp : tx.editorNote)
  return <PythonEditor value={value} onChange={onChange} onReset={onReset} active={typeof active === 'number' ? active : null} errorLine={errorLine} tx={tx} note={text} indent={lang === 'python' ? 4 : 2} />
}

function PythonEditor({ value, onChange, onReset, active, errorLine, tx, note, indent }: { value: string; onChange: (s: string) => void; onReset: () => void; active: number | null; errorLine: number | null; tx: LabsText; note: string; indent: number }) {
  const area = useRef<HTMLTextAreaElement>(null)
  const gutter = useRef<HTMLDivElement>(null)
  const lines = Math.max(1, value.split('\n').length)
  return (
    <div className="grid gap-2">
      <label className="font-display text-lg font-bold" htmlFor="lab-program">
        {tx.editorLabel}
      </label>
      <p className="m-0 text-sm text-muted-foreground">{note}</p>
      <div className="relative flex max-h-[28rem] min-h-64 overflow-hidden rounded-(--radius-md) border-(length:--stroke) border-outline bg-[#1d1b16] font-mono text-sm text-[#f5efe0]">
        <div ref={gutter} className="w-10 shrink-0 overflow-hidden bg-[#2a2720] py-2 text-right text-xs leading-6 text-[#a8a08c] select-none" aria-hidden="true">
          {Array.from({ length: lines }, (_, i) => (
            <div key={i} className={cn('pr-2', active === i + 1 && 'bg-[#3f6212] text-white', errorLine === i + 1 && 'bg-[#9f1239] text-white')} style={{ height: LINE }}>
              {i + 1}
            </div>
          ))}
        </div>
        <textarea
          id="lab-program"
          ref={area}
          className="min-h-64 flex-1 resize-none overflow-auto bg-transparent px-3 py-2 leading-6 whitespace-pre outline-none focus-visible:ring-3 focus-visible:ring-(--focus) focus-visible:ring-inset"
          spellCheck={false}
          autoCapitalize="off"
          autoComplete="off"
          autoCorrect="off"
          maxLength={6000}
          value={value}
          aria-describedby={errorLine ? 'lab-program-error' : undefined}
          onScroll={(e) => {
            if (gutter.current) gutter.current.scrollTop = e.currentTarget.scrollTop
          }}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            // Tab indents by 4 spaces; Escape then Tab leaves the editor (no keyboard trap).
            if (e.key === 'Tab' && !e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey && area.current?.dataset.escaped !== '1') {
              e.preventDefault()
              const el = e.currentTarget
              const s = el.selectionStart
              const next = value.slice(0, s) + ' '.repeat(indent) + value.slice(el.selectionEnd)
              onChange(next)
              requestAnimationFrame(() => el.setSelectionRange(s + indent, s + indent))
            }
            if (area.current) area.current.dataset.escaped = e.key === 'Escape' ? '1' : '0'
          }}
        />
      </div>
      {errorLine ? (
        <p id="lab-program-error" className="sr-only">
          {tx.line.replace('{n}', String(errorLine))}
        </p>
      ) : null}
      <button type="button" className={buttonVariants({ variant: 'ghost', size: 'sm', className: 'justify-self-start' })} onClick={onReset}>
        <Undo2 aria-hidden="true" />
        {tx.resetCode}
      </button>
    </div>
  )
}

function WedoProgramEditor({ value, onChange, active, palette, start, uiLang }: { value: string; onChange: (s: string) => void; active: string | null; palette?: string[]; start?: string; uiLang: Lang }) {
  const wt = getWedoText(uiLang)
  const program = useMemo<WedoStep[]>(() => {
    try {
      const r = parseWedoProgram(JSON.parse(value))
      return r.ok ? r.value : []
    } catch {
      return []
    }
  }, [value])
  const initial = useMemo<WedoStep[]>(() => {
    try {
      const r = parseWedoProgram(JSON.parse(start ?? '[]'))
      return r.ok ? r.value : []
    } catch {
      return []
    }
  }, [start])
  return <WedoEditor program={program} onChange={(s) => onChange(JSON.stringify(s))} palette={(palette ?? []) as WedoOp[]} t={wt} highlight={active} initial={initial} label={wt.editor.program} />
}
