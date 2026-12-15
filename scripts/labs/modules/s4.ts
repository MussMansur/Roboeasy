/** S4 "The motor as a measuring instrument" — the stand scene (SPIKE motors, encoder, gear with backlash). */

import { L, type ModuleSrc, answerIs, choice, compare, explainCheck, lab, matchTruth, metric, noError, numAnswer, runs, select, theory, truth } from '../lib'

const HEAD = 'from hub import port, light_matrix\nimport motor\nimport runloop\n\nasync def main():\n'
const py = (body: string) => HEAD + body + '\n\nrunloop.run(main())\n'

const SHOW_REL = py('    while True:\n        light_matrix.write(str(motor.relative_position(port.A)))\n        await runloop.sleep_ms(200)')
const REL_500 = py('    await motor.run_for_degrees(port.A, 500, 500)\n    light_matrix.write(str(motor.relative_position(port.A)))')
/** Accumulates a turn from absolute readings; `fix` = which jumps over ±180 are repaired. */
const unwrapProgram = (fix: 'none' | 'one' | 'both', periodMs = 50) =>
  py(
    '    prev = motor.absolute_position(port.A)\n    total = 0\n    while True:\n        now = motor.absolute_position(port.A)\n        d = now - prev\n' +
      (fix !== 'none' ? '        if d > 180:\n            d = d - 360\n' : '') +
      (fix === 'both' ? '        if d < -180:\n            d = d + 360\n' : '') +
      `        total = total + d\n        prev = now\n        light_matrix.write(str(total))\n        await runloop.sleep_ms(${periodMs})`,
  )
const markProgram = (x: number) => py(`    await motor.run_to_absolute_position(port.A, ${x}, 300)\n    motor.reset_relative_position(port.A, 0)\n    await motor.run_to_relative_position(port.A, 90, 300)`)
const MARK_REL_ONLY = py('    motor.reset_relative_position(port.A, 0)\n    await motor.run_to_relative_position(port.A, 165, 300)')
const RPM = py('    motor.run(port.A, 600)\n    await runloop.sleep_ms(3000)\n    light_matrix.write(str(motor.relative_position(port.A)))\n    motor.stop(port.A)')
const V800 = py('    motor.run(port.A, 800)\n    await runloop.sleep_ms(3000)\n    light_matrix.write(str(motor.velocity(port.A)))\n    motor.stop(port.A)')
const BACK = py('    await motor.run_for_degrees(port.A, 90, 200)\n    await runloop.sleep_ms(300)\n    await motor.run_for_degrees(port.A, -90, 200)\n    await runloop.sleep_ms(300)')
const shortProgram = (dir: 'SHORTEST_PATH' | 'COUNTERCLOCKWISE') => py(`    await motor.run_to_absolute_position(port.A, -150, 300, direction=motor.${dir})`)
const syncProgram = (k: number, oneSided = false) =>
  py(
    `    for i in range(150):\n        err = motor.relative_position(port.A) - motor.relative_position(port.B)\n        motor.run(port.A, 700 - ${k} * err)\n` +
      (oneSided ? '        motor.run(port.B, 700)\n' : `        motor.run(port.B, 700 + ${k} * err)\n`) +
      '        await runloop.sleep_ms(20)\n    motor.stop(port.A)\n    motor.stop(port.B)',
  )
const stallProgram = (kind: 'none' | 'progress' | 'velocity' | 'slow') =>
  py(
    `    motor.run(port.A, 600)\n    last = motor.relative_position(port.A)\n    while True:\n        await runloop.sleep_ms(${kind === 'slow' ? 2000 : kind === 'velocity' ? 50 : 300})\n        now = motor.relative_position(port.A)\n` +
      (kind === 'velocity' ? '        if abs(motor.velocity(port.A)) < 400:\n' : kind === 'none' ? '        if False:\n' : '        if abs(now - last) < 10:\n') +
      '            motor.stop(port.A)\n            light_matrix.write("STOP")\n            break\n        last = now',
  )
const tableProgram = (oneSide: boolean) =>
  py(
    '    async def go(p):\n' +
      (oneSide ? '        # всегда подходим снизу: люфт выбран в одну сторону\n        await motor.run_to_relative_position(port.A, p - 20, 300)\n' : '') +
      '        await motor.run_to_relative_position(port.A, p, 300)\n        await runloop.sleep_ms(500)\n\n    for p in [0, 90, 180, 270, 180, 90, 0]:\n        await go(p)',
  )

const stand = (extra: Record<string, unknown> = {}) => ({ kind: 'stand', duration: 4, ...extra })
const DEG = 'deg'

