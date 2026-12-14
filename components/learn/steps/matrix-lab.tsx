import { useEffect, useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import type { Locale } from '@/lib/i18n/config'
import type { StepDone } from './simple-steps'
import { deliveries } from '@/lib/learn/matrix-delivery'
import { standard, trial, parseSketch, sketch, lineY, type Drive } from '@/lib/learn/matrix-sim'
import MatrixStage, { built } from './matrix-stage'

type Props = { number: number; lang: Locale; onDone: (result: StepDone) => void }
function slider(label: string, value: number, min: number, max: number, change: (v: number) => void, step = 1) {
  return (
    <label className="grid min-w-0 gap-1 text-sm font-semibold">
      <span>
        {label} · <b>{Number(value.toFixed(2))}</b>
      </span>
      <input
        className="min-w-0 w-full accent-teal-700"
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => change(Number(e.target.value))}
      />
    </label>
  )
}
function fieldView(
  result: ReturnType<typeof trial>,
  frame: number,
  bend: number | null,
  goal: number,
  angle: boolean,
  reach: number,
  cargo?: ReturnType<typeof deliveries>,
) {
  const pose = result.trace[frame] ?? result.end
  const points = result.trace.slice(0, frame + 1).filter((_, i) => i % 4 === 0)
  const scale = result.trace.reduce((s, p) => Math.max(s, p.x / 130, -p.x / 35, Math.abs(p.y) / 58), 1)
  return (
    <svg
      viewBox={[-45 * scale, -75 * scale, 200 * scale, 150 * scale].join(' ')}
      className="w-full rounded-xl border-2 border-outline bg-[#fff9eb]"
      role="img"
      aria-label="MATRIX 2D"
    >
      <defs>
        <pattern id="mx-grid" width="10" height="10" patternUnits="userSpaceOnUse">
          <path d="M10 0H0V10" fill="none" stroke="#d8d8c9" strokeWidth=".35" />
        </pattern>
      </defs>
      <rect x={-45 * scale} y={-75 * scale} width={200 * scale} height={150 * scale} fill="url(#mx-grid)" />
      {cargo ? null : bend !== null ? (
        <polyline
          points={Array.from({ length: 166 }, (_, i) => i + ',' + -lineY(i, bend)).join(' ')}
          fill="none"
          stroke="#1f2937"
          strokeWidth="3"
        />
      ) : angle ? (
        <path
          d="M0 0H45"
          transform={'rotate(' + -goal + ')'}
          stroke="#108467"
          strokeWidth="1.2"
          strokeDasharray="3 2"
        />
      ) : (
        <circle cx={goal} cy="0" r="6" stroke="#008872" strokeWidth=".8" fill="#93debf" />
      )}
      <polyline points={points.map((p) => p.x + ',' + -p.y).join(' ')} fill="none" stroke="#de5c24" strokeWidth="1.3" />
      {cargo && (
        <>
          {cargo.zones.map((x, i) => (
            <rect
              key={i}
              x={x - 5}
              y="-5"
              width="10"
              height="10"
              fill="none"
              stroke={i ? '#4076bb' : '#d26019'}
              strokeWidth="1"
            />
          ))}
          {cargo.frames[frame]?.map((x, i) => (
            <rect key={i} x={x - 2.5} y="-2.5" width="5" height="5" fill={i ? '#4076bb' : '#d26019'} />
          ))}
        </>
      )}
      <g transform={'translate(' + pose.x + ' ' + -pose.y + ') rotate(' + (-pose.heading * 180) / Math.PI + ')'}>
        <rect x="-8" y="-5.5" width="16" height="11" rx="2" fill="#0b6c72" />
        {[-8, 5].map((y) => (
          <rect key={y} x="-2" y={y} width="6" height="3" rx=".6" fill="#202539" />
        ))}
        {cargo && <path d={'M5 0H' + reach} stroke="#966025" strokeWidth="1.8" />}
        <rect x="-6" y="-3" width="7" height="6" rx="1" fill="#172638" />
        <path d="M2 -3L7 0L2 3Z" fill="#ffda50" />
        {bend !== null &&
          Array.from({ length: 10 }, (_, i) => (
            <circle key={i} cx="6" cy={(i - 4.5) * 1.2} r=".55" fill={pose.mask & (1 << i) ? '#ff5228' : 'white'} />
          ))}
      </g>
    </svg>
  )
}

