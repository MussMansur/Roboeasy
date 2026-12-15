/** S2 "Gyro and accelerometer in three axes" — the imu scene (a SPIKE hub on a moving platform). */

import { L, type ModuleSrc, answerIs, choice, choiceAnswer, explainCheck, lab, marksAnswer, marksAt, matchTruth, metric, numAnswer, numberQuiz, range, runs, select, theory, truth } from '../lib'

const AXES = ['x', 'y', 'z'].map((a) => ({ value: a, label: L(a.toUpperCase(), a.toUpperCase(), a.toUpperCase()) }))
const ANGLES = [
  { value: 'pitch', label: L('тангаж', 'тангаж', 'pitch') },
  { value: 'roll', label: L('крен', 'крен', 'roll') },
  { value: 'yaw', label: L('курс', 'бағыт', 'heading') },
]
const GRAV = ['+x', '-x', '+y', '-y', '+z', '-z'].map((a) => ({ value: a, label: L(a.toUpperCase(), a.toUpperCase(), a.toUpperCase()) }))
const mount = select('mount', L('Как стоит хаб', 'Хаб қалай тұр', 'How the hub is mounted'), [
  { value: 'flat', label: L('ровно', 'тегіс', 'flat') },
  { value: 'turned', label: L('повёрнут на 90° вправо', 'оңға 90° бұрылған', 'turned 90° right') },
  { value: 'reversed', label: L('развёрнут назад', 'артқа бұрылған', 'facing back') },
  { value: 'side', label: L('на боку', 'бүйірімен', 'on its side') },
])

const SLOPE_RUN = [{ d: 1 }, { d: 1, pitch: 'slope' }, { d: 1.5 }, { d: 1, pitch: 0 }, { d: 0.5 }]
const SEQ = [{ d: 1 }, { d: 1, pitch: 'slope' }, { d: 1.5 }, { d: 1, pitch: 0, roll: 'side' }, { d: 1 }, { d: 1, roll: 0 }, { d: 1 }]
const SEQ2 = [{ d: 1 }, { d: 1, pitch: '-slope' }, { d: 1.2 }, { d: 0.8, pitch: 0, roll: '-side' }, { d: 1.2 }, { d: 0.8, roll: 0, pitch: 'slope' }, { d: 1 }, { d: 1, pitch: 0 }, { d: 1 }]
const RUNUP = [{ d: 0.5, a: 0.6 }, { d: 0.5, a: -0.6 }, { d: 0.5 }]

const HEAD = 'from hub import motion_sensor, light_matrix, light\nimport color\nimport runloop\n'

/** Lamp: green on the level, red when tilted; `tol` decidegrees; `hold` ms the new state must last (0 = react at once); `rollToo` checks the side tilt. */
const lampProgram = (tol: number, hold: number, rollToo = true) => `${HEAD}
def tilted():
    yaw, pitch, roll = motion_sensor.tilt_angles()
    return abs(pitch) > ${tol}${rollToo ? ` or abs(roll) > ${tol}` : ''}

async def main():
    shown = False
    light.color(light.POWER, color.GREEN)
    while True:
        now = tilted()
        if now != shown:
${hold ? `            await runloop.sleep_ms(${hold})\n            if tilted() == now:\n                shown = now\n` : '            shown = now\n'}            if shown:
                light.color(light.POWER, color.RED)
            else:
                light.color(light.POWER, color.GREEN)
        await runloop.sleep_ms(20)

runloop.run(main())
`

/** Codes on the screen: U uphill, D downhill, S side, H level; `hold` ms debounce; `axis` 'fixed' reads pitch/roll as they are, 'runup' finds the forward axis by the start push. */
const codeProgram = (hold: number, opts: { side?: boolean; runup?: boolean } = {}) => `${HEAD}
def state(turned):
    yaw, pitch, roll = motion_sensor.tilt_angles()
    forward = pitch
    side = roll
    if turned:
        forward = roll
        side = pitch
    if forward > 30:
        return 'U'
    if forward < -30:
        return 'D'
${opts.side === false ? '' : '    if abs(side) > 30:\n        return \'S\'\n'}    return 'H'

async def main():
    turned = False
${opts.runup ? "    await runloop.sleep_ms(250)\n    ax, ay, az = motion_sensor.acceleration()\n    turned = abs(ay) > abs(ax)\n" : ''}    last = 'H'
    while True:
        s = state(turned)
        if s != last:
            await runloop.sleep_ms(${hold})
            if state(turned) == s:
                last = s
                light_matrix.write(s)
        await runloop.sleep_ms(20)

runloop.run(main())
`

const headingProgram = (calibrate: boolean) => `${HEAD}
async def main():
    bias = 0
${calibrate ? '    total = 0\n    for i in range(100):\n        total += motion_sensor.angular_velocity()[2]\n        await runloop.sleep_ms(10)\n    bias = total / 100\n' : '    await runloop.sleep_ms(1000)\n'}    heading = 0
    for i in range(500):
        rate = (motion_sensor.angular_velocity()[2] - bias) / 10
        heading += rate * 0.01
        await runloop.sleep_ms(10)
    light_matrix.write(str(round(heading)))

runloop.run(main())
`

