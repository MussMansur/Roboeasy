'use client'

import { useEffect, useState } from 'react'
import { Car, Fan, Flame, FolderOpen, Gamepad2, Moon, Rainbow, Save, ShieldAlert, Sprout, Timer, Trash2, Users } from 'lucide-react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { type SavedProject, type Workspace, loadProjects, removeProject, saveProject } from '@/lib/electronics/my-projects'
import { PROJECTS, PROJECT_IDS, type ProjectId } from '@/lib/electronics/projects'
import type { Locale } from '@/lib/i18n/config'
import type { ElectronicsText } from '@/lib/i18n/electronics'
import type { ProjectsText } from '@/lib/i18n/electronics-projects'

const ICONS = { Rainbow, Car, Sprout, Flame, Fan, Users, Moon, Gamepad2, Timer, ShieldAlert } as const
const TINT: Record<ProjectId, string> = {
  rainbow: '#9334e6',
  parking: '#1a73e8',
  plant: '#188038',
  fire: '#d93025',
  fan: '#00878f',
  counter: '#e8710a',
  nightlight: '#3949ab',
  joycar: '#f9ab00',
  stopwatch: '#5f6368',
  security: '#c5221f',
}

const fill = (text: string, params: Record<string, string | number>) => text.replace(/\{(\w+)\}/g, (_, k: string) => String(params[k] ?? ''))

/** The lab's projects: ready devices and the ones saved in this browser. */
export function ProjectsDialog({
  open,
  onOpenChange,
  lang,
  t,
  pt,
  current,
  onOpen,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  lang: Locale
  t: ElectronicsText
  pt: ProjectsText
  /** What is on the bench now (for «Save»). */
  current: Workspace
  /** Opens a project on the bench; false when the user changed their mind. */
  onOpen: (work: Workspace, name: string, ready?: ProjectId) => boolean
}) {
  const [tab, setTab] = useState<'ready' | 'mine'>('ready')
  const [mine, setMine] = useState<SavedProject[]>([])
  const [name, setName] = useState('')
  useEffect(() => {
    if (open) setMine(loadProjects())
  }, [open])

  const openReady = (id: ProjectId) => {
    const p = PROJECTS[id]
    if (onOpen({ code: p.code, doc: p.doc }, pt.projects[id].title, id)) onOpenChange(false)
  }
  const save = () => {
    const p = saveProject(name || pt.defaultName, current)
    setMine(loadProjects())
    setName(p.name)
    toast.success(pt.saved, { description: p.name })
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent closeLabel={pt.close} className="max-h-[90dvh] max-w-4xl overflow-y-auto" data-testid="projects-dialog">
        <DialogHeader>
          <DialogTitle>{pt.title}</DialogTitle>
          <DialogDescription>{pt.lead}</DialogDescription>
        </DialogHeader>
        <Tabs value={tab} onValueChange={(v) => setTab(v as typeof tab)} className="gap-3">
          <TabsList aria-label={pt.title}>
            <TabsTrigger value="ready" data-testid="projects-tab-ready">
              {pt.tabReady}
            </TabsTrigger>
            <TabsTrigger value="mine" data-testid="projects-tab-mine">
              {pt.tabMine}
            </TabsTrigger>
          </TabsList>
          <TabsContent value="ready">
            <ul className="m-0 grid list-none gap-3 p-0 sm:grid-cols-2">
              {PROJECT_IDS.map((id) => {
                const p = PROJECTS[id]
                const text = pt.projects[id]
                const Icon = ICONS[p.icon as keyof typeof ICONS] ?? FolderOpen
                return (
                  <li key={id} className="grid gap-2 rounded-(--radius-md) border-(length:--stroke-thin) border-border bg-card p-3" data-project={id}>
                    <div className="flex items-start gap-3">
                      <span className="grid size-11 shrink-0 place-items-center rounded-(--radius-sm) text-white" style={{ background: TINT[id] }}>
                        <Icon className="size-6" aria-hidden="true" />
                      </span>
                      <div className="grid min-w-0 gap-0.5">
                        <h3 className="m-0 text-base">{text.title}</h3>
                        <p className="m-0 text-sm text-muted-foreground">{text.text}</p>
                      </div>
                    </div>
                    <ul className="m-0 flex list-none flex-wrap gap-1 p-0" aria-label={t.lab.components}>
                      {p.parts.map((type) => (
                        <li key={type} className="rounded-(--radius-pill) bg-surface-2 px-2 py-0.5 text-xs font-bold">
                          {t.parts[type]}
                        </li>
                      ))}
                    </ul>
                    <p className="m-0 text-xs">
                      <span className="font-extrabold">{pt.tryIt}:</span> {text.try}
                    </p>
                    <Button size="sm" className="w-fit" onClick={() => openReady(id)} data-testid={`open-project-${id}`}>
                      <FolderOpen aria-hidden="true" />
                      {pt.openProject}
                    </Button>
                  </li>
                )
              })}
            </ul>
          </TabsContent>
          <TabsContent value="mine" className="grid gap-3">
            <form
              className="grid gap-2 rounded-(--radius-md) border-(length:--stroke-thin) border-border p-3"
              onSubmit={(e) => {
                e.preventDefault()
                save()
              }}
            >
              <h3 className="m-0 text-sm">{pt.saveTitle}</h3>
              <div className="flex flex-wrap gap-2">
                <input
                  className="min-h-9 min-w-0 flex-1 rounded-(--radius-sm) border-(length:--stroke-thin) border-border bg-background px-3 text-sm"
                  value={name}
                  maxLength={60}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={pt.namePlaceholder}
                  aria-label={pt.namePlaceholder}
                  data-testid="project-name"
                />
                <Button size="sm" type="submit" data-testid="save-project">
                  <Save aria-hidden="true" />
                  {pt.save}
                </Button>
              </div>
            </form>
            {mine.length === 0 ? (
              <p className="m-0 text-sm text-muted-foreground">{pt.empty}</p>
            ) : (
              <ul className="m-0 grid list-none gap-2 p-0" data-testid="my-projects">
                {mine.map((p) => (
                  <li
                    key={p.id}
                    className="flex flex-wrap items-center gap-2 rounded-(--radius-sm) border-(length:--stroke-thin) border-border bg-card p-2.5"
                    data-saved={p.name}
                  >
                    <div className="grid min-w-0 flex-1 gap-0.5">
                      <span className="truncate font-bold">{p.name}</span>
                      <span className="text-xs text-muted-foreground">
                        {t.lab.boards[p.work.doc.board ?? 'uno']} · {fill(pt.parts, { n: p.work.doc.parts.length })} ·{' '}
                        {new Date(p.savedAt).toLocaleDateString(lang === 'kk' ? 'kk-KZ' : lang)}
                      </span>
                    </div>
                    <Button size="sm" onClick={() => onOpen(p.work, p.name) && onOpenChange(false)}>
                      <FolderOpen aria-hidden="true" />
                      {pt.openProject}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        if (!window.confirm(fill(pt.confirmRemove, { name: p.name }))) return
                        removeProject(p.id)
                        setMine(loadProjects())
                      }}
                      aria-label={`${pt.remove}: ${p.name}`}
                    >
                      <Trash2 aria-hidden="true" />
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  )
}
