/** A04 "Signals and filters" — the signal scene (noise, spikes, steps, a wire break; the sketch filters and drives D13). */

import { L, type L3, type ModuleSrc, answerIs, choice, explainCheck, lab, metric, numAnswer, numberQuiz, theory, truth } from '../lib'

const sig = (extra: Record<string, unknown> = {}) => ({ kind: 'signal', duration: 5, ...extra })
const prog = (start: string) => ({ lang: 'arduino' as const, start })
const cfg = (program: string, more: Record<string, unknown> = {}) => ({ config: { program }, ...more })
const bad = (program: string, why: L3, more: Record<string, unknown> = {}) => ({ config: { program }, why, ...more })
const n = (key: string, label: L3, unit = '') => numAnswer(key, label, unit)

interface F { n?: number; period?: number; on?: number; off?: number; median?: boolean; gap?: boolean; wrap?: boolean }
/** The lesson sketch: a sample every PERIOD ms, optional median of three, a moving average over N, a LED with two thresholds. */
const filt = (o: F = {}) => {
  const on = o.on ?? 600
  return `const int N = ${o.n ?? 8};          // window, samples
const int PERIOD = ${o.period ?? 20};    // ms between samples
const int ON = ${on};        // LED on above this level
const int OFF = ${o.off ?? on};       // LED off below this level
const int LED = 13;

int buf[N];
int idx = 0;
long sum = 0;
int a = 0;
int b = 0;
bool led = false;
unsigned long last = 0;
${o.median ? `
int med3(int x, int y, int z) {
  int lo = min(x, y);
  int hi = max(x, y);
  return max(lo, min(hi, z));
}
` : ''}
void setup() {
  Serial.begin(9600);
  pinMode(LED, OUTPUT);
  int x = analogRead(A0);
  for (int i = 0; i < N; i++) {
    buf[i] = x;
  }
  sum = (long)x * N;
  a = x;
  b = x;
}

void loop() {
  if (millis() - last < PERIOD) return;
  last = millis();
  int raw = analogRead(A0);
${o.gap ? `  if (raw >= 1023) {
    Serial.println("ERR");
    return;
  }
` : ''}  int m = ${o.median ? 'med3(a, b, raw)' : 'raw'};
  a = b;
  b = raw;
  sum -= buf[idx];
  buf[idx] = m;
  sum += m;
  ${o.wrap === false ? 'idx = idx + 1;' : 'idx = (idx + 1) % N;'}
  float y = sum / (float)N;
  if (!led && y > ON) {
    led = true;
    digitalWrite(LED, HIGH);
  }
  if (led && y < OFF) {
    led = false;
    digitalWrite(LED, LOW);
  }
  Serial.println(y, 1);
}
`
}
const rawSketch = (wait: string) => `void setup() {
  Serial.begin(9600);
}

void loop() {
  int raw = analogRead(A0);
  Serial.println(raw);
${wait}
}
`
const DELAY100 = rawSketch('  delay(100);')
const DELAY50 = rawSketch('  delay(50);')
const MILLIS20 = `const int PERIOD = 20;  // ms between samples
unsigned long last = 0;

void setup() {
  Serial.begin(9600);
}

void loop() {
  if (millis() - last < PERIOD) return;
  last += PERIOD;
  int raw = analogRead(A0);
  Serial.println(raw);
}
`
const MILLIS10 = MILLIS20.replace('PERIOD = 20', 'PERIOD = 10')

const BENCH = L(
  'Датчик уровня жидкости подключён к A0 (коды 0…1023). Индикатор тревоги — D13: он должен гореть, пока **настоящий** уровень выше порога. На графике: пунктир — настоящий уровень, серая линия — сырые отсчёты, синяя — что печатает скетч.',
  'Сұйықтық деңгейінің датчигі A0-ге қосылған (кодтар 0…1023). Дабыл индикаторы — D13: ол **нағыз** деңгей шектен жоғары болғанда жануы керек. Графикте: пунктир — нағыз деңгей, сұр сызық — шикі есептер, көк — скетч басатын мән.',
  'A liquid level sensor is wired to A0 (codes 0…1023). The alarm indicator is D13: it must be on while the **true** level is above the threshold. On the graph: dashed — the true level, grey — raw readings, blue — what the sketch prints.',
)

