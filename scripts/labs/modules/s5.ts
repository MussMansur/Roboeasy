/** S5 "Optics and colour codes" — the optics scene (colour sensor on a carriage over coloured patches). */

import { L, type ModuleSrc, answerIs, choice, choiceAnswer, compare, explainCheck, lab, matchTruth, metric, noError, numAnswer, range, runs, select, theory, toggle, truth } from '../lib'

const HEAD = 'from hub import port, light_matrix\nimport color_sensor\nimport color\nimport runloop\n'
const MOTOR_HEAD = 'from hub import port, light_matrix\nimport color_sensor\nimport color\nimport motor\nimport runloop\n'

/** Letters for the built-in codes (one if-chain, the sandbox has no dictionaries). */
const LETTER_FN =
  '\ndef letter(c):\n    if c == color.RED:\n        return "R"\n    if c == color.ORANGE:\n        return "O"\n    if c == color.YELLOW:\n        return "Y"\n    if c == color.GREEN:\n        return "G"\n    if c == color.BLUE:\n        return "B"\n    if c == color.AZURE:\n        return "A"\n    if c == color.MAGENTA:\n        return "M"\n    if c == color.BLACK:\n        return "K"\n    return "?"\n'

/**
 * A reader that waits for a patch (reflection below 85 % of the white paper
 * for `n` samples in a row), reads it once with `classify`, then waits for
 * white again. `startGreen`: ignore everything before a green start mark.
 */
export const readerProgram = (o: { n?: number; classify: string; prelude?: string; startGreen?: boolean; fixedStart?: boolean; extra?: string }) =>
  HEAD +
  LETTER_FN +
  (o.extra ?? '') +
  '\nasync def main():\n    white = color_sensor.reflection(port.C)\n    out = ""\n    run = 0\n    on = False\n' +
  (o.startGreen || o.fixedStart ? '    started = False\n' : '') +
  (o.prelude ?? '') +
  '    while True:\n        refl = color_sensor.reflection(port.C)\n        if refl < white * 0.85:\n            run = run + 1\n        else:\n            run = 0\n            on = False\n' +
  `        if run == ${o.n ?? 8} and not on:\n            on = True\n            v = color_sensor.rgbi(port.C)\n            c = color_sensor.color(port.C)\n            s = ${o.classify}\n` +
  (o.startGreen
    ? '            if not started:\n                if s == "G":\n                    started = True\n            else:\n                out = out + s\n'
    : o.fixedStart
      ? '            if not started:\n                started = True\n            else:\n                out = out + s\n'
      : '            out = out + s\n') +
  '            light_matrix.write(out)\n        await runloop.sleep_ms(10)\n\nrunloop.run(main())\n'

/** Two-sample calibration: the first two patches are red and pink references; splits by g/r. */
const calibProgram = (mode: 'calib' | 'builtin' | 'fixed') =>
  readerProgram({
    classify: mode === 'builtin' ? 'skip_refs(letter(c))' : mode === 'fixed' ? 'pick_fixed(v)' : 'pick(v)',
    extra:
      '\nrefs = [0, 0]\nseen = [0]\n' +
      (mode === 'calib'
        ? '\ndef pick(v):\n    k = v[1] / max(v[0], 1)\n    if seen[0] < 2:\n        refs[seen[0]] = k\n        seen[0] = seen[0] + 1\n        return ""\n    if abs(refs[0] - refs[1]) < 0.05:\n        return "E"\n    if k > (refs[0] + refs[1]) / 2:\n        return "P"\n    return "R"\n'
        : mode === 'fixed'
          ? '\ndef pick_fixed(v):\n    if seen[0] < 2:\n        seen[0] = seen[0] + 1\n        return ""\n    if v[1] > 230:\n        return "P"\n    return "R"\n'
          : '\ndef skip_refs(s):\n    if seen[0] < 2:\n        seen[0] = seen[0] + 1\n        return ""\n    return s\n'),
  })

/** Unknown class: built-in letters, but a "dark orange" or a washed reading is "?". */
const unknownProgram = (withUnknown: boolean) =>
  readerProgram({
    classify: withUnknown ? 'sure(c, color_sensor.reflection(port.C), white)' : 'letter(c)',
    extra: withUnknown ? '\ndef sure(c, refl, white):\n    if c == color.ORANGE and refl < white * 0.4:\n        return "?"\n    return letter(c)\n' : '',
  })

/** Counting marks: naive (count every change), or debounced over n samples. */
const countProgram = (n: number | 'naive') =>
  HEAD +
  '\nasync def main():\n    count = 0\n' +
  (n === 'naive'
    ? '    last = color_sensor.color(port.C)\n    while True:\n        c = color_sensor.color(port.C)\n        if c != last and c != color.WHITE:\n            count = count + 1\n        last = c\n        light_matrix.write(str(count))\n        await runloop.sleep_ms(10)\n'
    : `    run = 0\n    on = False\n    while True:\n        c = color_sensor.color(port.C)\n        if c != color.WHITE:\n            run = run + 1\n        else:\n            run = 0\n            on = False\n        if run == ${n} and not on:\n            on = True\n            count = count + 1\n        light_matrix.write(str(count))\n        await runloop.sleep_ms(10)\n`) +
  '\nrunloop.run(main())\n'

/**
 * The project reader: drives the carriage with motor A at full speed and reads
 * each mark in its middle. A mark that ends before the read (too narrow at
 * this speed) or a doubtful colour gives "?"; with `reread` the carriage backs
 * up and passes that mark slowly.
 */
export const routeProgram = (reread: boolean) =>
  MOTOR_HEAD +
  LETTER_FN +
  '\nasync def slow_read(white, mark_start):\n    motor.stop(port.A)\n    # назад к точке за 40° до начала метки\n    back = motor.relative_position(port.A) - mark_start + 40\n    await motor.run_for_degrees(port.A, -back, 300)\n    motor.run(port.A, 120)\n    # сначала белый промежуток, потом край метки; цвет берём в самой тёмной точке\n    while color_sensor.reflection(port.C) < white * 0.85:\n        await runloop.sleep_ms(10)\n    while color_sensor.reflection(port.C) >= white * 0.85:\n        await runloop.sleep_ms(10)\n    best = 101\n    s = \"?\"\n    while color_sensor.reflection(port.C) < white * 0.85:\n        refl = color_sensor.reflection(port.C)\n        if refl < best:\n            best = refl\n            s = letter(color_sensor.color(port.C))\n        await runloop.sleep_ms(10)\n    motor.run(port.A, 700)\n    return s\n' +
  '\nasync def main():\n    white = color_sensor.reflection(port.C)\n    out = ""\n    started = False\n    run = 0\n    done = False\n    mark_start = 0\n    motor.run(port.A, 700)\n    while motor.relative_position(port.A) < 1500:\n        refl = color_sensor.reflection(port.C)\n        s = ""\n        if refl < white * 0.85:\n            run = run + 1\n            if run == 1:\n                mark_start = motor.relative_position(port.A)\n            # середина метки 15 мм — через 9 отсчётов после края\n            if run == 9:\n                done = True\n                c = color_sensor.color(port.C)\n                s = letter(c)\n                if c == color.ORANGE and refl < white * 0.4:\n                    s = "?"\n        else:\n            if run >= 2 and not done:\n                s = "?"\n            run = 0\n            done = False\n' +
  (reread ? '        if s == "?":\n            s = await slow_read(white, mark_start)\n            run = 0\n            done = False\n' : '') +
  '        if s != "":\n            if not started:\n                if s == "G":\n                    started = True\n            else:\n                out = out + s\n            light_matrix.write(out)\n        await runloop.sleep_ms(10)\n    motor.stop(port.A)\n\nrunloop.run(main())\n'

const strip = (cs: string[], o: { x0?: number; gap?: number; w?: number; narrow?: number } = {}) =>
  cs.map((c, i) => ({ x: (o.x0 ?? 20) + i * (o.gap ?? 30), w: i === o.narrow ? 8 : (o.w ?? 15), c }))
const scan = (cs: string[], extra: Record<string, unknown> = {}, o: Parameters<typeof strip>[1] = {}) => {
  const patches = strip(cs, o)
  const length = patches[patches.length - 1].x + patches[patches.length - 1].w + 15
  return { kind: 'optics', program: true, patches, length, x0: 0, speed: 60, duration: length / 60 + 0.5, ...extra }
}
/** A scan's params for a variant (the kind stays the step's). */
const scanV = (cs: string[]) => {
  const { kind: _kind, ...rest } = scan(cs)
  return rest
}
const STATIC_SAMPLES = (samples: string[]) => ({ kind: 'optics', patches: [{ x: 0, w: 40, c: samples[0] }], x0: 20, target: 0, samples, duration: 1 })
const colorNames = (names: string[]) =>
  names.map((n) => ({
    value: n,
    label: {
      red: L('красный', 'қызыл', 'red'),
      yellow: L('жёлтый', 'сары', 'yellow'),
      blue: L('синий', 'көк', 'blue'),
      green: L('зелёный', 'жасыл', 'green'),
      black: L('чёрный', 'қара', 'black'),
      azure: L('голубой', 'көгілдір', 'azure'),
      magenta: L('пурпурный', 'күлгін', 'magenta'),
      orange: L('оранжевый', 'қызғылт сары', 'orange'),
      brown: L('коричневый', 'қоңыр', 'brown'),
    }[n]!,
  }))