export const S2: ModuleSrc = {
  code: 'S2',
  family: 'spike',
  track: 'spike-lab-s2',
  icon: 'Rotate3d',
  color: 'var(--blk-sensors)',
  title: L('Гироскоп и акселерометр в трёх осях', 'Үш осьтегі гироскоп пен акселерометр', 'Gyro and accelerometer in three axes'),
  description: L(
    'Оси хаба, крен, тангаж и курс, крепление хаба, угол и скорость, ускорение покоя, дрейф и допуск, регистратор уклонов.',
    'Хаб осьтері, крен, тангаж және бағыт, хабты бекіту, бұрыш пен жылдамдық, тыныштық үдеуі, дрейф пен рұқсат, еңіс тіркеуіші.',
    'Hub axes, roll, pitch and heading, how the hub is mounted, angle and rate, acceleration at rest, drift and tolerance, a slope logger.',
  ),
  prerequisites: ['spike-lab-s1'],
  units: [L('Исследование', 'Зерттеу', 'Explore'), L('Эксперимент', 'Тәжірибе', 'Experiment'), L('Применение', 'Қолдану', 'Apply')],
  sim: 'imu: платформа с хабом, матрицы поворота, крепление хаба, гироскоп со смещением и шумом, акселерометр с гравитацией, Python-доступ к motion_sensor',
  project: { pass: 'Последовательность «подъём — боковой наклон — горизонталь» распознана при двух установках хаба', catch: 'Программа всегда читает одну ось и ошибается после перестановки хаба' },
  lessons: [
    // 1
    {
      title: L('Найти оси хаба', 'Хаб осьтерін табу', 'Find the hub’s axes'),
      goal: L('По записи гироскопа назвать ось, вокруг которой поворачивалась платформа, в трёх опытах.', 'Гироскоп жазбасы бойынша үш тәжірибеде платформа айналған осьті атау.', 'From the gyro record, name the axis the platform turned about, in three runs.'),
      summary: L('Каждый поворот виден на «своей» оси: X — крен, Y — тангаж, Z — курс у ровно лежащего хаба.', 'Әр бұрылыс «өз» осінде көрінеді: тегіс жатқан хабта X — крен, Y — тангаж, Z — бағыт.', 'Each turn shows on its own axis: X roll, Y pitch, Z heading for a flat hub.'),
      minutes: 12,
      practice: 15,
      skills: ['gyro'],
      steps: [
        theory(
          'axes',
          L('Три оси', 'Үш ось', 'Three axes'),
          L(
            'Склад просит робота-тележку сообщать, как её качает. Сначала надо знать оси хаба.\n\nВ этой модели **X** смотрит вперёд, **Y** — вправо, **Z** — вниз. Гироскоп меряет скорость поворота вокруг каждой оси в °/с.\n\nПравило правой руки: большой палец по оси — пальцы показывают положительный поворот.\n\n**Цель:** в трёх опытах верно назвать ось поворота.',
            'Қойма арбаша-роботтан оның қалай тербелетінін хабарлауды сұрайды. Алдымен хаб осьтерін білу керек.\n\nБұл модельде **X** алға, **Y** оңға, **Z** төмен қарайды. Гироскоп әр ось бойынша бұрылу жылдамдығын °/с-пен өлшейді.\n\nОң қол ережесі: бас бармақ ось бойымен — саусақтар оң бұрылысты көрсетеді.\n\n**Мақсат:** үш тәжірибеде бұрылыс осін дұрыс атау.',
            'A warehouse wants its cart robot to report how it rocks. First, know the hub’s axes.\n\nIn this model **X** points forward, **Y** right, **Z** down. The gyro measures the turn rate about each axis in °/s.\n\nRight-hand rule: thumb along the axis — fingers show the positive turn.\n\n**Goal:** name the turn axis right in three runs.',
          ),
        ),
        choice(
          'guess',
          L('Платформа разворачивается на месте вправо. Вокруг какой оси хаба поворот?', 'Платформа орнында оңға бұрылады. Хабтың қай осі бойынша бұрылыс?', 'The platform turns right on the spot. About which hub axis?'),
          [L('X', 'X', 'X'), L('Y', 'Y', 'Y'), L('Z', 'Z', 'Z')],
          2,
          L('Поворот на месте — вокруг вертикальной оси Z.', 'Орнында бұрылу — тік Z осі бойынша.', 'Turning on the spot is about the vertical Z axis.'),
          'gyro',
        ),
        lab({
          id: 'axis',
          mode: 'explore',
          title: L('Какая ось?', 'Қай ось?', 'Which axis?'),
          task: L('Запусти опыт и посмотри на три канала гироскопа. Вокруг какой оси качнулась платформа?', 'Тәжірибені іске қосып, гироскоптың үш арнасына қара. Платформа қай ось бойынша тербелді?', 'Run it and look at the three gyro channels. About which axis did the platform rock?'),
          scene: { kind: 'imu', script: [{ d: 0.5 }, { d: 1.2, roll: 25 }, { d: 0.8 }, { d: 1.2, roll: 0 }, { d: 0.5 }], show: ['gx', 'gy', 'gz'] },
          answers: [choiceAnswer('axis', L('Ось поворота', 'Бұрылыс осі', 'Turn axis'), AXES)],
          checks: [answerIs('axis', 'mainAxis')],
          hints: [
            L('Включи по очереди каналы X, Y, Z.', 'X, Y, Z арналарын кезекпен қос.', 'Show X, Y, Z one at a time.'),
            L('Ищи канал, который заметно ушёл от нуля и вернулся.', 'Нөлден айқын ауытқып, қайта оралған арнаны ізде.', 'Look for the channel that clearly left zero and came back.'),
            L('Платформа наклонилась вбок — это крен, ось X.', 'Платформа бүйірге еңкейді — бұл крен, X осі.', 'The platform leaned sideways — that is roll, axis X.'),
          ],
          reference: { answers: { axis: truth('mainAxis') } },
          wrong: { answers: { axis: 'z' }, why: L('Названа ось «по привычке», без записи.', 'Ось жазбасыз, «әдетпен» аталған.', 'An axis named out of habit, not from the record.') },
          skill: 'gyro',
        }),
        lab({
          id: 'axes3',
          mode: 'transfer',
          title: L('Три поворота', 'Үш бұрылыс', 'Three turns'),
          task: L('Три опыта — три разных поворота. Назови ось в каждом.', 'Үш тәжірибе — үш түрлі бұрылыс. Әрқайсысында осьті ата.', 'Three runs, three different turns. Name the axis in each.'),
          scene: { kind: 'imu', script: [{ d: 3 }], show: ['gx', 'gy', 'gz'] },
          variants: [
            { script: [{ d: 0.5 }, { d: 1.2, pitch: 18 }, { d: 0.8 }, { d: 1.2, pitch: 0 }, { d: 0.5 }] },
            { script: [{ d: 0.5 }, { d: 2, yaw: 90 }, { d: 0.5 }] },
            { script: [{ d: 0.5 }, { d: 1.2, roll: -20 }, { d: 0.8 }, { d: 1.2, roll: 0 }, { d: 0.5 }] },
          ],
          variantLabels: [L('Опыт 1', '1-тәжірибе', 'Run 1'), L('Опыт 2', '2-тәжірибе', 'Run 2'), L('Опыт 3', '3-тәжірибе', 'Run 3')],
          answers: [choiceAnswer('axis', L('Ось поворота', 'Бұрылыс осі', 'Turn axis'), AXES)],
          checks: [answerIs('axis', 'mainAxis')],
          hints: [
            L('Ответ свой для каждого опыта.', 'Әр тәжірибенің жауабы өзінікі.', 'Each run has its own answer.'),
            L('Знак не важен — важно, какой канал изменился.', 'Таңба маңызды емес — қай арна өзгергені маңызды.', 'The sign does not matter — which channel changed does.'),
            L('Нос вверх — Y, разворот — Z, бок — X.', 'Мұрын жоғары — Y, бұрылу — Z, бүйір — X.', 'Nose up — Y, turn — Z, side — X.'),
          ],
          reference: { answers: { axis: truth('mainAxis') } },
          wrong: { answers: { axis: 'y' }, why: L('Один ответ на все опыты.', 'Барлық тәжірибеге бір жауап.', 'One answer for all runs.') },
          skill: 'gyro',
        }),
      ],
    },
    // 2
    {
      title: L('Крен, тангаж и курс', 'Крен, тангаж және бағыт', 'Roll, pitch and heading'),
      goal: L('Прочитать по хабу наклон вперёд и вбок с точностью 1° и курс после перехода через 180°.', 'Хаб бойынша алға және бүйірге еңісті 1° дәлдікпен, 180°-тан өткендегі бағытты оқу.', 'Read the forward and side tilt to 1° and the heading after crossing 180°.'),
      summary: L('Углы считаются по порядку: курс, тангаж, крен. Курс живёт в пределах ±180°: после 179° идёт −179°.', 'Бұрыштар ретімен саналады: бағыт, тангаж, крен. Бағыт ±180° ішінде: 179°-тан кейін −179°.', 'Angles go in order: heading, pitch, roll. Heading lives in ±180°: after 179° comes −179°.'),
      minutes: 12,
      practice: 15,
      skills: ['gyro'],
      steps: [
        theory(
          'euler',
          L('Три угла', 'Үш бұрыш', 'Three angles'),
          L(
            '**Тангаж** — нос вверх (+) или вниз (−). **Крен** — правый борт вниз (+). **Курс** — поворот вправо (+).\n\nХаб считает углы по порядку: сначала курс, потом тангаж, потом крен.\n\nКурс показывается от −180° до 180°. Пример: 170° + 20° вправо = 190°, на экране **−170°**.',
            '**Тангаж** — мұрын жоғары (+) немесе төмен (−). **Крен** — оң жақ төмен (+). **Бағыт** — оңға бұрылу (+).\n\nХаб бұрыштарды ретімен санайды: алдымен бағыт, сосын тангаж, сосын крен.\n\nБағыт −180°-тан 180°-қа дейін көрсетіледі. Мысал: 170° + оңға 20° = 190°, экранда **−170°**.',
            '**Pitch** — nose up (+) or down (−). **Roll** — right side down (+). **Heading** — turn right (+).\n\nThe hub counts angles in order: heading, then pitch, then roll.\n\nHeading shows from −180° to 180°. Example: 170° + 20° right = 190°, shown as **−170°**.',
          ),
        ),
        numberQuiz(
          'wrap',
          L('Курс 170°. Робот повернул ещё на 20° вправо. Что покажет хаб?', 'Бағыт 170°. Робот оңға тағы 20° бұрылды. Хаб не көрсетеді?', 'Heading 170°. The robot turns 20° more to the right. What does the hub show?'),
          -170,
          0,
          L('°', '°', '°'),
          L('190° − 360° = −170°.', '190° − 360° = −170°.', '190° − 360° = −170°.'),
          'gyro',
        ),
        lab({
          id: 'angles',
          title: L('Склон и бок', 'Еңіс және бүйір', 'Slope and side'),
          task: L('Выбери крутизну склона и бокового наклона, запусти и прочитай наибольший тангаж и крен.', 'Еңіс пен бүйір еңкеюдің тіктігін таңда, іске қосып, ең үлкен тангаж бен кренді оқы.', 'Pick the slope and the side tilt, run, and read the largest pitch and roll.'),
          scene: { kind: 'imu', script: SEQ, show: ['pitch', 'roll'] },
          controls: [range('slope', L('Склон', 'Еңіс', 'Slope'), 4, 20, 2, 'deg'), range('side', L('Боковой наклон', 'Бүйір еңкею', 'Side tilt'), 4, 16, 2, 'deg')],
          start: { slope: 10, side: 8 },
          answers: [numAnswer('pitch', L('Наибольший тангаж', 'Ең үлкен тангаж', 'Largest pitch'), 'deg'), numAnswer('roll', L('Наибольший крен', 'Ең үлкен крен', 'Largest roll'), 'deg')],
          checks: [answerIs('pitch', 'peakPitch', { tol: 1 }), answerIs('roll', 'peakRoll', { tol: 1 })],
          hints: [
            L('Наведи курсор на вершину каждого графика.', 'Әр графиктің шыңына курсорды апар.', 'Put a cursor on the top of each graph.'),
            L('Тангаж растёт на склоне, крен — при наклоне вбок.', 'Тангаж еңісте өседі, крен — бүйірге еңкейгенде.', 'Pitch grows on the slope, roll on the side tilt.'),
            L('Не перепутай каналы: подписи — над графиками.', 'Арналарды шатастырма: белгілері графиктердің үстінде.', 'Do not mix the channels: labels are above the graphs.'),
          ],
          reference: { config: { slope: 12, side: 8 }, answers: { pitch: truth('peakPitch'), roll: truth('peakRoll') } },
          wrong: { config: { slope: 12, side: 8 }, answers: { pitch: truth('peakRoll'), roll: truth('peakPitch') }, why: L('Тангаж и крен перепутаны.', 'Тангаж бен крен шатастырылған.', 'Pitch and roll are swapped.') },
          skill: 'gyro',
        }),
        lab({
          id: 'heading',
          mode: 'transfer',
          title: L('Курс через 180°', '180° арқылы бағыт', 'Heading across 180°'),
          task: L('Платформа поворачивает. Что покажет хаб в конце?', 'Платформа бұрылады. Соңында хаб не көрсетеді?', 'The platform turns. What does the hub show at the end?'),
          scene: { kind: 'imu', script: [{ d: 3 }], show: ['yaw'] },
          variants: [{ script: [{ d: 0.5 }, { d: 3, yaw: 120 }, { d: 0.5 }] }, { script: [{ d: 0.5 }, { d: 4, yaw: 200 }, { d: 0.5 }] }],
          variantLabels: [L('Поворот 1', '1-бұрылыс', 'Turn 1'), L('Поворот 2', '2-бұрылыс', 'Turn 2')],
          answers: [numAnswer('yaw', L('Курс в конце', 'Соңындағы бағыт', 'Heading at the end'), 'deg')],
          checks: [answerIs('yaw', 'turnWrapped', { tol: 2 })],
          hints: [
            L('Читай значение в самом конце записи.', 'Жазбаның ең соңындағы мәнді оқы.', 'Read the value at the very end.'),
            L('Во втором опыте график прыгает — это переход через 180°.', 'Екінші тәжірибеде график секіреді — бұл 180° арқылы өту.', 'In run 2 the graph jumps — that is crossing 180°.'),
            L('200° на экране выглядит как 200 − 360.', 'Экранда 200° 200 − 360 болып көрінеді.', '200° shows as 200 − 360.'),
          ],
          reference: { answers: { yaw: truth('turnWrapped') } },
          wrong: { answers: { yaw: truth('turn') }, why: L('Записан полный угол поворота, а не то, что показывает хаб.', 'Хаб көрсететін емес, толық бұрылыс бұрышы жазылған.', 'The full turn was written, not what the hub shows.') },
          skill: 'gyro',
        }),
      ],
    },
    // 3
    {
      title: L('Поменять крепление хаба', 'Хаб бекітуін өзгерту', 'Change how the hub is mounted'),
      goal: L('Найти, в каком угле хаба виден подъём при каждой установке, и его знак.', 'Әр орнатуда көтерілу хабтың қай бұрышында көрінетінін және оның таңбасын табу.', 'Find which hub angle shows the climb for each mounting, and its sign.'),
      summary: L('Хаб меряет в своих осях. Повернул хаб — подъём переехал в другой угол или сменил знак.', 'Хаб өз осьтерінде өлшейді. Хабты бұрсаң — көтерілу басқа бұрышқа ауысады немесе таңбасы өзгереді.', 'The hub measures in its own axes. Turn the hub — the climb moves to another angle or changes sign.'),
      minutes: 12,
      practice: 16,
      skills: ['gyro', 'calibration'],
      steps: [
        theory(
          'own-axes',
          L('Тот же склон — другие числа', 'Сол еңіс — басқа сандар', 'Same slope, other numbers'),
          L(
            'Хаб не знает, где у тележки нос. Он меряет **в своих осях**.\n\nХаб повёрнут на 90° вправо: подъём тележки он видит как **крен**. Хаб развёрнут назад: подъём — это **отрицательный тангаж**.\n\nПоэтому программа должна знать, как стоит хаб.',
            'Хаб арбашаның мұрны қайда екенін білмейді. Ол **өз осьтерінде** өлшейді.\n\nХаб оңға 90° бұрылған: арбашаның көтерілуін ол **крен** деп көреді. Хаб артқа бұрылған: көтерілу — **теріс тангаж**.\n\nСондықтан бағдарлама хабтың қалай тұрғанын білуі керек.',
            'The hub does not know where the cart’s nose is. It measures **in its own axes**.\n\nHub turned 90° right: it sees the climb as **roll**. Hub facing back: the climb is **negative pitch**.\n\nSo a program must know how the hub is mounted.',
          ),
        ),
        lab({
          id: 'mount',
          title: L('Переставь хаб', 'Хабты ауыстыр', 'Move the hub'),
          task: L('Попробуй минимум две установки. Каким углом хаб видит подъём при выбранной?', 'Кемінде екі орнатуды байқа. Таңдалғанда хаб көтерілуді қай бұрышпен көреді?', 'Try at least two mountings. Which angle shows the climb for the chosen one?'),
          scene: { kind: 'imu', script: SLOPE_RUN, show: ['pitch', 'roll', 'yaw'] },
          controls: [mount],
          start: { mount: 'flat' },
          answers: [choiceAnswer('ch', L('Подъём виден как', 'Көтерілу көрінеді', 'The climb shows as'), ANGLES)],
          checks: [answerIs('ch', 'slopeAxis'), runs('mount', 2)],
          hints: [
            L('Сначала ровно, потом повёрнутый хаб.', 'Алдымен тегіс, сосын бұрылған хаб.', 'First flat, then a turned hub.'),
            L('Смотри, какой график вырос на склоне.', 'Еңісте қай график өскеніне қара.', 'See which graph grew on the slope.'),
            L('Повёрнутый на 90° хаб видит подъём как крен.', '90° бұрылған хаб көтерілуді крен деп көреді.', 'A hub turned 90° sees the climb as roll.'),
          ],
          reference: { config: { mount: 'turned' }, history: [{ mount: 'flat' }, { mount: 'turned' }], answers: { ch: truth('slopeAxis') } },
          wrong: { config: { mount: 'turned' }, history: [{ mount: 'flat' }, { mount: 'turned' }], answers: { ch: 'pitch' }, why: L('Считается, что подъём — всегда тангаж.', 'Көтерілу әрқашан тангаж деп саналған.', 'Assumes the climb is always pitch.') },
          skill: 'gyro',
        }),
        lab({
          id: 'mounts',
          mode: 'transfer',
          title: L('Три тележки', 'Үш арбаша', 'Three carts'),
          task: L('У трёх тележек хаб стоит по-разному. Назови угол подъёма и его значение со знаком.', 'Үш арбашада хаб әртүрлі тұр. Көтерілу бұрышын және оның таңбалы мәнін ата.', 'Three carts have the hub mounted differently. Name the climb angle and its signed value.'),
          scene: { kind: 'imu', script: SLOPE_RUN, show: ['pitch', 'roll', 'yaw'] },
          variants: [{ mount: 'flat', slope: 9 }, { mount: 'turned', slope: 9 }, { mount: 'reversed', slope: 9 }],
          variantLabels: [L('Тележка 1', '1-арбаша', 'Cart 1'), L('Тележка 2', '2-арбаша', 'Cart 2'), L('Тележка 3', '3-арбаша', 'Cart 3')],
          answers: [choiceAnswer('ch', L('Подъём виден как', 'Көтерілу көрінеді', 'The climb shows as'), ANGLES), numAnswer('val', L('Значение на склоне', 'Еңістегі мәні', 'Value on the slope'), 'deg')],
          checks: [answerIs('ch', 'slopeAxis'), answerIs('val', 'slopeValue', { tol: 1 })],
          hints: [
            L('Знак важен: «вниз» — это минус.', 'Таңба маңызды: «төмен» — бұл минус.', 'The sign matters: “down” is minus.'),
            L('У развёрнутого хаба нос тележки — его хвост.', 'Артқа бұрылған хабта арбашаның мұрны — оның құйрығы.', 'For a reversed hub, the cart’s nose is its tail.'),
            L('Третья тележка: тангаж около −9°.', 'Үшінші арбаша: тангаж шамамен −9°.', 'Cart 3: pitch about −9°.'),
          ],
          reference: { answers: { ch: truth('slopeAxis'), val: truth('slopeValue') } },
          wrong: { answers: { ch: truth('slopeAxis'), val: truth('slope') }, why: L('Знак не учтён: развёрнутый хаб даёт минус.', 'Таңба ескерілмеген: артқа бұрылған хаб минус береді.', 'Sign ignored: a reversed hub reads minus.') },
          skill: 'calibration',
        }),
      ],
    },
    // 4 — mini-test
    {
      title: L('Угол или угловая скорость', 'Бұрыш па, бұрыштық жылдамдық па', 'Angle or turn rate'),
      goal: L('Отличить скорость поворота (°/с) от угла (°) и найти угол по скорости и времени.', 'Бұрылу жылдамдығын (°/с) бұрыштан (°) ажыратып, бұрышты жылдамдық пен уақыт арқылы табу.', 'Tell the turn rate (°/s) from the angle (°) and find an angle from rate and time.'),
      summary: L('Угол = скорость × время: 45 °/с × 2 с = 90°. Пока платформа стоит, скорость 0, а угол сохраняется.', 'Бұрыш = жылдамдық × уақыт: 45 °/с × 2 с = 90°. Платформа тұрғанда жылдамдық 0, бұрыш сақталады.', 'Angle = rate × time: 45 °/s × 2 s = 90°. While the platform stands, the rate is 0 and the angle stays.'),
      minutes: 13,
      practice: 15,
      skills: ['gyro'],
      steps: [
        theory(
          'how-fast',
          L('Сколько и как быстро', 'Қанша және қаншалықты жылдам', 'How much and how fast'),
          L(
            'Угол отвечает «насколько повернулся», скорость — «как быстро поворачивается».\n\n$$\\theta = \\omega \\cdot t$$\n\nПример: 45 °/с в течение 2 с дают 45 · 2 = **90°**. После остановки скорость падает до 0, а угол остаётся 90°.',
            'Бұрыш «қаншалықты бұрылды», жылдамдық «қаншалықты жылдам бұрылады» дегенге жауап береді.\n\n$$\\theta = \\omega \\cdot t$$\n\nМысал: 2 с бойы 45 °/с береді 45 · 2 = **90°**. Тоқтағаннан кейін жылдамдық 0-ге түседі, бұрыш 90° болып қалады.',
            'The angle answers “how far it turned”, the rate “how fast it turns”.\n\n$$\\theta = \\omega \\cdot t$$\n\nExample: 45 °/s for 2 s gives 45 · 2 = **90°**. After stopping, the rate drops to 0 and the angle stays 90°.',
          ),
        ),
        lab({
          id: 'rate',
          title: L('Поворот на 90°', '90°-қа бұрылу', 'A 90° turn'),
          task: L('Платформа поворачивает с постоянной скоростью. Найди скорость поворота и итоговый угол.', 'Платформа тұрақты жылдамдықпен бұрылады. Бұрылу жылдамдығы мен соңғы бұрышты тап.', 'The platform turns at a constant rate. Find the rate and the final angle.'),
          scene: { kind: 'imu', script: [{ d: 0.5 }, { d: 2, yaw: 90, lin: true }, { d: 1 }], show: ['gz', 'yaw'] },
          answers: [numAnswer('rate', L('Скорость поворота', 'Бұрылу жылдамдығы', 'Turn rate'), 'deg/s'), numAnswer('turn', L('Угол в конце', 'Соңындағы бұрыш', 'Final angle'), 'deg')],
          checks: [answerIs('rate', 'peakRate', { tol: 3 }), answerIs('turn', 'turn', { tol: 3 })],
          hints: [
            L('Скорость — на графике Z, угол — на графике курса.', 'Жылдамдық — Z графигінде, бұрыш — бағыт графигінде.', 'Rate is on the Z graph, angle on the heading graph.'),
            L('Скорость ровная — читай середину «полки».', 'Жылдамдық бірқалыпты — «сөренің» ортасын оқы.', 'The rate is flat — read the middle of the “shelf”.'),
            L('Проверь: скорость × 2 с должна дать угол.', 'Тексер: жылдамдық × 2 с бұрышты беруі керек.', 'Check: rate × 2 s must give the angle.'),
          ],
          reference: { answers: { rate: truth('peakRate'), turn: truth('turn') } },
          wrong: { answers: { rate: truth('turn'), turn: truth('turn') }, why: L('Угол записан вместо скорости.', 'Жылдамдықтың орнына бұрыш жазылған.', 'The angle was written instead of the rate.') },
          skill: 'gyro',
        }),
        lab({
          id: 'rates',
          mode: 'transfer',
          title: L('Медленно и быстро', 'Баяу және жылдам', 'Slow and fast'),
          task: L('Два поворота на 90° за разное время. Найди скорость каждого.', 'Әртүрлі уақытта 90°-қа екі бұрылыс. Әрқайсысының жылдамдығын тап.', 'Two 90° turns in different times. Find each rate.'),
          scene: { kind: 'imu', script: [{ d: 3 }], show: ['gz', 'yaw'] },
          variants: [{ script: [{ d: 0.5 }, { d: 3, yaw: 90, lin: true }, { d: 0.5 }] }, { script: [{ d: 0.5 }, { d: 1.5, yaw: -90, lin: true }, { d: 0.5 }] }],
          variantLabels: [L('За 3 с', '3 с ішінде', 'In 3 s'), L('За 1,5 с', '1,5 с ішінде', 'In 1.5 s')],
          answers: [numAnswer('rate', L('Скорость (без знака)', 'Жылдамдық (таңбасыз)', 'Rate (no sign)'), 'deg/s')],
          checks: [answerIs('rate', 'peakRate', { tol: 3 })],
          hints: [
            L('Угол одинаковый, время разное.', 'Бұрыш бірдей, уақыт әртүрлі.', 'Same angle, different time.'),
            L('ω = θ / t.', 'ω = θ / t.', 'ω = θ / t.'),
            L('90 / 3 = 30 °/с, 90 / 1,5 = 60 °/с.', '90 / 3 = 30 °/с, 90 / 1,5 = 60 °/с.', '90 / 3 = 30 °/s, 90 / 1.5 = 60 °/s.'),
          ],
          reference: { answers: { rate: truth('peakRate') } },
          wrong: { answers: { rate: 45 }, why: L('Взята скорость из прошлого опыта.', 'Өткен тәжірибенің жылдамдығы алынған.', 'The rate from the last run was reused.') },
          skill: 'gyro',
        }),
        numberQuiz(
          'mini-test',
          L('Мини-тест: хаб поворачивается со скоростью 45 °/с в течение 2 с. На сколько градусов он повернулся?', 'Шағын тест: хаб 2 с бойы 45 °/с жылдамдықпен бұрылады. Ол неше градусқа бұрылды?', 'Mini-test: the hub turns at 45 °/s for 2 s. How many degrees did it turn?'),
          90,
          0,
          L('°', '°', '°'),
          L('θ = ω · t = 45 · 2 = 90°.', 'θ = ω · t = 45 · 2 = 90°.', 'θ = ω · t = 45 · 2 = 90°.'),
          'gyro',
        ),
      ],
    },
    // 5
    {
      title: L('Ускорение покоя', 'Тыныштық үдеуі', 'Acceleration at rest'),
      goal: L('Измерить модуль ускорения неподвижного хаба (±0,2 м/с²) и найти ось, вдоль которой действует тяжесть.', 'Қозғалмайтын хаб үдеуінің модулін (±0,2 м/с²) өлшеп, ауырлық бағытталған осьті табу.', 'Measure the size of a resting hub’s acceleration (±0.2 m/s²) and find the axis gravity acts along.'),
      summary: L('Неподвижный акселерометр показывает около g = 9,81 м/с² — это опора держит хаб против тяжести.', 'Қозғалмайтын акселерометр шамамен g = 9,81 м/с² көрсетеді — тірек хабты ауырлыққа қарсы ұстайды.', 'A resting accelerometer shows about g = 9.81 m/s² — the support holds the hub against gravity.'),
      minutes: 12,
      practice: 15,
      skills: ['gyro', 'calibration'],
      steps: [
        theory(
          'g',
          L('Почему не ноль', 'Неге нөл емес', 'Why not zero'),
          L(
            'Акселерометр чувствует силу опоры. На столе она равна весу, поэтому\n\n$$|a| = \\sqrt{a_x^2 + a_y^2 + a_z^2} \\approx g = 9{,}81\\ \\text{м/с}^2$$\n\nПример: хаб лежит ровно — (0; 0; −9,81), модуль 9,81. Ось Z смотрит вниз, поэтому знак минус.\n\nПоставь хаб на бок — тяжесть переедет на другую ось.',
            'Акселерометр тірек күшін сезеді. Үстелде ол салмаққа тең, сондықтан\n\n$$|a| = \\sqrt{a_x^2 + a_y^2 + a_z^2} \\approx g = 9{,}81\\ \\text{м/с}^2$$\n\nМысал: хаб тегіс жатыр — (0; 0; −9,81), модулі 9,81. Z осі төмен қарайды, сондықтан минус.\n\nХабты бүйірімен қойсаң — ауырлық басқа оське ауысады.',
            'The accelerometer feels the support force. On a table it equals the weight, so\n\n$$|a| = \\sqrt{a_x^2 + a_y^2 + a_z^2} \\approx g = 9.81\\ \\text{m/s}^2$$\n\nExample: hub flat — (0; 0; −9.81), size 9.81. Z points down, hence the minus.\n\nPut the hub on its side — gravity moves to another axis.',
          ),
        ),
        choice(
          'guess',
          L('Хаб неподвижно лежит на столе. Модуль ускорения ближе всего к…', 'Хаб үстелде қозғалмай жатыр. Үдеу модулі неге жақын?', 'The hub lies still on a table. The acceleration size is closest to…'),
          [L('0 м/с²', '0 м/с²', '0 m/s²'), L('9,8 м/с²', '9,8 м/с²', '9.8 m/s²'), L('20 м/с²', '20 м/с²', '20 m/s²')],
          1,
          L('Опора давит на хаб с силой веса — датчик видит около g.', 'Тірек хабқа салмақ күшімен басады — датчик шамамен g көреді.', 'The support pushes with the weight — the sensor sees about g.'),
          'gyro',
        ),
        lab({
          id: 'rest',
          title: L('Хаб в покое', 'Тыныштықтағы хаб', 'The hub at rest'),
          task: L('Поставь хаб минимум двумя способами. Найди модуль ускорения и ось тяжести для выбранной установки.', 'Хабты кемінде екі тәсілмен қой. Таңдалған орнату үшін үдеу модулі мен ауырлық осін тап.', 'Mount the hub at least two ways. Find the acceleration size and the gravity axis for the chosen one.'),
          scene: { kind: 'imu', script: [{ d: 3 }], show: ['ax', 'ay', 'az', 'an'] },
          controls: [mount],
          start: { mount: 'flat' },
          answers: [numAnswer('g', L('Модуль ускорения', 'Үдеу модулі', 'Acceleration size'), 'm/s2'), choiceAnswer('axis', L('Тяжесть видна на оси', 'Ауырлық осьте көрінеді', 'Gravity shows on axis'), GRAV)],
          checks: [answerIs('g', 'restNorm', { tol: 0.2 }), answerIs('axis', 'gravityAxis'), runs('mount', 2)],
          hints: [
            L('Модуль — отдельный график |a|.', 'Модуль — бөлек |a| графигі.', 'The size has its own graph |a|.'),
            L('Ось тяжести — та, где почти −9,8 или +9,8.', 'Ауырлық осі — шамамен −9,8 не +9,8 болатыны.', 'The gravity axis is the one near −9.8 or +9.8.'),
            L('На боку хаба тяжесть уходит с Z на Y.', 'Хаб бүйірінде ауырлық Z-тен Y-ке ауысады.', 'On its side, gravity moves from Z to Y.'),
          ],
          reference: { config: { mount: 'side' }, history: [{ mount: 'flat' }, { mount: 'side' }], answers: { g: truth('restNorm'), axis: truth('gravityAxis') } },
          wrong: { config: { mount: 'side' }, history: [{ mount: 'flat' }, { mount: 'side' }], answers: { g: 0, axis: '-z' }, why: L('Считается, что в покое ускорения нет.', 'Тыныштықта үдеу жоқ деп саналған.', 'Assumes there is no acceleration at rest.') },
          skill: 'calibration',
        }),
        lab({
          id: 'gravity',
          mode: 'transfer',
          title: L('Куда тянет тяжесть', 'Ауырлық қайда тартады', 'Where gravity pulls'),
          task: L('Три хаба стоят по-разному. На какой оси тяжесть?', 'Үш хаб әртүрлі тұр. Ауырлық қай осьте?', 'Three hubs mounted differently. Which axis has gravity?'),
          scene: { kind: 'imu', script: [{ d: 2 }], show: ['ax', 'ay', 'az'] },
          variants: [{ mount: 'turned' }, { mount: 'side' }, { mount: 'flat' }],
          variantLabels: [L('Хаб 1', '1-хаб', 'Hub 1'), L('Хаб 2', '2-хаб', 'Hub 2'), L('Хаб 3', '3-хаб', 'Hub 3')],
          answers: [choiceAnswer('axis', L('Тяжесть видна на оси', 'Ауырлық осьте көрінеді', 'Gravity shows on axis'), GRAV)],
          checks: [answerIs('axis', 'gravityAxis')],
          hints: [
            L('Поворот на месте не меняет ось тяжести.', 'Орнында бұрылу ауырлық осін өзгертпейді.', 'A turn on the spot does not change the gravity axis.'),
            L('Смотри знак: минус тоже ответ.', 'Таңбаға қара: минус та жауап.', 'Watch the sign: minus is part of the answer.'),
            L('Хаб на боку — тяжесть на Y.', 'Бүйірімен тұрған хаб — ауырлық Y-те.', 'Hub on its side — gravity on Y.'),
          ],
          reference: { answers: { axis: truth('gravityAxis') } },
          wrong: { answers: { axis: '-z' }, why: L('Для всех хабов взята ось Z.', 'Барлық хабқа Z осі алынған.', 'Z was taken for every hub.') },
          skill: 'gyro',
        }),
      ],
    },
    // 6
    {
      title: L('Наклон или разгон', 'Еңіс пе, үдеу ме', 'Tilt or speeding up'),
      goal: L('Отличить настоящий наклон от разгона и найти угол склона по ускорению с точностью 1°.', 'Нақты еңісті үдеуден ажыратып, еңіс бұрышын үдеу арқылы 1° дәлдікпен табу.', 'Tell a real tilt from speeding up and find the slope angle from acceleration to 1°.'),
      summary: L('Наклон меняет и ax, и тангаж; разгон меняет ax почти без тангажа. На склоне ax = g·sin θ.', 'Еңіс ax-ті де, тангажды да өзгертеді; үдеу ax-ті тангажсыз дерлік өзгертеді. Еңісте ax = g·sin θ.', 'A tilt changes ax and pitch; speeding up changes ax with hardly any pitch. On a slope ax = g·sin θ.'),
      minutes: 13,
      practice: 15,
      skills: ['gyro', 'motion'],
      steps: [
        theory(
          'tilt-accel',
          L('Один датчик обманут', 'Бір датчик алданады', 'One sensor is fooled'),
          L(
            'Акселерометр не отличит наклон от разгона: оба дают ax. Гироскоп отличит — при наклоне хаб **поворачивается**.\n\nНа склоне $$a_x = g \\sin\\theta,\\quad \\theta = \\arcsin(a_x / g)$$\n\nПример: ax = 1,70 м/с² → θ = arcsin(1,70 / 9,81) ≈ **10°**.',
            'Акселерометр еңісті үдеуден ажыратпайды: екеуі де ax береді. Гироскоп ажыратады — еңкейгенде хаб **бұрылады**.\n\nЕңісте $$a_x = g \\sin\\theta,\\quad \\theta = \\arcsin(a_x / g)$$\n\nМысал: ax = 1,70 м/с² → θ = arcsin(1,70 / 9,81) ≈ **10°**.',
            'The accelerometer cannot tell a tilt from speeding up: both give ax. The gyro can — when tilting the hub **turns**.\n\nOn a slope $$a_x = g \\sin\\theta,\\quad \\theta = \\arcsin(a_x / g)$$\n\nExample: ax = 1.70 m/s² → θ = arcsin(1.70 / 9.81) ≈ **10°**.',
          ),
        ),
        lab({
          id: 'cause',
          title: L('Что это было?', 'Бұл не болды?', 'What was it?'),
          task: L('В двух опытах ax вырос почти одинаково. Где был склон, а где разгон?', 'Екі тәжірибеде ax шамамен бірдей өсті. Қайда еңіс, қайда үдеу болды?', 'In two runs ax grew almost the same. Which was a slope and which was speeding up?'),
          scene: { kind: 'imu', script: [{ d: 3 }], show: ['ax', 'gy', 'pitch'] },
          variants: [{ script: [{ d: 0.5 }, { d: 2, a: 1.7 }, { d: 1, a: -1.7 }, { d: 0.5 }] }, { script: [{ d: 0.5 }, { d: 1, pitch: 10 }, { d: 1.5 }, { d: 0.5 }] }],
          variantLabels: [L('Опыт А', 'А тәжірибесі', 'Run A'), L('Опыт Б', 'Б тәжірибесі', 'Run B')],
          answers: [
            choiceAnswer('cause', L('Причина', 'Себебі', 'Cause'), [
              { value: 'tilt', label: L('наклон', 'еңіс', 'tilt') },
              { value: 'accel', label: L('разгон', 'үдеу', 'speeding up') },
            ]),
          ],
          checks: [answerIs('cause', 'cause')],
          hints: [
            L('Посмотри на канал гироскопа Y.', 'Гироскоптың Y арнасына қара.', 'Look at gyro channel Y.'),
            L('Был поворот — значит наклон.', 'Бұрылыс болды — демек еңіс.', 'There was a turn — so a tilt.'),
            L('В опыте А гироскоп молчит.', 'А тәжірибесінде гироскоп үнсіз.', 'In run A the gyro is silent.'),
          ],
          reference: { answers: { cause: truth('cause') } },
          wrong: { answers: { cause: 'tilt' }, why: L('Вывод только по ax: оба опыта названы наклоном.', 'Тек ax бойынша қорытынды: екі тәжірибе де еңіс деп аталған.', 'Judged by ax only: both called a tilt.') },
          skill: 'gyro',
        }),
        lab({
          id: 'slope-angle',
          mode: 'transfer',
          title: L('Угол по ускорению', 'Үдеу бойынша бұрыш', 'Angle from acceleration'),
          task: L('Видно только ax. Найди угол каждого склона.', 'Тек ax көрінеді. Әр еңістің бұрышын тап.', 'Only ax is shown. Find each slope’s angle.'),
          scene: { kind: 'imu', script: SLOPE_RUN, show: ['ax'] },
          variants: [{ slope: 8 }, { slope: 15 }],
          variantLabels: [L('Склон 1', '1-еңіс', 'Slope 1'), L('Склон 2', '2-еңіс', 'Slope 2')],
          answers: [numAnswer('deg', L('Угол склона', 'Еңіс бұрышы', 'Slope angle'), 'deg')],
          checks: [answerIs('deg', 'slope', { tol: 1 })],
          hints: [
            L('Читай ax на «полке» склона.', 'ax-ті еңіс «сөресінде» оқы.', 'Read ax on the slope’s “shelf”.'),
            L('θ = arcsin(ax / 9,81).', 'θ = arcsin(ax / 9,81).', 'θ = arcsin(ax / 9.81).'),
            L('ax ≈ 1,37 → около 8°.', 'ax ≈ 1,37 → шамамен 8°.', 'ax ≈ 1.37 → about 8°.'),
          ],
          reference: { answers: { deg: truth('slope') } },
          wrong: { answers: { deg: 1.4 }, why: L('Ускорение в м/с² записано как угол.', 'м/с²-тағы үдеу бұрыш ретінде жазылған.', 'The acceleration in m/s² was written as the angle.') },
          skill: 'motion',
        }),
      ],
    },
    // 7
    {
      title: L('Начало подъёма', 'Көтерілудің басы', 'Where the climb begins'),
      goal: L('Отметить на записи момент начала подъёма с точностью до 0,1 с и не принять толчок за подъём.', 'Жазбада көтерілудің басталу сәтін 0,1 с дәлдікпен белгілеп, түртуді көтерілу деп қабылдамау.', 'Mark when the climb begins to within 0.1 s and not mistake a push for the climb.'),
      summary: L('Начало — где график впервые и надолго уходит от нуля. Короткий всплеск, вернувшийся к нулю, — толчок.', 'Басы — график алғаш рет және ұзаққа нөлден кететін жер. Нөлге қайтқан қысқа секіріс — түрту.', 'The start is where the graph first leaves zero for good. A short spike back to zero is a push.'),
      minutes: 12,
      practice: 16,
      skills: ['gyro', 'calibration'],
      steps: [
        theory(
          'where',
          L('Где началось?', 'Қай жерде басталды?', 'Where did it start?'),
          L(
            'Регистратор должен записать **время въезда** на склон, а не время, когда тележка уже наверху.\n\nИщи точку, где тангаж начинает расти и больше не возвращается к нулю. Шум ±0,2° — не начало.\n\nДопуск: **0,1 с** — пять отсчётов по 20 мс.',
            'Тіркеуіш арбаша жоғарыда болған уақытты емес, еңіске **кіру уақытын** жазуы керек.\n\nТангаж өсе бастайтын және нөлге қайтпайтын нүктені ізде. ±0,2° шу — бастама емес.\n\nРұқсат: **0,1 с** — 20 мс-тан бес санақ.',
            'The logger must record the **time of entering** the slope, not when the cart is already up.\n\nFind the point where pitch starts rising and never returns to zero. ±0.2° noise is not the start.\n\nTolerance: **0.1 s** — five samples of 20 ms.',
          ),
        ),
        lab({
          id: 'start',
          title: L('Отметь въезд', 'Кіруді белгіле', 'Mark the entry'),
          task: L('Поставь метку «начало подъёма» на графике тангажа.', 'Тангаж графигіне «көтерілудің басы» белгісін қой.', 'Put the “climb starts” mark on the pitch graph.'),
          scene: { kind: 'imu', script: [{ d: 1.3 }, { d: 1.2, pitch: 'slope' }, { d: 1.5 }], show: ['pitch'], noise: { rate: 0.5 } },
          answers: [marksAnswer('m', L('Метки', 'Белгілер', 'Marks'), [{ id: 'start', label: L('начало подъёма', 'көтерілудің басы', 'climb starts') }])],
          checks: [marksAt('m', 'rampStartArr', 0.1)],
          hints: [
            L('Увеличь график около места, где он пошёл вверх.', 'Жоғары кеткен жердің маңында графикті үлкейт.', 'Zoom in where the graph goes up.'),
            L('Не ставь метку там, где подъём уже заметен глазом издалека.', 'Көтерілу алыстан көрінетін жерге белгі қойма.', 'Do not mark where the climb is already obvious.'),
            L('Начало около 1,3 с.', 'Басы шамамен 1,3 с.', 'The start is near 1.3 s.'),
          ],
          reference: { answers: { m: truth('rampStartArr') } },
          wrong: { answers: { m: [1.9] }, why: L('Отмечена середина подъёма, а не начало.', 'Басы емес, көтерілудің ортасы белгіленген.', 'The middle of the climb was marked, not its start.') },
          skill: 'calibration',
        }),
        lab({
          id: 'start-push',
          mode: 'transfer',
          title: L('Толчок перед склоном', 'Еңіс алдындағы түрту', 'A push before the slope'),
          task: L('Перед склоном тележку толкнули. Отметь настоящее начало подъёма.', 'Еңіс алдында арбашаны түртті. Көтерілудің нақты басын белгіле.', 'The cart was pushed before the slope. Mark the real start of the climb.'),
          scene: { kind: 'imu', script: [{ d: 2 }, { d: 1.2, pitch: 'slope' }, { d: 1.2 }], show: ['pitch'], bumps: [{ t: 0.7, d: 0.2, amp: 5 }] },
          variants: [{}, { script: [{ d: 2.6 }, { d: 1, pitch: 'slope' }, { d: 1.2 }], bumps: [{ t: 1.2, d: 0.15, amp: 6 }] }],
          variantLabels: [L('Запись 1', '1-жазба', 'Record 1'), L('Запись 2', '2-жазба', 'Record 2')],
          answers: [marksAnswer('m', L('Метки', 'Белгілер', 'Marks'), [{ id: 'start', label: L('начало подъёма', 'көтерілудің басы', 'climb starts') }])],
          checks: [marksAt('m', 'rampStartArr', 0.1)],
          hints: [
            L('Толчок короткий и возвращается к нулю.', 'Түрту қысқа және нөлге қайтады.', 'A push is short and returns to zero.'),
            L('Подъём держится, пока тележка на склоне.', 'Арбаша еңісте болғанша көтерілу сақталады.', 'The climb stays while the cart is on the slope.'),
            L('В записи 2 подъём начинается около 2,6 с.', '2-жазбада көтерілу шамамен 2,6 с басталады.', 'In record 2 the climb starts near 2.6 s.'),
          ],
          reference: { answers: { m: truth('rampStartArr') } },
          wrong: { answers: { m: [0.7] }, why: L('Толчок принят за начало подъёма.', 'Түрту көтерілудің басы деп қабылданған.', 'The push was taken for the climb start.') },
          skill: 'gyro',
        }),
      ],
    },
    // 8 — mini-test
    {
      title: L('Дрейф в покое', 'Тыныштықтағы дрейф', 'Drift at rest'),
      goal: L('Измерить дрейф курса за минуту и убрать его калибровкой так, чтобы ошибка курса после поворота была не больше 2°.', 'Бір минуттағы бағыт дрейфін өлшеп, бұрылыстан кейінгі бағыт қатесі 2°-тан аспайтындай калибрлеумен жою.', 'Measure the heading drift per minute and remove it by calibration so the heading error after a turn is ≤ 2°.'),
      summary: L('Смещение 0,2 °/с за минуту даёт 12°. Калибровка: среднее в покое вычесть из каждого отсчёта.', '0,2 °/с ығысу минутына 12° береді. Калибрлеу: тыныштықтағы орташаны әр санақтан алу.', 'A 0.2 °/s bias gives 12° in a minute. Calibration: subtract the average at rest from each sample.'),
      minutes: 14,
      practice: 18,
      skills: ['gyro', 'calibration', 'python'],
      steps: [
        theory(
          'creep',
          L('Хаб «поворачивает» стоя', 'Хаб тұрып «бұрылады»', 'The hub “turns” standing still'),
          L(
            'Гироскоп в покое показывает не ноль, а небольшое **смещение**. Курс складывает его каждую сотую секунды — и уползает.\n\n$$\\Delta\\psi = b \\cdot t:\\quad 0{,}2\\ °/с \\cdot 60\\ с = 12°$$\n\nЛечение: 1 с постоять, найти среднее $b$, потом считать $\\psi \\mathrel{+}= (\\omega - b)\\,\\Delta t$.',
            'Тыныштықта гироскоп нөл емес, шағын **ығысу** көрсетеді. Бағыт оны әр жүздік секунд сайын қосады — және жылжиды.\n\n$$\\Delta\\psi = b \\cdot t:\\quad 0{,}2\\ °/с \\cdot 60\\ с = 12°$$\n\nЕмі: 1 с тұрып, орташа $b$ табу, сосын $\\psi \\mathrel{+}= (\\omega - b)\\,\\Delta t$ санау.',
            'At rest the gyro shows not zero but a small **bias**. Heading adds it every hundredth of a second — and creeps.\n\n$$\\Delta\\psi = b \\cdot t:\\quad 0.2\\ °/s \\cdot 60\\ s = 12°$$\n\nCure: stand 1 s, find the average $b$, then count $\\psi \\mathrel{+}= (\\omega - b)\\,\\Delta t$.',
          ),
        ),
        lab({
          id: 'drift',
          title: L('Сколько за минуту', 'Минутына қанша', 'How much per minute'),
          task: L('Хаб стоит 20 с. По графику курса найди, на сколько он уполз бы за минуту.', 'Хаб 20 с тұрады. Бағыт графигі бойынша ол бір минутта қаншаға жылжитынын тап.', 'The hub stands 20 s. From the heading graph find how far it would creep in a minute.'),
          scene: { kind: 'imu', script: [{ d: 20 }], show: ['yaw', 'gz'], bias: [0, 0, 0.2] },
          answers: [numAnswer('perMin', L('Дрейф за минуту', 'Минуттық дрейф', 'Drift per minute'), 'deg')],
          checks: [answerIs('perMin', 'driftMin', { tol: 1.5 })],
          hints: [
            L('Курс в конце раздели на 20 с — это смещение в °/с.', 'Соңындағы бағытты 20 с-қа бөл — бұл °/с-тағы ығысу.', 'Divide the final heading by 20 s — that is the bias in °/s.'),
            L('Минута — 60 с.', 'Минут — 60 с.', 'A minute is 60 s.'),
            L('4° за 20 с → 12° за минуту.', '20 с-та 4° → минутына 12°.', '4° in 20 s → 12° per minute.'),
          ],
          reference: { answers: { perMin: truth('driftMin') } },
          wrong: { answers: { perMin: 0.2 }, why: L('Записано смещение в °/с, а не дрейф за минуту.', 'Минуттық дрейф емес, °/с-тағы ығысу жазылған.', 'The bias in °/s was written, not the drift per minute.') },
          skill: 'calibration',
        }),
        lab({
          id: 'calib',
          mode: 'transfer',
          title: L('Калибровка перед поворотом', 'Бұрылыс алдындағы калибрлеу', 'Calibrate before the turn'),
          task: L('Программа считает курс сама. Добавь калибровку: курс после поворота на 90° должен быть верен ±2° на двух хабах.', 'Бағдарлама бағытты өзі санайды. Калибрлеу қос: 90°-қа бұрылғаннан кейінгі бағыт екі хабта ±2° дұрыс болуы керек.', 'The program counts heading itself. Add calibration: after a 90° turn the heading must be right to ±2° on two hubs.'),
          scene: { kind: 'imu', mode: 'program', script: [{ d: 1.5 }, { d: 3, yaw: 90 }, { d: 2.5 }], show: ['gz'], bias: [0, 0, 0.6] },
          variants: [{}, { bias: [0, 0, -0.5] }],
          variantLabels: [L('Хаб 1', '1-хаб', 'Hub 1'), L('Хаб 2', '2-хаб', 'Hub 2')],
          program: { lang: 'python', start: headingProgram(false) },
          checks: [matchTruth('shownNum', 'turn', { tol: 2, fail: L('Курс на экране далёк от настоящего поворота.', 'Экрандағы бағыт нақты бұрылыстан алыс.', 'The heading on the screen is far from the real turn.') })],
          hints: [
            L('Первую секунду хаб стоит — используй её.', 'Бірінші секундта хаб тұрады — оны пайдалан.', 'The hub stands still for the first second — use it.'),
            L('Сложи 100 отсчётов скорости и раздели на 100.', 'Жылдамдықтың 100 санағын қосып, 100-ге бөл.', 'Add 100 rate samples and divide by 100.'),
            L('Вычитай это среднее из каждого отсчёта.', 'Осы орташаны әр санақтан ал.', 'Subtract that average from every sample.'),
          ],
          reference: { config: { program: headingProgram(true) } },
          wrong: { config: { program: headingProgram(false) }, why: L('Без калибровки смещение добавляет несколько градусов.', 'Калибрлеусіз ығысу бірнеше градус қосады.', 'Without calibration the bias adds several degrees.') },
          skill: 'python',
        }),
        numberQuiz(
          'mini-test',
          L('Мини-тест: смещение гироскопа 0,2 °/с. На сколько уползёт курс за минуту?', 'Шағын тест: гироскоп ығысуы 0,2 °/с. Бағыт бір минутта қаншаға жылжиды?', 'Mini-test: the gyro bias is 0.2 °/s. How far does heading creep in a minute?'),
          12,
          0.1,
          L('°', '°', '°'),
          L('0,2 · 60 = 12°.', '0,2 · 60 = 12°.', '0.2 · 60 = 12°.'),
          'gyro',
        ),
      ],
    },
    // 9
    {
      title: L('Допуск около горизонта', 'Горизонт маңындағы рұқсат', 'A tolerance around level'),
      goal: L('Лампа зелёная на горизонтали и красная при наклоне больше 3° — верно не меньше 95% времени.', 'Шам көлденеңде жасыл, 3°-тан үлкен еңісте қызыл — уақыттың кемінде 95%-ында дұрыс.', 'The lamp is green when level and red when tilted over 3° — right at least 95% of the time.'),
      summary: L('Сравнивай модуль угла с допуском: abs(угол) > 3°. Ноль недостижим из-за шума.', 'Бұрыш модулін рұқсатпен салыстыр: abs(бұрыш) > 3°. Шу салдарынан нөлге жету мүмкін емес.', 'Compare the angle’s size with a tolerance: abs(angle) > 3°. Exact zero never happens with noise.'),
      minutes: 13,
      practice: 17,
      skills: ['gyro', 'python', 'conditions'],
      steps: [
        theory(
          'band',
          L('Ровно — это ±3°', 'Тегіс — бұл ±3°', 'Level means ±3°'),
          L(
            'Тележку слегка покачивает (±1,5°), а датчик шумит. Условие `pitch == 0` почти никогда не верно.\n\nНужен **допуск**: горизонт — это |тангаж| ≤ 3° **и** |крен| ≤ 3°.\n\nВ Python углы приходят в десятых долях градуса: 3° = `30`.',
            'Арбаша сәл тербеледі (±1,5°), ал датчик шулайды. `pitch == 0` шарты ешқашан дерлік орындалмайды.\n\n**Рұқсат** керек: көлденең — бұл |тангаж| ≤ 3° **және** |крен| ≤ 3°.\n\nPython-да бұрыштар градустың оннан бір үлесімен келеді: 3° = `30`.',
            'The cart rocks a little (±1.5°) and the sensor is noisy. `pitch == 0` is almost never true.\n\nYou need a **tolerance**: level means |pitch| ≤ 3° **and** |roll| ≤ 3°.\n\nIn Python, angles come in tenths of a degree: 3° = `30`.',
          ),
        ),
        lab({
          id: 'tol',
          title: L('Зелёный на горизонте', 'Көлденеңде жасыл', 'Green when level'),
          task: L('Исправь программу: покачивание не должно зажигать красный, а склон 8° — должен.', 'Бағдарламаны түзет: тербелу қызылды жақпауы керек, ал 8° еңіс — жағуы керек.', 'Fix the program: rocking must not turn red, the 8° slope must.'),
          scene: { kind: 'imu', mode: 'program', script: [{ d: 0.6 }, { d: 0.6, pitch: 1.5 }, { d: 0.6, pitch: -1.5 }, { d: 0.6, pitch: 1.2 }, { d: 0.6, pitch: 0 }, { d: 1, pitch: 8 }, { d: 1.5 }, { d: 1, pitch: 0 }, { d: 1 }], show: ['pitch', 'lamp'] },
          program: { lang: 'python', start: lampProgram(0, 0) },
          checks: [metric('lampMatch', { min: 0.95, fail: L('Лампа часто показывает не то.', 'Шам жиі басқаны көрсетеді.', 'The lamp is often wrong.') })],
          hints: [
            L('Сейчас красный горит от любого отклонения.', 'Қазір қызыл кез келген ауытқудан жанады.', 'Now any deviation turns red.'),
            L('Сравнивай abs(pitch) с допуском.', 'abs(pitch)-ты рұқсатпен салыстыр.', 'Compare abs(pitch) with a tolerance.'),
            L('3° — это 30 в десятых градуса.', '3° — градустың оннан бірімен 30.', '3° is 30 in tenths of a degree.'),
          ],
          reference: { config: { program: lampProgram(30, 0) } },
          wrong: { config: { program: lampProgram(100, 0) }, why: L('Допуск 10° пропускает склон 8°.', '10° рұқсат 8° еңісті өткізіп жібереді.', 'A 10° tolerance misses the 8° slope.') },
          skill: 'conditions',
        }),
        lab({
          id: 'tol-side',
          mode: 'transfer',
          title: L('Вбок и вниз', 'Бүйірге және төмен', 'Sideways and down'),
          task: L('Проверь лампу на боковом наклоне и спуске.', 'Шамды бүйір еңкеюде және түсуде тексер.', 'Check the lamp on a side tilt and a downhill.'),
          scene: { kind: 'imu', mode: 'program', script: [{ d: 1 }], show: ['pitch', 'roll', 'lamp'] },
          variants: [{ script: [{ d: 1 }, { d: 1, roll: 7 }, { d: 1.5 }, { d: 1, roll: 0 }, { d: 1 }] }, { script: [{ d: 1 }, { d: 1, pitch: -9 }, { d: 1.5 }, { d: 1, pitch: 0 }, { d: 1 }] }],
          variantLabels: [L('Вбок', 'Бүйірге', 'Sideways'), L('Спуск', 'Түсу', 'Downhill')],
          program: { lang: 'python', start: lampProgram(30, 0, false) },
          checks: [metric('lampMatch', { min: 0.95 })],
          hints: [
            L('Программа смотрит только на тангаж.', 'Бағдарлама тек тангажға қарайды.', 'The program looks at pitch only.'),
            L('Боковой наклон — это крен.', 'Бүйір еңкею — бұл крен.', 'A side tilt is roll.'),
            L('Добавь: or abs(roll) > 30.', 'Қос: or abs(roll) > 30.', 'Add: or abs(roll) > 30.'),
          ],
          reference: { config: { program: lampProgram(30, 0) } },
          wrong: { config: { program: lampProgram(30, 0, false) }, why: L('Крен не проверяется — боковой наклон не замечен.', 'Крен тексерілмейді — бүйір еңкею байқалмаған.', 'Roll is not checked — the side tilt is missed.') },
          skill: 'gyro',
        }),
      ],
    },
    // 10
    {
      title: L('Подавить краткий толчок', 'Қысқа түртуді басу', 'Ignore a short push'),
      goal: L('Лампа не мигает от толчков короче 0,3 с, но склон отмечает (верно ≥ 90% времени).', 'Шам 0,3 с-тан қысқа түртулерден жыпылықтамайды, бірақ еңісті белгілейді (уақыттың ≥ 90%-ы дұрыс).', 'The lamp does not flash on pushes under 0.3 s but marks the slope (right ≥ 90% of the time).'),
      summary: L('Новое состояние принимается, только если держится 0,3 с. Цена — опоздание на 0,3 с.', 'Жаңа күй 0,3 с сақталса ғана қабылданады. Бағасы — 0,3 с кешігу.', 'A new state is accepted only if it holds for 0.3 s. The price is a 0.3 s delay.'),
      minutes: 13,
      practice: 17,
      skills: ['gyro', 'python', 'conditions'],
      steps: [
        theory(
          'hold',
          L('Подожди и проверь снова', 'Күтіп, қайта тексер', 'Wait and check again'),
          L(
            'Толчок качает хаб на 6° всего на 0,15 с. Лампа мигает красным — водитель зря пугается.\n\nПриём: увидел наклон → подожди **300 мс** → проверь снова. Если наклон остался — это склон.\n\nЗа это лампа загорается на 0,3 с позже.',
            'Түрту хабты бар болғаны 0,15 с ішінде 6°-қа тербетеді. Шам қызыл жыпылықтайды — жүргізуші бекер қорқады.\n\nТәсіл: еңісті көрдің → **300 мс** күт → қайта тексер. Еңіс қалса — бұл еңіс.\n\nОсы үшін шам 0,3 с кеш жанады.',
            'A push rocks the hub by 6° for only 0.15 s. The lamp flashes red — the driver gets scared for nothing.\n\nTrick: tilt seen → wait **300 ms** → check again. If the tilt remains, it is a slope.\n\nThe price: the lamp turns on 0.3 s later.',
          ),
        ),
        lab({
          id: 'debounce',
          title: L('Без ложных вспышек', 'Жалған жыпылықсыз', 'No false flashes'),
          task: L('Сделай, чтобы два толчка не зажигали красный, а склон зажигал.', 'Екі түрту қызылды жақпайтындай, ал еңіс жағатындай жаса.', 'Make two pushes not turn red, while the slope does.'),
          scene: { kind: 'imu', mode: 'program', script: [{ d: 2.5 }, { d: 0.8, pitch: 9 }, { d: 2 }, { d: 0.8, pitch: 0 }, { d: 1 }], bumps: [{ t: 1, d: 0.15, amp: 7 }, { t: 5, d: 0.2, amp: -6 }], show: ['pitch', 'lamp'] },
          program: { lang: 'python', start: lampProgram(30, 0) },
          checks: [metric('flashes', { eq: 0, fail: L('Толчок зажёг красный.', 'Түрту қызылды жақты.', 'A push turned the lamp red.') }), metric('lampMatch', { min: 0.9 })],
          hints: [
            L('Найди место, где программа меняет лампу.', 'Бағдарлама шамды өзгертетін жерді тап.', 'Find where the program changes the lamp.'),
            L('Перед сменой подожди 300 мс.', 'Ауыстырар алдында 300 мс күт.', 'Wait 300 ms before changing.'),
            L('После паузы проверь tilted() ещё раз.', 'Үзілістен кейін tilted()-ті тағы тексер.', 'After the pause check tilted() again.'),
          ],
          reference: { config: { program: lampProgram(30, 300) } },
          wrong: { config: { program: lampProgram(30, 0) }, why: L('Лампа реагирует мгновенно — каждый толчок мигает.', 'Шам бірден әрекет етеді — әр түрту жыпылықтайды.', 'The lamp reacts at once — every push flashes.') },
          skill: 'conditions',
        }),
        lab({
          id: 'debounce-more',
          mode: 'transfer',
          title: L('Толчки вбок', 'Бүйірге түрту', 'Side pushes'),
          task: L('Теперь толкают вбок и чаще. Программа должна выдержать. Эта версия программы ошибается — найди причину и исправь.', 'Енді бүйірге және жиі түртеді. Бағдарлама шыдауы керек. Бағдарламаның бұл нұсқасы қателеседі — себебін тауып, түзет.', 'Now the pushes are sideways and more often. The program must cope. This version of the program gets it wrong — find why and fix it.'),
          scene: { kind: 'imu', mode: 'program', script: [{ d: 1 }], show: ['roll', 'lamp'] },
          variants: [
            { script: [{ d: 3 }, { d: 0.8, roll: 8 }, { d: 2 }, { d: 0.8, roll: 0 }, { d: 1 }], bumps: [{ t: 0.8, d: 0.15, amp: 6, axis: 'roll' }, { t: 1.6, d: 0.15, amp: -6, axis: 'roll' }, { t: 2.3, d: 0.1, amp: 7, axis: 'roll' }] },
            { script: [{ d: 1.5 }, { d: 0.8, pitch: -8 }, { d: 2.5 }, { d: 0.8, pitch: 0 }, { d: 1 }], bumps: [{ t: 3.5, d: 0.2, amp: 6, axis: 'roll' }, { t: 6, d: 0.15, amp: 6 }] },
          ],
          variantLabels: [L('Серия толчков', 'Түрту сериясы', 'A series of pushes'), L('Толчок на склоне', 'Еңістегі түрту', 'A push on the slope')],
          program: { lang: 'python', start: lampProgram(30, 40) },
          checks: [metric('flashes', { eq: 0 }), metric('lampMatch', { min: 0.9 })],
          hints: [
            L('Сначала запусти без изменений.', 'Алдымен өзгертусіз іске қос.', 'Run it unchanged first.'),
            L('Пауза 300 мс работает и для крена.', '300 мс үзіліс кренге де жарайды.', 'The 300 ms pause works for roll too.'),
            L('Не уменьшай паузу ниже 250 мс.', 'Үзілісті 250 мс-тан азайтпа.', 'Do not cut the pause below 250 ms.'),
          ],
          reference: { config: { program: lampProgram(30, 300) } },
          wrong: { config: { program: lampProgram(30, 40) }, why: L('Пауза 40 мс короче толчка.', '40 мс үзіліс түртуден қысқа.', 'A 40 ms pause is shorter than a push.') },
          skill: 'conditions',
        }),
      ],
    },
    // 11
    {
      title: L('Последовательность наклонов', 'Еңістер реті', 'A sequence of tilts'),
      goal: L('Программа пишет на экране U, D, S, H в том порядке, в каком платформа наклонялась, с опозданием не больше 0,6 с.', 'Бағдарлама экранға U, D, S, H әріптерін платформа еңкейген ретпен, 0,6 с-тан аспайтын кешігумен жазады.', 'The program writes U, D, S, H in the order the platform tilted, at most 0.6 s late.'),
      summary: L('Состояние меняется только при новом наклоне; каждая смена пишется один раз.', 'Күй тек жаңа еңісте өзгереді; әр ауысу бір рет жазылады.', 'The state changes only on a new tilt; each change is written once.'),
      minutes: 14,
      practice: 18,
      skills: ['gyro', 'python', 'conditions'],
      steps: [
        theory(
          'codes',
          L('Буквы склона', 'Еңіс әріптері', 'Slope letters'),
          L(
            'Регистратор пишет коды: **U** — вверх, **D** — вниз, **S** — вбок, **H** — горизонт.\n\nПишем букву только при **смене** состояния, иначе экран мерцает одной буквой сотни раз.\n\nДля Python: `last` хранит прошлое состояние, `if s != last:` — смена.',
            'Тіркеуіш кодтар жазады: **U** — жоғары, **D** — төмен, **S** — бүйірге, **H** — көлденең.\n\nӘріпті тек күй **ауысқанда** жазамыз, әйтпесе экран бір әріппен жүздеген рет жыпылықтайды.\n\nPython үшін: `last` өткен күйді сақтайды, `if s != last:` — ауысу.',
            'The logger writes codes: **U** up, **D** down, **S** side, **H** level.\n\nWrite a letter only on a **change** of state, or the screen flickers one letter hundreds of times.\n\nIn Python: `last` keeps the previous state, `if s != last:` is a change.',
          ),
        ),
        choice(
          'guess',
          L('Платформа: подъём, потом горизонт, потом наклон вбок, потом горизонт. Какие коды?', 'Платформа: көтерілу, сосын көлденең, сосын бүйірге еңкею, сосын көлденең. Қандай кодтар?', 'Platform: climb, then level, then side tilt, then level. Which codes?'),
          [L('U H S H', 'U H S H', 'U H S H'), L('U S', 'U S', 'U S'), L('H U H S H', 'H U H S H', 'H U H S H')],
          0,
          L('Коды пишутся при каждой смене, начиная с первого наклона.', 'Кодтар бірінші еңістен бастап әр ауысқанда жазылады.', 'Codes are written at each change, starting with the first tilt.'),
          'conditions',
        ),
        lab({
          id: 'seq',
          title: L('Подъём, бок, горизонт', 'Көтерілу, бүйір, көлденең', 'Climb, side, level'),
          task: L('Допиши программу, чтобы она узнавала и боковой наклон.', 'Бағдарламаны бүйір еңкеюді де тануы үшін толықтыр.', 'Complete the program so it also recognises a side tilt.'),
          scene: { kind: 'imu', mode: 'program', script: SEQ, show: ['pitch', 'roll'] },
          program: { lang: 'python', start: codeProgram(300, { side: false }) },
          checks: [matchTruth('codes', 'codes', { fail: L('Коды на экране не совпадают с наклонами.', 'Экрандағы кодтар еңістерге сәйкес емес.', 'The codes do not match the tilts.') }), metric('codeLag', { max: 0.6 })],
          hints: [
            L('Сейчас программа не знает буквы S.', 'Қазір бағдарлама S әрпін білмейді.', 'The program does not know the letter S yet.'),
            L('Вбок — это крен (side).', 'Бүйірге — бұл крен (side).', 'Sideways is roll (side).'),
            L("Добавь: if abs(side) > 30: return 'S'.", "Қос: if abs(side) > 30: return 'S'.", "Add: if abs(side) > 30: return 'S'."),
          ],
          reference: { config: { program: codeProgram(300) } },
          wrong: { config: { program: codeProgram(300, { side: false }) }, why: L('Боковой наклон не распознан.', 'Бүйір еңкею танылмаған.', 'The side tilt is not recognised.') },
          skill: 'python',
        }),
        lab({
          id: 'seq2',
          mode: 'transfer',
          title: L('Другая дорога', 'Басқа жол', 'Another road'),
          task: L('Проверь программу на дороге со спуском и толчком. Эта версия программы ошибается — найди причину и исправь.', 'Бағдарламаны түсуі мен түртуі бар жолда тексер. Бағдарламаның бұл нұсқасы қателеседі — себебін тауып, түзет.', 'Check the program on a road with a downhill and a push. This version of the program gets it wrong — find why and fix it.'),
          scene: { kind: 'imu', mode: 'program', script: SEQ2, show: ['pitch', 'roll'] },
          variants: [{}, { bumps: [{ t: 0.5, d: 0.15, amp: 7 }, { t: 8.3, d: 0.15, amp: -7, axis: 'roll' }] }],
          variantLabels: [L('Без толчков', 'Түртусіз', 'No pushes'), L('С толчками', 'Түртулермен', 'With pushes')],
          program: { lang: 'python', start: codeProgram(20) },
          checks: [matchTruth('codes', 'codes'), metric('codeLag', { max: 0.6 })],
          hints: [
            L('Запусти обе дороги.', 'Екі жолды да іске қос.', 'Run both roads.'),
            L('Толчок не должен давать букву.', 'Түрту әріп бермеуі керек.', 'A push must not give a letter.'),
            L('Если толчок пишет букву — проверь паузу 300 мс.', 'Түрту әріп жазса — 300 мс үзілісті тексер.', 'If a push writes a letter, check the 300 ms pause.'),
          ],
          reference: { config: { program: codeProgram(300) } },
          wrong: { config: { program: codeProgram(20) }, why: L('Пауза 20 мс: толчок записан как наклон.', '20 мс үзіліс: түрту еңіс ретінде жазылған.', 'A 20 ms pause: a push is logged as a tilt.') },
          skill: 'gyro',
        }),
      ],
    },
    // 12 — project
    {
      title: L('Проект «Регистратор уклонов»', '«Еңіс тіркеуіші» жобасы', 'Project “Slope logger”'),
      goal: L('Регистратор верно пишет «подъём — бок — горизонт» на двух тележках, где хаб стоит по-разному.', 'Тіркеуіш хабы әртүрлі тұрған екі арбашада «көтерілу — бүйір — көлденең» дұрыс жазады.', 'The logger writes “climb — side — level” right on two carts with the hub mounted differently.'),
      summary: L('Программа сама узнаёт, куда смотрит хаб, по толчку при старте — и читает нужный угол.', 'Бағдарлама хабтың қайда қарайтынын старттағы итерілу арқылы өзі біледі — және керекті бұрышты оқиды.', 'The program finds where the hub faces from the start push — and reads the right angle.'),
      minutes: 15,
      practice: 22,
      skills: ['gyro', 'python', 'calibration'],
      kit: true,
      steps: [
        theory(
          'order',
          L('Заказ склада', 'Қойма тапсырысы', 'The warehouse’s order'),
          L(
            'Регистратор поставят на разные тележки. На одной хаб лежит ровно, на другой — повёрнут на 90°.\n\nПодсказка: при старте тележка **трогается вперёд**. Ось, на которой видно этот разгон, — ось «вперёд». Если толчок виден на Y, хаб повёрнут: подъём читаем в крене.\n\n**Сдача:** коды U, S, H верны на обеих тележках.',
            'Тіркеуішті әртүрлі арбашаларға қояды. Біреуінде хаб тегіс жатыр, екіншісінде — 90°-қа бұрылған.\n\nКеңес: стартта арбаша **алға қозғалады**. Осы үдеу көрінетін ось — «алға» осі. Түрту Y-те көрінсе, хаб бұрылған: көтерілуді кренде оқимыз.\n\n**Тапсыру:** U, S, H кодтары екі арбашада да дұрыс.',
            'The logger goes on different carts. On one the hub lies flat, on another it is turned 90°.\n\nHint: at the start the cart **moves off forward**. The axis that shows this push is “forward”. If the push shows on Y, the hub is turned: read the climb in roll.\n\n**Pass:** codes U, S, H right on both carts.',
          ),
        ),
        lab({
          id: 'logger',
          mode: 'project',
          title: L('Регистратор на двух тележках', 'Екі арбашадағы тіркеуіш', 'The logger on two carts'),
          task: L('Сделай программу, которая работает на обеих тележках без правок.', 'Екі арбашада да түзетусіз жұмыс істейтін бағдарлама жаса.', 'Make one program that works on both carts unchanged.'),
          scene: { kind: 'imu', mode: 'program', script: [...RUNUP, ...SEQ.slice(1)], show: ['ax', 'ay', 'pitch', 'roll'] },
          variants: [{ mount: 'flat' }, { mount: 'turned', slope: 12, side: 7 }],
          variantLabels: [L('Тележка 1', '1-арбаша', 'Cart 1'), L('Тележка 2', '2-арбаша', 'Cart 2')],
          program: { lang: 'python', start: codeProgram(300) },
          checks: [matchTruth('codes', 'codes', { fail: L('Коды не совпадают с наклонами.', 'Кодтар еңістерге сәйкес емес.', 'The codes do not match the tilts.') }), metric('codeLag', { max: 0.6 }), explainCheck(12)],
          explain: {
            prompt: L('Как программа узнаёт, как стоит хаб, и почему чтение одной оси не годится?', 'Бағдарлама хабтың қалай тұрғанын қалай біледі және неге бір осьті оқу жарамайды?', 'How does the program find how the hub is mounted, and why is reading one axis not enough?'),
            rubric: [L('Упомянут разгон при старте', 'Стартта үдеу айтылды', 'Mentions the start push'), L('Сказано, что при повороте хаба подъём виден в другом угле', 'Хаб бұрылғанда көтерілу басқа бұрышта көрінетіні айтылды', 'Says the climb shows in another angle when the hub is turned')],
          },
          hints: [
            L('Сначала узнай, где «вперёд»: сравни ax и ay в начале.', 'Алдымен «алға» қайда екенін біл: басында ax пен ay-ті салыстыр.', 'First find “forward”: compare ax and ay at the start.'),
            L('turned = abs(ay) > abs(ax) после 250 мс.', '250 мс-тан кейін turned = abs(ay) > abs(ax).', 'turned = abs(ay) > abs(ax) after 250 ms.'),
            L('Если turned, поменяй местами pitch и roll.', 'Егер turned болса, pitch пен roll-ды орнымен ауыстыр.', 'If turned, swap pitch and roll.'),
          ],
          reference: { config: { program: codeProgram(300, { runup: true }) }, explain: 'При старте тележка разгоняется вперёд, программа смотрит, на какой оси ускорение больше. Если на Y, хаб повёрнут, и подъём читается в крене, а боковой наклон — в тангаже. Чтение одной оси ломается после перестановки хаба.' },
          wrong: { config: { program: codeProgram(300) }, why: L('Программа всегда читает тангаж и путается на повёрнутом хабе.', 'Бағдарлама әрқашан тангажды оқиды да, бұрылған хабта шатасады.', 'The program always reads pitch and gets lost on the turned hub.') },
          skill: 'gyro',
        }),
        choice(
          'reflect',
          L('Что ещё может сломать регистратор на настоящей тележке?', 'Нақты арбашада тіркеуішті тағы не бұзуы мүмкін?', 'What else could break the logger on a real cart?'),
          [L('хаб закреплён под углом', 'хаб бұрышпен бекітілген', 'the hub fixed at an angle'), L('цвет корпуса', 'корпус түсі', 'the body colour'), L('имя программы', 'бағдарлама аты', 'the program’s name')],
          0,
          L('Наклонное крепление сдвигает ноль — его тоже нужно калибровать.', 'Еңіс бекіту нөлді жылжытады — оны да калибрлеу керек.', 'A tilted mount shifts zero — that needs calibration too.'),
        ),
      ],
    },
  ],
}
