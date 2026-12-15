/** S9 "Python for several devices" — the tasks scene (coroutines sharing a sensor, the screen and the motors). */

import { L, type ModuleSrc, answerIs, choice, explainCheck, lab, metric, noError, numAnswer, theory, truth } from '../lib'

const HEAD = 'from hub import port, light_matrix\nimport motor_pair\nimport distance_sensor\nimport runloop\nimport time\n\nmotor_pair.pair(motor_pair.PAIR_1, port.B, port.C)\n\n'
const P = (body: string) => HEAD + body + '\n'

const READ = 'def read():\n    return distance_sensor.distance(port.D)\n\n'
const READ_LAST = 'last = 9999\n\ndef read():\n    global last\n    d = distance_sensor.distance(port.D)\n    if d >= 0:\n        last = d\n    return last\n\n'
const DECIDE = 'def decide(d):\n    if d >= 0 and d <= 200:\n        return "STOP"\n    return "GO"\n\n'
const DECIDE_NAIVE = 'def decide(d):\n    if d <= 200:\n        return "STOP"\n    return "GO"\n\n'
/** A stop is latched: noise around 200 mm must not flip STOP/GO back and forth. */
const ACT = 'stopped = False\n\ndef act(cmd):\n    global stopped\n    if cmd == "STOP":\n        stopped = True\n    if stopped:\n        motor_pair.stop(motor_pair.PAIR_1)\n    else:\n        motor_pair.move(motor_pair.PAIR_1, 0, velocity=300)\n\n'
const RDA = READ + DECIDE + ACT
const loop = (ms: number, extra = '') => `async def main():\n    while True:\n        act(decide(read()))\n${extra}        await runloop.sleep_ms(${ms})\n\nrunloop.run(main())`

const L1 = P(RDA + loop(50))
const SLOW_LOOP = P(RDA + 'async def main():\n    while True:\n        d = read()\n        light_matrix.write(str(d))\n        act(decide(d))\n        await runloop.sleep_ms(200)\n\nrunloop.run(main())')
const SCHEDULE = P(RDA + 'async def main():\n    i = 0\n    while True:\n        d = read()\n        act(decide(d))\n        if i % 10 == 0:\n            light_matrix.write(str(d))\n        i = i + 1\n        await runloop.sleep_ms(20)\n\nrunloop.run(main())')
const BLINK_BLOCKING = P(RDA + 'async def main():\n    while True:\n        act(decide(read()))\n        light_matrix.write("GO")\n        await runloop.sleep_ms(1000)\n        light_matrix.write("")\n        await runloop.sleep_ms(20)\n\nrunloop.run(main())')
const SCREEN_TASK = (ms: number, what = 'str(read())') => `async def screen():\n    while True:\n        light_matrix.write(${what})\n        await runloop.sleep_ms(${ms})\n\n`
const SAFETY_TASK = (ms = 20) => `async def safety():\n    while True:\n        act(decide(read()))\n        await runloop.sleep_ms(${ms})\n\n`
const BLINK_TASKS = P(RDA + 'async def screen():\n    while True:\n        light_matrix.write("GO")\n        await runloop.sleep_ms(1000)\n        light_matrix.write("")\n        await runloop.sleep_ms(1000)\n\n' + SAFETY_TASK() + 'runloop.run(screen(), safety())')
const SEQ = P(RDA + SCREEN_TASK(100) + SAFETY_TASK() + 'async def main():\n    await screen()\n    await safety()\n\nrunloop.run(main())')
const PAR = P(RDA + SCREEN_TASK(100) + SAFETY_TASK() + 'runloop.run(screen(), safety())')
const RATES = (screenMs: number, safetyMs: number) => P(RDA + SCREEN_TASK(screenMs) + SAFETY_TASK(safetyMs) + 'runloop.run(screen(), safety())')
const ONE_LOOP_FAST = P(RDA + 'async def main():\n    while True:\n        d = read()\n        light_matrix.write(str(d))\n        act(decide(d))\n        await runloop.sleep_ms(20)\n\nrunloop.run(main())')
const GLITCH = (keep: 'naive' | 'ignore' | 'last') =>
  P(
    (keep === 'last' ? READ_LAST + DECIDE : keep === 'ignore' ? READ + DECIDE : READ + DECIDE_NAIVE) + ACT + loop(20),
  )
const TWO_OWNERS = P(
  READ + DECIDE + 'async def drive():\n    while True:\n        motor_pair.move(motor_pair.PAIR_1, 0, velocity=300)\n        await runloop.sleep_ms(50)\n\nasync def safety():\n    while True:\n        if decide(read()) == "STOP":\n            motor_pair.stop(motor_pair.PAIR_1)\n        await runloop.sleep_ms(20)\n\nrunloop.run(drive(), safety())',
)
const ONE_OWNER = P(
  READ + DECIDE + 'stop_req = False\n\nasync def drive():\n    while True:\n        if stop_req:\n            motor_pair.stop(motor_pair.PAIR_1)\n        else:\n            motor_pair.move(motor_pair.PAIR_1, 0, velocity=300)\n        await runloop.sleep_ms(20)\n\nasync def safety():\n    global stop_req\n    while True:\n        if decide(read()) == "STOP":\n            stop_req = True\n        await runloop.sleep_ms(20)\n\nrunloop.run(drive(), safety())',
)
const MANEUVER = (direct: boolean) =>
  P(
    READ + DECIDE + 'stop_req = False\n\nasync def drive():\n    while not stop_req:\n        light_matrix.write("RUN")\n        await motor_pair.move_for_time(motor_pair.PAIR_1, 3000, 0, velocity=300)\n\nasync def safety():\n    global stop_req\n    while True:\n        if decide(read()) == "STOP":\n            stop_req = True\n' +
      (direct ? '            # стоп важнее всего: глушим моторы сразу\n            motor_pair.stop(motor_pair.PAIR_1)\n' : '') +
      '        await runloop.sleep_ms(20)\n\nrunloop.run(drive(), safety())',
  )
const TIMEOUT = (guard: boolean) =>
  P(
    'last = 9999\nlast_ok = 0\n\ndef read():\n    global last, last_ok\n    d = distance_sensor.distance(port.D)\n    if d >= 0:\n        last = d\n        last_ok = time.ticks_ms()\n    return last\n\n' +
      DECIDE +
      ACT +
      'async def main():\n    while True:\n        d = read()\n' +
      (guard ? '        if time.ticks_diff(time.ticks_ms(), last_ok) > 300:\n            motor_pair.stop(motor_pair.PAIR_1)\n            light_matrix.write("ERR")\n            return\n' : '') +
      '        act(decide(d))\n        await runloop.sleep_ms(20)\n\nrunloop.run(main())',
  )
const TESTS = (fixed: boolean, withTests: boolean) =>
  P(
    READ +
      (fixed ? DECIDE : 'def decide(d):\n    if d >= 0 and d < 200:\n        return "STOP"\n    return "GO"\n\n') +
      ACT +
      (withTests ? '# тесты на границах\nassert decide(200) == "STOP"\nassert decide(201) == "GO"\nassert decide(0) == "STOP"\nassert decide(-1) == "GO"\n\n' : '') +
      loop(20),
  )
const DISPATCH = (good: boolean) =>
  good
    ? P(READ_LAST + DECIDE + 'stop_req = False\n\nasync def screen():\n    while True:\n        light_matrix.write(str(last))\n        await runloop.sleep_ms(200)\n\nasync def safety():\n    global stop_req\n    while True:\n        if decide(read()) == "STOP" and not stop_req:\n            stop_req = True\n            motor_pair.stop(motor_pair.PAIR_1)\n            print("stop", time.ticks_ms())\n        await runloop.sleep_ms(20)\n\nasync def drive():\n    while not stop_req:\n        motor_pair.move(motor_pair.PAIR_1, 0, velocity=300)\n        await runloop.sleep_ms(50)\n\nrunloop.run(screen(), safety(), drive())')
    : P(READ_LAST + DECIDE + ACT + 'async def main():\n    while True:\n        act(decide(read()))\n        light_matrix.write(str(last))\n        await runloop.sleep_ms(500)\n\nrunloop.run(main())')

const sc = (extra: Record<string, unknown> = {}) => ({ kind: 'tasks', obstacle: { x: 900 }, duration: 7, ...extra })
const MS = 'ms'

