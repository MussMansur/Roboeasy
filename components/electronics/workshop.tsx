'use client'
import { useState, useEffect, useRef, useMemo } from 'react'
import { pinPlan, configDiff, timerWarnings } from '@/lib/electronics/workshop-pins'
import {Instruments} from './workshop-instruments'
import { Environment } from './workshop-environment'
import { CableEditor } from './workshop-wires'
import { CourseEditor } from './workshop-field'
import { Button } from '@/components/ui/button'
import {
  type Project,
  type Node,
  all,
  add,
  blank,
  pickerExample,
  assemble,
  save,
  saved,
  kit,
  kinds,
  title,
  limit,
  required,
  issues,
  poses,
  circuit,
  workspace,
  sketch,
  validate,
} from '@/lib/electronics/workshop'
import { boardOf } from '@/lib/electronics/board'
import { parse } from '@/lib/electronics/lang'
import type { Locale } from '@/lib/i18n/config'
import { getElectronicsText } from '@/lib/i18n/electronics'
import { RobotTest } from './robot-test'
import { errorText, faultText } from './lab'
import { CodeEditor } from './code-editor'
import type { createBuilder } from './three/rover-scene'

const input = 'min-w-0 max-w-full rounded-lg border border-outline bg-card px-2 py-2'
const row = 'flex flex-wrap items-center gap-2'
const panel = 'grid content-start gap-2 rounded-2xl border-2 border-outline bg-card p-3 min-w-0'
const ruSteps = [
  'Каталог',
  'Основание',
  'Приводы',
  'Ярусы',
  'Драйвер',
  'Контроллер',
  'Поворотная голова',
  'Питание',
  'Проводка',
  'Программа',
  'Заезд',
]
const ruHints = [
  'Выберите деталь, затем задайте крепление и координаты.',
  'Поставьте нижнюю пластину отверстиями вверх.',
  'Закрепите TT попарно. На каждый вал наденьте одно колесо.',
  'Соедините три пластины стойками 25 мм.',
  'Закрепите драйвер на подушке. Канал A ведёт левую сторону, B — правую.',
  'Установите плату и совместите гребёнки расширения.',
  'Наденьте качалку на SG90 и закрепите сонар на кронштейне.',
  'Установите элементы и преобразователь. Это учебная модель питания.',
  'Соедините питание, землю и сигналы. Проверьте выводы в карте.',
  'Выберите шаблон или напишите свой скетч.',
  'Назовите робота, выберите поле и сохраните версию.',
]
function download(name: string, content: string) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([content], { type: 'text/plain' }))
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 500)
}
import {
  branch,
  affected,
  bundle,
  detach,
  disassemble,
  insertBundle,
  sockets,
} from '@/lib/electronics/workshop-assembly'
export default function Workshop({ lang, arena = false }: { lang: Locale; arena?: boolean }) {
  const query = new URLSearchParams(location.search)
  const entry = query.get('workshop')
  const [projects, list] = useState(saved)
  const [p, set] = useState<Project>(() => {
    const found = projects.find((x) => x.id + ':' + x.rev === entry)
    if (found) return found
    const next = blank(query.get('board') === 'esp32' ? 'esp32' : 'uno')
    if (entry === 'picker') return pickerExample(next.board)
    if (entry === 'example') for (let i = 1; i <= 9; i++) assemble(next, i)
    return next
  })
  const [step, go] = useState(entry === 'guided' ? 1 : 0)
  const [selected, pick] = useState('')
  const [filter, search] = useState('')
  const [status, notify] = useState('')
  const [activeLeg, highlight] = useState('')
  const [previewAngles, turn] = useState<Record<string, number>>({})
  const angles = useMemo(
    () => Object.fromEntries(all(p, 'servo').map((n, i) => ['servo' + (i + 1), previewAngles[n.id] ?? 90])),
    [p.nodes, previewAngles],
  )
  const [isolated, isolate] = useState(false)
  const [gizmo, setGizmo] = useState<'translate' | 'rotate' | 'off'>('off')
  const [local, setLocal] = useState(false)
  const [grid, setGrid] = useState(5)
  const [fitting, fit] = useState(false)
  const choose = useRef<(id: string) => void>(() => {})
  const [drag, dragSet] = useState(false)
  const [quality, qualitySet] = useState(1.4)
  const [tab, tabSet] = useState(0)
  const [canvas, bind] = useState<HTMLCanvasElement | null>(null)
  const [ready, show] = useState(false)
  const view = useRef<ReturnType<typeof createBuilder> | null>(null)
  const past = useRef<Project[]>([]),
    future = useRef<Project[]>([])
  const t = getElectronicsText(lang)
  const tr = (ru: string, en: string, kk: string) => (lang === 'ru' ? ru : lang === 'kk' ? kk : en)
  const steps =
    lang === 'ru'
      ? ruSteps
      : tr(
          '',
          'Catalogue|Base|Drive|Decks|Driver|Controller|Sensor head|Power|Wiring|Sketch|Trial',
          'Каталог|Негіз|Жетек|Қабаттар|Драйвер|Контроллер|Датчик|Қуат|Сымдар|Бағдарлама|Сынақ',
        ).split('|')
  const hints =
    lang === 'ru'
      ? ruHints
      : tr(
          '',
          'Select a part and its mount.|Set the base on the grid.|Attach each wheel to a TT shaft.|Use four 25 mm posts per deck.|A drives the left side, B the right.|Align the headers.|Attach sonar to the SG90 arm.|Install the cells and converter. Educational model.|Check supply, ground and signal pins.|Choose a template or edit C++.|Name the robot and choose a course.',
          'Бөлшек пен бекіткішті таңдаңыз.|Негізді орнатыңыз.|Әр дөңгелекті TT білігіне бекітіңіз.|Әр қабатқа төрт 25 мм тірек қажет.|A сол жақты, B оң жақты басқарады.|Түйіспелерді туралаңыз.|Сонарды SG90 иінтірегіне бекітіңіз.|Қуат көзін орнатыңыз. Оқу үлгісі.|Қуат пен сигналдарды тексеріңіз.|Үлгіні таңдаңыз немесе C++ жазыңыз.|Атау мен алаңды таңдаңыз.',
        ).split('|')
  const lab = '/' + lang + '/electronics/lab'
  const address = (x: Project, run = false) =>
    (run ? '/' + lang + '/arena' : lab) + '?workshop=' + x.id + ':' + x.rev
  const geometry = JSON.stringify([
    p.nodes,
    p.board,
    p.diameter,
    p.wired,
    p.pins,
    p.power,
    p.map,
    p.walls,
    p.joints,
    p.environment,
    p.course,
    p.rev,
    p.id,
  ])
  const doc = useMemo(() => workspace(p), [geometry])
  const item = p.nodes.find((n) => n.id === selected)
  const problems = useMemo(() => issues(p), [geometry, !!p.code.trim()])
  const current = projects.find((x) => x.id === p.id && x.rev === p.rev)
  const label = (n: Node) => title(p, n.k) + ' · ' + (all(p, n.k).indexOf(n) + 1)
  function change(fn: (q: Project) => void) {
    const next = structuredClone(p)
    try {
      fn(next)
      validate(next)
    } catch (e) {
      notify(String(e).slice(0, 180))
      return
    }
    past.current = [...past.current.slice(-49), p]
    future.current = []
    set(next)
    notify('')
  }
  function travel(back: boolean) {
    const from = back ? past : future,
      to = back ? future : past
    const q = from.current.pop()
    if (q) {
      to.current.push(p)
      set({ ...q, rev: p.rev, time: p.time })
      notify('')
    }
  }
  function edit(fn: (n: Node) => void) {
    if (item && !item.locked) change((q) => fn(q.nodes.find((n) => n.id === selected)!))
  }
  function remove(keep = false) {
    if (!item || item.locked) return
    const ids = keep ? new Set([selected]) : branch(p, selected)
    const leads = affected(p, ids)
    const msg = [
      keep
        ? tr('Отсоединить потомков', 'Detach children', 'Бөлшектерді ажырату')
        : tr('Снять узел', 'Remove assembly', 'Торапты алып тастау'),
      ...p.nodes.filter((n) => ids.has(n.id)).map(label),
      ...leads,
    ]
    if ((ids.size > 1 || leads.length || keep) && !confirm(msg.join(' · '))) return
    change((q) => disassemble(q, selected, keep, angles))
    pick('')
  }
  function paste(raw: unknown, mirror = false) {
    change((q) => {
      const id = insertBundle(q, raw, mirror)
      pick(id)
    })
  }
  choose.current = (id) => {
    if (id.startsWith('@mount:') && item) {
      const socket = sockets(p, item)[Number(id.slice(7))]
      if (socket) edit((n) => Object.assign(n, socket))
      fit(false)
    } else {
      pick(id)
      fit(false)
    }
  }
  function commit(run = false, copy = false) {
    try {
      const q = save({
        ...p,
        ...(copy ? { id: crypto.randomUUID(), rev: 0, name: p.name.slice(0, 75) + ' II' } : {}),
        image: view.current?.thumbnail() ?? p.image,
      })
      if (run) {
        location.assign(address(q, true))
        return
      }
      set(q)
      list(saved())
      history.replaceState(null, '', address(q, arena))
      notify('✓ ' + q.name + ' · v' + q.rev)
    } catch (e) {
      notify(String(e))
    }
  }
  useEffect(() => {
    if (!canvas) return
    let dead = false
    import('./three/rover-scene')
      .then(({ createBuilder }) => {
        if (dead) return
        view.current = createBuilder(canvas, (id) => choose.current(id))
        show(true)
      })
      .catch(() => notify('WebGL · используйте дерево деталей'))
    return () => {
      dead = true
      view.current?.dispose()
      view.current = null
    }
  }, [canvas])
  useEffect(() => {
    if (!ready || !view.current) return
    const visible = isolated && item ? branch(p, item.id) : undefined
    const items = poses(p, angles).filter((n, i) => !p.nodes[i].hidden && (!visible || visible.has(n.id)))
    const markers =
      item && fitting
        ? sockets(p, item)
            .map((v, i) => {
              const parent = items.find((n) => n.id === v.parent)
              if (!parent) return null
              const a = (parent.angle * Math.PI) / 180
              const [x, y, z] = parent.position
              const position: [number, number, number] = [
                x + (v.x * Math.cos(a) - v.z * Math.sin(a)) / 10,
                y + v.y / 10,
                z + (v.z * Math.cos(a) + v.x * Math.sin(a)) / 10,
              ]
              return { id: '@mount:' + i, position }
            })
            .filter((v) => v !== null)
        : []
    view.current.show(
      {
        items,
        radius: p.diameter / 20,
        project: p,
        leads: doc.assembly3d?.leads,
        activeLeg: tab === 2 ? activeLeg : undefined,
      },
      selected,
      fitting,
      markers,
    )
  }, [geometry, ready, selected, angles, isolated, activeLeg, tab, fitting])
  useEffect(() => {
    if (!ready) return
    void view.current?.manipulate(
      selected,
      tab > 1 || item?.locked || fitting ? 'off' : gizmo,
      local,
      grid,
      (dx, dy, dz, angle) => {
        edit((n) => {
          const yaw = ((poses(p, angles).find((m) => m.id === n.parent)?.angle ?? 0) * Math.PI) / 180
          n.x += Math.round((dx * Math.cos(yaw) + dz * Math.sin(yaw)) * 100) / 100
          n.z += Math.round((-dx * Math.sin(yaw) + dz * Math.cos(yaw)) * 100) / 100
          n.y += Math.round(dy * 100) / 100
          n.a = Math.round((n.a + angle) * 100) / 100
        })
      },
    )
  })
  useEffect(() => {
    if (ready) view.current?.quality(quality)
  }, [quality, ready])
  useEffect(() => {
    if (arena) return
    function key(e: KeyboardEvent) {
      if ((e.target as HTMLElement)?.closest('input,textarea,select,[contenteditable=true]')) return
      if ((e.ctrlKey || e.metaKey) && e.code === 'KeyZ') {
        e.preventDefault()
        travel(!e.shiftKey)
      }
      if (e.key === 'Delete') remove()
      if ((e.ctrlKey || e.metaKey) && e.code === 'KeyY') {
        e.preventDefault()
        travel(false)
      }
      if (
        item &&
        !item.locked &&
        ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'PageUp', 'PageDown'].includes(e.key)
      ) {
        e.preventDefault()
        const key = e.key.startsWith('Page') ? 'y' : e.key === 'ArrowUp' || e.key === 'ArrowDown' ? 'z' : 'x'
        edit(
          (n) => (n[key] += (e.altKey ? 1 : 5) * (['ArrowUp', 'ArrowLeft', 'PageDown'].includes(e.key) ? -1 : 1)),
        )
      }
      if (e.key === 'Escape') {
        pick('')
        isolate(false)
        setGizmo('off')
        fit(false)
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  useEffect(() => {
    view.current?.move(
      drag
        ? (id, dx, dz, dy) => {
            pick(id)
            change((q) => {
              const n = q.nodes.find((m) => m.id === id)
              if (!n || n.locked) return
              const a = ((poses(q, angles).find((m) => m.id === n.parent)?.angle ?? 0) * Math.PI) / 180
              n.y += dy
              n.x = Math.round(n.x + dx * Math.cos(a) + dz * Math.sin(a))
              n.z = Math.round(n.z - dx * Math.sin(a) + dz * Math.cos(a))
            })
          }
        : undefined,
    )
  })
  const gallery = entry === 'list' || (!['guided', 'free', 'example', 'picker'].includes(entry ?? '') && !current)
  const file = (
    <label className={input + ' cursor-pointer'}>
      ↑ JSON
      <input
        hidden
        type="file"
        accept=".json"
        onChange={async (e) => {
          const file = e.target.files?.[0]
          if (!file) return
          try {
            if (file.size > 500000) throw Error('500 KB')
            const imported = validate(JSON.parse(await file.text()))
            const q = save({ ...imported, id: crypto.randomUUID(), rev: 0 })
            location.assign(address(q))
          } catch (e) {
            notify(String(e).slice(0, 180))
          }
        }}
      />
    </label>
  )
  if (gallery)
    return (
      <main className="mx-auto grid max-w-6xl gap-5 p-5">
        <h1>{tr('Мои роботы', 'My robots', 'Менің роботтарым')}</h1>
        <div className={row}>
          <Button onClick={() => location.assign(lab + '?workshop=guided')}>
            ＋ {tr('Собрать по шагам', 'Guided build', 'Қадаммен жинау')}
          </Button>
          {file}
          <a href={lab}>← {t.lab.title}</a>
        </div>
        <a className={input} href={lab + '?workshop=picker&board=esp32'}>
          {tr('Погрузчик с захватом', 'Gripper example', 'Қысқышы бар робот')}
        </a>
        {entry !== 'list' && <p role="alert">Версия недоступна</p>}
        {status}
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {projects.map((q) => (
            <article key={q.id + q.rev} className={panel}>
              {q.image && <img className="w-full rounded-xl" src={q.image} alt={q.name} />}
              <strong>
                {q.name} · v{q.rev} · {q.board.toUpperCase()}
              </strong>
              <small>
                {new Date(q.time).toLocaleString()} · {issues(q).join(', ') || '✓'}
              </small>
              <div className={row}>
                <Button onClick={() => location.assign(address(q))}>3D</Button>
                <Button disabled={!!issues(q).length} onClick={() => location.assign(address(q, true))}>
                  Робоарена
                </Button>
              </div>
            </article>
          ))}
        </div>
      </main>
    )
  const actions = (
    <div className={row}>
      <Button onClick={() => commit()}>{tr('Сохранить', 'Save', 'Сақтау')}</Button>
      <Button variant="secondary" onClick={() => commit(false, true)}>
        ＋ {tr('Копия', 'Copy', 'Көшірме')}
      </Button>
      <button
        className={input}
        onClick={() =>
          download(p.name + '.json', JSON.stringify({ ...p, image: view.current?.thumbnail() ?? p.image }))
        }
      >
        ↓ JSON
      </button>
      <button
        className={input}
        onClick={() =>
          download(
            p.name + '.ino',
            '// ' +
              p.board +
              ' · RoboEasy\n' +
              (p.board === 'esp32'
                ? p.code.replace(/^#include\s*<Servo\.h>/m, '#include <ESP32Servo.h>')
                : p.code),
          )
        }
      >
        ↓ .ino
      </button>
      <a className="underline" href={lab + '?workshop=list'}>
        {tr('Мои роботы', 'My robots', 'Менің роботтарым')}
      </a>
    </div>
  )
  if (arena)
    return (
      <main className="mx-auto grid grid-cols-[minmax(0,1fr)] max-w-[1560px] gap-3 p-3 sm:p-5">
        <div className={row}>
          <h2>
            {p.name} · v{p.rev}
            {current?.code !== p.code ? ' *' : ''}
          </h2>
          <details className="sm:hidden">
            <summary>Проект</summary>
            {actions}
          </details>
          <div className="hidden sm:block">{actions}</div>
          <a href={'/' + lang + '/arena'}>Все уровни</a>
        </div>
        {status}
        {problems.length ? (
          <a href={address(p)}>{problems.join(' · ')} → 3D</a>
        ) : (
          <RobotTest
            arena
            doc={doc}
            code={p.code}
            edit={(code) => set({ ...p, code })}
            change={() => {}}
            close={() => location.assign(address(p))}
            lang={lang}
            t={t}
            message={(e) => e.line + ' · ' + errorText(e, t)}
            fault={(f) => faultText(f, t)}
          />
        )}
      </main>
    )
  const tray = kinds.filter((k) =>
    step
      ? kit[k][1] === step && required(p, k)
      : [title(p, k), k].join(' ').toLowerCase().includes(filter.toLowerCase()),
  )
  const needs = tray.filter((k) => all(p, k).length < required(p, k))
  const pins = circuit(p, true),
    profile = boardOf(pins)
  const diff = tab === 2 || tab === 3 ? configDiff(p) : null
  const warnings = tab === 2 || tab === 3 ? timerWarnings(p) : []
  const check = () => {
    try {
      parse(p.code, p.board === 'uno' ? 16 : 32)
      notify('✓ C++')
    } catch (e) {
      notify(String(e))
    }
  }
  const tabNames = tr(
    'Детали|Узел|Провода|Код|Поле',
    'Parts|Mount|Wires|Code|Field',
    'Бөлшектер|Торап|Сымдар|Код|Алаң',
  ).split('|')
  return (
    <main className="mx-auto grid grid-cols-[minmax(0,1fr)] w-full max-w-[1680px] min-w-0 gap-3 px-3 py-4 text-sm">
      <header className={row}>
        <a href={lab}>← {t.lab.title}</a>
        <input
          aria-label="Имя"
          className={input + ' w-40 font-bold'}
          maxLength={80}
          value={p.name}
          onChange={(e) => change((q) => (q.name = e.target.value))}
        />
        <select
          className={input}
          value={p.board}
          onChange={(e) =>
            change((q) => {
              const old = sketch(q, 0)
              q.board = e.target.value === 'uno' ? 'uno' : 'esp32'
              q.pins = {}
              delete q.joints
              q.timerSafe=true
              if (q.board === 'uno') q.nodes = q.nodes.filter((n) => !['divider', 'low', 'npn'].includes(n.k))
              if (q.code === old) q.code = sketch(q, 0)
              q.wired = false
            })
          }
        >
          <option value="uno">Arduino Uno</option>
          <option value="esp32">ESP32</option>
        </select>
        {actions}
        <Button disabled={!!problems.length} onClick={() => commit(true)}>
          {tr('Испытать в Робоарене', 'Run in Arena', 'Аренада сынау')}
        </Button>
      </header>
      <nav
        className="flex gap-1 overflow-auto pb-1"
        ref={(el) => {
          if (el) {
            const btn = el.children[step] as HTMLElement
            el.scrollLeft = btn.offsetLeft - el.offsetLeft - 50
          }
        }}
      >
        {steps.map((s, i) => (
          <Button
            key={s}
            size="sm"
            variant={i === step ? 'primary' : 'secondary'}
            onClick={() => {
              go(i)
              tabSet(i >= 8 ? i - 6 : 0)
            }}
          >
            {i || '＋'} {s}
          </Button>
        ))}
      </nav>
      <div className="grid min-w-0 gap-3 lg:grid-cols-[240px_minmax(0,1fr)_280px]">
        <aside className={panel + ' order-2 max-h-[58svh] overflow-auto lg:order-1 lg:max-h-[68vh]'}>
          <strong>
            {step ? step + ' / 10 · ' : ''}
            {steps[step]}
          </strong>
          <p className="m-0 text-muted-foreground">{hints[step]}</p>
          {!step && (
            <input
              placeholder="UNO, TT, SG90…"
              className={input}
              value={filter}
              onChange={(e) => search(e.target.value)}
            />
          )}
          {!!step && step < 10 && (
            <Button onClick={() => change((q) => assemble(q, step))}>
              {tr('Собрать этот узел', 'Assemble this group', 'Торапты жинау')}
            </Button>
          )}
          {!!step && step < 10 && (
            <Button
              variant="secondary"
              disabled={!!needs.length || (step === 8 && !p.wired) || (step === 9 && !p.code)}
              onClick={() => {
                go(step + 1)
                tabSet(step >= 7 ? step - 5 : 0)
              }}
            >
              {tr('Далее', 'Next', 'Келесі')} →
            </Button>
          )}
          {tab === 4 && <CourseEditor key={p.map} p={p} change={change} lang={lang} />}
          {tray.map((k) => {
            const n = all(p, k).length,
              qty = step ? required(p, k) : limit(k)
            return (
              <button
                key={k}
                disabled={n >= qty}
                data-kind={k}
                draggable={n < qty}
                onDragStart={(e) => {
                  e.dataTransfer.setData('application/x-roboeasy', k)
                  e.dataTransfer.effectAllowed = 'copy'
                }}
                className="grid cursor-pointer gap-1 rounded-xl border border-border p-2 text-left hover:bg-surface-2 disabled:opacity-60"
                onClick={() =>
                  change((q) => {
                    const a = add(q, k, item?.id)
                    if (a) pick(a.id)
                  })
                }
              >
                <b>
                  {n >= qty ? '✓' : '＋'} {title(p, k)} · {n}/{qty}
                </b>
                <small>
                  {kit[k].slice(3, 6).join(' × ')} мм · {kit[k][6]} г
                </small>
              </button>
            )
          })}
        </aside>
        <div className="order-1 grid min-w-0 content-start gap-2 lg:order-2">
          <div className={row}>
            {['↶', '↷', '3D', 'X', 'Y', 'Z'].map((v, i) => (
              <button
                className={input + ' min-w-10 cursor-pointer font-bold'}
                key={v}
                onClick={() => (i < 2 ? travel(i === 0) : i === 2 ? view.current?.home() : view.current?.view(v))}
              >
                {v}
              </button>
            ))}
            <Button
              size="sm"
              variant={drag ? 'primary' : 'secondary'}
              aria-pressed={drag}
              onClick={() => {
                dragSet(!drag)
                setGizmo('off')
                fit(false)
              }}
            >
              {drag ? 'Перемещение' : 'Камера'}
            </Button>
            <select className={input} value={quality} onChange={(e) => qualitySet(+e.target.value)}>
              <option value={1.4}>Авто</option>
              <option value={0.8}>Экономичный</option>
              <option value={2}>Высокое</option>
            </select>
          </div>
          {item && tab < 2 && !item.locked && (
            <div className={row}>
              {(['translate', 'rotate'] as const).map((m, i) => (
                <button
                  key={m}
                  className={input + ' aria-pressed:bg-surface-2'}
                  aria-pressed={gizmo === m}
                  onClick={() => {
                    fit(false)
                    dragSet(false)
                    setGizmo(gizmo === m ? 'off' : m)
                  }}
                >
                  {i ? tr('Поворот Y', 'Rotate Y', 'Y бұру') : 'XYZ'}
                </button>
              ))}
              <button className={input} onClick={() => setLocal(!local)}>
                {local ? tr('Локально', 'Local', 'Жергілікті') : tr('Мир', 'World', 'Әлем')}
              </button>
              <select className={input} aria-label="Grid" value={grid} onChange={(e) => setGrid(+e.target.value)}>
                {[0, 1, 5, 10].map((n) => (
                  <option value={n} key={n}>
                    {n} mm
                  </option>
                ))}
              </select>
              <button
                className={input}
                aria-pressed={fitting}
                disabled={!sockets(p, item).length}
                onClick={() => {
                  dragSet(false)
                  setGizmo('off')
                  fit(!fitting)
                }}
              >
                {tr('Примерка', 'Fit', 'Сынау')}
              </button>
              {fitting && (
                <small>{tr('Выберите зелёную точку', 'Pick a green dot', 'Жасыл нүктені таңдаңыз')}</small>
              )}
            </div>
          )}
          <canvas
            ref={bind}
            onDragOver={(e) => {
              if (e.dataTransfer.types.includes('application/x-roboeasy')) e.preventDefault()
            }}
            onDrop={(e) => {
              e.preventDefault()
              const k = tray.find((v) => v === e.dataTransfer.getData('application/x-roboeasy'))
              if (!k) return
              change((q) => {
                const n = add(q, k, item?.id)
                if (!n) return
                const allPoses = poses(q, angles)
                const pose = allPoses.find((m) => m.id === n.id)!
                const point = view.current?.dropPoint(e.clientX, e.clientY, pose.position[1])
                const options = sockets(q, n)
                if (point) {
                  let nearest: (typeof options)[number] | undefined,
                    distance = 1.5
                  for (const socket of options) {
                    const parent = allPoses.find((m) => m.id === socket.parent)!
                    const yaw = (parent.angle * Math.PI) / 180
                    const d = Math.hypot(
                      parent.position[0] + (socket.x * Math.cos(yaw) - socket.z * Math.sin(yaw)) / 10 - point.x,
                      parent.position[2] + (socket.z * Math.cos(yaw) + socket.x * Math.sin(yaw)) / 10 - point.z,
                    )
                    if (d < distance) {
                      nearest = socket
                      distance = d
                    }
                  }
                  if (nearest) Object.assign(n, nearest)
                  else {
                    const s = grid || 0.1
                    Object.assign(n, {
                      x: Math.round((point.x * 10) / s) * s,
                      y: pose.position[1] * 10,
                      z: Math.round((point.z * 10) / s) * s,
                      parent: undefined,
                    })
                  }
                }
                pick(n.id)
              })
            }}
            className="block h-[35svh] w-full touch-none rounded-2xl border-2 border-outline lg:h-[53vh]"
            aria-label="3D"
          />
          <div role="status" className="break-words font-bold">
            {status || (problems.length ? 'До заезда · ' + problems.join(' · ') : '✓ Можно ехать')}
          </div>
          {step === 9 && (
            <div className="h-80 overflow-hidden rounded-lg border">
              <CodeEditor
                value={p.code}
                onChange={(code) => change((q) => (q.code = code))}
                label={t.lab.code}
                loading={t.lab.loadingEditor}
                errorLine={null}
              />
            </div>
          )}
        </div>
        <aside className={panel + ' order-3 max-h-[68vh] overflow-auto'}>
          <div className={row}>
            {tabNames.map((v, i) => (
              <Button
                size="sm"
                variant={tab === i ? 'primary' : 'secondary'}
                key={v}
                onClick={() => {
                  tabSet(i)
                  if (i === 3) go(9)
                }}
              >
                {v}
              </Button>
            ))}
          </div>
          {tab <= 1 && (
            <>
              <strong>
                {p.nodes.length} · {poses(p).reduce((s, m) => s + m.mass, 0)} г
              </strong>
              <label className={input}>
                ↑ {tr('Подсборка', 'Assembly', 'Торап')}
                <input
                  type="file"
                  accept=".json"
                  className="sr-only"
                  onChange={async (e) => {
                    const f = e.target.files?.[0]
                    e.target.value = ''
                    if (!f) return
                    try {
                      if (f.size > 500000) throw Error('500 KB')
                      paste(JSON.parse(await f.text()))
                    } catch (err) {
                      notify(String(err))
                    }
                  }}
                />
              </label>
              {item && (
                <>
                  <b>{label(item)}</b>
                  {item.k === 'screw' && (
                    <button className={input} onClick={() => edit((n) => (n.loose = !n.loose))}>
                      {item.loose
                        ? tr('Затянуть M3', 'Tighten M3', 'M3 қатайту')
                        : tr('Ослабить M3', 'Loosen M3', 'M3 босату')}
                    </button>
                  )}
                  <select
                    disabled={item.locked}
                    className={input}
                    value=""
                    aria-label="Крепление"
                    onChange={(e) => {
                      const socket = sockets(p, item)[Number(e.target.value)]
                      if (socket) edit((n) => Object.assign(n, socket))
                    }}
                  >
                    <option value="" disabled>
                      {tr('Совместимые крепления', 'Compatible mounts', 'Үйлесімді бекіткіштер')}
                    </option>
                    {sockets(p, item).map((v, i) => (
                      <option key={i} value={i}>
                        {label(p.nodes.find((n) => n.id === v.parent)!)} · {v.x}, {v.y}, {v.z}
                      </option>
                    ))}
                  </select>
                  <select
                    className={input}
                    value={item.parent ?? ''}
                    disabled={item.locked}
                    onChange={(e) =>
                      e.target.value
                        ? edit((n) => (n.parent = e.target.value))
                        : change((q) => detach(q, item.id, angles))
                    }
                  >
                    <option value="">Стол</option>
                    {p.nodes
                      .filter((n) => !branch(p, selected).has(n.id))
                      .map((n) => (
                        <option key={n.id} value={n.id}>
                          {label(n)}
                        </option>
                      ))}
                  </select>
                  <div className="grid grid-cols-2 gap-2">
                    {(['x', 'y', 'z', 'a'] as const).map((key) => (
                      <label key={key}>
                        {key === 'a' ? '∠ °' : key.toUpperCase() + ' мм'}
                        <input
                          disabled={item.locked}
                          type="number"
                          className={input + ' w-full'}
                          value={item[key]}
                          onChange={(e) => edit((n) => (n[key] = Number(e.target.value)))}
                        />
                      </label>
                    ))}
                  </div>
                  <div className={row}>
                    <button className={input} onClick={() => edit((n) => (n.a = (n.a + 90) % 360))}>
                      ↻ 90°
                    </button>
                    <button
                      className={input}
                      onClick={() =>
                        change((q) => {
                          q.nodes.find((n) => n.id === selected)!.locked = !item.locked
                        })
                      }
                    >
                      {item.locked ? 'Разблокировать' : 'Закрепить'}
                    </button>
                    <button className={input} onClick={() => edit((n) => (n.hidden = !n.hidden))}>
                      {item.hidden ? 'Показать' : 'Скрыть'}
                    </button>
                    <button className={input} onClick={() => isolate(!isolated)}>
                      {isolated ? 'Все' : 'Изоляция'}
                    </button>
                    {item.k === 'servo' && (
                      <select
                        className={input}
                        aria-label="Механизм"
                        value={item.joint ?? 'turn'}
                        onChange={(e) => edit((n) => (n.joint = e.target.value as Node['joint']))}
                      >
                        <option value="turn">{tr('Поворот', 'Rotate', 'Бұру')}</option>
                        <option value="lift">{tr('Подъёмник', 'Lift', 'Көтергіш')}</option>
                        <option value="jaws">{tr('Захват', 'Gripper', 'Қысқыш')}</option>
                      </select>
                    )}
                    {item.k === 'motor' && (
                      <label>
                        <input
                          type="checkbox"
                          checked={!!item.reverse}
                          onChange={() => edit((n) => (n.reverse = !n.reverse))}
                        />{' '}
                        Реверс
                      </label>
                    )}
                    <button
                      className={input}
                      onClick={() => download(p.name + '-node.json', JSON.stringify(bundle(p, item.id, angles)))}
                    >
                      ↓ {tr('Подсборка', 'Assembly', 'Торап')}
                    </button>
                    <button className={input} onClick={() => paste(bundle(p, item.id, angles))}>
                      {tr('Дублировать', 'Duplicate', 'Көшіру')}
                    </button>
                    <button className={input} onClick={() => paste(bundle(p, item.id, angles), true)}>
                      Зеркало
                    </button>
                    {branch(p, item.id).size > 1 && (
                      <button disabled={item.locked} className={input} onClick={() => remove(true)}>
                        {tr('Снять только деталь', 'Remove part only', 'Тек бөлшекті алып тастау')}
                      </button>
                    )}
                    <button className={input} disabled={item.locked} onClick={() => remove()}>
                      Снять
                    </button>
                  </div>
                </>
              )}
              {all(p, 'servo').map((servo, i) => {
                const id = 'servo' + (i + 1)
                return (
                  <label key={servo.id}>
                    SG90 №{i + 1} · {angles[id] ?? 90}°
                    <input
                      className="w-full"
                      type="range"
                      min="0"
                      max="180"
                      value={angles[id] ?? 90}
                      onChange={(e) => turn({ ...previewAngles, [servo.id]: +e.target.value })}
                    />
                  </label>
                )
              })}
              <details open>
                <summary>Дерево сборки</summary>
                {p.nodes.map((n) => (
                  <button
                    key={n.id}
                    onClick={() => pick(n.id)}
                    aria-pressed={selected === n.id}
                    className="block w-full cursor-pointer rounded-md p-2 text-left aria-pressed:bg-surface-2"
                  >
                    {n.parent ? '↳ ' : ''}
                    {label(n)}
                    {n.hidden ? ' ◌' : ''}
                  </button>
                ))}
              </details>
            </>
          )}
          {warnings.map((w) => (
            <p key={w} className="font-bold text-orange-700">
              {w}
            </p>
          ))}
          {diff?.changes.map((c) => (
            <code key={c}>{c}</code>
          ))}
          {tab === 2 && (
            <>
              <label>
                <input type="checkbox" checked={p.power} onChange={() => change((q) => (q.power = !q.power))} />{' '}
                Питание · DC/DC
              </label>
              <Button onClick={() => change((q) => (q.wired = !q.wired))}>
                {p.wired ? 'Отключить' : 'Подключить'}
              </Button>
              <Button
                variant="secondary"
                onClick={() => {
                  const plan = pinPlan(p)
                  const changes = Object.entries(plan).map(([a, b]) => a + ' → ' + b)
                  if (!changes.length) {
                    notify(tr('Нет изменений', 'No changes', 'Өзгеріс жоқ'))
                    return
                  }
                  if (confirm(changes.join('\n')))
                    change((q) => {
                      Object.assign(q.pins, plan)
                      q.wired = true
                    })
                }}
              >
                {tr('Предложить подключение', 'Suggest wiring', 'Қосылым ұсыну')}
              </Button>
              {activeLeg && (
                <small>
                  {activeLeg} ·{' '}
                  {/\.(out|echo)$/.test(activeLeg)
                    ? 'IN'
                    : /\.(vcc|gnd|k|n)$/.test(activeLeg)
                      ? 'VCC / GND'
                      : 'OUT'}{' '}
                  ·{' '}
                  {doc.wires
                    .filter((w) => w.b === doc.wires.find((l) => l.a === activeLeg)?.b)
                    .map((w) => w.a)
                    .join(', ')}
                </small>
              )}
              <Instruments p={p} lang={lang} change={change}/>
              <CableEditor lang={lang} model={doc.assembly3d} leg={activeLeg} change={change} />
              {pins.wires
                .filter((w) => !w.a.startsWith('bb.'))
                .map((w) => (
                  <label
                    key={w.id}
                    className={row + (activeLeg === w.a ? ' bg-surface-2' : '')}
                    onFocus={() => {
                      highlight(w.a)
                      const lead = doc.assembly3d?.leads.find((l) => l.leg === w.a)
                      if (lead) pick(lead.device)
                    }}
                  >
                    <b style={{ borderLeft: '6px solid ' + w.color, paddingLeft: 4 }}>{w.a}</b>
                    <select
                      aria-label={w.a}
                      disabled={!p.wired}
                      className={input}
                      value={p.pins[w.a] ?? w.b}
                      onChange={(e) => change((q) => (q.pins[w.a] = e.target.value))}
                    >
                      <option value="">—</option>
                      {Array.from(
                        new Set([
                          w.b,
                          ...profile.pinNames.filter(Boolean).map((pin) => profile.prefix + '.' + pin),
                        ]),
                      ).map((pin) => (
                        <option key={pin}>{pin}</option>
                      ))}
                    </select>
                  </label>
                ))}
              <Button
                variant="secondary"
                onClick={() =>
                  change((q) => {
                    q.pins = {}
                    q.wired = true
                  })
                }
              >
                Восстановить карту
              </Button>
            </>
          )}
          {tab === 3 && (
            <>
              {[
                'Объезд препятствий',
                'Пустой скетч',
                'Проверить колёса',
                'Сканирование',
                'Захват предмета',
                'Движение по линии',
              ].map((name, i) => (
                <Button
                  variant="secondary"
                  key={name}
                  onClick={() => {
                    if (!p.code || confirm('Заменить скетч?')) change((q) => (q.code = sketch(q, i)))
                  }}
                >
                  {name}
                </Button>
              ))}
              <Button onClick={check}>Проверить</Button>
              <Button
                variant="secondary"
                onClick={() =>
                  change((q) => {
                    if (!diff?.text) throw Error('Блок pins изменён вручную. Проверьте объявления.')
                    q.code = diff.text
                  })
                }
              >
                Обновить pins
              </Button>
              <small>Arduino C++ · setup, loop, millis, delay, Servo, PWM, Serial, pulseIn</small>
            </>
          )}
          {tab === 4 && (
            <>
              <Environment p={p} lang={lang} change={change} />
              <label>
                Колёса{' '}
                <select
                  className={input}
                  value={p.diameter}
                  onChange={(e) => change((q) => (q.diameter = +e.target.value as Project['diameter']))}
                >
                  {[60, 65, 80].map((d) => (
                    <option key={d} value={d}>
                      {d} мм
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Колея · {p.track} мм
                <input
                  type="range"
                  min={126}
                  max={200}
                  value={p.track}
                  onChange={(e) =>
                    change((q) => {
                      q.track = +e.target.value
                      for (const n of all(q, 'wheel')) n.z = Math.sign(n.z) * (q.track / 2 - 28)
                    })
                  }
                />
              </label>
              <select
                className={input}
                value={p.map}
                onChange={(e) =>
                  change((q) => {
                    q.map = +e.target.value
                    delete q.course
                    q.walls = []
                  })
                }
              >
                {['Робоарена', '3 × 3 м', 'Коридор', 'Лабиринт', 'Линия', 'Кубики'].map((s, i) => (
                  <option key={s} value={i}>
                    {s}
                  </option>
                ))}
              </select>
              <Button onClick={() => change((q) => q.walls.push({ x: 90, y: 30, w: 5, h: 60 }))}>
                ＋ Стена · см
              </Button>
              {p.walls.map((w, i) => (
                <div className="grid grid-cols-2 gap-1" key={i}>
                  {(['x', 'y', 'w', 'h'] as const).map((k) => (
                    <label key={k}>
                      {k}
                      <input
                        type="number"
                        className={input}
                        value={w[k]}
                        onChange={(e) => change((q) => (q.walls[i][k] = +e.target.value))}
                      />
                    </label>
                  ))}
                  <button onClick={() => change((q) => q.walls.splice(i, 1))}>Снять</button>
                </div>
              ))}
            </>
          )}
        </aside>
      </div>
    </main>
  )
}
