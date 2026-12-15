/** S8 "Odometry and sensor fusion" — the odo scene (wheel encoders, gyro, a line mark, a wall, slip). */

import { L, type ModuleSrc, answerIs, choice, explainCheck, lab, matchTruth, metric, numAnswer, theory, truth } from '../lib'

const HEAD = 'from hub import port, light_matrix, motion_sensor\nimport motor\nimport motor_pair\nimport color_sensor\nimport distance_sensor\nimport runloop\nimport math\n\nx = 0\ny = 0\nh = 0\nK = 175.93 / 360\n\n'
const prog = (body: string) => HEAD + body + '\n'
const PAIR = '    motor_pair.pair(motor_pair.PAIR_1, port.B, port.C)\n'

/** Background tracker: wheels for the path; heading from `head` (wheels | gyro | fallback); `fix` code runs each step. */
const tracker = (head: 'wheels' | 'gyro' | 'fallback' | 'degbug', fix = '') =>
  'async def track():\n    global x, y, h\n    pl = 0\n    pr = 0\n    gp = 0\n    lost = False\n    seen = False\n    while True:\n        l = motor.relative_position(port.B)\n        r = motor.relative_position(port.C)\n        dl = (l - pl) * K\n        dr = (r - pr) * K\n        pl = l\n        pr = r\n        dhw = (dr - dl) / 112 * 180 / math.pi\n' +
  (head === 'gyro'
    ? '        h = motion_sensor.tilt_angles()[0] / 10\n'
    : head === 'fallback'
      ? '        g = motion_sensor.tilt_angles()[0] / 10\n        if g == gp and abs(dhw) > 0.3:\n            lost = True\n        if lost:\n            h = h + dhw\n        else:\n            h = g\n        gp = g\n'
      : '        h = h + dhw\n') +
  '        ds = (dl + dr) / 2\n' +
  (head === 'degbug' ? '        x = x + ds * math.cos(h)\n        y = y + ds * math.sin(h)\n' : '        x = x + ds * math.cos(h * math.pi / 180)\n        y = y + ds * math.sin(h * math.pi / 180)\n') +
  fix +
  '        await runloop.sleep_ms(20)\n\n'
const run2 = (drive: string, track: string) => prog(track + 'async def drive():\n' + PAIR + drive + '\n\nrunloop.run(drive(), track())')

const ROUTE_L = '    await motor_pair.move_for_degrees(motor_pair.PAIR_1, 614, 0, velocity=300)\n    await motor_pair.move_for_degrees(motor_pair.PAIR_1, 180, -100, velocity=200)\n    await motor_pair.move_for_degrees(motor_pair.PAIR_1, 409, 0, velocity=300)'
const SIMPLE = (body: string) => prog('async def main():\n' + PAIR + body + '\n\nrunloop.run(main())')
const SHOW_DEG = SIMPLE('    await motor_pair.move_for_degrees(motor_pair.PAIR_1, 720, 0, velocity=300)\n    light_matrix.write(str(motor.relative_position(port.B)))')
const SHOW_MM = SIMPLE('    await motor_pair.move_for_degrees(motor_pair.PAIR_1, 720, 0, velocity=300)\n    light_matrix.write(str(round(motor.relative_position(port.B) * 175.93 / 360)))')
const TURN_DIFF = (mm: boolean) =>
  SIMPLE('    motor_pair.move_tank(motor_pair.PAIR_1, 150, 300)\n    await runloop.sleep_ms(2000)\n    motor_pair.stop(motor_pair.PAIR_1)\n    sl = motor.relative_position(port.B) * K\n    sr = motor.relative_position(port.C) * K\n' + (mm ? '    light_matrix.write(str(round(sr - sl)))' : '    light_matrix.write(str(round((sr - sl) / 112 * 180 / math.pi)))'))
const ARC = '    motor_pair.move_tank(motor_pair.PAIR_1, 200, 320)\n    await runloop.sleep_ms(3000)\n    motor_pair.stop(motor_pair.PAIR_1)'
const BOTH_HEADINGS = SIMPLE('    motor_pair.move(motor_pair.PAIR_1, 0, velocity=300)\n    await runloop.sleep_ms(3000)\n    motor_pair.stop(motor_pair.PAIR_1)\n    sl = motor.relative_position(port.B) * K\n    sr = motor.relative_position(port.C) * K\n    print("колёса", round((sr - sl) / 112 * 180 / math.pi))\n    print("гироскоп", motion_sensor.tilt_angles()[0] / 10)')
const STRAIGHT_WALL = SIMPLE('    await motor_pair.move_for_degrees(motor_pair.PAIR_1, 1842, 0, velocity=300)')
const turnBy = (src: 'wheels' | 'gyro') =>
  SIMPLE(
    '    motion_sensor.reset_yaw(0)\n    motor_pair.move_tank(motor_pair.PAIR_1, -150, 150)\n    while True:\n' +
      (src === 'gyro' ? '        a = motion_sensor.tilt_angles()[0] / 10\n' : '        a = (motor.relative_position(port.C) - motor.relative_position(port.B)) * K / 112 * 180 / math.pi\n') +
      '        if a >= 90:\n            break\n        await runloop.sleep_ms(10)\n    motor_pair.stop(motor_pair.PAIR_1)',
  )
const TO_900 = '    motor_pair.move(motor_pair.PAIR_1, 0, velocity=300)\n    while x < 900:\n        await runloop.sleep_ms(10)\n    motor_pair.stop(motor_pair.PAIR_1)'
const LINE_FIX = (to: number | null) => (to === null ? '' : `        if color_sensor.reflection(port.A) < 30 and not seen:\n            x = ${to}\n            seen = True\n`)
const TO_WALL = (fix: 'none' | 'raw' | 'offset') =>
  run2(
    '    global x\n    motor_pair.move(motor_pair.PAIR_1, 0, velocity=300)\n    while x < 850:\n        await runloop.sleep_ms(10)\n    motor_pair.stop(motor_pair.PAIR_1)\n    await runloop.sleep_ms(300)\n' +
      (fix === 'none' ? '    pass' : `    x = 1000 - distance_sensor.distance(port.D)${fix === 'offset' ? ' - 80' : ''}`),
    tracker('wheels'),
  )
const SQUARE = run2('    for i in range(4):\n        await motor_pair.move_for_degrees(motor_pair.PAIR_1, 818, 0, velocity=300)\n        await motor_pair.move_for_degrees(motor_pair.PAIR_1, 180, -100, velocity=150)', tracker('wheels'))
const L_ROUTE = '    await motor_pair.move_for_time(motor_pair.PAIR_1, 2000, 0, velocity=300)\n    await motor_pair.move_for_time(motor_pair.PAIR_1, 1150, -100, velocity=150)\n    await motor_pair.move_for_time(motor_pair.PAIR_1, 2000, 0, velocity=300)'
const HOME = (fix: 'line' | 'counter' | 'none') =>
  prog(
    'err = 0\n\n' +
      tracker('gyro', fix === 'line' ? '        if color_sensor.reflection(port.A) < 30 and not seen:\n            x = 600 - 60\n            seen = True\n' : fix === 'counter' ? '        if color_sensor.reflection(port.A) < 30 and not seen:\n            err = 0\n            seen = True\n' : '').replace('    global x, y, h\n', '    global x, y, h, err\n') +
      'async def drive():\n' +
      PAIR +
      '    motion_sensor.reset_yaw(0)\n    motor_pair.move(motor_pair.PAIR_1, 0, velocity=300)\n    while x < 900:\n        await runloop.sleep_ms(10)\n    motor_pair.move_tank(motor_pair.PAIR_1, -150, 150)\n    while abs(h) < 178:\n        await runloop.sleep_ms(10)\n    while x > 0:\n        # курс на базу (0, 0) по своей оценке\n        t = math.atan2(-y, -x) * 180 / math.pi\n        e = t - h\n        if e > 180:\n            e = e - 360\n        if e < -180:\n            e = e + 360\n        motor_pair.move(motor_pair.PAIR_1, round(-3 * e), velocity=300)\n        await runloop.sleep_ms(20)\n    motor_pair.stop(motor_pair.PAIR_1)\n\nrunloop.run(drive(), track())',
  )

const odo = (extra: Record<string, unknown> = {}) => ({ kind: 'odo', duration: 6, ...extra })
const MM = 'mm'
const DEG = 'deg'
const RAMP = [{ x0: 150, x1: 450, k: 0.7, dir: 1 }]

