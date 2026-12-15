/** S6 "Ultrasonic scanning" — the sonar scene (a distance sensor on a turret, a plan of obstacles, a robot that can drive). */

import { L, type ModuleSrc, answerIs, choice, choiceAnswer, explainCheck, lab, matchTruth, metric, noError, numAnswer, range, runs, select, theory, truth } from '../lib'

const HEAD = 'from hub import port, light_matrix\nimport distance_sensor\nimport motor\nimport runloop\n'

/** Echo loss: is something nearer than 30 cm? The naive version takes −1 for "very near". */
const nearProgram = (fixed: boolean) =>
  'from hub import port, light_matrix\nimport distance_sensor\nimport runloop\n\nasync def main():\n    await runloop.sleep_ms(100)\n    d = distance_sensor.distance(port.F)\n' +
  (fixed ? '    if d != -1 and d < 300:\n' : '    if d < 300:\n') +
  '        light_matrix.write("Y")\n    else:\n        light_matrix.write("N")\n\nrunloop.run(main())\n'

/** A table of angle–distance pairs every 30°: with or without waiting for a fresh ping after each turn. */
const tableProgram = (wait: boolean) =>
  HEAD +
  '\nasync def main():\n    a = -90\n    while a <= 90:\n' +
  (wait ? '        # ждём новый импульс, пока стойка стоит\n        await runloop.sleep_ms(100)\n' : '') +
  '        d = distance_sensor.distance(port.F)\n        print(a, d)\n        if a < 90:\n            await motor.run_for_degrees(port.A, 30, 300)\n        a = a + 30\n\nrunloop.run(main())\n'

/** Nearest object over −60…60 by 20°: one reading per angle, or the median of three fresh ones. */
const nearestProgram = (median: boolean) =>
  HEAD +
  '\ndef median3(a, b, c):\n    return a + b + c - min(a, b, c) - max(a, b, c)\n' +
  '\nasync def main():\n    best = 9999\n    a = -60\n    while a <= 60:\n        await runloop.sleep_ms(100)\n' +
  (median
    ? '        d1 = distance_sensor.distance(port.F)\n        await runloop.sleep_ms(50)\n        d2 = distance_sensor.distance(port.F)\n        await runloop.sleep_ms(50)\n        d3 = distance_sensor.distance(port.F)\n        d = median3(d1, d2, d3)\n'
    : '        d = distance_sensor.distance(port.F)\n') +
  '        if d != -1 and d < best:\n            best = d\n        if a < 60:\n            await motor.run_for_degrees(port.A, 20, 300)\n        a = a + 20\n    light_matrix.write(str(round(best / 10)))\n\nrunloop.run(main())\n'

/**
 * The project: scan −90…90 by 5°, pick a direction, turn the robot and drive.
 * `widest` keeps the centre of the longest run of free readings; otherwise
 * the single farthest reading wins.
 */
export const passProgram = (widest: boolean) =>
  'from hub import port, light_matrix\nimport distance_sensor\nimport motor\nimport motor_pair\nimport runloop\n' +
  '\nasync def turn(deg):\n    # колея 112 мм, колесо 56 мм: на 1° робота колёса проходят 2°\n    if deg > 0:\n        await motor_pair.move_for_degrees(motor_pair.PAIR_1, 2 * deg, 100, velocity=200)\n    if deg < 0:\n        await motor_pair.move_for_degrees(motor_pair.PAIR_1, -2 * deg, -100, velocity=200)\n' +
  '\nasync def main():\n    motor_pair.pair(motor_pair.PAIR_1, port.B, port.C)\n    a = -90\n    run_start = 0\n    run_len = 0\n    best_len = 0\n    best_a = 0\n    far_d = 0\n    far_a = 0\n    while a <= 90:\n        await runloop.sleep_ms(80)\n        d = distance_sensor.distance(port.F)\n        if d == -1:\n            d = 3000\n' +
  (widest
    ? '        if d > 700:\n            if run_len == 0:\n                run_start = a\n            run_len = run_len + 1\n            if run_len > best_len:\n                best_len = run_len\n                best_a = run_start + (run_len - 1) * 5 / 2\n        else:\n            run_len = 0\n'
    : '        if d > far_d:\n            far_d = d\n            far_a = a\n        best_a = far_a\n') +
  '        if a < 90:\n            await motor.run_for_degrees(port.A, 5, 400)\n        a = a + 5\n    light_matrix.write(str(round(best_a)))\n    await motor.run_for_degrees(port.A, -90, 400)\n    await turn(best_a)\n    await motor_pair.move_for_degrees(motor_pair.PAIR_1, 1600, 0, velocity=400)\n\nrunloop.run(main())\n'

const fence = (openings: { a: number; w: number; label: string; back?: number }[], back = 1200) => ({ d: 500, back, openings })
const SCENE_A = fence([{ a: -40, w: 320, label: 'A' }, { a: 0, w: 170, label: 'B', back: 1900 }, { a: 40, w: 240, label: 'C' }])
const SCENE_B = fence([{ a: -45, w: 160, label: 'A', back: 1900 }, { a: 10, w: 300, label: 'B' }, { a: 50, w: 180, label: 'C' }])
const SCENE_C = fence([{ a: -20, w: 150, label: 'A', back: 1900 }, { a: 25, w: 340, label: 'B' }, { a: 70, w: 150, label: 'C' }])
const SWEEP = (step = 5) => ({ from: -90, to: 90, step, speed: 120 })
const labels = ['A', 'B', 'C'].map((v) => ({ value: v, label: L(`проход ${v}`, `${v} өткел`, `gap ${v}`) }))
const sectors = [
  { value: 'left', label: L('слева', 'сол жақта', 'left') },
  { value: 'middle', label: L('впереди', 'алдында', 'ahead') },
  { value: 'right', label: L('справа', 'оң жақта', 'right') },
]