export const S4: ModuleSrc = {
  code: 'S4',
  family: 'spike',
  track: 'spike-lab-s4',
  icon: 'Cog',
  color: 'var(--blk-motor)',
  title: L('Мотор как измерительный прибор', 'Мотор өлшеу құралы ретінде', 'The motor as a measuring instrument'),
  description: L(
    'Энкодер: относительный и абсолютный угол, граница оборота, ноль по метке, обороты в минуту, запрос и факт, накат и удержание, люфт, короткий путь, синхронизация, упор, поворотный стол.',
    'Энкодер: салыстырмалы және абсолютті бұрыш, айналым шекарасы, белгі бойынша нөл, минуттағы айналым, сұраныс пен нақты, еркін жүріс пен ұстау, саңылау, қысқа жол, синхрондау, тірек, айналмалы үстел.',
    'The encoder: relative and absolute angle, the turn border, zero at a mark, rpm, request vs reality, coast and hold, backlash, the short way, synchronising, a hard stop, a turntable.',
  ),
  prerequisites: ['spike-lab-s1'],
  units: [L('Исследование', 'Зерттеу', 'Explore'), L('Эксперимент', 'Тәжірибе', 'Experiment'), L('Применение', 'Қолдану', 'Apply')],
  sim: 'stand: модель мотора SPIKE (скорость, разгон, момент от скорости, накат/тормоз/удержание, позиционирование) с подшагом 1 мс, рука на валу, нагрузка, плечо силы тяжести, маховик, шестерня с люфтом, упор, второй мотор; Python motor.*',
  project: { pass: 'Стол обходит 4 позиции туда и обратно с разбросом ошибки ≤ 1,5°; люфт назван по замеру с двух сторон', catch: 'Прямой подход с двух сторон даёт разброс, равный люфту (6–10°)' },
  lessons: [
    // 1
    {
      title: L('Повернуть вал рукой и снять показания', 'Білікті қолмен бұрап, көрсеткішті алу', 'Turn the shaft by hand and read it'),
      goal: L('По показаниям энкодера назвать, на сколько градусов рука повернула вал, с точностью 3° в трёх опытах.', 'Энкодер көрсеткіші бойынша қолдың білікті неше градусқа бұрағанын үш тәжірибеде 3° дәлдікпен атау.', 'From the encoder, say how many degrees the hand turned the shaft, within 3° in three runs.'),
      summary: L('Энкодер считает и ручной поворот: относительный угол = накопленные градусы со старта программы.', 'Энкодер қолмен бұруды да санайды: салыстырмалы бұрыш = бағдарлама басталғаннан жинақталған градустар.', 'The encoder counts hand turns too: the relative angle is the degrees accumulated since the program started.'),
      minutes: 12,
      practice: 14,
      skills: ['robot-basics', 'calibration'],
      steps: [
        theory(
          'encoder',
          L('Мотор умеет считать', 'Мотор санай алады', 'A motor can count'),
          L(
            'Внутри мотора SPIKE — **энкодер**: он считает, на сколько градусов повернулся вал, даже когда вал крутят рукой.\n\n`motor.relative_position(port.A)` — накопленный угол в градусах с начала программы (может быть 750 или −400).\n\nПример: вал повернули на 2 полных оборота и ещё на 30°. Относительный угол: 2 · 360 + 30 = 750°.',
            'SPIKE моторының ішінде — **энкодер**: ол білік қолмен бұралса да, неше градусқа бұрылғанын санайды.\n\n`motor.relative_position(port.A)` — бағдарлама басынан жинақталған бұрыш, градуспен (750 немесе −400 болуы мүмкін).\n\nМысал: білікті 2 толық айналымға және тағы 30°-қа бұрады. Салыстырмалы бұрыш: 2 · 360 + 30 = 750°.',
            'Inside a SPIKE motor is an **encoder**: it counts how many degrees the shaft turned, even when a hand turns it.\n\n`motor.relative_position(port.A)` is the accumulated angle in degrees since the program started (it can be 750 or −400).\n\nExample: the shaft turned 2 full turns plus 30°. Relative angle: 2 · 360 + 30 = 750°.',
          ),
        ),
        choice(
          'predict',
          L('Прогноз: вал повернули рукой на полтора оборота назад. Относительный угол будет…', 'Болжам: білікті қолмен бір жарым айналым артқа бұрады. Салыстырмалы бұрыш…', 'Prediction: a hand turned the shaft one and a half turns backwards. The relative angle will be…'),
          [L('−540', '−540', '−540'), L('180', '180', '180'), L('540', '540', '540')],
          0,
          L('1,5 · 360 = 540, назад — минус.', '1,5 · 360 = 540, артқа — минус.', '1.5 · 360 = 540, backwards is minus.'),
          'calibration',
        ),
        lab({
          id: 'hand',
          mode: 'explore',
          title: L('Рука на валу', 'Біліктегі қол', 'A hand on the shaft'),
          task: L('Программа показывает относительный угол на экране. Запусти и запиши, на сколько градусов рука повернула вал.', 'Бағдарлама экранда салыстырмалы бұрышты көрсетеді. Іске қос және қол білікті неше градусқа бұрағанын жаз.', 'The program shows the relative angle on the screen. Run it and write how many degrees the hand turned the shaft.'),
          scene: stand({ start: 120, hand: [{ d: 2, by: 250 }], duration: 3 }),
          program: { lang: 'python', start: SHOW_REL },
          answers: [numAnswer('deg', L('Поворот', 'Бұрылыс', 'Turn'), DEG)],
          checks: [answerIs('deg', 'handTurn', { tol: 3 })],
          hints: [
            L('Смотри на экран хаба в конце опыта.', 'Тәжірибе соңында хаб экранына қара.', 'Look at the hub screen at the end.'),
            L('Стрелка на циферблате показывает абсолютный угол — это другое.', 'Циферблаттағы тілше абсолютті бұрышты көрсетеді — бұл басқа.', 'The dial pointer shows the absolute angle — that is different.'),
            L('Нужно число с экрана, а не со шкалы.', 'Шкаладан емес, экраннан сан керек.', 'You need the number from the screen, not the dial.'),
          ],
          reference: { answers: { deg: truth('handTurn') } },
          wrong: { answers: { deg: truth('absEnd') }, why: L('Записан абсолютный угол со шкалы — он «забыл» целый оборот.', 'Шкаладан абсолютті бұрыш жазылған — ол бүтін айналымды «ұмытты».', 'The absolute dial angle was written — it “forgot” a full turn.') },
          skill: 'calibration',
        }),
        lab({
          id: 'hands',
          mode: 'transfer',
          title: L('Назад и далеко вперёд', 'Артқа және алысқа алға', 'Back and far forward'),
          task: L('В двух опытах рука крутит по-разному. Запиши поворот в каждом.', 'Екі тәжірибеде қол әртүрлі бұрайды. Әрқайсысындағы бұрылысты жаз.', 'The hand turns differently in two runs. Write each turn.'),
          scene: stand({ start: 120, duration: 3.5 }),
          variants: [{ hand: [{ d: 2.5, by: -140 }] }, { hand: [{ d: 3, by: 400 }] }],
          variantLabels: [L('Опыт 1', '1-тәжірибе', 'Run 1'), L('Опыт 2', '2-тәжірибе', 'Run 2')],
          program: { lang: 'python', start: SHOW_REL },
          answers: [numAnswer('deg', L('Поворот', 'Бұрылыс', 'Turn'), DEG)],
          checks: [answerIs('deg', 'handTurn', { tol: 3 })],
          hints: [
            L('Знак важен.', 'Таңба маңызды.', 'The sign matters.'),
            L('Во втором опыте больше оборота.', 'Екінші тәжірибеде айналымнан көп.', 'Run two is more than a turn.'),
            L('Бери число с экрана.', 'Санды экраннан ал.', 'Take the number from the screen.'),
          ],
          reference: { answers: { deg: truth('handTurn') } },
          wrong: { answers: { deg: truth('absEnd') }, why: L('Взят абсолютный угол вместо накопленного.', 'Жинақталған орнына абсолютті бұрыш алынған.', 'The absolute angle was taken instead of the accumulated one.') },
          skill: 'calibration',
        }),
      ],
    },
    // 2
    {
      title: L('Сравнить абсолютный и относительный угол', 'Абсолютті және салыстырмалы бұрышты салыстыру', 'Absolute vs relative angle'),
      goal: L('По известному началу и повороту вычислить оба угла с точностью 3°.', 'Белгілі бастау мен бұрылыс бойынша екі бұрышты да 3° дәлдікпен есептеу.', 'From a known start and turn, compute both angles within 3°.'),
      summary: L('Абсолютный = (старт + поворот), приведённый в −180…179. Относительный не приводится.', 'Абсолютті = (бастау + бұрылыс), −180…179-ға келтірілген. Салыстырмалы келтірілмейді.', 'Absolute = (start + turn) brought into −180…179. Relative is not wrapped.'),
      minutes: 12,
      practice: 15,
      skills: ['calibration'],
      steps: [
        theory(
          'abs-rel',
          L('Два счётчика', 'Екі санағыш', 'Two counters'),
          L(
            '**Абсолютный угол** `motor.absolute_position` — положение вала относительно метки на корпусе, всегда от −180 до 179°.\n\n**Относительный угол** — сколько вал прошёл с начала программы, без ограничений.\n\nПример: старт +60°, повернули на 500°. Относительный: 500. Абсолютный: 60 + 500 = 560 → 560 − 720 = −160°.\n\nПравило: прибавляй или вычитай 360, пока не попадёшь в −180…179.',
            '**Абсолютті бұрыш** `motor.absolute_position` — корпустағы белгіге қатысты білік қалпы, әрқашан −180-ден 179°-қа дейін.\n\n**Салыстырмалы бұрыш** — бағдарлама басынан білік қанша жүрді, шектеусіз.\n\nМысал: бастау +60°, 500°-қа бұрады. Салыстырмалы: 500. Абсолютті: 60 + 500 = 560 → 560 − 720 = −160°.\n\nЕреже: −180…179-ға түскенше 360-ты қос немесе ал.',
            'The **absolute angle** `motor.absolute_position` is the shaft position against the mark on the case, always −180 to 179°.\n\nThe **relative angle** is how far the shaft went since the program started, without limits.\n\nExample: start +60°, turned 500°. Relative: 500. Absolute: 60 + 500 = 560 → 560 − 720 = −160°.\n\nRule: add or subtract 360 until you land in −180…179.',
          ),
        ),
        lab({
          id: 'both',
          title: L('Оба угла', 'Екі бұрыш', 'Both angles'),
          task: L('Абсолютный угол в начале +60°. Мотор поворачивается на 500°. Запиши оба угла в конце, потом проверь по шкале.', 'Бастағы абсолютті бұрыш +60°. Мотор 500°-қа бұрылады. Соңындағы екі бұрышты да жаз, сосын шкаладан тексер.', 'The absolute angle at the start is +60°. The motor turns 500°. Write both end angles, then check on the dial.'),
          scene: stand({ start: 60, duration: 3 }),
          program: { lang: 'python', start: REL_500 },
          answers: [numAnswer('rel', L('Относительный', 'Салыстырмалы', 'Relative'), DEG), numAnswer('abs', L('Абсолютный', 'Абсолютті', 'Absolute'), DEG)],
          checks: [answerIs('rel', 'relEnd', { tol: 3 }), answerIs('abs', 'absEnd', { tol: 3 })],
          hints: [
            L('Относительный — то, что на экране.', 'Салыстырмалы — экрандағы сан.', 'Relative is what the screen shows.'),
            L('60 + 500 = 560.', '60 + 500 = 560.', '60 + 500 = 560.'),
            L('Вычитай 360, пока не станет меньше 180.', '180-нен кіші болғанша 360-ты ал.', 'Subtract 360 until it is below 180.'),
          ],
          reference: { answers: { rel: truth('relEnd'), abs: truth('absEnd') } },
          wrong: { answers: { rel: truth('relEnd'), abs: 140 }, why: L('500 − 360 = 140: забыт старт +60°.', '500 − 360 = 140: +60° бастау ұмытылған.', '500 − 360 = 140: the +60° start was forgotten.') },
          skill: 'calibration',
        }),
        lab({
          id: 'both2',
          mode: 'transfer',
          title: L('Другие старты', 'Басқа бастаулар', 'Other starts'),
          task: L('Старт подписан на вкладке, поворот тот же — 500°. Вычисли абсолютный угол в конце.', 'Бастау қойындыда жазылған, бұрылыс сол — 500°. Соңындағы абсолютті бұрышты есепте.', 'The start is on the tab, the turn is the same 500°. Compute the end absolute angle.'),
          scene: stand({ duration: 3 }),
          variants: [{ start: -120 }, { start: 170 }],
          variantLabels: [L('Старт −120°', 'Бастау −120°', 'Start −120°'), L('Старт +170°', 'Бастау +170°', 'Start +170°')],
          program: { lang: 'python', start: REL_500 },
          answers: [numAnswer('abs', L('Абсолютный', 'Абсолютті', 'Absolute'), DEG)],
          checks: [answerIs('abs', 'absEnd', { tol: 3 })],
          hints: [
            L('Сложи старт и 500.', 'Бастау мен 500-ді қос.', 'Add the start and 500.'),
            L('380 и 670 — больше 179.', '380 және 670 — 179-дан көп.', '380 and 670 are above 179.'),
            L('380 − 360 = 20; 670 − 720 = −50.', '380 − 360 = 20; 670 − 720 = −50.', '380 − 360 = 20; 670 − 720 = −50.'),
          ],
          reference: { answers: { abs: truth('absEnd') } },
          wrong: { answers: { abs: 380 }, answersV: { 1: { abs: 670 } }, why: L('Сумма не приведена в −180…179.', 'Қосынды −180…179-ға келтірілмеген.', 'The sum was not brought into −180…179.') },
          skill: 'calibration',
        }),
      ],
    },
    // 3
    {
      title: L('Перейти через границу оборота', 'Айналым шекарасынан өту', 'Cross the turn border'),
      goal: L('Программа по абсолютному углу считает полный поворот через ±180 в обе стороны с ошибкой не больше 3°.', 'Бағдарлама абсолютті бұрыш бойынша ±180 арқылы екі жаққа толық бұрылысты 3°-тан аспайтын қатемен санайды.', 'The program counts the full turn through ±180 both ways from the absolute angle, within 3°.'),
      summary: L('Скачок больше 180° — это переход через границу: вычти или прибавь 360.', '180°-тан үлкен секіріс — шекарадан өту: 360-ты ал немесе қос.', 'A jump over 180° is a border crossing: subtract or add 360.'),
      minutes: 13,
      practice: 16,
      skills: ['python', 'calibration'],
      steps: [
        theory(
          'wrap',
          L('Скачок на шкале', 'Шкаладағы секіріс', 'The jump on the dial'),
          L(
            'Вал идёт вперёд: абсолютный угол 175 → 178 → −179. Разность −179 − 178 = −357, хотя вал повернулся лишь на +3°.\n\nИсправление шага d:\n- если d > 180, то d = d − 360;\n- если d < −180, то d = d + 360.\n\nПример: d = −357 → −357 + 360 = +3°.\n\nОпрашивай часто: за один шаг вал должен пройти меньше 180°, иначе направление не угадать.',
            'Білік алға жүреді: абсолютті бұрыш 175 → 178 → −179. Айырма −179 − 178 = −357, бірақ білік тек +3°-қа бұрылды.\n\nd қадамын түзету:\n- егер d > 180 болса, d = d − 360;\n- егер d < −180 болса, d = d + 360.\n\nМысал: d = −357 → −357 + 360 = +3°.\n\nЖиі сұра: бір қадамда білік 180°-тан аз жүруі керек, әйтпесе бағытты табу мүмкін емес.',
            'The shaft goes forward: absolute 175 → 178 → −179. The difference −179 − 178 = −357, though the shaft turned only +3°.\n\nFix the step d:\n- if d > 180, d = d − 360;\n- if d < −180, d = d + 360.\n\nExample: d = −357 → −357 + 360 = +3°.\n\nPoll often: in one step the shaft must turn less than 180°, otherwise the direction is ambiguous.',
          ),
        ),
        lab({
          id: 'unwrap',
          title: L('Счётчик без скачков', 'Секіріссіз санағыш', 'A counter without jumps'),
          task: L('Рука крутит вал вперёд на 500°. Почини программу: на экране должен быть полный поворот.', 'Қол білікті алға 500°-қа бұрайды. Бағдарламаны түзет: экранда толық бұрылыс болуы керек.', 'A hand turns the shaft 500° forward. Fix the program: the screen must show the full turn.'),
          scene: stand({ start: 100, hand: [{ d: 3, by: 500 }], duration: 3.5 }),
          program: { lang: 'python', start: unwrapProgram('none') },
          checks: [matchTruth('shownNum', 'handTurn', { tol: 3, fail: L('На экране не полный поворот.', 'Экранда толық бұрылыс емес.', 'The screen is not the full turn.') }), noError()],
          hints: [
            L('Посмотри, что на экране при переходе 179 → −180.', '179 → −180 өткенде экранда не болатынын қара.', 'See what the screen shows going 179 → −180.'),
            L('Шаг около −357 — это на самом деле +3.', 'Шамамен −357 қадам — шын мәнінде +3.', 'A step of about −357 is really +3.'),
            L('Добавь обе проверки: d > 180 и d < −180.', 'Екі тексерісті де қос: d > 180 және d < −180.', 'Add both checks: d > 180 and d < −180.'),
          ],
          reference: { config: { program: unwrapProgram('both') } },
          wrong: { config: { program: unwrapProgram('one') }, why: L('Исправлен только скачок вниз → вверх; при вращении вперёд шаг −357 остался.', 'Тек төмен → жоғары секіріс түзетілген; алға айналғанда −357 қадам қалды.', 'Only one jump direction was fixed; turning forward the −357 step stays.') },
          skill: 'python',
        }),
        lab({
          id: 'unwrap2',
          mode: 'transfer',
          title: L('Назад и быстро', 'Артқа және жылдам', 'Backwards and fast'),
          task: L('Одна программа для двух опытов: вал крутят назад и быстро вперёд.', 'Екі тәжірибеге бір бағдарлама: білікті артқа және жылдам алға бұрайды.', 'One program for two runs: the shaft is turned backwards and fast forward.'),
          scene: stand({ start: 100, duration: 3.5 }),
          variants: [{ hand: [{ d: 3, by: -400 }] }, { hand: [{ d: 3, by: 700 }] }],
          variantLabels: [L('Назад 400°', 'Артқа 400°', 'Back 400°'), L('Вперёд 700°', 'Алға 700°', 'Forward 700°')],
          program: { lang: 'python', start: unwrapProgram('both', 800) },
          checks: [matchTruth('shownNum', 'handTurn', { tol: 3 }), noError()],
          hints: [
            L('Исправление шага уже есть. Что ещё может мешать?', 'Қадам түзетуі бар. Тағы не кедергі?', 'The step fix is there. What else can break it?'),
            L('Сколько градусов вал проходит за 800 мс?', 'Білік 800 мс ішінде неше градус жүреді?', 'How many degrees does the shaft turn in 800 ms?'),
            L('Опрашивай каждые 50 мс.', 'Әр 50 мс сайын сұра.', 'Poll every 50 ms.'),
          ],
          reference: { config: { program: unwrapProgram('both', 50) } },
          wrong: { config: { program: unwrapProgram('both', 800) }, why: L('Опрос раз в 800 мс: за шаг вал проходит больше 180°.', '800 мс сайын сұрау: бір қадамда білік 180°-тан көп жүреді.', 'Polling every 800 ms: the shaft turns over 180° per step.') },
          skill: 'python',
        }),
      ],
    },
    // 4 — mini-test
    {
      title: L('Привязать ноль к метке', 'Нөлді белгіге байлау', 'Tie zero to a mark'),
      goal: L('Стрелка встаёт на 90° от красной метки (±3°) при любом начальном положении.', 'Тілше кез келген бастапқы қалыпта қызыл белгіден 90°-қа (±3°) тұрады.', 'The pointer stops 90° from the red mark (±3°) from any starting position.'),
      summary: L('Сначала выйди на метку по абсолютному углу, потом сбрось относительный счётчик в 0.', 'Алдымен абсолютті бұрыш бойынша белгіге шық, сосын салыстырмалы санағышты 0-ге түсір.', 'First reach the mark by absolute angle, then reset the relative counter to 0.'),
      minutes: 12,
      practice: 15,
      skills: ['calibration', 'python'],
      steps: [
        theory(
          'zero',
          L('Свой ноль', 'Өз нөлің', 'Your own zero'),
          L(
            'Относительный угол начинается с 0 там, где вал стоял при запуске, — каждый раз в разном месте.\n\nЧтобы ноль был всегда у метки:\n1. `await motor.run_to_absolute_position(port.A, метка, 300)`\n2. `motor.reset_relative_position(port.A, 0)`\n3. Дальше считай от метки.\n\nПример: метка на +75°. После шагов 1–2 команда `run_to_relative_position(port.A, 90, 300)` ставит вал на 75 + 90 = 165° по шкале.',
            'Салыстырмалы бұрыш іске қосқанда білік тұрған жерден 0-ден басталады — әр жолы әр жерде.\n\nНөл әрқашан белгіде болуы үшін:\n1. `await motor.run_to_absolute_position(port.A, белгі, 300)`\n2. `motor.reset_relative_position(port.A, 0)`\n3. Әрі қарай белгіден сана.\n\nМысал: белгі +75°-та. 1–2 қадамнан кейін `run_to_relative_position(port.A, 90, 300)` командасы білікті шкала бойынша 75 + 90 = 165°-қа қояды.',
            'The relative angle starts at 0 wherever the shaft was at launch — a different place each time.\n\nTo keep zero at the mark:\n1. `await motor.run_to_absolute_position(port.A, mark, 300)`\n2. `motor.reset_relative_position(port.A, 0)`\n3. Count from the mark.\n\nExample: the mark is at +75°. After steps 1–2, `run_to_relative_position(port.A, 90, 300)` puts the shaft at 75 + 90 = 165° on the dial.',
          ),
        ),
        lab({
          id: 'mark',
          title: L('90° от метки', 'Белгіден 90°', '90° from the mark'),
          task: L('Красная метка стоит на шкале. Впиши в программу её абсолютный угол, чтобы стрелка встала на 90° от метки.', 'Қызыл белгі шкалада тұр. Тілше белгіден 90°-қа тұратындай бағдарламаға оның абсолютті бұрышын жаз.', 'The red mark is on the dial. Put its absolute angle into the program so the pointer stops 90° from the mark.'),
          scene: stand({ start: 0, mark: 75, duration: 4 }),
          program: { lang: 'python', start: markProgram(0) },
          checks: [metric('dialEnd', { min: 87, max: 93, fail: L('Стрелка не на 90° от метки.', 'Тілше белгіден 90°-та емес.', 'The pointer is not 90° from the mark.') }), noError()],
          hints: [
            L('Где метка на шкале?', 'Белгі шкаланың қай жерінде?', 'Where is the mark on the dial?'),
            L('Подставь этот угол в run_to_absolute_position.', 'Осы бұрышты run_to_absolute_position-ға қой.', 'Put that angle into run_to_absolute_position.'),
            L('Метка на +75°.', 'Белгі +75°-та.', 'The mark is at +75°.'),
          ],
          reference: { config: { program: markProgram(75) } },
          wrong: { config: { program: markProgram(0) }, why: L('Ноль сброшен у метки корпуса, а не у красной метки.', 'Нөл қызыл белгіде емес, корпус белгісінде түсірілген.', 'Zero was reset at the case mark, not the red mark.') },
          skill: 'calibration',
        }),
        lab({
          id: 'mark2',
          mode: 'transfer',
          title: L('Вал стоял по-разному', 'Білік әртүрлі тұрды', 'The shaft started elsewhere'),
          task: L('Перед запуском вал стоит по-разному. Программа должна в обоих опытах поставить стрелку на 90° от метки.', 'Іске қосар алдында білік әртүрлі тұрады. Бағдарлама екі тәжірибеде де тілшені белгіден 90°-қа қоюы керек.', 'Before launch the shaft is in different places. The program must stop the pointer 90° from the mark in both runs.'),
          scene: stand({ mark: 75, duration: 4 }),
          variants: [{ start: 0 }, { start: 140 }],
          variantLabels: [L('Вал на 0°', 'Білік 0°-та', 'Shaft at 0°'), L('Вал на 140°', 'Білік 140°-та', 'Shaft at 140°')],
          program: { lang: 'python', start: MARK_REL_ONLY },
          checks: [metric('dialEnd', { min: 87, max: 93 }), noError()],
          hints: [
            L('В первом опыте всё верно. Почему во втором нет?', 'Бірінші тәжірибеде бәрі дұрыс. Неге екіншісінде жоқ?', 'Run one is right. Why not run two?'),
            L('Сброс без выхода на метку привязывает ноль к случайному месту.', 'Белгіге шықпай түсіру нөлді кездейсоқ жерге байлайды.', 'Resetting without reaching the mark ties zero to a random place.'),
            L('Сначала run_to_absolute_position(port.A, 75, 300).', 'Алдымен run_to_absolute_position(port.A, 75, 300).', 'First run_to_absolute_position(port.A, 75, 300).'),
          ],
          reference: { config: { program: markProgram(75) } },
          wrong: { config: { program: MARK_REL_ONLY }, why: L('Ноль привязан к месту запуска — со старта 140° стрелка уходит мимо.', 'Нөл іске қосу орнына байланған — 140° бастаудан тілше басқа жаққа кетеді.', 'Zero is tied to the launch place — from 140° the pointer misses.') },
          skill: 'calibration',
        }),
        choice(
          'mini-test',
          L('Мини-тест: что делает reset_relative_position(port.A, 0)?', 'Шағын тест: reset_relative_position(port.A, 0) не істейді?', 'Mini-test: what does reset_relative_position(port.A, 0) do?'),
          [L('объявляет текущее положение нулём относительного счётчика', 'ағымдағы қалыпты салыстырмалы санағыштың нөлі деп жариялайды', 'declares the current position zero of the relative counter'), L('поворачивает вал к метке', 'білікті белгіге бұрады', 'turns the shaft to the mark'), L('меняет абсолютный угол', 'абсолютті бұрышты өзгертеді', 'changes the absolute angle')],
          0,
          L('Вал не двигается; меняется только точка отсчёта относительного угла.', 'Білік қозғалмайды; тек салыстырмалы бұрыштың санақ нүктесі өзгереді.', 'The shaft does not move; only the relative counter’s origin changes.'),
          'calibration',
        ),
      ],
    },
    // 5
    {
      title: L('Измерить обороты в минуту', 'Минуттағы айналымды өлшеу', 'Measure revolutions per minute'),
      goal: L('По углу за 3 секунды вычислить обороты в минуту с ошибкой не больше 3 об/мин.', '3 секундтағы бұрыш бойынша минуттағы айналымды 3 айн/мин-тан аспайтын қатемен есептеу.', 'From the angle in 3 seconds, compute the rpm within 3 rpm.'),
      summary: L('об/мин = градусы / 360 / секунды · 60 = (°/с) / 6.', 'айн/мин = градус / 360 / секунд · 60 = (°/с) / 6.', 'rpm = degrees / 360 / seconds · 60 = (°/s) / 6.'),
      minutes: 12,
      practice: 14,
      skills: ['calibration'],
      steps: [
        theory(
          'per-minute',
          L('От градусов к оборотам в минуту', 'Градустан минуттағы айналымға', 'From degrees to rpm'),
          L(
            'Скорость мотора SPIKE задают в **°/с**, а в паспортах пишут **об/мин**.\n\nоб/мин = (градусы / 360) / секунды · 60. Короче: об/мин = (°/с) / 6.\n\nПример: за 3,0 с вал прошёл 1750°. 1750 / 360 = 4,86 оборота; 4,86 / 3,0 · 60 = 97 об/мин.\n\nЗа шестернёй 12:36 выходной вал крутится втрое медленнее: 97 / 3 = 32 об/мин.',
            'SPIKE моторының жылдамдығы **°/с**-пен беріледі, ал паспорттарда **айн/мин** жазады.\n\nайн/мин = (градус / 360) / секунд · 60. Қысқасы: айн/мин = (°/с) / 6.\n\nМысал: 3,0 с ішінде білік 1750° жүрді. 1750 / 360 = 4,86 айналым; 4,86 / 3,0 · 60 = 97 айн/мин.\n\n12:36 тісті доңғалақтан кейін шығыс білік үш есе баяу айналады: 97 / 3 = 32 айн/мин.',
            'SPIKE motor speed is set in **°/s**; datasheets say **rpm**.\n\nrpm = (degrees / 360) / seconds · 60. In short: rpm = (°/s) / 6.\n\nExample: in 3.0 s the shaft turned 1750°. 1750 / 360 = 4.86 turns; 4.86 / 3.0 · 60 = 97 rpm.\n\nBehind a 12:36 gear the output turns three times slower: 97 / 3 = 32 rpm.',
          ),
        ),
        lab({
          id: 'rpm',
          mode: 'experiment',
          title: L('Сколько оборотов в минуту', 'Минутына неше айналым', 'How many rpm'),
          task: L('Мотор крутится 3 секунды, потом экран показывает пройденный угол. Предскажи, запусти и вычисли об/мин.', 'Мотор 3 секунд айналады, сосын экран жүрген бұрышты көрсетеді. Болжа, іске қос және айн/мин есепте.', 'The motor runs 3 seconds, then the screen shows the angle turned. Predict, run and compute the rpm.'),
          scene: stand({ duration: 4 }),
          program: { lang: 'python', start: RPM },
          predict: { label: L('Прогноз скорости', 'Жылдамдық болжамы', 'Speed guess'), unit: 'deg/s', compare: 'speedAct' },
          answers: [numAnswer('rpm', L('Обороты в минуту', 'Минуттағы айналым', 'rpm'))],
          checks: [answerIs('rpm', 'rpm', { tol: 3 })],
          hints: [
            L('Угол на экране — за 3 секунды.', 'Экрандағы бұрыш — 3 секундтағы.', 'The screen angle is for 3 seconds.'),
            L('Раздели на 360 — получишь обороты.', '360-қа бөл — айналым шығады.', 'Divide by 360 for turns.'),
            L('Обороты за 3 с умножь на 20.', '3 с ішіндегі айналымды 20-ға көбейт.', 'Multiply the turns in 3 s by 20.'),
          ],
          reference: { answers: { rpm: truth('rpm') } },
          wrong: { answers: { rpm: 600 }, why: L('600 — это °/с из программы, а не об/мин.', '600 — бағдарламадағы °/с, айн/мин емес.', '600 is the °/s from the program, not rpm.') },
          skill: 'calibration',
        }),
        lab({
          id: 'rpm-out',
          mode: 'transfer',
          title: L('За шестернёй', 'Тісті доңғалақтан кейін', 'Behind a gear'),
          task: L('Мотор тот же, но стрелка за шестернёй. Найди об/мин стрелки в каждом опыте.', 'Мотор сол, бірақ тілше тісті доңғалақтан кейін. Әр тәжірибеде тілшенің айн/мин-ын тап.', 'Same motor, but the pointer is behind a gear. Find the pointer’s rpm in each run.'),
          scene: stand({ duration: 4 }),
          variants: [{ ratio: 1 / 3 }, { ratio: 3 }],
          variantLabels: [L('12 → 36 зубьев', '12 → 36 тіс', '12 → 36 teeth'), L('36 → 12 зубьев', '36 → 12 тіс', '36 → 12 teeth')],
          program: { lang: 'python', start: RPM },
          answers: [numAnswer('rpm', L('Обороты стрелки в минуту', 'Тілшенің минуттағы айналымы', 'Pointer rpm'))],
          checks: [answerIs('rpm', 'outRpm', { tol: 3 })],
          hints: [
            L('Энкодер считает вал мотора, а не стрелку.', 'Энкодер тілшені емес, мотор білігін санайды.', 'The encoder counts the motor shaft, not the pointer.'),
            L('Маленькая ведёт большую — медленнее; большая ведёт маленькую — быстрее.', 'Кішісі үлкенін жүргізсе — баяу; үлкені кішісін жүргізсе — жылдам.', 'Small drives big — slower; big drives small — faster.'),
            L('Умножь об/мин мотора на 12/36 или 36/12.', 'Мотор айн/мин-ын 12/36 немесе 36/12-ге көбейт.', 'Multiply motor rpm by 12/36 or 36/12.'),
          ],
          reference: { answers: { rpm: truth('outRpm') } },
          wrong: { answers: { rpm: 100 }, why: L('Записаны обороты мотора, передача не учтена.', 'Мотор айналымы жазылған, беріліс ескерілмеген.', 'The motor rpm was written; the gear was ignored.') },
          skill: 'gears',
        }),
      ],
    },
    // 6
    {
      title: L('Сравнить запрос скорости и фактический ход', 'Жылдамдық сұранысы мен нақты жүрісті салыстыру', 'Requested vs actual speed'),
      goal: L('Показать двумя запусками, что под нагрузкой скорость ниже запрошенной, и предсказать фактические об/мин (±4).', 'Екі іске қосумен жүктемеде жылдамдық сұралғаннан төмен екенін көрсетіп, нақты айн/мин болжау (±4).', 'Show with two runs that under load the speed falls below the request, and predict the actual rpm (±4).'),
      summary: L('Мотор не превысит свой момент: чем быстрее вал, тем меньше доступный момент, и под нагрузкой скорость проседает.', 'Мотор өз моментінен аспайды: білік неғұрлым жылдам болса, қолжетімді момент соғұрлым аз, жүктемеде жылдамдық төмендейді.', 'The motor cannot exceed its torque: the faster the shaft, the less torque is left, so under load the speed sags.'),
      minutes: 13,
      practice: 15,
      skills: ['control'],
      steps: [
        theory(
          'sag',
          L('Запрос — не обещание', 'Сұраныс — уәде емес', 'A request is not a promise'),
          L(
            'Регулятор хаба держит скорость, пока хватает момента. Доступный момент падает с ростом скорости: τ = τ₀ · (1 − ω/ω₀), τ₀ ≈ 0,18 Н·м, ω₀ ≈ 1050 °/с.\n\nПример: нагрузка 0,12 Н·м. Скорость, при которой момента хватает впритык: 0,18 · (1 − ω/1050) = 0,12 → ω ≈ 350 °/с ≈ 58 об/мин, хотя просили 800 °/с.\n\nПоэтому сравнивай `motor.velocity` с запросом.',
            'Хаб реттегіші момент жеткенше жылдамдықты ұстайды. Қолжетімді момент жылдамдық өскен сайын азаяды: τ = τ₀ · (1 − ω/ω₀), τ₀ ≈ 0,18 Н·м, ω₀ ≈ 1050 °/с.\n\nМысал: жүктеме 0,12 Н·м. Момент әрең жететін жылдамдық: 0,18 · (1 − ω/1050) = 0,12 → ω ≈ 350 °/с ≈ 58 айн/мин, бірақ 800 °/с сұралған.\n\nСондықтан `motor.velocity`-ді сұраныспен салыстыр.',
            'The hub’s controller keeps the speed while it has torque. Available torque falls with speed: τ = τ₀ · (1 − ω/ω₀), τ₀ ≈ 0.18 N·m, ω₀ ≈ 1050 °/s.\n\nExample: load 0.12 N·m. The speed where torque just suffices: 0.18 · (1 − ω/1050) = 0.12 → ω ≈ 350 °/s ≈ 58 rpm, though 800 °/s was asked.\n\nSo compare `motor.velocity` with the request.',
          ),
        ),
        lab({
          id: 'load',
          mode: 'experiment',
          title: L('Нагрузка на валу', 'Біліктегі жүктеме', 'Load on the shaft'),
          task: L('Запроси 800 °/с. Сделай два запуска с разной нагрузкой и сравни фактическую скорость на экране.', '800 °/с сұра. Әртүрлі жүктемемен екі рет іске қос және экрандағы нақты жылдамдықты салыстыр.', 'Request 800 °/s. Do two runs with different loads and compare the actual speed on the screen.'),
          scene: stand({ duration: 4 }),
          controls: [select('load', L('Нагрузка', 'Жүктеме', 'Load'), [0, 0.06, 0.12].map((v) => ({ value: v, label: L(`${String(v).replace('.', ',')} Н·м`, `${String(v).replace('.', ',')} Н·м`, `${v} N·m`) })), 'Nm')],
          start: { load: 0 },
          program: { lang: 'python', start: V800 },
          checks: [compare('load', 'speedAct', 'down'), runs('load', 2)],
          hints: [
            L('Сначала без нагрузки.', 'Алдымен жүктемесіз.', 'First without load.'),
            L('Потом добавь нагрузку и запусти снова, программу не меняй.', 'Сосын жүктеме қосып, қайта іске қос, бағдарламаны өзгертпе.', 'Then add load and run again without changing the program.'),
            L('Сравни строки «Фактическая скорость».', '«Нақты жылдамдық» жолдарын салыстыр.', 'Compare the “Actual speed” rows.'),
          ],
          reference: { config: { load: 0.06 }, history: [{ load: 0 }, { load: 0.06 }] },
          wrong: { config: { load: 0 }, history: [{ load: 0 }], why: L('Один запуск — не с чем сравнить.', 'Бір іске қосу — салыстыратын ештеңе жоқ.', 'One run — nothing to compare.') },
          skill: 'control',
        }),
        lab({
          id: 'load-rpm',
          mode: 'transfer',
          title: L('Сколько на самом деле', 'Шын мәнінде қанша', 'How much really'),
          task: L('Запрос 800 °/с. Найди фактические обороты в минуту под каждой нагрузкой.', 'Сұраныс 800 °/с. Әр жүктемедегі минуттағы нақты айналымды тап.', 'Request 800 °/s. Find the actual rpm under each load.'),
          scene: stand({ duration: 4 }),
          variants: [{ load: 0.06 }, { load: 0.12 }],
          variantLabels: [L('0,06 Н·м', '0,06 Н·м', '0.06 N·m'), L('0,12 Н·м', '0,12 Н·м', '0.12 N·m')],
          program: { lang: 'python', start: V800 },
          answers: [numAnswer('rpm', L('Фактические об/мин', 'Нақты айн/мин', 'Actual rpm'))],
          checks: [answerIs('rpm', 'rpm', { tol: 4 })],
          hints: [
            L('Экран показывает °/с в конце разгона.', 'Экран үдеу соңындағы °/с-ты көрсетеді.', 'The screen shows °/s after speeding up.'),
            L('Раздели на 6.', '6-ға бөл.', 'Divide by 6.'),
            L('Под большой нагрузкой — меньше 60 об/мин.', 'Үлкен жүктемеде — 60 айн/мин-тан аз.', 'Under the big load — below 60 rpm.'),
          ],
          reference: { answers: { rpm: truth('rpm') } },
          wrong: { answers: { rpm: 133 }, why: L('Записан запрос 800 / 6, а не факт.', 'Нақты емес, 800 / 6 сұранысы жазылған.', 'The request 800 / 6 was written, not the fact.') },
          skill: 'control',
        }),
      ],
    },
    // 7
    {
      title: L('Проверить торможение, накат и удержание', 'Тежеуді, еркін жүрісті және ұстауды тексеру', 'Brake, coast and hold'),
      goal: L('Подобрать режим остановки, при котором стрела под тяжестью уходит не больше чем на 10°, и измерить накат маховика.', 'Ауырлықтағы жебе 10°-тан артық кетпейтін тоқтау режимін таңдап, маховиктің еркін жүрісін өлшеу.', 'Choose the stop mode that keeps a loaded arm within 10°, and measure a flywheel’s coast.'),
      summary: L('Накат — вал свободен; тормоз — гасит скорость, но не держит; удержание — мотор держит угол.', 'Еркін жүріс — білік бос; тежеу — жылдамдықты сөндіреді, бірақ ұстамайды; ұстау — мотор бұрышты ұстайды.', 'Coast frees the shaft; brake kills speed but does not hold; hold keeps the angle.'),
      minutes: 12,
      practice: 15,
      skills: ['control'],
      steps: [
        theory(
          'stops',
          L('Три способа остановиться', 'Тоқтаудың үш тәсілі', 'Three ways to stop'),
          L(
            '`motor.stop(port.A, stop=motor.COAST)` — накат: обмотки отключены, вал крутится по инерции.\n\n`stop=motor.BRAKE` — тормоз: обмотки замкнуты, скорость гаснет быстро, но груз может опустить стрелу.\n\n`stop=motor.HOLD` — удержание: мотор возвращает вал к углу остановки.\n\nПример: маховик при 600 °/с на накате проходит ещё около 250°: энергия J·ω²/2 тратится на трение.',
            '`motor.stop(port.A, stop=motor.COAST)` — еркін жүріс: орамдар ажыратылған, білік инерциямен айналады.\n\n`stop=motor.BRAKE` — тежеу: орамдар тұйықталған, жылдамдық тез сөнеді, бірақ жүк жебені түсіруі мүмкін.\n\n`stop=motor.HOLD` — ұстау: мотор білікті тоқтау бұрышына қайтарады.\n\nМысал: 600 °/с-тағы маховик еркін жүрісте тағы шамамен 250° жүреді: J·ω²/2 энергиясы үйкеліске жұмсалады.',
            '`motor.stop(port.A, stop=motor.COAST)` — coast: windings off, the shaft spins on.\n\n`stop=motor.BRAKE` — brake: windings shorted, speed dies fast, but a load can still drop the arm.\n\n`stop=motor.HOLD` — hold: the motor pulls the shaft back to the stop angle.\n\nExample: a flywheel at 600 °/s coasts about 250° more: the energy J·ω²/2 goes into friction.',
          ),
        ),
        lab({
          id: 'arm',
          mode: 'experiment',
          title: L('Стрела под грузом', 'Жүкті жебе', 'A loaded arm'),
          task: L('Стенд крутит стрелу 1 с, затем останавливается выбранным способом. Груз тянет стрелу вниз. Найди режим, при котором уход не больше 10°.', 'Стенд жебені 1 с айналдырады, сосын таңдалған тәсілмен тоқтайды. Жүк жебені төмен тартады. Ауытқу 10°-тан аспайтын режимді тап.', 'The stand turns the arm for 1 s, then stops the chosen way. A load pulls the arm down. Find the mode with at most 10° drift.'),
          scene: stand({ auto: { vel: 600, runMs: 1000 }, gravity: 0.03, duration: 4 }),
          controls: [select('stop', L('Остановка', 'Тоқтау', 'Stop'), [
            { value: 'coast', label: L('накат', 'еркін', 'coast') },
            { value: 'brake', label: L('тормоз', 'тежеу', 'brake') },
            { value: 'hold', label: L('удержание', 'ұстау', 'hold') },
          ])],
          start: { stop: 'coast' },
          checks: [metric('drift', { max: 10, fail: L('Стрела ушла больше чем на 10°.', 'Жебе 10°-тан артық кетті.', 'The arm drifted over 10°.') }), runs('stop', 2)],
          hints: [
            L('Сравни все три режима.', 'Үш режимді де салыстыр.', 'Compare all three modes.'),
            L('Тормоз гасит скорость, но не держит груз.', 'Тежеу жылдамдықты сөндіреді, бірақ жүкті ұстамайды.', 'Brake kills speed but does not hold the load.'),
            L('Нужно удержание.', 'Ұстау керек.', 'You need hold.'),
          ],
          reference: { config: { stop: 'hold' }, history: [{ stop: 'brake' }, { stop: 'hold' }] },
          wrong: { config: { stop: 'brake' }, history: [{ stop: 'coast' }, { stop: 'brake' }], why: L('Тормоз не держит: груз опустил стрелу почти на 200°.', 'Тежеу ұстамайды: жүк жебені 200°-қа жуық түсірді.', 'Brake does not hold: the load dropped the arm almost 200°.') },
          skill: 'control',
        }),
        lab({
          id: 'flywheel',
          mode: 'transfer',
          title: L('Накат маховика', 'Маховиктің еркін жүрісі', 'Flywheel coast'),
          task: L('Остановка накатом. Измерь, на сколько градусов вал прокатился после команды стоп, без маховика и с ним.', 'Еркін жүріспен тоқтау. Стоп командасынан кейін білік неше градус домалағанын маховиксіз және онымен өлше.', 'Stop by coasting. Measure how many degrees the shaft ran on after stop, without and with a flywheel.'),
          scene: stand({ auto: { vel: 600, runMs: 1000 }, duration: 4 }),
          variants: [{ flywheel: 0 }, { flywheel: 3e-4 }],
          variantLabels: [L('Без маховика', 'Маховиксіз', 'No flywheel'), L('С маховиком', 'Маховикпен', 'With flywheel')],
          answers: [numAnswer('deg', L('Прокат', 'Домалау', 'Run-on'), DEG)],
          checks: [answerIs('deg', 'coastDeg', { rel: 0.15 })],
          hints: [
            L('Поставь курсор на момент стоп (1 с) и на остановку.', 'Курсорды стоп сәтіне (1 с) және тоқтауға қой.', 'Put cursors at the stop (1 s) and where it settles.'),
            L('Δ угла между курсорами — ответ.', 'Курсорлар арасындағы бұрыш Δ — жауап.', 'The angle Δ between cursors is the answer.'),
            L('С маховиком в несколько раз больше.', 'Маховикпен бірнеше есе көп.', 'With the flywheel it is several times more.'),
          ],
          reference: { answers: { deg: truth('coastDeg') } },
          wrong: { answers: { deg: 0 }, why: L('«Мотор останавливается сразу» — но на накате вал крутится по инерции.', '«Мотор бірден тоқтайды» — бірақ еркін жүрісте білік инерциямен айналады.', '“The motor stops at once” — but coasting, the shaft spins on.') },
          skill: 'control',
        }),
      ],
    },
    // 8 — mini-test
    {
      title: L('Оценить люфт после реверса', 'Реверстен кейінгі саңылауды бағалау', 'Estimate backlash after reversing'),
      goal: L('По графикам вала и стрелки измерить люфт передачи с точностью 1,5° для двух передач.', 'Білік пен тілше графиктері бойынша екі берілістің саңылауын 1,5° дәлдікпен өлшеу.', 'From the shaft and pointer graphs, measure the gear backlash within 1.5° for two gears.'),
      summary: L('После реверса вал проходит «пустые» градусы, пока зубья не коснутся с другой стороны, — это люфт.', 'Реверстен кейін білік тістер екінші жағынан тигенше «бос» градустар жүреді — бұл саңылау.', 'After reversing, the shaft turns “empty” degrees until the teeth touch on the other side — that is backlash.'),
      minutes: 12,
      practice: 14,
      skills: ['gears', 'calibration'],
      steps: [
        theory(
          'backlash',
          L('Зазор между зубьями', 'Тістер арасындағы саңылау', 'The gap between teeth'),
          L(
            'Между зубьями шестерён есть зазор. Пока вал крутится в одну сторону, зазор выбран и стрелка идёт следом.\n\nПосле **реверса** вал сначала проходит зазор вхолостую — стрелка стоит. Этот угол и есть **люфт**.\n\nПример: вал +90° и обратно −90°. Стрелка была на −3°, стала +3°: люфт 3 − (−3) = 6°.',
            'Тісті доңғалақтар тістері арасында саңылау бар. Білік бір жаққа айналғанда саңылау таңдалған, тілше соңынан жүреді.\n\n**Реверстен** кейін білік алдымен саңылауды бос өтеді — тілше тұрады. Осы бұрыш — **саңылау (люфт)**.\n\nМысал: білік +90° және қайта −90°. Тілше −3°-та болды, +3° болды: саңылау 3 − (−3) = 6°.',
            'There is a gap between gear teeth. While the shaft turns one way the gap is taken up and the pointer follows.\n\nAfter **reversing**, the shaft first crosses the gap idly — the pointer stands still. That angle is the **backlash**.\n\nExample: shaft +90° and back −90°. The pointer was at −3°, now +3°: backlash 3 − (−3) = 6°.',
          ),
        ),
        lab({
          id: 'gap',
          title: L('Измерь люфт', 'Саңылауды өлше', 'Measure the backlash'),
          task: L('Вал уходит на +90° и возвращается. Сравни графики вала и стрелки и найди люфт.', 'Білік +90°-қа кетіп, қайтады. Білік пен тілше графиктерін салыстырып, саңылауды тап.', 'The shaft goes +90° and back. Compare the shaft and pointer graphs and find the backlash.'),
          scene: stand({ backlash: 6, duration: 3 }),
          program: { lang: 'python', start: BACK },
          answers: [numAnswer('gap', L('Люфт', 'Саңылау', 'Backlash'), DEG)],
          checks: [answerIs('gap', 'backlash', { tol: 1.5 })],
          hints: [
            L('Включи каналы «Относительный угол A» и «Стрелка за шестернёй».', '«A салыстырмалы бұрышы» және «Тісті доңғалақтан кейінгі тілше» арналарын қос.', 'Turn on “Relative angle A” and “Pointer after the gear”.'),
            L('Найди, где вал уже идёт назад, а стрелка стоит.', 'Білік артқа жүріп, тілше тұрған жерді тап.', 'Find where the shaft goes back but the pointer stands.'),
            L('Или сравни стрелку в начале и в конце.', 'Немесе тілшені басында және соңында салыстыр.', 'Or compare the pointer at the start and the end.'),
          ],
          reference: { answers: { gap: truth('backlash') } },
          wrong: { answers: { gap: 3 }, why: L('Взят конечный угол стрелки, а не разница начала и конца.', 'Басы мен соңының айырмасы емес, тілшенің соңғы бұрышы алынған.', 'The pointer’s end angle was taken, not the start–end difference.') },
          skill: 'gears',
        }),
        lab({
          id: 'gaps',
          mode: 'transfer',
          title: L('Новая и старая передача', 'Жаңа және ескі беріліс', 'New and worn gears'),
          task: L('Измерь люфт каждой передачи.', 'Әр берілістің саңылауын өлше.', 'Measure each gear’s backlash.'),
          scene: stand({ duration: 3 }),
          variants: [{ backlash: 4 }, { backlash: 10 }],
          variantLabels: [L('Новая', 'Жаңа', 'New'), L('Изношенная', 'Тозған', 'Worn')],
          program: { lang: 'python', start: BACK },
          answers: [numAnswer('gap', L('Люфт', 'Саңылау', 'Backlash'), DEG)],
          checks: [answerIs('gap', 'backlash', { tol: 1.5 })],
          hints: [
            L('Тот же способ, что в прошлом опыте.', 'Өткен тәжірибедегі тәсіл.', 'Same method as before.'),
            L('Изношенная передача болтается сильнее.', 'Тозған беріліс көбірек солқылдайды.', 'The worn gear is looser.'),
            L('Стрелка конец − начало.', 'Тілше соңы − басы.', 'Pointer end − start.'),
          ],
          reference: { answers: { gap: truth('backlash') } },
          wrong: { answers: { gap: 6 }, why: L('Люфт прошлой передачи перенесён на новые.', 'Өткен берілістің саңылауы жаңаларына көшірілген.', 'The last gear’s backlash was copied.') },
          skill: 'gears',
        }),
        choice(
          'mini-test',
          L('Мини-тест: как уменьшить влияние люфта на точность позиции?', 'Шағын тест: саңылаудың позиция дәлдігіне әсерін қалай азайтуға болады?', 'Mini-test: how to reduce backlash’s effect on position accuracy?'),
          [L('всегда подходить к позиции с одной стороны', 'позицияға әрқашан бір жақтан келу', 'always approach the position from one side'), L('крутить быстрее', 'жылдамырақ айналдыру', 'spin faster'), L('чаще сбрасывать абсолютный угол', 'абсолютті бұрышты жиі түсіру', 'reset the absolute angle more often')],
          0,
          L('С одной стороны зазор всегда выбран одинаково — ошибка повторяется и не скачет.', 'Бір жақтан саңылау әрқашан бірдей таңдалады — қате қайталанады және секірмейді.', 'From one side the gap is always taken up the same way — the error repeats instead of jumping.'),
          'gears',
        ),
      ],
    },
    // 9
    {
      title: L('Найти короткое направление поворота', 'Бұрылыстың қысқа бағытын табу', 'Find the short way round'),
      goal: L('Довести вал до −150° коротким путём (не больше 70° хода) и предсказать короткий поворот со знаком для двух задач.', 'Білікті −150°-қа қысқа жолмен (70°-тан аспайтын жүріс) жеткізіп, екі есеп үшін таңбалы қысқа бұрылысты болжау.', 'Bring the shaft to −150° the short way (at most 70° of travel) and predict the signed short turn for two tasks.'),
      summary: L('Короткий путь = (цель − старт), приведённый в −180…180. Знак показывает направление.', 'Қысқа жол = (мақсат − бастау), −180…180-ге келтірілген. Таңба бағытты көрсетеді.', 'Short way = (target − start) brought into −180…180. The sign shows the direction.'),
      minutes: 12,
      practice: 14,
      skills: ['calibration', 'python'],
      steps: [
        theory(
          'across',
          L('Через границу короче', 'Шекара арқылы қысқа', 'Shorter across the border'),
          L(
            'Из +150° в −150°: разность −150 − 150 = −300°. Но через границу ±180 путь всего +60°.\n\nПравило: Δ = цель − старт; если Δ > 180, Δ −= 360; если Δ < −180, Δ += 360.\n\nПример: −300 + 360 = +60° (по часовой).\n\nВ SPIKE: `run_to_absolute_position(port.A, −150, 300, direction=motor.SHORTEST_PATH)`.',
            '+150°-тан −150°-қа: айырма −150 − 150 = −300°. Бірақ ±180 шекара арқылы жол тек +60°.\n\nЕреже: Δ = мақсат − бастау; егер Δ > 180, Δ −= 360; егер Δ < −180, Δ += 360.\n\nМысал: −300 + 360 = +60° (сағат тілімен).\n\nSPIKE-та: `run_to_absolute_position(port.A, −150, 300, direction=motor.SHORTEST_PATH)`.',
            'From +150° to −150°: the difference −150 − 150 = −300°. But across ±180 the path is only +60°.\n\nRule: Δ = target − start; if Δ > 180, Δ −= 360; if Δ < −180, Δ += 360.\n\nExample: −300 + 360 = +60° (clockwise).\n\nIn SPIKE: `run_to_absolute_position(port.A, −150, 300, direction=motor.SHORTEST_PATH)`.',
          ),
        ),
        lab({
          id: 'short',
          title: L('Короткой дорогой', 'Қысқа жолмен', 'The short way'),
          task: L('Вал на +150°. Почини программу, чтобы он пришёл на −150° коротким путём.', 'Білік +150°-та. Ол −150°-қа қысқа жолмен келетіндей бағдарламаны түзет.', 'The shaft is at +150°. Fix the program so it reaches −150° the short way.'),
          scene: stand({ start: 150, target: -150, duration: 3 }),
          program: { lang: 'python', start: shortProgram('COUNTERCLOCKWISE') },
          checks: [metric('travel', { max: 70, fail: L('Вал пошёл длинной дорогой.', 'Білік ұзын жолмен жүрді.', 'The shaft went the long way.') }), metric('absEnd', { min: -153, max: -147 }), noError()],
          hints: [
            L('Сколько градусов прошёл вал?', 'Білік неше градус жүрді?', 'How many degrees did the shaft travel?'),
            L('Направление задаёт direction=.', 'Бағытты direction= береді.', 'direction= sets the way.'),
            L('motor.SHORTEST_PATH.', 'motor.SHORTEST_PATH.', 'motor.SHORTEST_PATH.'),
          ],
          reference: { config: { program: shortProgram('SHORTEST_PATH') } },
          wrong: { config: { program: shortProgram('COUNTERCLOCKWISE') }, why: L('Против часовой — 300° вместо 60°.', 'Сағат тіліне қарсы — 60° орнына 300°.', 'Counter-clockwise is 300° instead of 60°.') },
          skill: 'calibration',
        }),
        lab({
          id: 'short2',
          mode: 'transfer',
          title: L('Посчитай заранее', 'Алдын ала есепте', 'Work it out first'),
          task: L('Старт и цель подписаны на вкладке. Запиши короткий поворот со знаком (+ по часовой).', 'Бастау мен мақсат қойындыда жазылған. Таңбалы қысқа бұрылысты жаз (+ сағат тілімен).', 'Start and target are on the tab. Write the short turn with its sign (+ clockwise).'),
          scene: stand({ duration: 3 }),
          variants: [{ start: 150, target: -150 }, { start: -100, target: 120 }],
          variantLabels: [L('+150° → −150°', '+150° → −150°', '+150° → −150°'), L('−100° → +120°', '−100° → +120°', '−100° → +120°')],
          program: { lang: 'python', start: shortProgram('SHORTEST_PATH') },
          answers: [numAnswer('d', L('Короткий поворот', 'Қысқа бұрылыс', 'Short turn'), DEG)],
          checks: [answerIs('d', 'shortDelta', { tol: 2 })],
          hints: [
            L('Δ = цель − старт.', 'Δ = мақсат − бастау.', 'Δ = target − start.'),
            L('Приведи в −180…180.', '−180…180-ге келтір.', 'Bring it into −180…180.'),
            L('Второй: 220 − 360 = −140.', 'Екінші: 220 − 360 = −140.', 'Second: 220 − 360 = −140.'),
          ],
          reference: { answers: { d: truth('shortDelta') } },
          wrong: { answers: { d: -300 }, answersV: { 1: { d: 220 } }, why: L('Разность не приведена — получился длинный путь.', 'Айырма келтірілмеген — ұзын жол шықты.', 'The difference was not wrapped — the long way.') },
          skill: 'calibration',
        }),
      ],
    },
    // 10
    {
      title: L('Синхронизировать два вала', 'Екі білікті синхрондау', 'Synchronise two shafts'),
      goal: L('Два вала с разной нагрузкой расходятся не больше чем на 40° за 3 с и проходят не меньше 1200°.', 'Әртүрлі жүктемелі екі білік 3 с ішінде 40°-тан артық алшақтамайды және кемінде 1200° жүреді.', 'Two shafts with different loads stay within 40° of each other for 3 s and turn at least 1200°.'),
      summary: L('Ошибка = A − B. Быстрому валу убавь, отстающему прибавь: v = 700 ∓ k·ошибка.', 'Қате = A − B. Жылдамға азайт, қалғанға қос: v = 700 ∓ k·қате.', 'Error = A − B. Slow the leader, speed the laggard: v = 700 ∓ k·error.'),
      minutes: 14,
      practice: 17,
      skills: ['control', 'python'],
      steps: [
        theory(
          'follow',
          L('Вал следит за валом', 'Білік білікті бақылайды', 'A shaft watches a shaft'),
          L(
            'Одинаковая команда не даёт одинаковый ход: нагруженный вал отстаёт.\n\nКаждые 20 мс: err = A − B. Потом A = 700 − k·err, B = 700 + k·err.\n\nПример: k = 10, err = 5°: A получает 650 °/с, B — 750 °/с, разрыв закрывается.\n\nЕсли поправлять только один вал, а отстаёт другой — коррекция не поможет.',
            'Бірдей команда бірдей жүріс бермейді: жүктелген білік қалады.\n\nӘр 20 мс сайын: err = A − B. Сосын A = 700 − k·err, B = 700 + k·err.\n\nМысал: k = 10, err = 5°: A 650 °/с, B 750 °/с алады, алшақтық жабылады.\n\nТек бір білікті түзетсе, ал басқасы қалса — түзету көмектеспейді.',
            'The same command does not give the same motion: the loaded shaft lags.\n\nEvery 20 ms: err = A − B. Then A = 700 − k·err, B = 700 + k·err.\n\nExample: k = 10, err = 5°: A gets 650 °/s, B 750 °/s, the gap closes.\n\nIf only one shaft is corrected and the other lags, it won’t help.',
          ),
        ),
        lab({
          id: 'sync',
          title: L('Шаг в шаг', 'Қадамма-қадам', 'In step'),
          task: L('Вал B нагружен. Допиши коррекцию, чтобы валы расходились не больше чем на 40°.', 'B білігі жүктелген. Біліктер 40°-тан артық алшақтамайтындай түзетуді жаз.', 'Shaft B is loaded. Add the correction so the shafts stay within 40°.'),
          scene: stand({ two: true, loadB: 0.1, duration: 4 }),
          program: { lang: 'python', start: syncProgram(0) },
          checks: [metric('syncErr', { max: 40, fail: L('Валы разошлись больше чем на 40°.', 'Біліктер 40°-тан артық алшақтады.', 'The shafts drifted over 40° apart.') }), metric('turnedMin', { min: 1200 }), noError()],
          hints: [
            L('Сейчас k = 0 — коррекции нет.', 'Қазір k = 0 — түзету жоқ.', 'Now k = 0 — no correction.'),
            L('k = 3 даёт около 90°. Мало.', 'k = 3 шамамен 90° береді. Аз.', 'k = 3 gives about 90°. Not enough.'),
            L('Попробуй k = 10.', 'k = 10 байқап көр.', 'Try k = 10.'),
          ],
          reference: { config: { program: syncProgram(10) } },
          wrong: { config: { program: syncProgram(3) }, why: L('Слабая коррекция: расхождение около 90°.', 'Әлсіз түзету: алшақтық шамамен 90°.', 'A weak correction: about 90° apart.') },
          skill: 'control',
        }),
        lab({
          id: 'sync2',
          mode: 'transfer',
          title: L('Груз на другом валу', 'Жүк басқа білікте', 'The load on the other shaft'),
          task: L('Одна программа: в первом опыте нагружен B, во втором — A.', 'Бір бағдарлама: бірінші тәжірибеде B жүктелген, екіншісінде — A.', 'One program: B is loaded in run one, A in run two.'),
          scene: stand({ two: true, duration: 4 }),
          variants: [{ loadB: 0.1 }, { load: 0.1 }],
          variantLabels: [L('Груз на B', 'Жүк B-да', 'Load on B'), L('Груз на A', 'Жүк A-да', 'Load on A')],
          program: { lang: 'python', start: syncProgram(10, true) },
          checks: [metric('syncErr', { max: 40 }), metric('turnedMin', { min: 1200 }), noError()],
          hints: [
            L('Сейчас поправляется только A.', 'Қазір тек A түзетіледі.', 'Now only A is corrected.'),
            L('Если отстаёт A, его некому подогнать.', 'A қалса, оны ешкім асықтырмайды.', 'If A lags, nothing speeds it up.'),
            L('B = 700 + k·err.', 'B = 700 + k·err.', 'B = 700 + k·err.'),
          ],
          reference: { config: { program: syncProgram(10) } },
          wrong: { config: { program: syncProgram(10, true) }, why: L('Коррекция только для A: при грузе на A валы расходятся на сотни градусов.', 'Тек A үшін түзету: жүк A-да болса, біліктер жүздеген градусқа алшақтайды.', 'Correcting A only: with the load on A the shafts drift hundreds of degrees.') },
          skill: 'control',
        }),
      ],
    },
    // 11
    {
      title: L('Обнаружить остановку по отсутствию прогресса', 'Прогресс болмауы бойынша тоқтауды анықтау', 'Detect a stall by lack of progress'),
      goal: L('Программа выключает мотор не позже 0,8 с после упора и ни разу не останавливает его раньше.', 'Бағдарлама моторды тіректен кейін 0,8 с-тан кешіктірмей сөндіреді және ешқашан ерте тоқтатпайды.', 'The program stops the motor within 0.8 s after the hard stop and never earlier.'),
      summary: L('Сравнивай угол сейчас и 300 мс назад: изменился меньше чем на 10° — вал стоит.', 'Қазіргі және 300 мс бұрынғы бұрышты салыстыр: 10°-тан аз өзгерді — білік тұр.', 'Compare the angle now and 300 ms ago: changed less than 10° — the shaft is stuck.'),
      minutes: 13,
      practice: 16,
      skills: ['control', 'python'],
      steps: [
        theory(
          'stuck',
          L('Вал упёрся', 'Білік тірелді', 'The shaft is stuck'),
          L(
            'Если механизм упёрся, мотор греется и тратит батарею. Скорость в начале разгона тоже мала — проверка «скорость < 400» сработает зря.\n\nНадёжнее **прогресс**: каждые 300 мс сравни угол с прошлым. Изменение < 10° — значит, вал стоит.\n\nПример: 600 °/с за 300 мс дают 180° прогресса; упор — 0°. Реакция: от 0,3 до 0,6 с.',
            'Механизм тірелсе, мотор қызады және батареяны жұмсайды. Үдеу басында жылдамдық та аз — «жылдамдық < 400» тексерісі бекер іске қосылады.\n\nСенімдірек — **прогресс**: әр 300 мс сайын бұрышты өткенмен салыстыр. Өзгеріс < 10° — білік тұр.\n\nМысал: 600 °/с 300 мс ішінде 180° прогресс береді; тірек — 0°. Реакция: 0,3-тен 0,6 с-қа дейін.',
            'If a mechanism is stuck the motor heats up and drains the battery. Speed is low at the start too, so “speed < 400” fires falsely.\n\n**Progress** is safer: every 300 ms compare the angle with the last one. A change < 10° means the shaft is stuck.\n\nExample: 600 °/s gives 180° progress in 300 ms; stuck gives 0°. Reaction: 0.3 to 0.6 s.',
          ),
        ),
        lab({
          id: 'stall',
          title: L('Упор', 'Тірек', 'The hard stop'),
          task: L('Вал через 900° упрётся. Допиши программу: мотор должен выключиться не позже 0,8 с после упора.', 'Білік 900°-тан кейін тіреледі. Бағдарламаны толықтыр: мотор тіректен кейін 0,8 с-тан кешіктірмей сөнуі керек.', 'After 900° the shaft hits a stop. Complete the program: the motor must stop within 0.8 s after the hit.'),
          scene: stand({ wall: 900, duration: 6 }),
          program: { lang: 'python', start: stallProgram('none') },
          checks: [metric('reactT', { min: 0, max: 0.8, fail: L('Мотор не выключен вовремя после упора.', 'Мотор тіректен кейін уақытында сөнбеді.', 'The motor was not stopped in time after the hit.') }), metric('earlyStop', { eq: false }), noError()],
          hints: [
            L('Сейчас условие if False — никогда не сработает.', 'Қазір if False шарты — ешқашан орындалмайды.', 'Now the condition is if False — it never fires.'),
            L('Сравни now и last.', 'now мен last-ты салыстыр.', 'Compare now and last.'),
            L('if abs(now - last) < 10:', 'if abs(now - last) < 10:', 'if abs(now - last) < 10:'),
          ],
          reference: { config: { program: stallProgram('progress') } },
          wrong: { config: { program: stallProgram('slow') }, why: L('Проверка раз в 2 с — мотор упирается больше 2 секунд.', '2 с сайын тексеру — мотор 2 секундтан көп тіреледі.', 'Checking every 2 s — the motor strains for over 2 seconds.') },
          skill: 'control',
        }),
        lab({
          id: 'stall2',
          mode: 'transfer',
          title: L('Тяжёлый ход', 'Ауыр жүріс', 'A heavy run'),
          task: L('Одна программа для лёгкого и тяжёлого механизма: остановка после упора и никаких ложных остановок.', 'Жеңіл және ауыр механизмге бір бағдарлама: тіректен кейін тоқтау және жалған тоқтаусыз.', 'One program for a light and a heavy mechanism: stop after the hit and no false stops.'),
          scene: stand({ wall: 900, duration: 6 }),
          variants: [{ load: 0 }, { load: 0.12 }],
          variantLabels: [L('Лёгкий', 'Жеңіл', 'Light'), L('Тяжёлый', 'Ауыр', 'Heavy')],
          program: { lang: 'python', start: stallProgram('velocity') },
          checks: [metric('reactT', { min: 0, max: 0.8 }), metric('earlyStop', { eq: false }), noError()],
          hints: [
            L('Посмотри на ленту событий: когда сработал стоп?', 'Оқиғалар таспасына қара: стоп қашан іске қосылды?', 'See the event list: when did the stop fire?'),
            L('Скорость мала в разгоне и под нагрузкой — это не упор.', 'Үдеуде және жүктемеде жылдамдық аз — бұл тірек емес.', 'Speed is low while speeding up and under load — not a stall.'),
            L('Проверяй прогресс угла за 300 мс.', '300 мс ішіндегі бұрыш прогресін тексер.', 'Check angle progress over 300 ms.'),
          ],
          reference: { config: { program: stallProgram('progress') } },
          wrong: { config: { program: stallProgram('velocity') }, why: L('Проверка скорости срабатывает в начале разгона — ложная остановка.', 'Жылдамдық тексерісі үдеу басында іске қосылады — жалған тоқтау.', 'The speed check fires while speeding up — a false stop.') },
          skill: 'control',
        }),
      ],
    },
    // 12 — project
    {
      title: L('Проект «Поворотный стол»', '«Айналмалы үстел» жобасы', 'Project “Turntable”'),
      goal: L('Стол по очереди выставляет 0°, 90°, 180°, 270° туда и обратно с разбросом ошибки не больше 1,5°; люфт измерен подходом с двух сторон.', 'Үстел кезекпен 0°, 90°, 180°, 270°-ты ары-бері 1,5°-тан аспайтын қате шашырауымен қояды; саңылау екі жақтан келумен өлшенген.', 'The table sets 0°, 90°, 180°, 270° in turn there and back with error spread at most 1.5°; backlash measured from both sides.'),
      summary: L('Подход с одной стороны делает ошибку повторяемой; разброс при подходе с двух сторон равен люфту.', 'Бір жақтан келу қатені қайталанатын етеді; екі жақтан келгендегі шашырау саңылауға тең.', 'Approaching from one side makes the error repeatable; the two-sided spread equals the backlash.'),
      minutes: 15,
      practice: 25,
      skills: ['gears', 'python', 'strategy'],
      kit: true,
      steps: [
        theory(
          'table',
          L('Задание проекта', 'Жоба тапсырмасы', 'The brief'),
          L(
            'Стол на шестерне с люфтом должен по очереди встать на 0°, 90°, 180°, 270° и вернуться: 0 → 90 → 180 → 270 → 180 → 90 → 0.\n\n1. Запусти прямой подход и найди **разброс** ошибки — это люфт.\n2. Сделай подход всегда снизу: сначала p − 20°, потом p.\n3. Объясни, почему разброс исчез.\n\nКритерий: разброс ≤ 1,5° на двух столах.',
            'Саңылауы бар тісті доңғалақтағы үстел кезекпен 0°, 90°, 180°, 270°-қа тұрып, қайтуы керек: 0 → 90 → 180 → 270 → 180 → 90 → 0.\n\n1. Тікелей келуді іске қосып, қатенің **шашырауын** тап — бұл саңылау.\n2. Әрқашан төменнен кел: алдымен p − 20°, сосын p.\n3. Шашырау неге жоғалғанын түсіндір.\n\nКритерий: екі үстелде шашырау ≤ 1,5°.',
            'A table on a gear with backlash must stop at 0°, 90°, 180°, 270° in turn and come back: 0 → 90 → 180 → 270 → 180 → 90 → 0.\n\n1. Run the direct approach and find the error **spread** — it is the backlash.\n2. Always approach from below: first p − 20°, then p.\n3. Explain why the spread disappeared.\n\nCriterion: spread ≤ 1.5° on two tables.',
          ),
        ),
        lab({
          id: 'turntable',
          mode: 'project',
          title: L('Поворотный стол', 'Айналмалы үстел', 'The turntable'),
          task: L('Сначала измерь люфт прямым подходом, потом исправь программу и объясни результат. Проверь на обоих столах.', 'Алдымен саңылауды тікелей келумен өлше, сосын бағдарламаны түзетіп, нәтижені түсіндір. Екі үстелде де тексер.', 'First measure the backlash with the direct approach, then fix the program and explain. Check on both tables.'),
          scene: stand({ positions: [0, 90, 180, -90], duration: 12 }),
          variants: [{ backlash: 6 }, { backlash: 10 }],
          variantLabels: [L('Стол 1', '1-үстел', 'Table 1'), L('Стол 2', '2-үстел', 'Table 2')],
          program: { lang: 'python', start: tableProgram(false) },
          answers: [numAnswer('gap', L('Люфт (разброс при прямом подходе)', 'Саңылау (тікелей келгендегі шашырау)', 'Backlash (spread with direct approach)'), DEG)],
          checks: [
            metric('targetsHit', { eq: 4, fail: L('Стол встал не на все четыре позиции.', 'Үстел төрт позицияның бәріне тұрмады.', 'The table did not reach all four positions.') }),
            metric('twoWay', { eq: true, fail: L('Стол должен пройти позиции туда и обратно.', 'Үстел позицияларды ары-бері жүруі керек.', 'The table must go there and back.') }),
            metric('spread', { max: 1.5, fail: L('Ошибка скачет больше чем на 1,5°.', 'Қате 1,5°-тан артық секіреді.', 'The error jumps more than 1.5°.') }),
            answerIs('gap', 'backlash', { tol: 1.5 }),
            explainCheck(12),
            noError(),
          ],
          explain: {
            prompt: L('Почему при подходе с одной стороны разброс исчез, а при прямом подходе он равен люфту?', 'Неге бір жақтан келгенде шашырау жоғалды, ал тікелей келгенде ол саңылауға тең?', 'Why does one-sided approach remove the spread, while the direct approach gives a spread equal to the backlash?'),
            rubric: [L('Зазор между зубьями выбирается в сторону движения', 'Тістер арасындағы саңылау қозғалыс жағына таңдалады', 'The tooth gap is taken up in the direction of motion'), L('С одной стороны зазор всегда одинаков', 'Бір жақтан саңылау әрқашан бірдей', 'From one side the gap is always the same'), L('С двух сторон ошибка меняет знак', 'Екі жақтан қате таңбасын өзгертеді', 'From two sides the error flips sign')],
          },
          hints: [
            L('Разброс прямого подхода — в строке «Разброс ошибки стола».', 'Тікелей келу шашырауы — «Үстел қатесінің шашырауы» жолында.', 'The direct-approach spread is in “Spread of the table error”.'),
            L('В go(p) сначала поезжай на p − 20.', 'go(p)-да алдымен p − 20-ға бар.', 'In go(p) first drive to p − 20.'),
            L('Измерь люфт на каждом столе — он разный.', 'Әр үстелде саңылауды өлше — ол әртүрлі.', 'Measure the backlash on each table — it differs.'),
          ],
          reference: { config: { program: tableProgram(true) }, answers: { gap: truth('backlash') }, explain: 'Зазор между зубьями всегда выбирается в сторону движения. Если подходить снизу, зазор каждый раз выбран одинаково и ошибка повторяется. При подходе с двух сторон ошибка меняет знак, разброс равен люфту.' },
          wrong: { config: { program: tableProgram(false) }, answers: { gap: truth('backlash') }, explain: 'Стол крутится туда и обратно, позиции заданы верно, программа работает без ошибок и всё правильно.', why: L('Прямой подход с двух сторон: разброс равен люфту.', 'Екі жақтан тікелей келу: шашырау саңылауға тең.', 'Direct approach from both sides: the spread equals the backlash.') },
          skill: 'gears',
        }),
        choice(
          'reflect',
          L('Где ещё важно подходить к точке с одной стороны?', 'Нүктеге бір жақтан келу тағы қайда маңызды?', 'Where else does one-sided approach matter?'),
          [L('в станке и 3D-принтере', 'станок пен 3D-принтерде', 'in a machine tool and a 3D printer'), L('в фонарике', 'шамда', 'in a torch'), L('в будильнике со звонком', 'қоңыраулы оятқышта', 'in an alarm clock bell')],
          0,
          L('Там, где позиция важнее скорости и есть передачи с зазором.', 'Позиция жылдамдықтан маңызды және саңылаулы берілістер бар жерде.', 'Where position matters more than speed and gears have play.'),
          'gears',
        ),
      ],
    },
  ],
}