export const S8: ModuleSrc = {
  code: 'S8',
  family: 'spike',
  track: 'spike-lab-s8',
  icon: 'Route',
  color: 'var(--blk-move)',
  title: L('Одометрия и совместная работа датчиков', 'Одометрия және датчиктердің бірлескен жұмысы', 'Odometry and sensors working together'),
  description: L(
    'Своя система координат, путь по оборотам колёс, курс по разности путей, счисление шаг за шагом; колёса против гироскопа, проскальзывание, коррекция по линии и стене, накопленная ошибка, потеря датчика. Возвращение на базу.',
    'Өз координаттар жүйесі, дөңгелек айналымы бойынша жол, жолдар айырмасы бойынша бағыт, қадаммен есептеу; дөңгелектер мен гироскоп, сырғу, сызық пен қабырға бойынша түзету, жинақталған қате, датчикті жоғалту. Базаға оралу.',
    'A local frame, distance from wheel turns, heading from the path difference, step-by-step dead reckoning; wheels vs the gyro, slip, correcting by a line and a wall, accumulated error, losing a sensor. Return to base.',
  ),
  prerequisites: ['spike-lab-s4'],
  units: [L('Исследование', 'Зерттеу', 'Explore'), L('Эксперимент', 'Тәжірибе', 'Experiment'), L('Применение', 'Қолдану', 'Apply')],
  sim: 'odo: робот на двух моделях мотора SPIKE (колёса 56 мм = 175,93 мм/об, колея 112 мм), зоны проскальзывания (по одному колесу или подъём только вперёд), гироскоп с уходом, шумом и потерей, датчик цвета в 60 мм перед осью над линиями, датчик расстояния в 80 мм перед осью к стене; оценка программы читается из её переменных x, y, h; парный прогон-двойник без коррекции',
  project: { pass: 'Робот возвращается на базу с ошибкой ≤ 40 мм, и она на 20 мм меньше, чем у парного прогона без коррекции по линии', catch: 'Обнулён счётчик ошибки, а оценка x не исправлена: ошибка как у прогона без коррекции' },
  lessons: [
    // 1
    {
      title: L('Задать локальную систему координат', 'Жергілікті координаттар жүйесін орнату', 'Set a local frame'),
      goal: L('Назвать координаты конца маршрута в системе робота (±25 мм).', 'Маршрут соңының координаттарын робот жүйесінде атау (±25 мм).', 'Give the route’s end coordinates in the robot’s frame (±25 mm).'),
      summary: L('Начало — точка старта, x — вперёд, y — влево, курс 0 — вдоль x.', 'Басы — бастау нүктесі, x — алға, y — солға, бағыт 0 — x бойымен.', 'Origin at the start, x forward, y to the left, heading 0 along x.'),
      minutes: 12,
      practice: 14,
      skills: ['motion', 'variables'],
      steps: [
        theory('frame-rule', L('Где я?', 'Мен қайдамын?', 'Where am I?'), L(
          'У робота нет GPS. Он считает своё место от **старта**: x — вперёд, y — влево, курс h — против часовой.\n\nПример: 300 мм вперёд, поворот влево на 90°, 200 мм вперёд → x = 300, y = 200.\n\nПуть колеса: 56 мм · π = 175,93 мм за оборот, значит 614° ≈ 300 мм.',
          'Роботта GPS жоқ. Ол өз орнын **бастаудан** санайды: x — алға, y — солға, h бағыты — сағат тіліне қарсы.\n\nМысал: 300 мм алға, солға 90° бұрылыс, 200 мм алға → x = 300, y = 200.\n\nДөңгелек жолы: 56 мм · π = айналымға 175,93 мм, демек 614° ≈ 300 мм.',
          'A robot has no GPS. It counts its place from the **start**: x forward, y left, heading h counter-clockwise.\n\nExample: 300 mm forward, a 90° left turn, 200 mm forward → x = 300, y = 200.\n\nWheel path: 56 mm · π = 175.93 mm per turn, so 614° ≈ 300 mm.',
        )),
        choice('predict', L('Прогноз: 200 мм вперёд, поворот направо на 90°, 100 мм вперёд. Где робот?', 'Болжам: 200 мм алға, оңға 90° бұрылыс, 100 мм алға. Робот қайда?', 'Prediction: 200 mm forward, 90° right, 100 mm forward. Where is the robot?'), [L('x = 200, y = −100', 'x = 200, y = −100', 'x = 200, y = −100'), L('x = 200, y = 100', 'x = 200, y = 100', 'x = 200, y = 100'), L('x = 100, y = 200', 'x = 100, y = 200', 'x = 100, y = 200')], 0, L('Направо — отрицательный y.', 'Оңға — теріс y.', 'Right is negative y.'), 'motion'),
        lab({
          id: 'frame',
          mode: 'explore',
          title: L('Буква Г', 'Г әрпі', 'An L-shape'),
          task: L('Робот проходит «Г». Запиши x и y конца в мм.', 'Робот «Г» жүреді. Соңының x және y мәнін мм-мен жаз.', 'The robot drives an L. Write the end x and y in mm.'),
          scene: odo({ duration: 7 }),
          program: { lang: 'python', start: SIMPLE(ROUTE_L) },
          answers: [numAnswer('x', L('x', 'x', 'x'), MM), numAnswer('y', L('y', 'y', 'y'), MM)],
          checks: [answerIs('x', 'xEnd', { tol: 25 }), answerIs('y', 'yEnd', { tol: 25 })],
          hints: [L('Первый отрезок идёт по x.', 'Бірінші кесінді x бойымен.', 'The first leg is along x.'), L('После поворота влево едем по +y.', 'Солға бұрылғаннан кейін +y бойымен жүреміз.', 'After a left turn we go along +y.'), L('614° ≈ 300 мм, 409° ≈ 200 мм.', '614° ≈ 300 мм, 409° ≈ 200 мм.', '614° ≈ 300 mm, 409° ≈ 200 mm.')],
          reference: { answers: { x: truth('xEnd'), y: truth('yEnd') } },
          wrong: { answers: { x: truth('yEnd'), y: truth('xEnd') }, why: L('Оси перепутаны.', 'Осьтер шатасқан.', 'The axes are swapped.') },
          skill: 'motion',
        }),
        lab({
          id: 'frame2',
          mode: 'transfer',
          title: L('Другие колёса', 'Басқа дөңгелектер', 'Other wheels'),
          task: L('Та же программа на роботах с колёсами 56 и 88 мм. Запиши x и y конца.', 'Сол бағдарлама 56 және 88 мм дөңгелекті роботтарда. Соңының x және y мәнін жаз.', 'The same program on robots with 56 and 88 mm wheels. Write the end x and y.'),
          scene: odo({ duration: 7 }),
          variants: [{ wheel: 56 }, { wheel: 88 }],
          variantLabels: [L('56 мм', '56 мм', '56 mm'), L('88 мм', '88 мм', '88 mm')],
          program: { lang: 'python', start: SIMPLE(ROUTE_L) },
          answers: [numAnswer('x', L('x', 'x', 'x'), MM), numAnswer('y', L('y', 'y', 'y'), MM)],
          checks: [answerIs('x', 'xEnd', { tol: 25 }), answerIs('y', 'yEnd', { tol: 25 })],
          hints: [L('Большое колесо проходит больше за оборот.', 'Үлкен дөңгелек айналымда көп жүреді.', 'A big wheel goes farther per turn.'), L('Поворот тоже станет больше 90°.', 'Бұрылыс та 90°-тан көп болады.', 'The turn grows past 90° too.'), L('Смотри на карту.', 'Картаға қара.', 'Look at the map.')],
          reference: { answers: { x: truth('xEnd'), y: truth('yEnd') } },
          wrong: { answers: { x: 300, y: 200 }, answersV: { 1: { x: 300, y: 200 } }, why: L('Ответ без учёта размера колеса.', 'Дөңгелек өлшемі ескерілмеген.', 'The wheel size was ignored.') },
          skill: 'motion',
        }),
      ],
    },
    // 2
    {
      title: L('Перевести вращение колёс в путь', 'Дөңгелек айналымын жолға аудару', 'Turn wheel rotation into distance'),
      goal: L('Экран показывает пройденный путь в мм (±3 мм).', 'Экран жүрілген жолды мм-мен көрсетеді (±3 мм).', 'The screen shows the distance in mm (±3 mm).'),
      summary: L('s = θ / 360 · π · D. Для 56 мм: 175,93 мм за оборот.', 's = θ / 360 · π · D. 56 мм үшін: айналымға 175,93 мм.', 's = θ / 360 · π · D. For 56 mm: 175.93 mm per turn.'),
      minutes: 12,
      practice: 14,
      skills: ['motion', 'variables'],
      steps: [
        theory('arc', L('Градусы в миллиметры', 'Градустан миллиметрге', 'Degrees to millimetres'), L(
          'Колесо за оборот проходит длину окружности: **C = π · D**.\n\n**s = θ / 360 · π · D**, где θ — градусы энкодера, D — диаметр в мм.\n\nПример: D = 56 мм, θ = 720° → 720 / 360 · 175,93 = 351,9 мм.',
          'Дөңгелек бір айналымда шеңбер ұзындығын жүреді: **C = π · D**.\n\n**s = θ / 360 · π · D**, мұнда θ — энкодер градусы, D — мм-дегі диаметр.\n\nМысал: D = 56 мм, θ = 720° → 720 / 360 · 175,93 = 351,9 мм.',
          'A wheel travels its circumference per turn: **C = π · D**.\n\n**s = θ / 360 · π · D**, θ the encoder degrees, D the diameter in mm.\n\nExample: D = 56 mm, θ = 720° → 720 / 360 · 175.93 = 351.9 mm.',
        )),
        choice('predict', L('Прогноз: 2 оборота колеса 56 мм — это…', 'Болжам: 56 мм дөңгелектің 2 айналымы — бұл…', 'Prediction: 2 turns of a 56 mm wheel are…'), [L('≈ 352 мм', '≈ 352 мм', '≈ 352 mm'), L('112 мм', '112 мм', '112 mm'), L('720 мм', '720 мм', '720 mm')], 0, L('2 · 175,93 = 351,9.', '2 · 175,93 = 351,9.', '2 · 175.93 = 351.9.'), 'motion'),
        lab({
          id: 'mm',
          title: L('Путь на экране', 'Экрандағы жол', 'Distance on the screen'),
          task: L('Сейчас экран показывает градусы. Сделай, чтобы он показывал миллиметры.', 'Қазір экран градус көрсетеді. Миллиметр көрсететіндей ет.', 'The screen shows degrees now. Make it show millimetres.'),
          scene: odo({ duration: 4 }),
          program: { lang: 'python', start: SHOW_DEG },
          checks: [matchTruth('shownNum', 'wheelMm', { tol: 3, fail: L('На экране не миллиметры пути.', 'Экранда жол миллиметрі емес.', 'The screen is not the distance in mm.') })],
          hints: [L('Умножь градусы на длину окружности.', 'Градусты шеңбер ұзындығына көбейт.', 'Multiply degrees by the circumference.'), L('И раздели на 360.', 'Және 360-қа бөл.', 'And divide by 360.'), L('· 175,93 / 360.', '· 175,93 / 360.', '· 175.93 / 360.')],
          reference: { config: { program: SHOW_MM } },
          wrong: { config: { program: SHOW_DEG }, why: L('Градусы — это не миллиметры.', 'Градус — миллиметр емес.', 'Degrees are not millimetres.') },
          skill: 'variables',
        }),
        lab({
          id: 'mm2',
          mode: 'transfer',
          title: L('Длина оборота', 'Айналым ұзындығы', 'Length of a turn'),
          task: L('Сколько миллиметров проходит колесо за один оборот?', 'Дөңгелек бір айналымда неше миллиметр жүреді?', 'How many millimetres does the wheel travel in one turn?'),
          scene: odo({ duration: 4 }),
          variants: [{ wheel: 56 }, { wheel: 88 }],
          variantLabels: [L('Колесо 56 мм', 'Дөңгелек 56 мм', 'Wheel 56 mm'), L('Колесо 88 мм', 'Дөңгелек 88 мм', 'Wheel 88 mm')],
          program: { lang: 'python', start: SHOW_MM },
          answers: [numAnswer('c', L('За оборот', 'Айналымға', 'Per turn'), MM)],
          checks: [answerIs('c', 'perTurn', { tol: 0.5 })],
          hints: [L('C = π · D.', 'C = π · D.', 'C = π · D.'), L('π ≈ 3,1416.', 'π ≈ 3,1416.', 'π ≈ 3.1416.'), L('Ответы разные.', 'Жауаптар әртүрлі.', 'The answers differ.')],
          reference: { answers: { c: truth('perTurn') } },
          wrong: { answers: { c: 56 }, answersV: { 1: { c: 88 } }, why: L('Записан диаметр, а не длина окружности.', 'Шеңбер ұзындығы емес, диаметр жазылған.', 'The diameter was written, not the circumference.') },
          skill: 'motion',
        }),
      ],
    },
    // 3
    {
      title: L('Вычислить угол по разности путей', 'Жолдар айырмасы бойынша бұрышты есептеу', 'Heading from the path difference'),
      goal: L('Экран показывает курс в градусах по колёсам (±2°).', 'Экран дөңгелектер бойынша бағытты градуспен көрсетеді (±2°).', 'The screen shows the heading in degrees from the wheels (±2°).'),
      summary: L('h = (s_R − s_L) / колея · 180/π. Колея 112 мм.', 'h = (s_R − s_L) / жол ені · 180/π. Ені 112 мм.', 'h = (s_R − s_L) / track · 180/π. Track 112 mm.'),
      minutes: 13,
      practice: 15,
      skills: ['turns', 'variables'],
      steps: [
        theory('dtheta', L('Поворот из двух путей', 'Екі жолдан бұрылыс', 'A turn from two paths'), L(
          'Когда правое колесо проходит больше левого, робот поворачивает влево.\n\n**h = (s_R − s_L) / b** — в радианах, b = 112 мм (колея). В градусы: · 180 / π.\n\nПример: s_R − s_L = 88 мм → 88 / 112 = 0,786 рад = 45°.',
          'Оң дөңгелек сол жақтағыдан көп жүрсе, робот солға бұрылады.\n\n**h = (s_R − s_L) / b** — радианмен, b = 112 мм (жол ені). Градусқа: · 180 / π.\n\nМысал: s_R − s_L = 88 мм → 88 / 112 = 0,786 рад = 45°.',
          'When the right wheel travels more than the left, the robot turns left.\n\n**h = (s_R − s_L) / b** in radians, b = 112 mm (the track). To degrees: · 180 / π.\n\nExample: s_R − s_L = 88 mm → 88 / 112 = 0.786 rad = 45°.',
        )),
        choice('predict', L('Прогноз: s_R − s_L = 176 мм. Курс?', 'Болжам: s_R − s_L = 176 мм. Бағыт?', 'Prediction: s_R − s_L = 176 mm. Heading?'), [L('90°', '90°', '90°'), L('176°', '176°', '176°'), L('45°', '45°', '45°')], 0, L('176 / 112 = 1,57 рад = 90°.', '176 / 112 = 1,57 рад = 90°.', '176 / 112 = 1.57 rad = 90°.'), 'turns'),
        lab({
          id: 'heading',
          title: L('Курс на экране', 'Экрандағы бағыт', 'Heading on the screen'),
          task: L('Экран показывает разность путей в мм. Сделай, чтобы он показывал курс в градусах.', 'Экран жолдар айырмасын мм-мен көрсетеді. Бағытты градуспен көрсететіндей ет.', 'The screen shows the path difference in mm. Make it show the heading in degrees.'),
          scene: odo({ duration: 3 }),
          program: { lang: 'python', start: TURN_DIFF(true) },
          checks: [matchTruth('shownNum', 'headWheels', { tol: 2, fail: L('На экране не курс в градусах.', 'Экранда градустағы бағыт емес.', 'The screen is not the heading in degrees.') })],
          hints: [L('Раздели разность на колею 112.', 'Айырманы 112 енге бөл.', 'Divide the difference by the 112 track.'), L('Получишь радианы.', 'Радиан аласың.', 'You get radians.'), L('· 180 / math.pi.', '· 180 / math.pi.', '· 180 / math.pi.')],
          reference: { config: { program: TURN_DIFF(false) } },
          wrong: { config: { program: TURN_DIFF(true) }, why: L('Миллиметры разности — ещё не угол.', 'Айырма миллиметрі — әлі бұрыш емес.', 'A difference in mm is not yet an angle.') },
          skill: 'turns',
        }),
        lab({
          id: 'heading2',
          mode: 'transfer',
          title: L('Слабый мотор', 'Әлсіз мотор', 'A weak motor'),
          task: L('У второго робота левый мотор слабее. Формула должна работать для обоих.', 'Екінші роботтың сол моторы әлсіз. Формула екеуіне де жұмыс істеуі керек.', 'The second robot’s left motor is weaker. The formula must work for both.'),
          scene: odo({ duration: 3 }),
          variants: [{ trim: 1 }, { trim: 0.7 }],
          variantLabels: [L('Обычный', 'Қалыпты', 'Normal'), L('Слабый левый', 'Әлсіз сол', 'Weak left')],
          program: { lang: 'python', start: TURN_DIFF(true) },
          checks: [matchTruth('shownNum', 'headWheels', { tol: 2 })],
          hints: [L('Энкодер измеряет то, что колесо сделало.', 'Энкодер дөңгелектің жасағанын өлшейді.', 'The encoder measures what the wheel did.'), L('Формула та же.', 'Формула сол.', 'The same formula.'), L('(sr − sl) / 112 · 180 / π.', '(sr − sl) / 112 · 180 / π.', '(sr − sl) / 112 · 180 / π.')],
          reference: { config: { program: TURN_DIFF(false) } },
          wrong: { config: { program: TURN_DIFF(true) }, why: L('Показаны мм, а не градусы.', 'Градус емес, мм көрсетілген.', 'Millimetres are shown, not degrees.') },
          skill: 'turns',
        }),
      ],
    },
    // 4 — mini-test
    {
      title: L('Обновлять координаты по шагам', 'Координаттарды қадаммен жаңарту', 'Update the coordinates step by step'),
      goal: L('Фоновая задача ведёт x, y по дуге с ошибкой ≤ 15 мм.', 'Фондық тапсырма доға бойымен x, y мәнін ≤ 15 мм қателікпен жүргізеді.', 'A background task tracks x, y along an arc within 15 mm.'),
      summary: L('Каждые 20 мс: x += ds·cos h, y += ds·sin h — h в радианах!', 'Әр 20 мс: x += ds·cos h, y += ds·sin h — h радианмен!', 'Every 20 ms: x += ds·cos h, y += ds·sin h — h in radians!'),
      minutes: 13,
      practice: 16,
      skills: ['variables', 'python'],
      steps: [
        theory('reckon', L('Счисление пути', 'Жолды есептеу', 'Dead reckoning'), L(
          'Кривую разбивают на маленькие прямые шаги.\n\n**x = x + ds · cos(h)**, **y = y + ds · sin(h)**, где ds — шаг пути, мм.\n\n`math.cos` ждёт **радианы**: h · π / 180. Пример: h = 30°, ds = 10 мм → x += 8,66, y += 5,0.',
          'Қисықты кішкентай түзу қадамдарға бөледі.\n\n**x = x + ds · cos(h)**, **y = y + ds · sin(h)**, мұнда ds — жол қадамы, мм.\n\n`math.cos` **радиан** күтеді: h · π / 180. Мысал: h = 30°, ds = 10 мм → x += 8,66, y += 5,0.',
          'A curve is split into tiny straight steps.\n\n**x = x + ds · cos(h)**, **y = y + ds · sin(h)**, ds the step, mm.\n\n`math.cos` expects **radians**: h · π / 180. Example: h = 30°, ds = 10 mm → x += 8.66, y += 5.0.',
        )),
        lab({
          id: 'track',
          title: L('Найди ошибку', 'Қатені тап', 'Find the bug'),
          task: L('Задача track() ведёт координаты, но оценка уходит. Исправь, чтобы ошибка была ≤ 15 мм.', 'track() тапсырмасы координаттарды жүргізеді, бірақ бағалау ауытқиды. Қате ≤ 15 мм болатындай түзет.', 'track() keeps the coordinates but the estimate drifts. Fix it so the error is ≤ 15 mm.'),
          scene: odo({ duration: 3.6 }),
          program: { lang: 'python', start: run2(ARC, tracker('degbug')) },
          checks: [metric('estErr', { max: 15, fail: L('Оценка далеко от настоящего места.', 'Бағалау нақты орыннан алыс.', 'The estimate is far from the real place.') })],
          hints: [L('Сравни ромб оценки и робота на карте.', 'Картадағы бағалау ромбын роботпен салыстыр.', 'Compare the estimate diamond with the robot.'), L('Что получает math.cos?', 'math.cos не алады?', 'What does math.cos receive?'), L('h · math.pi / 180.', 'h · math.pi / 180.', 'h · math.pi / 180.')],
          reference: { config: { program: run2(ARC, tracker('wheels')) } },
          wrong: { config: { program: run2(ARC, tracker('degbug')) }, why: L('Косинус от градусов: направление шагов неверное.', 'Градустан косинус: қадам бағыты қате.', 'Cosine of degrees: the step direction is wrong.') },
          skill: 'python',
        }),
        lab({
          id: 'track2',
          mode: 'transfer',
          title: L('Другой робот', 'Басқа робот', 'Another robot'),
          task: L('Тот же трекер на роботе со слабым левым мотором.', 'Әлсіз сол моторлы роботтағы сол трекер.', 'The same tracker on a robot with a weak left motor.'),
          scene: odo({ duration: 3.6 }),
          variants: [{ trim: 1 }, { trim: 0.6 }],
          variantLabels: [L('Обычный', 'Қалыпты', 'Normal'), L('Слабый левый', 'Әлсіз сол', 'Weak left')],
          program: { lang: 'python', start: run2(ARC, tracker('degbug')) },
          checks: [metric('estErr', { max: 15 })],
          hints: [L('Энкодеры учтут слабый мотор.', 'Энкодерлер әлсіз моторды ескереді.', 'The encoders account for the weak motor.'), L('Исправь радианы.', 'Радианды түзет.', 'Fix the radians.'), L('Проверь оба.', 'Екеуін де тексер.', 'Check both.')],
          reference: { config: { program: run2(ARC, tracker('wheels')) } },
          wrong: { config: { program: run2(ARC, tracker('degbug')) }, why: L('Градусы вместо радиан.', 'Радиан орнына градус.', 'Degrees instead of radians.') },
          skill: 'python',
        }),
        choice('mini-test', L('Мини-тест: робот повернулся на 90° и прошёл 50 мм. Как изменятся x и y?', 'Шағын тест: робот 90°-қа бұрылып, 50 мм жүрді. x пен y қалай өзгереді?', 'Mini-test: the robot turned 90° and went 50 mm. How do x and y change?'), [L('x + 0, y + 50', 'x + 0, y + 50', 'x + 0, y + 50'), L('x + 50, y + 0', 'x + 50, y + 0', 'x + 50, y + 0'), L('x + 50, y + 50', 'x + 50, y + 50', 'x + 50, y + 50')], 0, L('cos 90° = 0, sin 90° = 1.', 'cos 90° = 0, sin 90° = 1.', 'cos 90° = 0, sin 90° = 1.'), 'variables'),
      ],
    },
    // 5
    {
      title: L('Сравнить курс по колёсам и гироскопу', 'Дөңгелектер мен гироскоп бойынша бағытты салыстыру', 'Wheels vs gyro heading'),
      goal: L('Назвать настоящий курс после проезда по скользкой полосе (±3°).', 'Тайғақ жолақтан өткен соң нақты бағытты атау (±3°).', 'Give the real heading after a slippery strip (±3°).'),
      summary: L('Колёса считают свой поворот, а не робота: при проскальзывании врут. Гироскоп меряет поворот корпуса.', 'Дөңгелектер роботтың емес, өз айналымын санайды: сырғығанда өтірік айтады. Гироскоп корпус бұрылысын өлшейді.', 'Wheels count their own turning, not the robot’s: slipping makes them lie. The gyro measures the body’s turn.'),
      minutes: 12,
      practice: 15,
      skills: ['gyro', 'sensor-color'],
      steps: [
        theory('compare', L('Два свидетеля', 'Екі куә', 'Two witnesses'), L(
          'Левое колесо попало на лёд и буксует: крутится, но едет меньше. Робот уходит влево, а энкодеры говорят «прямо».\n\nГироскоп меряет **поворот корпуса**: h = yaw / 10 (децигра­дусы в градусы).\n\nПример: колёса 0°, гироскоп 14,5° → робот повернул на 14,5°.',
          'Сол дөңгелек мұзға түсіп, бос айналады: айналады, бірақ аз жүреді. Робот солға кетеді, ал энкодерлер «тура» дейді.\n\nГироскоп **корпус бұрылысын** өлшейді: h = yaw / 10 (децигра­дустан градусқа).\n\nМысал: дөңгелектер 0°, гироскоп 14,5° → робот 14,5°-қа бұрылды.',
          'The left wheel hits ice and spins: it turns but moves less. The robot veers left while the encoders say “straight”.\n\nThe gyro measures **the body’s turn**: h = yaw / 10 (decidegrees to degrees).\n\nExample: wheels 0°, gyro 14.5° → the robot turned 14.5°.',
        )),
        choice('predict', L('Прогноз: буксует левое колесо. Робот уйдёт…', 'Болжам: сол дөңгелек бос айналады. Робот кетеді…', 'Prediction: the left wheel slips. The robot veers…'), [L('влево', 'солға', 'left'), L('вправо', 'оңға', 'right'), L('никуда', 'ешқайда', 'nowhere')], 0, L('Левая сторона отстаёт — поворот влево.', 'Сол жақ қалып қояды — солға бұрылыс.', 'The left side lags — a left turn.'), 'gyro'),
        lab({
          id: 'gyro',
          mode: 'experiment',
          title: L('Кто прав', 'Кім дұрыс', 'Who is right'),
          task: L('Программа печатает курс по колёсам и по гироскопу. Запиши настоящий курс в конце.', 'Бағдарлама дөңгелектер мен гироскоп бойынша бағытты басып шығарады. Соңындағы нақты бағытты жаз.', 'The program prints the heading by wheels and by gyro. Write the real heading at the end.'),
          scene: odo({ slip: [{ x0: 200, x1: 500, k: 0.85, side: 'left' }], duration: 3.6 }),
          program: { lang: 'python', start: BOTH_HEADINGS },
          answers: [numAnswer('h', L('Курс', 'Бағыт', 'Heading'), DEG)],
          checks: [answerIs('h', 'heading', { tol: 3 })],
          hints: [L('Открой журнал печати.', 'Басып шығару журналын аш.', 'Open the print log.'), L('Колёса показывают 0.', 'Дөңгелектер 0 көрсетеді.', 'The wheels show 0.'), L('Верь гироскопу.', 'Гироскопқа сен.', 'Trust the gyro.')],
          reference: { answers: { h: truth('heading') } },
          wrong: { answers: { h: truth('headWheels') }, why: L('Взят курс по колёсам, а они буксовали.', 'Дөңгелектер бағыты алынды, ал олар бос айналды.', 'The wheel heading was taken, but they slipped.') },
          skill: 'gyro',
        }),
        lab({
          id: 'gyro2',
          mode: 'transfer',
          title: L('Лёд справа', 'Оң жақта мұз', 'Ice on the right'),
          task: L('Теперь буксует то левое, то правое колесо. Запиши настоящий курс.', 'Енді біресе сол, біресе оң дөңгелек бос айналады. Нақты бағытты жаз.', 'Now the left or the right wheel slips. Write the real heading.'),
          scene: odo({ duration: 3.6 }),
          variants: [{ slip: [{ x0: 200, x1: 500, k: 0.8, side: 'left' }] }, { slip: [{ x0: 200, x1: 500, k: 0.85, side: 'right' }] }],
          variantLabels: [L('Лёд слева', 'Сол жақта мұз', 'Ice left'), L('Лёд справа', 'Оң жақта мұз', 'Ice right')],
          program: { lang: 'python', start: BOTH_HEADINGS },
          answers: [numAnswer('h', L('Курс', 'Бағыт', 'Heading'), DEG)],
          checks: [answerIs('h', 'heading', { tol: 3 })],
          hints: [L('Справа — минус.', 'Оң жақ — минус.', 'Right is minus.'), L('Гироскоп.', 'Гироскоп.', 'The gyro.'), L('Ответы разных знаков.', 'Жауаптар әртүрлі таңбалы.', 'The answers have different signs.')],
          reference: { answers: { h: truth('heading') } },
          wrong: { answers: { h: 0 }, answersV: { 1: { h: 0 } }, why: L('Колёса «не видят» ухода.', 'Дөңгелектер ауытқуды «көрмейді».', 'The wheels do not “see” the veer.') },
          skill: 'gyro',
        }),
      ],
    },
    // 6
    {
      title: L('Найти участок скольжения', 'Сырғу учаскесін табу', 'Find the slip section'),
      goal: L('По графикам колёс и датчика расстояния найти длину скользкого участка (±40 мм).', 'Дөңгелектер мен қашықтық датчигі графиктері бойынша тайғақ учаске ұзындығын табу (±40 мм).', 'From the wheel and distance graphs find the length of the slippery section (±40 mm).'),
      summary: L('Внешний ориентир (стена) показывает настоящее движение; разница с колёсами — проскальзывание.', 'Сыртқы бағдар (қабырға) нақты қозғалысты көрсетеді; дөңгелектермен айырма — сырғу.', 'An outside reference (the wall) shows real motion; the gap to the wheels is slip.'),
      minutes: 13,
      practice: 15,
      skills: ['sensor-distance', 'calibration'],
      steps: [
        theory('slip-rule', L('Колёса крутятся, а стена не приближается', 'Дөңгелектер айналады, бірақ қабырға жақындамайды', 'The wheels turn, the wall does not come closer'), L(
          'На ровном полу: колёса прошли 100 мм — до стены стало на 100 мм меньше.\n\nНа скользком участке колёса проходят больше, чем робот: **Δs_колёс > |Δd_стены|**.\n\nДлина участка — насколько **приблизилась стена**, пока графики расходились. Пример: стена 900 → 600 мм — участок 300 мм.',
          'Тегіс еденде: дөңгелектер 100 мм жүрсе — қабырғаға дейін 100 мм азаяды.\n\nТайғақ учаскеде дөңгелектер роботтан көп жүреді: **Δs_дөңг > |Δd_қабырға|**.\n\nУчаске ұзындығы — графиктер алшақтағанда **қабырға қаншалықты жақындағаны**. Мысал: қабырға 900 → 600 мм — учаске 300 мм.',
          'On an even floor: the wheels go 100 mm — the wall comes 100 mm closer.\n\nOn a slippery section the wheels travel more than the robot: **Δs_wheels > |Δd_wall|**.\n\nThe section length is how far **the wall came closer** while the graphs diverged. Example: wall 900 → 600 mm — a 300 mm section.',
        )),
        lab({
          id: 'slip',
          mode: 'experiment',
          title: L('Где лёд', 'Мұз қайда', 'Where the ice is'),
          task: L('Робот едет к стене. Найди по графикам длину скользкого участка в мм.', 'Робот қабырғаға жүреді. Графиктер бойынша тайғақ учаске ұзындығын мм-мен тап.', 'The robot drives to the wall. Find the slippery section length in mm from the graphs.'),
          scene: odo({ wall: 1300, slip: [{ x0: 250, x1: 550, k: 0.5 }], duration: 7.5 }),
          program: { lang: 'python', start: STRAIGHT_WALL },
          answers: [numAnswer('len', L('Длина участка', 'Учаске ұзындығы', 'Section length'), MM)],
          checks: [answerIs('len', 'slipLen', { tol: 40 })],
          hints: [L('Найди, где наклоны графиков разошлись.', 'Графиктер көлбеуі қай жерде алшақтағанын тап.', 'Find where the slopes diverged.'), L('Возьми расстояние до стены в начале и в конце этого участка.', 'Осы учаскенің басы мен соңындағы қабырғаға дейінгі қашықтықты ал.', 'Take the wall distance at its start and end.'), L('Разница — длина льда.', 'Айырма — мұз ұзындығы.', 'The difference is the ice length.')],
          reference: { answers: { len: truth('slipLen') } },
          wrong: { answers: { len: 600 }, why: L('Взят путь колёс на участке — они буксовали.', 'Учаскедегі дөңгелек жолы алынды — олар бос айналды.', 'The wheel path over the section was taken — they slipped.') },
          skill: 'sensor-distance',
        }),
        lab({
          id: 'slip2',
          mode: 'transfer',
          title: L('Короткий и длинный', 'Қысқа және ұзын', 'Short and long'),
          task: L('Два пола с разным льдом. Найди длину скользкого участка.', 'Мұзы әртүрлі екі еден. Тайғақ учаске ұзындығын тап.', 'Two floors with different ice. Find the slippery length.'),
          scene: odo({ wall: 1300, duration: 7.5 }),
          variants: [{ slip: [{ x0: 300, x1: 450, k: 0.5 }] }, { slip: [{ x0: 200, x1: 650, k: 0.6 }] }],
          variantLabels: [L('Пол 1', '1-еден', 'Floor 1'), L('Пол 2', '2-еден', 'Floor 2')],
          program: { lang: 'python', start: STRAIGHT_WALL },
          answers: [numAnswer('len', L('Длина участка', 'Учаске ұзындығы', 'Section length'), MM)],
          checks: [answerIs('len', 'slipLen', { tol: 40 })],
          hints: [L('По стене, не по колёсам.', 'Дөңгелектер емес, қабырға бойынша.', 'By the wall, not the wheels.'), L('Изменение расстояния.', 'Қашықтықтың өзгеруі.', 'The change of distance.'), L('Ответы разные.', 'Жауаптар әртүрлі.', 'The answers differ.')],
          reference: { answers: { len: truth('slipLen') } },
          wrong: { answers: { len: 300 }, answersV: { 1: { len: 300 } }, why: L('Взят ответ прошлого опыта.', 'Алдыңғы тәжірибенің жауабы алынды.', 'The last answer was reused.') },
          skill: 'calibration',
        }),
      ],
    },
    // 7
    {
      title: L('Выбрать надёжное измерение', 'Сенімді өлшемді таңдау', 'Choose the reliable measurement'),
      goal: L('На скользком полу робот поворачивается на 90° ± 4°.', 'Тайғақ еденде робот 90° ± 4°-қа бұрылады.', 'On a slippery floor the robot turns 90° ± 4°.'),
      summary: L('Для поворота доверяем гироскопу: он не зависит от сцепления колёс.', 'Бұрылыс үшін гироскопқа сенеміз: ол дөңгелек ілінісуіне тәуелсіз.', 'Trust the gyro for turning: it does not depend on wheel grip.'),
      minutes: 12,
      practice: 15,
      skills: ['gyro', 'turns'],
      steps: [
        theory('trust', L('Кому верить', 'Кімге сену', 'Whom to trust'), L(
          'Поворот на месте по колёсам: «правое +176 мм, левое −176 мм → 180°». На скользком полу колёса провернутся, а корпус повернётся меньше.\n\n**Правило**: курс — от гироскопа, путь — от колёс (на прямой).\n\nПример: сцепление 0,7 → вместо 90° выйдет 63°.',
          'Орнында бұрылу дөңгелектер бойынша: «оң +176 мм, сол −176 мм → 180°». Тайғақ еденде дөңгелектер бос айналады, корпус аз бұрылады.\n\n**Ереже**: бағыт — гироскоптан, жол — дөңгелектерден (түзуде).\n\nМысал: ілінісу 0,7 → 90° орнына 63° шығады.',
          'A spin turn by the wheels: “right +176 mm, left −176 mm → 180°”. On a slippery floor the wheels spin through and the body turns less.\n\n**Rule**: heading from the gyro, distance from the wheels (on straights).\n\nExample: grip 0.7 → 63° instead of 90°.',
        )),
        choice('predict', L('Прогноз: поворот по колёсам на льду с k = 0,5 до «90°». Настоящий угол?', 'Болжам: k = 0,5 мұзда дөңгелектер бойынша «90°»-қа бұрылыс. Нақты бұрыш?', 'Prediction: a wheel-based “90°” turn on ice with k = 0.5. Real angle?'), [L('45°', '45°', '45°'), L('90°', '90°', '90°'), L('180°', '180°', '180°')], 0, L('90 · 0,5 = 45.', '90 · 0,5 = 45.', '90 · 0.5 = 45.'), 'gyro'),
        lab({
          id: 'turn',
          title: L('Ровно 90°', 'Дәл 90°', 'Exactly 90°'),
          task: L('Робот стоит на льду и поворачивается по колёсам. Сделай поворот на 90° ± 4°.', 'Робот мұзда тұр және дөңгелектер бойынша бұрылады. 90° ± 4° бұрылыс жаса.', 'The robot is on ice and turns by the wheels. Make a 90° ± 4° turn.'),
          scene: odo({ slip: [{ x0: -200, x1: 200, k: 0.7 }], duration: 4 }),
          program: { lang: 'python', start: turnBy('wheels') },
          checks: [metric('headEnd', { min: 86, max: 94, fail: L('Поворот не 90° ± 4°.', 'Бұрылыс 90° ± 4° емес.', 'The turn is not 90° ± 4°.') })],
          hints: [L('Колёса буксуют.', 'Дөңгелектер бос айналады.', 'The wheels slip.'), L('Читай курс с гироскопа.', 'Бағытты гироскоптан оқы.', 'Read the heading from the gyro.'), L('motion_sensor.tilt_angles()[0] / 10.', 'motion_sensor.tilt_angles()[0] / 10.', 'motion_sensor.tilt_angles()[0] / 10.')],
          reference: { config: { program: turnBy('gyro') } },
          wrong: { config: { program: turnBy('wheels') }, why: L('По колёсам на льду робот недоворачивает.', 'Мұзда дөңгелектер бойынша робот толық бұрылмайды.', 'By the wheels on ice the robot under-turns.') },
          skill: 'gyro',
        }),
        lab({
          id: 'turn2',
          mode: 'transfer',
          title: L('Лёд и паркет', 'Мұз және паркет', 'Ice and parquet'),
          task: L('Одна программа поворота для льда и для обычного пола.', 'Мұз бен қалыпты еденге бір бұрылыс бағдарламасы.', 'One turning program for ice and a normal floor.'),
          scene: odo({ duration: 4 }),
          variants: [{ slip: [{ x0: -200, x1: 200, k: 0.6 }] }, { slip: [] }],
          variantLabels: [L('Лёд', 'Мұз', 'Ice'), L('Паркет', 'Паркет', 'Parquet')],
          program: { lang: 'python', start: turnBy('wheels') },
          checks: [metric('headEnd', { min: 86, max: 94 })],
          hints: [L('Гироскоп работает на обоих.', 'Гироскоп екеуінде де жұмыс істейді.', 'The gyro works on both.'), L('Сбрось yaw перед поворотом.', 'Бұрылыс алдында yaw нөлде.', 'Reset yaw before turning.'), L('Останов при ≥ 90.', '≥ 90 болғанда тоқта.', 'Stop at ≥ 90.')],
          reference: { config: { program: turnBy('gyro') } },
          wrong: { config: { program: turnBy('wheels') }, why: L('На льду поворот по колёсам мал.', 'Мұзда дөңгелектер бойынша бұрылыс аз.', 'On ice the wheel-based turn falls short.') },
          skill: 'turns',
        }),
      ],
    },
    // 8 — mini-test
    {
      title: L('Скорректировать одну координату по линии', 'Бір координатаны сызық бойынша түзету', 'Correct one coordinate on a line'),
      goal: L('После скользкого участка оценка x ошибается не больше чем на 15 мм.', 'Тайғақ учаскеден кейін x бағалауы 15 мм-ден артық қателеспейді.', 'After a slippery section the x estimate is off by at most 15 mm.'),
      summary: L('Метка в известном месте: x = x_метки − 60 (датчик впереди оси).', 'Белгілі жердегі белгі: x = x_белгі − 60 (датчик осьтен алда).', 'A mark at a known place: x = x_mark − 60 (the sensor is ahead of the axle).'),
      minutes: 13,
      practice: 15,
      skills: ['sensor-color', 'variables'],
      steps: [
        theory('mark', L('Метка на полу', 'Едендегі белгі', 'A mark on the floor'), L(
          'Чёрная линия лежит на **x = 600 мм** от старта. Когда датчик цвета её видит, мы точно знаем, где робот.\n\nДатчик стоит на **60 мм впереди оси**: x_оси = 600 − 60 = 540.\n\nОшибка колёс до линии стирается; после линии — копится заново, но с нуля.',
          'Қара сызық бастаудан **x = 600 мм** жерде. Түс датчигі оны көргенде, роботтың қайда екенін нақты білеміз.\n\nДатчик **осьтен 60 мм алда**: x_ось = 600 − 60 = 540.\n\nСызыққа дейінгі дөңгелек қатесі өшеді; сызықтан кейін — қайта жиналады, бірақ нөлден.',
          'A black line lies at **x = 600 mm** from the start. When the color sensor sees it we know exactly where the robot is.\n\nThe sensor is **60 mm ahead of the axle**: x_axle = 600 − 60 = 540.\n\nThe wheel error up to the line is wiped; after it, error builds again from zero.',
        )),
        lab({
          id: 'line',
          title: L('Поправка по линии', 'Сызық бойынша түзету', 'Correct on the line'),
          task: L('Колёса буксуют на участке 100–400 мм. Добавь в track() поправку x по линии на 600 мм.', 'Дөңгелектер 100–400 мм учаскеде бос айналады. track()-қа 600 мм-дегі сызық бойынша x түзетуін қос.', 'The wheels slip at 100–400 mm. Add an x correction at the 600 mm line to track().'),
          scene: odo({ slip: [{ x0: 100, x1: 400, k: 0.7 }], lines: [600], duration: 8 }),
          program: { lang: 'python', start: run2(TO_900, tracker('wheels')) },
          checks: [metric('xErr', { max: 15, fail: L('Оценка x ошибается больше 15 мм.', 'x бағалауы 15 мм-ден көп қателеседі.', 'The x estimate is off by more than 15 mm.') })],
          hints: [L('Проверяй color_sensor.reflection(port.A) < 30.', 'color_sensor.reflection(port.A) < 30 тексер.', 'Check color_sensor.reflection(port.A) < 30.'), L('Задай x на линии.', 'Сызықта x орнат.', 'Set x on the line.'), L('Не забудь 60 мм до датчика.', 'Датчикке дейінгі 60 мм-ді ұмытпа.', 'Remember the 60 mm to the sensor.')],
          reference: { config: { program: run2(TO_900, tracker('wheels', LINE_FIX(540))) } },
          wrong: { config: { program: run2(TO_900, tracker('wheels', LINE_FIX(600))) }, why: L('x = 600 — это место датчика, а не оси.', 'x = 600 — осьтің емес, датчиктің орны.', 'x = 600 is where the sensor is, not the axle.') },
          skill: 'sensor-color',
        }),
        lab({
          id: 'line2',
          mode: 'transfer',
          title: L('Разный лёд', 'Әртүрлі мұз', 'Different ice'),
          task: L('Поправка должна работать при любом льде до линии.', 'Түзету сызыққа дейінгі кез келген мұзда жұмыс істеуі керек.', 'The correction must work whatever ice comes before the line.'),
          scene: odo({ lines: [600], duration: 8 }),
          variants: [{ slip: [{ x0: 100, x1: 400, k: 0.85 }] }, { slip: [{ x0: 50, x1: 500, k: 0.6 }] }],
          variantLabels: [L('Немного льда', 'Аздап мұз', 'A little ice'), L('Много льда', 'Көп мұз', 'Lots of ice')],
          program: { lang: 'python', start: run2(TO_900, tracker('wheels')) },
          checks: [metric('xErr', { max: 15 })],
          hints: [L('Поправка стирает всю ошибку до линии.', 'Түзету сызыққа дейінгі бүкіл қатені өшіреді.', 'The correction wipes all error before the line.'), L('x = 540 на линии.', 'Сызықта x = 540.', 'x = 540 on the line.'), L('Только один раз.', 'Тек бір рет.', 'Only once.')],
          reference: { config: { program: run2(TO_900, tracker('wheels', LINE_FIX(540))) } },
          wrong: { config: { program: run2(TO_900, tracker('wheels')) }, why: L('Без поправки ошибка льда остаётся.', 'Түзетусіз мұз қатесі қалады.', 'Without correction the ice error stays.') },
          skill: 'variables',
        }),
        choice('mini-test', L('Мини-тест: датчик впереди оси на 60 мм увидел линию на 600. Курс 0°. x оси?', 'Шағын тест: осьтен 60 мм алдағы датчик 600-дегі сызықты көрді. Бағыт 0°. Ось x?', 'Mini-test: a sensor 60 mm ahead sees the line at 600. Heading 0°. Axle x?'), [L('540', '540', '540'), L('600', '600', '600'), L('660', '660', '660')], 0, L('Ось позади датчика: 600 − 60.', 'Ось датчиктен артта: 600 − 60.', 'The axle is behind the sensor: 600 − 60.'), 'sensor-color'),
      ],
    },
    // 9
    {
      title: L('Уточнить положение по стене', 'Қабырға бойынша орынды нақтылау', 'Refine the position by a wall'),
      goal: L('После остановки x пересчитан по стене с ошибкой ≤ 10 мм.', 'Тоқтағаннан кейін x қабырға бойынша ≤ 10 мм қателікпен қайта есептелді.', 'After stopping, x is recomputed from the wall within 10 mm.'),
      summary: L('x = x_стены − d − 80 (датчик впереди оси на 80 мм).', 'x = x_қабырға − d − 80 (датчик осьтен 80 мм алда).', 'x = x_wall − d − 80 (the sensor is 80 mm ahead of the axle).'),
      minutes: 12,
      practice: 15,
      skills: ['sensor-distance', 'variables'],
      steps: [
        theory('wall-rule', L('Стена как линейка', 'Қабырға сызғыш ретінде', 'A wall as a ruler'), L(
          'Стена стоит на **x = 1000 мм**. Датчик расстояния меряет d от себя до стены.\n\n**x_оси = 1000 − d − 80**, потому что датчик на 80 мм впереди оси.\n\nПример: d = 70 мм → x = 1000 − 70 − 80 = 850 мм.',
          'Қабырға **x = 1000 мм** жерде тұр. Қашықтық датчигі өзінен қабырғаға дейінгі d-ні өлшейді.\n\n**x_ось = 1000 − d − 80**, себебі датчик осьтен 80 мм алда.\n\nМысал: d = 70 мм → x = 1000 − 70 − 80 = 850 мм.',
          'The wall stands at **x = 1000 mm**. The distance sensor measures d from itself to the wall.\n\n**x_axle = 1000 − d − 80**, because the sensor is 80 mm ahead of the axle.\n\nExample: d = 70 mm → x = 1000 − 70 − 80 = 850 mm.',
        )),
        choice('predict', L('Прогноз: d = 120 мм. x оси?', 'Болжам: d = 120 мм. Ось x?', 'Prediction: d = 120 mm. Axle x?'), [L('800', '800', '800'), L('880', '880', '880'), L('1120', '1120', '1120')], 0, L('1000 − 120 − 80 = 800.', '1000 − 120 − 80 = 800.', '1000 − 120 − 80 = 800.'), 'sensor-distance'),
        lab({
          id: 'wall',
          title: L('Поправка по стене', 'Қабырға бойынша түзету', 'Wall correction'),
          task: L('Робот едет к стене на 1000 мм и останавливается. Пересчитай x по стене так, чтобы ошибка была ≤ 10 мм.', 'Робот 1000 мм-дегі қабырғаға жүріп, тоқтайды. Қате ≤ 10 мм болатындай x-ті қабырға бойынша қайта есепте.', 'The robot drives toward the wall at 1000 mm and stops. Recompute x from the wall within 10 mm.'),
          scene: odo({ wall: 1000, slip: [{ x0: 200, x1: 500, k: 0.7 }], duration: 8 }),
          program: { lang: 'python', start: TO_WALL('none') },
          checks: [metric('xErr', { max: 10, fail: L('Оценка x ошибается больше 10 мм.', 'x бағалауы 10 мм-ден көп қателеседі.', 'The x estimate is off by more than 10 mm.') })],
          hints: [L('В конце drive() задай x по датчику.', 'drive() соңында x-ті датчик бойынша орнат.', 'At the end of drive() set x from the sensor.'), L('Нужен global x.', 'global x керек.', 'You need global x.'), L('1000 − d − 80.', '1000 − d − 80.', '1000 − d − 80.')],
          reference: { config: { program: TO_WALL('offset') } },
          wrong: { config: { program: TO_WALL('raw') }, why: L('Забыт вынос датчика 80 мм.', 'Датчиктің 80 мм алда тұруы ұмытылды.', 'The sensor’s 80 mm offset was forgotten.') },
          skill: 'sensor-distance',
        }),
        lab({
          id: 'wall2',
          mode: 'transfer',
          title: L('С льдом и без', 'Мұзбен және мұзсыз', 'With and without ice'),
          task: L('Поправка должна работать на любом полу.', 'Түзету кез келген еденде жұмыс істеуі керек.', 'The correction must work on any floor.'),
          scene: odo({ wall: 1000, duration: 8 }),
          variants: [{ slip: [] }, { slip: [{ x0: 100, x1: 600, k: 0.6 }] }],
          variantLabels: [L('Без льда', 'Мұзсыз', 'No ice'), L('Лёд', 'Мұз', 'Ice')],
          program: { lang: 'python', start: TO_WALL('none') },
          checks: [metric('xErr', { max: 10 })],
          hints: [L('Стена не зависит от льда.', 'Қабырға мұзға тәуелсіз.', 'The wall does not care about ice.'), L('Та же формула.', 'Сол формула.', 'The same formula.'), L('− 80.', '− 80.', '− 80.')],
          reference: { config: { program: TO_WALL('offset') } },
          wrong: { config: { program: TO_WALL('none') }, why: L('Без поправки на льду x врёт.', 'Түзетусіз мұзда x өтірік.', 'Without correction x is wrong on ice.') },
          skill: 'variables',
        }),
      ],
    },
    // 10
    {
      title: L('Оценить накопленную ошибку', 'Жинақталған қатені бағалау', 'Estimate the accumulated error'),
      goal: L('Назвать ошибку оценки после квадрата: расстояние между ромбом и роботом (±10 мм).', 'Шаршыдан кейінгі бағалау қатесін атау: ромб пен робот арасындағы қашықтық (±10 мм).', 'Give the estimate error after the square: the distance between the diamond and the robot (±10 mm).'),
      summary: L('Ошибка = √((x_оц − x)² + (y_оц − y)²). Без меток она только растёт.', 'Қате = √((x_бағ − x)² + (y_бағ − y)²). Белгісіз ол тек өседі.', 'Error = √((x_est − x)² + (y_est − y)²). Without marks it only grows.'),
      minutes: 13,
      practice: 15,
      skills: ['calibration', 'variables'],
      steps: [
        theory('drift', L('Ошибка копится', 'Қате жиналады', 'Error builds up'), L(
          'Каждый поворот по колёсам ошибается на долю градуса, а ошибка курса потом «разворачивает» весь путь.\n\n**e = √(Δx² + Δy²)**, мм.\n\nПример: оценка (20, 5), робот (8, −11) → √(144 + 256) = 20 мм.',
          'Дөңгелектер бойынша әр бұрылыс градустың бір бөлігіне қателеседі, ал бағыт қатесі кейін бүкіл жолды «бұрады».\n\n**e = √(Δx² + Δy²)**, мм.\n\nМысал: бағалау (20, 5), робот (8, −11) → √(144 + 256) = 20 мм.',
          'Each wheel-based turn is off by a fraction of a degree, and the heading error then “rotates” the whole path.\n\n**e = √(Δx² + Δy²)**, mm.\n\nExample: estimate (20, 5), robot (8, −11) → √(144 + 256) = 20 mm.',
        )),
        lab({
          id: 'err',
          mode: 'experiment',
          title: L('Квадрат', 'Шаршы', 'A square'),
          task: L('Робот проходит квадрат 400 мм по слегка скользкому полу. Найди ошибку оценки в конце.', 'Робот сәл тайғақ еденмен 400 мм шаршы жүреді. Соңындағы бағалау қатесін тап.', 'The robot drives a 400 mm square on a slightly slippery floor. Find the estimate error at the end.'),
          scene: odo({ slip: [{ x0: -1000, x1: 1000, k: 0.93, side: 'left' }], duration: 18 }),
          program: { lang: 'python', start: SQUARE },
          answers: [numAnswer('e', L('Ошибка', 'Қате', 'Error'), MM)],
          checks: [answerIs('e', 'estErr', { tol: 10 })],
          hints: [L('x, y оценки — в панели переменных.', 'Бағалаудың x, y мәні — айнымалылар панелінде.', 'The estimate x, y are in the variables panel.'), L('Настоящие — под картой.', 'Нақтылары — картаның астында.', 'The real ones are under the map.'), L('√(Δx² + Δy²).', '√(Δx² + Δy²).', '√(Δx² + Δy²).')],
          reference: { answers: { e: truth('estErr') } },
          wrong: { answers: { e: 0 }, why: L('Оценка не совпадает с роботом.', 'Бағалау роботпен сәйкес емес.', 'The estimate does not match the robot.') },
          skill: 'calibration',
        }),
        lab({
          id: 'err2',
          mode: 'transfer',
          title: L('Сильнее скользит', 'Қаттырақ сырғиды', 'More slip'),
          task: L('Тот же квадрат на двух полах. Найди ошибку.', 'Екі едендегі сол шаршы. Қатені тап.', 'The same square on two floors. Find the error.'),
          scene: odo({ duration: 18 }),
          variants: [{ slip: [{ x0: -1000, x1: 1000, k: 0.97, side: 'left' }] }, { slip: [{ x0: -1000, x1: 1000, k: 0.88, side: 'left' }] }],
          variantLabels: [L('Пол 1', '1-еден', 'Floor 1'), L('Пол 2', '2-еден', 'Floor 2')],
          program: { lang: 'python', start: SQUARE },
          answers: [numAnswer('e', L('Ошибка', 'Қате', 'Error'), MM)],
          checks: [answerIs('e', 'estErr', { tol: 10 })],
          hints: [L('Скользче — ошибка больше.', 'Тайғағырақ — қате көп.', 'More slip — more error.'), L('Считай для каждого пола.', 'Әр еденге есепте.', 'Compute for each floor.'), L('√(Δx² + Δy²).', '√(Δx² + Δy²).', '√(Δx² + Δy²).')],
          reference: { answers: { e: truth('estErr') } },
          wrong: { answers: { e: 15 }, answersV: { 1: { e: 15 } }, why: L('Одна и та же ошибка на разных полах.', 'Әртүрлі еденде бірдей қате.', 'The same error on different floors.') },
          skill: 'calibration',
        }),
      ],
    },
    // 11
    {
      title: L('Продолжить путь при потере одного датчика', 'Бір датчик жоғалғанда жолды жалғастыру', 'Go on after losing a sensor'),
      goal: L('Гироскоп «замерзает» на 2,5 с; оценка курса в конце ошибается не больше 5°.', 'Гироскоп 2,5 с-та «қатып» қалады; соңындағы бағыт бағалауы 5°-тан аспайды.', 'The gyro freezes at 2.5 s; the heading estimate at the end is within 5°.'),
      summary: L('Признак потери: колёса говорят «поворачиваем», а гироскоп не меняется. Тогда курс ведём по колёсам.', 'Жоғалту белгісі: дөңгелектер «бұрыламыз» дейді, ал гироскоп өзгермейді. Сонда бағытты дөңгелектер бойынша жүргіземіз.', 'Sign of loss: the wheels say “turning” but the gyro does not change. Then track the heading by the wheels.'),
      minutes: 13,
      practice: 16,
      skills: ['gyro', 'conditions'],
      steps: [
        theory('fallback', L('Запасной план', 'Қосалқы жоспар', 'Plan B'), L(
          'Датчик может отключиться: провод, удар, сбой. Программа не должна «верить» застывшему числу.\n\n**Если |Δh_колёс| > 0,3° за шаг, а гироскоп не изменился — он потерян.**\n\nДальше: h = h + Δh_колёс. Хуже гироскопа, но лучше, чем стоять на месте.',
          'Датчик ажырауы мүмкін: сым, соққы, ақау. Бағдарлама қатып қалған санға «сенбеуі» керек.\n\n**Қадамда |Δh_дөңг| > 0,3°, ал гироскоп өзгермесе — ол жоғалды.**\n\nОдан әрі: h = h + Δh_дөңг. Гироскоптан нашар, бірақ орында тұрғаннан жақсы.',
          'A sensor can drop out: a cable, a knock, a fault. The program must not trust a frozen number.\n\n**If |Δh_wheels| > 0.3° per step but the gyro did not change — it is lost.**\n\nThen: h = h + Δh_wheels. Worse than the gyro, better than giving up.',
        )),
        choice('predict', L('Прогноз: гироскоп застыл, робот повернул на 90°. Курс по гироскопу…', 'Болжам: гироскоп қатты, робот 90°-қа бұрылды. Гироскоп бойынша бағыт…', 'Prediction: the gyro froze; the robot turned 90°. The gyro heading…'), [L('остался прежним', 'бұрынғыдай қалды', 'stayed the same'), L('стал 90°', '90° болды', 'became 90°'), L('стал ошибкой', 'қате болды', 'became an error')], 0, L('Застывший датчик повторяет последнее число.', 'Қатқан датчик соңғы санды қайталайды.', 'A frozen sensor repeats its last number.'), 'gyro'),
        lab({
          id: 'lost',
          title: L('Гироскоп пропал', 'Гироскоп жоғалды', 'The gyro is gone'),
          task: L('Трекер берёт курс только с гироскопа. Добавь распознавание потери и переход на колёса.', 'Трекер бағытты тек гироскоптан алады. Жоғалтуды тану және дөңгелектерге көшуді қос.', 'The tracker takes the heading only from the gyro. Add loss detection and a switch to the wheels.'),
          scene: odo({ gyroLost: 2.5, duration: 6 }),
          program: { lang: 'python', start: run2(L_ROUTE, tracker('gyro')) },
          checks: [metric('headErr', { max: 5, fail: L('Курс оценки ошибается больше 5°.', 'Бағалау бағыты 5°-тан көп қателеседі.', 'The estimated heading is off by more than 5°.') })],
          hints: [L('Сравнивай гироскоп с прошлым значением.', 'Гироскопты алдыңғы мәнмен салыстыр.', 'Compare the gyro with its last value.'), L('Нужен флаг lost.', 'lost жалаушасы керек.', 'You need a lost flag.'), L('После потери: h = h + dhw.', 'Жоғалғаннан кейін: h = h + dhw.', 'After the loss: h = h + dhw.')],
          reference: { config: { program: run2(L_ROUTE, tracker('fallback')) } },
          wrong: { config: { program: run2(L_ROUTE, tracker('gyro')) }, why: L('Курс застыл вместе с гироскопом: поворот не учтён.', 'Бағыт гироскоппен бірге қатты: бұрылыс ескерілмеді.', 'The heading froze with the gyro: the turn is missed.') },
          skill: 'conditions',
        }),
        lab({
          id: 'lost2',
          mode: 'transfer',
          title: L('Рано и поздно', 'Ерте және кеш', 'Early and late'),
          task: L('Гироскоп пропадает в разное время — или не пропадает совсем.', 'Гироскоп әр уақытта жоғалады — немесе мүлде жоғалмайды.', 'The gyro drops out at different times — or not at all.'),
          scene: odo({ duration: 6 }),
          variants: [{ gyroLost: 1 }, { gyroLost: 99 }],
          variantLabels: [L('Рано', 'Ерте', 'Early'), L('Не пропал', 'Жоғалмады', 'Never lost')],
          program: { lang: 'python', start: run2(L_ROUTE, tracker('gyro')) },
          checks: [metric('headErr', { max: 5 })],
          hints: [L('Без потери верь гироскопу.', 'Жоғалмаса гироскопқа сен.', 'Without a loss trust the gyro.'), L('Переход только по признаку.', 'Тек белгі бойынша көшу.', 'Switch only on the sign.'), L('Проверь оба.', 'Екеуін де тексер.', 'Check both.')],
          reference: { config: { program: run2(L_ROUTE, tracker('fallback')) } },
          wrong: { config: { program: run2(L_ROUTE, tracker('gyro')) }, why: L('Ранняя потеря не замечена.', 'Ерте жоғалту байқалмады.', 'The early loss went unnoticed.') },
          skill: 'gyro',
        }),
      ],
    },
    // 12 — project
    {
      title: L('Проект «Возвращение на базу»', '«Базаға оралу» жобасы', 'Project “Return to base”'),
      goal: L('Робот едет 900 мм через подъём с песком, разворачивается и возвращается на базу с ошибкой ≤ 40 мм; поправка по линии уменьшает ошибку минимум на 20 мм против прогона без неё.', 'Робот құмды өрмен 900 мм жүріп, бұрылып, базаға ≤ 40 мм қателікпен оралады; сызық бойынша түзету онсыз жүрумен салыстырғанда қатені кемінде 20 мм азайтады.', 'The robot drives 900 mm over a sandy ramp, turns and returns to base within 40 mm; the line correction cuts the error by at least 20 mm against a run without it.'),
      summary: L('Счисление копит ошибку; метка в известном месте её стирает. Сравниваем с парным прогоном.', 'Есептеу қатені жинайды; белгілі жердегі белгі оны өшіреді. Жұп жүрумен салыстырамыз.', 'Dead reckoning builds error; a mark at a known place wipes it. Compare with the paired run.'),
      minutes: 14,
      practice: 22,
      skills: ['variables', 'gyro', 'sensor-color'],
      steps: [
        theory('brief', L('Задание', 'Тапсырма', 'The task'), L(
          'На пути наружу — подъём с песком (150–450 мм): колёса буксуют только вверх. Линия на **600 мм**. Разворот — по гироскопу.\n\nРядом едет **робот-двойник**: та же программа, но его датчик линию не видит.\n\nУспех: ошибка ≤ 40 мм и **на 20 мм меньше**, чем у двойника.',
          'Сыртқа жолда — құмды өр (150–450 мм): дөңгелектер тек жоғары жүргенде бос айналады. Сызық **600 мм**-де. Бұрылыс — гироскоп бойынша.\n\nҚатар **егіз робот** жүреді: сол бағдарлама, бірақ оның датчигі сызықты көрмейді.\n\nТабыс: қате ≤ 40 мм және егізден **20 мм аз**.',
          'On the way out there is a sandy ramp (150–450 mm): the wheels slip only going up. A line at **600 mm**. Turn by the gyro.\n\nA **twin robot** drives alongside: the same program, but its sensor cannot see the line.\n\nSuccess: error ≤ 40 mm and **20 mm less** than the twin’s.',
        )),
        lab({
          id: 'home',
          mode: 'project',
          title: L('Возвращение на базу', 'Базаға оралу', 'Return to base'),
          task: L('Сейчас на линии только обнуляется счётчик err. Сделай настоящую поправку и объясни, на сколько она уменьшила ошибку.', 'Қазір сызықта тек err санағышы нөлденеді. Нақты түзету жаса және ол қатені қаншаға азайтқанын түсіндір.', 'Now the line only resets the err counter. Make a real correction and explain how much it cut the error.'),
          scene: odo({ slip: RAMP, lines: [600], paired: true, gyro: { bias: 0.05 }, duration: 20 }),
          variants: [{ slip: RAMP }, { slip: [{ x0: 100, x1: 500, k: 0.6, dir: 1 }] }],
          variantLabels: [L('Подъём 1', '1-өр', 'Ramp 1'), L('Подъём 2', '2-өр', 'Ramp 2')],
          program: { lang: 'python', start: HOME('counter') },
          checks: [metric('baseErr', { max: 40, fail: L('Робот вернулся дальше 40 мм от базы.', 'Робот базадан 40 мм-ден алыс оралды.', 'The robot returned more than 40 mm from base.') }), metric('fixed', { eq: true, fail: L('Ошибка не меньше, чем у двойника без поправки.', 'Қате түзетусіз егіздікінен аз емес.', 'The error is not smaller than the uncorrected twin’s.') }), explainCheck(6)],
          explain: {
            prompt: L('Какая ошибка у тебя и у двойника, и почему обнулить err недостаточно?', 'Сенде және егізде қандай қате, err-ді нөлдеу неге жеткіліксіз?', 'What are your and the twin’s errors, and why is resetting err not enough?'),
            rubric: [L('Названы обе ошибки', 'Екі қате де аталды', 'Names both errors'), L('Поправка меняет саму оценку x', 'Түзету x бағалауының өзін өзгертеді', 'The correction changes the x estimate itself'), L('Учтён вынос датчика 60 мм', 'Датчиктің 60 мм алда тұруы ескерілді', 'Accounts for the 60 mm sensor offset')],
          },
          hints: [L('Счётчик err ни на что не влияет.', 'err санағышы ештеңеге әсер етпейді.', 'The err counter affects nothing.'), L('Нужно присвоить x.', 'x-ке мән беру керек.', 'You must assign x.'), L('x = 600 − 60.', 'x = 600 − 60.', 'x = 600 − 60.')],
          reference: { config: { program: HOME('line') }, explain: 'У двойника без поправки ошибка около 90 мм: на подъёме колёса буксовали и x переоценён. У меня на линии x = 600 − 60, ошибка стёрта, вернулся почти точно. Обнулить err мало — сама оценка x осталась неверной.' },
          wrong: { config: { program: HOME('counter') }, explain: 'Я обнулил ошибку на линии, значит ошибки нет.', why: L('Счётчик обнулён, а оценка x осталась прежней — ошибка как у двойника.', 'Санағыш нөлденді, x бағалауы өзгермеді — қате егіздікіндей.', 'The counter was reset but x was not — the error equals the twin’s.') },
          skill: 'variables',
        }),
        choice('reflect', L('Почему ошибка двойника не уменьшилась бы со временем?', 'Неге егіздің қатесі уақыт өте азаймас еді?', 'Why would the twin’s error not shrink over time?'), [L('без внешней метки ошибка только копится', 'сыртқы белгісіз қате тек жиналады', 'without an outside mark error only builds'), L('у него хуже мотор', 'оның моторы нашар', 'its motor is worse'), L('он медленнее', 'ол баяу', 'it is slower')], 0, L('Счисление само себя не проверяет.', 'Есептеу өзін өзі тексермейді.', 'Dead reckoning cannot check itself.'), 'variables'),
      ],
    },
  ],
}