export const A04: ModuleSrc = {
  code: 'A04',
  family: 'arduino',
  track: 'ard-lab-a04',
  icon: 'ChartLine',
  color: 'var(--blk-sensors)',
  title: L('Сигналы и фильтры', 'Сигналдар және сүзгілер', 'Signals and filters'),
  description: L(
    'Датчик уровня на Arduino Uno: шум в покое, период выборки, кольцевой буфер, скользящее среднее, медиана трёх, одиночный выброс, ступенчатый сигнал, задержка фильтра, два порога, гистерезис, обрыв измерения и проект «Индикатор уровня».',
    'Arduino Uno-дағы деңгей датчигі: тыныштықтағы шу, іріктеу периоды, сақиналы буфер, жылжымалы орташа, үштің медианасы, жалғыз шығарынды, сатылы сигнал, сүзгі кідірісі, екі шек, гистерезис, өлшеу үзілуі және «Деңгей индикаторы» жобасы.',
    'A level sensor on Arduino Uno: noise at rest, the sampling period, a ring buffer, a moving average, the median of three, a single spike, a step signal, filter delay, two thresholds, hysteresis, a broken measurement and the “Level indicator” project.',
  ),
  prerequisites: [],
  after: ['ard-lab-a02'],
  route: L('Arduino: измерения и управление', 'Arduino: өлшеу және басқару', 'Arduino: measurement and control'),
  units: [L('Наблюдаем и строим модель', 'Бақылаймыз және модель құрамыз', 'Observe and model'), L('Собираем и программируем', 'Жинаймыз және бағдарламалаймыз', 'Build and program'), L('Испытываем и защищаем проект', 'Сынаймыз және жобаны қорғаймыз', 'Test and defend the project')],
  sim: 'signal: скетч Arduino Uno читает A0; чистый уровень — ступени в кодах, детерминированный шум ±N кодов, одиночные выбросы, обрыв провода (1023); индикатор D13; измерения по моментам чтений, напечатанным строкам и смене D13: ложные переключения, задержка на ступени, ошибка фильтра, отклонение на выбросе, строки ERR при обрыве, период выборки',
  project: { pass: 'Медиана трёх + среднее по 4–8 отсчётам + гистерезис + ERR при обрыве: ни одного ложного переключения, задержка ≤ 250 мс, обрыв отмечен, на трёх баках', catch: 'Одиночный порог мигает у порога, окно 64 не успевает за изменением, обрыв (1023) включает тревогу' },
  lessons: [
    // 1
    {
      title: L('Шум в покое', 'Тыныштықтағы шу', 'Noise at rest'),
      goal: L('Измерить размах шума неподвижного уровня в кодах.', 'Қозғалмайтын деңгей шуының құлашын кодпен өлшеу.', 'Measure the noise amplitude of a still level in codes.'),
      summary: L('Даже неподвижный уровень даёт разные отсчёты: шум ±6 кодов вокруг 500. Это ограничивает, какие изменения вообще можно заметить.', 'Қозғалмайтын деңгей де әртүрлі есептер береді: 500 маңында ±6 код шу. Бұл қандай өзгерістерді байқауға болатынын шектейді.', 'Even a still level gives different readings: ±6 codes of noise around 500. This limits which changes can be noticed at all.'),
      minutes: 11,
      practice: 15,
      skills: ['data', 'microcontrollers'],
      steps: [
        theory('bench', L('Стенд уровня', 'Деңгей стенді', 'The level bench'), BENCH),
        lab({
          id: 'rest',
          mode: 'experiment',
          title: L('Бак стоит', 'Бак тұр', 'The tank stands still'),
          task: L('Уровень не меняется. Запусти скетч, посмотри на разброс чисел и запиши, на сколько кодов отсчёт отходит от среднего (±).', 'Деңгей өзгермейді. Скетчті іске қосып, сандардың шашырауына қара және есеп орташадан неше кодқа ауытқитынын жаз (±).', 'The level does not change. Run the sketch, look at the spread of numbers and write how many codes a reading departs from the mean (±).'),
          scene: sig({ level: 500, noise: 6 }),
          program: prog(DELAY100),
          answers: [n('amp', L('Амплитуда шума, ± кодов', 'Шу амплитудасы, ± код', 'Noise amplitude, ± codes'))],
          predict: { label: L('Насколько наибольший отсчёт отличается от 500?', 'Ең үлкен есеп 500-ден қаншаға ерекшеленеді?', 'How far does the largest reading differ from 500?'), unit: '', compare: 'maxErr' },
          checks: [answerIs('amp', 'noise', { tol: 1 })],
          hints: [
            L('Найди наибольшее и наименьшее число в мониторе.', 'Монитордан ең үлкен және ең кіші санды тап.', 'Find the largest and smallest numbers in the monitor.'),
            L('Амплитуда — половина размаха: (max − min) / 2.', 'Амплитуда — құлаштың жартысы: (max − min) / 2.', 'The amplitude is half the range: (max − min) / 2.'),
            L('Числа лежат от 494 до 506: ±6.', 'Сандар 494-тен 506-ға дейін: ±6.', 'The numbers lie from 494 to 506: ±6.'),
          ],
          reference: cfg(DELAY100, { answers: { amp: 6 } }),
          wrong: bad(DELAY100, L('12 — это весь размах, а амплитуда вдвое меньше.', '12 — бұл бүкіл құлаш, ал амплитуда екі есе кіші.', '12 is the full range; the amplitude is half of it.'), { answers: { amp: 12 } }),
          skill: 'data',
        }),
        choice('noise-limit', L('Уровень изменился на 3 кода. Заметит ли это одиночный отсчёт при шуме ±6?', 'Деңгей 3 кодқа өзгерді. ±6 шуда жалғыз есеп мұны байқай ма?', 'The level changed by 3 codes. Will a single reading notice it with ±6 noise?'), [
          L('Нет: изменение тонет в шуме, нужен фильтр', 'Жоқ: өзгеріс шуға батады, сүзгі керек', 'No: the change drowns in noise, a filter is needed'),
          L('Да, всегда', 'Иә, әрқашан', 'Yes, always'),
          L('Да, если печатать чаще', 'Иә, жиірек басса', 'Yes, if printed more often'),
        ], 0, L('Изменение меньше шума видно только после усреднения многих отсчётов.', 'Шудан кіші өзгеріс көп есепті орташалағаннан кейін ғана көрінеді.', 'A change smaller than the noise shows only after averaging many readings.'), 'data'),
      ],
    },
    // 2
    {
      title: L('Период выборки', 'Іріктеу периоды', 'The sampling period'),
      goal: L('Брать отсчёт ровно раз в 20 мс без delay и подтвердить период измерением.', 'delay-сіз әр 20 мс сайын дәл бір есеп алу және периодты өлшеммен растау.', 'Take a reading exactly every 20 ms without delay and confirm the period by measurement.'),
      summary: L('Фильтр считает в отсчётах, а мир — в секундах. Окно из 8 отсчётов при периоде 20 мс — это 160 мс. Период задают через millis(): last += PERIOD держит шаг без накопления сдвига.', 'Сүзгі есептермен, ал әлем секундпен санайды. 20 мс периодта 8 есептік терезе — бұл 160 мс. Периодты millis() арқылы береді: last += PERIOD ығысу жинақталмайтын қадамды ұстайды.', 'A filter counts in readings, the world in seconds. A window of 8 readings at a 20 ms period is 160 ms. The period is set with millis(): last += PERIOD keeps the step without accumulated drift.'),
      minutes: 12,
      practice: 15,
      skills: ['microcontrollers', 'data'],
      steps: [
        lab({
          id: 'period',
          title: L('50 отсчётов в секунду', 'Секундына 50 есеп', '50 readings a second'),
          task: L('Нужно 50 отсчётов в секунду. Перепиши скетч на millis(), чтобы период выборки был 20 ± 1 мс.', 'Секундына 50 есеп керек. Іріктеу периоды 20 ± 1 мс болатындай скетчті millis()-ке қайта жаз.', 'Fifty readings a second are needed. Rewrite the sketch with millis() so the sampling period is 20 ± 1 ms.'),
          scene: sig({ level: 500, noise: 6 }),
          program: prog(DELAY100),
          predict: { label: L('Какой период у стартового скетча, мс?', 'Бастапқы скетчтің периоды қандай, мс?', 'What period does the starting sketch have, ms?'), unit: 'ms', compare: 'periodMs' },
          checks: [metric('periodMs', { min: 19, max: 21, fail: L('Период выборки не 20 мс.', 'Іріктеу периоды 20 мс емес.', 'The sampling period is not 20 ms.') })],
          hints: [
            L('Сейчас период около 100 мс — в 5 раз реже нужного.', 'Қазір период шамамен 100 мс — қажеттіден 5 есе сирек.', 'Now the period is about 100 ms — five times too rare.'),
            L('Проверяй «пора ли»: if (millis() - last < PERIOD) return;', '«Уақыты келді ме» тексер: if (millis() - last < PERIOD) return;', 'Check “is it time”: if (millis() - last < PERIOD) return;'),
            L('const int PERIOD = 20; unsigned long last = 0; … last += PERIOD;', 'const int PERIOD = 20; unsigned long last = 0; … last += PERIOD;', 'const int PERIOD = 20; unsigned long last = 0; … last += PERIOD;'),
          ],
          reference: cfg(MILLIS20),
          wrong: bad(DELAY100, L('delay(100): 10 отсчётов в секунду вместо 50.', 'delay(100): секундына 50 орнына 10 есеп.', 'delay(100): 10 readings a second instead of 50.')),
          wrongs: [bad(DELAY50, L('delay(50): 20 отсчётов в секунду.', 'delay(50): секундына 20 есеп.', 'delay(50): 20 readings a second.')), bad(MILLIS10, L('PERIOD = 10: 100 отсчётов в секунду — вдвое чаще нужного.', 'PERIOD = 10: секундына 100 есеп — қажеттіден екі есе жиі.', 'PERIOD = 10: 100 readings a second — twice too often.'))],
          skill: 'microcontrollers',
        }),
        numberQuiz('window-ms', L('Окно из 16 отсчётов при периоде 20 мс. Сколько миллисекунд оно охватывает?', '20 мс периодта 16 есептік терезе. Ол неше миллисекундты қамтиды?', 'A window of 16 readings at a 20 ms period. How many milliseconds does it span?'), 320, 0, L('мс', 'мс', 'ms'), L('16 · 20 = 320 мс. Фильтр «помнит» последние 0,32 с.', '16 · 20 = 320 мс. Сүзгі соңғы 0,32 с-ты «есте сақтайды».', '16 · 20 = 320 ms. The filter “remembers” the last 0.32 s.'), 'data'),
        choice('rate', L('Почему не брать отсчёты как можно чаще?', 'Неге есептерді мүмкіндігінше жиі алмау керек?', 'Why not take readings as often as possible?'), [
          L('Окно в отсчётах станет короче по времени, а печать и обработка займут всё время платы', 'Есептегі терезе уақыт бойынша қысқарады, ал басу мен өңдеу платаның бүкіл уақытын алады', 'A window in readings gets shorter in time, and printing and processing take all the board’s time'),
          L('АЦП сломается', 'АЦТ бұзылады', 'The ADC breaks'),
          L('Так делать запрещено', 'Солай істеуге тыйым салынған', 'It is forbidden'),
        ], 0, L('Период выбирают под скорость сигнала: уровень в баке меняется за доли секунды — 20 мс достаточно.', 'Периодты сигнал жылдамдығына қарай таңдайды: бактағы деңгей секунд үлесінде өзгереді — 20 мс жеткілікті.', 'The period is chosen for the signal’s speed: a tank level changes over fractions of a second — 20 ms is enough.'), 'microcontrollers'),
      ],
    },
    // 3
    {
      title: L('Кольцевой буфер', 'Сақиналы буфер', 'A ring buffer'),
      goal: L('Исправить индекс буфера так, чтобы он ходил по кругу, и получить среднее восьми последних отсчётов без ошибки выполнения.', 'Буфер индексін шеңбер бойымен жүретіндей түзету және орындау қатесінсіз соңғы сегіз есептің орташасын алу.', 'Fix the buffer index so it goes round in a circle and get the mean of the last eight readings without a run-time error.'),
      summary: L('Кольцевой буфер хранит N последних отсчётов: новый записывается на место самого старого, индекс после N − 1 возвращается к 0. Сумму обновляют вычитанием старого и прибавлением нового.', 'Сақиналы буфер соңғы N есепті сақтайды: жаңасы ең ескісінің орнына жазылады, индекс N − 1-ден кейін 0-ге оралады. Қосындыны ескісін алып, жаңасын қосу арқылы жаңартады.', 'A ring buffer keeps the last N readings: a new one replaces the oldest, the index returns to 0 after N − 1. The sum is updated by subtracting the old one and adding the new one.'),
      minutes: 12,
      practice: 16,
      skills: ['microcontrollers', 'variables'],
      steps: [
        lab({
          id: 'ring',
          title: L('Выход за массив', 'Массивтен шығу', 'Out of the array'),
          task: L('Скетч усредняет 8 отсчётов, но через 8 шагов останавливается с ошибкой. Исправь строку с индексом.', 'Скетч 8 есепті орташалайды, бірақ 8 қадамнан кейін қатемен тоқтайды. Индекс жолын түзет.', 'The sketch averages 8 readings but stops with an error after 8 steps. Fix the line with the index.'),
          scene: sig({ level: 500, noise: 6, thr: 700 }),
          program: prog(filt({ n: 8, on: 700, wrap: false })),
          predict: { label: L('Сколько строк успеет напечатать скетч?', 'Скетч неше жол басып үлгереді?', 'How many lines will the sketch print?'), unit: '', compare: 'lines' },
          checks: [{ type: 'noError' }, metric('maxErr', { max: 5 })],
          hints: [
            L('Ошибка: индекс 8 в массиве из 8 элементов (0…7).', 'Қате: 8 элементтік массивтегі 8 индексі (0…7).', 'The error: index 8 in an array of 8 elements (0…7).'),
            L('После последней ячейки нужно вернуться к первой.', 'Соңғы ұяшықтан кейін біріншіге оралу керек.', 'After the last cell, go back to the first.'),
            L('idx = (idx + 1) % N;', 'idx = (idx + 1) % N;', 'idx = (idx + 1) % N;'),
          ],
          reference: cfg(filt({ n: 8, on: 700 })),
          wrong: bad(filt({ n: 8, on: 700, wrap: false }), L('Индекс растёт без конца и выходит за массив.', 'Индекс шексіз өсіп, массивтен шығады.', 'The index grows forever and leaves the array.')),
          wrongs: [bad(filt({ n: 1, on: 700 }), L('Буфер из одного отсчёта не усредняет: ошибка ±6.', 'Бір есептік буфер орташаламайды: қате ±6.', 'A one-reading buffer does not average: an error of ±6.'))],
          skill: 'microcontrollers',
        }),
        numberQuiz('mod', L('N = 8, idx = 7. Чему равно (idx + 1) % N?', 'N = 8, idx = 7. (idx + 1) % N неге тең?', 'N = 8, idx = 7. What is (idx + 1) % N?'), 0, 0, undefined, L('8 % 8 = 0: индекс вернулся к началу.', '8 % 8 = 0: индекс басына оралды.', '8 % 8 = 0: the index is back at the start.'), 'variables'),
        choice('sum', L('Зачем хранить сумму, а не складывать 8 чисел заново каждый раз?', 'Неге әр жолы 8 санды қайта қоспай, қосындыны сақтау керек?', 'Why keep a running sum instead of adding the 8 numbers each time?'), [
          L('Одно вычитание и одно сложение быстрее восьми сложений', 'Бір алу және бір қосу сегіз қосудан жылдам', 'One subtraction and one addition are faster than eight additions'),
          L('Так точнее', 'Солай дәлірек', 'It is more precise'),
          L('Массив иначе не работает', 'Әйтпесе массив жұмыс істемейді', 'Otherwise the array does not work'),
        ], 0, L('Для окна 64 разница — 2 операции против 64 на каждом отсчёте.', '64 терезе үшін айырма — әр есепте 64-ке қарсы 2 операция.', 'For a window of 64 the difference is 2 operations versus 64 per reading.'), 'microcontrollers'),
      ],
    },
    // 4
    {
      title: L('Скользящее среднее', 'Жылжымалы орташа', 'A moving average'),
      goal: L('Подобрать окно, при котором средняя ошибка в покое ≤ 5 кодов, а после ступени фильтр доходит до 90 % за ≤ 200 мс.', 'Тыныштықта орташа қате ≤ 5 код, ал сатыдан кейін сүзгі 90 %-ға ≤ 200 мс ішінде жететіндей терезені таңдау.', 'Choose a window where the mean error at rest is ≤ 5 codes, and after a step the filter reaches 90% within ≤ 200 ms.'),
      summary: L('Большое окно сильнее гасит шум, но дольше догоняет изменение. Окно N при периоде T доходит до новой ступени примерно за N · T. Выбор — компромисс между гладкостью и скоростью.', 'Үлкен терезе шуды күштірек басады, бірақ өзгерісті ұзағырақ қуады. T периодта N терезе жаңа сатыға шамамен N · T ішінде жетеді. Таңдау — тегістік пен жылдамдық арасындағы ымыра.', 'A large window suppresses noise more but catches up with a change more slowly. A window N at period T reaches a new step in about N · T. The choice is a compromise between smoothness and speed.'),
      minutes: 12,
      practice: 16,
      skills: ['data', 'microcontrollers'],
      steps: [
        lab({
          id: 'window',
          mode: 'experiment',
          title: L('Гладко и быстро', 'Тегіс және жылдам', 'Smooth and fast'),
          task: L('Шум ±20 кодов, в 2,5 с уровень прыгает с 400 до 700. Подбери N: средняя ошибка ≤ 5 кодов в покое и подъём до 90 % за ≤ 200 мс.', 'Шу ±20 код, 2,5 с-та деңгей 400-ден 700-ге секіреді. N таңда: тыныштықта орташа қате ≤ 5 код және 90 %-ға дейін көтерілу ≤ 200 мс.', 'Noise is ±20 codes; at 2.5 s the level jumps from 400 to 700. Pick N: mean error ≤ 5 codes at rest and a rise to 90% within ≤ 200 ms.'),
          scene: sig({ level: 400, steps: [[2.5, 700]], noise: 20, thr: 900 }),
          program: prog(filt({ n: 1, on: 900 })),
          predict: { label: L('Какая средняя ошибка без усреднения (N = 1), кодов?', 'Орташалаусыз (N = 1) орташа қате қандай, код?', 'What is the mean error without averaging (N = 1), codes?'), unit: '', compare: 'meanErr' },
          checks: [metric('meanErr', { max: 5, fail: L('Шум пробивается: окно слишком короткое.', 'Шу өтіп кетеді: терезе тым қысқа.', 'Noise gets through: the window is too short.') }), metric('reachMs', { max: 200, fail: L('Фильтр не успевает за ступенью: окно слишком длинное.', 'Сүзгі сатыға үлгермейді: терезе тым ұзын.', 'The filter does not keep up with the step: the window is too long.') })],
          hints: [
            L('N = 1 быстро, но шумно; N = 32 гладко, но медленно.', 'N = 1 жылдам, бірақ шулы; N = 32 тегіс, бірақ баяу.', 'N = 1 is fast but noisy; N = 32 is smooth but slow.'),
            L('Подъём до 90 % занимает около 0,9 · N · 20 мс.', '90 %-ға көтерілу шамамен 0,9 · N · 20 мс алады.', 'Rising to 90% takes about 0.9 · N · 20 ms.'),
            L('N = 8: средняя ошибка около 3 кодов, подъём около 145 мс.', 'N = 8: орташа қате шамамен 3 код, көтерілу шамамен 145 мс.', 'N = 8: a mean error of about 3 codes, a rise of about 145 ms.'),
          ],
          reference: cfg(filt({ n: 8, on: 900 })),
          wrong: bad(filt({ n: 1, on: 900 }), L('Без усреднения средняя ошибка 9 кодов.', 'Орташалаусыз орташа қате 9 код.', 'Without averaging the mean error is 9 codes.')),
          wrongs: [bad(filt({ n: 32, on: 900 }), L('N = 32 гладко, но подъём длится больше полсекунды.', 'N = 32 тегіс, бірақ көтерілу жарты секундтан ұзақ.', 'N = 32 is smooth, but the rise takes over half a second.'))],
          skill: 'data',
        }),
        numberQuiz('avg-q', L('Отсчёты 20, 21, 99, 20, 19. Чему равно среднее первых трёх (2 знака)?', '20, 21, 99, 20, 19 есептері. Алғашқы үшеуінің орташасы неге тең (2 таңба)?', 'Readings 20, 21, 99, 20, 19. What is the mean of the first three (2 digits)?'), 46.67, 0.01, undefined, L('(20 + 21 + 99) / 3 = 140 / 3 ≈ 46,67 — один выброс утащил среднее вдвое.', '(20 + 21 + 99) / 3 = 140 / 3 ≈ 46,67 — бір шығарынды орташаны екі есе тартты.', '(20 + 21 + 99) / 3 = 140 / 3 ≈ 46.67 — one spike dragged the mean to double.'), 'data'),
        choice('tradeoff', L('Окно увеличили с 8 до 32. Что произойдёт?', 'Терезені 8-ден 32-ге ұлғайтты. Не болады?', 'The window grew from 8 to 32. What happens?'), [
          L('Шум меньше, но реакция на изменение в 4 раза медленнее', 'Шу аз, бірақ өзгеріске реакция 4 есе баяу', 'Less noise, but the reaction to a change is 4 times slower'),
          L('Шум меньше и реакция быстрее', 'Шу аз және реакция жылдам', 'Less noise and a faster reaction'),
          L('Ничего не изменится', 'Ештеңе өзгермейді', 'Nothing changes'),
        ], 0, L('Окно 32 при 20 мс — 640 мс памяти: изменение проявится полностью только через 0,64 с.', '20 мс-та 32 терезе — 640 мс жады: өзгеріс толық тек 0,64 с-тан кейін көрінеді.', 'A window of 32 at 20 ms is 640 ms of memory: a change shows fully only after 0.64 s.'), 'data'),
      ],
    },
    // 5
    {
      title: L('Медиана трёх', 'Үштің медианасы', 'The median of three'),
      goal: L('Добавить медиану трёх перед средним, чтобы одиночные выбросы отклоняли результат не больше чем на 10 кодов.', 'Жалғыз шығарындылар нәтижені 10 кодтан артық ауытқытпайтындай орташаның алдына үштің медианасын қосу.', 'Add a median of three before the average so single spikes move the result by no more than 10 codes.'),
      summary: L('Медиана трёх берёт среднее по величине из трёх последних отсчётов. Для 20, 21, 99 это 21: одиночный выброс просто выпадает, а среднее (46,67) его размазывает.', 'Үштің медианасы соңғы үш есептің шамасы бойынша ортаңғысын алады. 20, 21, 99 үшін бұл 21: жалғыз шығарынды жай түсіп қалады, ал орташа (46,67) оны жағады.', 'A median of three takes the middle value of the last three readings. For 20, 21, 99 it is 21: a single spike just drops out, while the mean (46.67) smears it.'),
      minutes: 12,
      practice: 16,
      skills: ['data', 'microcontrollers'],
      steps: [
        lab({
          id: 'median',
          title: L('Выбросы датчика', 'Датчик шығарындылары', 'Sensor spikes'),
          task: L('Иногда датчик выдаёт один дикий отсчёт (950…1000 или 20). Включи медиану трёх: отклонение на выбросах ≤ 10 кодов. Проверь на втором баке.', 'Кейде датчик бір жабайы есеп береді (950…1000 немесе 20). Үштің медианасын қос: шығарындыларда ауытқу ≤ 10 код. Екінші бакта тексер.', 'Sometimes the sensor gives one wild reading (950…1000 or 20). Turn on the median of three: deviation on spikes ≤ 10 codes. Check on the second tank.'),
          scene: sig({ noise: 4, thr: 900 }),
          variants: [{ level: 400, spikes: [[1.2, 950], [2.5, 980], [3.7, 20]] }, { level: 620, spikes: [[0.8, 1000], [2.1, 10], [4.0, 990]] }],
          variantLabels: [L('Бак 1', '1-бак', 'Tank 1'), L('Бак 2', '2-бак', 'Tank 2')],
          program: prog(filt({ n: 4, on: 900 })),
          predict: { label: L('На сколько кодов выброс 950 сдвинет среднее по 4, примерно?', '950 шығарындысы 4 бойынша орташаны шамамен неше кодқа жылжытады?', 'By roughly how many codes will a 950 spike shift an average of 4?'), unit: '', compare: 'spikeDev' },
          checks: [metric('spikeDev', { max: 10, fail: L('Выброс всё ещё виден в результате.', 'Шығарынды нәтижеде әлі көрінеді.', 'The spike still shows in the result.') }), metric('maxErr', { max: 6 })],
          hints: [
            L('Среднее по 4 делит выброс на 4, но не убирает его.', '4 бойынша орташа шығарындыны 4-ке бөледі, бірақ алып тастамайды.', 'An average of 4 divides the spike by 4 but does not remove it.'),
            L('Перед средним возьми медиану трёх последних сырых отсчётов.', 'Орташаның алдында соңғы үш шикі есептің медианасын ал.', 'Before averaging take the median of the last three raw readings.'),
            L('int m = med3(a, b, raw); где med3 = max(min(x, y), min(max(x, y), z)).', 'int m = med3(a, b, raw); мұнда med3 = max(min(x, y), min(max(x, y), z)).', 'int m = med3(a, b, raw); where med3 = max(min(x, y), min(max(x, y), z)).'),
          ],
          reference: cfg(filt({ n: 4, on: 900, median: true })),
          wrong: bad(filt({ n: 4, on: 900 }), L('Только среднее: выброс сдвигает результат на 140 кодов.', 'Тек орташа: шығарынды нәтижені 140 кодқа жылжытады.', 'Average only: a spike shifts the result by 140 codes.')),
          wrongs: [bad(filt({ n: 16, on: 900 }), L('Длинное окно уменьшает выброс, но не убирает: 37 кодов.', 'Ұзын терезе шығарындыны азайтады, бірақ алмайды: 37 код.', 'A long window shrinks the spike but does not remove it: 37 codes.'))],
          skill: 'data',
        }),
        numberQuiz('med-q', L('Чему равна медиана чисел 20, 21, 99?', '20, 21, 99 сандарының медианасы неге тең?', 'What is the median of 20, 21, 99?'), 21, 0, undefined, L('Упорядочим: 20, 21, 99 — посередине 21.', 'Ретке келтірейік: 20, 21, 99 — ортасында 21.', 'Sort: 20, 21, 99 — 21 is in the middle.'), 'data'),
        choice('two-spikes', L('Когда медиана трёх не спасёт?', 'Үштің медианасы қашан құтқармайды?', 'When will a median of three not help?'), [
          L('Если выбросы идут два подряд', 'Шығарындылар қатарынан екеу болса', 'If spikes come two in a row'),
          L('Если шум маленький', 'Шу кішкентай болса', 'If noise is small'),
          L('Если уровень растёт', 'Деңгей өссе', 'If the level rises'),
        ], 0, L('Из трёх отсчётов два плохих — медиана выберет плохой. Для пар выбросов нужна медиана пяти.', 'Үш есептің екеуі жаман — медиана жаманды таңдайды. Жұп шығарындыларға бестің медианасы керек.', 'Two bad readings out of three — the median picks a bad one. Pairs of spikes need a median of five.'), 'data'),
      ],
    },
    // 6
    {
      title: L('Одиночный выброс', 'Жалғыз шығарынды', 'A single spike'),
      goal: L('Сделать так, чтобы одиночные выбросы не включали тревогу ни на одном баке.', 'Жалғыз шығарындылар бірде-бір бакта дабылды қоспайтындай ету.', 'Make single spikes never turn on the alarm on any tank.'),
      summary: L('Короткое окно (N = 2) пропускает половину выброса: 400 + 290 > 600 — тревога на 40 мс. Медиана трёх убирает выброс до того, как он попадёт в порог.', 'Қысқа терезе (N = 2) шығарындының жартысын өткізеді: 400 + 290 > 600 — 40 мс дабыл. Үштің медианасы шығарындыны шекке жеткенше алып тастайды.', 'A short window (N = 2) lets half a spike through: 400 + 290 > 600 — an alarm for 40 ms. A median of three removes the spike before it reaches the threshold.'),
      minutes: 11,
      practice: 15,
      skills: ['data', 'conditions'],
      steps: [
        lab({
          id: 'false-alarm',
          title: L('Тревога на пустом месте', 'Бос жердегі дабыл', 'An alarm out of nowhere'),
          task: L('Уровень 400, порог 600, но индикатор вспыхивает. Убери ложные включения, не удлиняя окно.', 'Деңгей 400, шек 600, бірақ индикатор жарқ етеді. Терезені ұзартпай жалған қосылуларды алып таста.', 'The level is 400, the threshold 600, yet the indicator flashes. Remove the false switches without lengthening the window.'),
          scene: sig({ noise: 4, thr: 600 }),
          variants: [{ level: 400, spikes: [[1.2, 990], [2.5, 980], [3.7, 1000]] }, { level: 450, spikes: [[0.9, 1010], [3.1, 995]] }],
          variantLabels: [L('Бак 1', '1-бак', 'Tank 1'), L('Бак 2', '2-бак', 'Tank 2')],
          program: prog(filt({ n: 2 })),
          predict: { label: L('Сколько раз переключится индикатор у стартового скетча?', 'Бастапқы скетчте индикатор неше рет ауысады?', 'How many times will the indicator switch with the starting sketch?'), unit: '', compare: 'toggles' },
          checks: [metric('falseToggles', { eq: 0 }), metric('periodMs', { max: 21 })],
          hints: [
            L('Каждый выброс даёт два переключения: вкл и выкл.', 'Әр шығарынды екі ауысу береді: қосу және өшіру.', 'Each spike gives two switches: on and off.'),
            L('Нужно убрать выброс до усреднения, а не размазать его.', 'Шығарындыны жақпай, орташалауға дейін алу керек.', 'Remove the spike before averaging rather than smearing it.'),
            L('Медиана трёх перед средним: int m = med3(a, b, raw);', 'Орташаның алдында үштің медианасы: int m = med3(a, b, raw);', 'A median of three before the average: int m = med3(a, b, raw);'),
          ],
          reference: cfg(filt({ n: 2, median: true })),
          wrong: bad(filt({ n: 2 }), L('Половина выброса проходит порог: 6 ложных переключений.', 'Шығарындының жартысы шектен өтеді: 6 жалған ауысу.', 'Half a spike passes the threshold: 6 false switches.')),
          wrongs: [bad(filt({ n: 2, period: 60 }), L('Реже читать — не значит убрать выброс: он всё равно попадёт в отсчёт.', 'Сирек оқу — шығарындыны алу емес: ол бәрібір есепке түседі.', 'Reading less often does not remove a spike: it still lands in a reading.'))],
          skill: 'conditions',
        }),
        numberQuiz('half-spike', L('Уровень 400, выброс 990, среднее по 2. Какой будет результат на выбросе?', 'Деңгей 400, шығарынды 990, 2 бойынша орташа. Шығарындыдағы нәтиже қандай?', 'Level 400, a spike of 990, an average of 2. What is the result at the spike?'), 695, 0, undefined, L('(400 + 990) / 2 = 695 > 600 — ложная тревога.', '(400 + 990) / 2 = 695 > 600 — жалған дабыл.', '(400 + 990) / 2 = 695 > 600 — a false alarm.'), 'data'),
        choice('spike-cost', L('Чем опасна ложная тревога в насосной станции?', 'Сорғы стансасында жалған дабыл неге қауіпті?', 'Why is a false alarm dangerous at a pump station?'), [
          L('Насос включается и выключается зря, люди перестают верить тревоге', 'Сорғы бекер қосылып-өшеді, адамдар дабылға сенбей қояды', 'The pump switches for nothing and people stop trusting the alarm'),
          L('Ничем', 'Ештеңемен', 'It is not'),
          L('Ломается АЦП', 'АЦТ бұзылады', 'The ADC breaks'),
        ], 0, L('Частые ложные тревоги приучают их игнорировать — и настоящую тоже.', 'Жиі жалған дабылдар оларды елемеуге үйретеді — нағызын да.', 'Frequent false alarms teach people to ignore them — the real one too.'), 'data'),
      ],
    },
    // 7
    {
      title: L('Ступенчатый сигнал', 'Сатылы сигнал', 'A step signal'),
      goal: L('Измерить, через сколько миллисекунд после ступени уровня включается индикатор при окне 8 и периоде 20 мс.', 'Терезе 8 және период 20 мс кезінде деңгей сатысынан кейін индикатор неше миллисекундтан соң қосылатынын өлшеу.', 'Measure how many milliseconds after a level step the indicator turns on with a window of 8 and a 20 ms period.'),
      summary: L('Ступень 300 → 700, порог 500: среднее пересекает порог, когда в окне больше половины новых отсчётов — через ~4 отсчёта, около 80 мс. До 90 % — около 145 мс.', '300 → 700 сатысы, шек 500: терезеде жаңа есептердің жартысынан көбі болғанда орташа шекті кесіп өтеді — ~4 есептен кейін, шамамен 80 мс. 90 %-ға дейін — шамамен 145 мс.', 'A step 300 → 700, threshold 500: the mean crosses the threshold when over half the window is new — after ~4 readings, about 80 ms. To 90% — about 145 ms.'),
      minutes: 11,
      practice: 15,
      skills: ['data', 'microcontrollers'],
      steps: [
        lab({
          id: 'step',
          mode: 'experiment',
          title: L('Бак наполняется', 'Бак толады', 'The tank fills'),
          task: L('В 1,5 с уровень прыгает с 300 до 700. Запусти и запиши задержку включения индикатора в мс.', '1,5 с-та деңгей 300-ден 700-ге секіреді. Іске қос және индикатор қосылуының кідірісін мс-пен жаз.', 'At 1.5 s the level jumps from 300 to 700. Run it and write down the indicator turn-on delay in ms.'),
          scene: sig({ level: 300, steps: [[1.5, 700]], noise: 5, thr: 500 }),
          program: prog(filt({ n: 8, on: 500 })),
          answers: [n('delay', L('Задержка включения', 'Қосылу кідірісі', 'Turn-on delay'), 'ms')],
          predict: { label: L('Через сколько мс после ступени включится индикатор?', 'Сатыдан кейін индикатор неше мс-тан соң қосылады?', 'How many ms after the step will the indicator turn on?'), unit: 'ms', compare: 'firstDelayMs' },
          checks: [answerIs('delay', 'delayMs', { tol: 25 })],
          hints: [
            L('Посмотри на график D13: момент включения после 1,5 с.', 'D13 графигіне қара: 1,5 с-тан кейінгі қосылу сәті.', 'Look at the D13 graph: the turn-on moment after 1.5 s.'),
            L('Порог 500 — посередине: нужно, чтобы больше половины окна были новыми.', '500 шегі — ортасында: терезенің жартысынан көбі жаңа болуы керек.', 'Threshold 500 is in the middle: more than half the window must be new.'),
            L('Около 4–5 отсчётов по 20 мс — 80–100 мс.', 'Шамамен 20 мс-тан 4–5 есеп — 80–100 мс.', 'About 4–5 readings of 20 ms — 80–100 ms.'),
          ],
          reference: cfg(filt({ n: 8, on: 500 }), { answers: { delay: truth('delayMs') } }),
          wrong: bad(filt({ n: 8, on: 500 }), L('Задержка не 0: фильтру нужно время, чтобы набрать новые отсчёты.', 'Кідіріс 0 емес: сүзгіге жаңа есептерді жинауға уақыт керек.', 'The delay is not 0: the filter needs time to gather new readings.'), { answers: { delay: 0 } }),
          skill: 'data',
        }),
        numberQuiz('steps-to-cross', L('Окно 16, порог посередине ступени. Через сколько отсчётов среднее пересечёт порог?', '16 терезе, шек сатының ортасында. Орташа неше есептен кейін шекті кеседі?', 'A window of 16, the threshold mid-step. After how many readings will the mean cross the threshold?'), 9, 1, undefined, L('Нужно больше половины окна: 9 из 16 новых отсчётов.', 'Терезенің жартысынан көбі керек: 16-дан 9 жаңа есеп.', 'More than half the window is needed: 9 new readings out of 16.'), 'data'),
        choice('faster', L('Как вдвое уменьшить задержку, не меняя число отсчётов в окне?', 'Терезедегі есептер санын өзгертпей кідірісті қалай екі есе азайтуға болады?', 'How do you halve the delay without changing the number of readings in the window?'), [
          L('Брать отсчёты вдвое чаще (период 10 мс)', 'Есептерді екі есе жиі алу (период 10 мс)', 'Take readings twice as often (a 10 ms period)'),
          L('Поднять порог', 'Шекті көтеру', 'Raise the threshold'),
          L('Печатать реже', 'Сирек басу', 'Print less often'),
        ], 0, L('Задержка ≈ число отсчётов × период. Но чем короче окно по времени, тем меньше оно гасит медленный шум.', 'Кідіріс ≈ есептер саны × период. Бірақ терезе уақыт бойынша қысқа болған сайын, баяу шуды аз басады.', 'Delay ≈ readings × period. But the shorter the window in time, the less it suppresses slow noise.'), 'data'),
      ],
    },
    // 8
    {
      title: L('Задержка фильтра', 'Сүзгі кідірісі', 'Filter delay'),
      goal: L('Воспроизвести ошибку «слишком длинное окно скрывает изменение», найти момент расхождения, изменить один параметр и проверить на новом баке.', '«Тым ұзын терезе өзгерісті жасырады» қатесін қайталау, сәйкессіздік сәтін табу, бір параметрді өзгерту және жаңа бакта тексеру.', 'Reproduce the mistake “too long a window hides a change”, find the divergence, change one parameter and check on a new tank.'),
      summary: L('Окно 64 (1,28 с) не успевает за всплеском длиной 0,6 с: среднее поднимается только до половины и индикатор молчит. Окно 8 (160 мс) ловит каждый всплеск с задержкой ~120 мс.', '64 терезе (1,28 с) 0,6 с ұзындықтағы серпілуге үлгермейді: орташа тек жартысына көтеріледі және индикатор үнсіз. 8 терезе (160 мс) әр серпілуді ~120 мс кідіріспен ұстайды.', 'A window of 64 (1.28 s) cannot keep up with a 0.6 s burst: the mean rises only halfway and the indicator stays silent. A window of 8 (160 ms) catches every burst with ~120 ms delay.'),
      minutes: 13,
      practice: 16,
      skills: ['data', 'microcontrollers'],
      steps: [
        lab({
          id: 'long-window',
          mode: 'experiment',
          title: L('Пропущенный всплеск', 'Өткізіп алынған серпілу', 'A missed burst'),
          task: L('Уровень дважды поднимается до 700 на 0,6–0,7 с. Окно 64 их не видит. Найди момент расхождения, измени один параметр и проверь на втором баке: индикатор включается на каждый всплеск ≤ 300 мс.', 'Деңгей 0,6–0,7 с-қа екі рет 700-ге көтеріледі. 64 терезе оларды көрмейді. Сәйкессіздік сәтін тап, бір параметрді өзгерт және екінші бакта тексер: индикатор әр серпілуге ≤ 300 мс ішінде қосылады.', 'The level twice rises to 700 for 0.6–0.7 s. A window of 64 does not see them. Find the divergence, change one parameter and check on the second tank: the indicator turns on for every burst within ≤ 300 ms.'),
          scene: sig({ level: 300, noise: 5, thr: 500 }),
          variants: [{ steps: [[1.5, 700], [2.1, 300], [3.5, 700], [4.2, 300]] }, { steps: [[0.9, 700], [1.6, 300], [2.8, 700], [3.4, 300]] }],
          variantLabels: [L('Бак 1', '1-бак', 'Tank 1'), L('Бак 2, другие всплески', '2-бак, басқа серпілулер', 'Tank 2, other bursts')],
          program: prog(filt({ n: 64, on: 500 })),
          predict: { label: L('Сколько раз включится индикатор при окне 64?', '64 терезеде индикатор неше рет қосылады?', 'How many times will the indicator turn on with a window of 64?'), unit: '', compare: 'toggles' },
          checks: [metric('falseToggles', { eq: 0 }), metric('stepDelayMs', { max: 300, fail: L('Индикатор опаздывает или не включается на всплеск.', 'Индикатор кешігеді немесе серпілуге қосылмайды.', 'The indicator is late or does not turn on for a burst.') })],
          hints: [
            L('На графике синяя линия не доходит до порога, пока длится всплеск.', 'Графикте көк сызық серпілу кезінде шекке жетпейді.', 'On the graph the blue line does not reach the threshold during the burst.'),
            L('Окно 64 при 20 мс — 1,28 с, а всплеск — 0,6 с.', '20 мс-та 64 терезе — 1,28 с, ал серпілу — 0,6 с.', 'A window of 64 at 20 ms is 1.28 s, but the burst is 0.6 s.'),
            L('Измени только N: например, 8.', 'Тек N-ді өзгерт: мысалы, 8.', 'Change only N: for example, 8.'),
          ],
          reference: cfg(filt({ n: 8, on: 500 })),
          wrong: bad(filt({ n: 64, on: 500 }), L('Окно 64 скрыло оба всплеска.', '64 терезе екі серпілуді де жасырды.', 'A window of 64 hid both bursts.')),
          wrongs: [bad(filt({ n: 32, on: 500 }), L('Окно 32 ловит всплеск, но с задержкой почти 0,5 с.', '32 терезе серпілуді ұстайды, бірақ шамамен 0,5 с кідіріспен.', 'A window of 32 catches the burst but with almost 0.5 s delay.'))],
          alt: [cfg(filt({ n: 12, on: 500 }))],
          skill: 'data',
        }),
        choice('delay-why', L('Почему длинное окно «прячет» короткий всплеск?', 'Неге ұзын терезе қысқа серпілуді «жасырады»?', 'Why does a long window “hide” a short burst?'), [
          L('Всплеск занимает лишь часть окна, и среднее не доходит до порога', 'Серпілу терезенің тек бір бөлігін алады, орташа шекке жетпейді', 'The burst fills only part of the window, and the mean does not reach the threshold'),
          L('АЦП не успевает читать', 'АЦТ оқып үлгермейді', 'The ADC cannot read fast enough'),
          L('Индикатор сломан', 'Индикатор бұзылған', 'The indicator is broken'),
        ], 0, L('Окно должно быть заметно короче самого короткого события, которое нельзя пропустить.', 'Терезе өткізіп алуға болмайтын ең қысқа оқиғадан айтарлықтай қысқа болуы керек.', 'The window must be clearly shorter than the shortest event that must not be missed.'), 'data'),
        numberQuiz('max-window', L('Самое короткое событие — 0,3 с, период 20 мс. Каким максимум может быть окно, чтобы покрыть не больше половины события?', 'Ең қысқа оқиға — 0,3 с, период 20 мс. Оқиғаның жартысынан артық қамтымас үшін терезе ең көбі қандай болады?', 'The shortest event is 0.3 s, the period 20 ms. At most how big may the window be to cover no more than half the event?'), 7, 1, undefined, L('Половина события — 150 мс = 7,5 отсчёта: окно не больше 7.', 'Оқиғаның жартысы — 150 мс = 7,5 есеп: терезе 7-ден аспайды.', 'Half the event is 150 ms = 7.5 readings: a window of at most 7.'), 'data'),
      ],
    },
    // 9
    {
      title: L('Два порога', 'Екі шек', 'Two thresholds'),
      goal: L('Задать отдельные пороги включения и выключения, чтобы индикатор не мигал, когда уровень стоит у порога 600.', '600 шегінде деңгей тұрғанда индикатор жыпылықтамайтындай бөлек қосу және өшіру шектерін беру.', 'Set separate on and off thresholds so the indicator does not flicker while the level sits near the 600 threshold.'),
      summary: L('С одним порогом шум у границы даёт десятки переключений. Два порога — ВКЛ выше 630, ВЫКЛ ниже 560 — делают «мёртвую зону»: внутри неё индикатор держит прежнее состояние.', 'Бір шекпен шекара маңындағы шу ондаған ауысу береді. Екі шек — 630-дан жоғары ҚОСУ, 560-тан төмен ӨШІРУ — «өлі аймақ» жасайды: оның ішінде индикатор бұрынғы күйін ұстайды.', 'With one threshold, noise near the border gives dozens of switches. Two thresholds — ON above 630, OFF below 560 — make a “dead zone”: inside it the indicator keeps its state.'),
      minutes: 12,
      practice: 16,
      skills: ['conditions', 'data'],
      steps: [
        lab({
          id: 'two-thr',
          title: L('Мигание у порога', 'Шек маңындағы жыпылықтау', 'Flicker at the threshold'),
          task: L('Уровень постоял у 590, потом поднялся до 700 и упал до 500. Задай ON и OFF так, чтобы индикатор переключился ровно 2 раза.', 'Деңгей 590-да тұрып, кейін 700-ге көтеріліп, 500-ге түсті. Индикатор дәл 2 рет ауысатындай ON мен OFF бер.', 'The level stayed at 590, then rose to 700 and dropped to 500. Set ON and OFF so the indicator switches exactly twice.'),
          scene: sig({ level: 400, steps: [[1, 590], [3, 700], [4.5, 500]], noise: 25, thr: 600 }),
          program: prog(filt({ n: 4, on: 600, off: 600 })),
          predict: { label: L('Сколько раз переключится индикатор с одним порогом 600?', 'Бір 600 шегімен индикатор неше рет ауысады?', 'How many times will the indicator switch with a single 600 threshold?'), unit: '', compare: 'toggles' },
          checks: [metric('falseToggles', { eq: 0 }), metric('ledRight', { eq: true }), metric('stepDelayMs', { max: 200 })],
          hints: [
            L('При 590 шум ±25 то и дело перескакивает 600.', '590-да ±25 шу 600-ден анда-санда секіріп өтеді.', 'At 590 the ±25 noise keeps jumping over 600.'),
            L('ON должен быть выше 590 + шум после фильтра, OFF — ниже, но выше 500.', 'ON сүзгіден кейінгі 590 + шудан жоғары, OFF — төмен, бірақ 500-ден жоғары болуы керек.', 'ON must be above 590 + filtered noise, OFF below it but above 500.'),
            L('ON = 630, OFF = 560.', 'ON = 630, OFF = 560.', 'ON = 630, OFF = 560.'),
          ],
          reference: cfg(filt({ n: 4, on: 630, off: 560 })),
          wrong: bad(filt({ n: 4, on: 600, off: 600 }), L('Один порог: 10 ложных переключений.', 'Бір шек: 10 жалған ауысу.', 'One threshold: 10 false switches.')),
          wrongs: [bad(filt({ n: 4, on: 630, off: 490 }), L('OFF = 490 ниже 500: индикатор не выключается в конце.', 'OFF = 490 500-ден төмен: соңында индикатор өшпейді.', 'OFF = 490 is below 500: the indicator does not turn off at the end.'))],
          alt: [cfg(filt({ n: 4, on: 660, off: 540 }))],
          skill: 'conditions',
        }),
        choice('state', L('Уровень 600 между OFF = 560 и ON = 630. Горит ли индикатор?', 'Деңгей 600 OFF = 560 мен ON = 630 арасында. Индикатор жанып тұр ма?', 'The level 600 is between OFF = 560 and ON = 630. Is the indicator on?'), [
          L('Зависит от того, что было раньше', 'Бұрын не болғанына байланысты', 'It depends on what happened before'),
          L('Всегда горит', 'Әрқашан жанады', 'Always on'),
          L('Никогда не горит', 'Ешқашан жанбайды', 'Never on'),
        ], 0, L('Внутри зоны состояние не меняется — индикатор «помнит» прошлое. Это и есть гистерезис.', 'Аймақ ішінде күй өзгермейді — индикатор өткенді «есте сақтайды». Бұл гистерезис.', 'Inside the zone the state does not change — the indicator “remembers” the past. That is hysteresis.'), 'conditions'),
        numberQuiz('flicker', L('Шум после фильтра ±25, уровень стоит на 590, порог 600. Насколько уровень может подняться над порогом?', 'Сүзгіден кейінгі шу ±25, деңгей 590-да тұр, шек 600. Деңгей шектен қаншаға көтеріле алады?', 'Filtered noise is ±25, the level sits at 590, the threshold is 600. How far above the threshold can the level go?'), 15, 0, undefined, L('590 + 25 = 615 — на 15 выше порога, поэтому ON нужно ставить выше 615.', '590 + 25 = 615 — шектен 15-ке жоғары, сондықтан ON-ды 615-тен жоғары қою керек.', '590 + 25 = 615 — 15 above the threshold, so ON must be above 615.'), 'data'),
      ],
    },
    // 10
    {
      title: L('Гистерезис', 'Гистерезис', 'Hysteresis'),
      goal: L('Подобрать ширину гистерезиса под шум ±40: ни одного ложного переключения и задержка ≤ 300 мс на двух баках.', '±40 шуға гистерезис енін таңдау: екі бакта бірде-бір жалған ауысу жоқ және кідіріс ≤ 300 мс.', 'Fit the hysteresis width to ±40 noise: no false switches and a delay ≤ 300 ms on two tanks.'),
      summary: L('Зона должна быть шире размаха шума после фильтра, но уже разницы между настоящими уровнями. Слишком узкая — мигание, слишком широкая — индикатор не замечает реальных изменений.', 'Аймақ сүзгіден кейінгі шу құлашынан кең, бірақ нағыз деңгейлер айырмасынан тар болуы керек. Тым тар — жыпылықтау, тым кең — индикатор нақты өзгерістерді байқамайды.', 'The zone must be wider than the filtered noise range but narrower than the difference between real levels. Too narrow — flicker; too wide — the indicator misses real changes.'),
      minutes: 12,
      practice: 16,
      skills: ['conditions', 'data'],
      steps: [
        lab({
          id: 'hyst',
          title: L('Два бака, один скетч', 'Екі бак, бір скетч', 'Two tanks, one sketch'),
          task: L('Шум ±40. Подбери ON и OFF так, чтобы на обоих баках не было ложных переключений, а каждое настоящее изменение замечалось за ≤ 300 мс.', 'Шу ±40. Екі бакта да жалған ауысу болмайтындай, ал әр нағыз өзгеріс ≤ 300 мс ішінде байқалатындай ON мен OFF таңда.', 'Noise is ±40. Pick ON and OFF so neither tank has false switches and every real change is noticed within ≤ 300 ms.'),
          scene: sig({ noise: 40, thr: 600 }),
          variants: [{ level: 400, steps: [[1, 590], [3, 700], [4.5, 500]] }, { level: 450, steps: [[1.2, 575], [2.6, 690], [3.8, 520]] }],
          variantLabels: [L('Бак 1', '1-бак', 'Tank 1'), L('Бак 2, другие уровни', '2-бак, басқа деңгейлер', 'Tank 2, other levels')],
          program: prog(filt({ n: 4, on: 600, off: 600 })),
          predict: { label: L('Сколько ложных переключений даст один порог 600 на первом баке?', '600 бір шегі бірінші бакта неше жалған ауысу береді?', 'How many false switches will a single 600 threshold give on the first tank?'), unit: '', compare: 'falseToggles' },
          checks: [metric('falseToggles', { eq: 0 }), metric('stepDelayMs', { max: 300 }), metric('ledRight', { eq: true })],
          hints: [
            L('Найди уровни, которые не должны включать тревогу (590, 575), и уровни, которые должны её выключать (500, 520).', 'Дабылды қоспауы тиіс деңгейлерді (590, 575) және оны өшіруі тиіс деңгейлерді (500, 520) тап.', 'Find the levels that must not raise the alarm (590, 575) and those that must clear it (500, 520).'),
            L('После среднего по 4 шум около ±25: ON выше 590 + 25, OFF выше 520 + 25.', '4 бойынша орташадан кейін шу шамамен ±25: ON 590 + 25-тен жоғары, OFF 520 + 25-тен жоғары.', 'After an average of 4 the noise is about ±25: ON above 590 + 25, OFF above 520 + 25.'),
            L('ON = 630, OFF = 560.', 'ON = 630, OFF = 560.', 'ON = 630, OFF = 560.'),
          ],
          reference: cfg(filt({ n: 4, on: 630, off: 560 })),
          wrong: bad(filt({ n: 4, on: 600, off: 600 }), L('Без зоны шум даёт ложные переключения.', 'Аймақсыз шу жалған ауысулар береді.', 'Without a zone the noise gives false switches.')),
          wrongs: [bad(filt({ n: 4, on: 615, off: 590 }), L('Зона 590…615 уже размаха шума: на первом баке ложные переключения.', '590…615 аймағы шу құлашынан тар: бірінші бакта жалған ауысулар.', 'The 590…615 zone is narrower than the noise range: false switches on the first tank.'))],
          alt: [cfg(filt({ n: 4, on: 640, off: 550 }))],
          skill: 'conditions',
        }),
        numberQuiz('width', L('ON = 630, OFF = 560. Какая ширина зоны гистерезиса?', 'ON = 630, OFF = 560. Гистерезис аймағының ені қандай?', 'ON = 630, OFF = 560. What is the width of the hysteresis zone?'), 70, 0, undefined, L('630 − 560 = 70 кодов — больше размаха шума после фильтра (~50).', '630 − 560 = 70 код — сүзгіден кейінгі шу құлашынан (~50) көп.', '630 − 560 = 70 codes — more than the filtered noise range (~50).'), 'data'),
        choice('too-wide', L('Что будет, если сделать зону 400…800?', 'Аймақты 400…800 етсе не болады?', 'What happens with a zone of 400…800?'), [
          L('Индикатор перестанет замечать настоящие изменения', 'Индикатор нағыз өзгерістерді байқамай қалады', 'The indicator stops noticing real changes'),
          L('Станет ещё надёжнее', 'Одан да сенімді болады', 'It becomes even more reliable'),
          L('Задержка уменьшится', 'Кідіріс азаяды', 'The delay shrinks'),
        ], 0, L('Уровень 700 не дотянется до 800 — тревога не включится. Зона шире шума, но уже разницы уровней.', '700 деңгейі 800-ге жетпейді — дабыл қосылмайды. Аймақ шудан кең, бірақ деңгейлер айырмасынан тар.', 'A level of 700 never reaches 800 — the alarm never sounds. The zone is wider than noise but narrower than the level difference.'), 'conditions'),
      ],
    },
    // 11
    {
      title: L('Обрыв измерения', 'Өлшеу үзілуі', 'A broken measurement'),
      goal: L('При обрыве провода (код 1023) печатать ERR и не трогать индикатор.', 'Сым үзілгенде (1023 коды) ERR басу және индикаторға тимеу.', 'On a broken wire (code 1023) print ERR and leave the indicator alone.'),
      summary: L('Оборванный датчик выдаёт 1023 — фильтр честно усредняет «полный бак» и включает тревогу. Невозможное значение нужно ловить до фильтра и сообщать об ошибке.', 'Үзілген датчик 1023 береді — сүзгі «толы бакты» адал орташалап, дабылды қосады. Мүмкін емес мәнді сүзгіге дейін ұстап, қате туралы хабарлау керек.', 'A broken sensor gives 1023 — the filter honestly averages a “full tank” and raises the alarm. An impossible value must be caught before the filter and reported as an error.'),
      minutes: 12,
      practice: 15,
      skills: ['conditions', 'microcontrollers'],
      steps: [
        lab({
          id: 'gap',
          title: L('Отошёл разъём', 'Ажыратқыш шығып кетті', 'A loose connector'),
          task: L('С 1,5 по 2,5 с разъём датчика отходит. Добавь проверку: при 1023 печатай ERR и пропускай фильтр. Проверь на втором баке.', '1,5-тен 2,5 с-қа дейін датчик ажыратқышы шығып кетеді. Тексеріс қос: 1023 кезінде ERR бас және сүзгіні өткізіп жібер. Екінші бакта тексер.', 'From 1.5 to 2.5 s the sensor connector comes loose. Add a check: at 1023 print ERR and skip the filter. Check on the second tank.'),
          scene: sig({ noise: 5, thr: 550 }),
          variants: [{ level: 420, steps: [[3.5, 700]], gap: [1.5, 2.5] }, { level: 380, steps: [[1, 640], [2.2, 380]], gap: [3, 3.8] }],
          variantLabels: [L('Бак 1', '1-бак', 'Tank 1'), L('Бак 2', '2-бак', 'Tank 2')],
          program: prog(filt({ n: 4, median: true, on: 550 })),
          predict: { label: L('Сколько ложных переключений вызовет обрыв?', 'Үзілу неше жалған ауысу тудырады?', 'How many false switches will the break cause?'), unit: '', compare: 'falseToggles' },
          checks: [metric('gapMissed', { eq: 0, fail: L('Во время обрыва печатаются числа вместо ERR.', 'Үзілу кезінде ERR орнына сандар басылады.', 'Numbers are printed instead of ERR during the break.') }), metric('falseErr', { eq: 0 }), metric('falseToggles', { eq: 0 })],
          hints: [
            L('Во время обрыва синяя линия уходит к 1023 и включает тревогу.', 'Үзілу кезінде көк сызық 1023-ке кетіп, дабылды қосады.', 'During the break the blue line goes to 1023 and raises the alarm.'),
            L('Проверку надо ставить сразу после analogRead, до медианы и среднего.', 'Тексерісті analogRead-тен кейін бірден, медиана мен орташаға дейін қою керек.', 'Put the check right after analogRead, before the median and the average.'),
            L('if (raw >= 1023) { Serial.println("ERR"); return; }', 'if (raw >= 1023) { Serial.println("ERR"); return; }', 'if (raw >= 1023) { Serial.println("ERR"); return; }'),
          ],
          reference: cfg(filt({ n: 4, median: true, on: 550, gap: true })),
          wrong: bad(filt({ n: 4, median: true, on: 550 }), L('Обрыв принят за полный бак: ложная тревога.', 'Үзілу толы бак деп қабылданды: жалған дабыл.', 'The break was taken for a full tank: a false alarm.')),
          skill: 'conditions',
        }),
        choice('where', L('Почему проверку обрыва ставят до фильтра, а не после?', 'Неге үзілу тексерісін сүзгіден кейін емес, алдын қояды?', 'Why is the break check placed before the filter, not after?'), [
          L('Фильтр смешает 1023 с нормальными отсчётами, и обрыв станет похож на рост уровня', 'Сүзгі 1023-ті қалыпты есептермен араластырады да, үзілу деңгей өсуіне ұқсайды', 'The filter mixes 1023 with normal readings and the break looks like a rising level'),
          L('Так короче код', 'Солай код қысқа', 'The code is shorter'),
          L('После фильтра 1023 не бывает', 'Сүзгіден кейін 1023 болмайды', 'There is no 1023 after the filter'),
        ], 0, L('После среднего значение 700 может быть и настоящим, и «половиной обрыва» — различить уже нельзя.', 'Орташадан кейін 700 мәні нағыз да, «үзілудің жартысы» да болуы мүмкін — ажырату мүмкін емес.', 'After averaging, 700 might be real or “half a break” — they can no longer be told apart.'), 'conditions'),
        numberQuiz('err-lines', L('Обрыв длится 1 с, период 20 мс. Сколько строк ERR напечатает правильный скетч?', 'Үзілу 1 с созылады, период 20 мс. Дұрыс скетч неше ERR жолын басады?', 'The break lasts 1 s, the period is 20 ms. How many ERR lines will a correct sketch print?'), 50, 1, undefined, L('1000 / 20 = 50 строк.', '1000 / 20 = 50 жол.', '1000 / 20 = 50 lines.'), 'data'),
      ],
    },
    // 12
    {
      title: L('Проект «Индикатор уровня»', '«Деңгей индикаторы» жобасы', 'Project “Level indicator”'),
      goal: L('Собрать индикатор уровня, который на трёх баках не даёт ложных переключений, замечает каждое изменение за ≤ 250 мс и сообщает об обрыве.', 'Үш бакта жалған ауысулар бермейтін, әр өзгерісті ≤ 250 мс ішінде байқайтын және үзілу туралы хабарлайтын деңгей индикаторын құрастыру.', 'Build a level indicator that gives no false switches on three tanks, notices every change within ≤ 250 ms and reports a break.'),
      summary: L('Каждый приём закрывает свою беду: медиана — выбросы, короткое среднее — шум без большой задержки, гистерезис — мигание у порога, проверка 1023 — обрыв.', 'Әр тәсіл өз бәлесін жабады: медиана — шығарындылар, қысқа орташа — үлкен кідіріссіз шу, гистерезис — шек маңындағы жыпылықтау, 1023 тексерісі — үзілу.', 'Each technique closes its own trouble: the median — spikes, a short average — noise without much delay, hysteresis — flicker at the threshold, the 1023 check — a break.'),
      minutes: 15,
      practice: 35,
      skills: ['data', 'conditions'],
      steps: [
        theory('brief', L('Требования', 'Талаптар', 'Requirements'), L(
          '1. **Ни одного** ложного переключения D13.\n2. Каждое настоящее пересечение порога — за **≤ 250 мс**.\n3. Обрыв (1023) — строки **ERR**, индикатор не трогать.\n4. Защита с числами: окно, пороги, задержка.\n\n| Бак | Что ждать |\n|---|---|\n| A | шум ±30, выбросы |\n| B | уровень у порога, обрыв |\n| C | короткие всплески |',
          '1. D13-тің **бірде-бір** жалған ауысуы жоқ.\n2. Шектің әр нағыз қиылысуы — **≤ 250 мс** ішінде.\n3. Үзілу (1023) — **ERR** жолдары, индикаторға тимеу.\n4. Сандармен қорғау: терезе, шектер, кідіріс.\n\n| Бак | Не күту керек |\n|---|---|\n| A | ±30 шу, шығарындылар |\n| B | шек маңындағы деңгей, үзілу |\n| C | қысқа серпілулер |',
          '1. **No** false switches of D13.\n2. Every real threshold crossing within **≤ 250 ms**.\n3. A break (1023) — **ERR** lines, leave the indicator alone.\n4. A defence with numbers: window, thresholds, delay.\n\n| Tank | What to expect |\n|---|---|\n| A | ±30 noise, spikes |\n| B | a level near the threshold, a break |\n| C | short bursts |',
        )),
        choice('order', L('В каком порядке обрабатывать отсчёт?', 'Есепті қандай ретпен өңдеу керек?', 'In what order should a reading be processed?'), [
          L('Проверка 1023 → медиана → среднее → гистерезис', '1023 тексерісі → медиана → орташа → гистерезис', 'The 1023 check → median → average → hysteresis'),
          L('Среднее → медиана → проверка 1023 → гистерезис', 'Орташа → медиана → 1023 тексерісі → гистерезис', 'Average → median → the 1023 check → hysteresis'),
          L('Гистерезис → среднее → медиана', 'Гистерезис → орташа → медиана', 'Hysteresis → average → median'),
        ], 0, L('Сначала отбросить невозможное, затем выбросы, затем шум, и только потом решать.', 'Алдымен мүмкін еместі тастау, сосын шығарындыларды, сосын шуды, тек содан кейін шешу.', 'First drop the impossible, then spikes, then noise, and only then decide.'), 'data'),
        lab({
          id: 'project',
          mode: 'project',
          title: L('Индикатор уровня', 'Деңгей индикаторы', 'Level indicator'),
          task: L('Стартовый индикатор — среднее по 16 и один порог. Пройди три бака, найди, где он ошибается, собери фильтр из нужных приёмов, проверь снова все баки и защити решение.', 'Бастапқы индикатор — 16 бойынша орташа және бір шек. Үш бактан өт, ол қай жерде қателесетінін тап, қажетті тәсілдерден сүзгі құрастыр, барлық бакты қайта тексер және шешімді қорға.', 'The starting indicator is an average of 16 and one threshold. Go through the three tanks, find where it errs, build a filter from the needed techniques, check every tank again and defend the solution.'),
          scene: sig({ thr: 600 }),
          variants: [
            { level: 450, steps: [[1.5, 760], [3.5, 450]], noise: 30, spikes: [[0.8, 1000], [2.6, 20], [4.2, 990]] },
            { level: 400, steps: [[1, 590], [3, 720], [4.4, 480]], noise: 25, gap: [1.8, 2.4] },
            { level: 420, steps: [[1.2, 740], [1.9, 420], [3.2, 740], [3.8, 420]], noise: 15, spikes: [[2.5, 1000]] },
          ],
          variantLabels: [L('Бак A', 'A бак', 'Tank A'), L('Бак B', 'B бак', 'Tank B'), L('Бак C', 'C бак', 'Tank C')],
          program: prog(filt({ n: 16, on: 600 })),
          checks: [
            metric('falseToggles', { eq: 0, fail: L('Есть ложные переключения.', 'Жалған ауысулар бар.', 'There are false switches.') }),
            metric('stepDelayMs', { max: 250 }),
            metric('ledRight', { eq: true }),
            metric('gapMissed', { eq: 0 }),
            metric('falseErr', { eq: 0 }),
            explainCheck(25),
          ],
          explain: {
            prompt: L('Защита: какие приёмы ты включил, какие окно и пороги выбрал и какую задержку измерил? Что случилось на каждом баке у стартового скетча?', 'Қорғау: қандай тәсілдерді қостың, қандай терезе мен шектерді таңдадың және қандай кідірісті өлшедің? Бастапқы скетчте әр бакта не болды?', 'Defence: which techniques did you turn on, which window and thresholds did you choose and what delay did you measure? What happened on each tank with the starting sketch?'),
            rubric: [
              L('Названы окно и пороги числами', 'Терезе мен шектер сандармен аталды', 'Window and thresholds are named in numbers'),
              L('Объяснена медиана против выбросов', 'Шығарындыларға қарсы медиана түсіндірілді', 'The median against spikes is explained'),
              L('Объяснена проверка обрыва', 'Үзілу тексерісі түсіндірілді', 'The break check is explained'),
              L('Названа измеренная задержка', 'Өлшенген кідіріс аталды', 'The measured delay is named'),
            ],
          },
          hints: [
            L('Прогони три бака на стартовом скетче: где мигание, где опоздание, где ложная тревога?', 'Үш бакты бастапқы скетчте өткіз: қай жерде жыпылықтау, қай жерде кешігу, қай жерде жалған дабыл?', 'Run the three tanks on the starting sketch: where is flicker, where lateness, where a false alarm?'),
            L('Окно 16 (320 мс) слишком длинное для бака C. Нужны 4–8 отсчётов, медиана и зона вокруг 600.', '16 терезе (320 мс) C бакы үшін тым ұзын. 4–8 есеп, медиана және 600 маңындағы аймақ керек.', 'A window of 16 (320 ms) is too long for tank C. You need 4–8 readings, a median and a zone around 600.'),
            L('N = 4, медиана, ON = 640, OFF = 560, проверка 1023.', 'N = 4, медиана, ON = 640, OFF = 560, 1023 тексерісі.', 'N = 4, median, ON = 640, OFF = 560, the 1023 check.'),
          ],
          reference: cfg(filt({ n: 4, median: true, on: 640, off: 560, gap: true }), { explain: 'Включил проверку 1023 с выводом ERR, медиану трёх против выбросов, среднее по четырём отсчётам и гистерезис: включение выше 640, выключение ниже 560. Задержка около 80 мс, ложных переключений нет ни на одном баке.' }),
          wrong: bad(filt({ n: 16, on: 600 }), L('Один порог и длинное окно: мигание у порога, опоздание на всплесках, обрыв принят за уровень.', 'Бір шек және ұзын терезе: шек маңында жыпылықтау, серпілулерде кешігу, үзілу деңгей деп қабылданды.', 'One threshold and a long window: flicker at the threshold, lateness on bursts, the break taken for a level.'), { explain: 'Длинное окно в шестнадцать отсчётов хорошо сглаживает шум, поэтому дополнительные пороги и проверки здесь не нужны, всё и так видно на графике.' }),
          wrongs: [bad(filt({ n: 4, median: true, on: 640, off: 560 }), L('Без проверки 1023 обрыв на баке B печатается числами.', '1023 тексерісінсіз B бакындағы үзілу сандармен басылады.', 'Without the 1023 check the break on tank B is printed as numbers.'), { explain: 'Медиана трёх, среднее по четырём и гистерезис 560 и 640 убирают все ложные переключения, а обрыв провода фильтр сам сгладит.' })],
          alt: [cfg(filt({ n: 6, median: true, on: 650, off: 550, gap: true }), { explain: 'Проверка 1023 печатает ERR при обрыве, медиана убирает одиночные выбросы, среднее по шести отсчётам гасит шум, гистерезис 550–650 убирает мигание. Задержка около 100 мс, ложных переключений нет.' })],
          skill: 'data',
        }),
      ],
    },
  ],
}