export const S6: ModuleSrc = {
  code: 'S6',
  family: 'spike',
  track: 'spike-lab-s6',
  icon: 'Radar',
  color: 'var(--blk-sensors)',
  title: L('Ультразвуковое сканирование', 'Ультрадыбыстық сканерлеу', 'Ultrasonic scanning'),
  description: L(
    'Эхо и время полёта звука, узкая и широкая цель, наклонная стенка, потеря эха, поворотная стойка, пары угол–дальность, полярная диаграмма, сглаживание, края препятствий, ширина корпуса и сканер проходов.',
    'Жаңғырық және дыбыстың ұшу уақыты, тар және кең нысана, көлбеу қабырға, жаңғырықтың жоғалуы, бұрылмалы тірек, бұрыш–қашықтық жұптары, полярлық диаграмма, тегістеу, кедергі шеттері, корпус ені және өткел сканері.',
    'Echo and sound flight time, narrow and wide targets, a tilted wall, a lost echo, a turret, angle–distance pairs, a polar chart, smoothing, obstacle edges, body width and a gap scanner.',
  ),
  prerequisites: ['spike-lab-s4'],
  units: [L('Исследование', 'Зерттеу', 'Explore'), L('Эксперимент', 'Тәжірибе', 'Experiment'), L('Применение', 'Қолдану', 'Apply')],
  sim: 'sonar: конус ±8°, лучи через 0,5°; плоская поверхность отвечает, если какой-то луч падает почти перпендикулярно (до 12°), столбы и острые края отвечают всегда; 40–2000 мм, иначе −1; шум 2 мм + 0,5 %; импульс каждые 40 мс, значение готово через 30 мс; заданные выбросы; стойка на моторе A с передачей; робот на паре B+C (колесо 56 мм, колея 112 мм), круглый корпус 160 мм, касание = авария',
  project: { pass: 'На трёх сценах выбран самый широкий проходимый сектор с запасом на корпус, пробный проезд без касаний', catch: 'Самый дальний одиночный луч ведёт в слишком узкую щель — касание' },
  lessons: [
    // 1
    {
      title: L('Изучить отражение звука', 'Дыбыстың шағылуын зерттеу', 'Study how sound reflects'),
      goal: L('По расстоянию до стены рассчитать время полёта эха с точностью 0,1 мс.', 'Қабырғаға дейінгі қашықтық бойынша жаңғырықтың ұшу уақытын 0,1 мс дәлдікпен есептеу.', 'From the distance to a wall compute the echo’s flight time to 0.1 ms.'),
      summary: L('Звук идёт туда и обратно: t = 2d / v, v = 343 м/с.', 'Дыбыс барып-қайтады: t = 2d / v, v = 343 м/с.', 'Sound travels there and back: t = 2d / v, v = 343 m/s.'),
      minutes: 12,
      practice: 14,
      skills: ['sensor-distance'],
      steps: [
        theory(
          'echo',
          L('Туда и обратно', 'Бару және қайту', 'There and back'),
          L(
            'Датчик расстояния — это ультразвуковой «рупор»: один глаз издаёт щелчок, другой слушает эхо.\n\nЗвук проходит путь **дважды**: до стены и назад.\n\n**t = 2·d / v**, v = 343 м/с.\n\nПример: d = 0,5 м → t = 2 · 0,5 / 343 = 0,00292 с = 2,92 мс.\n\nДатчик считает наоборот: d = v·t / 2 и выдаёт миллиметры.',
            'Қашықтық датчигі — ультрадыбыстық «керней»: бір көз шерту шығарады, екіншісі жаңғырықты тыңдайды.\n\nДыбыс жолды **екі рет** өтеді: қабырғаға дейін және кері.\n\n**t = 2·d / v**, v = 343 м/с.\n\nМысал: d = 0,5 м → t = 2 · 0,5 / 343 = 0,00292 с = 2,92 мс.\n\nДатчик керісінше есептейді: d = v·t / 2 және миллиметр береді.',
            'The distance sensor is an ultrasonic “horn”: one eye clicks, the other listens for the echo.\n\nSound covers the path **twice**: to the wall and back.\n\n**t = 2·d / v**, v = 343 m/s.\n\nExample: d = 0.5 m → t = 2 · 0.5 / 343 = 0.00292 s = 2.92 ms.\n\nThe sensor works backwards: d = v·t / 2, in millimetres.',
          ),
        ),
        lab({
          id: 'flight',
          mode: 'explore',
          title: L('Время эха', 'Жаңғырық уақыты', 'Echo time'),
          task: L('Подвигай стену (не меньше трёх запусков). Для последнего положения рассчитай время полёта эха в мс.', 'Қабырғаны жылжыт (кемінде үш іске қосу). Соңғы орны үшін жаңғырықтың ұшу уақытын мс-пен есепте.', 'Move the wall (at least three runs). For the last position compute the echo flight time in ms.'),
          scene: { kind: 'sonar', wall: { d: 500 }, aim: 0, duration: 0.3 },
          controls: [range('dist', L('Стена', 'Қабырға', 'Wall'), 20, 150, 10, 'cm')],
          start: { dist: 50 },
          answers: [numAnswer('ms', L('Время эха', 'Жаңғырық уақыты', 'Echo time'), 'ms')],
          checks: [runs('dist', 3), answerIs('ms', 'echoMs', { tol: 0.1 })],
          hints: [
            L('Возьми расстояние в метрах.', 'Қашықтықты метрмен ал.', 'Take the distance in metres.'),
            L('Путь звука вдвое длиннее.', 'Дыбыс жолы екі есе ұзын.', 'The sound path is twice as long.'),
            L('t = 2·d / 343, потом × 1000.', 't = 2·d / 343, сосын × 1000.', 't = 2·d / 343, then × 1000.'),
          ],
          reference: { config: { dist: 80 }, history: [{ dist: 50 }, { dist: 120 }, { dist: 80 }], answers: { ms: truth('echoMs') } },
          wrong: { config: { dist: 80 }, history: [{ dist: 50 }, { dist: 120 }, { dist: 80 }], answers: { ms: 2.33 }, why: L('Посчитан путь только в одну сторону.', 'Тек бір жаққа жол есептелген.', 'Only one way was counted.') },
          skill: 'sensor-distance',
        }),
        lab({
          id: 'flight2',
          mode: 'transfer',
          title: L('Близко и далеко', 'Жақын және алыс', 'Near and far'),
          task: L('Рассчитай время эха для каждой стены.', 'Әр қабырға үшін жаңғырық уақытын есепте.', 'Compute the echo time for each wall.'),
          scene: { kind: 'sonar', wall: { d: 300 }, aim: 0, duration: 0.3 },
          variants: [{ wall: { d: 300 } }, { wall: { d: 1500 } }],
          variantLabels: [L('Стена 30 см', 'Қабырға 30 см', 'Wall 30 cm'), L('Стена 150 см', 'Қабырға 150 см', 'Wall 150 cm')],
          answers: [numAnswer('ms', L('Время эха', 'Жаңғырық уақыты', 'Echo time'), 'ms')],
          checks: [answerIs('ms', 'echoMs', { tol: 0.1 })],
          hints: [
            L('Прочитай расстояние на датчике.', 'Датчиктегі қашықтықты оқы.', 'Read the distance on the sensor.'),
            L('Время растёт пропорционально расстоянию.', 'Уақыт қашықтыққа пропорционал өседі.', 'Time grows in proportion to distance.'),
            L('150 см → почти 9 мс.', '150 см → шамамен 9 мс.', '150 cm → almost 9 ms.'),
          ],
          reference: { answers: { ms: truth('echoMs') } },
          wrong: { answers: { ms: 1.75 }, answersV: { 1: { ms: 1.75 } }, why: L('Одно и то же время для разных расстояний.', 'Әртүрлі қашықтыққа бірдей уақыт.', 'The same time for different distances.') },
          skill: 'sensor-distance',
        }),
      ],
    },
    // 2
    {
      title: L('Сравнить узкую и широкую цель', 'Тар және кең нысананы салыстыру', 'Narrow vs wide target'),
      goal: L('Измерить, в каком секторе датчик «видит» тонкий столб, и как это зависит от расстояния (±4°).', 'Датчик жіңішке бағанды қай секторда «көретінін» және оның қашықтыққа тәуелділігін өлшеу (±4°).', 'Measure over which sector the sensor “sees” a thin post and how that depends on distance (±4°).'),
      summary: L('Луч — конус ±8°: тонкий столб виден в секторе почти 2·8° и кажется шире, чем есть.', 'Сәуле — ±8° конус: жіңішке баған шамамен 2·8° секторда көрінеді және шын мәнінен кең көрінеді.', 'The beam is a ±8° cone: a thin post shows over almost 2·8° and looks wider than it is.'),
      minutes: 12,
      practice: 15,
      skills: ['sensor-distance'],
      steps: [
        theory(
          'cone',
          L('Звук — не лазер', 'Дыбыс — лазер емес', 'Sound is not a laser'),
          L(
            'Ультразвук расходится **конусом** примерно ±8°. Предмет слышен, пока он внутри конуса.\n\nСтолб радиусом r на расстоянии d виден в секторе\n**Δ = 2·(8° + arcsin(r/d))**.\n\nПример: r = 15 мм, d = 400 мм → arcsin(0,0375) = 2,1° → Δ ≈ 20°.\n\nКажущаяся ширина: 2·d·tg(Δ/2) = 2 · 400 · tg 10° ≈ 141 мм — почти в 5 раз шире столба.',
            'Ультрадыбыс шамамен ±8° **конуспен** таралады. Зат конус ішінде болғанша естіледі.\n\nd қашықтықтағы радиусы r баған мына секторда көрінеді:\n**Δ = 2·(8° + arcsin(r/d))**.\n\nМысал: r = 15 мм, d = 400 мм → arcsin(0,0375) = 2,1° → Δ ≈ 20°.\n\nКөрінетін ені: 2·d·tg(Δ/2) = 2 · 400 · tg 10° ≈ 141 мм — бағаннан 5 есеге жуық кең.',
            'Ultrasound spreads in a **cone** of about ±8°. An object is heard while it is inside the cone.\n\nA post of radius r at distance d shows over\n**Δ = 2·(8° + arcsin(r/d))**.\n\nExample: r = 15 mm, d = 400 mm → arcsin(0.0375) = 2.1° → Δ ≈ 20°.\n\nApparent width: 2·d·tan(Δ/2) = 2 · 400 · tan 10° ≈ 141 mm — almost 5 times the post.',
          ),
        ),
        lab({
          id: 'span',
          mode: 'experiment',
          title: L('Сектор столба', 'Баған секторы', 'The post’s sector'),
          task: L('Стойка проходит от −40° до 40° шагами по 2°. Сравни столб и стену, затем запиши сектор (в градусах), где виден столб.', 'Тірек −40°-тан 40°-қа дейін 2°-тық қадаммен өтеді. Баған мен қабырғаны салыстыр, сосын баған көрінетін секторды (градуспен) жаз.', 'The turret moves from −40° to 40° in 2° steps. Compare the post and the wall, then write the sector (in degrees) where the post shows.'),
          scene: { kind: 'sonar', target: { d: 400 }, auto: { from: -40, to: 40, step: 2, speed: 90 }, duration: 10 },
          controls: [select('target', L('Цель', 'Нысана', 'Target'), [{ value: 'post', label: L('столб 3 см', 'баған 3 см', 'post 3 cm') }, { value: 'wall', label: L('стена 80 см', 'қабырға 80 см', 'wall 80 cm') }])],
          start: { target: 'post' },
          answers: [numAnswer('span', L('Сектор', 'Сектор', 'Sector'), 'deg')],
          checks: [runs('target', 2), answerIs('span', 'span', { tol: 4 })],
          hints: [
            L('На полярной картинке найди точки около 40 см.', 'Полярлық суреттен 40 см маңындағы нүктелерді тап.', 'On the polar picture find the points near 40 cm.'),
            L('Сектор = крайний правый угол − крайний левый.', 'Сектор = ең оң бұрыш − ең сол бұрыш.', 'Sector = rightmost angle − leftmost.'),
            L('Верни цель «столб» перед проверкой.', 'Тексеру алдында «баған» нысанасын қайтар.', 'Switch back to the post before checking.'),
          ],
          reference: { config: { target: 'post' }, history: [{ target: 'wall' }, { target: 'post' }], answers: { span: truth('span') } },
          wrong: { config: { target: 'post' }, history: [{ target: 'wall' }, { target: 'post' }], answers: { span: 4 }, why: L('Взят геометрический размер столба без конуса луча.', 'Сәуле конусынсыз бағанның геометриялық өлшемі алынған.', 'The post’s geometric size was taken without the beam cone.') },
          skill: 'sensor-distance',
        }),
        lab({
          id: 'span2',
          mode: 'transfer',
          title: L('Кажущаяся ширина', 'Көрінетін ені', 'Apparent width'),
          task: L('Тот же столб ближе и дальше. Найди его кажущуюся ширину в сантиметрах.', 'Сол баған жақынырақ және алысырақ. Оның көрінетін енін сантиметрмен тап.', 'The same post nearer and farther. Find its apparent width in centimetres.'),
          scene: { kind: 'sonar', target: { d: 200 }, auto: { from: -40, to: 40, step: 2, speed: 90 }, duration: 10 },
          variants: [{ target: { d: 200 } }, { target: { d: 800 } }],
          variantLabels: [L('20 см', '20 см', '20 cm'), L('80 см', '80 см', '80 cm')],
          answers: [numAnswer('w', L('Кажущаяся ширина', 'Көрінетін ені', 'Apparent width'), 'cm')],
          checks: [answerIs('w', 'spanCm', { tol: 2 })],
          hints: [
            L('Сначала найди сектор Δ.', 'Алдымен Δ секторын тап.', 'First find the sector Δ.'),
            L('Ширина = 2·d·tg(Δ/2).', 'Ені = 2·d·tg(Δ/2).', 'Width = 2·d·tan(Δ/2).'),
            L('Дальний столб кажется шире.', 'Алыстағы баған кеңірек көрінеді.', 'The far post looks wider.'),
          ],
          reference: { answers: { w: truth('spanCm') } },
          wrong: { answers: { w: 3 }, why: L('Записан настоящий диаметр, а не то, что видит датчик.', 'Датчик көретін емес, нақты диаметр жазылған.', 'The real diameter was written, not what the sensor sees.') },
          skill: 'sensor-distance',
        }),
      ],
    },
    // 3
    {
      title: L('Исследовать наклонную стенку', 'Көлбеу қабырғаны зерттеу', 'Investigate a tilted wall'),
      goal: L('Найти наибольший наклон гладкой стены, при котором эхо ещё возвращается (±5°).', 'Тегіс қабырғаның жаңғырық әлі қайтатын ең үлкен еңісін табу (±5°).', 'Find the largest tilt of a smooth wall at which the echo still returns (±5°).'),
      summary: L('Гладкая стена отражает звук как зеркало: при сильном наклоне эхо уходит в сторону.', 'Тегіс қабырға дыбысты айнадай шағылдырады: қатты еңісте жаңғырық бір жаққа кетеді.', 'A smooth wall mirrors sound: tilted too much, the echo goes elsewhere.'),
      minutes: 12,
      practice: 14,
      skills: ['sensor-distance'],
      steps: [
        theory(
          'mirror',
          L('Звуковое зеркало', 'Дыбыс айнасы', 'A sound mirror'),
          L(
            'Длина ультразвуковой волны около 8 мм — гладкая стена для неё зеркало: **угол падения = углу отражения**.\n\nЕсли стена повёрнута на τ, эхо уходит на 2τ в сторону. Пока в конусе ±8° есть луч, падающий почти перпендикулярно (до 12°), эхо слышно.\n\nОценка: τ_max ≈ 8° + 12° = 20°.\n\nДатчик без эха выдаёт **−1**.',
            'Ультрадыбыс толқынының ұзындығы шамамен 8 мм — тегіс қабырға ол үшін айна: **түсу бұрышы = шағылу бұрышы**.\n\nҚабырға τ-ға бұрылса, жаңғырық 2τ-ға бір жаққа кетеді. ±8° конуста перпендикулярға жақын (12°-қа дейін) түсетін сәуле болғанша жаңғырық естіледі.\n\nБағалау: τ_max ≈ 8° + 12° = 20°.\n\nЖаңғырықсыз датчик **−1** береді.',
            'An ultrasonic wave is about 8 mm long, so a smooth wall is a mirror: **angle in = angle out**.\n\nIf the wall is turned by τ, the echo goes 2τ to the side. As long as some ray in the ±8° cone hits almost square-on (within 12°), the echo is heard.\n\nEstimate: τ_max ≈ 8° + 12° = 20°.\n\nWithout an echo the sensor gives **−1**.',
          ),
        ),
        lab({
          id: 'tilt',
          mode: 'experiment',
          title: L('Поворот стены', 'Қабырғаны бұру', 'Turning the wall'),
          task: L('Поворачивай стену (не меньше трёх запусков) и найди наибольший наклон, при котором датчик ещё видит её.', 'Қабырғаны бұра (кемінде үш іске қосу) және датчик оны әлі көретін ең үлкен еңісті тап.', 'Turn the wall (at least three runs) and find the largest tilt the sensor still sees.'),
          scene: { kind: 'sonar', wall: { d: 500 }, aim: 0, duration: 0.3 },
          controls: [range('tilt', L('Наклон стены', 'Қабырға еңісі', 'Wall tilt'), 0, 60, 5, 'deg')],
          start: { tilt: 0 },
          answers: [numAnswer('max', L('Наибольший наклон', 'Ең үлкен еңіс', 'Largest tilt'), 'deg')],
          checks: [runs('tilt', 3), answerIs('max', 'maxTilt', { tol: 5 })],
          hints: [
            L('Следи, когда расстояние сменится на −1.', 'Қашықтық −1-ге ауысатын сәтті бақыла.', 'Watch when the distance turns into −1.'),
            L('Подходи к границе шагами по 5°.', 'Шекараға 5°-тық қадаммен жақында.', 'Approach the limit in 5° steps.'),
            L('Граница около 20°.', 'Шекара шамамен 20°.', 'The limit is about 20°.'),
          ],
          reference: { config: { tilt: 20 }, history: [{ tilt: 0 }, { tilt: 30 }, { tilt: 20 }], answers: { max: truth('maxTilt') } },
          wrong: { config: { tilt: 20 }, history: [{ tilt: 0 }, { tilt: 30 }, { tilt: 20 }], answers: { max: 45 }, why: L('Кажется, что эхо есть до 45°, но датчик выдаёт −1 уже после 20°.', 'Жаңғырық 45°-қа дейін бар сияқты, бірақ датчик 20°-тан кейін −1 береді.', 'It seems the echo lasts to 45°, but the sensor gives −1 after 20°.') },
          skill: 'sensor-distance',
        }),
        lab({
          id: 'tilt2',
          mode: 'transfer',
          title: L('Вернётся ли эхо?', 'Жаңғырық қайта ма?', 'Will the echo return?'),
          task: L('Для каждой стены реши, вернётся ли эхо, и проверь.', 'Әр қабырға үшін жаңғырық қайтатынын шеш және тексер.', 'For each wall decide whether the echo returns, and check.'),
          scene: { kind: 'sonar', wall: { d: 600, tilt: 10 }, aim: 0, duration: 0.3 },
          variants: [{ wall: { d: 600, tilt: 10 } }, { wall: { d: 600, tilt: 35 } }],
          variantLabels: [L('Наклон 10°', 'Еңіс 10°', 'Tilt 10°'), L('Наклон 35°', 'Еңіс 35°', 'Tilt 35°')],
          answers: [choiceAnswer('echo', L('Эхо вернётся?', 'Жаңғырық қайта ма?', 'Does the echo return?'), [{ value: 'yes', label: L('да', 'иә', 'yes') }, { value: 'no', label: L('нет, −1', 'жоқ, −1', 'no, −1') }])],
          checks: [answerIs('echo', 'echo')],
          hints: [
            L('Сравни наклон с границей 20°.', 'Еңісті 20° шекарамен салыстыр.', 'Compare the tilt with the 20° limit.'),
            L('Расстояние здесь не важно.', 'Мұнда қашықтық маңызды емес.', 'Distance does not matter here.'),
            L('Ответы разные.', 'Жауаптар әртүрлі.', 'The answers differ.'),
          ],
          reference: { answers: { echo: truth('echo') } },
          wrong: { answers: { echo: 'yes' }, why: L('Считается, что стена всегда отвечает.', 'Қабырға әрқашан жауап береді деп саналады.', 'It assumes a wall always answers.') },
          skill: 'sensor-distance',
        }),
      ],
    },
    // 4 — mini-test
    {
      title: L('Отметить потерю эха', 'Жаңғырықтың жоғалуын белгілеу', 'Mark a lost echo'),
      goal: L('Программа отличает «ничего не слышно» (−1) от близкого препятствия в двух сценах.', 'Бағдарлама «ештеңе естілмейді» (−1) мен жақын кедергіні екі сахнада ажыратады.', 'The program tells “nothing heard” (−1) from a near obstacle in two scenes.'),
      summary: L('−1 — это не «очень близко», а «нет данных». Проверяй его до сравнения.', '−1 — бұл «өте жақын» емес, «дерек жоқ». Оны салыстыруға дейін тексер.', '−1 is not “very near”, it is “no data”. Check it before comparing.'),
      minutes: 12,
      practice: 14,
      skills: ['sensor-distance', 'conditions', 'python'],
      steps: [
        theory(
          'minus-one',
          L('Особое значение', 'Ерекше мән', 'A special value'),
          L(
            'Если эха нет (пусто впереди, стена под углом, мягкая ткань), `distance_sensor.distance(port.F)` возвращает **−1**.\n\nОшибка: `if d < 300:` — ведь −1 < 300, и пустота превращается в «стену вплотную».\n\nПравильно: `if d != -1 and d < 300:`.\n\nПример: d = −1 → условие ложно → «N».',
            'Жаңғырық болмаса (алдында бос, қабырға қиғаш, жұмсақ мата), `distance_sensor.distance(port.F)` **−1** қайтарады.\n\nҚате: `if d < 300:` — себебі −1 < 300, және бостық «тура алдындағы қабырғаға» айналады.\n\nДұрысы: `if d != -1 and d < 300:`.\n\nМысал: d = −1 → шарт жалған → «N».',
            'With no echo (empty space, a slanted wall, soft cloth) `distance_sensor.distance(port.F)` returns **−1**.\n\nThe mistake: `if d < 300:` — −1 < 300, so emptiness becomes “a wall right here”.\n\nCorrect: `if d != -1 and d < 300:`.\n\nExample: d = −1 → the condition is false → “N”.',
          ),
        ),
        lab({
          id: 'empty',
          title: L('Пустой зал', 'Бос зал', 'An empty hall'),
          task: L('Впереди пусто, но программа пишет «Y». Исправь условие.', 'Алдында бос, бірақ бағдарлама «Y» жазады. Шартты түзет.', 'Nothing is ahead, but the program writes “Y”. Fix the condition.'),
          scene: { kind: 'sonar', program: true, aim: 0, duration: 0.6 },
          program: { lang: 'python', start: nearProgram(false) },
          checks: [matchTruth('shown', 'near', { fail: L('Ответ не совпал с тем, что впереди.', 'Жауап алдындағымен сәйкес емес.', 'The answer does not match what is ahead.') }), noError()],
          hints: [
            L('Выведи d через print.', 'd-ны print арқылы шығар.', 'Print d.'),
            L('Чему равно d, если эха нет?', 'Жаңғырық болмаса, d неге тең?', 'What is d with no echo?'),
            L('Добавь d != -1 and …', 'd != -1 and … қос', 'Add d != -1 and …'),
          ],
          reference: { config: { program: nearProgram(true) } },
          wrong: { config: { program: nearProgram(false) }, why: L('−1 принят за препятствие вплотную.', '−1 тура алдындағы кедергі деп қабылданды.', '−1 was taken for an obstacle right ahead.') },
          skill: 'conditions',
        }),
        lab({
          id: 'empty2',
          mode: 'transfer',
          title: L('Пусто и стена', 'Бос және қабырға', 'Empty and a wall'),
          task: L('Одна программа для пустого зала и для стены в 25 см.', 'Бос зал мен 25 см қабырғаға бір бағдарлама.', 'One program for an empty hall and a wall at 25 cm.'),
          scene: { kind: 'sonar', program: true, aim: 0, duration: 0.6 },
          variants: [{}, { wall: { d: 250 } }],
          variantLabels: [L('Пусто', 'Бос', 'Empty'), L('Стена 25 см', 'Қабырға 25 см', 'Wall 25 cm')],
          program: { lang: 'python', start: nearProgram(false) },
          checks: [matchTruth('shown', 'near'), noError()],
          hints: [
            L('Для стены ответ «Y», для пустоты «N».', 'Қабырғаға «Y», бостыққа «N».', '“Y” for the wall, “N” for emptiness.'),
            L('Проверка −1 не должна мешать стене.', '−1 тексеруі қабырғаға кедергі болмауы керек.', 'The −1 check must not hide the wall.'),
            L('d != -1 and d < 300.', 'd != -1 and d < 300.', 'd != -1 and d < 300.'),
          ],
          reference: { config: { program: nearProgram(true) } },
          wrong: { config: { program: nearProgram(false) }, why: L('В пустом зале снова «Y».', 'Бос залда тағы «Y».', '“Y” again in the empty hall.') },
          skill: 'conditions',
        }),
        choice(
          'mini-test',
          L('Мини-тест: робот едет к мягкому дивану и датчик выдаёт −1. Что делать программе?', 'Шағын тест: робот жұмсақ диванға жүріп келеді, датчик −1 береді. Бағдарлама не істеуі керек?', 'Mini-test: the robot drives at a soft sofa and the sensor gives −1. What should the program do?'),
          [L('считать данные ненадёжными и замедлиться или проверить другим способом', 'деректерді сенімсіз деп санап, баяулау немесе басқа жолмен тексеру', 'treat the data as unreliable and slow down or check another way'), L('ехать на полной скорости: впереди пусто', 'толық жылдамдықпен жүру: алдында бос', 'drive at full speed: it is empty'), L('считать −1 расстоянием в −1 мм', '−1-ді −1 мм қашықтық деп санау', 'treat −1 as −1 mm')],
          0,
          L('Мягкие и наклонные поверхности глушат эхо; −1 значит «не знаю».', 'Жұмсақ және көлбеу беттер жаңғырықты сөндіреді; −1 «білмеймін» дегенді білдіреді.', 'Soft and slanted surfaces kill the echo; −1 means “don’t know”.'),
          'sensor-distance',
        ),
      ],
    },
    // 5
    {
      title: L('Собрать поворотную стойку', 'Бұрылмалы тірек жинау', 'Build a turret'),
      goal: L('Через передачу 12:36 повернуть датчик ровно на 180° (от −90° до 90°).', '12:36 беріліс арқылы датчикті дәл 180°-қа бұру (−90°-тан 90°-қа).', 'Through a 12:36 gear turn the sensor exactly 180° (−90° to 90°).'),
      summary: L('Передача 12:36 замедляет стойку в 3 раза: мотор должен пройти 3·180° = 540°.', '12:36 беріліс тіректі 3 есе баяулатады: мотор 3·180° = 540° өтуі керек.', 'A 12:36 gear slows the turret 3 times: the motor must turn 3·180° = 540°.'),
      minutes: 12,
      practice: 15,
      skills: ['gears', 'sensor-distance'],
      steps: [
        theory(
          'turret',
          L('Медленно и точно', 'Баяу және дәл', 'Slow and precise'),
          L(
            'Датчик на шестерне 36 зубьев, мотор — на шестерне 12. Передаточное отношение **i = 12 / 36 = 1/3**: стойка поворачивается в 3 раза меньше мотора, зато точнее (ошибка мотора ±1° → стойки ±0,3°).\n\nУгол мотора = угол стойки / i.\n\nПример: 180° / (1/3) = 540°.\n\nПровод датчика не любит полных оборотов: держи стойку в пределах ±90°.',
            'Датчик 36 тісті доңғалақта, мотор — 12 тісті доңғалақта. Беріліс қатынасы **i = 12 / 36 = 1/3**: тірек мотордан 3 есе аз бұрылады, бірақ дәлірек (мотор қатесі ±1° → тіректікі ±0,3°).\n\nМотор бұрышы = тірек бұрышы / i.\n\nМысал: 180° / (1/3) = 540°.\n\nДатчик сымы толық айналымды ұнатпайды: тіректі ±90° шегінде ұста.',
            'The sensor sits on a 36-tooth gear, the motor on a 12-tooth one. The ratio **i = 12 / 36 = 1/3**: the turret turns 3 times less than the motor, but more precisely (motor error ±1° → turret ±0.3°).\n\nMotor angle = turret angle / i.\n\nExample: 180° / (1/3) = 540°.\n\nThe sensor cable dislikes full turns: keep the turret within ±90°.',
          ),
        ),
        lab({
          id: 'gear',
          title: L('Полуоборот стойки', 'Тіректің жарты айналымы', 'Half a turn of the turret'),
          task: L('Стойка начинает с −90°. Подбери угол мотора, чтобы она пришла ровно к 90°.', 'Тірек −90°-тан басталады. Ол дәл 90°-қа келетіндей мотор бұрышын таңда.', 'The turret starts at −90°. Pick the motor angle so it ends exactly at 90°.'),
          scene: { kind: 'sonar', turn: true, start: -90, ratio: 1 / 3, duration: 3 },
          controls: [range('motorDeg', L('Мотор повернуть на', 'Моторды бұру', 'Turn the motor by'), 90, 720, 30, 'deg')],
          start: { motorDeg: 180 },
          checks: [metric('turretSweep', { min: 177, max: 183, fail: L('Стойка повернулась не на 180°.', 'Тірек 180°-қа бұрылмады.', 'The turret did not turn 180°.') })],
          hints: [
            L('Сейчас стойка поворачивается на 60°.', 'Қазір тірек 60°-қа бұрылады.', 'The turret turns 60° now.'),
            L('Нужно втрое больше.', 'Үш есе көп керек.', 'You need three times more.'),
            L('540°.', '540°.', '540°.'),
          ],
          reference: { config: { motorDeg: 540 } },
          wrong: { config: { motorDeg: 180 }, why: L('180° мотора — только 60° стойки.', 'Мотордың 180°-ы — тіректің тек 60°-ы.', '180° of motor is only 60° of turret.') },
          skill: 'gears',
        }),
        lab({
          id: 'gear2',
          mode: 'transfer',
          title: L('Другие шестерни', 'Басқа тісті доңғалақтар', 'Other gears'),
          task: L('На сколько градусов повернуть мотор для 180° стойки при каждой передаче?', 'Әр берілісте тірек 180° бұрылуы үшін моторды неше градусқа бұру керек?', 'How many degrees must the motor turn for 180° of turret with each gear?'),
          scene: { kind: 'sonar', turn: true, start: -90, ratio: 1 / 3, duration: 3 },
          variants: [{ ratio: 1 / 3 }, { ratio: 0.6 }],
          variantLabels: [L('12:36', '12:36', '12:36'), L('12:20', '12:20', '12:20')],
          controls: [range('motorDeg', L('Мотор повернуть на', 'Моторды бұру', 'Turn the motor by'), 90, 720, 30, 'deg')],
          start: { motorDeg: 180 },
          answers: [numAnswer('deg', L('Угол мотора', 'Мотор бұрышы', 'Motor angle'), 'deg')],
          checks: [answerIs('deg', 'motorFor180', { tol: 2 })],
          hints: [
            L('i = зубья мотора / зубья стойки.', 'i = мотор тістері / тірек тістері.', 'i = motor teeth / turret teeth.'),
            L('Угол мотора = 180° / i.', 'Мотор бұрышы = 180° / i.', 'Motor angle = 180° / i.'),
            L('Проверь ползунком.', 'Жүгірткімен тексер.', 'Check with the slider.'),
          ],
          reference: { answers: { deg: truth('motorFor180') } },
          wrong: { answers: { deg: 60 }, answersV: { 1: { deg: 108 } }, why: L('Умножено на i вместо деления.', 'i-ге бөлудің орнына көбейтілген.', 'Multiplied by i instead of dividing.') },
          skill: 'gears',
        }),
      ],
    },
    // 6
    {
      title: L('Согласовать угол и момент чтения', 'Бұрыш пен оқу сәтін келістіру', 'Match the angle and the moment of reading'),
      goal: L('Записывать пары так, чтобы угол отличался от направления импульса не больше чем на 1°.', 'Жұптарды бұрыш импульс бағытынан 1°-тан артық айырмашылықсыз болатындай жазу.', 'Record pairs so the angle differs from the ping’s direction by at most 1°.'),
      summary: L('Импульсу нужно около 0,05 с: если стойка в это время едет, угол «убегает». Останавливайся и жди импульс.', 'Импульске шамамен 0,05 с керек: егер тірек осы уақытта жүрсе, бұрыш «қашады». Тоқтап, импульсті күт.', 'A ping needs about 0.05 s: if the turret moves meanwhile the angle “runs away”. Stop and wait for the ping.'),
      minutes: 13,
      practice: 15,
      skills: ['sensor-distance'],
      steps: [
        theory(
          'moment',
          L('Опоздавшее эхо', 'Кешіккен жаңғырық', 'A late echo'),
          L(
            'Датчик щёлкает каждые 40 мс, а результат готов через 30 мс. Читаешь в момент t — получаешь эхо импульса, ушедшего раньше.\n\nЕсли стойка вращается со скоростью ω, ошибка угла ≈ **ω · τ**, τ ≈ 0,05 с.\n\nПример: ω = 60 °/с → 60 · 0,05 = 3°.\n\nВыход: **«шаг — стоп — ждать импульс — читать»**.',
            'Датчик әр 40 мс сайын шертеді, ал нәтиже 30 мс-тан кейін дайын. t сәтінде оқысаң — ертерек кеткен импульстің жаңғырығын аласың.\n\nТірек ω жылдамдықпен айналса, бұрыш қатесі ≈ **ω · τ**, τ ≈ 0,05 с.\n\nМысал: ω = 60 °/с → 60 · 0,05 = 3°.\n\nШешім: **«қадам — тоқта — импульсті күт — оқы»**.',
            'The sensor clicks every 40 ms and a result is ready 30 ms later. Reading at time t gives the echo of a ping that left earlier.\n\nIf the turret turns at ω, the angle error ≈ **ω · τ**, τ ≈ 0.05 s.\n\nExample: ω = 60 °/s → 60 · 0.05 = 3°.\n\nThe fix: **“step — stop — wait for a ping — read”**.',
          ),
        ),
        lab({
          id: 'lag',
          mode: 'experiment',
          title: L('Плавно или шагами', 'Бірқалыпты ма, қадаммен бе', 'Sweep or steps'),
          task: L('Сравни плавный обзор и обзор шагами. Добейся средней ошибки угла не больше 1°.', 'Бірқалыпты және қадамды шолуды салыстыр. Бұрыштың орташа қатесін 1°-тан аспайтындай ет.', 'Compare a smooth sweep with steps. Get an average angle error of at most 1°.'),
          scene: { kind: 'sonar', posts: [{ x: 0, y: 400, r: 15 }], auto: { from: -40, to: 40, step: 5, speed: 60 }, duration: 12 },
          controls: [
            select('mode', L('Обзор', 'Шолу', 'Scan'), [{ value: 'sweep', label: L('плавно', 'бірқалыпты', 'sweep') }, { value: 'step', label: L('шагами', 'қадаммен', 'steps') }]),
            range('speed', L('Скорость стойки', 'Тірек жылдамдығы', 'Turret speed'), 20, 200, 20, 'deg/s'),
          ],
          start: { mode: 'sweep', speed: 60 },
          checks: [runs('mode', 2), metric('angleLag', { max: 1, fail: L('Ошибка угла больше 1°.', 'Бұрыш қатесі 1°-тан көп.', 'The angle error is over 1°.') })],
          hints: [
            L('Смотри строку «Ошибка угла».', '«Бұрыш қатесі» жолына қара.', 'Look at the “Angle error” row.'),
            L('Чем быстрее плавный обзор, тем больше ошибка.', 'Бірқалыпты шолу неғұрлым жылдам болса, қате соғұрлым көп.', 'The faster the sweep, the bigger the error.'),
            L('Шагами стойка стоит во время импульса.', 'Қадаммен тірек импульс кезінде тұрады.', 'In steps the turret stands still during the ping.'),
          ],
          reference: { config: { mode: 'step', speed: 60 }, history: [{ mode: 'sweep', speed: 60 }, { mode: 'step', speed: 60 }] },
          wrong: { config: { mode: 'sweep', speed: 60 }, history: [{ mode: 'sweep', speed: 60 }, { mode: 'sweep', speed: 100 }], why: L('Плавный обзор при 60 °/с — ошибка около 3°.', '60 °/с бірқалыпты шолу — қате шамамен 3°.', 'A 60 °/s sweep — about 3° error.') },
          skill: 'sensor-distance',
        }),
        lab({
          id: 'lag2',
          mode: 'transfer',
          title: L('Ошибка на скорости', 'Жылдамдықтағы қате', 'Error at speed'),
          task: L('Плавный обзор с разной скоростью. Найди ошибку угла.', 'Әртүрлі жылдамдықтағы бірқалыпты шолу. Бұрыш қатесін тап.', 'A smooth sweep at different speeds. Find the angle error.'),
          scene: { kind: 'sonar', posts: [{ x: 0, y: 400, r: 15 }], auto: { from: -40, to: 40, speed: 100 }, duration: 6 },
          variants: [{ auto: { from: -40, to: 40, speed: 100 } }, { auto: { from: -40, to: 40, speed: 200 } }],
          variantLabels: [L('100 °/с', '100 °/с', '100 °/s'), L('200 °/с', '200 °/с', '200 °/s')],
          answers: [numAnswer('err', L('Ошибка угла', 'Бұрыш қатесі', 'Angle error'), 'deg')],
          checks: [answerIs('err', 'lagErr', { tol: 0.6 })],
          hints: [
            L('ω · τ, τ ≈ 0,05 с.', 'ω · τ, τ ≈ 0,05 с.', 'ω · τ, τ ≈ 0.05 s.'),
            L('Проверь по строке «Ошибка угла».', '«Бұрыш қатесі» жолымен тексер.', 'Check with the “Angle error” row.'),
            L('Вдвое быстрее — вдвое больше.', 'Екі есе жылдам — екі есе көп.', 'Twice as fast — twice as much.'),
          ],
          reference: { answers: { err: truth('lagErr') } },
          wrong: { answers: { err: 1 }, why: L('Ошибка не зависит от скорости — неверно.', 'Қате жылдамдыққа тәуелсіз — қате.', 'Error independent of speed — wrong.') },
          skill: 'sensor-distance',
        }),
      ],
    },
    // 7
    {
      title: L('Записать пары угол–дальность', 'Бұрыш–қашықтық жұптарын жазу', 'Record angle–distance pairs'),
      goal: L('Программа записывает 7 пар через 30° (от −90° до 90°), каждую — на стоящей стойке.', 'Бағдарлама 30° сайын 7 жұп жазады (−90°-тан 90°-қа), әрқайсысын тұрған тіректе.', 'The program records 7 pairs every 30° (−90° to 90°), each with the turret still.'),
      summary: L('Пара — это угол и расстояние, измеренные в одной позиции. После поворота нужен свежий импульс.', 'Жұп — бір орында өлшенген бұрыш пен қашықтық. Бұрылғаннан кейін жаңа импульс керек.', 'A pair is an angle and a distance measured at one position. After a turn you need a fresh ping.'),
      minutes: 13,
      practice: 16,
      skills: ['sensor-distance', 'python'],
      steps: [
        theory(
          'pairs',
          L('Таблица обзора', 'Шолу кестесі', 'A scan table'),
          L(
            'Стойка поворачивается на 30°, останавливается, ждёт 100 мс (свежий импульс) и читает расстояние.\n\nПолучается таблица: (−90°, d₁), (−60°, d₂), … (90°, d₇).\n\nПример: «0 512» — прямо впереди 51 см.\n\nЕсли читать сразу после поворота, расстояние может принадлежать предыдущему углу.',
            'Тірек 30°-қа бұрылады, тоқтайды, 100 мс күтеді (жаңа импульс) және қашықтықты оқиды.\n\nКесте шығады: (−90°, d₁), (−60°, d₂), … (90°, d₇).\n\nМысал: «0 512» — тура алдында 51 см.\n\nБұрылыстан кейін бірден оқысаң, қашықтық алдыңғы бұрышқа тиесілі болуы мүмкін.',
            'The turret turns 30°, stops, waits 100 ms (a fresh ping) and reads the distance.\n\nThis gives a table: (−90°, d₁), (−60°, d₂), … (90°, d₇).\n\nExample: “0 512” — 51 cm straight ahead.\n\nRead right after a turn and the distance may belong to the previous angle.',
          ),
        ),
        lab({
          id: 'table',
          title: L('Семь пар', 'Жеті жұп', 'Seven pairs'),
          task: L('Программа читает сразу после поворота. Сделай так, чтобы все 7 пар были сняты на стоящей стойке.', 'Бағдарлама бұрылыстан кейін бірден оқиды. Барлық 7 жұп тұрған тіректе алынатындай ет.', 'The program reads right after turning. Make all 7 pairs taken with the turret still.'),
          scene: { kind: 'sonar', program: true, start: -90, boxes: [{ x: -300, y: 300, w: 200, h: 100 }, { x: 250, y: 600, w: 300, h: 100 }], duration: 4 },
          program: { lang: 'python', start: tableProgram(false) },
          checks: [metric('pairs', { min: 7, fail: L('Меньше 7 пар на стоящей стойке.', 'Тұрған тіректе 7 жұптан аз.', 'Fewer than 7 pairs with the turret still.') }), noError()],
          hints: [
            L('Сколько времени проходит между поворотом и чтением?', 'Бұрылыс пен оқу арасында қанша уақыт өтеді?', 'How much time passes between turning and reading?'),
            L('Импульс каждые 40 мс, готов через 30 мс.', 'Импульс әр 40 мс, 30 мс-тан кейін дайын.', 'A ping every 40 ms, ready 30 ms later.'),
            L('await runloop.sleep_ms(100) перед чтением.', 'Оқу алдында await runloop.sleep_ms(100).', 'await runloop.sleep_ms(100) before reading.'),
          ],
          reference: { config: { program: tableProgram(true) } },
          wrong: { config: { program: tableProgram(false) }, why: L('Чтение сразу после поворота берёт импульс, ушедший в движении.', 'Бұрылыстан кейін бірден оқу қозғалыста кеткен импульсті алады.', 'Reading right after a turn takes a ping sent while moving.') },
          skill: 'python',
        }),
        lab({
          id: 'table2',
          mode: 'transfer',
          title: L('Где ближе всего', 'Ең жақыны қайда', 'Where is it nearest'),
          task: L('Сними таблицу в двух комнатах и выбери угол, где препятствие ближе всего.', 'Екі бөлмеде кесте алып, кедергі ең жақын бұрышты таңда.', 'Take the table in two rooms and pick the angle with the nearest obstacle.'),
          scene: { kind: 'sonar', program: true, start: -90, boxes: [{ x: -300, y: 300, w: 200, h: 100 }], duration: 4 },
          variants: [{ boxes: [{ x: 350, y: 200, w: 160, h: 100 }, { x: 0, y: 700, w: 400, h: 100 }] }, { boxes: [{ x: -350, y: 200, w: 160, h: 100 }, { x: 300, y: 500, w: 300, h: 100 }] }],
          variantLabels: [L('Комната 1', '1-бөлме', 'Room 1'), L('Комната 2', '2-бөлме', 'Room 2')],
          program: { lang: 'python', start: tableProgram(true) },
          answers: [numAnswer('angle', L('Угол', 'Бұрыш', 'Angle'), 'deg')],
          checks: [answerIs('angle', 'nearestA', { tol: 1 })],
          hints: [
            L('Найди в журнале наименьшее d, кроме −1.', 'Журналдан −1-ден басқа ең кіші d-ны тап.', 'Find the smallest d in the log, except −1.'),
            L('Полярная картинка тоже помогает.', 'Полярлық сурет те көмектеседі.', 'The polar picture helps too.'),
            L('Ответы в комнатах разные.', 'Бөлмелердегі жауаптар әртүрлі.', 'The rooms differ.'),
          ],
          reference: { answers: { angle: truth('nearestA') } },
          wrong: { answers: { angle: 0 }, why: L('Ближайшее препятствие не обязательно впереди.', 'Ең жақын кедергі міндетті түрде алдында емес.', 'The nearest obstacle is not always ahead.') },
          skill: 'sensor-distance',
        }),
      ],
    },
    // 8 — mini-test
    {
      title: L('Нарисовать полярную диаграмму', 'Полярлық диаграмма салу', 'Draw a polar chart'),
      goal: L('По точкам полярной диаграммы найти самый свободный сектор в двух сценах.', 'Полярлық диаграмма нүктелері бойынша екі сахнада ең бос секторды табу.', 'From a polar chart’s points find the freest sector in two scenes.'),
      summary: L('Точка на угле a и радиусе d — это «препятствие там». Пустые лучи (−1 или далеко) — свободный путь.', 'a бұрышындағы және d радиусындағы нүкте — «кедергі сонда». Бос сәулелер (−1 немесе алыс) — бос жол.', 'A point at angle a, radius d means “obstacle there”. Empty rays (−1 or far) are a free way.'),
      minutes: 12,
      practice: 15,
      skills: ['sensor-distance', 'strategy'],
      steps: [
        theory(
          'polar',
          L('Карта вокруг', 'Айналадағы карта', 'A map around'),
          L(
            'Полярная диаграмма: каждая пара (a, d) — точка на расстоянии d в направлении a.\n\nКоордината точки: **x = d·sin a, y = d·cos a**.\n\nПример: (30°, 400 мм) → x = 200 мм, y = 346 мм.\n\nСектора: слева (−90…−30°), впереди (−30…30°), справа (30…90°). Свободный сектор — где подряд идут лучи без близких точек.',
            'Полярлық диаграмма: әр (a, d) жұбы — a бағытында d қашықтықтағы нүкте.\n\nНүкте координатасы: **x = d·sin a, y = d·cos a**.\n\nМысал: (30°, 400 мм) → x = 200 мм, y = 346 мм.\n\nСекторлар: сол жақта (−90…−30°), алдында (−30…30°), оң жақта (30…90°). Бос сектор — жақын нүктелерсіз сәулелер қатар келетін жер.',
            'A polar chart: each pair (a, d) is a point at distance d in direction a.\n\nThe point is at **x = d·sin a, y = d·cos a**.\n\nExample: (30°, 400 mm) → x = 200 mm, y = 346 mm.\n\nSectors: left (−90…−30°), ahead (−30…30°), right (30…90°). A free sector has rays in a row with no near points.',
          ),
        ),
        lab({
          id: 'sector',
          mode: 'experiment',
          title: L('Свободный сектор', 'Бос сектор', 'The free sector'),
          task: L('Запусти обзор и по диаграмме выбери сектор с самым широким свободным проходом.', 'Шолуды іске қосып, диаграмма бойынша ең кең бос өткелі бар секторды таңда.', 'Run the scan and pick from the chart the sector with the widest free gap.'),
          scene: { kind: 'sonar', fence: SCENE_A, auto: SWEEP(), duration: 20 },
          answers: [choiceAnswer('sector', L('Сектор', 'Сектор', 'Sector'), sectors)],
          checks: [answerIs('sector', 'freeSector')],
          hints: [
            L('Близкие точки — стена на 50 см.', 'Жақын нүктелер — 50 см-дегі қабырға.', 'Near points are the wall at 50 cm.'),
            L('Ищи подряд идущие далёкие точки.', 'Қатар келетін алыс нүктелерді ізде.', 'Look for far points in a row.'),
            L('Одна далёкая точка — ещё не проход.', 'Бір алыс нүкте — әлі өткел емес.', 'One far point is not a gap yet.'),
          ],
          reference: { answers: { sector: truth('freeSector') } },
          wrong: { answers: { sector: 'middle' }, why: L('Выбран сектор с одним самым дальним лучом.', 'Бір ең алыс сәулесі бар сектор таңдалған.', 'The sector with one farthest ray was picked.') },
          skill: 'strategy',
        }),
        lab({
          id: 'sector2',
          mode: 'transfer',
          title: L('Другие залы', 'Басқа залдар', 'Other halls'),
          task: L('Тот же вопрос для двух других залов.', 'Басқа екі залға сол сұрақ.', 'The same question for two other halls.'),
          scene: { kind: 'sonar', fence: SCENE_B, auto: SWEEP(), duration: 20 },
          variants: [{ fence: SCENE_B }, { fence: SCENE_C }],
          variantLabels: [L('Зал 1', '1-зал', 'Hall 1'), L('Зал 2', '2-зал', 'Hall 2')],
          answers: [choiceAnswer('sector', L('Сектор', 'Сектор', 'Sector'), sectors)],
          checks: [answerIs('sector', 'freeSector')],
          hints: [
            L('Сначала найди все проходы.', 'Алдымен барлық өткелдерді тап.', 'First find all the gaps.'),
            L('Сравни, сколько лучей подряд свободно.', 'Қатар неше сәуле бос екенін салыстыр.', 'Compare how many rays in a row are free.'),
            L('Залы разные — ответы тоже.', 'Залдар әртүрлі — жауаптар да.', 'Different halls, different answers.'),
          ],
          reference: { answers: { sector: truth('freeSector') } },
          wrong: { answers: { sector: 'left' }, answersV: { 1: { sector: 'left' } }, why: L('Выбран сектор с самым дальним лучом, а не с самым широким проходом.', 'Ең кең өткел емес, ең алыс сәулесі бар сектор таңдалған.', 'The farthest ray, not the widest gap, was chosen.') },
          skill: 'strategy',
        }),
        choice(
          'mini-test',
          L('Мини-тест: на диаграмме у прохода 3 свободных луча, у щели — 1, но самый дальний. Куда ехать роботу шириной 16 см?', 'Шағын тест: диаграммада өткелдің 3 бос сәулесі бар, саңылаудың — 1, бірақ ең алысы. Ені 16 см робот қайда жүруі керек?', 'Mini-test: on the chart a gap has 3 free rays, a slit has 1 but the farthest. Where should a 16 cm robot go?'),
          [L('в проход с тремя свободными лучами', 'үш бос сәулесі бар өткелге', 'into the gap with three free rays'), L('в щель: там дальше всего', 'саңылауға: ол жерде ең алыс', 'into the slit: it is farthest'), L('никуда: −1 значит стена', 'ешқайда: −1 қабырғаны білдіреді', 'nowhere: −1 means a wall')],
          0,
          L('Дальность говорит, как глубоко, а число свободных лучей — как широко.', 'Қашықтық тереңдікті, ал бос сәулелер саны енді көрсетеді.', 'Range says how deep; the number of free rays says how wide.'),
          'strategy',
        ),
      ],
    },
    // 9
    {
      title: L('Сгладить одиночную ошибку', 'Жалғыз қатені тегістеу', 'Smooth a single error'),
      goal: L('Программа находит ближайшее препятствие верно, несмотря на ложное эхо (±1 см), в трёх случаях.', 'Бағдарлама жалған жаңғырыққа қарамастан ең жақын кедергіні дұрыс табады (±1 см), үш жағдайда.', 'The program finds the nearest obstacle correctly despite a false echo (±1 cm), in three cases.'),
      summary: L('Медиана трёх свежих чтений отбрасывает одиночный выброс.', 'Үш жаңа оқудың медианасы жалғыз шығарындыны алып тастайды.', 'The median of three fresh readings throws out a single outlier.'),
      minutes: 13,
      practice: 16,
      skills: ['sensor-distance', 'python'],
      steps: [
        theory(
          'median',
          L('Медиана трёх', 'Үшеудің медианасы', 'Median of three'),
          L(
            'Иногда датчик слышит чужое эхо (отражение от пола, соседний робот) и выдаёт ложное число.\n\n**Медиана** трёх чисел — среднее по порядку: m = a + b + c − min − max.\n\nПример: 512, 150, 508 → 512 + 150 + 508 − 150 − 512 = 508.\n\nЧтения должны быть **свежими**: между ними жди ≥ 40 мс, иначе прочитаешь одно и то же значение трижды.',
            'Кейде датчик бөгде жаңғырықты естиді (еденнен шағылу, көрші робот) және жалған сан береді.\n\nҮш санның **медианасы** — рет бойынша ортаңғысы: m = a + b + c − min − max.\n\nМысал: 512, 150, 508 → 512 + 150 + 508 − 150 − 512 = 508.\n\nОқулар **жаңа** болуы керек: арасында ≥ 40 мс күт, әйтпесе бір мәнді үш рет оқисың.',
            'Sometimes the sensor hears a stray echo (the floor, another robot) and gives a false number.\n\nThe **median** of three numbers is the middle one: m = a + b + c − min − max.\n\nExample: 512, 150, 508 → 512 + 150 + 508 − 150 − 512 = 508.\n\nReadings must be **fresh**: wait ≥ 40 ms between them, or you read the same value three times.',
          ),
        ),
        lab({
          id: 'glitch',
          title: L('Ложное эхо', 'Жалған жаңғырық', 'A false echo'),
          task: L('На 20° датчик один раз слышит ложное эхо. Сделай, чтобы на экране было верное расстояние до ближайшего препятствия в см.', '20°-та датчик бір рет жалған жаңғырық естиді. Экранда ең жақын кедергіге дейінгі дұрыс қашықтық см-мен болатындай ет.', 'At 20° the sensor hears one false echo. Make the screen show the true distance to the nearest obstacle in cm.'),
          scene: { kind: 'sonar', program: true, start: -60, boxes: [{ x: -180, y: 450, w: 200, h: 100 }], fence: { d: 900, openings: [] }, glitches: [{ a: 20, v: 150 }], table: { from: -60, to: 60, step: 20 }, duration: 5 },
          program: { lang: 'python', start: nearestProgram(false) },
          checks: [matchTruth('shownNum', 'nearestCm', { tol: 1, fail: L('На экране не то расстояние.', 'Экранда басқа қашықтық.', 'The screen shows the wrong distance.') }), noError()],
          hints: [
            L('Выведи каждое чтение через print.', 'Әр оқуды print арқылы шығар.', 'Print each reading.'),
            L('Одно из чисел явно выбивается.', 'Сандардың бірі анық ерекшеленеді.', 'One number clearly stands out.'),
            L('Три чтения через 50 мс и median3.', '50 мс сайын үш оқу және median3.', 'Three readings 50 ms apart and median3.'),
          ],
          reference: { config: { program: nearestProgram(true) } },
          wrong: { config: { program: nearestProgram(false) }, why: L('Ложные 15 см приняты за ближайшее препятствие.', 'Жалған 15 см ең жақын кедергі деп қабылданды.', 'The false 15 cm was taken as the nearest obstacle.') },
          skill: 'python',
        }),
        lab({
          id: 'glitch2',
          mode: 'transfer',
          title: L('Другие выбросы', 'Басқа шығарындылар', 'Other outliers'),
          task: L('Та же программа: выброс в другом месте и пропавшее эхо.', 'Сол бағдарлама: басқа жердегі шығарынды және жоғалған жаңғырық.', 'The same program: an outlier elsewhere and a dropped echo.'),
          scene: { kind: 'sonar', program: true, start: -60, boxes: [{ x: -180, y: 450, w: 200, h: 100 }], fence: { d: 900, openings: [] }, table: { from: -60, to: 60, step: 20 }, duration: 5 },
          variants: [{ glitches: [{ a: -40, v: 90 }] }, { glitches: [{ a: -20, v: -1 }] }],
          variantLabels: [L('Ложное близкое', 'Жалған жақын', 'False near'), L('Пропало эхо', 'Жаңғырық жоғалды', 'Lost echo')],
          program: { lang: 'python', start: nearestProgram(false) },
          checks: [matchTruth('shownNum', 'nearestCm', { tol: 1 }), noError()],
          hints: [
            L('−1 тоже выброс: медиана его уберёт.', '−1 де шығарынды: медиана оны алып тастайды.', '−1 is an outlier too: the median removes it.'),
            L('Без медианы ближний ящик пропадает.', 'Медианасыз жақын жәшік жоғалады.', 'Without the median the near box disappears.'),
            L('Используй ту же median3.', 'Сол median3-ті пайдалан.', 'Use the same median3.'),
          ],
          reference: { config: { program: nearestProgram(true) } },
          wrong: { config: { program: nearestProgram(false) }, why: L('Одно чтение на угол — выброс проходит.', 'Бұрышқа бір оқу — шығарынды өтеді.', 'One reading per angle lets the outlier through.') },
          skill: 'python',
        }),
      ],
    },
    // 10
    {
      title: L('Найти края препятствия', 'Кедергі шеттерін табу', 'Find an obstacle’s edges'),
      goal: L('По обзору найти настоящие углы левого и правого края ящика (±3°) и его ширину (±3 см).', 'Шолу бойынша жәшіктің сол және оң шетінің нақты бұрыштарын (±3°) және енін (±3 см) табу.', 'From a scan find the true angles of a box’s left and right edges (±3°) and its width (±3 cm).'),
      summary: L('Конус расширяет предмет на 8° с каждой стороны: настоящий край = видимый край, сдвинутый внутрь на 8°.', 'Конус затты әр жағынан 8°-қа кеңейтеді: нақты шет = ішке 8°-қа жылжытылған көрінетін шет.', 'The cone widens an object by 8° on each side: the true edge = the apparent edge moved 8° inward.'),
      minutes: 13,
      practice: 16,
      skills: ['sensor-distance', 'calibration'],
      steps: [
        theory(
          'edge-rule',
          L('Видимый и настоящий край', 'Көрінетін және нақты шет', 'Apparent and true edge'),
          L(
            'Ящик слышен, как только **край конуса** задел его угол. Поэтому видимый левый край на 8° левее настоящего, правый — на 8° правее.\n\nНастоящие края: a_L = видимый_L + 8°, a_R = видимый_R − 8°.\n\nШирина на расстоянии d: **w = d·(tg a_R − tg a_L)**.\n\nПример: видимые −20° и 20°, d = 600 мм → −12° и 12° → w = 600 · (0,213 + 0,213) = 255 мм.',
            'Жәшік **конус шеті** оның бұрышына тиген бойда естіледі. Сондықтан көрінетін сол шет нақтыдан 8° солға, оң шет 8° оңға.\n\nНақты шеттер: a_L = көрінетін_L + 8°, a_R = көрінетін_R − 8°.\n\nd қашықтықтағы ені: **w = d·(tg a_R − tg a_L)**.\n\nМысал: көрінетін −20° және 20°, d = 600 мм → −12° және 12° → w = 600 · (0,213 + 0,213) = 255 мм.',
            'A box is heard as soon as the **edge of the cone** touches its corner. So the apparent left edge is 8° left of the true one, the right 8° right.\n\nTrue edges: a_L = apparent_L + 8°, a_R = apparent_R − 8°.\n\nWidth at distance d: **w = d·(tan a_R − tan a_L)**.\n\nExample: apparent −20° and 20°, d = 600 mm → −12° and 12° → w = 600 · (0.213 + 0.213) = 255 mm.',
          ),
        ),
        lab({
          id: 'edges',
          mode: 'experiment',
          title: L('Края ящика', 'Жәшік шеттері', 'The box’s edges'),
          task: L('Обзор шагами по 2°. Запиши настоящие углы левого и правого края.', '2°-тық қадаммен шолу. Сол және оң шеттің нақты бұрыштарын жаз.', 'A scan in 2° steps. Write the true angles of the left and right edges.'),
          scene: { kind: 'sonar', boxes: [{ x: 40, y: 600, w: 240, h: 100 }], auto: { from: -40, to: 40, step: 2, speed: 90 }, duration: 14 },
          answers: [numAnswer('left', L('Левый край', 'Сол шет', 'Left edge'), 'deg'), numAnswer('right', L('Правый край', 'Оң шет', 'Right edge'), 'deg')],
          checks: [answerIs('left', 'edgeL', { tol: 3 }), answerIs('right', 'edgeR', { tol: 3 })],
          hints: [
            L('Найди первый и последний угол с точками около 60 см.', '60 см маңындағы нүктелері бар бірінші және соңғы бұрышты тап.', 'Find the first and last angle with points near 60 cm.'),
            L('Это видимые края.', 'Бұл көрінетін шеттер.', 'Those are the apparent edges.'),
            L('Сдвинь каждый на 8° внутрь.', 'Әрқайсысын ішке 8°-қа жылжыт.', 'Move each 8° inward.'),
          ],
          reference: { answers: { left: truth('edgeL'), right: truth('edgeR') } },
          wrong: { answers: { left: truth('apparentL'), right: truth('apparentR') }, why: L('Записаны видимые края без поправки на конус.', 'Конусқа түзетусіз көрінетін шеттер жазылған.', 'The apparent edges were written without the cone correction.') },
          skill: 'calibration',
        }),
        lab({
          id: 'edges2',
          mode: 'transfer',
          title: L('Ширина ящика', 'Жәшік ені', 'The box’s width'),
          task: L('Найди ширину ящика в сантиметрах.', 'Жәшіктің енін сантиметрмен тап.', 'Find the box’s width in centimetres.'),
          scene: { kind: 'sonar', boxes: [{ x: 0, y: 400, w: 200, h: 100 }], auto: { from: -40, to: 40, step: 2, speed: 90 }, duration: 14 },
          variants: [{ boxes: [{ x: 0, y: 400, w: 200, h: 100 }] }, { boxes: [{ x: -30, y: 800, w: 300, h: 100 }] }],
          variantLabels: [L('Ящик 1', '1-жәшік', 'Box 1'), L('Ящик 2', '2-жәшік', 'Box 2')],
          answers: [numAnswer('w', L('Ширина', 'Ені', 'Width'), 'cm')],
          checks: [answerIs('w', 'boxCm', { tol: 3 })],
          hints: [
            L('Сначала настоящие края.', 'Алдымен нақты шеттер.', 'First the true edges.'),
            L('d — расстояние до передней стенки.', 'd — алдыңғы қабырғаға дейінгі қашықтық.', 'd is the distance to the front face.'),
            L('w = d·(tg a_R − tg a_L).', 'w = d·(tg a_R − tg a_L).', 'w = d·(tan a_R − tan a_L).'),
          ],
          reference: { answers: { w: truth('boxCm') } },
          wrong: { answers: { w: 36 }, answersV: { 1: { w: 52 } }, why: L('Ширина посчитана по видимым краям — завышена.', 'Ені көрінетін шеттер бойынша есептелген — асыра.', 'The width from apparent edges is too big.') },
          skill: 'calibration',
        }),
      ],
    },
    // 11
    {
      title: L('Учесть ширину корпуса при выборе прохода', 'Өткел таңдағанда корпус енін ескеру', 'Account for body width when choosing a gap'),
      goal: L('Выбрать проход, в который робот 16 см проходит с запасом 2 см с каждой стороны, в трёх залах.', '16 см робот әр жағынан 2 см қормен өтетін өткелді үш залда таңдау.', 'Choose a gap a 16 cm robot fits with 2 cm to spare on each side, in three halls.'),
      summary: L('Проход годится, если его ширина ≥ корпус + 2·запас = 20 см. Видимый проход уже настоящего на 2·8°.', 'Өткел жарайды, егер оның ені ≥ корпус + 2·қор = 20 см. Көрінетін өткел нақтыдан 2·8°-қа тар.', 'A gap fits if its width ≥ body + 2·margin = 20 cm. The apparent gap is 2·8° narrower than the real one.'),
      minutes: 13,
      practice: 16,
      skills: ['sensor-distance', 'strategy'],
      steps: [
        theory(
          'body',
          L('Робот не точка', 'Робот нүкте емес', 'A robot is not a dot'),
          L(
            'Проход виден как ряд «пустых» лучей. Конус съедает по 8° с каждого края: **настоящий угол = видимый + 16°**.\n\nШирина прохода на расстоянии d: **w = 2·d·tg(Δ/2)**.\n\nПример: видимо 21°, d = 500 мм → Δ = 37° → w = 2 · 500 · tg 18,5° = 335 мм ≥ 200 мм — проходит.\n\nЩель: видимо 4° → Δ = 20° → w = 176 мм < 200 мм — нельзя, хотя луч там самый дальний.',
            'Өткел «бос» сәулелер қатары ретінде көрінеді. Конус әр шеттен 8° жейді: **нақты бұрыш = көрінетін + 16°**.\n\nd қашықтықтағы өткел ені: **w = 2·d·tg(Δ/2)**.\n\nМысал: көрінетіні 21°, d = 500 мм → Δ = 37° → w = 2 · 500 · tg 18,5° = 335 мм ≥ 200 мм — өтеді.\n\nСаңылау: көрінетіні 4° → Δ = 20° → w = 176 мм < 200 мм — болмайды, сәуле ол жерде ең алыс болса да.',
            'A gap shows as a row of “empty” rays. The cone eats 8° off each edge: **true angle = apparent + 16°**.\n\nGap width at distance d: **w = 2·d·tan(Δ/2)**.\n\nExample: apparent 21°, d = 500 mm → Δ = 37° → w = 2 · 500 · tan 18.5° = 335 mm ≥ 200 mm — it fits.\n\nA slit: apparent 4° → Δ = 20° → w = 176 mm < 200 mm — no, though its ray is the farthest.',
          ),
        ),
        lab({
          id: 'fit',
          mode: 'experiment',
          title: L('Какой проход', 'Қай өткел', 'Which gap'),
          task: L('Запусти обзор. Выбери проход, куда робот 16 см пройдёт с запасом 2 см с каждой стороны.', 'Шолуды іске қос. 16 см робот әр жағынан 2 см қормен өтетін өткелді таңда.', 'Run the scan. Choose the gap a 16 cm robot passes with 2 cm on each side.'),
          scene: { kind: 'sonar', fence: SCENE_A, auto: SWEEP(), duration: 20 },
          answers: [choiceAnswer('gap', L('Проход', 'Өткел', 'Gap'), labels)],
          checks: [answerIs('gap', 'passable')],
          hints: [
            L('Измерь видимую ширину каждого прохода в градусах.', 'Әр өткелдің көрінетін енін градуспен өлше.', 'Measure each gap’s apparent width in degrees.'),
            L('Прибавь 16° и переведи в миллиметры.', '16° қосып, миллиметрге айналдыр.', 'Add 16° and convert to millimetres.'),
            L('Нужно не меньше 200 мм.', 'Кемінде 200 мм керек.', 'You need at least 200 mm.'),
          ],
          reference: { answers: { gap: truth('passable') } },
          wrong: { answers: { gap: 'B' }, why: L('Выбрана щель с самым дальним лучом — корпус туда не пройдёт.', 'Ең алыс сәулесі бар саңылау таңдалған — корпус оған сыймайды.', 'The slit with the farthest ray — the body will not fit.') },
          skill: 'strategy',
        }),
        lab({
          id: 'fit2',
          mode: 'transfer',
          title: L('Ещё два зала', 'Тағы екі зал', 'Two more halls'),
          task: L('Тот же выбор в двух других залах.', 'Басқа екі залда сол таңдау.', 'The same choice in two other halls.'),
          scene: { kind: 'sonar', fence: SCENE_B, auto: SWEEP(), duration: 20 },
          variants: [{ fence: SCENE_B }, { fence: SCENE_C }],
          variantLabels: [L('Зал 1', '1-зал', 'Hall 1'), L('Зал 2', '2-зал', 'Hall 2')],
          answers: [choiceAnswer('gap', L('Проход', 'Өткел', 'Gap'), labels)],
          checks: [answerIs('gap', 'passable')],
          hints: [
            L('Буквы проходов слева направо.', 'Өткел әріптері солдан оңға.', 'Gap letters run left to right.'),
            L('Проверь все три прохода.', 'Үш өткелді де тексер.', 'Check all three gaps.'),
            L('Залы разные.', 'Залдар әртүрлі.', 'The halls differ.'),
          ],
          reference: { answers: { gap: truth('passable') } },
          wrong: { answers: { gap: 'A' }, answersV: { 1: { gap: 'A' } }, why: L('Снова выбран проход с самым дальним лучом.', 'Тағы ең алыс сәулесі бар өткел таңдалды.', 'Again the gap with the farthest ray.') },
          skill: 'strategy',
        }),
      ],
    },
    // 12 — project
    {
      title: L('Проект «Сканер проходов»', '«Өткел сканері» жобасы', 'Project “Gap scanner”'),
      goal: L('Робот сам выбирает проход и проезжает без касаний в трёх залах.', 'Робот өткелді өзі таңдап, үш залда тиіспей өтеді.', 'The robot picks a gap itself and drives through without touching in three halls.'),
      summary: L('Решение по ширине свободного сектора, а не по одному дальнему лучу, проверено пробным проездом.', 'Бір алыс сәуле бойынша емес, бос сектордың ені бойынша шешім сынақ жүрісімен тексерілді.', 'A decision by free-sector width, not one far ray, checked by a trial drive.'),
      minutes: 15,
      practice: 25,
      skills: ['sensor-distance', 'python', 'strategy'],
      kit: true,
      steps: [
        theory(
          'brief',
          L('Задание проекта', 'Жоба тапсырмасы', 'The brief'),
          L(
            'Робот стоит перед стеной из трёх проходов. Программа:\n1. Сканирует от −90° до 90° шагами по 5°, ждёт свежий импульс на каждом шаге.\n2. Ищет самую длинную серию свободных лучей (−1 или дальше 70 см).\n3. Поворачивает робота на середину серии: колёса проходят 2° на 1° поворота.\n4. Едет вперёд.\n\nПроверка: три зала, касаний нет.',
            'Робот үш өткелі бар қабырғаның алдында тұр. Бағдарлама:\n1. −90°-тан 90°-қа дейін 5°-тық қадаммен сканерлейді, әр қадамда жаңа импульсті күтеді.\n2. Бос сәулелердің (−1 немесе 70 см-ден алыс) ең ұзын сериясын іздейді.\n3. Роботты серияның ортасына бұрады: 1° бұрылысқа доңғалақтар 2° өтеді.\n4. Алға жүреді.\n\nТексеру: үш зал, тиісу жоқ.',
            'The robot faces a wall with three gaps. The program:\n1. Scans −90° to 90° in 5° steps, waiting for a fresh ping at each.\n2. Finds the longest run of free rays (−1 or beyond 70 cm).\n3. Turns the robot to the middle of the run: wheels travel 2° per 1° of turn.\n4. Drives forward.\n\nCheck: three halls, no touching.',
          ),
        ),
        lab({
          id: 'scanner',
          mode: 'project',
          title: L('Сканер проходов', 'Өткел сканері', 'Gap scanner'),
          task: L('Сейчас робот едет туда, где луч дальше всего. Перепиши выбор на самый широкий свободный сектор и объясни, почему так надёжнее.', 'Қазір робот сәуле ең алыс жерге жүреді. Таңдауды ең кең бос секторға қайта жаз және неге бұл сенімдірек екенін түсіндір.', 'Now the robot drives where the ray is farthest. Rewrite the choice to the widest free sector and explain why that is safer.'),
          scene: { kind: 'sonar', program: true, drive: true, start: -90, fence: SCENE_A, goalR: 700, duration: 14 },
          variants: [{ fence: SCENE_A }, { fence: SCENE_B }, { fence: SCENE_C }],
          variantLabels: [L('Зал 1', '1-зал', 'Hall 1'), L('Зал 2', '2-зал', 'Hall 2'), L('Зал 3', '3-зал', 'Hall 3')],
          program: { lang: 'python', start: passProgram(false) },
          checks: [
            metric('passed', { eq: true, fail: L('Робот не проехал через проход.', 'Робот өткелден өтпеді.', 'The robot did not get through.') }),
            metric('crashed', { eq: false, fail: L('Робот задел стену.', 'Робот қабырғаға тиді.', 'The robot touched the wall.') }),
            explainCheck(12),
            noError(),
          ],
          explain: {
            prompt: L('Почему самый дальний луч — плохой выбор и как ширина корпуса влияет на решение?', 'Неге ең алыс сәуле — жаман таңдау және корпус ені шешімге қалай әсер етеді?', 'Why is the farthest ray a bad choice and how does body width affect the decision?'),
            rubric: [L('Дальность не говорит о ширине', 'Қашықтық ен туралы айтпайды', 'Range says nothing about width'), L('Корпус 16 см плюс запас', '16 см корпус пен қор', 'A 16 cm body plus margin'), L('Серия свободных лучей = ширина сектора', 'Бос сәулелер сериясы = сектор ені', 'A run of free rays = sector width')],
          },
          hints: [
            L('Посмотри, куда поворачивает робот и где он касается.', 'Робот қайда бұрылатынын және қайда тиетінін қара.', 'See where the robot turns and where it touches.'),
            L('Считай подряд идущие свободные лучи: run_len.', 'Қатар келетін бос сәулелерді сана: run_len.', 'Count free rays in a row: run_len.'),
            L('Центр серии: run_start + (run_len − 1)·5/2.', 'Серия ортасы: run_start + (run_len − 1)·5/2.', 'Run centre: run_start + (run_len − 1)·5/2.'),
          ],
          reference: { config: { program: passProgram(true) }, explain: 'Самый дальний луч проходит в узкую щель, а корпус 16 см с запасом туда не пройдёт. Ширину прохода показывает серия свободных лучей подряд, поэтому выбираю середину самой длинной серии.' },
          wrong: { config: { program: passProgram(false) }, explain: 'Робот едет туда, где дальше, потому что там больше места и стена далеко.', why: L('Самый дальний луч ведёт в щель уже корпуса.', 'Ең алыс сәуле корпустан тар саңылауға апарады.', 'The farthest ray leads into a slit narrower than the body.') },
          skill: 'strategy',
        }),
        choice(
          'reflect',
          L('Что ещё сделает выбор прохода надёжнее на реальном поле?', 'Нақты алаңда өткел таңдауды тағы не сенімдірек етеді?', 'What else makes the gap choice more reliable on a real field?'),
          [L('повторить обзор ближе к проходу перед въездом', 'кірер алдында өткелге жақынырақ шолуды қайталау', 'repeat the scan closer to the gap before entering'), L('ехать быстрее, чтобы меньше задевать', 'аз тию үшін жылдамырақ жүру', 'drive faster to touch less'), L('убрать задержку между шагами', 'қадамдар арасындағы кідірісті алып тастау', 'remove the wait between steps')],
          0,
          L('Ближе конус уже, края видны точнее.', 'Жақында конус тар, шеттер дәлірек көрінеді.', 'Closer, the cone is narrower and edges are sharper.'),
          'strategy',
        ),
      ],
    },
  ],
}