export const S9: ModuleSrc = {
  code: 'S9',
  family: 'spike',
  track: 'spike-lab-s9',
  icon: 'Workflow',
  color: 'var(--blk-control)',
  title: L('Python для нескольких устройств', 'Бірнеше құрылғыға арналған Python', 'Python for several devices'),
  description: L(
    'Чтение, решение, действие; расписание задач, блокирующее и совместное ожидание, две задачи в runloop; частоты опроса, последнее верное измерение, один хозяин мотора, приоритет остановки; тайм-аут, воспроизведение записи, тесты на границах. Робот-диспетчер.',
    'Оқу, шешім, әрекет; тапсырмалар кестесі, бұғаттайтын және бірлескен күту, runloop-тағы екі тапсырма; сұрау жиілігі, соңғы дұрыс өлшем, моторға бір ие, тоқтау басымдығы; тайм-аут, жазбаны қайта ойнату, шекаралардағы тесттер. Робот-диспетчер.',
    'Read, decide, act; a task schedule, blocking vs cooperative waiting, two tasks in runloop; polling rates, the last valid reading, one motor owner, stop priority; a timeout, replaying a recording, boundary tests. The dispatcher robot.',
  ),
  prerequisites: ['spike-lab-s4'],
  units: [L('Исследование', 'Зерттеу', 'Explore'), L('Эксперимент', 'Тәжірибе', 'Experiment'), L('Применение', 'Қолдану', 'Apply')],
  sim: 'tasks: робот на прямой с датчиком расстояния (D) и парой моторов (B+C), препятствие по сценарию, сбои −1, потеря датчика, стенд с записанными показаниями; временная диаграмма действий каждой корутины (чтение, экран, команда мотору); задержка остановки от обнаружения ≤ 200 мм, наибольшие паузы опроса и экрана в движении, конфликты владельцев мотора, ложные остановки и перезапуски',
  project: { pass: 'Экран обновляется во время движения (пауза ≤ 300 мс), остановка в пределах 60 мс после обнаружения препятствия, без столкновения; задержка измерена по журналу', catch: 'Цикл с ожиданием 500 мс: экран обновляется, но остановка опаздывает на сотни миллисекунд' },
  lessons: [
    // 1
    {
      title: L('Разделить чтение, решение и действие', 'Оқуды, шешімді және әрекетті бөлу', 'Split reading, deciding and acting'),
      goal: L('По диаграмме задач назвать частоту опроса датчика (±1,5 раза/с).', 'Тапсырмалар диаграммасы бойынша датчикті сұрау жиілігін атау (±1,5 рет/с).', 'From the task diagram name the sensor polling rate (±1.5 per s).'),
      summary: L('read() → decide(d) → act(cmd): каждую часть можно проверить отдельно.', 'read() → decide(d) → act(cmd): әр бөлікті бөлек тексеруге болады.', 'read() → decide(d) → act(cmd): each part can be tested on its own.'),
      minutes: 12,
      practice: 14,
      skills: ['python', 'functions'],
      steps: [
        theory('rda', L('Три шага', 'Үш қадам', 'Three steps'), L(
          'Диспетчер склада работает так: **посмотреть** → **решить** → **сделать**. Программа робота — так же.\n\n`read()` читает датчик, `decide(d)` возвращает "STOP" или "GO", `act(cmd)` командует моторам.\n\nЧастота опроса: f = 1 / T. Пример: пауза 50 мс → 1 / 0,05 с = 20 раз в секунду.',
          'Қойма диспетчері былай жұмыс істейді: **қарау** → **шешу** → **істеу**. Робот бағдарламасы да солай.\n\n`read()` датчикті оқиды, `decide(d)` "STOP" не "GO" қайтарады, `act(cmd)` моторларды басқарады.\n\nСұрау жиілігі: f = 1 / T. Мысал: үзіліс 50 мс → 1 / 0,05 с = секундына 20 рет.',
          'A warehouse dispatcher works like this: **look** → **decide** → **do**. So does a robot program.\n\n`read()` reads the sensor, `decide(d)` returns "STOP" or "GO", `act(cmd)` commands the motors.\n\nPolling rate: f = 1 / T. Example: a 50 ms pause → 1 / 0.05 s = 20 times a second.',
        )),
        choice('predict', L('Прогноз: пауза в цикле 100 мс. Сколько чтений в секунду?', 'Болжам: циклдегі үзіліс 100 мс. Секундына неше оқу?', 'Prediction: a 100 ms pause in the loop. Reads per second?'), [L('10', '10', '10'), L('100', '100', '100'), L('1', '1', '1')], 0, L('1 / 0,1 с = 10.', '1 / 0,1 с = 10.', '1 / 0.1 s = 10.'), 'python'),
        lab({
          id: 'rate',
          mode: 'explore',
          title: L('Сколько раз смотрим', 'Неше рет қараймыз', 'How often we look'),
          task: L('Запусти и посмотри диаграмму задач. Сколько раз в секунду читается датчик?', 'Іске қосып, тапсырмалар диаграммасына қара. Датчик секундына неше рет оқылады?', 'Run it and look at the task diagram. How many times a second is the sensor read?'),
          scene: sc(),
          program: { lang: 'python', start: L1 },
          answers: [numAnswer('f', L('Чтений в секунду', 'Секундтағы оқу', 'Reads per second'))],
          checks: [answerIs('f', 'readHz', { tol: 1.5 })],
          hints: [L('Найди паузу в цикле.', 'Циклдегі үзілісті тап.', 'Find the pause in the loop.'), L('f = 1 / T.', 'f = 1 / T.', 'f = 1 / T.'), L('50 мс → 20.', '50 мс → 20.', '50 ms → 20.')],
          reference: { answers: { f: truth('readHz') } },
          wrong: { answers: { f: 50 }, why: L('Записана пауза в мс, а не частота.', 'Жиілік емес, мс-тегі үзіліс жазылған.', 'The pause in ms was written, not the rate.') },
          skill: 'python',
        }),
        lab({
          id: 'delay',
          mode: 'transfer',
          title: L('Задержка решения', 'Шешім кешігуі', 'Decision delay'),
          task: L('Препятствие стоит ближе или дальше. Через сколько мс после обнаружения пришла команда стоп?', 'Кедергі жақын не алыс тұр. Табылғаннан кейін неше мс-тен соң тоқта командасы келді?', 'The obstacle is nearer or farther. How many ms after detection did the stop come?'),
          scene: sc(),
          variants: [{ obstacle: { x: 700 } }, { obstacle: { x: 1000 } }],
          variantLabels: [L('Ближе', 'Жақын', 'Nearer'), L('Дальше', 'Алыс', 'Farther')],
          program: { lang: 'python', start: L1 },
          answers: [numAnswer('ms', L('Задержка', 'Кешігу', 'Delay'), MS)],
          checks: [answerIs('ms', 'stopDelay', { tol: 30 })],
          hints: [L('На диаграмме: «обнаружено» и «стоп».', 'Диаграммада: «табылды» және «тоқта».', 'On the diagram: “detected” and “stop”.'), L('Вычти время.', 'Уақытты шегер.', 'Subtract the times.'), L('Не больше паузы цикла.', 'Цикл үзілісінен аспайды.', 'No more than the loop pause.')],
          reference: { answers: { ms: truth('stopDelay') } },
          wrong: { answers: { ms: 500 }, answersV: { 1: { ms: 500 } }, why: L('Задержка не может быть больше паузы 50 мс.', 'Кешігу 50 мс үзілістен көп болмайды.', 'The delay cannot exceed the 50 ms pause.') },
          skill: 'python',
        }),
      ],
    },
    // 2
    {
      title: L('Составить расписание задач', 'Тапсырмалар кестесін құру', 'Make a task schedule'),
      goal: L('Датчик читается каждые ~20 мс, экран обновляется каждые ≤ 250 мс.', 'Датчик ~20 мс сайын оқылады, экран ≤ 250 мс сайын жаңарады.', 'The sensor is read every ~20 ms and the screen updated every ≤ 250 ms.'),
      summary: L('Один цикл 20 мс и счётчик: каждый 10-й шаг — экран.', 'Бір 20 мс цикл және санағыш: әр 10-шы қадам — экран.', 'One 20 ms loop and a counter: every 10th step updates the screen.'),
      minutes: 12,
      practice: 15,
      skills: ['python', 'loops'],
      steps: [
        theory('schedule', L('Расписание', 'Кесте', 'A schedule'), L(
          'Задачам нужна разная частота: датчик — часто (безопасность), экран — реже (человеку хватит 5 раз в секунду).\n\nБазовый тик 20 мс, экран — каждые N тиков: **N = 200 / 20 = 10**.\n\nПроверка: `if i % 10 == 0:` — остаток от деления на 10 равен нулю.',
          'Тапсырмаларға әртүрлі жиілік керек: датчик — жиі (қауіпсіздік), экран — сирек (адамға секундына 5 рет жетеді).\n\nНегізгі тик 20 мс, экран — әр N тик сайын: **N = 200 / 20 = 10**.\n\nТексеру: `if i % 10 == 0:` — 10-ға бөлгендегі қалдық нөл.',
          'Tasks need different rates: the sensor often (safety), the screen less (5 times a second is enough for a person).\n\nBase tick 20 ms, the screen every N ticks: **N = 200 / 20 = 10**.\n\nCheck: `if i % 10 == 0:` — the remainder after dividing by 10 is zero.',
        )),
        choice('predict', L('Прогноз: всё в цикле с паузой 200 мс. Что пострадает?', 'Болжам: бәрі 200 мс үзілісті циклде. Не зардап шегеді?', 'Prediction: everything in a loop with a 200 ms pause. What suffers?'), [L('реакция на препятствие', 'кедергіге реакция', 'reaction to the obstacle'), L('экран', 'экран', 'the screen'), L('ничего', 'ештеңе', 'nothing')], 0, L('Датчик читается лишь 5 раз в секунду.', 'Датчик секундына тек 5 рет оқылады.', 'The sensor is read only 5 times a second.'), 'loops'),
        lab({
          id: 'sched',
          title: L('Часто и редко', 'Жиі және сирек', 'Often and seldom'),
          task: L('Сейчас всё делается раз в 200 мс. Сделай опрос датчика каждые 20 мс, а экран — каждые 200 мс.', 'Қазір бәрі 200 мс сайын. Датчикті 20 мс, экранды 200 мс сайын жаңарт.', 'Now everything runs every 200 ms. Poll the sensor every 20 ms and update the screen every 200 ms.'),
          scene: sc(),
          program: { lang: 'python', start: SLOW_LOOP },
          checks: [metric('readGap', { max: 30, fail: L('Датчик читается слишком редко.', 'Датчик тым сирек оқылады.', 'The sensor is read too seldom.') }), metric('screenGap', { max: 250, fail: L('Экран обновляется реже 250 мс.', 'Экран 250 мс-тен сирек жаңарады.', 'The screen updates less often than 250 ms.') }), metric('writes', { max: 60, fail: L('Экран обновляется слишком часто.', 'Экран тым жиі жаңарады.', 'The screen updates too often.') })],
          hints: [L('Пауза 20 мс.', '20 мс үзіліс.', 'A 20 ms pause.'), L('Счётчик i.', 'i санағышы.', 'A counter i.'), L('if i % 10 == 0: экран.', 'if i % 10 == 0: экран.', 'if i % 10 == 0: the screen.')],
          reference: { config: { program: SCHEDULE } },
          wrong: { config: { program: SLOW_LOOP }, why: L('Опрос раз в 200 мс.', '200 мс сайын сұрау.', 'Polling every 200 ms.') },
          skill: 'loops',
        }),
        lab({
          id: 'sched2',
          mode: 'transfer',
          title: L('Препятствие внезапно', 'Кедергі кенеттен', 'A sudden obstacle'),
          task: L('Препятствие появляется перед роботом в разное время.', 'Кедергі роботтың алдында әр уақытта пайда болады.', 'The obstacle appears in front of the robot at different times.'),
          scene: sc(),
          variants: [{ obstacle: { x: 600, t: 2.5 } }, { obstacle: { x: 1000, t: 5 } }],
          variantLabels: [L('Раньше', 'Ертерек', 'Earlier'), L('Позже', 'Кешірек', 'Later')],
          program: { lang: 'python', start: SLOW_LOOP },
          checks: [metric('readGap', { max: 30 }), metric('screenGap', { max: 250 }), metric('crashed', { eq: false })],
          hints: [L('Расписание то же.', 'Кесте сол.', 'The same schedule.'), L('20 мс и каждый 10-й.', '20 мс және әр 10-шы.', '20 ms and every 10th.'), L('Проверь оба.', 'Екеуін де тексер.', 'Check both.')],
          reference: { config: { program: SCHEDULE } },
          wrong: { config: { program: SLOW_LOOP }, why: L('Редкий опрос.', 'Сирек сұрау.', 'Polling too seldom.') },
          skill: 'loops',
        }),
      ],
    },
    // 3
    {
      title: L('Сравнить блокирующее и совместное ожидание', 'Бұғаттайтын және бірлескен күтуді салыстыру', 'Blocking vs cooperative waiting'),
      goal: L('Экран мигает раз в секунду, а остановка случается не позже 60 мс после обнаружения.', 'Экран секундына бір рет жыпылықтайды, ал тоқтау табылғаннан кейін 60 мс ішінде болады.', 'The screen blinks once a second while the stop comes within 60 ms of detection.'),
      summary: L('Длинный sleep в общей задаче «замораживает» всё. Медленное — в отдельную задачу.', 'Ортақ тапсырмадағы ұзын sleep бәрін «қатырады». Баяуды — бөлек тапсырмаға.', 'A long sleep in a shared task freezes everything. Put slow work in its own task.'),
      minutes: 13,
      practice: 15,
      skills: ['python', 'control'],
      steps: [
        theory('wait', L('Пока ждём — не смотрим', 'Күткенде — қарамаймыз', 'While waiting we do not look'), L(
          '`await runloop.sleep_ms(1000)` в цикле безопасности: целую секунду датчик никто не читает.\n\nЗа это время робот проедет: s = v · t = 147 мм/с · 1 с = **147 мм**.\n\nСовместное ожидание: мигание — в своей задаче `screen()`, безопасность — в `safety()` с паузой 20 мс.',
          'Қауіпсіздік циклінде `await runloop.sleep_ms(1000)`: бір секунд бойы датчикті ешкім оқымайды.\n\nОсы уақытта робот жүреді: s = v · t = 147 мм/с · 1 с = **147 мм**.\n\nБірлескен күту: жыпылықтау — өз `screen()` тапсырмасында, қауіпсіздік — 20 мс үзілісті `safety()`-де.',
          '`await runloop.sleep_ms(1000)` in the safety loop: for a whole second nobody reads the sensor.\n\nMeanwhile the robot travels s = v · t = 147 mm/s · 1 s = **147 mm**.\n\nCooperative waiting: blinking in its own `screen()` task, safety in `safety()` with a 20 ms pause.',
        )),
        choice('predict', L('Прогноз: мигание через sleep 1000 мс в том же цикле. Задержка стопа…', 'Болжам: сол циклде sleep 1000 мс арқылы жыпылықтау. Тоқтау кешігуі…', 'Prediction: blinking with sleep 1000 ms in the same loop. The stop delay…'), [L('до 1 с', '1 с-қа дейін', 'up to 1 s'), L('20 мс', '20 мс', '20 ms'), L('0', '0', '0')], 0, L('Цикл спит целую секунду.', 'Цикл бір секунд ұйықтайды.', 'The loop sleeps a whole second.'), 'control'),
        lab({
          id: 'blink',
          title: L('Мигай и следи', 'Жыпылықта және бақыла', 'Blink and watch'),
          task: L('Мигание блокирует опрос. Разнеси мигание и безопасность по двум задачам.', 'Жыпылықтау сұрауды бұғаттайды. Жыпылықтау мен қауіпсіздікті екі тапсырмаға бөл.', 'Blinking blocks polling. Split blinking and safety into two tasks.'),
          scene: sc(),
          program: { lang: 'python', start: BLINK_BLOCKING },
          checks: [metric('stopDelay', { max: 60, fail: L('Остановка опоздала.', 'Тоқтау кешікті.', 'The stop was late.') }), metric('readGap', { max: 30 }), metric('crashed', { eq: false })],
          hints: [L('Две функции async def.', 'Екі async def функциясы.', 'Two async def functions.'), L('runloop.run(screen(), safety()).', 'runloop.run(screen(), safety()).', 'runloop.run(screen(), safety()).'), L('В safety — пауза 20 мс.', 'safety-де — 20 мс үзіліс.', '20 ms pause in safety.')],
          reference: { config: { program: BLINK_TASKS } },
          wrong: { config: { program: BLINK_BLOCKING }, why: L('Секунда сна в цикле безопасности.', 'Қауіпсіздік циклінде бір секунд ұйқы.', 'A second of sleep in the safety loop.') },
          skill: 'control',
        }),
        lab({
          id: 'blink2',
          mode: 'transfer',
          title: L('Неудачный момент', 'Сәтсіз сәт', 'Bad timing'),
          task: L('Препятствие появляется в разные моменты мигания.', 'Кедергі жыпылықтаудың әр сәтінде пайда болады.', 'The obstacle appears at different moments of the blink.'),
          scene: sc(),
          variants: [{ obstacle: { x: 700, t: 3.1 } }, { obstacle: { x: 800, t: 3.9 } }],
          variantLabels: [L('Момент 1', '1-сәт', 'Moment 1'), L('Момент 2', '2-сәт', 'Moment 2')],
          program: { lang: 'python', start: BLINK_BLOCKING },
          checks: [metric('stopDelay', { max: 60 }), metric('crashed', { eq: false })],
          hints: [L('С двумя задачами момент не важен.', 'Екі тапсырмамен сәт маңызды емес.', 'With two tasks the moment does not matter.'), L('Безопасность смотрит каждые 20 мс.', 'Қауіпсіздік әр 20 мс қарайды.', 'Safety looks every 20 ms.'), L('Проверь оба.', 'Екеуін де тексер.', 'Check both.')],
          reference: { config: { program: BLINK_TASKS } },
          wrong: { config: { program: BLINK_BLOCKING }, why: L('Блокирующее ожидание пропускает препятствие.', 'Бұғаттайтын күту кедергіні жібереді.', 'The blocking wait misses the obstacle.') },
          skill: 'control',
        }),
      ],
    },
    // 4 — mini-test
    {
      title: L('Запустить две задачи через runloop', 'runloop арқылы екі тапсырманы іске қосу', 'Run two tasks with runloop'),
      goal: L('Во время езды экран показывает расстояние (≥ 20 обновлений), остановка ≤ 60 мс.', 'Жүру кезінде экран қашықтықты көрсетеді (≥ 20 жаңарту), тоқтау ≤ 60 мс.', 'While driving the screen shows the distance (≥ 20 updates), stop ≤ 60 ms.'),
      summary: L('await screen(); await safety() — по очереди (вторая не начнётся). runloop.run(screen(), safety()) — вместе.', 'await screen(); await safety() — кезекпен (екіншісі басталмайды). runloop.run(screen(), safety()) — бірге.', 'await screen(); await safety() run in turn (the second never starts). runloop.run(screen(), safety()) runs them together.'),
      minutes: 12,
      practice: 15,
      skills: ['python', 'functions'],
      steps: [
        theory('together', L('Вместе, а не по очереди', 'Кезекпен емес, бірге', 'Together, not in turn'), L(
          '`await screen()` ждёт, пока screen() закончится. Но там вечный цикл — до safety() дело не дойдёт.\n\n`runloop.run(screen(), safety())` запускает обе: каждая работает до своего `await`, потом уступает другой.\n\nЭто кооперативная многозадачность: задачи **сами** отдают ход на `await`.',
          '`await screen()` screen() аяқталғанша күтеді. Бірақ онда мәңгі цикл — safety()-ге кезек келмейді.\n\n`runloop.run(screen(), safety())` екеуін де қосады: әрқайсысы өз `await`-іне дейін жұмыс істеп, сосын екіншісіне жол береді.\n\nБұл кооперативті көптапсырмалық: тапсырмалар `await`-те кезекті **өздері** береді.',
          '`await screen()` waits until screen() finishes. But it is an endless loop — safety() never gets a turn.\n\n`runloop.run(screen(), safety())` starts both: each runs until its `await`, then yields to the other.\n\nThis is cooperative multitasking: tasks give up the turn **themselves** at `await`.',
        )),
        lab({
          id: 'two',
          title: L('Экран и безопасность', 'Экран және қауіпсіздік', 'Screen and safety'),
          task: L('Задачи запускаются по очереди, и робот даже не трогается. Запусти их вместе.', 'Тапсырмалар кезекпен қосылады, робот тіпті қозғалмайды. Оларды бірге қос.', 'The tasks run in turn and the robot never starts. Run them together.'),
          scene: sc(),
          program: { lang: 'python', start: SEQ },
          checks: [metric('writesMoving', { min: 20, fail: L('Экран не обновлялся во время езды.', 'Жүру кезінде экран жаңармады.', 'The screen did not update while driving.') }), metric('stopDelay', { min: 0, max: 60 }), metric('crashed', { eq: false })],
          hints: [L('main() ждёт screen() вечно.', 'main() screen()-ді мәңгі күтеді.', 'main() waits for screen() forever.'), L('Убери main().', 'main()-ді алып таста.', 'Remove main().'), L('runloop.run(screen(), safety()).', 'runloop.run(screen(), safety()).', 'runloop.run(screen(), safety()).')],
          reference: { config: { program: PAR } },
          wrong: { config: { program: SEQ }, why: L('Вторая задача не стартует.', 'Екінші тапсырма басталмайды.', 'The second task never starts.') },
          skill: 'functions',
        }),
        lab({
          id: 'two2',
          mode: 'transfer',
          title: L('Близко и далеко', 'Жақын және алыс', 'Near and far'),
          task: L('Те же задачи для разных препятствий.', 'Әртүрлі кедергілерге сол тапсырмалар.', 'The same tasks for different obstacles.'),
          scene: sc(),
          variants: [{ obstacle: { x: 750 } }, { obstacle: { x: 1100 } }],
          variantLabels: [L('Близко', 'Жақын', 'Near'), L('Далеко', 'Алыс', 'Far')],
          program: { lang: 'python', start: SEQ },
          checks: [metric('writesMoving', { min: 20 }), metric('stopDelay', { min: 0, max: 60 }), metric('crashed', { eq: false })],
          hints: [L('Задачи вместе.', 'Тапсырмалар бірге.', 'Tasks together.'), L('runloop.run(…, …).', 'runloop.run(…, …).', 'runloop.run(…, …).'), L('Проверь оба.', 'Екеуін де тексер.', 'Check both.')],
          reference: { config: { program: PAR } },
          wrong: { config: { program: SEQ }, why: L('Задачи по очереди.', 'Тапсырмалар кезекпен.', 'Tasks in turn.') },
          skill: 'functions',
        }),
        choice('mini-test', L('Мини-тест: что делает await внутри задачи?', 'Шағын тест: тапсырма ішіндегі await не істейді?', 'Mini-test: what does await do inside a task?'), [L('уступает ход другим задачам', 'басқа тапсырмаларға кезек береді', 'gives the turn to other tasks'), L('останавливает программу', 'бағдарламаны тоқтатады', 'stops the program'), L('ускоряет задачу', 'тапсырманы жылдамдатады', 'speeds the task up')], 0, L('Пока задача ждёт, работают другие.', 'Тапсырма күткенде, басқалары жұмыс істейді.', 'While a task waits, others run.'), 'python'),
      ],
    },
    // 5
    {
      title: L('Развести частоты опроса', 'Сұрау жиілігін бөлу', 'Separate the polling rates'),
      goal: L('Датчик — каждые ≤ 30 мс, экран — не больше 40 обновлений за опыт.', 'Датчик — ≤ 30 мс сайын, экран — тәжірибеде 40-тан аспайтын жаңарту.', 'Sensor every ≤ 30 ms, screen at most 40 updates per run.'),
      summary: L('У каждой задачи — своя пауза: безопасность 20 мс, экран 250 мс.', 'Әр тапсырманың өз үзілісі: қауіпсіздік 20 мс, экран 250 мс.', 'Each task has its own pause: safety 20 ms, screen 250 ms.'),
      minutes: 12,
      practice: 14,
      skills: ['python', 'loops'],
      steps: [
        theory('rates-rule', L('Своя частота', 'Өз жиілігі', 'Its own rate'), L(
          'Экран 50 раз в секунду — пустая трата: глаз не успеет прочитать, а хаб тратит время.\n\nЧисло обновлений за опыт: **n = t / T**. Пример: 7 с и 250 мс → 7 / 0,25 = 28 раз.\n\nДатчик же должен быть частым: 20 мс → 350 раз за те же 7 с.',
          'Экранды секундына 50 рет жаңарту — бос шығын: көз оқып үлгермейді, хаб уақыт жұмсайды.\n\nТәжірибедегі жаңарту саны: **n = t / T**. Мысал: 7 с және 250 мс → 7 / 0,25 = 28 рет.\n\nАл датчик жиі болуы керек: 20 мс → сол 7 с-та 350 рет.',
          'Updating the screen 50 times a second is waste: the eye cannot read it and the hub spends time.\n\nUpdates per run: **n = t / T**. Example: 7 s and 250 ms → 7 / 0.25 = 28 times.\n\nThe sensor must stay frequent: 20 ms → 350 times in the same 7 s.',
        )),
        choice('predict', L('Прогноз: экран каждые 20 мс, опыт 7 с. Обновлений?', 'Болжам: экран әр 20 мс, тәжірибе 7 с. Жаңартулар?', 'Prediction: screen every 20 ms, a 7 s run. Updates?'), [L('≈ 350', '≈ 350', '≈ 350'), L('≈ 28', '≈ 28', '≈ 28'), L('7', '7', '7')], 0, L('7 / 0,02 = 350.', '7 / 0,02 = 350.', '7 / 0.02 = 350.'), 'loops'),
        lab({
          id: 'rates',
          title: L('Две частоты', 'Екі жиілік', 'Two rates'),
          task: L('Сейчас всё в одном цикле 20 мс. Разнеси: датчик — 20 мс, экран — 250 мс.', 'Қазір бәрі бір 20 мс циклде. Бөл: датчик — 20 мс, экран — 250 мс.', 'Now all is in one 20 ms loop. Split it: sensor 20 ms, screen 250 ms.'),
          scene: sc(),
          program: { lang: 'python', start: ONE_LOOP_FAST },
          checks: [metric('writes', { max: 40, fail: L('Экран обновляется слишком часто.', 'Экран тым жиі жаңарады.', 'The screen updates too often.') }), metric('readGap', { max: 30, fail: L('Датчик читается слишком редко.', 'Датчик тым сирек оқылады.', 'The sensor is read too seldom.') })],
          hints: [L('Две задачи.', 'Екі тапсырма.', 'Two tasks.'), L('screen() со своей паузой.', 'Өз үзілісі бар screen().', 'screen() with its own pause.'), L('250 и 20.', '250 және 20.', '250 and 20.')],
          reference: { config: { program: RATES(250, 20) } },
          wrong: { config: { program: RATES(250, 250) }, why: L('Безопасность тоже стала редкой.', 'Қауіпсіздік те сирек болды.', 'Safety became slow too.') },
          skill: 'loops',
        }),
        lab({
          id: 'rates2',
          mode: 'transfer',
          title: L('Длинный путь', 'Ұзын жол', 'A long path'),
          task: L('Препятствие дальше — опыт дольше.', 'Кедергі алыс — тәжірибе ұзағырақ.', 'A farther obstacle — a longer run.'),
          scene: sc({ duration: 9 }),
          variants: [{ obstacle: { x: 900 } }, { obstacle: { x: 1200 } }],
          variantLabels: [L('900 мм', '900 мм', '900 mm'), L('1200 мм', '1200 мм', '1200 mm')],
          program: { lang: 'python', start: ONE_LOOP_FAST },
          checks: [metric('writes', { max: 40 }), metric('readGap', { max: 30 })],
          hints: [L('9 с / 0,25 = 36.', '9 с / 0,25 = 36.', '9 s / 0.25 = 36.'), L('Помещается в 40.', '40-қа сыяды.', 'Fits within 40.'), L('Проверь оба.', 'Екеуін де тексер.', 'Check both.')],
          reference: { config: { program: RATES(250, 20) } },
          wrong: { config: { program: ONE_LOOP_FAST }, why: L('Экран 450 раз.', 'Экран 450 рет.', 'The screen 450 times.') },
          skill: 'loops',
        }),
      ],
    },
    // 6
    {
      title: L('Хранить последнее корректное измерение', 'Соңғы дұрыс өлшемді сақтау', 'Keep the last valid reading'),
      goal: L('Сбои датчика (−1) не вызывают ложных остановок и перезапусков; стоп у препятствия ≤ 60 мс.', 'Датчик ақаулары (−1) жалған тоқтау мен қайта қосуға әкелмейді; кедергіде тоқтау ≤ 60 мс.', 'Sensor glitches (−1) cause no false stops or restarts; stop at the obstacle ≤ 60 ms.'),
      summary: L('−1 — «не знаю», а не «близко» и не «далеко». Используем последнее верное значение.', '−1 — «білмеймін», «жақын» да, «алыс» та емес. Соңғы дұрыс мәнді қолданамыз.', '−1 means “don’t know”, not “near” and not “far”. Use the last valid value.'),
      minutes: 13,
      practice: 15,
      skills: ['python', 'sensor-distance'],
      steps: [
        theory('glitch-rule', L('Минус один', 'Минус бір', 'Minus one'), L(
          'Датчик расстояния возвращает **−1**, если эха нет. Если проверять `d <= 200`, то −1 ≤ 200 — робот встанет посреди пустого зала.\n\nЕсли −1 считать «далеко», то сбой у самого препятствия скажет «GO» в опасный момент.\n\nПравило: `if d >= 0: last = d` и решать по `last`.',
          'Қашықтық датчигі жаңғырық болмаса **−1** қайтарады. `d <= 200` тексерсек, −1 ≤ 200 — робот бос залдың ортасында тоқтайды.\n\nЕгер −1-ді «алыс» деп санасақ, кедергінің дәл жанындағы ақау қауіпті сәтте «GO» дейді.\n\nЕреже: `if d >= 0: last = d` және `last` бойынша шешу.',
          'The distance sensor returns **−1** when there is no echo. Checking `d <= 200`, −1 ≤ 200 — the robot halts in an empty hall.\n\nIf −1 is taken as “far”, a glitch right at the obstacle says “GO” at the worst moment.\n\nRule: `if d >= 0: last = d` and decide on `last`.',
        )),
        choice('predict', L('Прогноз: decide(−1) с проверкой d <= 200 вернёт…', 'Болжам: d <= 200 тексерісімен decide(−1) қайтарады…', 'Prediction: decide(−1) with d <= 200 returns…'), [L('"STOP"', '"STOP"', '"STOP"'), L('"GO"', '"GO"', '"GO"'), L('ошибку', 'қате', 'an error')], 0, L('−1 меньше 200.', '−1 200-ден кіші.', '−1 is less than 200.'), 'python'),
        lab({
          id: 'glitch',
          title: L('Сбои', 'Ақаулар', 'Glitches'),
          task: L('Датчик иногда отдаёт −1. Добавь хранение последнего верного значения.', 'Датчик кейде −1 береді. Соңғы дұрыс мәнді сақтауды қос.', 'The sensor sometimes returns −1. Add keeping the last valid value.'),
          scene: sc({ drops: [[1.0, 1.3], [4.6, 5.0]] }),
          program: { lang: 'python', start: GLITCH('naive') },
          checks: [metric('falseStops', { max: 0, fail: L('Ложная остановка на сбое.', 'Ақауда жалған тоқтау.', 'A false stop on a glitch.') }), metric('restarts', { max: 0, fail: L('После стопа робот поехал снова.', 'Тоқтағаннан кейін робот қайта жүрді.', 'After the stop the robot drove again.') }), metric('stopDelay', { min: 0, max: 60 })],
          hints: [L('Переменная last.', 'last айнымалысы.', 'A variable last.'), L('Обновляй только при d >= 0.', 'Тек d >= 0 болғанда жаңарт.', 'Update only when d >= 0.'), L('read() возвращает last.', 'read() last қайтарады.', 'read() returns last.')],
          reference: { config: { program: GLITCH('last') } },
          wrong: { config: { program: GLITCH('naive') }, why: L('−1 принят за «близко».', '−1 «жақын» деп қабылданды.', '−1 was taken as “near”.') },
          skill: 'sensor-distance',
        }),
        lab({
          id: 'glitch2',
          mode: 'transfer',
          title: L('Другие сбои', 'Басқа ақаулар', 'Other glitches'),
          task: L('Сбои в другое время.', 'Ақаулар басқа уақытта.', 'Glitches at other times.'),
          scene: sc(),
          variants: [{ drops: [[0.5, 0.9], [4.5, 4.9]] }, { drops: [[2, 2.6], [4.8, 5.6]] }],
          variantLabels: [L('Сбои 1', '1-ақаулар', 'Glitches 1'), L('Сбои 2', '2-ақаулар', 'Glitches 2')],
          program: { lang: 'python', start: GLITCH('naive') },
          checks: [metric('falseStops', { max: 0 }), metric('restarts', { max: 0 }), metric('stopDelay', { min: 0, max: 60 })],
          hints: [L('Пропуск −1 тоже плох.', '−1-ді өткізу де жаман.', 'Skipping −1 is bad too.'), L('Нужно помнить last.', 'last-ты есте сақтау керек.', 'Remember last.'), L('Решай по last.', 'last бойынша шеш.', 'Decide on last.')],
          reference: { config: { program: GLITCH('last') } },
          wrong: { config: { program: GLITCH('naive') }, why: L('−1 принят за «близко»: робот встал посреди пути.', '−1 «жақын» деп қабылданды: робот жол ортасында тұрып қалды.', '−1 was taken as “near”: the robot halted mid-way.') },
          skill: 'python',
        }),
      ],
    },
    // 7
    {
      title: L('Управлять общим мотором из одного места', 'Ортақ моторды бір жерден басқару', 'Drive a shared motor from one place'),
      goal: L('Мотором командует только одна задача: конфликтов 0, остановка ≤ 60 мс, без столкновения.', 'Моторды тек бір тапсырма басқарады: қақтығыс 0, тоқтау ≤ 60 мс, соқтығыссыз.', 'Only one task commands the motor: 0 conflicts, stop ≤ 60 ms, no crash.'),
      summary: L('Другие задачи не командуют мотору, а ставят флаг (stop_req); хозяин мотора читает флаг.', 'Басқа тапсырмалар моторға команда бермейді, жалауша қояды (stop_req); мотор иесі жалаушаны оқиды.', 'Other tasks do not command the motor; they set a flag (stop_req) that the motor’s owner reads.'),
      minutes: 13,
      practice: 15,
      skills: ['python', 'variables'],
      steps: [
        theory('owner-rule', L('Один хозяин', 'Бір ие', 'One owner'), L(
          'Две задачи шлют мотору противоположные команды: safety() — «стоп», drive() через 50 мс — «вперёд». Мотор дёргается, робот врезается.\n\n**Правило**: у мотора один хозяин. Остальные пишут в общую переменную: `stop_req = True`.\n\nДля записи в глобальную переменную внутри функции нужно `global stop_req`.',
          'Екі тапсырма моторға қарама-қарсы команда жібереді: safety() — «тоқта», drive() 50 мс-тен кейін — «алға». Мотор дірілдеп, робот соғылады.\n\n**Ереже**: моторда бір ие. Басқалары ортақ айнымалыға жазады: `stop_req = True`.\n\nФункция ішінде ғаламдық айнымалыға жазу үшін `global stop_req` керек.',
          'Two tasks send the motor opposite commands: safety() says “stop”, drive() 50 ms later says “forward”. The motor jerks and the robot crashes.\n\n**Rule**: a motor has one owner. Others write a shared variable: `stop_req = True`.\n\nTo write a global inside a function you need `global stop_req`.',
        )),
        choice('predict', L('Прогноз: safety() глушит мотор, drive() каждые 50 мс включает. Итог?', 'Болжам: safety() моторды сөндіреді, drive() әр 50 мс қосады. Нәтиже?', 'Prediction: safety() stops the motor, drive() turns it on every 50 ms. Result?'), [L('робот дёргается и едет дальше', 'робот дірілдеп, ары жүреді', 'the robot jerks and keeps going'), L('робот стоит', 'робот тұрады', 'the robot stands'), L('ошибка Python', 'Python қатесі', 'a Python error')], 0, L('Побеждает последняя команда.', 'Соңғы команда жеңеді.', 'The last command wins.'), 'variables'),
        lab({
          id: 'owner',
          title: L('Флаг вместо команды', 'Команда орнына жалауша', 'A flag instead of a command'),
          task: L('Две задачи спорят за мотор. Сделай одного хозяина и флаг stop_req.', 'Екі тапсырма мотор үшін таласады. Бір ие және stop_req жалаушасын жаса.', 'Two tasks fight over the motor. Make one owner and a stop_req flag.'),
          scene: sc(),
          program: { lang: 'python', start: TWO_OWNERS },
          checks: [metric('fights', { max: 0, fail: L('Задачи спорят за мотор.', 'Тапсырмалар мотор үшін таласады.', 'Tasks fight over the motor.') }), metric('crashed', { eq: false }), metric('stopDelay', { min: 0, max: 60 })],
          hints: [L('safety() не трогает мотор.', 'safety() моторға тимейді.', 'safety() does not touch the motor.'), L('stop_req = True в safety().', 'safety()-де stop_req = True.', 'stop_req = True in safety().'), L('drive(): if stop_req: stop.', 'drive(): if stop_req: тоқта.', 'drive(): if stop_req: stop.')],
          reference: { config: { program: ONE_OWNER } },
          wrong: { config: { program: TWO_OWNERS }, why: L('drive() снова включает мотор после стопа.', 'drive() тоқтаудан кейін моторды қайта қосады.', 'drive() turns the motor back on after the stop.') },
          skill: 'variables',
        }),
        lab({
          id: 'owner2',
          mode: 'transfer',
          title: L('Препятствие ближе', 'Кедергі жақын', 'A nearer obstacle'),
          task: L('Тот же принцип при разных препятствиях.', 'Әртүрлі кедергілерде сол принцип.', 'The same principle with different obstacles.'),
          scene: sc(),
          variants: [{ obstacle: { x: 600 } }, { obstacle: { x: 600, t: 2 } }],
          variantLabels: [L('Стоит', 'Тұр', 'Standing'), L('Появляется', 'Пайда болады', 'Appears')],
          program: { lang: 'python', start: TWO_OWNERS },
          checks: [metric('fights', { max: 0 }), metric('crashed', { eq: false }), metric('stopDelay', { min: 0, max: 60 })],
          hints: [L('Один хозяин.', 'Бір ие.', 'One owner.'), L('Флаг.', 'Жалауша.', 'A flag.'), L('Проверь оба.', 'Екеуін де тексер.', 'Check both.')],
          reference: { config: { program: ONE_OWNER } },
          wrong: { config: { program: TWO_OWNERS }, why: L('Два хозяина мотора.', 'Мотордың екі иесі.', 'Two motor owners.') },
          skill: 'variables',
        }),
      ],
    },
    // 8 — mini-test
    {
      title: L('Добавить приоритет остановки', 'Тоқтау басымдығын қосу', 'Give the stop priority'),
      goal: L('Даже посреди трёхсекундного манёвра робот останавливается ≤ 60 мс после обнаружения.', 'Тіпті үш секундтық маневр ортасында робот табылғаннан кейін ≤ 60 мс ішінде тоқтайды.', 'Even in the middle of a three-second manoeuvre the robot stops within 60 ms of detection.'),
      summary: L('Стоп — единственное исключение из «одного хозяина»: безопасность глушит мотор сразу, а drive() не начинает новых движений.', 'Тоқтау — «бір ие» ережесінен жалғыз ерекшелік: қауіпсіздік моторды бірден сөндіреді, ал drive() жаңа қозғалыс бастамайды.', 'The stop is the one exception to “one owner”: safety kills the motor at once and drive() starts no new moves.'),
      minutes: 13,
      practice: 15,
      skills: ['python', 'control'],
      steps: [
        theory('priority', L('Стоп важнее всего', 'Тоқтау бәрінен маңызды', 'Stop beats everything'), L(
          'drive() внутри `await move_for_time(3000)` — флаг она прочитает только через 3 с. За это время робот проедет 147 · 3 = 441 мм.\n\n**Приоритет стопа**: safety() при опасности сразу вызывает `motor_pair.stop` и ставит флаг; drive() перед каждым движением проверяет флаг.\n\nТак останов не ждёт окончания манёвра.',
          'drive() `await move_for_time(3000)` ішінде — жалаушаны тек 3 с-тан кейін оқиды. Осы уақытта робот 147 · 3 = 441 мм жүреді.\n\n**Тоқтау басымдығы**: қауіп болса safety() бірден `motor_pair.stop` шақырып, жалауша қояды; drive() әр қозғалыс алдында жалаушаны тексереді.\n\nСөйтіп тоқтау маневр соңын күтпейді.',
          'drive() is inside `await move_for_time(3000)` — it reads the flag only after 3 s. Meanwhile the robot covers 147 · 3 = 441 mm.\n\n**Stop priority**: on danger safety() calls `motor_pair.stop` at once and sets the flag; drive() checks the flag before every move.\n\nSo the stop does not wait for the manoeuvre to end.',
        )),
        lab({
          id: 'prio',
          title: L('Посреди манёвра', 'Маневр ортасында', 'Mid-manoeuvre'),
          task: L('Флаг ставится, но drive() занята манёвром. Дай стопу приоритет.', 'Жалауша қойылады, бірақ drive() маневрмен бос емес. Тоқтауға басымдық бер.', 'The flag is set but drive() is busy manoeuvring. Give the stop priority.'),
          scene: sc(),
          program: { lang: 'python', start: MANEUVER(false) },
          checks: [metric('stopDelay', { min: 0, max: 60, fail: L('Стоп ждал конца манёвра.', 'Тоқтау маневр соңын күтті.', 'The stop waited for the manoeuvre to end.') }), metric('crashed', { eq: false }), metric('restarts', { max: 0 })],
          hints: [L('safety() может вызвать stop сама.', 'safety() stop-ты өзі шақыра алады.', 'safety() may call stop itself.'), L('Только для остановки!', 'Тек тоқтау үшін!', 'Only for stopping!'), L('drive() проверяет флаг в while.', 'drive() жалаушаны while-да тексереді.', 'drive() checks the flag in while.')],
          reference: { config: { program: MANEUVER(true) } },
          wrong: { config: { program: MANEUVER(false) }, why: L('Только флаг: drive() узнает о нём через секунды.', 'Тек жалауша: drive() ол туралы секундтардан кейін біледі.', 'Only a flag: drive() learns of it seconds later.') },
          skill: 'control',
        }),
        lab({
          id: 'prio2',
          mode: 'transfer',
          title: L('В начале и в конце манёвра', 'Маневр басында және соңында', 'Early and late in the manoeuvre'),
          task: L('Препятствие появляется в разные моменты манёвра.', 'Кедергі маневрдің әр сәтінде пайда болады.', 'The obstacle appears at different moments of the manoeuvre.'),
          scene: sc(),
          variants: [{ obstacle: { x: 700, t: 3.2 } }, { obstacle: { x: 1000, t: 5.6 } }],
          variantLabels: [L('Начало', 'Басы', 'Early'), L('Конец', 'Соңы', 'Late')],
          program: { lang: 'python', start: MANEUVER(false) },
          checks: [metric('stopDelay', { min: 0, max: 60 }), metric('crashed', { eq: false }), metric('restarts', { max: 0 })],
          hints: [L('Приоритет не зависит от момента.', 'Басымдық сәтке тәуелсіз.', 'Priority does not depend on timing.'), L('stop в safety().', 'safety()-де stop.', 'stop in safety().'), L('Проверь оба.', 'Екеуін де тексер.', 'Check both.')],
          reference: { config: { program: MANEUVER(true) } },
          wrong: { config: { program: MANEUVER(false) }, why: L('Стоп ждёт манёвр.', 'Тоқтау маневрді күтеді.', 'The stop waits for the manoeuvre.') },
          skill: 'control',
        }),
        choice('mini-test', L('Мини-тест: какой задаче можно глушить мотор в обход хозяина?', 'Шағын тест: қай тапсырмаға иесін айналып моторды сөндіруге болады?', 'Mini-test: which task may stop the motor bypassing its owner?'), [L('задаче безопасности', 'қауіпсіздік тапсырмасына', 'the safety task'), L('задаче экрана', 'экран тапсырмасына', 'the screen task'), L('любой', 'кез келгеніне', 'any task')], 0, L('Только стоп и только безопасность.', 'Тек тоқтау және тек қауіпсіздік.', 'Only a stop and only safety.'), 'control'),
      ],
    },
    // 9
    {
      title: L('Обработать тайм-аут', 'Тайм-аутты өңдеу', 'Handle a timeout'),
      goal: L('Если датчик молчит, робот останавливается не позже 500 мс после потери.', 'Датчик үнсіз болса, робот жоғалтудан кейін 500 мс ішінде тоқтайды.', 'If the sensor goes silent the robot stops within 500 ms of the loss.'),
      summary: L('Запоминаем время последнего верного чтения; больше 300 мс тишины — стоп и «ERR».', 'Соңғы дұрыс оқу уақытын есте сақтаймыз; 300 мс-тен көп үнсіздік — тоқта және «ERR».', 'Remember when the last valid reading came; more than 300 ms of silence — stop and “ERR”.'),
      minutes: 13,
      practice: 15,
      skills: ['python', 'conditions'],
      steps: [
        theory('timeout-rule', L('Слишком долго тихо', 'Тым ұзақ тыныш', 'Quiet for too long'), L(
          '«Последнее верное значение» спасает от коротких сбоев. Но если провод выпал, last навсегда покажет «далеко» — робот поедет вслепую.\n\nТайм-аут: `last_ok = time.ticks_ms()` при каждом верном чтении.\n\n`if time.ticks_diff(time.ticks_ms(), last_ok) > 300:` → стоп. Пример: 147 мм/с · 0,3 с = 44 мм вслепую — допустимо.',
          '«Соңғы дұрыс мән» қысқа ақаулардан құтқарады. Бірақ сым түсіп қалса, last мәңгі «алыс» көрсетеді — робот соқыр жүреді.\n\nТайм-аут: әр дұрыс оқуда `last_ok = time.ticks_ms()`.\n\n`if time.ticks_diff(time.ticks_ms(), last_ok) > 300:` → тоқта. Мысал: 147 мм/с · 0,3 с = 44 мм соқыр — рұқсат.',
          '“The last valid value” saves you from short glitches. But if a cable falls out, last will show “far” forever — the robot drives blind.\n\nTimeout: `last_ok = time.ticks_ms()` on every valid reading.\n\n`if time.ticks_diff(time.ticks_ms(), last_ok) > 300:` → stop. Example: 147 mm/s · 0.3 s = 44 mm blind — acceptable.',
        )),
        choice('predict', L('Прогноз: датчик выпал, в программе только last. Что будет?', 'Болжам: датчик түсті, бағдарламада тек last. Не болады?', 'Prediction: the sensor fell out; the program has only last. What happens?'), [L('робот едет вслепую', 'робот соқыр жүреді', 'the robot drives blind'), L('робот остановится', 'робот тоқтайды', 'the robot stops'), L('ошибка', 'қате', 'an error')], 0, L('last хранит старое «далеко».', 'last ескі «алысты» сақтайды.', 'last keeps the old “far”.'), 'conditions'),
        lab({
          id: 'timeout',
          title: L('Датчик выпал', 'Датчик түсті', 'The sensor fell out'),
          task: L('На 2-й секунде датчик замолкает. Добавь тайм-аут 300 мс.', '2-ші секундта датчик үнсіз қалады. 300 мс тайм-аут қос.', 'At second 2 the sensor goes silent. Add a 300 ms timeout.'),
          scene: sc({ lostAt: 2 }),
          program: { lang: 'python', start: TIMEOUT(false) },
          checks: [metric('lostStop', { min: 0, max: 500, fail: L('Робот не остановился вовремя после потери датчика.', 'Датчик жоғалғаннан кейін робот уақытында тоқтамады.', 'The robot did not stop in time after the loss.') }), metric('crashed', { eq: false })],
          hints: [L('last_ok обновляется только при d >= 0.', 'last_ok тек d >= 0 болғанда жаңарады.', 'last_ok updates only when d >= 0.'), L('Сравни с time.ticks_ms().', 'time.ticks_ms()-пен салыстыр.', 'Compare with time.ticks_ms().'), L('> 300 → стоп.', '> 300 → тоқта.', '> 300 → stop.')],
          reference: { config: { program: TIMEOUT(true) } },
          wrong: { config: { program: TIMEOUT(false) }, why: L('Без тайм-аута робот едет вслепую.', 'Тайм-аутсыз робот соқыр жүреді.', 'Without a timeout the robot drives blind.') },
          skill: 'conditions',
        }),
        lab({
          id: 'timeout2',
          mode: 'transfer',
          title: L('Рано и поздно', 'Ерте және кеш', 'Early and late'),
          task: L('Датчик пропадает в разное время.', 'Датчик әр уақытта жоғалады.', 'The sensor drops out at different times.'),
          scene: sc(),
          variants: [{ lostAt: 0.8 }, { lostAt: 3.5 }],
          variantLabels: [L('Рано', 'Ерте', 'Early'), L('Поздно', 'Кеш', 'Late')],
          program: { lang: 'python', start: TIMEOUT(false) },
          checks: [metric('lostStop', { min: 0, max: 500 }), metric('crashed', { eq: false })],
          hints: [L('Тайм-аут один на все случаи.', 'Тайм-аут барлық жағдайға бір.', 'One timeout for every case.'), L('300 мс.', '300 мс.', '300 ms.'), L('Проверь оба.', 'Екеуін де тексер.', 'Check both.')],
          reference: { config: { program: TIMEOUT(true) } },
          wrong: { config: { program: TIMEOUT(false) }, why: L('Езда вслепую.', 'Соқыр жүру.', 'Driving blind.') },
          skill: 'conditions',
        }),
      ],
    },
    // 10
    {
      title: L('Воспроизвести записанные показания', 'Жазылған көрсеткіштерді қайта ойнату', 'Replay recorded readings'),
      goal: L('На стенде с записью программа говорит STOP не позже 60 мс после того, как запись пересекла 200 мм, без ложных стопов.', 'Жазбасы бар стендте бағдарлама жазба 200 мм-ден өткеннен кейін 60 мс ішінде STOP дейді, жалған тоқтаусыз.', 'On a bench with a recording the program says STOP within 60 ms of the recording crossing 200 mm, with no false stops.'),
      summary: L('Запись датчика — повторяемый тест: одинаковые входы, сравниваем решения.', 'Датчик жазбасы — қайталанатын тест: бірдей кірістер, шешімдерді салыстырамыз.', 'A sensor recording is a repeatable test: the same inputs, compare the decisions.'),
      minutes: 12,
      practice: 15,
      skills: ['python', 'calibration'],
      steps: [
        theory('replay-rule', L('Записать и проиграть', 'Жазып, ойнату', 'Record and replay'), L(
          'Каждый заезд по-своему: шум, сбои, время. Сравнить две версии программы честно нельзя.\n\nЗапись показаний `[(время, мм), …]` проигрывается на стенде: колёса в воздухе, входы **одинаковые**.\n\nЕсли решение изменилось — значит, изменилась программа, а не мир.',
          'Әр жүріс өзінше: шу, ақау, уақыт. Бағдарламаның екі нұсқасын әділ салыстыру мүмкін емес.\n\n`[(уақыт, мм), …]` көрсеткіштер жазбасы стендте ойнатылады: дөңгелектер ауада, кірістер **бірдей**.\n\nШешім өзгерсе — әлем емес, бағдарлама өзгерді.',
          'Every run differs: noise, glitches, timing. You cannot compare two program versions fairly.\n\nA recording `[(time, mm), …]` replays on a bench: wheels in the air, the inputs are **identical**.\n\nIf the decision changed, the program changed — not the world.',
        )),
        lab({
          id: 'replay',
          title: L('Стенд', 'Стенд', 'The bench'),
          task: L('Запись содержит сбой −1. Добейся одного верного STOP без ложных.', 'Жазбада −1 ақауы бар. Жалғансыз бір дұрыс STOP-қа қол жеткіз.', 'The recording has a −1 glitch. Get one correct STOP and no false ones.'),
          scene: sc({ record: [[0, 800], [1, 600], [1.5, -1], [1.7, 450], [2.2, 320], [2.8, 190], [3.4, 150]], duration: 4.5 }),
          program: { lang: 'python', start: GLITCH('naive') },
          checks: [metric('falseStops', { max: 0, fail: L('Ложный STOP на сбое.', 'Ақауда жалған STOP.', 'A false STOP on a glitch.') }), metric('stopDelay', { min: 0, max: 60 })],
          hints: [L('Сбой на 1,5 с.', 'Ақау 1,5 с-та.', 'The glitch at 1.5 s.'), L('Храни last.', 'last-ты сақта.', 'Keep last.'), L('STOP на 2,8 с.', 'STOP 2,8 с-та.', 'STOP at 2.8 s.')],
          reference: { config: { program: GLITCH('last') } },
          wrong: { config: { program: GLITCH('naive') }, why: L('Сбой −1 дал ложный STOP.', '−1 ақауы жалған STOP берді.', 'The −1 glitch gave a false STOP.') },
          skill: 'calibration',
        }),
        lab({
          id: 'replay2',
          mode: 'transfer',
          title: L('Две записи', 'Екі жазба', 'Two recordings'),
          task: L('Та же программа на двух разных записях.', 'Екі әртүрлі жазбадағы сол бағдарлама.', 'The same program on two different recordings.'),
          scene: sc({ duration: 4.5 }),
          variants: [{ record: [[0, 500], [0.6, -1], [1, 400], [1.8, 260], [2.4, 199], [3, 120]] }, { record: [[0, 900], [1, 700], [1.6, 410], [2, -1], [2.3, 230], [2.9, 180], [3.2, -1], [3.4, 150]] }],
          variantLabels: [L('Запись 1', '1-жазба', 'Recording 1'), L('Запись 2', '2-жазба', 'Recording 2')],
          program: { lang: 'python', start: GLITCH('naive') },
          checks: [metric('falseStops', { max: 0 }), metric('stopDelay', { min: 0, max: 60 }), metric('restarts', { max: 0 })],
          hints: [L('Во второй записи сбой после стопа.', 'Екінші жазбада тоқтаудан кейін ақау.', 'Recording 2 has a glitch after the stop.'), L('last держит STOP.', 'last STOP-ты ұстайды.', 'last holds the STOP.'), L('Проверь обе.', 'Екеуін де тексер.', 'Check both.')],
          reference: { config: { program: GLITCH('last') } },
          wrong: { config: { program: GLITCH('naive') }, why: L('Сбой −1 дал ложный STOP.', '−1 ақауы жалған STOP берді.', 'The −1 glitch gave a false STOP.') },
          skill: 'python',
        }),
      ],
    },
    // 11
    {
      title: L('Написать тесты на границы', 'Шекараларға тест жазу', 'Write boundary tests'),
      goal: L('Четыре assert на границах проходят, decide исправлена, робот останавливается вовремя.', 'Шекаралардағы төрт assert өтеді, decide түзетілді, робот уақытында тоқтайды.', 'Four boundary asserts pass, decide is fixed, the robot stops on time.'),
      summary: L('Проверяем ровно 200, 201, 0 и −1: ошибки прячутся на границах.', 'Дәл 200, 201, 0 және −1 тексереміз: қателер шекараларда жасырынады.', 'Test exactly 200, 201, 0 and −1: bugs hide at the edges.'),
      minutes: 13,
      practice: 15,
      skills: ['python', 'conditions'],
      steps: [
        theory('tests', L('Тесты', 'Тесттер', 'Tests'), L(
          'Правило: «стоп, если 0 ≤ d ≤ 200». Ошибиться легко: `<` вместо `<=`.\n\n`assert decide(200) == "STOP"` — если неверно, программа остановится с ошибкой и покажет строку.\n\nГраничные значения: **200** (на границе), **201** (сразу за), **0**, **−1** (сбой).',
          'Ереже: «0 ≤ d ≤ 200 болса тоқта». Қателесу оңай: `<=` орнына `<`.\n\n`assert decide(200) == "STOP"` — дұрыс болмаса, бағдарлама қатемен тоқтап, жолды көрсетеді.\n\nШекаралық мәндер: **200** (шекарада), **201** (бірден кейін), **0**, **−1** (ақау).',
          'The rule: “stop if 0 ≤ d ≤ 200”. It is easy to slip: `<` instead of `<=`.\n\n`assert decide(200) == "STOP"` — if false, the program halts with an error and shows the line.\n\nBoundary values: **200** (on the edge), **201** (just past), **0**, **−1** (a glitch).',
        )),
        choice('predict', L('Прогноз: decide с d < 200. Какой assert упадёт?', 'Болжам: d < 200 бар decide. Қай assert құлайды?', 'Prediction: decide with d < 200. Which assert fails?'), [L('decide(200) == "STOP"', 'decide(200) == "STOP"', 'decide(200) == "STOP"'), L('decide(201) == "GO"', 'decide(201) == "GO"', 'decide(201) == "GO"'), L('decide(0) == "STOP"', 'decide(0) == "STOP"', 'decide(0) == "STOP"')], 0, L('200 < 200 — ложь.', '200 < 200 — жалған.', '200 < 200 is false.'), 'conditions'),
        lab({
          id: 'asserts',
          title: L('Красный тест', 'Қызыл тест', 'A red test'),
          task: L('Тест на 200 падает. Исправь decide, не удаляя тесты.', '200-дегі тест құлайды. Тесттерді өшірмей decide-ті түзет.', 'The test at 200 fails. Fix decide without deleting the tests.'),
          scene: sc(),
          program: { lang: 'python', start: TESTS(false, true) },
          checks: [noError(), metric('asserts', { min: 4, fail: L('Тестов на границах меньше четырёх.', 'Шекаралардағы тесттер төрттен аз.', 'Fewer than four boundary tests.') }), metric('stopDelay', { min: 0, max: 60 })],
          hints: [L('Смотри, какая строка упала.', 'Қай жол құлағанын қара.', 'See which line failed.'), L('Граница включена.', 'Шекара қосылған.', 'The edge is included.'), L('d <= 200.', 'd <= 200.', 'd <= 200.')],
          reference: { config: { program: TESTS(true, true) } },
          wrong: { config: { program: TESTS(false, false) }, why: L('Тесты удалены — ошибка осталась незамеченной.', 'Тесттер өшірілді — қате байқалмай қалды.', 'The tests were deleted — the bug went unnoticed.') },
          skill: 'conditions',
        }),
        lab({
          id: 'asserts2',
          mode: 'transfer',
          title: L('С тестами в бой', 'Тесттермен жұмысқа', 'Tests on duty'),
          task: L('Та же программа с тестами — на двух трассах.', 'Тесттері бар сол бағдарлама — екі трассада.', 'The same tested program on two tracks.'),
          scene: sc(),
          variants: [{ obstacle: { x: 700 } }, { obstacle: { x: 800, t: 3 } }],
          variantLabels: [L('Трасса 1', '1-трасса', 'Track 1'), L('Трасса 2', '2-трасса', 'Track 2')],
          program: { lang: 'python', start: TESTS(false, true) },
          checks: [noError(), metric('asserts', { min: 4 }), metric('stopDelay', { min: 0, max: 60 })],
          hints: [L('Тесты проверяют логику до езды.', 'Тесттер логиканы жүруге дейін тексереді.', 'Tests check the logic before driving.'), L('Исправь <.', '<-ті түзет.', 'Fix the <.'), L('Проверь обе.', 'Екеуін де тексер.', 'Check both.')],
          reference: { config: { program: TESTS(true, true) } },
          wrong: { config: { program: TESTS(false, true) }, why: L('Тест на 200 падает.', '200-дегі тест құлайды.', 'The test at 200 fails.') },
          skill: 'python',
        }),
      ],
    },
    // 12 — project
    {
      title: L('Проект «Робот-диспетчер»', '«Робот-диспетчер» жобасы', 'Project “Dispatcher robot”'),
      goal: L('Во время езды экран обновляется (паузы ≤ 300 мс), стоп ≤ 60 мс после обнаружения, без столкновения и конфликтов; задержка измерена по журналу.', 'Жүру кезінде экран жаңарады (үзіліс ≤ 300 мс), табылғаннан кейін тоқтау ≤ 60 мс, соқтығыссыз және қақтығыссыз; кешігу журнал бойынша өлшенді.', 'While driving the screen updates (gaps ≤ 300 ms), stop ≤ 60 ms after detection, no crash, no conflicts; the delay measured from the log.'),
      summary: L('Три задачи: экран, безопасность с приоритетом стопа, езда с одним хозяином мотора.', 'Үш тапсырма: экран, тоқтау басымдығы бар қауіпсіздік, мотордың бір иесі бар жүру.', 'Three tasks: the screen, safety with stop priority, and driving with one motor owner.'),
      minutes: 14,
      practice: 22,
      skills: ['python', 'control', 'functions'],
      steps: [
        theory('brief', L('Задание диспетчеру', 'Диспетчерге тапсырма', 'The dispatcher’s task'), L(
          'Робот везёт груз по коридору. На экране — расстояние до препятствия, человек может выйти в коридор в любой момент.\n\n**Нужно**: экран живёт во время езды, стоп ≤ 60 мс после d ≤ 200 мм, ни одного столкновения.\n\nЗадержку измеряй по журналу: время print("stop", …) минус время обнаружения на диаграмме.',
          'Робот дәлізбен жүк тасиды. Экранда — кедергіге дейінгі қашықтық, адам дәлізге кез келген сәтте шығуы мүмкін.\n\n**Керек**: жүру кезінде экран тірі, d ≤ 200 мм-ден кейін тоқтау ≤ 60 мс, бір де соқтығыс жоқ.\n\nКешігуді журнал бойынша өлше: print("stop", …) уақыты минус диаграммадағы табылу уақыты.',
          'The robot carries a load down a corridor. The screen shows the distance; a person may step into the corridor at any moment.\n\n**Needed**: the screen stays alive while driving, a stop ≤ 60 ms after d ≤ 200 mm, no crash.\n\nMeasure the delay from the log: the time of print("stop", …) minus the detection time on the diagram.',
        )),
        lab({
          id: 'dispatch',
          mode: 'project',
          title: L('Робот-диспетчер', 'Диспетчер робот', 'Dispatcher robot'),
          task: L('Сейчас всё в одном цикле с паузой 500 мс. Перепиши на задачи, измерь задержку стопа и объясни.', 'Қазір бәрі 500 мс үзілісті бір циклде. Тапсырмаларға қайта жаз, тоқтау кешігуін өлше және түсіндір.', 'Everything is in one loop with a 500 ms pause now. Rewrite it as tasks, measure the stop delay and explain.'),
          scene: sc({ duration: 8 }),
          variants: [{ obstacle: { x: 760, t: 2.5 } }, { obstacle: { x: 980, t: 4 } }],
          variantLabels: [L('Человек вышел рано', 'Адам ерте шықты', 'Person steps out early'), L('Человек вышел поздно', 'Адам кеш шықты', 'Person steps out late')],
          program: { lang: 'python', start: DISPATCH(false) },
          answers: [numAnswer('ms', L('Задержка стопа', 'Тоқтау кешігуі', 'Stop delay'), MS)],
          checks: [metric('writesMoving', { min: 10 }), metric('screenGap', { max: 300 }), metric('stopDelay', { min: 0, max: 60, fail: L('Стоп опоздал: длинное ожидание мешает датчику.', 'Тоқтау кешікті: ұзақ күту датчикке кедергі.', 'The stop was late: a long wait blocks the sensor.') }), metric('crashed', { eq: false }), metric('fights', { max: 0 }), answerIs('ms', 'stopDelay', { tol: 30 }), explainCheck(6)],
          explain: {
            prompt: L('Какая задержка стопа получилась и почему длинное ожидание её портит?', 'Тоқтау кешігуі қандай болды, ұзақ күту оны неге бұзады?', 'What stop delay did you get, and why does a long wait spoil it?'),
            rubric: [L('Названа задержка в мс по журналу', 'Журнал бойынша мс-тегі кешігу аталды', 'Names the delay in ms from the log'), L('Безопасность опрашивает часто, отдельно от экрана', 'Қауіпсіздік экраннан бөлек, жиі сұрайды', 'Safety polls often, apart from the screen'), L('Стоп важнее остальных задач', 'Тоқтау басқа тапсырмалардан маңызды', 'The stop outranks other tasks')],
          },
          hints: [L('Три async def: screen, safety, drive.', 'Үш async def: screen, safety, drive.', 'Three async defs: screen, safety, drive.'), L('safety() каждые 20 мс, сразу stop.', 'safety() әр 20 мс, бірден stop.', 'safety() every 20 ms, stop at once.'), L('print("stop", time.ticks_ms()) — для журнала.', 'print("stop", time.ticks_ms()) — журнал үшін.', 'print("stop", time.ticks_ms()) for the log.')],
          reference: { config: { program: DISPATCH(true) }, answers: { ms: truth('stopDelay') }, explain: 'Задержка около 10–20 мс: безопасность читает датчик каждые 20 мс в своей задаче и сразу глушит моторы. С ожиданием 500 мс в общем цикле датчик молчал полсекунды и стоп опаздывал на сотни миллисекунд.' },
          wrong: { config: { program: DISPATCH(false) }, answers: { ms: 20 }, explain: 'Экран обновляется, значит всё работает.', why: L('Пауза 500 мс: экран жив, но стоп опаздывает.', '500 мс үзіліс: экран тірі, бірақ тоқтау кешігеді.', 'A 500 ms pause: the screen lives, but the stop is late.') },
          skill: 'control',
        }),
        choice('reflect', L('Почему «экран обновляется» — не доказательство безопасности?', 'Неге «экран жаңарады» — қауіпсіздіктің дәлелі емес?', 'Why is “the screen updates” no proof of safety?'), [L('безопасность зависит от частоты опроса датчика', 'қауіпсіздік датчикті сұрау жиілігіне тәуелді', 'safety depends on how often the sensor is polled'), L('экран может сломаться', 'экран бұзылуы мүмкін', 'the screen may break'), L('экран медленнее моторов', 'экран моторлардан баяу', 'the screen is slower than the motors')], 0, L('Экран раз в 0,5 с и датчик раз в 0,5 с — это разные требования.', 'Экран 0,5 с сайын және датчик 0,5 с сайын — әртүрлі талаптар.', 'Screen every 0.5 s and sensor every 0.5 s are different requirements.'), 'control'),
      ],
    },
  ],
}
