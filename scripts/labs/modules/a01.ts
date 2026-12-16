/** A01 "Uno measurement lab" — the adc scene (10-bit ADC, reference, divider, noise, saturation, floating input). */

import { L, type L3, type ModuleSrc, answerIs, choice, explainCheck, lab, metric, numAnswer, numberQuiz, order, theory } from '../lib'

const adc = (extra: Record<string, unknown> = {}) => ({ kind: 'adc', ...extra })
const prog = (start: string) => ({ lang: 'arduino' as const, start })
const cfg = (program: string, more: Record<string, unknown> = {}) => ({ config: { program }, ...more })
const bad = (program: string, why: L3, more: Record<string, unknown> = {}) => ({ config: { program }, why, ...more })
const n = (key: string, label: L3, unit = '') => numAnswer(key, label, unit)

/** A sketch printing one value per pass. */
const sketch = (head: string, body: string, pause = 250) => `${head}void setup() {
  Serial.begin(9600);
}

void loop() {
${body}
  delay(${pause});
}
`
const RAW_A1 = sketch('', `  int code = analogRead(A1);
  Serial.println(code);`)
const RAW_A0 = sketch('', `  int code = analogRead(A0);
  Serial.println(code);`)
const conv = (expr: string, digits = 3, pause = 250) => sketch('', `  int code = analogRead(A0);
  float v = ${expr};
  Serial.println(v, ${digits});`, pause)
const IDEAL = conv('code * 5.0 / 1024.0')
const ESP_SCALE = conv('code * 3.3 / 4095.0')
const INT_DIV = conv('code * 5 / 1024')
const MID = conv('(code + 0.5) * 5.0 / 1024.0', 4, 100)
const FLOOR4 = conv('code * 5.0 / 1024.0', 4, 100)
const vrefSketch = (vrefLine: string) => sketch('const float REF = 2.048;  // precision reference on A1, V\n\n', `  float vref = ${vrefLine};
  int code = analogRead(A0);
  float v = (code + 0.5) * vref / 1024.0;
  Serial.println(v, 3);`)
const VREF_FIXED = vrefSketch('5.0')
const VREF_MEASURED = vrefSketch('REF * 1024.0 / analogRead(A1)')
const VREF_48 = vrefSketch('4.8')
const divSketch = (k: string) => sketch(`const float K = ${k};  // divider factor: Vin = V_A0 * K\n\n`, `  int code = analogRead(A0);
  float v = (code + 0.5) * 5.0 / 1024.0 * K;
  Serial.println(v, 2);`)
const calSketch = (formula: string) => sketch('const float V1 = 1.000;  // reference on A1, V\nconst float V2 = 4.000;  // reference on A2, V\n\n', `  int c1 = analogRead(A1);
  int c2 = analogRead(A2);
  int code = analogRead(A0);
  float v = ${formula};
  Serial.println(v, 3);`)
const CAL_IDEAL = calSketch('(code + 0.5) * 5.0 / 1024.0')
const CAL_TWO = calSketch('V1 + (code - c1) * (V2 - V1) / (c2 - c1)')
const CAL_ONE = calSketch('(code + 0.5) * 5.0 / 1024.0 + (V1 - (c1 + 0.5) * 5.0 / 1024.0)')
const overSketch = (limit: string) => sketch('', `  int code = analogRead(A0);
  if (code >= ${limit}) {
    Serial.println("OVER");
  } else {
    float v = (code + 0.5) * 5.0 / 1024.0;
    Serial.println(v, 3);
  }`)
const NO_OVER = conv('(code + 0.5) * 5.0 / 1024.0')
const OVER_1023 = overSketch('1023')
const OVER_1000 = overSketch('1000')
const OVER_1024 = overSketch('1024')
const ncSketch = (limit: number) => sketch('', `  int lo = 1023;
  int hi = 0;
  long sum = 0;
  for (int i = 0; i < 4; i++) {
    int c = analogRead(A0);
    sum += c;
    if (c < lo) lo = c;
    if (c > hi) hi = c;
  }
  if (hi - lo > ${limit}) {
    Serial.println("NC");
  } else {
    float v = (sum / 4.0 + 0.5) * 5.0 / 1024.0;
    Serial.println(v, 3);
  }`)
const NO_NC = sketch('', `  long sum = 0;
  for (int i = 0; i < 4; i++) {
    sum += analogRead(A0);
  }
  float v = (sum / 4.0 + 0.5) * 5.0 / 1024.0;
  Serial.println(v, 3);`)
const avgSketch = (count: number) => sketch(`const int N = ${count};\n\n`, `  long sum = 0;
  for (int i = 0; i < N; i++) {
    sum += analogRead(A0);
  }
  float v = (sum / (float)N + 0.5) * 5.0 / 1024.0;
  Serial.println(v, 3);`)
const devSketch = (gain: string) => sketch(`const float GAIN = ${gain};  // correction after the deviation graph\n\n`, `  long sum = 0;
  for (int i = 0; i < 8; i++) {
    sum += analogRead(A0);
  }
  float v = (sum / 8.0 + 0.5) * 5.0 / 1024.0 * GAIN;
  Serial.println(v, 3);`)
/** The project voltmeter: divider ×3, two-point calibration, averaging, saturation and NC flags. */
const meter = (o: { cal: boolean; avg: number; over: boolean; nc: boolean }) => `const float K = 3.0;     // divider 20k : 10k
const float V1 = 1.000;  // reference on A1, V
const float V2 = 4.000;  // reference on A2, V
const int N = ${o.avg};

void setup() {
  Serial.begin(9600);
}

void loop() {
  int c1 = analogRead(A1);
  int c2 = analogRead(A2);
  int lo = 1023;
  int hi = 0;
  long sum = 0;
  for (int i = 0; i < N; i++) {
    int c = analogRead(A0);
    sum += c;
    if (c < lo) lo = c;
    if (c > hi) hi = c;
  }
  float code = sum / (float)N;
${o.nc ? '  if (hi - lo > 40) {\n    Serial.println("NC");\n  } else ' : '  '}${o.over ? 'if (hi >= 1023) {\n    Serial.println("OVER");\n  } else {' : '{'}
    float va = ${o.cal ? 'V1 + (code - c1) * (V2 - V1) / (c2 - c1)' : '(code + 0.5) * 5.0 / 1024.0'};
    Serial.println(va * K, 2);
  }
  delay(250);
}
`
const METER_START = meter({ cal: false, avg: 1, over: false, nc: false })
const METER_OK = meter({ cal: true, avg: 8, over: true, nc: true })
const METER_ALT = meter({ cal: true, avg: 16, over: true, nc: true })
const METER_NO_CAL = meter({ cal: false, avg: 8, over: true, nc: true })
const METER_NO_OVER = meter({ cal: true, avg: 8, over: false, nc: true })

const PASSPORT = L(
  'Arduino Uno R3: микроконтроллер ATmega328P, питание 5 В, аналоговые входы **A0–A5**. Встроенный АЦП — **10 бит**: он переводит напряжение 0…Vref в целый код 0…1023. В модели стенда\n\ncode = floor(V · 1024 / Vref), при V ≥ Vref код равен 1023.\n\nОпора по умолчанию — питание платы, в идеале 5,0 В.',
  'Arduino Uno R3: ATmega328P микроконтроллері, қорек 5 В, аналогтық кірістер **A0–A5**. Кірістірілген АЦТ — **10 бит**: ол 0…Vref кернеуін 0…1023 бүтін кодқа аударады. Стенд моделінде\n\ncode = floor(V · 1024 / Vref), V ≥ Vref болса, код 1023-ке тең.\n\nӘдепкі тірек — плата қорегі, идеалда 5,0 В.',
  'Arduino Uno R3: an ATmega328P microcontroller, 5 V supply, analog inputs **A0–A5**. The built-in ADC is **10-bit**: it turns a voltage 0…Vref into an integer code 0…1023. In the bench model\n\ncode = floor(V · 1024 / Vref); at V ≥ Vref the code is 1023.\n\nThe default reference is the board supply, ideally 5.0 V.',
)