const wiring = [
  ['DC', 'M1'],
  ['Mini R4 ↔ PC', 'USB-C'],
  ['BTN → LED', 'BTN', 'LED'],
  ['Power', 'Battery'],
  ['USB', 'USB-C'],
  ['MATRIXblock', 'USB-C'],
  ['RGB', 'LED'],
  ['Mini R4 → 123', 'OLED'],
  ['BTN', 'BTN'],
  ['123 → OLED', 'OLED'],
  ['Servo', 'RC1'],
  ['Pot', 'A1'],
  ['10CH', 'I²C'],
  ['M-Vision', 'UART'],
  ['Gyro', 'IMU'],
  ['DC × 2', 'M1', 'M2'],
  ['Buzzer', 'Buzzer'],
  ['Power → OLED', 'Battery', 'OLED'],
  ['USB + LED', 'USB-C', 'LED'],
  ['M1 + RC1 + 10CH', 'M1', 'RC1', 'I²C'],
]
const connections = [
  'M1',
  'M2',
  'RC1',
  'A1',
  'D1',
  'I²C',
  'UART',
  'USB-C',
  'Battery',
  'IMU',
  'OLED',
  'LED',
  'BTN',
  'Buzzer',
]
const baseBlocks: Drive[] = [{ left: 40, right: 40, ms: 1000 }]
export default function MatrixLab({ number, lang, onDone }: Props) {
  const t = (ru: string, kk: string, en: string) => ({ ru, kk, en })[lang]
  const moduleId = Math.ceil(number / 20),
    n = ((number - 1) % 20) + 1
  const bench = moduleId === 1,
    build = moduleId === 2,
    sensor = moduleId === 5,
    pid = moduleId === 6
  const arm = moduleId === 8,
    camera = moduleId === 9 && n > 15,
    mission = moduleId === 10
  const rotate = moduleId === 7 || (moduleId === 3 && [6, 7, 8, 11].includes(n))
  const [rig, setRig] = useState(standard)
  const [assembly, setAssembly] = useState({
    ...built,
    arm: arm || mission ? 5 : 0,
    ...(build ? { frame: false, board: false, motors: false, wheels: false } : {}),
  })
  const [blocks, setBlocks] = useState(baseBlocks)
  const [source, setSource] = useState(sketch(baseBlocks))
  const [cpp, setCpp] = useState(moduleId === 9 && !camera)
  const [preview3d, setPreview3d] = useState(build || arm)
  const [connectionsOn, setConnections] = useState<string[]>([])
  const [control, setControl] = useState({ kp: 0, ki: 0, kd: 0, speed: 45, bend: 3 + Math.floor(n / 5) })
  const [threshold, setThreshold] = useState(0)
  const [zoom, setZoom] = useState(0)
  const [attempt, setAttempt] = useState(0)
  const [feedback, setFeedback] = useState('')
  const [passed, setPassed] = useState(false)
  const [frame, setFrame] = useState(0)
  const [report, setReport] = useState<ReturnType<typeof trial> | null>(null)
  const [history, setHistory] = useState<string[]>([])
  const [running, setRunning] = useState(false)
  const [race, setRace] = useState(0)
  const commands = useMemo(() => (cpp ? parseSketch(source) : parseSketch(sketch(blocks))), [cpp, source, blocks])
  useEffect(() => {
    setRace(0)
    setSaved(false)
    setFeedback('')
    setRunning(false)
    setReport(null)
    setFrame(0)
  }, [commands, assembly, rig, control, connectionsOn, threshold, zoom])
  const simulation = useMemo(
    () => trial(pid ? [{ left: 0, right: 0, ms: 5000 }] : (commands ?? []), rig, pid ? control : undefined),
    [commands, rig, pid, control],
  )
  const result = report ?? simulation
  const pose = result.trace[frame] ?? result.end
  useEffect(() => {
    if (!running || !report) return
    let raf = 0
    const start = performance.now()
    function advance(now: number) {
      const i = Math.min(report!.trace.length - 1, Math.max(0, Math.floor((now - start) / 10)))
      setFrame(i)
      if (i === report!.trace.length - 1) setRunning(false)
      else raf = requestAnimationFrame(advance)
    }
    raf = requestAnimationFrame(advance)
    return () => cancelAnimationFrame(raf)
  }, [report, running, attempt])
  const goal = rotate
    ? [45, 90, -90, 135, 180, 30, 60, -45, 90, -135, 90, 120, -60, 135, -90, 45, 75, 90, -120, 180][n - 1]
    : pid
      ? 65
      : mission
        ? 60 + (n % 3) * 10
        : number === 80
          ? 50
          : 25 + 5 * ((n + 2) % 10)
  const targetArm = 3 + (n % 6),
    targetAngle = 30 + (n % 5) * 30
  const boardX = (n % 4) - 4
  const dark = 12 + (n % 7),
    light = 62 + ((n * 7) % 29)
  const rgb = sensor && n >= 6 && n <= 10
  const filter = sensor && n >= 11 && n <= 15
  const readings = rgb
    ? [dark, light, 32].map((_, i) => [dark, light, 32][(i + n) % 3])
    : filter
      ? [dark + 4, light, dark + 2, 1, dark + 3]
      : [dark - 2, dark, dark + 2, light - 2, light, light + 2]
  const sensorGoal = rgb
    ? (100 * Math.max(...readings)) / readings.reduce((s, v) => s + v, 0)
    : filter
      ? [...readings].sort((a, b) => a - b)[2]
      : (dark + light) / 2
  const offset = (n % 2 ? 1 : -1) * (30 + n * 3)
  const station = wiring[n - 1]
  const cargo = useMemo(
    () => (mission ? deliveries(result.trace, n, assembly.arm) : undefined),
    [mission, result, n, assembly.arm],
  )
  const [stored, setStored] = useState('')
  const [saved, setSaved] = useState(false)
  const saveKey = 'roboeasy:mini-r4:rig:1'
  useEffect(() => {
    try {
      setStored(localStorage.getItem(saveKey) ?? '')
    } catch {}
  }, [])
  function save() {
    const data = JSON.stringify({ assembly, rig, commands })
    try {
      localStorage.setItem(saveKey, data)
      setStored(data)
      setSaved(true)
    } catch {
      setFeedback(t('Ошибка сохранения', 'Сақтау қатесі', 'Save failed'))
    }
  }
  function restore() {
    try {
      const data = JSON.parse(stored)
      const bounded = (v: number, min: number, max: number) => Number.isFinite(v) && v >= min && v <= max
      const a = data.assembly,
        r = data.rig
      if (
        !bounded(r.diameter, 4, 8) ||
        !bounded(r.track, 12, 20) ||
        !bounded(r.payload, 0, 600) ||
        !bounded(r.grip, 0.2, 1) ||
        !bounded(a.boardX, -4, 0) ||
        !bounded(a.boardZ, -2, 2) ||
        !bounded(a.arm, 0, 10) ||
        !bounded(a.angle, 0, 180) ||
        !bounded(a.finger, 2, 7) ||
        !['frame', 'board', 'motors', 'wheels', 'gear'].every((k) => typeof a[k] === 'boolean') ||
        !Array.isArray(data.commands) ||
        !parseSketch(sketch(data.commands))
      )
        throw Error()
      if (!build && !(a.frame && a.motors && a.board && a.wheels)) throw Error()
      setAssembly({ ...a, arm: (arm || mission) && !a.arm ? 5 : a.arm })
      setRig(r)
      setBlocks(data.commands)
      setSource(sketch(data.commands))
      setSaved(false)
      setReport(null)
      setFrame(0)
      setRunning(false)
    } catch {
      setFeedback(t('Проверь сохранённую сборку', 'Жинақты тексер', 'Check the saved build'))
    }
  }
  function instruction() {
    if (bench)
      return (
        t('На стенде выбери все узлы для', 'Стендтен қажетті бөліктерді таңда', 'Select all bench nodes for') +
        ' ' +
        station[0]
      )
    if (build)
      return (
        t(
          'Собери раму, приводы, колёса и плату. Центр платы',
          'Рама, жетек, дөңгелек және тақшаны құрастыр. Тақша ортасы',
          'Fit chassis, motors, wheels and board. Board center',
        ) +
        ' X = ' +
        boardX +
        ' cm'
      )
    if (arm)
      return (
        t('Установи длину рычага и угол RC1', 'Иін ұзындығы мен RC1 бұрышын ретте', 'Set arm reach and RC1 angle') +
        ' · ' +
        targetArm +
        ' cm / ' +
        targetAngle +
        '°' +
        (n >= 6 && n <= 10 ? ' · ⚙ 1:1' : '')
      )
    if (rgb)
      return t(
        'Определи долю самого яркого канала RGB в процентах. Допуск ±2.',
        'Ең жарық RGB арнасының пайызын тап. ±2.',
        'Find the largest RGB channel as a percentage of the sum, within ±2.',
      )
    if (filter)
      return t(
        'Отсортируй пять измерений и задай медиану.',
        'Бес өлшемді реттеп, медиананы тап.',
        'Sort the five samples and set the median.',
      )
    if (sensor)
      return t(
        'Выбери порог посередине между двумя группами с точностью ±2.',
        'Екі топ ортасындағы шекті ±2 дәлдікпен тап.',
        'Set the midpoint threshold between both groups within ±2.',
      )
    if (camera)
      return t(
        'Совмести цель с центром кадра с точностью 5 px.',
        'Нысанды кадр ортасына 5 px дәлдікпен келтір.',
        'Center the target within 5 px.',
      )
    if (pid)
      return (
        t('Пройди по линии без потери сигнала.', 'Сызықты жоғалтпай жүр.', 'Track the line without losing it.') +
        ' X ≥ 65 cm · |Y − Y₀| ≤ 4 cm'
      )
    if (mission)
      return t(
        'Останови конец рычага на кубике на 0,2 с, затем в зоне его цвета на 0,2 с. Для паузы добавь блок с нулевой мощностью на 700 мс.',
        'Иін ұшын текшеде 0,2 с, кейін сәйкес аймақта 0,2 с тоқтат. Қуатты 700 мс нөлге түсір.',
        'Stop the arm tip at the cube for 0.2 s, then in the matching zone for 0.2 s. Add a zero-power block for 700 ms.',
      )
    if (rotate) return t('Поверни на месте', 'Орныңда бұрыл', 'Turn in place') + ' ' + goal + '° ± 5° · Δs ≤ 5 cm'
    return (
      t('Останови центр робота в цели', 'Робот ортасын нысанада тоқтат', 'Stop the robot center on target') +
      ' X = ' +
      goal +
      ' cm · Y = 0 ± ' +
      (number === 80 ? 2 : 4) +
      ' cm'
    )
  }
  const target = instruction()
  function evaluate() {
    if (
      !bench &&
      !sensor &&
      !camera &&
      !build &&
      (!assembly.frame || !assembly.motors || !assembly.board || !assembly.wheels)
    ) {
      setFeedback(t('Дособери шасси', 'Шассиді аяқта', 'Complete the chassis'))
      return
    }
    if (!commands) {
      setFeedback(
        t(
          'Проверь setPower, delay и остановку обоих моторов.',
          'setPower, delay және тоқтауды тексер.',
          'Check setPower, delay and both stops.',
        ),
      )
      return
    }
    const { end } = simulation
    const delta = Math.hypot(end.x - goal, end.y)
    const degrees = (end.heading * 180) / Math.PI
    const challenge = mission ? deliveries(simulation.trace, n, assembly.arm) : null
    const complete = assembly.frame && assembly.board && assembly.motors && assembly.wheels
    const attempts =
      number === 80
        ? [0.65, 0.72, 0.8, 0.9, 1].filter((grip) => {
            const last = trial(commands, { ...rig, grip }).end
            return Math.hypot(last.x - goal, last.y) <= 2
          }).length
        : 0
    const finalScores =
      number === 200
        ? [0.78, 0.9, 1].map((grip) => deliveries(trial(commands, { ...rig, grip }).trace, n, assembly.arm).delivered)
        : []
    function meetsGoal() {
      if (number === 80) return attempts >= 4
      if (number === 200) return finalScores.every((count) => count === 2)
      if (bench)
        return (
          station.length === connectionsOn.length + 1 && station.slice(1).every((port) => connectionsOn.includes(port))
        )
      if (build) return complete && assembly.boardX === boardX
      if (arm)
        return (
          complete && assembly.arm === targetArm && assembly.angle === targetAngle && (n < 6 || n > 10 || assembly.gear)
        )
      if (sensor) return Math.abs(threshold - sensorGoal) <= (filter ? 0 : 2)
      if (camera) return Math.abs(offset + zoom) <= 5
      if (pid) return !simulation.lost && end.x >= 65 && Math.abs(end.y - lineY(end.x, control.bend)) <= 4
      if (challenge) return complete && assembly.arm > 0 && challenge.delivered === challenge.zones.length
      if (rotate) return Math.abs(degrees - goal) <= 5 && Math.hypot(end.x, end.y) <= 5
      return delta <= 4
    }
    const valid = meetsGoal()
    setRace(attempt + 1)
    setAttempt((a) => a + 1)
    setReport(simulation)
    setFrame(0)
    setRunning(!bench && !sensor && !camera && !preview3d)
    if (!bench && !sensor && !camera)
      setHistory((prev) =>
        ['X ' + end.x.toFixed(1) + ' · Y ' + end.y.toFixed(1) + ' · ' + degrees.toFixed(1) + '°', ...prev].slice(0, 5),
      )
    setFeedback(
      number === 80
        ? attempts + ' / 5'
        : number === 200
          ? finalScores.join(' · ') + ' / 2'
          : challenge && !valid
            ? t('Доставлено', 'Жеткізілді', 'Delivered') + ' ' + challenge.delivered + ' / ' + challenge.zones.length
            : valid
              ? t('Проверка пройдена', 'Сынақтан өтті', 'Passed')
              : t(
                  'Сравни результат с целью и повтори опыт.',
                  'Мақсатпен салыстыр да қайтала.',
                  'Compare with the target and retry.',
                ),
    )
    if (valid && !passed) {
      setPassed(true)
      onDone({ firstTry: attempt === 0, hints: 0 })
    }
  }
  const edit = (i: number, patch: Partial<Drive>) =>
    setBlocks(blocks.map((block, j) => (i === j ? { ...block, ...patch } : block)))
  return (
    <section className="grid min-w-0 gap-4">
      <h3 className="m-0 text-lg">{target}</h3>
      {number === 80 && <p>μ = 0.65 / 0.72 / 0.80 / 0.90 / 1 · ≥ 4/5</p>}
      {number === 200 && <p>μ = 0.78 / 0.90 / 1 · 2 + 2 + 2</p>}
      {!bench && !sensor && !camera && !build && !arm && !pid && (
        <p className="m-0 text-sm">
          {t(
            'Модель 2D. При мощности 100% колесо делает 2 об/с. Для прямой задай равные мощности, для поворота на месте — противоположные.',
            '2D үлгісі. 100% қуатта 2 айн/с. Түзу жүру үшін бірдей, бұрылу үшін қарама-қарсы қуат бер.',
            '2D model. Full power gives 2 rev/s. Match powers for straight motion or use opposite powers to spin.',
          )}
        </p>
      )}
      {bench ? (
        <div className="grid grid-cols-3 gap-2 rounded-xl bg-[#173d44] p-4 sm:grid-cols-5">
          {connections.map((port) => (
            <Button
              size="sm"
              key={port}
              aria-pressed={connectionsOn.includes(port)}
              variant={connectionsOn.includes(port) ? 'primary' : 'secondary'}
              onClick={() =>
                setConnections(
                  connectionsOn.includes(port) ? connectionsOn.filter((p) => p !== port) : [...connectionsOn, port],
                )
              }
            >
              {port}
            </Button>
          ))}
        </div>
      ) : sensor ? (
        <div className="grid gap-4">
          <div className="flex h-48 items-end gap-2 rounded-lg bg-surface-2 p-4">
            {readings.map((v, i) => (
              <div
                className="flex-1 rounded-t-lg text-center text-white"
                key={i}
                style={{
                  height: Math.max(13, v) + '%',
                  background: rgb ? ['#b63036', '#087459', '#2a58ad'][i] : v > threshold ? '#057468' : '#324259',
                }}
              >
                {rgb ? 'RGB'[i] + ' ' : ''}
                {v}
              </div>
            ))}
          </div>
          {slider(rgb ? '%' : filter ? 'Median' : t('Порог', 'Шек', 'Threshold'), threshold, 0, 100, setThreshold)}
        </div>
      ) : camera ? (
        <div>
          <svg className="max-h-64 w-full rounded-xl" viewBox="0 0 320 150">
            <rect width="320" height="150" fill="#173d44" />
            <path d="M160 0V150M0 75H320" stroke="white" />
            <circle cx={160 + zoom + offset} cy="75" r="14" fill="#f6bb30" />
          </svg>
          {slider('ΔX · px', zoom, -100, 100, setZoom)}
          <output>X = {160 + offset + zoom} px</output>
        </div>
      ) : (
        <div className="grid min-w-0 items-start gap-4 lg:grid-cols-[1.25fr_1fr]">
          <div className="grid min-w-0 gap-2">
            {!pid && !mission && (
              <div className="flex gap-2">
                {[false, true].map((d) => (
                  <Button
                    key={String(d)}
                    size="sm"
                    variant={preview3d === d ? 'primary' : 'secondary'}
                    onClick={() => setPreview3d(d)}
                  >
                    {d ? '3D · Rapier' : '2D'}
                  </Button>
                ))}
              </div>
            )}
            {mission && cargo && (
              <p className="m-0 text-sm">
                X · cm{' '}
                {cargo.starts
                  .map((x, i) => x - assembly.arm - 5 + ' → ' + (cargo.zones[i] - assembly.arm - 5))
                  .join(' / ')}
              </p>
            )}
            {preview3d && !build && !arm && (
              <p>
                {t(
                  '3D показывает движение на отдельном поле. Зачёт по траектории 2D.',
                  '3D бөлек алаңда көрсетіледі. Баға 2D бойынша.',
                  '3D uses a separate field. Scoring uses the 2D path.',
                )}
              </p>
            )}
            {preview3d ? (
              <MatrixStage
                assembly={assembly}
                rig={rig}
                commands={commands ?? baseBlocks}
                run={race}
                fail={t('3D недоступно', '3D қолжетімсіз', '3D unavailable')}
              />
            ) : (
              <>
                {fieldView(result, frame, pid ? control.bend : null, goal, rotate, assembly.arm + 5, cargo)}
                <output className="font-mono text-xs">
                  {pose.time.toFixed(2)} s · X {pose.x.toFixed(1)} · Y {pose.y.toFixed(1)} · θ{' '}
                  {((pose.heading * 180) / Math.PI).toFixed(1)}° · {pose.speed.toFixed(1)} cm/s · M1{' '}
                  {Math.round(pose.encL)} · M2 {Math.round(pose.encR)}
                </output>
                {pid && (
                  <div className="flex gap-1">
                    {Array.from({ length: 10 }, (_, i) => (
                      <span
                        key={i}
                        className={
                          'flex-1 rounded py-1 text-center ' +
                          (pose.mask & (1 << i) ? 'bg-yellow-400 text-black' : 'bg-surface-2')
                        }
                      >
                        {i + 1}
                      </span>
                    ))}
                  </div>
                )}
                {(pid || rotate || moduleId === 4) && (
                  <div className="rounded-lg bg-surface-2 p-2 text-xs">
                    <b>{pid ? 'e(t)' : rotate ? 'θ(t) · °' : 'V(t) · cm/s'}</b>
                    <svg viewBox="0 0 300 60" className="w-full">
                      <path d="M0 30 H300" stroke="currentColor" opacity=".35" />
                      <polyline
                        stroke="#09887b"
                        strokeWidth="1.5"
                        fill="none"
                        points={result.trace
                          .map((sample, i) => {
                            const v = pid ? sample.error / 5 : rotate ? sample.heading / Math.PI : sample.speed / 50
                            return (i * 300) / (result.trace.length - 1) + ',' + (30 - 27 * v)
                          })
                          .join(' ')}
                      />
                      <path stroke="#db6133" d={'M' + (frame * 300) / (result.trace.length - 1) + ' 0v60'} />
                    </svg>
                  </div>
                )}
                <input
                  type="range"
                  min={0}
                  max={result.trace.length - 1}
                  value={frame}
                  aria-label="t"
                  onChange={(e) => {
                    setRunning(false)
                    setFrame(+e.target.value)
                  }}
                />
              </>
            )}
            {history.length > 0 && (
              <div className="rounded-lg bg-surface-2 p-2 text-xs">
                <b>{t('Заезды 2D', '2D сынақтар', '2D trials')}</b>
                {history.map((row, i) => (
                  <div key={i}>{row}</div>
                ))}
              </div>
            )}
          </div>
          <div className="grid min-w-0 gap-3">
            {(build || arm || mission) && (
              <div className="grid gap-2 rounded-lg bg-surface-2 p-3">
                {build && (
                  <>
                    {(['frame', 'motors', 'wheels', 'board'] as const).map((k, i) => (
                      <label key={k}>
                        <input
                          type="checkbox"
                          checked={assembly[k]}
                          onChange={(e) => setAssembly({ ...assembly, [k]: e.target.checked })}
                        />{' '}
                        {[t('Рама', 'Рама', 'Frame'), 'M1 + M2', t('Колёса', 'Дөңгелектер', 'Wheels'), 'Mini R4'][i]}
                      </label>
                    ))}
                    <div
                      className="relative aspect-[8/5] w-full touch-none overflow-hidden rounded-lg bg-[#116668]"
                      onPointerDown={(event) => event.currentTarget.setPointerCapture(event.pointerId)}
                      onPointerMove={(event) => {
                        if (!event.currentTarget.hasPointerCapture(event.pointerId) || !assembly.board) return
                        const box = event.currentTarget.getBoundingClientRect()
                        const boardX = Math.max(
                          -4,
                          Math.min(0, Math.round((16 * (event.clientX - box.left)) / box.width - 8)),
                        )
                        const boardZ = Math.max(
                          -2,
                          Math.min(2, Math.round((10 * (event.clientY - box.top)) / box.height - 5)),
                        )
                        if (boardX !== assembly.boardX || boardZ !== assembly.boardZ)
                          setAssembly({ ...assembly, boardX, boardZ })
                      }}
                    >
                      {assembly.motors &&
                        [0, 1].map((side) => (
                          <div
                            key={side}
                            className="absolute right-[14%] rounded bg-yellow-400 px-3 py-1 font-bold text-black"
                            style={{ top: side ? '75%' : '5%' }}
                          >
                            M{side + 1}
                          </div>
                        ))}
                      {assembly.board && (
                        <div
                          className="absolute grid cursor-move select-none place-items-center rounded-lg border-2 border-yellow-300 bg-slate-900 font-bold text-white"
                          style={{
                            width: '43.75%',
                            height: '56%',
                            left: (assembly.boardX + 4.5) * 6.25 + '%',
                            top: (assembly.boardZ + 2.2) * 10 + '%',
                          }}
                        >
                          Mini R4
                        </div>
                      )}
                    </div>
                    {slider('Mini R4 X · cm', assembly.boardX, -4, 0, (v) => setAssembly({ ...assembly, boardX: v }))}
                    {slider('Mini R4 Z · cm', assembly.boardZ, -2, 2, (v) => setAssembly({ ...assembly, boardZ: v }))}
                  </>
                )}
                {(arm || mission) && (
                  <>
                    {slider('RC1 · °', assembly.angle, 0, 180, (v) => setAssembly({ ...assembly, angle: v }), 5)}
                    {slider(t('Рычаг', 'Иін', 'Arm') + ' · cm', assembly.arm, 2, 10, (v) =>
                      setAssembly({ ...assembly, arm: v }),
                    )}
                    {slider(t('Палец', 'Саусақ', 'Finger') + ' · cm', assembly.finger, 2, 7, (v) =>
                      setAssembly({ ...assembly, finger: v }),
                    )}
                    <label>
                      <input
                        type="checkbox"
                        checked={assembly.gear}
                        onChange={(e) => setAssembly({ ...assembly, gear: e.target.checked })}
                      />{' '}
                      ⚙ 1:1
                    </label>
                  </>
                )}
              </div>
            )}
            {!pid && (
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="secondary" disabled={!commands} onClick={save}>
                  {saved ? '✓ ' : ''}
                  {t('Сохранить сборку', 'Жинақты сақтау', 'Save build')}
                </Button>
                {stored && (
                  <Button size="sm" variant="secondary" onClick={restore}>
                    {t('Моя сборка', 'Менің жинағым', 'My build')}
                  </Button>
                )}
              </div>
            )}
            {pid ? (
              <>
                {(['kp', 'ki', 'kd', 'speed'] as const).map((k) => (
                  <div key={k}>
                    {slider(
                      k,
                      control[k],
                      k === 'speed' ? 35 : 0,
                      k === 'speed' ? 80 : k === 'kp' ? 40 : 4,
                      (v) => setControl({ ...control, [k]: v }),
                      k === 'kd' || k === 'ki' ? 0.1 : 1,
                    )}
                  </div>
                ))}
                <p className="text-sm">
                  M1 = V + u · M2 = V − u<br />u = Kp × e + Ki × ∑eΔt + Kd × Δe/Δt
                </p>
              </>
            ) : (
              <>
                <div className="flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    variant={cpp ? 'secondary' : 'primary'}
                    disabled={cpp && !commands}
                    onClick={() => {
                      if (commands) setBlocks(commands)
                      setCpp(false)
                    }}
                  >
                    {t('Блоки', 'Блоктар', 'Blocks')}
                  </Button>
                  <Button
                    size="sm"
                    variant={cpp ? 'primary' : 'secondary'}
                    onClick={() => {
                      if (!cpp) setSource(sketch(blocks))
                      setCpp(true)
                    }}
                  >
                    C++
                  </Button>
                </div>
                {cpp ? (
                  <>
                    <textarea
                      className="h-64 w-full rounded-xl bg-[#162636] p-3 font-mono text-sm text-white"
                      aria-label="C++"
                      spellCheck={false}
                      maxLength={4000}
                      value={source}
                      onChange={(e) => setSource(e.target.value)}
                    />
                    <small>
                      {t('Учебный режим', 'Оқу режимі', 'Teaching subset')} · M1/M2.setPower(−100…100), delay(10…5000),
                      STOP
                    </small>
                  </>
                ) : (
                  <div className="grid gap-2">
                    {blocks.map((block, i) => (
                      <div
                        className="grid grid-cols-[1fr_1fr_1fr_auto] items-end gap-1 rounded-xl border-2 border-outline bg-surface-2 p-2"
                        key={i}
                      >
                        {(['left', 'right', 'ms'] as const).map((k, j) => (
                          <label key={k} className="grid min-w-0 text-xs font-bold">
                            {['M1 %', 'M2 %', 'ms'][j]}
                            <input
                              type="number"
                              className="w-full rounded-md border bg-card p-1.5 text-base"
                              value={block[k]}
                              min={j === 2 ? 10 : -100}
                              max={j === 2 ? 5000 : 100}
                              onChange={(e) => edit(i, { [k]: +e.target.value })}
                            />
                          </label>
                        ))}
                        <Button
                          size="sm"
                          variant="ghost"
                          aria-label={'− ' + (i + 1)}
                          disabled={blocks.length === 1}
                          onClick={() => setBlocks(blocks.filter((_, j) => i !== j))}
                        >
                          ×
                        </Button>
                      </div>
                    ))}
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={blocks.length >= 12}
                      onClick={() => setBlocks([...blocks, { ...blocks[blocks.length - 1] }])}
                    >
                      + M1 / M2
                    </Button>
                  </div>
                )}
              </>
            )}
            <details>
              <summary className="cursor-pointer font-bold">{t('Физика 2D', '2D физика', '2D physics')}</summary>
              {slider('Ø · cm', rig.diameter, 4, 8, (v) => setRig({ ...rig, diameter: v }), 0.5)}
              {slider(t('Колея', 'Жолтабан', 'Track') + ' · cm', rig.track, 12, 20, (v) =>
                setRig({ ...rig, track: v }),
              )}
              {slider(
                t('Груз', 'Жүк', 'Payload') + ' · g',
                rig.payload,
                0,
                600,
                (v) => setRig({ ...rig, payload: v }),
                25,
              )}
              {slider('μ', rig.grip, 0.2, 1, (v) => setRig({ ...rig, grip: v }), 0.05)}
            </details>
          </div>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <Button data-testid="matrix-run" onClick={evaluate}>
          {t('Проверить', 'Тексеру', 'Check')}
        </Button>
        <strong role="status">{feedback}</strong>
      </div>
    </section>
  )
}