export const S5: ModuleSrc = {
  code: 'S5',
  family: 'spike',
  track: 'spike-lab-s5',
  icon: 'Palette',
  color: 'var(--blk-light)',
  title: L('Оптика и цветовые коды', 'Оптика және түс кодтары', 'Optics and colour codes'),
  description: L(
    'Цвет и отражённый свет, фон, высота датчика, кожух, блики, матовое и глянцевое, похожие цвета, класс «неизвестно», время над меткой, двойные чтения, стартовая метка, считыватель маршрута.',
    'Түс және шағылған жарық, фон, датчик биіктігі, қаптама, жылтыр, күңгірт және жылтыр беттер, ұқсас түстер, «белгісіз» класы, белгі үстіндегі уақыт, қос оқу, бастау белгісі, бағыт оқығышы.',
    'Colour vs reflected light, ambient light, sensor height, a shield, glare, matte and gloss, similar colours, an “unknown” class, time over a mark, double reads, a start mark, a route reader.',
  ),
  prerequisites: ['spike-lab-s1'],
  units: [L('Исследование', 'Зерттеу', 'Explore'), L('Эксперимент', 'Тәжірибе', 'Experiment'), L('Применение', 'Қолдану', 'Apply')],
  sim: 'optics: пятно датчика растёт с высотой и усредняет полосы; свет светодиода с тенью вблизи и спадом вдали, фоновый свет (кожух ослабляет), блик глянца при взгляде прямо вниз; RGBI 0–1024 с шумом, отражение %, встроенный цвет по оттенку и насыщенности с ответом −1; каретка с постоянной скоростью или на моторе A',
  project: { pass: 'Код из трёх меток после стартовой прочитан верно при свете 20 % и 90 %; на узкой метке «?» вызывает откат и медленное перечитывание', catch: 'Без повторного чтения узкая метка записывается как «?» или пропускается' },
  lessons: [
    // 1
    {
      title: L('Различить цвет и отражённый свет', 'Түс пен шағылған жарықты ажырату', 'Colour vs reflected light'),
      goal: L('Найти среди образцов самый светлый по отражению — в трёх наборах.', 'Үлгілер арасынан шағылу бойынша ең ашығын үш жиынтықта табу.', 'Find the brightest sample by reflection in three sets.'),
      summary: L('Цвет — какой свет отражается, отражение — сколько. Жёлтый «светлее» красного, хотя оба яркие.', 'Түс — қай жарық шағылады, шағылу — қанша. Сары қызылдан «ашығырақ», екеуі де жарқын болса да.', 'Colour is which light comes back, reflection is how much. Yellow is “brighter” than red though both look vivid.'),
      minutes: 12,
      practice: 14,
      skills: ['sensor-color'],
      steps: [
        theory(
          'two-things',
          L('Два разных вопроса', 'Екі түрлі сұрақ', 'Two different questions'),
          L(
            'Датчик светит белым и ловит отражённый свет тремя каналами: R, G, B (0…1024).\n\n**Отражение** `color_sensor.reflection(port.C)` — средняя доля света, 0…100 %.\n**Цвет** `color_sensor.color(port.C)` — какой канал сильнее.\n\nПример: жёлтая бумага отражает R = 0,86 и G = 0,80 — отражение около 57 %. Красная: R = 0,78, G = 0,10 — около 32 %. Оба цвета насыщенные, но жёлтый светлее.',
            'Датчик ақ жарықпен жарықтандырып, шағылған жарықты үш арнамен ұстайды: R, G, B (0…1024).\n\n**Шағылу** `color_sensor.reflection(port.C)` — жарықтың орташа үлесі, 0…100 %.\n**Түс** `color_sensor.color(port.C)` — қай арна күштірек.\n\nМысал: сары қағаз R = 0,86 және G = 0,80 шағылдырады — шағылу шамамен 57 %. Қызыл: R = 0,78, G = 0,10 — шамамен 32 %. Екі түс те қанық, бірақ сары ашығырақ.',
            'The sensor shines white and catches the reflected light in three channels: R, G, B (0…1024).\n\n**Reflection** `color_sensor.reflection(port.C)` is the average share of light, 0…100 %.\n**Colour** `color_sensor.color(port.C)` is which channel wins.\n\nExample: yellow paper reflects R = 0.86 and G = 0.80 — about 57 % reflection. Red: R = 0.78, G = 0.10 — about 32 %. Both are vivid, but yellow is brighter.',
          ),
        ),
        lab({
          id: 'brightest',
          mode: 'explore',
          title: L('Самый светлый образец', 'Ең ашық үлгі', 'The brightest sample'),
          task: L('Поставь датчик над каждым образцом (запусти не меньше трёх раз) и выбери тот, у которого больше отражение.', 'Датчикті әр үлгінің үстіне қой (кемінде үш рет іске қос) және шағылуы көбірегін таңда.', 'Put the sensor over each sample (run at least three times) and choose the one with the highest reflection.'),
          scene: STATIC_SAMPLES(['red', 'yellow', 'blue', 'green']),
          controls: [select('sample', L('Образец', 'Үлгі', 'Sample'), colorNames(['red', 'yellow', 'blue', 'green']))],
          start: { sample: 'red' },
          answers: [choiceAnswer('pick', L('Самый светлый', 'Ең ашығы', 'The brightest'), colorNames(['red', 'yellow', 'blue', 'green']))],
          checks: [runs('sample', 3), answerIs('pick', 'brightest')],
          hints: [
            L('Смотри строку «Отражение», а не на цвет картинки.', 'Түске емес, «Шағылу» жолына қара.', 'Look at the “Reflection” row, not the picture’s colour.'),
            L('Сравни все четыре образца.', 'Төрт үлгіні де салыстыр.', 'Compare all four samples.'),
            L('Больше всего света возвращает тот, у кого высоки сразу два канала.', 'Екі арнасы бірден жоғары үлгі ең көп жарық қайтарады.', 'The one with two high channels returns the most light.'),
          ],
          reference: { config: { sample: 'yellow' }, history: [{ sample: 'red' }, { sample: 'blue' }, { sample: 'yellow' }], answers: { pick: truth('brightest') } },
          wrong: { config: { sample: 'red' }, history: [{ sample: 'red' }, { sample: 'blue' }, { sample: 'green' }], answers: { pick: 'red' }, why: L('Красный кажется ярким, но отражает меньше света, чем жёлтый.', 'Қызыл жарқын көрінеді, бірақ сарыдан аз жарық шағылдырады.', 'Red looks vivid but reflects less light than yellow.') },
          skill: 'sensor-color',
        }),
        lab({
          id: 'brightest2',
          mode: 'transfer',
          title: L('Другие наборы', 'Басқа жиынтықтар', 'Other sets'),
          task: L('В каждом наборе найди образец с наибольшим отражением.', 'Әр жиынтықта шағылуы ең көп үлгіні тап.', 'In each set find the sample with the highest reflection.'),
          scene: STATIC_SAMPLES(['black', 'green', 'azure']),
          variants: [{ samples: ['black', 'green', 'azure'] }, { samples: ['magenta', 'orange', 'brown'] }],
          variantLabels: [L('Набор 1', '1-жиынтық', 'Set 1'), L('Набор 2', '2-жиынтық', 'Set 2')],
          controls: [select('sample', L('Образец', 'Үлгі', 'Sample'), colorNames(['black', 'green', 'azure', 'magenta', 'orange', 'brown']))],
          start: { sample: 'black' },
          answers: [choiceAnswer('pick', L('Самый светлый', 'Ең ашығы', 'The brightest'), colorNames(['black', 'green', 'azure', 'magenta', 'orange', 'brown']))],
          checks: [answerIs('pick', 'brightest')],
          hints: [
            L('Измерь каждый образец своего набора.', 'Өз жиынтығыңның әр үлгісін өлше.', 'Measure each sample of the set.'),
            L('Голубой отражает и зелёный, и синий свет.', 'Көгілдір жасыл да, көк те жарықты шағылдырады.', 'Azure reflects both green and blue light.'),
            L('Оранжевый и пурпурный близки — смотри на числа.', 'Қызғылт сары мен күлгін жақын — сандарға қара.', 'Orange and magenta are close — trust the numbers.'),
          ],
          reference: { answers: { pick: truth('brightest') } },
          wrong: { answers: { pick: 'green' }, answersV: { 1: { pick: 'magenta' } }, why: L('Выбран «самый яркий на вид», а не по отражению.', 'Шағылу бойынша емес, «көрінісі ең жарқын» таңдалған.', 'Picked the most vivid-looking, not by reflection.') },
          skill: 'sensor-color',
        }),
      ],
    },
    // 2
    {
      title: L('Измерить фоновое освещение', 'Фондық жарықты өлшеу', 'Measure the ambient light'),
      goal: L('Показать, что свет в комнате поднимает показания на чёрном, и измерить прибавку с кожухом и без (±2 %).', 'Бөлмедегі жарық қарада көрсеткішті көтеретінін көрсетіп, қаптамамен және қаптамасыз қосылымды өлшеу (±2 %).', 'Show that room light raises the reading on black, and measure the rise with and without a shield (±2 %).'),
      summary: L('Отражение = свет датчика + свет комнаты. Прибавку видно на чёрном: свой свет он почти не отражает.', 'Шағылу = датчик жарығы + бөлме жарығы. Қосылым қарада көрінеді: ол өз жарығын әрең шағылдырады.', 'Reflection = the sensor’s light + room light. The rise shows on black: it hardly reflects the sensor’s own light.'),
      minutes: 12,
      practice: 14,
      skills: ['sensor-color', 'calibration'],
      steps: [
        theory(
          'ambient',
          L('Чужой свет', 'Бөгде жарық', 'Somebody else’s light'),
          L(
            'Датчик не знает, чей свет пришёл: от его светодиода или от лампы в комнате.\n\nНа **чёрном** свет датчика почти не возвращается, поэтому прибавка от комнаты видна лучше всего.\n\nПрибавка = отражение(свет включён) − отражение(свет выключен), в процентах.\n\nПример: 19 % − 4 % = 15 %. С кожухом: 6 % − 4 % = 2 %.',
            'Датчик жарықтың кімдікі екенін білмейді: өз жарық диодынан ба, әлде бөлмедегі шамнан ба.\n\n**Қарада** датчик жарығы әрең қайтады, сондықтан бөлмеден қосылым жақсы көрінеді.\n\nҚосылым = шағылу(жарық қосулы) − шағылу(жарық сөнулі), пайызбен.\n\nМысал: 19 % − 4 % = 15 %. Қаптамамен: 6 % − 4 % = 2 %.',
            'The sensor cannot tell whose light arrived: its own LED or the room lamp.\n\nOn **black** the sensor’s own light hardly comes back, so the room’s share shows best.\n\nRise = reflection(lights on) − reflection(lights off), in percent.\n\nExample: 19 % − 4 % = 15 %. With a shield: 6 % − 4 % = 2 %.',
          ),
        ),
        lab({
          id: 'room',
          mode: 'experiment',
          title: L('Свет в комнате', 'Бөлмедегі жарық', 'Room light'),
          task: L('Датчик над чёрным. Сделай два запуска с разным светом в комнате и сравни отражение.', 'Датчик қараның үстінде. Бөлмедегі әртүрлі жарықпен екі рет іске қос және шағылуды салыстыр.', 'The sensor is over black. Do two runs with different room light and compare reflection.'),
          scene: { kind: 'optics', patches: [{ x: 0, w: 40, c: 'black' }], x0: 20, target: 0, duration: 1 },
          controls: [range('ambient', L('Свет в комнате', 'Бөлмедегі жарық', 'Room light'), 0, 100, 10, 'pct')],
          start: { ambient: 0 },
          checks: [compare('ambient', 'refl', 'up'), runs('ambient', 2)],
          hints: [
            L('Сначала выключи свет (0 %).', 'Алдымен жарықты сөндір (0 %).', 'First turn the light off (0 %).'),
            L('Потом включи ярко и запусти снова.', 'Сосын жарқын қосып, қайта іске қос.', 'Then turn it on brightly and run again.'),
            L('Сравни строки «Отражение».', '«Шағылу» жолдарын салыстыр.', 'Compare the “Reflection” rows.'),
          ],
          reference: { config: { ambient: 100 }, history: [{ ambient: 0 }, { ambient: 100 }] },
          wrong: { config: { ambient: 0 }, history: [{ ambient: 0 }], why: L('Один запуск — влияние света не видно.', 'Бір іске қосу — жарық әсері көрінбейді.', 'One run — the light’s effect is not visible.') },
          skill: 'sensor-color',
        }),
        lab({
          id: 'room-add',
          mode: 'transfer',
          title: L('С кожухом и без', 'Қаптамамен және қаптамасыз', 'With and without a shield'),
          task: L('Свет в комнате 100 %. Найди прибавку от комнатного света на чёрном в каждом опыте.', 'Бөлмедегі жарық 100 %. Әр тәжірибеде қарада бөлме жарығынан қосылымды тап.', 'Room light 100 %. Find the room light’s rise on black in each run.'),
          scene: { kind: 'optics', patches: [{ x: 0, w: 40, c: 'black' }], x0: 20, target: 0, ambient: 100, duration: 1 },
          variants: [{ shield: false }, { shield: true }],
          variantLabels: [L('Без кожуха', 'Қаптамасыз', 'No shield'), L('С кожухом', 'Қаптамамен', 'Shield')],
          controls: [range('ambient', L('Свет в комнате', 'Бөлмедегі жарық', 'Room light'), 0, 100, 10, 'pct')],
          start: { ambient: 100 },
          answers: [numAnswer('add', L('Прибавка', 'Қосылым', 'Rise'), 'pct')],
          checks: [answerIs('add', 'ambAdd', { tol: 2 })],
          hints: [
            L('Измерь при 100 % и при 0 %.', '100 % және 0 %-да өлше.', 'Measure at 100 % and at 0 %.'),
            L('Прибавка — разность.', 'Қосылым — айырма.', 'The rise is the difference.'),
            L('Верни ползунок на 100 % перед проверкой.', 'Тексеру алдында жүгірткіні 100 %-ға қайтар.', 'Put the slider back to 100 % before checking.'),
          ],
          reference: { config: { ambient: 100 }, answers: { add: truth('ambAdd') } },
          wrong: { config: { ambient: 100 }, answers: { add: 15 }, why: L('Кожух не учтён: прибавка с ним почти нулевая.', 'Қаптама ескерілмеген: онымен қосылым нөлге жуық.', 'The shield was ignored: with it the rise is almost zero.') },
          skill: 'calibration',
        }),
      ],
    },
    // 3
    {
      title: L('Подобрать высоту установки', 'Орнату биіктігін таңдау', 'Choose the mounting height'),
      goal: L('Найти высоту, при которой контраст чёрное–белое не меньше 70 % и на широкой, и на узкой (5 мм) линии.', 'Кең де, тар (5 мм) сызықта да қара–ақ контрасты кемінде 70 % болатын биіктікті табу.', 'Find a height giving a black–white contrast of at least 70 % on both a wide and a narrow (5 mm) line.'),
      summary: L('Слишком близко — тень, слишком далеко — слабый свет и широкое пятно. Пятно ≈ 2 мм + 0,5·h.', 'Тым жақын — көлеңке, тым алыс — әлсіз жарық және кең дақ. Дақ ≈ 2 мм + 0,5·h.', 'Too close — shadow; too far — weak light and a wide spot. Spot ≈ 2 mm + 0.5·h.'),
      minutes: 13,
      practice: 15,
      skills: ['sensor-color', 'calibration'],
      steps: [
        theory(
          'height',
          L('Пятно света', 'Жарық дағы', 'The light spot'),
          L(
            'Датчик видит **пятно**, диаметр которого растёт с высотой h: d ≈ 2 мм + 0,5·h.\n\nВплотную (h < 5 мм) корпус затеняет светодиод. Высоко — свет слабеет, а пятно накрывает и линию, и белое вокруг.\n\nПример: h = 8 мм → d = 6 мм. Линию 5 мм пятно не накрывает целиком: чёрное смешивается с белым, контраст падает.',
            'Датчик биіктігімен h диаметрі өсетін **дақты** көреді: d ≈ 2 мм + 0,5·h.\n\nЖақын (h < 5 мм) корпус жарық диодын көлеңкелейді. Биік — жарық әлсірейді, ал дақ сызықты да, айналадағы ақты да жабады.\n\nМысал: h = 8 мм → d = 6 мм. 5 мм сызықты дақ толық жаппайды: қара ақпен араласады, контраст түседі.',
            'The sensor sees a **spot** whose diameter grows with height h: d ≈ 2 mm + 0.5·h.\n\nRight up close (h < 5 mm) the case shades the LED. High up the light weakens and the spot covers the line and the white around it.\n\nExample: h = 8 mm → d = 6 mm. A 5 mm line is not fully covered: black mixes with white and contrast drops.',
          ),
        ),
        lab({
          id: 'contrast',
          mode: 'experiment',
          title: L('Лучший контраст', 'Ең жақсы контраст', 'Best contrast'),
          task: L('Датчик проезжает над широкой чёрной полосой. Подбери высоту, чтобы контраст был не меньше 70 %.', 'Датчик кең қара жолақтың үстінен өтеді. Контраст кемінде 70 % болатындай биіктікті таңда.', 'The sensor passes over a wide black band. Choose the height for at least 70 % contrast.'),
          scene: { kind: 'optics', patches: [{ x: 40, w: 30, c: 'black' }], x0: 0, speed: 40, duration: 2.4, target: 0 },
          controls: [range('h', L('Высота', 'Биіктік', 'Height'), 3, 16, 1, 'mm')],
          start: { h: 14 },
          checks: [metric('contrast', { min: 70, fail: L('Контраст меньше 70 %.', 'Контраст 70 %-дан аз.', 'Contrast is below 70 %.') }), runs('h', 2)],
          hints: [
            L('Сейчас датчик высоко — свет слабый.', 'Қазір датчик биік — жарық әлсіз.', 'The sensor is high now — the light is weak.'),
            L('Слишком низко тоже плохо — тень.', 'Тым төмен де жаман — көлеңке.', 'Too low is bad too — shadow.'),
            L('Попробуй 7–8 мм.', '7–8 мм байқап көр.', 'Try 7–8 mm.'),
          ],
          reference: { config: { h: 7 }, history: [{ h: 14 }, { h: 7 }] },
          wrong: { config: { h: 12 }, history: [{ h: 14 }, { h: 12 }], why: L('12 мм — свет ослаб, контраст около 56 %.', '12 мм — жарық әлсіреді, контраст шамамен 56 %.', '12 mm — light is weaker, contrast about 56 %.') },
          skill: 'calibration',
        }),
        lab({
          id: 'contrast-narrow',
          mode: 'transfer',
          title: L('Узкая линия', 'Тар сызық', 'A narrow line'),
          task: L('Одна высота для двух полос: 30 мм и 5 мм. Контраст на обеих — не меньше 70 %.', 'Екі жолаққа бір биіктік: 30 мм және 5 мм. Екеуінде де контраст кемінде 70 %.', 'One height for two bands: 30 mm and 5 mm. Contrast at least 70 % on both.'),
          scene: { kind: 'optics', patches: [{ x: 40, w: 30, c: 'black' }], x0: 0, speed: 40, duration: 2.4, target: 0 },
          variants: [{ patches: [{ x: 40, w: 30, c: 'black' }] }, { patches: [{ x: 40, w: 5, c: 'black' }] }],
          variantLabels: [L('30 мм', '30 мм', '30 mm'), L('5 мм', '5 мм', '5 mm')],
          controls: [range('h', L('Высота', 'Биіктік', 'Height'), 3, 16, 1, 'mm')],
          start: { h: 8 },
          checks: [metric('contrast', { min: 70 })],
          hints: [
            L('На 8 мм пятно 6 мм — шире линии.', '8 мм-де дақ 6 мм — сызықтан кең.', 'At 8 mm the spot is 6 mm — wider than the line.'),
            L('Чуть ниже — пятно меньше.', 'Сәл төмен — дақ кіші.', 'A bit lower — a smaller spot.'),
            L('Но не ниже 6 мм — тень.', 'Бірақ 6 мм-ден төмен емес — көлеңке.', 'But not below 6 mm — shadow.'),
          ],
          reference: { config: { h: 7 } },
          wrong: { config: { h: 8 }, why: L('На 8 мм пятно шире 5-мм линии — контраст 63 %.', '8 мм-де дақ 5 мм сызықтан кең — контраст 63 %.', 'At 8 mm the spot is wider than the 5 mm line — 63 % contrast.') },
          skill: 'calibration',
        }),
      ],
    },
    // 4 — mini-test
    {
      title: L('Сделать защитный кожух', 'Қорғаныс қаптамасын жасау', 'Build a shield'),
      goal: L('С кожухом показания на сером при мигающем свете меняются не больше чем на 4 %.', 'Қаптамамен жыпылықтаған жарықта сұр үстіндегі көрсеткіш 4 %-дан артық өзгермейді.', 'With a shield the reading on grey under flickering light changes by at most 4 %.'),
      summary: L('Кожух закрывает датчик от света комнаты: свет датчика остаётся, чужой — почти исчезает.', 'Қаптама датчикті бөлме жарығынан жабады: датчик жарығы қалады, бөгдесі — дерлік жоғалады.', 'A shield hides the sensor from room light: its own light stays, the foreign light almost vanishes.'),
      minutes: 12,
      practice: 14,
      skills: ['sensor-color', 'structures'],
      steps: [
        theory(
          'shield',
          L('Юбка для датчика', 'Датчикке арналған белдемше', 'A skirt for the sensor'),
          L(
            'Люди ходят мимо, лампа мигает — свет в комнате меняется, а с ним и показания.\n\n**Кожух** из деталей вокруг датчика пропускает к поверхности свет датчика, но отсекает около 90 % света комнаты.\n\nПример: без кожуха показания скачут на 19 %, с кожухом — на 2 %. Порог «чёрное/белое» перестаёт срабатывать зря.',
            'Адамдар өтеді, шам жыпылықтайды — бөлмедегі жарық өзгереді, онымен бірге көрсеткіш те.\n\nДатчик айналасындағы бөлшектерден жасалған **қаптама** бетке датчик жарығын өткізеді, бірақ бөлме жарығының шамамен 90 %-ын кеседі.\n\nМысал: қаптамасыз көрсеткіш 19 %-ға секіреді, қаптамамен — 2 %-ға. «Қара/ақ» шегі бекер іске қосылмайды.',
            'People walk by, a lamp flickers — the room light changes and so does the reading.\n\nA **shield** of parts around the sensor lets the sensor’s light reach the surface but cuts about 90 % of room light.\n\nExample: without it the reading jumps by 19 %, with it by 2 %. The black/white threshold stops firing by mistake.',
          ),
        ),
        lab({
          id: 'flicker',
          title: L('Мигающий свет', 'Жыпылықтаған жарық', 'Flickering light'),
          task: L('Свет в комнате меняется. Добейся, чтобы показания на сером скакали не больше чем на 4 %.', 'Бөлмедегі жарық өзгереді. Сұр үстіндегі көрсеткіш 4 %-дан артық секірмейтіндей ет.', 'The room light changes. Make the reading on grey jump by at most 4 %.'),
          scene: { kind: 'optics', patches: [{ x: 0, w: 40, c: 'gray' }], x0: 20, duration: 3, flicker: [{ d: 0.5, a: 20 }, { d: 0.5, a: 90 }, { d: 0.5, a: 10 }, { d: 1.5, a: 60 }] },
          controls: [toggle('shield', L('Кожух надет', 'Қаптама кигізілген', 'Shield on'))],
          start: { shield: false },
          checks: [metric('swing', { max: 4, fail: L('Показания скачут больше чем на 4 %.', 'Көрсеткіш 4 %-дан артық секіреді.', 'The reading jumps over 4 %.') })],
          hints: [
            L('Посмотри на график отражения.', 'Шағылу графигіне қара.', 'Look at the reflection graph.'),
            L('Скачки совпадают со сменой света.', 'Секірулер жарық ауысуымен сәйкес.', 'The jumps match the light changes.'),
            L('Надень кожух.', 'Қаптаманы киг.', 'Put on the shield.'),
          ],
          reference: { config: { shield: true } },
          wrong: { config: { shield: false }, why: L('Без кожуха показания скачут на 19 %.', 'Қаптамасыз көрсеткіш 19 %-ға секіреді.', 'Without the shield the reading jumps 19 %.') },
          skill: 'sensor-color',
        }),
        lab({
          id: 'flicker2',
          mode: 'transfer',
          title: L('Разные комнаты', 'Әртүрлі бөлмелер', 'Different rooms'),
          task: L('Без кожуха измерь, на сколько процентов скачут показания в каждой комнате.', 'Қаптамасыз әр бөлмеде көрсеткіш неше пайызға секіретінін өлше.', 'Without a shield measure how many percent the reading jumps in each room.'),
          scene: { kind: 'optics', patches: [{ x: 0, w: 40, c: 'gray' }], x0: 20, duration: 3 },
          variants: [{ flicker: [{ d: 1, a: 30 }, { d: 1, a: 50 }, { d: 1, a: 30 }] }, { flicker: [{ d: 1, a: 10 }, { d: 1, a: 100 }, { d: 1, a: 40 }] }],
          variantLabels: [L('Класс', 'Сынып', 'Classroom'), L('У окна', 'Терезе жанында', 'By the window')],
          answers: [numAnswer('sw', L('Размах', 'Құлаш', 'Swing'), 'pct')],
          checks: [answerIs('sw', 'swingT', { tol: 2 })],
          hints: [
            L('Поставь курсоры на самое высокое и низкое место.', 'Курсорларды ең биік және ең төмен жерге қой.', 'Put cursors on the highest and lowest points.'),
            L('Размах = максимум − минимум.', 'Құлаш = максимум − минимум.', 'Swing = max − min.'),
            L('У окна размах больше.', 'Терезе жанында құлаш үлкен.', 'By the window it is bigger.'),
          ],
          reference: { answers: { sw: truth('swingT') } },
          wrong: { answers: { sw: 19 }, why: L('Взят размах из прошлого опыта.', 'Өткен тәжірибедегі құлаш алынған.', 'The last run’s swing was used.') },
          skill: 'sensor-color',
        }),
        choice(
          'mini-test',
          L('Мини-тест: зачем кожуху щель снизу 2–3 мм, а не плотное касание бумаги?', 'Шағын тест: неге қаптаманың астында қағазға тығыз тиюдің орнына 2–3 мм саңылау керек?', 'Mini-test: why leave a 2–3 mm gap under the shield instead of touching the paper?'),
          [L('чтобы не цеплять поверхность и не тереть метки', 'бетке ілінбеу және белгілерді өшірмеу үшін', 'so it does not catch the surface or rub the marks'), L('чтобы пропустить больше света комнаты', 'бөлме жарығын көбірек өткізу үшін', 'to let in more room light'), L('чтобы датчик видел дальше', 'датчик алысырақ көру үшін', 'so the sensor sees farther')],
          0,
          L('Маленькая щель почти не пропускает свет, но робот едет свободно.', 'Кішкентай саңылау жарықты әрең өткізеді, бірақ робот еркін жүреді.', 'A small gap lets in almost no light, and the robot moves freely.'),
          'structures',
        ),
      ],
    },
    // 5
    {
      title: L('Исследовать блики', 'Жылтырды зерттеу', 'Investigate glare'),
      goal: L('Наклонить датчик так, чтобы глянцевые метки распознавались верно в трёх цветах.', 'Жылтыр белгілер үш түсте дұрыс танылатындай датчикті еңкейту.', 'Tilt the sensor so glossy marks are recognised correctly in three colours.'),
      summary: L('Глянец отражает свет датчика зеркально прямо назад; наклон на 15° отводит блик в сторону.', 'Жылтыр датчик жарығын айнадай тура кері шағылдырады; 15° еңкейту жылтырды бір жаққа бұрады.', 'Gloss mirrors the sensor’s light straight back; a 15° tilt sends the glare aside.'),
      minutes: 12,
      practice: 14,
      skills: ['sensor-color'],
      steps: [
        theory(
          'glare',
          L('Зеркальце на бумаге', 'Қағаздағы айна', 'A mirror on paper'),
          L(
            'Глянцевая плёнка работает как зеркало: белый свет светодиода отражается назад **белым**, поверх цвета.\n\nДатчик видит «бледный» цвет — насыщенность падает, и встроенная функция отвечает −1 (неизвестно).\n\nУгол падения = углу отражения. Наклони датчик на 15° — блик уйдёт мимо окна, останется рассеянный цвет.',
            'Жылтыр пленка айна сияқты: жарық диодының ақ жарығы түстің үстінен **ақ** болып кері шағылады.\n\nДатчик «солғын» түсті көреді — қанықтық түседі, ал кірістірілген функция −1 (белгісіз) деп жауап береді.\n\nТүсу бұрышы = шағылу бұрышы. Датчикті 15°-қа еңкейт — жылтыр терезеден өтіп кетеді, шашыраңқы түс қалады.',
            'A glossy film works like a mirror: the LED’s white light bounces straight back **white**, on top of the colour.\n\nThe sensor sees a “pale” colour — saturation falls and the built-in function answers −1 (unknown).\n\nAngle in = angle out. Tilt the sensor 15° and the glare misses the window, leaving the diffuse colour.',
          ),
        ),
        lab({
          id: 'tilt',
          mode: 'experiment',
          title: L('Глянцевая красная', 'Жылтыр қызыл', 'Glossy red'),
          task: L('Над глянцевой красной меткой датчик отвечает «неизвестно». Попробуй оба положения и добейся ответа «красный».', 'Жылтыр қызыл белгінің үстінде датчик «белгісіз» деп жауап береді. Екі қалыпты да байқап, «қызыл» жауабына жет.', 'Over a glossy red mark the sensor answers “unknown”. Try both positions and get “red”.'),
          scene: { kind: 'optics', patches: [{ x: 0, w: 40, c: 'red', gloss: true }], x0: 20, target: 0, duration: 1 },
          controls: [select('tilt', L('Наклон датчика', 'Датчик еңісі', 'Sensor tilt'), [0, 15].map((d) => ({ value: d, label: L(`${d}°`, `${d}°`, `${d}°`) })), 'deg')],
          start: { tilt: 0 },
          checks: [matchTruth('colorEnd', 'colorTrue', { fail: L('Цвет распознан неверно.', 'Түс қате танылды.', 'Wrong colour.') }), runs('tilt', 2)],
          hints: [
            L('Сравни отражение при 0° и 15°.', '0° және 15°-тағы шағылуды салыстыр.', 'Compare reflection at 0° and 15°.'),
            L('При 0° отражение подозрительно большое — это блик.', '0°-та шағылу күдікті үлкен — бұл жылтыр.', 'At 0° reflection is suspiciously high — that is glare.'),
            L('Выбери 15°.', '15° таңда.', 'Choose 15°.'),
          ],
          reference: { config: { tilt: 15 }, history: [{ tilt: 0 }, { tilt: 15 }] },
          wrong: { config: { tilt: 0 }, history: [{ tilt: 0 }], why: L('Прямо вниз блик забивает цвет.', 'Тура төмен жылтыр түсті басады.', 'Straight down the glare drowns the colour.') },
          skill: 'sensor-color',
        }),
        lab({
          id: 'tilt2',
          mode: 'transfer',
          title: L('Синяя и зелёная плёнка', 'Көк және жасыл пленка', 'Blue and green film'),
          task: L('Одно положение датчика для обеих глянцевых меток.', 'Екі жылтыр белгіге датчиктің бір қалпы.', 'One sensor position for both glossy marks.'),
          scene: { kind: 'optics', patches: [{ x: 0, w: 40, c: 'blue', gloss: true }], x0: 20, target: 0, duration: 1 },
          variants: [{ patches: [{ x: 0, w: 40, c: 'blue', gloss: true }] }, { patches: [{ x: 0, w: 40, c: 'green', gloss: true }] }],
          variantLabels: [L('Синяя', 'Көк', 'Blue'), L('Зелёная', 'Жасыл', 'Green')],
          controls: [select('tilt', L('Наклон датчика', 'Датчик еңісі', 'Sensor tilt'), [0, 15].map((d) => ({ value: d, label: L(`${d}°`, `${d}°`, `${d}°`) })), 'deg')],
          start: { tilt: 0 },
          checks: [matchTruth('colorEnd', 'colorTrue')],
          hints: [
            L('Блик не зависит от цвета.', 'Жылтыр түске байланысты емес.', 'Glare does not depend on colour.'),
            L('Проверь обе метки.', 'Екі белгіні де тексер.', 'Check both marks.'),
            L('15° работает для любого глянца.', '15° кез келген жылтырға жарайды.', '15° works for any gloss.'),
          ],
          reference: { config: { tilt: 15 } },
          wrong: { config: { tilt: 0 }, why: L('Без наклона обе метки читаются как «неизвестно».', 'Еңкейтусіз екі белгі де «белгісіз» болып оқылады.', 'Without tilt both read “unknown”.') },
          skill: 'sensor-color',
        }),
      ],
    },
    // 6
    {
      title: L('Сравнить матовые и глянцевые образцы', 'Күңгірт және жылтыр үлгілерді салыстыру', 'Matte vs glossy samples'),
      goal: L('Измерить, на сколько процентов глянец поднимает отражение, для трёх цветов (±3 %).', 'Жылтыр шағылуды неше пайызға көтеретінін үш түс үшін өлшеу (±3 %).', 'Measure how many percent gloss adds to reflection for three colours (±3 %).'),
      summary: L('Прибавка блика почти одинакова по величине, но тёмному образцу она меняет показания сильнее всего.', 'Жылтыр қосылымы шамасы бойынша бірдей дерлік, бірақ қараңғы үлгіде көрсеткішті ең қатты өзгертеді.', 'The glare adds about the same amount, but changes a dark sample’s reading the most.'),
      minutes: 12,
      practice: 14,
      skills: ['sensor-color'],
      steps: [
        theory(
          'matte',
          L('Матовое рассеивает', 'Күңгірт шашыратады', 'Matte scatters'),
          L(
            '**Матовая** бумага рассеивает свет во все стороны — в окно датчика попадает его небольшая часть, зато с цветом.\n\n**Глянец** добавляет зеркальный белый свет. Прибавка = отражение(глянец) − отражение(мат).\n\nПример: чёрный мат 7 %, чёрный глянец 58 % — прибавка 51 %. Белый уже близок к 100 %, и прибавка упирается в потолок.',
            '**Күңгірт** қағаз жарықты барлық жаққа шашыратады — датчик терезесіне оның аз бөлігі түседі, бірақ түсімен.\n\n**Жылтыр** айналы ақ жарық қосады. Қосылым = шағылу(жылтыр) − шағылу(күңгірт).\n\nМысал: қара күңгірт 7 %, қара жылтыр 58 % — қосылым 51 %. Ақ 100 %-ға жақын, қосылым шекке тіреледі.',
            '**Matte** paper scatters light everywhere — only a little reaches the sensor window, but with colour.\n\n**Gloss** adds mirrored white light. Gain = reflection(gloss) − reflection(matte).\n\nExample: black matte 7 %, black gloss 58 % — a 51 % gain. White is already near 100 %, so its gain hits the ceiling.',
          ),
        ),
        lab({
          id: 'gloss-gain',
          mode: 'experiment',
          title: L('Прибавка блика', 'Жылтыр қосылымы', 'The glare gain'),
          task: L('Датчик смотрит прямо вниз. Сравни глянцевую и матовую красную и запиши прибавку в процентах.', 'Датчик тура төмен қарайды. Жылтыр және күңгірт қызылды салыстырып, қосылымды пайызбен жаз.', 'The sensor looks straight down. Compare glossy and matte red and write the gain in percent.'),
          scene: { kind: 'optics', patches: [{ x: 0, w: 40, c: 'red', gloss: true }], x0: 20, target: 0, duration: 1 },
          controls: [select('finish', L('Поверхность', 'Бет', 'Surface'), [{ value: 'gloss', label: L('глянец', 'жылтыр', 'gloss') }, { value: 'matte', label: L('мат', 'күңгірт', 'matte') }])],
          start: { finish: 'gloss' },
          answers: [numAnswer('gain', L('Прибавка', 'Қосылым', 'Gain'), 'pct')],
          checks: [answerIs('gain', 'glossGain', { tol: 3 }), runs('finish', 2)],
          hints: [
            L('Запусти с глянцем, потом с матом.', 'Жылтырмен, сосын күңгіртпен іске қос.', 'Run with gloss, then with matte.'),
            L('Прибавка = глянец − мат.', 'Қосылым = жылтыр − күңгірт.', 'Gain = gloss − matte.'),
            L('Около 40 %.', 'Шамамен 40 %.', 'About 40 %.'),
          ],
          reference: { config: { finish: 'gloss' }, history: [{ finish: 'gloss' }, { finish: 'matte' }], answers: { gain: truth('glossGain') } },
          wrong: { config: { finish: 'gloss' }, history: [{ finish: 'gloss' }, { finish: 'matte' }], answers: { gain: 75 }, why: L('Записано отражение глянца, а не прибавка.', 'Қосылым емес, жылтырдың шағылуы жазылған.', 'The gloss reflection was written, not the gain.') },
          skill: 'sensor-color',
        }),
        lab({
          id: 'gloss-gains',
          mode: 'transfer',
          title: L('Белый и чёрный глянец', 'Ақ және қара жылтыр', 'White and black gloss'),
          task: L('Найди прибавку блика для белого и для чёрного образца.', 'Ақ және қара үлгі үшін жылтыр қосылымын тап.', 'Find the glare gain for a white and a black sample.'),
          scene: { kind: 'optics', patches: [{ x: 0, w: 40, c: 'white', gloss: true }], x0: 20, target: 0, duration: 1 },
          variants: [{ patches: [{ x: 0, w: 40, c: 'white', gloss: true }] }, { patches: [{ x: 0, w: 40, c: 'black', gloss: true }] }],
          variantLabels: [L('Белый', 'Ақ', 'White'), L('Чёрный', 'Қара', 'Black')],
          controls: [select('finish', L('Поверхность', 'Бет', 'Surface'), [{ value: 'gloss', label: L('глянец', 'жылтыр', 'gloss') }, { value: 'matte', label: L('мат', 'күңгірт', 'matte') }])],
          start: { finish: 'gloss' },
          answers: [numAnswer('gain', L('Прибавка', 'Қосылым', 'Gain'), 'pct')],
          checks: [answerIs('gain', 'glossGain', { tol: 3 })],
          hints: [
            L('Измерь оба состояния в каждом опыте.', 'Әр тәжірибеде екі күйді де өлше.', 'Measure both states in each run.'),
            L('У белого показания упираются в 100 %.', 'Ақта көрсеткіш 100 %-ға тіреледі.', 'White hits 100 %.'),
            L('У чёрного прибавка самая большая.', 'Қарада қосылым ең үлкен.', 'Black gains the most.'),
          ],
          reference: { answers: { gain: truth('glossGain') } },
          wrong: { answers: { gain: 43 }, why: L('Прибавка красного перенесена на другие цвета.', 'Қызыл қосылымы басқа түстерге көшірілген.', 'Red’s gain was copied to other colours.') },
          skill: 'sensor-color',
        }),
      ],
    },
    // 7
    {
      title: L('Разделить похожие цвета', 'Ұқсас түстерді ажырату', 'Separate similar colours'),
      goal: L('По двум эталонам отличать красные метки от розовых при тусклом и ярком свете.', 'Екі эталон бойынша қызыл белгілерді қызғылттан күңгірт және жарқын жарықта ажырату.', 'Using two references, tell red marks from pink ones in dim and bright light.'),
      summary: L('Порог считай по эталонам, а не задавай числом: отношение G/R посередине между красным и розовым.', 'Шекті санмен берме, эталондар бойынша есепте: G/R қатынасы қызыл мен қызғылттың ортасында.', 'Compute the threshold from references, not a fixed number: the G/R ratio midway between red and pink.'),
      minutes: 14,
      practice: 17,
      skills: ['sensor-color', 'calibration', 'python'],
      steps: [
        theory(
          'ratio',
          L('Отношение вместо числа', 'Сан орнына қатынас', 'A ratio instead of a number'),
          L(
            'Встроенная функция называет и красный, и розовый «красным». Различие — в зелёном канале: у розового G/R ≈ 0,5, у красного ≈ 0,16.\n\n**Калибровка по двум образцам**: прочитай эталоны, порог = (k₁ + k₂) / 2.\n\nПример: k₁ = 0,16, k₂ = 0,53 → порог 0,35.\n\nЕсли k₁ ≈ k₂ (|k₁ − k₂| < 0,05), эталоны не различаются — покажи «E» вместо угадывания.',
            'Кірістірілген функция қызылды да, қызғылтты да «қызыл» дейді. Айырмашылық — жасыл арнада: қызғылтта G/R ≈ 0,5, қызылда ≈ 0,16.\n\n**Екі үлгі бойынша калибрлеу**: эталондарды оқы, шек = (k₁ + k₂) / 2.\n\nМысал: k₁ = 0,16, k₂ = 0,53 → шек 0,35.\n\nЕгер k₁ ≈ k₂ (|k₁ − k₂| < 0,05), эталондар ажыратылмайды — болжаудың орнына «E» көрсет.',
            'The built-in function calls both red and pink “red”. The difference is in the green channel: pink has G/R ≈ 0.5, red ≈ 0.16.\n\n**Two-sample calibration**: read the references, threshold = (k₁ + k₂) / 2.\n\nExample: k₁ = 0.16, k₂ = 0.53 → threshold 0.35.\n\nIf k₁ ≈ k₂ (|k₁ − k₂| < 0.05) the references cannot be told apart — show “E” instead of guessing.',
          ),
        ),
        lab({
          id: 'pink',
          title: L('Красный или розовый', 'Қызыл ма, қызғылт па', 'Red or pink'),
          task: L('Первые две метки — эталоны (красный, розовый). Перепиши выбор буквы так, чтобы код из остальных меток читался верно.', 'Алғашқы екі белгі — эталондар (қызыл, қызғылт). Қалған белгілердің коды дұрыс оқылатындай әріп таңдауын қайта жаз.', 'The first two marks are references (red, pink). Rewrite the letter choice so the code of the other marks reads correctly.'),
          scene: scan(['red', 'pink', 'pink', 'red', 'pink', 'red'], { skip: 2 }),
          program: { lang: 'python', start: calibProgram('builtin') },
          checks: [matchTruth('shown', 'seq', { fail: L('Код прочитан неверно.', 'Код қате оқылды.', 'The code was read wrongly.') }), noError()],
          hints: [
            L('Встроенный цвет у обоих — RED.', 'Екеуінің де кірістірілген түсі — RED.', 'The built-in colour of both is RED.'),
            L('Возьми v = rgbi и посчитай v[1] / v[0].', 'v = rgbi алып, v[1] / v[0] есепте.', 'Take v = rgbi and compute v[1] / v[0].'),
            L('Запомни k для двух эталонов и сравнивай с серединой.', 'Екі эталонның k-сын есте сақтап, ортасымен салыстыр.', 'Remember k of the two references and compare with the middle.'),
          ],
          reference: { config: { program: calibProgram('calib') } },
          wrong: { config: { program: calibProgram('builtin') }, why: L('Встроенный цвет называет розовый красным.', 'Кірістірілген түс қызғылтты қызыл деп атайды.', 'The built-in colour calls pink red.') },
          skill: 'calibration',
        }),
        lab({
          id: 'pink2',
          mode: 'transfer',
          title: L('Тусклый и яркий класс', 'Күңгірт және жарқын сынып', 'Dim and bright room'),
          task: L('Та же лента при двух уровнях света. Программа должна прочитать код в обоих.', 'Сол таспа екі жарық деңгейінде. Бағдарлама екеуінде де кодты оқуы керек.', 'The same strip under two light levels. The program must read the code in both.'),
          scene: scan(['red', 'pink', 'red', 'pink', 'pink'], { skip: 2 }),
          variants: [{ ambient: 20 }, { ambient: 100 }],
          variantLabels: [L('Свет 20 %', 'Жарық 20 %', 'Light 20 %'), L('Свет 100 %', 'Жарық 100 %', 'Light 100 %')],
          program: { lang: 'python', start: calibProgram('fixed') },
          checks: [matchTruth('shown', 'seq'), noError()],
          hints: [
            L('Порог «G > 230» подобран для тусклого класса.', '«G > 230» шегі күңгірт сыныпқа таңдалған.', 'The “G > 230” threshold was tuned for a dim room.'),
            L('При ярком свете G растёт у всех меток.', 'Жарқын жарықта барлық белгілерде G өседі.', 'In bright light G grows for every mark.'),
            L('Калибруйся по эталонам на каждой ленте.', 'Әр таспада эталондар бойынша калибрлен.', 'Calibrate on the references on each strip.'),
          ],
          reference: { config: { program: calibProgram('calib') } },
          wrong: { config: { program: calibProgram('fixed') }, why: L('Фиксированный порог ломается при ярком свете.', 'Тұрақты шек жарқын жарықта бұзылады.', 'A fixed threshold breaks in bright light.') },
          skill: 'calibration',
        }),
      ],
    },
    // 8 — mini-test
    {
      title: L('Добавить класс «неизвестно»', '«Белгісіз» класын қосу', 'Add an “unknown” class'),
      goal: L('Коричневая метка читается как «?», а известные цвета — верно, на двух лентах.', 'Қоңыр белгі «?» болып оқылады, ал белгілі түстер — дұрыс, екі таспада.', 'A brown mark reads “?” while known colours read correctly, on two strips.'),
      summary: L('Не каждое показание — один из известных цветов. Слишком тёмный «оранжевый» — это не оранжевый.', 'Әр көрсеткіш белгілі түстердің бірі емес. Тым қараңғы «қызғылт сары» — қызғылт сары емес.', 'Not every reading is one of the known colours. A too-dark “orange” is not orange.'),
      minutes: 12,
      practice: 15,
      skills: ['sensor-color', 'python'],
      steps: [
        theory(
          'unknown',
          L('Честное «не знаю»', 'Адал «білмеймін»', 'An honest “don’t know”'),
          L(
            'Встроенная функция всегда ищет ближайший цвет по оттенку. Коричневый по оттенку близок к оранжевому — и она отвечает ORANGE.\n\nПроверь яркость: настоящий оранжевый отражает около 0,53 от белого, коричневый — около 0,3.\n\nПравило: если ORANGE и отражение < 0,4 · белого → «?».\n\nПример: белый 81 %, метка 24 %: 24 < 32 → «?».',
            'Кірістірілген функция әрқашан реңк бойынша жақын түсті іздейді. Қоңыр реңкі бойынша қызғылт сарыға жақын — және ол ORANGE деп жауап береді.\n\nЖарықтықты тексер: нағыз қызғылт сары ақтың шамамен 0,53-ін, қоңыр — шамамен 0,3-ін шағылдырады.\n\nЕреже: егер ORANGE және шағылу < 0,4 · ақ → «?».\n\nМысал: ақ 81 %, белгі 24 %: 24 < 32 → «?».',
            'The built-in function always picks the nearest hue. Brown is close to orange in hue — so it answers ORANGE.\n\nCheck brightness: real orange reflects about 0.53 of white, brown about 0.3.\n\nRule: if ORANGE and reflection < 0.4 · white → “?”.\n\nExample: white 81 %, mark 24 %: 24 < 32 → “?”.',
          ),
        ),
        lab({
          id: 'brown',
          title: L('Коричневая метка', 'Қоңыр белгі', 'A brown mark'),
          task: L('Добавь в программу класс «?»: коричневый не должен становиться оранжевым.', 'Бағдарламаға «?» класын қос: қоңыр қызғылт сарыға айналмауы керек.', 'Add a “?” class: brown must not become orange.'),
          scene: scan(['orange', 'brown', 'blue', 'orange']),
          program: { lang: 'python', start: unknownProgram(false) },
          checks: [matchTruth('shown', 'seq'), noError()],
          hints: [
            L('Встроенный цвет у коричневой — ORANGE.', 'Қоңырдың кірістірілген түсі — ORANGE.', 'The built-in colour of brown is ORANGE.'),
            L('Сравни отражение метки с белым.', 'Белгі шағылуын ақпен салыстыр.', 'Compare the mark’s reflection with white.'),
            L('ORANGE и отражение < white * 0.4 → «?».', 'ORANGE және шағылу < white * 0.4 → «?».', 'ORANGE and reflection < white * 0.4 → “?”.'),
          ],
          reference: { config: { program: unknownProgram(true) } },
          wrong: { config: { program: unknownProgram(false) }, why: L('Коричневая записана как «O».', 'Қоңыр «O» болып жазылған.', 'Brown was written as “O”.') },
          skill: 'sensor-color',
        }),
        lab({
          id: 'brown2',
          mode: 'transfer',
          title: L('Другие ленты', 'Басқа таспалар', 'Other strips'),
          task: L('Та же программа на двух других лентах. Эта версия программы ошибается — найди причину и исправь.', 'Сол бағдарлама басқа екі таспада. Бағдарламаның бұл нұсқасы қателеседі — себебін тауып, түзет.', 'The same program on two other strips. This version of the program gets it wrong — find why and fix it.'),
          scene: scan(['brown', 'red', 'orange']),
          variants: [scanV(['brown', 'red', 'orange']), scanV(['yellow', 'brown', 'brown'])],
          variantLabels: [L('Лента 1', '1-таспа', 'Strip 1'), L('Лента 2', '2-таспа', 'Strip 2')],
          program: { lang: 'python', start: unknownProgram(false) },
          checks: [matchTruth('shown', 'seq'), noError()],
          hints: [
            L('Проверь, что оранжевый не стал «?».', 'Қызғылт сары «?» болмағанын тексер.', 'Check orange did not become “?”.'),
            L('Порог 0,4 лежит между 0,3 и 0,53.', '0,4 шегі 0,3 пен 0,53 арасында.', '0.4 lies between 0.3 and 0.53.'),
            L('Две коричневых подряд — два «?».', 'Қатар екі қоңыр — екі «?».', 'Two browns in a row — two “?”.'),
          ],
          reference: { config: { program: unknownProgram(true) } },
          wrong: { config: { program: unknownProgram(false) }, why: L('Без класса «?» коричневые читаются как оранжевые.', '«?» класынсыз қоңырлар қызғылт сары болып оқылады.', 'Without “?” browns read as orange.') },
          skill: 'sensor-color',
        }),
        choice(
          'mini-test',
          L('Мини-тест: зачем роботу ответ «неизвестно»?', 'Шағын тест: роботқа «белгісіз» жауабы не үшін керек?', 'Mini-test: why does a robot need an “unknown” answer?'),
          [L('чтобы перечитать или спросить, а не действовать наугад', 'кездейсоқ әрекет етпей, қайта оқу немесе сұрау үшін', 'to re-read or ask instead of acting at random'), L('чтобы ехать быстрее', 'жылдамырақ жүру үшін', 'to drive faster'), L('чтобы экономить батарею', 'батареяны үнемдеу үшін', 'to save battery')],
          0,
          L('Ошибочный цвет ведёт робота не туда; «?» даёт шанс исправиться.', 'Қате түс роботты басқа жаққа апарады; «?» түзетуге мүмкіндік береді.', 'A wrong colour sends the robot astray; “?” gives a chance to fix it.'),
          'sensor-color',
        ),
      ],
    },
    // 9
    {
      title: L('Рассчитать время прохода над меткой', 'Белгі үстінен өту уақытын есептеу', 'Time over a mark'),
      goal: L('Подобрать наибольшую скорость (не меньше 100 мм/с), при которой пятно целиком над меткой хотя бы в 2 отсчётах.', 'Дақ белгінің үстінде кемінде 2 санақта толық болатын ең үлкен жылдамдықты (кемінде 100 мм/с) таңдау.', 'Find the highest speed (at least 100 mm/s) at which the spot is fully on the mark in at least 2 samples.'),
      summary: L('Время целиком над меткой t = (w − d) / v. Отсчётов за это время: t / период.', 'Белгі үстіндегі толық уақыт t = (w − d) / v. Осы уақыттағы санақтар: t / период.', 'Time fully over the mark t = (w − d) / v. Samples in that time: t / period.'),
      minutes: 13,
      practice: 15,
      skills: ['sensor-color', 'motion'],
      steps: [
        theory(
          'dwell',
          L('Успеть прочитать', 'Оқып үлгеру', 'Read in time'),
          L(
            'Пятно диаметром d целиком над меткой шириной w, пока проезжает w − d миллиметров.\n\n**t = (w − d) / v**, где v — скорость в мм/с.\n\nПример: w = 12 мм, d = 6 мм, v = 100 мм/с → t = 6 / 100 = 0,06 с = 60 мс. При опросе каждые 20 мс это 3 отсчёта.\n\nСкорость для двух отсчётов: v ≤ (w − d) / (2 · 0,02) = 150 мм/с.',
            'd диаметрлі дақ w енді белгінің үстінде w − d миллиметр өткенше толық тұрады.\n\n**t = (w − d) / v**, мұнда v — мм/с-тағы жылдамдық.\n\nМысал: w = 12 мм, d = 6 мм, v = 100 мм/с → t = 6 / 100 = 0,06 с = 60 мс. Әр 20 мс сайын сұрағанда бұл 3 санақ.\n\nЕкі санаққа жылдамдық: v ≤ (w − d) / (2 · 0,02) = 150 мм/с.',
            'A spot of diameter d is fully on a mark of width w while travelling w − d millimetres.\n\n**t = (w − d) / v**, v in mm/s.\n\nExample: w = 12 mm, d = 6 mm, v = 100 mm/s → t = 6 / 100 = 0.06 s = 60 ms. Polling every 20 ms that is 3 samples.\n\nSpeed for two samples: v ≤ (w − d) / (2 · 0.02) = 150 mm/s.',
          ),
        ),
        lab({
          id: 'fast',
          title: L('Быстро, но не вслепую', 'Жылдам, бірақ соқыр емес', 'Fast but not blind'),
          task: L('Метка 12 мм, опрос каждые 20 мс. Подбери скорость не меньше 100 мм/с, чтобы пятно было целиком над меткой хотя бы в 2 отсчётах.', 'Белгі 12 мм, әр 20 мс сайын сұрау. Дақ белгінің үстінде кемінде 2 санақта толық болатын, кемінде 100 мм/с жылдамдықты таңда.', 'A 12 mm mark, polling every 20 ms. Pick a speed of at least 100 mm/s so the spot is fully on the mark in at least 2 samples.'),
          scene: { kind: 'optics', patches: [{ x: 30, w: 12, c: 'red' }], x0: 0, duration: 1.2, target: 0 },
          controls: [range('speed', L('Скорость каретки, мм/с', 'Арбаша жылдамдығы, мм/с', 'Carriage speed, mm/s'), 50, 250, 10)],
          start: { speed: 220 },
          checks: [metric('fullSamples', { min: 2, fail: L('Меньше двух полных отсчётов.', 'Екі толық санақтан аз.', 'Fewer than two full samples.') }), metric('speedSet', { min: 100, fail: L('Слишком медленно.', 'Тым баяу.', 'Too slow.') })],
          hints: [
            L('Пятно при 8 мм — 6 мм.', '8 мм-де дақ — 6 мм.', 'At 8 mm the spot is 6 mm.'),
            L('t = (12 − 6) / v.', 't = (12 − 6) / v.', 't = (12 − 6) / v.'),
            L('Не быстрее 150 мм/с.', '150 мм/с-тан жылдам емес.', 'No faster than 150 mm/s.'),
          ],
          reference: { config: { speed: 120 } },
          wrong: { config: { speed: 200 }, why: L('При 200 мм/с пятно целиком над меткой только в одном отсчёте.', '200 мм/с-та дақ белгі үстінде тек бір санақта толық.', 'At 200 mm/s the spot is fully on the mark in one sample only.') },
          skill: 'motion',
        }),
        lab({
          id: 'dwell2',
          mode: 'transfer',
          title: L('Рассчитай время', 'Уақытты есепте', 'Compute the time'),
          task: L('Скорость 100 мм/с. Сколько миллисекунд пятно целиком над меткой?', 'Жылдамдық 100 мм/с. Дақ белгінің үстінде неше миллисекунд толық тұрады?', 'Speed 100 mm/s. How many milliseconds is the spot fully on the mark?'),
          scene: { kind: 'optics', patches: [{ x: 30, w: 12, c: 'red' }], x0: 0, speed: 100, duration: 1, target: 0 },
          variants: [{ patches: [{ x: 30, w: 12, c: 'red' }] }, { patches: [{ x: 30, w: 20, c: 'blue' }] }],
          variantLabels: [L('Метка 12 мм', 'Белгі 12 мм', 'Mark 12 mm'), L('Метка 20 мм', 'Белгі 20 мм', 'Mark 20 mm')],
          answers: [numAnswer('ms', L('Время', 'Уақыт', 'Time'), 'ms')],
          checks: [answerIs('ms', 'dwellMs', { tol: 5 })],
          hints: [
            L('Пятно 6 мм.', 'Дақ 6 мм.', 'The spot is 6 mm.'),
            L('t = (w − 6) / 100 с.', 't = (w − 6) / 100 с.', 't = (w − 6) / 100 s.'),
            L('Переведи в мс: × 1000.', 'мс-қа айналдыр: × 1000.', 'Convert to ms: × 1000.'),
          ],
          reference: { answers: { ms: truth('dwellMs') } },
          wrong: { answers: { ms: 120 }, answersV: { 1: { ms: 200 } }, why: L('Посчитано w / v без пятна.', 'Дақсыз w / v есептелген.', 'w / v was computed without the spot.') },
          skill: 'motion',
        }),
      ],
    },
    // 10
    {
      title: L('Убрать двойные чтения', 'Қос оқуды жою', 'Remove double reads'),
      goal: L('Программа считает метки без лишних срабатываний на краях — и медленно, и быстро.', 'Бағдарлама белгілерді шеттерде артық іске қосылусыз санайды — баяу да, жылдам да.', 'The program counts marks without extra triggers at the edges, slow and fast.'),
      summary: L('На краю метки пятно видит смесь, ответ «прыгает». Засчитывай метку после N одинаковых ответов подряд.', 'Белгі шетінде дақ қоспаны көреді, жауап «секіреді». Белгіні қатар N бірдей жауаптан кейін есепте.', 'At a mark’s edge the spot sees a mix and the answer jumps. Count a mark after N equal answers in a row.'),
      minutes: 13,
      practice: 16,
      skills: ['sensor-color', 'python'],
      steps: [
        theory(
          'debounce',
          L('Дребезг на краю', 'Шеттегі дірілдеу', 'Chatter at the edge'),
          L(
            'Пятно заходит на метку постепенно: белое → смесь → цвет → смесь → белое. Смесь даёт «неизвестно» или чужой цвет.\n\nНаивный счёт «каждая смена цвета» на одной метке насчитает 2–3.\n\n**Фильтр**: засчитай метку, когда N отсчётов подряд не белые, и жди белого перед следующей.\n\nПример: опрос 10 мс, метка 15 мм, пятно 6 мм, 150 мм/с → 60 мс = 6 отсчётов. N = 3 успевает, N = 8 — нет.',
            'Дақ белгіге біртіндеп кіреді: ақ → қоспа → түс → қоспа → ақ. Қоспа «белгісіз» немесе бөгде түс береді.\n\n«Әр түс ауысуы» деп аңғал санау бір белгіде 2–3 санайды.\n\n**Сүзгі**: қатар N санақ ақ емес болғанда белгіні есепте, келесісі алдында ақты күт.\n\nМысал: сұрау 10 мс, белгі 15 мм, дақ 6 мм, 150 мм/с → 60 мс = 6 санақ. N = 3 үлгереді, N = 8 — жоқ.',
            'The spot enters a mark gradually: white → mix → colour → mix → white. The mix gives “unknown” or a wrong colour.\n\nNaive counting “each colour change” counts 2–3 on one mark.\n\n**Filter**: count a mark when N samples in a row are not white, and wait for white before the next.\n\nExample: polling 10 ms, a 15 mm mark, 6 mm spot, 150 mm/s → 60 ms = 6 samples. N = 3 makes it, N = 8 does not.',
          ),
        ),
        lab({
          id: 'count',
          title: L('Сколько меток', 'Неше белгі', 'How many marks'),
          task: L('Программа насчитывает лишнее. Почини счёт: на экране — число меток.', 'Бағдарлама артық санайды. Санауды түзет: экранда — белгілер саны.', 'The program over-counts. Fix it: the screen must show the number of marks.'),
          scene: scan(['red', 'blue', 'green', 'yellow', 'magenta'], { speed: 60 }),
          program: { lang: 'python', start: countProgram('naive') },
          checks: [matchTruth('shownNum', 'count', { fail: L('Счёт не совпал с числом меток.', 'Санау белгілер санымен сәйкес емес.', 'The count does not match the marks.') }), noError()],
          hints: [
            L('Посмотри ленту событий: на одной метке несколько срабатываний.', 'Оқиғалар таспасына қара: бір белгіде бірнеше іске қосылу.', 'See the event list: several triggers per mark.'),
            L('Считай, только когда цвет держится несколько отсчётов.', 'Түс бірнеше санақ тұрғанда ғана сана.', 'Count only when the colour holds for several samples.'),
            L('N = 3 и ожидание белого.', 'N = 3 және ақты күту.', 'N = 3 and wait for white.'),
          ],
          reference: { config: { program: countProgram(3) } },
          wrong: { config: { program: countProgram('naive') }, why: L('Каждая смена цвета на краю засчитана как метка.', 'Шеттегі әр түс ауысуы белгі ретінде есептелген.', 'Every colour change at an edge counted as a mark.') },
          skill: 'python',
        }),
        lab({
          id: 'count2',
          mode: 'transfer',
          title: L('Медленно и быстро', 'Баяу және жылдам', 'Slow and fast'),
          task: L('Одна программа для медленной и быстрой ленты.', 'Баяу және жылдам таспаға бір бағдарлама.', 'One program for a slow and a fast strip.'),
          scene: scan(['red', 'blue', 'green', 'yellow'], { speed: 30 }),
          variants: [{ speed: 30, duration: 5 }, { speed: 300, duration: 0.9 }],
          variantLabels: [L('30 мм/с', '30 мм/с', '30 mm/s'), L('300 мм/с', '300 мм/с', '300 mm/s')],
          program: { lang: 'python', start: countProgram(8) },
          checks: [matchTruth('shownNum', 'count'), noError()],
          hints: [
            L('На быстрой ленте метка короче по времени.', 'Жылдам таспада белгі уақыт бойынша қысқа.', 'On the fast strip a mark is shorter in time.'),
            L('Сколько отсчётов успевает при 300 мм/с?', '300 мм/с-та неше санақ үлгереді?', 'How many samples fit at 300 mm/s?'),
            L('N = 3.', 'N = 3.', 'N = 3.'),
          ],
          reference: { config: { program: countProgram(3) } },
          wrong: { config: { program: countProgram(8) }, why: L('N = 8 больше, чем отсчётов на быстрой метке, — метки пропущены.', 'N = 8 жылдам белгідегі санақтан көп — белгілер өткізілді.', 'N = 8 is more than the samples on a fast mark — marks are missed.') },
          skill: 'python',
        }),
      ],
    },
    // 11
    {
      title: L('Ввести стартовую метку и контроль порядка', 'Бастау белгісі мен ретті бақылауды енгізу', 'A start mark and order control'),
      goal: L('Программа пропускает всё до зелёной стартовой метки и пишет код после неё — на трёх лентах.', 'Бағдарлама жасыл бастау белгісіне дейінгінің бәрін өткізіп, одан кейінгі кодты жазады — үш таспада.', 'The program skips everything before the green start mark and writes the code after it — on three strips.'),
      summary: L('Стартовая метка задаёт, откуда читать: всё до неё — мусор.', 'Бастау белгісі қайдан оқу керегін береді: оған дейінгінің бәрі — қоқыс.', 'The start mark says where reading begins: everything before it is junk.'),
      minutes: 13,
      practice: 16,
      skills: ['sensor-color', 'python'],
      steps: [
        theory(
          'start',
          L('Откуда читать', 'Қайдан оқу', 'Where to start'),
          L(
            'На ленте перед кодом бывают посторонние метки. Договоримся: код начинается после **зелёной** метки.\n\nФлаг `started = False`. Пока он ложь, ищем «G». Нашли — `started = True`, дальше записываем.\n\nПример: R B G Y R B → код «YRB».\n\nНельзя считать стартом «первую метку»: тогда мусор попадёт в код.',
            'Таспада кодтың алдында бөгде белгілер болады. Келісейік: код **жасыл** белгіден кейін басталады.\n\n`started = False` жалаушасы. Ол жалған болғанша «G» іздейміз. Таптық — `started = True`, әрі қарай жазамыз.\n\nМысал: R B G Y R B → код «YRB».\n\n«Бірінші белгіні» бастау деп санауға болмайды: онда қоқыс кодқа түседі.',
            'There can be stray marks before the code. Agree: the code starts after the **green** mark.\n\nA flag `started = False`. While false, look for “G”. Found — `started = True`, then record.\n\nExample: R B G Y R B → code “YRB”.\n\nDo not treat “the first mark” as the start: junk would get into the code.',
          ),
        ),
        lab({
          id: 'after-start',
          title: L('Код после старта', 'Бастаудан кейінгі код', 'The code after the start'),
          task: L('Перед стартом есть мусор. Сделай, чтобы на экране был только код после зелёной метки.', 'Бастаудың алдында қоқыс бар. Экранда тек жасыл белгіден кейінгі код болатындай ет.', 'There is junk before the start. Make the screen show only the code after the green mark.'),
          scene: scan(['red', 'blue', 'green', 'yellow', 'red', 'blue']),
          program: { lang: 'python', start: readerProgram({ classify: 'letter(c)' }) },
          checks: [matchTruth('shown', 'afterStart'), noError()],
          hints: [
            L('Сейчас в код попадают все метки.', 'Қазір кодқа барлық белгілер түседі.', 'Now every mark gets in.'),
            L('Заведи started = False.', 'started = False енгіз.', 'Add started = False.'),
            L('Пока не started, жди «G».', 'started болмағанша «G» күт.', 'Until started, wait for “G”.'),
          ],
          reference: { config: { program: readerProgram({ classify: 'letter(c)', startGreen: true }) } },
          wrong: { config: { program: readerProgram({ classify: 'letter(c)' }) }, why: L('Мусор до старта попал в код.', 'Бастауға дейінгі қоқыс кодқа түсті.', 'Junk before the start got into the code.') },
          skill: 'python',
        }),
        lab({
          id: 'after-start2',
          mode: 'transfer',
          title: L('Разный мусор', 'Әртүрлі қоқыс', 'Different junk'),
          task: L('Одна программа для двух лент с разным мусором перед стартом.', 'Бастау алдында әртүрлі қоқысы бар екі таспаға бір бағдарлама.', 'One program for two strips with different junk before the start.'),
          scene: scan(['green', 'yellow', 'blue', 'red']),
          variants: [scanV(['green', 'yellow', 'blue', 'red']), scanV(['magenta', 'yellow', 'green', 'red', 'red', 'azure'])],
          variantLabels: [L('Лента 1', '1-таспа', 'Strip 1'), L('Лента 2', '2-таспа', 'Strip 2')],
          program: { lang: 'python', start: readerProgram({ classify: 'letter(c)', fixedStart: true }) },
          checks: [matchTruth('shown', 'afterStart'), noError()],
          hints: [
            L('Программа считает стартом первую метку.', 'Бағдарлама бірінші белгіні бастау деп санайды.', 'The program treats the first mark as the start.'),
            L('На второй ленте старт — третья метка.', 'Екінші таспада бастау — үшінші белгі.', 'On strip two the start is the third mark.'),
            L('Проверяй, что стартовая метка зелёная.', 'Бастау белгісі жасыл екенін тексер.', 'Check that the start mark is green.'),
          ],
          reference: { config: { program: readerProgram({ classify: 'letter(c)', startGreen: true }) } },
          wrong: { config: { program: readerProgram({ classify: 'letter(c)', fixedStart: true }) }, why: L('Стартом считается любая первая метка.', 'Кез келген бірінші белгі бастау деп саналады.', 'Any first mark is taken as the start.') },
          skill: 'python',
        }),
      ],
    },
    // 12 — project
    {
      title: L('Проект «Считыватель маршрута»', '«Бағыт оқығышы» жобасы', 'Project “Route reader”'),
      goal: L('Прочитать код из трёх меток после старта при свете 20 % и 90 %; неизвестный цвет вызывает повторное чтение.', '20 % және 90 % жарықта бастаудан кейінгі үш белгінің кодын оқу; белгісіз түс қайта оқуды тудырады.', 'Read the three-mark code after the start at 20 % and 90 % light; an unknown colour triggers a re-read.'),
      summary: L('Быстрый проход экономит время, а «?» на узкой метке — повод откатиться и прочитать медленно.', 'Жылдам өту уақытты үнемдейді, ал тар белгідегі «?» — кері шегініп, баяу оқуға себеп.', 'A fast pass saves time; a “?” on a narrow mark is the reason to back up and read slowly.'),
      minutes: 15,
      practice: 25,
      skills: ['sensor-color', 'python', 'strategy'],
      kit: true,
      steps: [
        theory(
          'brief',
          L('Задание проекта', 'Жоба тапсырмасы', 'The brief'),
          L(
            'Каретка на моторе A везёт датчик над лентой: старт (зелёный) и три метки маршрута. Одна метка узкая (8 мм): на полной скорости пятно не успевает лечь на неё целиком и цвет «бледнеет».\n\nТребования:\n1. Код после старта на экране.\n2. Ответ «?» → стоп, откат на 90°, медленный проход и новое чтение.\n3. Работает при свете 20 % и 90 %.',
            'A моторындағы арбаша датчикті таспаның үстімен тасиды: бастау (жасыл) және бағыттың үш белгісі. Бір белгі тар (8 мм): толық жылдамдықта дақ оған толық түсіп үлгермейді және түс «солғындайды».\n\nТалаптар:\n1. Бастаудан кейінгі код экранда.\n2. «?» жауабы → тоқта, 90°-қа кері шегін, баяу өтіп, қайта оқы.\n3. 20 % және 90 % жарықта жұмыс істейді.',
            'A carriage on motor A carries the sensor over a strip: a start (green) and three route marks. One mark is narrow (8 mm): at full speed the spot cannot sit fully on it and the colour “fades”.\n\nRequirements:\n1. The code after the start on the screen.\n2. A “?” → stop, back up 90°, pass slowly and read again.\n3. Works at 20 % and 90 % light.',
          ),
        ),
        lab({
          id: 'route',
          mode: 'project',
          title: L('Считыватель маршрута', 'Бағыт оқығышы', 'Route reader'),
          task: L('Допиши повторное чтение и проверь при двух уровнях света. Объясни, почему узкая метка читается неверно на полной скорости.', 'Қайта оқуды жазып, екі жарық деңгейінде тексер. Тар белгі неге толық жылдамдықта қате оқылатынын түсіндір.', 'Add the re-read and check at two light levels. Explain why the narrow mark misreads at full speed.'),
          scene: { kind: 'optics', program: true, motor: true, x0: 0, duration: 7, patches: strip(['green', 'red', 'blue', 'yellow'], { narrow: 2 }), ambient: 20 },
          variants: [{ ambient: 20 }, { ambient: 90, shield: true }],
          variantLabels: [L('Свет 20 %', 'Жарық 20 %', 'Light 20 %'), L('Свет 90 %, кожух', 'Жарық 90 %, қаптама', 'Light 90 %, shield')],
          program: { lang: 'python', start: routeProgram(false) },
          checks: [
            matchTruth('shown', 'afterStart', { fail: L('Код маршрута прочитан неверно.', 'Бағыт коды қате оқылды.', 'The route code was misread.') }),
            metric('backs', { min: 1, fail: L('Повторного чтения не было.', 'Қайта оқу болмады.', 'There was no re-read.') }),
            explainCheck(12),
            noError(),
          ],
          explain: {
            prompt: L('Почему узкая метка на полной скорости даёт «?» и что меняет медленный проход?', 'Неге тар белгі толық жылдамдықта «?» береді және баяу өту нені өзгертеді?', 'Why does the narrow mark give “?” at full speed and what does a slow pass change?'),
            rubric: [L('Пятно не успевает лечь на метку целиком', 'Дақ белгіге толық түсіп үлгермейді', 'The spot cannot sit fully on the mark'), L('Смесь с белым снижает насыщенность', 'Ақпен қоспа қанықтықты төмендетеді', 'Mixing with white lowers saturation'), L('Медленно отсчёт попадает в чистый цвет', 'Баяу санақ таза түске түседі', 'Slowly a sample lands on the pure colour')],
          },
          hints: [
            L('Посмотри, какой буквой читается узкая метка.', 'Тар белгі қай әріппен оқылатынын қара.', 'See which letter the narrow mark gives.'),
            L('На «?»: motor.stop, run_for_degrees(-90), медленный motor.run.', '«?»-да: motor.stop, run_for_degrees(-90), баяу motor.run.', 'On “?”: motor.stop, run_for_degrees(-90), a slow motor.run.'),
            L('После медленного чтения верни быструю скорость.', 'Баяу оқығаннан кейін жылдам жылдамдықты қайтар.', 'After the slow read restore the fast speed.'),
          ],
          reference: { config: { program: routeProgram(true) }, explain: 'На полной скорости пятно не успевает лечь на узкую метку целиком, цвет смешивается с белым и насыщенность падает, поэтому «?». Медленно отсчёт попадает в чистый цвет.' },
          wrong: { config: { program: routeProgram(false) }, explain: 'Датчик плохой, поэтому надо ехать быстрее, и тогда всё прочитается.', why: L('Без повторного чтения узкая метка остаётся «?».', 'Қайта оқусыз тар белгі «?» болып қалады.', 'Without a re-read the narrow mark stays “?”.') },
          skill: 'sensor-color',
        }),
        choice(
          'reflect',
          L('Что лучше сделать с узкими метками на реальном поле?', 'Нақты алаңдағы тар белгілермен не істеген дұрыс?', 'What is best for narrow marks on a real field?'),
          [L('ехать над метками медленнее или сделать метки шире', 'белгілердің үстінен баяу жүру немесе белгілерді кеңейту', 'drive slower over marks or make marks wider'), L('поднять датчик выше', 'датчикті жоғары көтеру', 'raise the sensor'), L('снять кожух', 'қаптаманы алу', 'remove the shield')],
          0,
          L('Время над меткой t = (w − d)/v: растёт с шириной и падает со скоростью.', 'Белгі үстіндегі уақыт t = (w − d)/v: енімен өседі, жылдамдықпен азаяды.', 'Time over a mark t = (w − d)/v: grows with width, falls with speed.'),
          'strategy',
        ),
      ],
    },
  ],
}