export const A01: ModuleSrc = {
  code: 'A01',
  family: 'arduino',
  track: 'ard-lab-a01',
  icon: 'Gauge',
  color: 'var(--blk-sensors)',
  title: L('Измерительная лаборатория Uno', 'Uno өлшеу зертханасы', 'Uno measurement lab'),
  description: L(
    'АЦП Arduino Uno на виртуальном стенде: паспорт платы, опорное напряжение, ступень АЦП, делитель, восстановление напряжения, погрешность округления, калибровка по двум точкам, насыщение, плавающий вход, серия отсчётов, график отклонений и проект «Виртуальный вольтметр».',
    'Виртуалды стендтегі Arduino Uno АЦТ-і: плата паспорты, тірек кернеуі, АЦТ сатысы, бөлгіш, кернеуді қалпына келтіру, дөңгелектеу қателігі, екі нүктелі калибрлеу, қанығу, қалқымалы кіріс, есептер сериясы, ауытқулар графигі және «Виртуалды вольтметр» жобасы.',
    'The Arduino Uno ADC on a virtual bench: the board passport, the reference voltage, the ADC step, a divider, recovering the voltage, rounding error, two-point calibration, saturation, a floating input, a series of readings, a deviation graph and the “Virtual voltmeter” project.',
  ),
  prerequisites: [],
  after: ['arduino'],
  route: L('Arduino: измерения и управление', 'Arduino: өлшеу және басқару', 'Arduino: measurement and control'),
  units: [L('Наблюдаем и строим модель', 'Бақылаймыз және модель құрамыз', 'Observe and model'), L('Собираем и программируем', 'Жинаймыз және бағдарламалаймыз', 'Build and program'), L('Испытываем и защищаем проект', 'Сынаймыз және жобаны қорғаймыз', 'Test and defend the project')],
  sim: 'adc: скетч Arduino Uno (C++-подмножество) читает A0; модель АЦП 10 бит code = floor(V·1024/Vref) с ограничением 0…1023, ошибки усиления и смещения в кодах, детерминированный шум ±N кодов, делитель Vin/V_A0, точные опоры на A1/A2, плавающий вход (скачки на сотни кодов); каждая напечатанная строка сравнивается с истинным напряжением в момент последнего чтения A0; флаги OVER и NC',
  project: { pass: 'Вольтметр через делитель 1:3 с калибровкой по двум опорам и усреднением: ошибка ≤ 0,05 В на трёх неизвестных напряжениях, OVER при насыщении, NC при обрыве — на трёх стендах с разной опорой и ошибкой АЦП', catch: 'Без калибровки ошибка 0,2–0,3 В; без проверки кода 1023 вольтметр показывает 14,99 В для 17 В; формула со шкалой ESP32 занижает показания в 6 раз' },
  lessons: [
    // 1
    {
      title: L('Паспорт Uno R3', 'Uno R3 паспорты', 'The Uno R3 passport'),
      goal: L('Найти по паспорту, какой вход подключён и сколько кодов даёт АЦП, и вывести код для 2,5 В.', 'Паспорт бойынша қай кіріс қосылғанын және АЦТ неше код беретінін табу, 2,5 В үшін кодты шығару.', 'Use the passport to find which input is wired and how many codes the ADC gives, and print the code for 2.5 V.'),
      summary: L('10 бит — 1024 кода, от 0 до 1023. При опоре 5 В напряжение 2,5 В даёт код 512 — середину шкалы.', '10 бит — 1024 код, 0-ден 1023-ке дейін. 5 В тірекпен 2,5 В кернеу 512 код береді — шкаланың ортасы.', '10 bits means 1024 codes, from 0 to 1023. With a 5 V reference, 2.5 V gives code 512 — the middle of the scale.'),
      minutes: 12,
      practice: 15,
      skills: ['microcontrollers', 'electricity'],
      kit: false,
      steps: [
        theory('passport', L('Паспорт платы', 'Плата паспорты', 'The board passport'), PASSPORT),
        lab({
          id: 'code',
          title: L('Код середины шкалы', 'Шкала ортасының коды', 'The mid-scale code'),
          task: L('Источник 2,5 В подключён к A0. Стартовый скетч читает другой вход. Исправь вход, запусти и запиши код и наибольший возможный код.', '2,5 В көзі A0-ге қосылған. Бастапқы скетч басқа кірісті оқиды. Кірісті түзет, іске қос және кодты әрі ең үлкен мүмкін кодты жаз.', 'A 2.5 V source is wired to A0. The starting sketch reads another input. Fix the input, run it and write down the code and the largest possible code.'),
          scene: adc({ vin: [2.5, 2.5, 2.5, 2.5] }),
          program: prog(RAW_A1),
          answers: [n('code', L('Код при 2,5 В', '2,5 В кезіндегі код', 'Code at 2.5 V')), n('codeMax', L('Наибольший код', 'Ең үлкен код', 'Largest code'))],
          predict: { label: L('Какой код покажет вход A0 при 2,5 В?', '2,5 В кезінде A0 кірісі қандай код көрсетеді?', 'What code will A0 show at 2.5 V?'), unit: '', compare: 'code' },
          checks: [metric('lastNum', { eq: 512, fail: L('В мониторе не код 512: читается не тот вход.', 'Мониторда 512 коды емес: басқа кіріс оқылады.', 'The monitor does not show 512: the wrong input is read.') }), answerIs('code', 'code'), answerIs('codeMax', 'codeMax')],
          hints: [
            L('В мониторе маленькие случайные числа: вход A1 ни к чему не подключён.', 'Мониторда кішкентай кездейсоқ сандар: A1 кірісі ешнәрсеге қосылмаған.', 'The monitor shows small random numbers: A1 is not connected to anything.'),
            L('Источник на A0 — замени A1 на A0.', 'Көз A0-де — A1-ді A0-ге ауыстыр.', 'The source is on A0 — replace A1 with A0.'),
            L('2,5 × 1024 / 5 = 512; наибольший код 2¹⁰ − 1 = 1023.', '2,5 × 1024 / 5 = 512; ең үлкен код 2¹⁰ − 1 = 1023.', '2.5 × 1024 / 5 = 512; the largest code is 2¹⁰ − 1 = 1023.'),
          ],
          reference: cfg(RAW_A0, { answers: { code: 512, codeMax: 1023 } }),
          wrong: bad(RAW_A0, L('Наибольший код не 1024: коды идут от 0 до 1023.', 'Ең үлкен код 1024 емес: кодтар 0-ден 1023-ке дейін.', 'The largest code is not 1024: codes run from 0 to 1023.'), { answers: { code: 512, codeMax: 1024 } }),
          wrongs: [bad(RAW_A1, L('Читается A1 — к нему ничего не подключено.', 'A1 оқылады — оған ештеңе қосылмаған.', 'A1 is read — nothing is wired to it.'), { answers: { code: 512, codeMax: 1023 } })],
          skill: 'microcontrollers',
        }),
        numberQuiz('bits', L('Сколько разных кодов даёт 12-битный АЦП?', '12-биттік АЦТ неше түрлі код береді?', 'How many different codes does a 12-bit ADC give?'), 4096, 0, undefined, L('2¹² = 4096 кодов: от 0 до 4095. Такой АЦП стоит в ESP32 — поэтому его шкалу нельзя переносить на Uno.', '2¹² = 4096 код: 0-ден 4095-ке дейін. Мұндай АЦТ ESP32-де — сондықтан оның шкаласын Uno-ға көшіруге болмайды.', '2¹² = 4096 codes: from 0 to 4095. The ESP32 has such an ADC — so its scale must not be carried over to the Uno.'), 'microcontrollers'),
      ],
    },
    // 2
    {
      title: L('Опорное напряжение', 'Тірек кернеуі', 'The reference voltage'),
      goal: L('Измерить два напряжения с ошибкой ≤ 0,02 В на платах с опорой 5,0 и 4,8 В, вычисляя опору по точному источнику 2,048 В.', '2,048 В дәл көз бойынша тіректі есептеп, 5,0 және 4,8 В тірегі бар платаларда екі кернеуді ≤ 0,02 В қатемен өлшеу.', 'Measure two voltages within 0.02 V on boards with a 5.0 V and a 4.8 V reference, computing the reference from a precise 2.048 V source.'),
      summary: L('Код — это доля опоры. От USB опора бывает 4,8 В, и формула с 5,0 завышает результат на 4 %. Точный источник известного напряжения позволяет вычислить настоящую опору: Vref = 2,048 · 1024 / код(A1).', 'Код — тіректің үлесі. USB-ден тірек 4,8 В болуы мүмкін, ал 5,0 бар формула нәтижені 4 %-ға асырады. Белгілі кернеудің дәл көзі нағыз тіректі есептеуге мүмкіндік береді: Vref = 2,048 · 1024 / код(A1).', 'A code is a fraction of the reference. From USB the reference may be 4.8 V, and a formula with 5.0 overstates by 4%. A precise source of known voltage lets you compute the real reference: Vref = 2.048 · 1024 / code(A1).'),
      minutes: 12,
      practice: 16,
      skills: ['microcontrollers', 'electricity'],
      steps: [
        lab({
          id: 'vref',
          title: L('Плата от USB', 'USB-ден қоректенетін плата', 'A board on USB'),
          task: L('На A1 стоит точный источник 2,048 В. Сделай так, чтобы опора вычислялась по нему, — тогда скетч будет верен и при 5,0 В, и при 4,8 В.', 'A1-де 2,048 В дәл көз тұр. Тірек сол бойынша есептелетіндей ет — сонда скетч 5,0 В-та да, 4,8 В-та да дұрыс болады.', 'A precise 2.048 V source sits on A1. Make the reference computed from it — then the sketch is right at 5.0 V and at 4.8 V.'),
          scene: adc({ vin: [1.3, 3.6], hold: 1.5, refs: { 15: 2.048 } }),
          variants: [{ vref: 4.8 }, { vref: 5.0, vin: [0.8, 4.1] }],
          variantLabels: [L('USB, 4,8 В', 'USB, 4,8 В', 'USB, 4.8 V'), L('Блок питания, 5,0 В', 'Қорек блогы, 5,0 В', 'Power supply, 5.0 V')],
          program: prog(VREF_FIXED),
          predict: { label: L('Какую наибольшую ошибку даст опора 5,0 при настоящих 4,8 В, В?', 'Нағыз 4,8 В кезінде 5,0 тірегі қандай ең үлкен қате береді, В?', 'What largest error will a 5.0 reference give when the real one is 4.8 V, V?'), unit: 'V', compare: 'maxErr' },
          checks: [metric('maxErr', { max: 0.02, fail: L('Показания расходятся с напряжением больше чем на 0,02 В.', 'Көрсеткіштер кернеуден 0,02 В-тан көп ауытқиды.', 'The readings differ from the voltage by more than 0.02 V.') })],
          hints: [
            L('На первом стенде показания завышены на 4 %: 3,6 В читается как 3,75 В.', 'Бірінші стендте көрсеткіштер 4 %-ға асырылған: 3,6 В 3,75 В болып оқылады.', 'On the first bench readings are 4% high: 3.6 V reads as 3.75 V.'),
            L('Если опора неизвестна, её можно найти по входу с известным напряжением: код(A1) = 2,048 · 1024 / Vref.', 'Тірек белгісіз болса, оны белгілі кернеуі бар кіріс арқылы табуға болады: код(A1) = 2,048 · 1024 / Vref.', 'If the reference is unknown, find it from an input of known voltage: code(A1) = 2.048 · 1024 / Vref.'),
            L('float vref = REF * 1024.0 / analogRead(A1);', 'float vref = REF * 1024.0 / analogRead(A1);', 'float vref = REF * 1024.0 / analogRead(A1);'),
          ],
          reference: cfg(VREF_MEASURED),
          wrong: bad(VREF_FIXED, L('Опора 5,0 записана жёстко, а от USB она 4,8 В.', '5,0 тірегі қатаң жазылған, ал USB-ден ол 4,8 В.', 'The 5.0 reference is hard-coded, but from USB it is 4.8 V.')),
          wrongs: [bad(VREF_48, L('4,8 подходит только первой плате: от блока питания опора 5,0 В.', '4,8 тек бірінші платаға сай: қорек блогынан тірек 5,0 В.', '4.8 fits only the first board: from the power supply the reference is 5.0 V.'))],
          skill: 'electricity',
        }),
        numberQuiz('vref-code', L('Опора 4,8 В. Какой код даст источник 2,048 В?', 'Тірек 4,8 В. 2,048 В көзі қандай код береді?', 'The reference is 4.8 V. What code will a 2.048 V source give?'), 436, 1, undefined, L('floor(2,048 · 1024 / 4,8) = floor(436,9) = 436. При опоре 5,0 было бы 419.', 'floor(2,048 · 1024 / 4,8) = floor(436,9) = 436. 5,0 тірегінде 419 болар еді.', 'floor(2.048 · 1024 / 4.8) = floor(436.9) = 436. With a 5.0 reference it would be 419.'), 'electricity'),
        choice('vref-why', L('Почему опора от USB может быть 4,8 В вместо 5,0?', 'Неге USB-ден тірек 5,0 орнына 4,8 В болуы мүмкін?', 'Why can the reference from USB be 4.8 V instead of 5.0?'), [
          L('Напряжение USB падает на кабеле и защитном диоде', 'USB кернеуі кабельде және қорғаныс диодында түседі', 'USB voltage drops along the cable and the protection diode'),
          L('АЦП работает только до 4,8 В', 'АЦТ тек 4,8 В-қа дейін жұмыс істейді', 'The ADC only works up to 4.8 V'),
          L('Так задаёт скетч', 'Скетч солай береді', 'The sketch sets it'),
        ], 0, L('Опора по умолчанию — питание платы. Всё, что «съедает» кабель, уменьшает опору — а с ней и шкалу.', 'Әдепкі тірек — плата қорегі. Кабель «жеген» нәрсенің бәрі тіректі — онымен бірге шкаланы да — азайтады.', 'The default reference is the board supply. Whatever the cable “eats” lowers the reference — and the scale with it.'), 'electricity'),
      ],
    },
    // 3
    {
      title: L('Ступень АЦП', 'АЦТ сатысы', 'The ADC step'),
      goal: L('На медленно растущем напряжении увидеть ступени кода и вычислить цену одной ступени в милливольтах.', 'Баяу өсетін кернеуде код сатыларын көру және бір сатының бағасын милливольтпен есептеу.', 'See the code steps on a slowly rising voltage and compute the value of one step in millivolts.'),
      summary: L('Ступень (цена младшего разряда) = 5 В / 1024 ≈ 4,88 мВ. Изменение напряжения меньше ступени код может не заметить.', 'Саты (кіші разряд бағасы) = 5 В / 1024 ≈ 4,88 мВ. Сатыдан кіші кернеу өзгерісін код байқамауы мүмкін.', 'The step (one least significant bit) = 5 V / 1024 ≈ 4.88 mV. A change smaller than a step may go unnoticed by the code.'),
      minutes: 11,
      practice: 15,
      skills: ['microcontrollers', 'electricity'],
      steps: [
        lab({
          id: 'step',
          mode: 'experiment',
          title: L('Лестница кодов', 'Кодтар сатысы', 'A staircase of codes'),
          task: L('Напряжение на A0 медленно растёт от 1,000 до 1,050 В за 5 с. Запусти скетч, посмотри, сколько разных кодов он напечатал, и запиши цену ступени в мВ.', 'A0-дегі кернеу 5 с ішінде 1,000-ден 1,050 В-қа дейін баяу өседі. Скетчті іске қосып, ол неше түрлі код басқанын қара және сатының бағасын мВ-пен жаз.', 'The voltage on A0 rises slowly from 1.000 to 1.050 V over 5 s. Run the sketch, see how many different codes it printed and write down the value of a step in mV.'),
          scene: adc({ ramp: [1.0, 1.05], duration: 5 }),
          program: prog(RAW_A0),
          answers: [n('stepMv', L('Цена ступени', 'Сатының бағасы', 'Value of a step'), 'mV')],
          predict: { label: L('Сколько разных кодов будет на 50 мВ подъёма?', '50 мВ көтерілуде неше түрлі код болады?', 'How many different codes will there be over a 50 mV rise?'), unit: '', compare: 'distinct' },
          checks: [answerIs('stepMv', 'stepMv', { tol: 0.006 })],
          hints: [
            L('Посчитай разные коды в мониторе: их около 11 на 50 мВ.', 'Мониторда түрлі кодтарды сана: 50 мВ-қа шамамен 11.', 'Count the different codes in the monitor: about 11 over 50 mV.'),
            L('Вся шкала 5 В делится на 1024 ступени.', 'Бүкіл 5 В шкала 1024 сатыға бөлінеді.', 'The whole 5 V scale is divided into 1024 steps.'),
            L('5000 мВ / 1024 = 4,88 мВ.', '5000 мВ / 1024 = 4,88 мВ.', '5000 mV / 1024 = 4.88 mV.'),
          ],
          reference: cfg(RAW_A0, { answers: { stepMv: 4.88 } }),
          wrong: bad(RAW_A0, L('5 мВ — это 5 В / 1000, а ступеней 1024.', '5 мВ — бұл 5 В / 1000, ал сатылар саны 1024.', '5 mV is 5 V / 1000, but there are 1024 steps.'), { answers: { stepMv: 5 } }),
          wrongs: [bad(RAW_A0, L('4,89 мВ — это 5 В / 1023.', '4,89 мВ — бұл 5 В / 1023.', '4.89 mV is 5 V / 1023.'), { answers: { stepMv: 4.89 } })],
          skill: 'electricity',
        }),
        numberQuiz('code-of', L('Какой код даст 1,000 В при опоре 5 В?', '5 В тірекпен 1,000 В қандай код береді?', 'What code does 1.000 V give with a 5 V reference?'), 204, 0, undefined, L('floor(1 · 1024 / 5) = floor(204,8) = 204.', 'floor(1 · 1024 / 5) = floor(204,8) = 204.', 'floor(1 · 1024 / 5) = floor(204.8) = 204.'), 'electricity'),
        choice('small', L('Датчик меняет напряжение на 2 мВ. Что увидит Uno?', 'Датчик кернеуді 2 мВ-қа өзгертеді. Uno не көреді?', 'A sensor changes its voltage by 2 mV. What will the Uno see?'), [
          L('Иногда ничего, иногда одну ступень — изменение меньше ступени', 'Кейде ештеңе, кейде бір саты — өзгеріс сатыдан кіші', 'Sometimes nothing, sometimes one step — the change is smaller than a step'),
          L('Ровно 2 мВ', 'Дәл 2 мВ', 'Exactly 2 mV'),
          L('Ошибку АЦП', 'АЦТ қатесін', 'An ADC error'),
        ], 0, L('Код меняется только при пересечении границы ступени. Для мелких сигналов нужен усилитель или более точный АЦП.', 'Код тек саты шекарасын кесіп өткенде өзгереді. Ұсақ сигналдарға күшейткіш немесе дәлірек АЦТ керек.', 'The code changes only when a step boundary is crossed. Small signals need an amplifier or a finer ADC.'), 'electricity'),
      ],
    },
    // 4
    {
      title: L('Делитель напряжения', 'Кернеу бөлгіш', 'A voltage divider'),
      goal: L('Измерить батарею 7–12 В через делитель 20 кОм : 10 кОм с ошибкой ≤ 0,05 В.', '7–12 В батареяны 20 кОм : 10 кОм бөлгіш арқылы ≤ 0,05 В қатемен өлшеу.', 'Measure a 7–12 V battery through a 20 kΩ : 10 kΩ divider within 0.05 V.'),
      summary: L('Делитель R1 = 20 кОм, R2 = 10 кОм даёт на A0 треть входа: V_A0 = Vin · R2 / (R1 + R2). Скетч умножает напряжение на A0 на K = 3. Предел измерения — 15 В.', 'R1 = 20 кОм, R2 = 10 кОм бөлгіші A0-ге кірістің үштен бірін береді: V_A0 = Vin · R2 / (R1 + R2). Скетч A0-дегі кернеуді K = 3-ке көбейтеді. Өлшеу шегі — 15 В.', 'A divider R1 = 20 kΩ, R2 = 10 kΩ gives A0 a third of the input: V_A0 = Vin · R2 / (R1 + R2). The sketch multiplies the A0 voltage by K = 3. The measurement limit is 15 V.'),
      minutes: 12,
      practice: 16,
      skills: ['electricity', 'microcontrollers'],
      steps: [
        theory('why-divider', L('Зачем делитель', 'Бөлгіш не үшін', 'Why a divider'), L(
          'На вход Uno нельзя подавать больше 5 В. Батарея робота — 7–12 В. Два резистора делят напряжение:\n\n| R1 | R2 | V_A0 при 12 В |\n|---|---|---|\n| 20 кОм | 10 кОм | 12 · 10 / 30 = 4 В |\n\nОбратно: Vin = V_A0 · (R1 + R2) / R2 = V_A0 · 3.',
          'Uno кірісіне 5 В-тан көп беруге болмайды. Робот батареясы — 7–12 В. Екі резистор кернеуді бөледі:\n\n| R1 | R2 | 12 В кезіндегі V_A0 |\n|---|---|---|\n| 20 кОм | 10 кОм | 12 · 10 / 30 = 4 В |\n\nКері: Vin = V_A0 · (R1 + R2) / R2 = V_A0 · 3.',
          'An Uno input must not get more than 5 V. The robot battery is 7–12 V. Two resistors divide the voltage:\n\n| R1 | R2 | V_A0 at 12 V |\n|---|---|---|\n| 20 kΩ | 10 kΩ | 12 · 10 / 30 = 4 V |\n\nBack: Vin = V_A0 · (R1 + R2) / R2 = V_A0 · 3.',
        )),
        lab({
          id: 'divider',
          title: L('Батарея робота', 'Робот батареясы', 'The robot battery'),
          task: L('Скетч показывает напряжение на A0, а нужно напряжение батареи. Поправь коэффициент K и проверь на двух батареях.', 'Скетч A0-дегі кернеуді көрсетеді, ал батарея кернеуі керек. K коэффициентін түзет және екі батареяда тексер.', 'The sketch shows the voltage at A0, but the battery voltage is needed. Fix the factor K and check on two batteries.'),
          scene: adc({ div: 3 }),
          variants: [{ vin: [12, 9.6, 7.4] }, { vin: [8.1, 11.2, 10.5] }],
          variantLabels: [L('Батарея 1', '1-батарея', 'Battery 1'), L('Батарея 2', '2-батарея', 'Battery 2')],
          program: prog(divSketch('1.0')),
          predict: { label: L('Что покажет стартовый скетч для 12 В, В?', 'Бастапқы скетч 12 В үшін не көрсетеді, В?', 'What will the starting sketch show for 12 V, V?'), unit: 'V', compare: 'firstNum' },
          checks: [metric('maxErr', { max: 0.05 })],
          hints: [
            L('12 В превратились в 4 В — в три раза меньше.', '12 В 4 В-қа айналды — үш есе аз.', '12 V became 4 V — three times less.'),
            L('Vin = V_A0 · (R1 + R2) / R2.', 'Vin = V_A0 · (R1 + R2) / R2.', 'Vin = V_A0 · (R1 + R2) / R2.'),
            L('const float K = 3.0;', 'const float K = 3.0;', 'const float K = 3.0;'),
          ],
          reference: cfg(divSketch('3.0')),
          wrong: bad(divSketch('1.0'), L('K = 1: показано напряжение на A0, а не батареи.', 'K = 1: батареяның емес, A0-дегі кернеу көрсетілген.', 'K = 1: the A0 voltage is shown, not the battery’s.')),
          wrongs: [bad(divSketch('2.0'), L('K = 2 — это R1 / R2, а нужно (R1 + R2) / R2 = 3.', 'K = 2 — бұл R1 / R2, ал (R1 + R2) / R2 = 3 керек.', 'K = 2 is R1 / R2, but (R1 + R2) / R2 = 3 is needed.'))],
          skill: 'electricity',
        }),
        numberQuiz('div-max', L('Какое наибольшее напряжение батареи измерит этот делитель (опора 5 В), В?', 'Бұл бөлгіш (тірек 5 В) батареяның қандай ең үлкен кернеуін өлшейді, В?', 'What is the largest battery voltage this divider (5 V reference) can measure, V?'), 15, 0.05, L('В', 'В', 'V'), L('5 В на A0 × 3 = 15 В. Выше — код 1023, насыщение.', 'A0-де 5 В × 3 = 15 В. Жоғары — 1023 коды, қанығу.', '5 V at A0 × 3 = 15 V. Above it — code 1023, saturation.'), 'electricity'),
      ],
    },
    // 5
    {
      title: L('Восстановление напряжения', 'Кернеуді қалпына келтіру', 'Recovering the voltage'),
      goal: L('Воспроизвести ошибку «в формулу Uno попала шкала ESP32», найти момент расхождения, исправить один параметр формулы и проверить на новом наборе напряжений.', '«Uno формуласына ESP32 шкаласы түсті» қатесін қайталау, сәйкессіздік сәтін табу, формуланың бір параметрін түзету және жаңа кернеулер жиынында тексеру.', 'Reproduce the mistake “the ESP32 scale got into the Uno formula”, find the divergence, fix one parameter of the formula and check on a new set of voltages.'),
      summary: L('Напряжение = код · Vref / 1024 — с опорой и числом кодов именно этой платы. Шкала ESP32 (3,3 В и 4095) занижает показания Uno в 6,2 раза. Целочисленное деление code * 5 / 1024 отбрасывает дробь.', 'Кернеу = код · Vref / 1024 — дәл осы плата тірегімен және кодтар санымен. ESP32 шкаласы (3,3 В және 4095) Uno көрсеткіштерін 6,2 есе азайтады. code * 5 / 1024 бүтін бөлуі бөлшекті тастайды.', 'Voltage = code · Vref / 1024 — with this board’s reference and number of codes. The ESP32 scale (3.3 V and 4095) understates Uno readings 6.2 times. Integer division code * 5 / 1024 drops the fraction.'),
      minutes: 13,
      practice: 16,
      skills: ['microcontrollers', 'electricity'],
      steps: [
        lab({
          id: 'restore',
          mode: 'experiment',
          title: L('Чужая шкала', 'Бөгде шкала', 'A foreign scale'),
          task: L('Формулу перенесли из проекта на ESP32. Запусти: на 2,5 В найди момент, когда показание расходится с напряжением, исправь один параметр формулы и проверь второй набор напряжений.', 'Формуланы ESP32 жобасынан көшірген. Іске қос: 2,5 В-та көрсеткіш кернеуден ажырайтын сәтті тап, формуланың бір параметрін түзет және екінші кернеулер жиынын тексер.', 'The formula was copied from an ESP32 project. Run it: at 2.5 V find where the reading diverges from the voltage, fix one parameter of the formula and check the second set of voltages.'),
          scene: adc(),
          variants: [{ vin: [2.5, 0.7, 1.9, 3.3] }, { vin: [4.2, 1.15, 2.85, 0.35] }],
          variantLabels: [L('Набор 1', '1-жиын', 'Set 1'), L('Набор 2, новые напряжения', '2-жиын, жаңа кернеулер', 'Set 2, new voltages')],
          program: prog(ESP_SCALE),
          predict: { label: L('Что покажет формула ESP32 для 2,5 В, В?', 'ESP32 формуласы 2,5 В үшін не көрсетеді, В?', 'What will the ESP32 formula show for 2.5 V, V?'), unit: 'V', compare: 'firstNum' },
          checks: [metric('maxErr', { max: 0.006, fail: L('Показания отличаются от напряжения больше чем на ступень.', 'Көрсеткіштер кернеуден бір сатыдан көп ажырайды.', 'Readings differ from the voltage by more than a step.') })],
          hints: [
            L('2,5 В показаны как 0,41 В: формула ждёт коды до 4095 и опору 3,3 В.', '2,5 В 0,41 В болып көрсетілген: формула 4095-ке дейінгі кодтар мен 3,3 В тірегін күтеді.', '2.5 V shows as 0.41 V: the formula expects codes up to 4095 and a 3.3 V reference.'),
            L('Для Uno: опора 5,0 и 1024 кода. Пиши дробными числами, иначе деление целое.', 'Uno үшін: тірек 5,0 және 1024 код. Бөлшек сандармен жаз, әйтпесе бөлу бүтін.', 'For the Uno: a 5.0 reference and 1024 codes. Write fractional numbers, otherwise division is integer.'),
            L('float v = code * 5.0 / 1024.0;', 'float v = code * 5.0 / 1024.0;', 'float v = code * 5.0 / 1024.0;'),
          ],
          reference: cfg(IDEAL),
          wrong: bad(ESP_SCALE, L('Шкала ESP32: 2,5 В показываются как 0,41 В.', 'ESP32 шкаласы: 2,5 В 0,41 В болып көрсетіледі.', 'The ESP32 scale: 2.5 V shows as 0.41 V.')),
          wrongs: [bad(INT_DIV, L('code * 5 / 1024 считается в целых числах: 2,5 В превращаются в 2.', 'code * 5 / 1024 бүтін сандармен есептеледі: 2,5 В 2-ге айналады.', 'code * 5 / 1024 is computed in integers: 2.5 V becomes 2.'))],
          alt: [cfg(conv('(code + 0.5) * 5.0 / 1024.0'))],
          skill: 'microcontrollers',
        }),
        numberQuiz('restore-q', L('Код 300, опора 5 В. Какое напряжение, В (3 знака)?', 'Код 300, тірек 5 В. Кернеу қандай, В (3 таңба)?', 'Code 300, reference 5 V. What voltage, V (3 digits)?'), 1.465, 0.001, L('В', 'В', 'V'), L('300 · 5 / 1024 = 1,465 В.', '300 · 5 / 1024 = 1,465 В.', '300 · 5 / 1024 = 1.465 V.'), 'electricity'),
        choice('int-div', L('Почему code * 5 / 1024 при code = 512 даёт 2, а не 2,5?', 'Неге code = 512 кезінде code * 5 / 1024 2,5 емес, 2 береді?', 'Why does code * 5 / 1024 give 2 and not 2.5 at code = 512?'), [
          L('Все числа целые — деление отбрасывает дробную часть', 'Барлық сандар бүтін — бөлу бөлшек бөлігін тастайды', 'All numbers are integers — division drops the fractional part'),
          L('АЦП ошибся', 'АЦТ қателесті', 'The ADC erred'),
          L('Serial печатает без дробей', 'Serial бөлшексіз басады', 'Serial prints without fractions'),
        ], 0, L('2560 / 1024 = 2 в целых. Достаточно одного дробного числа: 5.0 или 1024.0.', '2560 / 1024 = бүтінде 2. Бір бөлшек сан жеткілікті: 5.0 немесе 1024.0.', '2560 / 1024 = 2 in integers. One fractional number is enough: 5.0 or 1024.0.'), 'microcontrollers'),
      ],
    },
    // 6
    {
      title: L('Погрешность округления', 'Дөңгелектеу қателігі', 'Rounding error'),
      goal: L('Сравнить восстановление по нижней границе ступени и по её середине и добиться максимальной ошибки не больше половины ступени (2,44 мВ).', 'Саты төменгі шекарасы және ортасы бойынша қалпына келтіруді салыстыру және ең үлкен қатені жарты сатыдан (2,44 мВ) аспайтындай ету.', 'Compare recovery by the lower edge of a step and by its middle and get the maximum error down to half a step (2.44 mV).'),
      summary: L('Код k означает «напряжение где-то в ступени от k до k + 1». Формула code · 5 / 1024 берёт нижний край — ошибка до целой ступени 4,88 мВ. Середина (code + 0,5) · 5 / 1024 — ошибка до половины ступени.', 'k коды «кернеу k мен k + 1 сатысының бір жерінде» дегенді білдіреді. code · 5 / 1024 формуласы төменгі шетті алады — қате бүтін сатыға дейін 4,88 мВ. Ортасы (code + 0,5) · 5 / 1024 — қате жарты сатыға дейін.', 'Code k means “the voltage is somewhere in the step from k to k + 1”. The formula code · 5 / 1024 takes the lower edge — an error up to a whole step of 4.88 mV. The middle (code + 0.5) · 5 / 1024 — an error up to half a step.'),
      minutes: 12,
      practice: 16,
      skills: ['electricity', 'microcontrollers'],
      steps: [
        lab({
          id: 'midpoint',
          title: L('Середина ступени', 'Сатының ортасы', 'The middle of a step'),
          task: L('Напряжение плавно растёт от 0,5 до 4,5 В, скетч печатает 4 знака. Измени формулу так, чтобы максимальная ошибка стала ≤ 2,5 мВ.', 'Кернеу 0,5-тен 4,5 В-қа дейін бірқалыпты өседі, скетч 4 таңба басады. Ең үлкен қате ≤ 2,5 мВ болатындай формуланы өзгерт.', 'The voltage rises smoothly from 0.5 to 4.5 V, the sketch prints 4 digits. Change the formula so the maximum error is ≤ 2.5 mV.'),
          scene: adc({ ramp: [0.5, 4.5], duration: 5 }),
          program: prog(FLOOR4),
          predict: { label: L('Какая наибольшая ошибка у формулы по нижнему краю, В?', 'Төменгі шет формуласының ең үлкен қатесі қандай, В?', 'What is the largest error of the lower-edge formula, V?'), unit: 'V', compare: 'maxErr' },
          checks: [metric('maxErr', { max: 0.0025, fail: L('Ошибка больше половины ступени.', 'Қате жарты сатыдан көп.', 'The error is more than half a step.') })],
          hints: [
            L('Все ошибки одного знака: показания всегда ниже настоящего напряжения.', 'Барлық қателер бір таңбалы: көрсеткіштер әрқашан нағыз кернеуден төмен.', 'All errors have one sign: readings are always below the true voltage.'),
            L('Сдвинь результат на половину ступени вверх.', 'Нәтижені жарты сатыға жоғары жылжыт.', 'Shift the result up by half a step.'),
            L('float v = (code + 0.5) * 5.0 / 1024.0;', 'float v = (code + 0.5) * 5.0 / 1024.0;', 'float v = (code + 0.5) * 5.0 / 1024.0;'),
          ],
          reference: cfg(MID),
          wrong: bad(FLOOR4, L('Нижний край ступени: ошибка до 4,7 мВ.', 'Сатының төменгі шеті: қате 4,7 мВ-қа дейін.', 'The lower edge of the step: an error up to 4.7 mV.')),
          wrongs: [bad(conv('(code + 1) * 5.0 / 1024.0', 4, 100), L('+1 сдвигает на целую ступень — теперь все показания выше.', '+1 бүтін сатыға жылжытады — енді барлық көрсеткіш жоғары.', '+1 shifts by a whole step — now every reading is high.'))],
          skill: 'electricity',
        }),
        numberQuiz('half', L('Чему равна половина ступени Uno при опоре 5 В, мВ?', '5 В тірекпен Uno сатысының жартысы неге тең, мВ?', 'What is half of an Uno step with a 5 V reference, mV?'), 2.44, 0.01, L('мВ', 'мВ', 'mV'), L('4,88 / 2 = 2,44 мВ. Лучше точность одного отсчёта не сделать — нужно больше отсчётов или другой АЦП.', '4,88 / 2 = 2,44 мВ. Бір есептің дәлдігін бұдан жақсарту мүмкін емес — көбірек есеп немесе басқа АЦТ керек.', '4.88 / 2 = 2.44 mV. One reading cannot do better — more readings or another ADC are needed.'), 'electricity'),
        choice('digits', L('Скетч печатает напряжение с 6 знаками: 2,500977. Сколько знаков здесь честные?', 'Скетч кернеуді 6 таңбамен басады: 2,500977. Мұнда неше таңба адал?', 'A sketch prints the voltage with 6 digits: 2.500977. How many digits are honest?'), [
          L('До тысячных: ступень около 5 мВ', 'Мыңдықтарға дейін: саты шамамен 5 мВ', 'To thousandths: the step is about 5 mV'),
          L('Все шесть', 'Алтауы да', 'All six'),
          L('Только целые', 'Тек бүтіндер', 'Only the integers'),
        ], 0, L('Знаки меньше ступени — арифметика, а не измерение. Печатают 3 знака и пишут погрешность.', 'Сатыдан кіші таңбалар — өлшеу емес, арифметика. 3 таңба басып, қателікті жазады.', 'Digits below the step are arithmetic, not measurement. Print 3 digits and state the error.'), 'data'),
      ],
    },
    // 7
    {
      title: L('Две точки калибровки', 'Екі калибрлеу нүктесі', 'Two calibration points'),
      goal: L('Исправить ошибки усиления и смещения АЦП по двум точным опорам 1,000 и 4,000 В и получить ошибку ≤ 0,01 В на двух платах.', 'АЦТ күшейту және ығысу қателерін 1,000 және 4,000 В екі дәл тірек бойынша түзету және екі платада ≤ 0,01 В қате алу.', 'Correct the ADC gain and offset errors using two precise references of 1.000 and 4.000 V and get an error ≤ 0.01 V on two boards.'),
      summary: L('Настоящий АЦП растягивает (усиление) и сдвигает (смещение) шкалу. Две известные точки задают прямую: V = V1 + (код − c1) · (V2 − V1) / (c2 − c1). Одна точка исправляет только сдвиг.', 'Нағыз АЦТ шкаланы созады (күшейту) және жылжытады (ығысу). Екі белгілі нүкте түзуді береді: V = V1 + (код − c1) · (V2 − V1) / (c2 − c1). Бір нүкте тек ығысуды түзетеді.', 'A real ADC stretches (gain) and shifts (offset) the scale. Two known points define a line: V = V1 + (code − c1) · (V2 − V1) / (c2 − c1). One point corrects only the shift.'),
      minutes: 13,
      practice: 17,
      skills: ['electricity', 'microcontrollers'],
      steps: [
        lab({
          id: 'two-point',
          title: L('Неточный АЦП', 'Дәл емес АЦТ', 'An imprecise ADC'),
          task: L('У этих плат АЦП ошибается: шкала растянута и сдвинута. На A1 — точные 1,000 В, на A2 — 4,000 В. Пересчитай код по двум точкам и проверь на двух платах.', 'Бұл платалардың АЦТ-і қателеседі: шкала созылған және жылжыған. A1-де — дәл 1,000 В, A2-де — 4,000 В. Кодты екі нүкте бойынша қайта есепте және екі платада тексер.', 'These boards’ ADCs err: the scale is stretched and shifted. A1 has a precise 1.000 V, A2 has 4.000 V. Recompute the code by two points and check on two boards.'),
          scene: adc({ vin: [0.6, 2.2, 3.9, 4.6], refs: { 15: 1, 16: 4 } }),
          variants: [{ gain: 1.02, offset: 6 }, { gain: 0.985, offset: -4, vin: [1.4, 3.1, 0.9, 4.4] }],
          variantLabels: [L('Плата 1', '1-плата', 'Board 1'), L('Плата 2', '2-плата', 'Board 2')],
          program: prog(CAL_IDEAL),
          predict: { label: L('Какая наибольшая ошибка без калибровки, В?', 'Калибрлеусіз ең үлкен қате қандай, В?', 'What is the largest error without calibration, V?'), unit: 'V', compare: 'maxErr' },
          checks: [metric('maxErr', { max: 0.01 })],
          hints: [
            L('Ошибка растёт с напряжением — значит, кроме сдвига есть растяжение.', 'Қате кернеумен өседі — демек, ығысудан басқа созылу бар.', 'The error grows with voltage — so besides a shift there is a stretch.'),
            L('Через точки (c1; 1 В) и (c2; 4 В) проведи прямую и подставь код.', '(c1; 1 В) және (c2; 4 В) нүктелері арқылы түзу жүргізіп, кодты қой.', 'Draw a line through (c1; 1 V) and (c2; 4 V) and substitute the code.'),
            L('float v = V1 + (code - c1) * (V2 - V1) / (c2 - c1);', 'float v = V1 + (code - c1) * (V2 - V1) / (c2 - c1);', 'float v = V1 + (code - c1) * (V2 - V1) / (c2 - c1);'),
          ],
          reference: cfg(CAL_TWO),
          wrong: bad(CAL_IDEAL, L('Идеальная формула не знает об ошибках этой платы: до 0,12 В.', 'Идеал формула бұл плата қателерін білмейді: 0,12 В-қа дейін.', 'The ideal formula knows nothing of this board’s errors: up to 0.12 V.')),
          wrongs: [bad(CAL_ONE, L('Одна точка убирает сдвиг, но растяжение остаётся: ошибка растёт к 4,6 В.', 'Бір нүкте ығысуды алады, бірақ созылу қалады: қате 4,6 В-қа қарай өседі.', 'One point removes the shift but the stretch stays: the error grows towards 4.6 V.'))],
          skill: 'electricity',
        }),
        numberQuiz('cal-q', L('c1 = 210 при 1 В, c2 = 830 при 4 В. Какое напряжение у кода 520, В?', '1 В кезінде c1 = 210, 4 В кезінде c2 = 830. 520 кодының кернеуі қандай, В?', 'c1 = 210 at 1 V, c2 = 830 at 4 V. What voltage has code 520, V?'), 2.5, 0.001, L('В', 'В', 'V'), L('1 + (520 − 210) · 3 / 620 = 1 + 1,5 = 2,5 В.', '1 + (520 − 210) · 3 / 620 = 1 + 1,5 = 2,5 В.', '1 + (520 − 210) · 3 / 620 = 1 + 1.5 = 2.5 V.'), 'electricity'),
        order('cal-steps', L('Расставь шаги калибровки по порядку.', 'Калибрлеу қадамдарын ретімен қой.', 'Put the calibration steps in order.'), [
          L('Подать две точно известные опоры', 'Екі дәл белгілі тірек беру', 'Apply two precisely known references'),
          L('Записать их коды c1 и c2', 'Олардың c1 және c2 кодтарын жазу', 'Record their codes c1 and c2'),
          L('Пересчитать код через прямую по двум точкам', 'Кодты екі нүкте арқылы түзу бойынша қайта есептеу', 'Recompute the code through the two-point line'),
          L('Проверить на третьем известном напряжении', 'Үшінші белгілі кернеуде тексеру', 'Check on a third known voltage'),
        ], L('Проверка точкой, которая не участвовала в калибровке, — как проверочные данные в машинном обучении.', 'Калибрлеуге қатыспаған нүктемен тексеру — машиналық оқытудағы тексеру деректері сияқты.', 'Checking with a point not used in calibration is like check data in machine learning.'), 'data'),
      ],
    },
    // 8
    {
      title: L('Насыщение', 'Қанығу', 'Saturation'),
      goal: L('Печатать OVER, когда напряжение выше предела шкалы, и не печатать его для напряжения чуть ниже предела.', 'Кернеу шкала шегінен жоғары болғанда OVER басу және шектен сәл төмен кернеуге оны баспау.', 'Print OVER when the voltage is above the scale limit, and not print it for a voltage just below the limit.'),
      summary: L('Выше опоры АЦП упирается в код 1023 и показывает 4,995 В при любых 5,4 или 6,2 В. Честный прибор сообщает «за пределом», а не выдумывает число.', 'Тіректен жоғары АЦТ 1023 кодына тіреледі және кез келген 5,4 немесе 6,2 В үшін 4,995 В көрсетеді. Адал аспап санды ойдан шығармай, «шектен тыс» деп хабарлайды.', 'Above the reference the ADC hits code 1023 and shows 4.995 V for any 5.4 or 6.2 V. An honest instrument reports “out of range” instead of making up a number.'),
      minutes: 12,
      practice: 15,
      skills: ['microcontrollers', 'conditions'],
      steps: [
        lab({
          id: 'over',
          title: L('За краем шкалы', 'Шкала шетінен тыс', 'Beyond the scale'),
          task: L('Источник подаёт 3,2; 5,4; 4,98; 6,2 и 1,1 В (вход защищён). Добавь проверку кода: при насыщении печатай OVER. Проверь на втором наборе.', 'Көз 3,2; 5,4; 4,98; 6,2 және 1,1 В береді (кіріс қорғалған). Код тексерісін қос: қанығуда OVER бас. Екінші жиында тексер.', 'The source gives 3.2; 5.4; 4.98; 6.2 and 1.1 V (the input is protected). Add a code check: print OVER at saturation. Check on the second set.'),
          scene: adc(),
          variants: [{ vin: [3.2, 5.4, 4.98, 6.2, 1.1] }, { vin: [4.99, 7.0, 2.4, 5.1] }],
          variantLabels: [L('Набор 1', '1-жиын', 'Set 1'), L('Набор 2', '2-жиын', 'Set 2')],
          program: prog(NO_OVER),
          predict: { label: L('Какой наибольший код АЦП будет в этом опыте?', 'Бұл тәжірибеде АЦТ-тің ең үлкен коды қандай болады?', 'What largest ADC code will there be in this run?'), unit: '', compare: 'maxCode' },
          checks: [metric('overMissed', { eq: 0, fail: L('При насыщении напечатано число вместо OVER.', 'Қанығуда OVER орнына сан басылды.', 'At saturation a number was printed instead of OVER.') }), metric('falseOver', { eq: 0, fail: L('OVER напечатан для напряжения в пределах шкалы.', 'OVER шкала ішіндегі кернеуге басылды.', 'OVER was printed for a voltage within the scale.') }), metric('maxErr', { max: 0.003 })],
          hints: [
            L('При 5,4 и 6,2 В код одинаковый — посмотри на полоску кода.', '5,4 және 6,2 В-та код бірдей — код жолағына қара.', 'At 5.4 and 6.2 V the code is the same — look at the code bar.'),
            L('Насыщение — это код 1023. 4,98 В дают 1019 — это ещё честное измерение.', 'Қанығу — бұл 1023 коды. 4,98 В 1019 береді — бұл әлі адал өлшеу.', 'Saturation is code 1023. 4.98 V gives 1019 — still an honest measurement.'),
            L('if (code >= 1023) { Serial.println("OVER"); } else { … }', 'if (code >= 1023) { Serial.println("OVER"); } else { … }', 'if (code >= 1023) { Serial.println("OVER"); } else { … }'),
          ],
          reference: cfg(OVER_1023),
          wrong: bad(NO_OVER, L('При 6,2 В напечатано 4,998 — прибор выдумал число.', '6,2 В-та 4,998 басылды — аспап санды ойдан шығарды.', 'At 6.2 V it printed 4.998 — the instrument made up a number.')),
          wrongs: [bad(OVER_1000, L('Порог 1000 слишком низкий: 4,98 В тоже стали OVER.', '1000 шегі тым төмен: 4,98 В да OVER болды.', 'A threshold of 1000 is too low: 4.98 V became OVER too.')), bad(OVER_1024, L('Код 1024 не бывает: OVER никогда не печатается.', '1024 коды болмайды: OVER ешқашан басылмайды.', 'Code 1024 never happens: OVER is never printed.'))],
          skill: 'conditions',
        }),
        numberQuiz('sat-v', L('С какого напряжения на A0 код становится 1023 (опора 5 В), В (3 знака)?', 'A0-де қандай кернеуден код 1023 болады (тірек 5 В), В (3 таңба)?', 'From what voltage at A0 does the code become 1023 (5 V reference), V (3 digits)?'), 4.995, 0.001, L('В', 'В', 'V'), L('1023 · 5 / 1024 = 4,995 В: всё, что выше, сливается в один код.', '1023 · 5 / 1024 = 4,995 В: одан жоғарының бәрі бір кодқа бірігеді.', '1023 · 5 / 1024 = 4.995 V: everything above merges into one code.'), 'electricity'),
        choice('protect', L('Чем опасно подать 6,2 В прямо на вход Uno без защиты?', 'Uno кірісіне қорғаныссыз тікелей 6,2 В беру неге қауіпті?', 'What is the danger of applying 6.2 V straight to an Uno input without protection?'), [
          L('Можно повредить вход микроконтроллера', 'Микроконтроллер кірісін зақымдауға болады', 'The microcontroller input can be damaged'),
          L('Ничего, просто будет код 1023', 'Ештеңе, жай 1023 коды болады', 'Nothing, just code 1023'),
          L('Плата перезагрузится и всё', 'Плата қайта жүктеледі, бары сол', 'The board just reboots'),
        ], 0, L('Стенд защищён, настоящая плата — нет. Поэтому высокое напряжение подают только через делитель.', 'Стенд қорғалған, нағыз плата — жоқ. Сондықтан жоғары кернеуді тек бөлгіш арқылы береді.', 'The bench is protected, a real board is not. So high voltage goes only through a divider.'), 'electricity'),
      ],
    },
    // 9
    {
      title: L('Плавающий вход', 'Қалқымалы кіріс', 'A floating input'),
      goal: L('Отличить отключённый провод от настоящего напряжения и печатать NC, если вход «плавает».', 'Ажыратылған сымды нағыз кернеуден ажырату және кіріс «қалқыса» NC басу.', 'Tell a disconnected wire from a real voltage and print NC if the input “floats”.'),
      summary: L('Неподключённый вход ловит наводки: подряд идущие отсчёты прыгают на сотни кодов. У подключённого источника разброс 1–2 кода. Разброс четырёх быстрых отсчётов больше 40 кодов — признак обрыва.', 'Қосылмаған кіріс кедергілерді ұстайды: қатарынан есептер жүздеген кодқа секіреді. Қосылған көздің шашырауы 1–2 код. Төрт жылдам есептің шашырауы 40 кодтан көп — үзілу белгісі.', 'An unconnected input picks up interference: consecutive readings jump by hundreds of codes. A connected source spreads by 1–2 codes. A spread of four fast readings above 40 codes signals a break.'),
      minutes: 12,
      practice: 16,
      skills: ['microcontrollers', 'conditions'],
      steps: [
        lab({
          id: 'floating',
          title: L('Обрыв провода', 'Сымның үзілуі', 'A broken wire'),
          task: L('Во второй и четвёртой секунде провод A0 отходит. Добавь проверку разброса четырёх отсчётов: при обрыве печатай NC.', 'Екінші және төртінші секундта A0 сымы ажырайды. Төрт есептің шашырау тексерісін қос: үзілуде NC бас.', 'In the second and fourth second the A0 wire comes loose. Add a spread check of four readings: print NC on a break.'),
          scene: adc({ noise: 1 }),
          variants: [{ vin: [3.1, 3.1, 2.0, 2.0], floating: [1, 3] }, { vin: [1.2, 4.4, 4.4, 2.7], floating: [0, 2] }],
          variantLabels: [L('Стенд 1', '1-стенд', 'Bench 1'), L('Стенд 2', '2-стенд', 'Bench 2')],
          program: prog(NO_NC),
          predict: { label: L('Сколько строк при обрыве будут выглядеть как обычное напряжение?', 'Үзілуде неше жол қалыпты кернеу сияқты көрінеді?', 'How many lines during a break will look like a normal voltage?'), unit: '', compare: 'ncMissed' },
          checks: [metric('ncMissed', { eq: 0, fail: L('Во время обрыва напечатано правдоподобное число.', 'Үзілу кезінде шынайы көрінетін сан басылды.', 'A plausible number was printed during the break.') }), metric('falseNc', { eq: 0, fail: L('NC напечатан при подключённом источнике.', 'Көз қосулы кезде NC басылды.', 'NC was printed with the source connected.') }), metric('maxErr', { max: 0.01 })],
          hints: [
            L('При обрыве среднее выглядит как 2–3 В — опасно похоже на правду.', 'Үзілуде орташа 2–3 В сияқты көрінеді — шындыққа қауіпті ұқсас.', 'During a break the average looks like 2–3 V — dangerously plausible.'),
            L('Запомни наименьший и наибольший из четырёх кодов и сравни разность с 40.', 'Төрт кодтың ең кішісі мен ең үлкенін есте сақтап, айырманы 40-пен салыстыр.', 'Remember the smallest and largest of the four codes and compare the difference with 40.'),
            L('if (hi - lo > 40) Serial.println("NC"); else { … }', 'if (hi - lo > 40) Serial.println("NC"); else { … }', 'if (hi - lo > 40) Serial.println("NC"); else { … }'),
          ],
          reference: cfg(ncSketch(40)),
          wrong: bad(NO_NC, L('Среднее плавающего входа выглядит как настоящее напряжение.', 'Қалқымалы кірістің орташасы нағыз кернеу сияқты көрінеді.', 'The average of a floating input looks like a real voltage.')),
          wrongs: [bad(ncSketch(0), L('Порог 0: шум в один код уже считается обрывом.', '0 шегі: бір кодтық шу үзілу болып саналады.', 'A threshold of 0: one code of noise already counts as a break.'))],
          alt: [cfg(ncSketch(60))],
          skill: 'conditions',
        }),
        choice('pulldown', L('Как сделать, чтобы оборванный вход показывал 0, а не случайные числа?', 'Үзілген кіріс кездейсоқ сандар емес, 0 көрсететіндей не істеу керек?', 'How do you make a broken input show 0 rather than random numbers?'), [
          L('Поставить резистор 100 кОм от входа к GND', 'Кірістен GND-ге 100 кОм резистор қою', 'Put a 100 kΩ resistor from the input to GND'),
          L('Читать вход чаще', 'Кірісті жиірек оқу', 'Read the input more often'),
          L('Увеличить delay', 'delay-ді ұлғайту', 'Increase delay'),
        ], 0, L('Подтягивающий к земле резистор задаёт входу уровень, когда источник отключён. Большое сопротивление почти не мешает измерению.', 'Жерге тартатын резистор көз ажыратылғанда кіріске деңгей береді. Үлкен кедергі өлшеуге әрең кедергі келтіреді.', 'A pull-down resistor gives the input a level when the source is disconnected. A large resistance barely disturbs the measurement.'), 'electricity'),
        numberQuiz('spread-q', L('Четыре кода: 512, 513, 511, 512. Чему равен разброс hi − lo?', 'Төрт код: 512, 513, 511, 512. hi − lo шашырауы неге тең?', 'Four codes: 512, 513, 511, 512. What is the spread hi − lo?'), 2, 0, undefined, L('513 − 511 = 2 — подключённый источник, обрыва нет.', '513 − 511 = 2 — қосылған көз, үзілу жоқ.', '513 − 511 = 2 — a connected source, no break.'), 'data'),
      ],
    },
    // 10
    {
      title: L('Серия отсчётов', 'Есептер сериясы', 'A series of readings'),
      goal: L('На входе с шумом ±8 кодов уменьшить наибольшую ошибку до 0,015 В, усредняя серию отсчётов.', '±8 код шуы бар кірісте есептер сериясын орташалап, ең үлкен қатені 0,015 В-қа дейін азайту.', 'On an input with ±8 codes of noise, bring the largest error down to 0.015 V by averaging a series of readings.'),
      summary: L('Шум случаен: при усреднении N отсчётов он уменьшается примерно в √N раз. 16 отсчётов — в 4 раза. Цена — время: 16 чтений по 0,11 мс.', 'Шу кездейсоқ: N есепті орташалағанда ол шамамен √N есе азаяды. 16 есеп — 4 есе. Бағасы — уақыт: 0,11 мс-тан 16 оқу.', 'Noise is random: averaging N readings reduces it about √N times. 16 readings — 4 times. The price is time: 16 reads of 0.11 ms each.'),
      minutes: 12,
      practice: 16,
      skills: ['data', 'microcontrollers'],
      steps: [
        lab({
          id: 'average',
          mode: 'experiment',
          title: L('Шумный вход', 'Шулы кіріс', 'A noisy input'),
          task: L('Длинные провода добавляют шум ±8 кодов. Подбери число отсчётов N, чтобы наибольшая ошибка стала ≤ 0,015 В. Сравни несколько значений N.', 'Ұзын сымдар ±8 код шу қосады. Ең үлкен қате ≤ 0,015 В болатындай N есеп санын таңда. Бірнеше N мәнін салыстыр.', 'Long wires add ±8 codes of noise. Pick the number of readings N so the largest error is ≤ 0.015 V. Compare several values of N.'),
          scene: adc({ vin: [1.2, 2.6, 3.7, 4.4, 0.9, 3.1], noise: 8 }),
          program: prog(avgSketch(1)),
          predict: { label: L('Какая наибольшая ошибка при N = 1, В?', 'N = 1 кезінде ең үлкен қате қандай, В?', 'What is the largest error at N = 1, V?'), unit: 'V', compare: 'maxErr' },
          checks: [metric('maxErr', { max: 0.015 })],
          hints: [
            L('При N = 1 ошибка доходит до 0,04 В — около 8 кодов.', 'N = 1 кезінде қате 0,04 В-қа жетеді — шамамен 8 код.', 'At N = 1 the error reaches 0.04 V — about 8 codes.'),
            L('Каждый раз увеличивай N в 4 раза: 1, 4, 16.', 'N-ді әр жолы 4 есе арттыр: 1, 4, 16.', 'Increase N fourfold each time: 1, 4, 16.'),
            L('const int N = 16;', 'const int N = 16;', 'const int N = 16;'),
          ],
          reference: cfg(avgSketch(16)),
          wrong: bad(avgSketch(1), L('Один отсчёт: ошибка 0,04 В.', 'Бір есеп: қате 0,04 В.', 'One reading: an error of 0.04 V.')),
          wrongs: [bad(avgSketch(2), L('Двух отсчётов мало: шум падает только в √2 раза.', 'Екі есеп аз: шу тек √2 есе азаяды.', 'Two readings are too few: noise drops only √2 times.'))],
          skill: 'data',
        }),
        numberQuiz('sqrt', L('Во сколько раз примерно уменьшится шум при усреднении 64 отсчётов?', '64 есепті орташалағанда шу шамамен неше есе азаяды?', 'By roughly what factor will noise drop when averaging 64 readings?'), 8, 0, undefined, L('√64 = 8. Но и время одного измерения вырастет в 64 раза.', '√64 = 8. Бірақ бір өлшеу уақыты да 64 есе өседі.', '√64 = 8. But one measurement also takes 64 times longer.'), 'data'),
        choice('avg-limit', L('Поможет ли усреднение, если опора 4,8 В, а в формуле 5,0?', 'Тірек 4,8 В, ал формулада 5,0 болса, орташалау көмектесе ме?', 'Will averaging help if the reference is 4.8 V but the formula has 5.0?'), [
          L('Нет: это систематическая ошибка, она одинакова в каждом отсчёте', 'Жоқ: бұл жүйелі қате, ол әр есепте бірдей', 'No: it is a systematic error, the same in every reading'),
          L('Да, при N = 1000', 'Иә, N = 1000 кезінде', 'Yes, at N = 1000'),
          L('Да, всегда', 'Иә, әрқашан', 'Yes, always'),
        ], 0, L('Усреднение убирает случайный шум. Систематическую ошибку убирает калибровка.', 'Орташалау кездейсоқ шуды алады. Жүйелі қатені калибрлеу алады.', 'Averaging removes random noise. Calibration removes systematic error.'), 'data'),
      ],
    },
    // 11
    {
      title: L('График отклонений', 'Ауытқулар графигі', 'A deviation graph'),
      goal: L('По графику отклонений найти напряжение с наибольшей ошибкой, подобрать поправочный множитель и снизить ошибку до 0,01 В.', 'Ауытқулар графигі бойынша қатесі ең үлкен кернеуді табу, түзету көбейткішін таңдау және қатені 0,01 В-қа дейін азайту.', 'Use the deviation graph to find the voltage with the largest error, pick a correction factor and cut the error to 0.01 V.'),
      summary: L('Отклонение = показание − настоящее напряжение. Если оно растёт пропорционально напряжению, это ошибка усиления: её убирает множитель GAIN = настоящее / показание.', 'Ауытқу = көрсеткіш − нағыз кернеу. Ол кернеуге пропорционал өссе, бұл күшейту қатесі: оны GAIN = нағыз / көрсеткіш көбейткіші алады.', 'Deviation = reading − true voltage. If it grows in proportion to the voltage, it is a gain error: a factor GAIN = true / reading removes it.'),
      minutes: 12,
      practice: 16,
      skills: ['data', 'electricity'],
      steps: [
        lab({
          id: 'deviation',
          title: L('Растущее отклонение', 'Өсетін ауытқу', 'A growing deviation'),
          task: L('Пять известных напряжений. Посмотри на график кода и показаний, запиши, при каком напряжении ошибка наибольшая, и подбери GAIN, чтобы ошибка стала ≤ 0,01 В.', 'Бес белгілі кернеу. Код пен көрсеткіштер графигіне қарап, қай кернеуде қате ең үлкен екенін жаз және қате ≤ 0,01 В болатындай GAIN таңда.', 'Five known voltages. Look at the code and reading graph, write down at which voltage the error is largest and pick GAIN so the error is ≤ 0.01 V.'),
          scene: adc({ vin: [0.5, 1.5, 2.5, 3.5, 4.5], gain: 0.97 }),
          program: prog(devSketch('1.00')),
          answers: [n('worstV', L('Напряжение с наибольшей ошибкой (до GAIN)', 'Қатесі ең үлкен кернеу (GAIN-ге дейін)', 'Voltage with the largest error (before GAIN)'), 'V')],
          predict: { label: L('Какая наибольшая ошибка без поправки, В?', 'Түзетусіз ең үлкен қате қандай, В?', 'What is the largest error without correction, V?'), unit: 'V', compare: 'maxErr' },
          checks: [metric('maxErr', { max: 0.01 }), answerIs('worstV', 'top', { tol: 0.01, fail: L('Наибольшая ошибка была при другом напряжении.', 'Ең үлкен қате басқа кернеуде болды.', 'The largest error was at another voltage.') })],
          hints: [
            L('Показания ниже настоящих на 3 %: 4,5 В читается как 4,37 В.', 'Көрсеткіштер нағыздан 3 %-ға төмен: 4,5 В 4,37 В болып оқылады.', 'Readings are 3% below the truth: 4.5 V reads as 4.37 V.'),
            L('Ошибка пропорциональна напряжению — значит, наибольшая при 4,5 В. Поправка: 4,5 / 4,37.', 'Қате кернеуге пропорционал — демек, ең үлкені 4,5 В-та. Түзету: 4,5 / 4,37.', 'The error is proportional to the voltage — so largest at 4.5 V. Correction: 4.5 / 4.37.'),
            L('const float GAIN = 1.03;', 'const float GAIN = 1.03;', 'const float GAIN = 1.03;'),
          ],
          reference: cfg(devSketch('1.03'), { answers: { worstV: 4.5 } }),
          wrong: bad(devSketch('1.00'), L('Без поправки ошибка 0,13 В.', 'Түзетусіз қате 0,13 В.', 'Without correction the error is 0.13 V.'), { answers: { worstV: 4.5 } }),
          wrongs: [bad(devSketch('1.03'), L('Наибольшая ошибка не при 0,5 В: она растёт с напряжением.', 'Ең үлкен қате 0,5 В-та емес: ол кернеумен өседі.', 'The largest error is not at 0.5 V: it grows with voltage.'), { answers: { worstV: 0.5 } })],
          skill: 'data',
        }),
        choice('dev-kind', L('Отклонение одинаковое (+0,03 В) при всех напряжениях. Какая это ошибка?', 'Ауытқу барлық кернеуде бірдей (+0,03 В). Бұл қандай қате?', 'The deviation is the same (+0.03 V) at every voltage. What error is it?'), [
          L('Смещение: вычесть 0,03 В', 'Ығысу: 0,03 В алу', 'An offset: subtract 0.03 V'),
          L('Усиление: умножить', 'Күшейту: көбейту', 'A gain: multiply'),
          L('Шум: усреднить', 'Шу: орташалау', 'Noise: average'),
        ], 0, L('Постоянное отклонение — сдвиг, растущее — растяжение, скачущее — шум. График отклонений сразу показывает, что чинить.', 'Тұрақты ауытқу — ығысу, өсетін — созылу, секіретін — шу. Ауытқулар графигі нені жөндеу керегін бірден көрсетеді.', 'A constant deviation is a shift, a growing one a stretch, a jumping one noise. The deviation graph shows at once what to fix.'), 'data'),
        numberQuiz('gain-q', L('4,500 В читается как 4,365 В. Какой нужен множитель GAIN (3 знака)?', '4,500 В 4,365 В болып оқылады. Қандай GAIN көбейткіші керек (3 таңба)?', '4.500 V reads as 4.365 V. What GAIN factor is needed (3 digits)?'), 1.031, 0.002, undefined, L('4,5 / 4,365 ≈ 1,031.', '4,5 / 4,365 ≈ 1,031.', '4.5 / 4.365 ≈ 1.031.'), 'data'),
      ],
    },
    // 12
    {
      title: L('Проект «Виртуальный вольтметр»', '«Виртуалды вольтметр» жобасы', 'Project “Virtual voltmeter”'),
      goal: L('Собрать вольтметр 0–15 В: три неизвестных напряжения с ошибкой ≤ 0,05 В, OVER при насыщении, NC при обрыве — на трёх стендах.', '0–15 В вольтметрін құрастыру: үш белгісіз кернеу ≤ 0,05 В қатемен, қанығуда OVER, үзілуде NC — үш стендте.', 'Build a 0–15 V voltmeter: three unknown voltages within 0.05 V, OVER at saturation, NC on a break — on three benches.'),
      summary: L('Вольтметр опирается на делитель, калибровку по двум точкам, усреднение и честные флаги. Каждый приём закрывает свою ошибку: шкалу, растяжение и сдвиг, шум, насыщение, обрыв.', 'Вольтметр бөлгішке, екі нүктелі калибрлеуге, орташалауға және адал жалаушаларға сүйенеді. Әр тәсіл өз қатесін жабады: шкала, созылу мен ығысу, шу, қанығу, үзілу.', 'The voltmeter relies on a divider, two-point calibration, averaging and honest flags. Each technique closes its own error: scale, stretch and shift, noise, saturation, a break.'),
      minutes: 15,
      practice: 35,
      skills: ['electricity', 'microcontrollers'],
      steps: [
        theory('brief', L('Требования', 'Талаптар', 'Requirements'), L(
          '1. Три **неизвестных** напряжения (до 15 В через делитель 1:3) — ошибка ≤ **0,05 В**.\n2. Выше 15 В — **OVER**, обрыв провода — **NC**, и ни одного ложного флага.\n3. Три стенда: разная опора, ошибки усиления и смещения, шум.\n4. Защита: какие ошибки и каким приёмом закрыты, с числами.\n\nОпоры: A1 = 1,000 В, A2 = 4,000 В.',
          '1. Үш **белгісіз** кернеу (1:3 бөлгіш арқылы 15 В-қа дейін) — қате ≤ **0,05 В**.\n2. 15 В-тан жоғары — **OVER**, сым үзілуі — **NC**, және бірде-бір жалған жалауша жоқ.\n3. Үш стенд: әртүрлі тірек, күшейту және ығысу қателері, шу.\n4. Қорғау: қандай қателер қай тәсілмен жабылды, сандармен.\n\nТіректер: A1 = 1,000 В, A2 = 4,000 В.',
          '1. Three **unknown** voltages (up to 15 V through a 1:3 divider) — error ≤ **0.05 V**.\n2. Above 15 V — **OVER**, a broken wire — **NC**, and not a single false flag.\n3. Three benches: different reference, gain and offset errors, noise.\n4. Defence: which errors were closed by which technique, with numbers.\n\nReferences: A1 = 1.000 V, A2 = 4.000 V.',
        )),
        choice('first', L('С чего начать проект?', 'Жобаны неден бастау керек?', 'Where to start the project?'), [
          L('Прогнать стартовый скетч на всех стендах и записать ошибки', 'Бастапқы скетчті барлық стендте өткізіп, қателерді жазу', 'Run the starting sketch on every bench and record the errors'),
          L('Сразу увеличить N до 100', 'Бірден N-ді 100-ге дейін арттыру', 'Raise N to 100 at once'),
          L('Подобрать K, пока стенд A не совпадёт', 'A стенді сәйкес келгенше K таңдау', 'Tune K until bench A matches'),
        ], 0, L('Сначала диагноз, потом лечение: каждый стенд показывает свою ошибку, и подгонка под один стенд ломает другие.', 'Алдымен диагноз, сосын емдеу: әр стенд өз қатесін көрсетеді, ал бір стендке бейімдеу басқаларын бұзады.', 'Diagnosis first, then the cure: each bench shows its own error, and fitting one bench breaks the others.'), 'data'),
        lab({
          id: 'project',
          mode: 'project',
          title: L('Виртуальный вольтметр', 'Виртуалды вольтметр', 'Virtual voltmeter'),
          task: L('Стартовый вольтметр знает только делитель. Пройди три стенда, найди, где он ошибается, добавь недостающие приёмы, проверь снова все стенды и защити решение числами.', 'Бастапқы вольтметр тек бөлгішті біледі. Үш стендтен өт, ол қай жерде қателесетінін тап, жетіспейтін тәсілдерді қос, барлық стендті қайта тексер және шешімді сандармен қорға.', 'The starting voltmeter knows only the divider. Go through the three benches, find where it errs, add the missing techniques, check every bench again and defend the solution with numbers.'),
          scene: adc({ div: 3, refs: { 15: 1, 16: 4 }, hide: true }),
          variants: [
            { vin: [6.3, 17.0, 11.8, 2.4], vref: 4.85, gain: 1.01, offset: 3, noise: 3 },
            { vin: [13.9, 8.2, 8.2, 16.0, 4.7], vref: 5.0, gain: 0.98, offset: -5, noise: 4, floating: [2] },
            { vin: [9.5, 1.3, 14.4, 20.0], vref: 4.9, gain: 1.0, offset: 8, noise: 2, floating: [1] },
          ],
          variantLabels: [L('Стенд A', 'A стенді', 'Bench A'), L('Стенд B, обрыв', 'B стенді, үзілу', 'Bench B, a break'), L('Стенд C', 'C стенді', 'Bench C')],
          program: prog(METER_START),
          checks: [
            metric('maxErr', { max: 0.05, fail: L('Ошибка больше 0,05 В на одном из стендов.', 'Стендтердің бірінде қате 0,05 В-тан көп.', 'The error exceeds 0.05 V on one of the benches.') }),
            metric('overMissed', { eq: 0 }),
            metric('falseOver', { eq: 0 }),
            metric('ncMissed', { eq: 0 }),
            metric('falseNc', { eq: 0 }),
            explainCheck(25),
          ],
          explain: {
            prompt: L('Защита: какие ошибки были на стендах, каким приёмом закрыта каждая и какая наибольшая ошибка осталась?', 'Қорғау: стендтерде қандай қателер болды, әрқайсысы қандай тәсілмен жабылды және ең үлкен қандай қате қалды?', 'Defence: what errors were on the benches, which technique closed each and what largest error remains?'),
            rubric: [
              L('Названа калибровка по двум точкам и зачем она', 'Екі нүктелі калибрлеу және не үшін екені аталды', 'Two-point calibration and why are named'),
              L('Объяснено усреднение и число отсчётов', 'Орташалау және есептер саны түсіндірілді', 'Averaging and the number of readings are explained'),
              L('Объяснены флаги OVER и NC', 'OVER және NC жалаушалары түсіндірілді', 'The OVER and NC flags are explained'),
              L('Названа оставшаяся ошибка в вольтах', 'Қалған қате вольтпен аталды', 'The remaining error is named in volts'),
            ],
          },
          hints: [
            L('Сначала прогони все стенды на стартовом скетче и запиши, что ломается на каждом.', 'Алдымен барлық стендті бастапқы скетчте өткізіп, әрқайсысында не бұзылатынын жаз.', 'First run every bench on the starting sketch and write down what breaks on each.'),
            L('Нужны четыре приёма: калибровка по A1/A2, N ≥ 8 отсчётов, OVER при hi ≥ 1023, NC при hi − lo > 40.', 'Төрт тәсіл керек: A1/A2 бойынша калибрлеу, N ≥ 8 есеп, hi ≥ 1023 кезінде OVER, hi − lo > 40 кезінде NC.', 'Four techniques are needed: calibration by A1/A2, N ≥ 8 readings, OVER at hi ≥ 1023, NC at hi − lo > 40.'),
            L('va = V1 + (code − c1) · (V2 − V1) / (c2 − c1), затем va · K.', 'va = V1 + (code − c1) · (V2 − V1) / (c2 − c1), сосын va · K.', 'va = V1 + (code − c1) · (V2 − V1) / (c2 − c1), then va · K.'),
          ],
          reference: cfg(METER_OK, { explain: 'Опора и ошибки АЦП разные, поэтому калибрую по двум опорам A1 и A2. Шум убираю усреднением восьми отсчётов. Код 1023 даёт OVER, разброс больше 40 кодов даёт NC. Наибольшая ошибка около 0,03 В.' }),
          wrong: bad(METER_START, L('Без калибровки и флагов: ошибка до 0,3 В, 17 В показаны как 15,5 В.', 'Калибрлеусіз және жалаушасыз: қате 0,3 В-қа дейін, 17 В 15,5 В болып көрсетілген.', 'Without calibration and flags: errors up to 0.3 V, 17 V shown as 15.5 V.'), { explain: 'Вольтметр умножает напряжение на три и сразу печатает его, этого достаточно для всех стендов, потому что делитель рассчитан правильно и точно.' }),
          wrongs: [
            bad(METER_NO_CAL, L('Флаги есть, калибровки нет: ошибка больше 0,05 В.', 'Жалаушалар бар, калибрлеу жоқ: қате 0,05 В-тан көп.', 'Flags without calibration: the error is above 0.05 V.'), { explain: 'Усредняю восемь отсчётов и печатаю OVER и NC, а опору считаю равной пяти вольтам на всех стендах, так как это стандартная опора Uno.' }),
            bad(METER_NO_OVER, L('Без OVER: 17 В показаны как число.', 'OVER-сіз: 17 В сан ретінде көрсетілген.', 'Without OVER: 17 V is shown as a number.'), { explain: 'Калибрую по двум опорам и усредняю восемь отсчётов, флаг обрыва NC есть, а насыщение не проверяю, потому что делитель и так защищает вход.' }),
          ],
          alt: [cfg(METER_ALT, { explain: 'Калибровка по двум точкам A1 и A2 убирает разную опору, растяжение и сдвиг. Шестнадцать отсчётов гасят шум. OVER при коде 1023 и NC при большом разбросе. Ошибка не больше 0,03 В.' })],
          skill: 'electricity',
        }),
      ],
    },
  ],
}
