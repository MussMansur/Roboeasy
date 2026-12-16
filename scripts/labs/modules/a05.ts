/** A05 "Encoders and speed" — the encoder scene: a wheel with a mark or a quadrature disk on pins 2/3, polling or the Enc interrupt model. */

import { L, type L3, type ModuleSrc, choice, explainCheck, lab, metric, numberQuiz, theory } from '../lib'

interface E {
  edges?: number        // EDGES constant
  win?: number          // WINDOW ms
  how?: 'level' | 'rising' | 'change' | 'both'   // polling count
  sign?: boolean        // sign by B
  enc?: boolean         // Enc library
  encMode?: 'CHANGE' | 'RISING'
  overflow?: boolean    // int math
  period?: boolean      // speed by period (Enc)
  timeout?: number      // ms, 0 = off (period)
  hold?: number         // µs inside noInterrupts (critical section)
  late?: boolean        // display delay between count and time
  atomic?: boolean      // count and time taken together
  delayMs?: number      // extra work in loop
  print?: number        // print period for period method, ms
}
const enc = (o: E = {}) => {
  const edges = o.edges ?? 20
  const win = o.win ?? 500
  if (o.period) {
    return `const long EDGES = ${edges};      // counted edges per turn
const long TIMEOUT = ${o.timeout ?? 0};       // ms without edges = stopped (0 - no check)
const int PRINT = ${o.print ?? 100};        // ms between lines
unsigned long t0 = 0;
long dir = 1;

void setup() {
  Serial.begin(9600);
  Enc.begin(CHANGE);
}

void loop() {
  if (millis() - t0 >= PRINT) {
    t0 += PRINT;
    long period = Enc.lastPeriod();     // us between the last two edges
    long c = Enc.read();              // edges since the last line, signed
    if (c > 0) dir = 1;
    if (c < 0) dir = -1;
    Enc.write(0);
    long rpm = 0;
    if (period > 0) rpm = dir * 60000000L / (EDGES * period);
    if (TIMEOUT > 0 && Enc.sinceEdge() > TIMEOUT * 1000L) rpm = 0;
    Serial.println(rpm);
  }
}
`
  }
  if (o.enc) {
    return `const long EDGES = ${edges};      // counted edges per turn
const long WINDOW = ${win};     // ms
unsigned long t0 = 0;
long prev = 0;
int frame = 0;

void setup() {
  Serial.begin(9600);
  Enc.begin(${o.encMode ?? 'CHANGE'});
  t0 = millis();
}

void loop() {
  if (millis() - t0 >= WINDOW) {
${o.hold ? `    noInterrupts();
    long c = Enc.read();
    delayMicroseconds(${o.hold});      // indicator update
    interrupts();
    unsigned long now = millis();` : o.late ? `    long c = Enc.read();
    frame++;
    if (frame % 2 == 0) delay(40);     // the display is redrawn every other line
    unsigned long now = millis();` : `    noInterrupts();
    long c = Enc.read();
    unsigned long now = millis();
    interrupts();`}
    long rpm = (c - prev) * 60000L / (EDGES * (long)(now - t0));
    prev = c;
    t0 = now;
    Serial.println(rpm);
  }
}
`
  }
  const how = o.how ?? 'change'
  const counter = how === 'level' ? `  if (a == HIGH) count++;` : how === 'rising' ? `  if (a == HIGH && lastA == LOW) count++;
  lastA = a;` : how === 'both' ? `  int b = digitalRead(ENC_B);
  if (a != lastA || b != lastB) count${o.sign ? ' += step(a, b)' : '++'};
  lastA = a;
  lastB = b;` : o.sign ? `  if (a != lastA) {
    if (digitalRead(ENC_B) != a) count++;
    else count--;
  }
  lastA = a;` : `  if (a != lastA) count++;
  lastA = a;`
  return `const ${o.overflow ? 'int' : 'long'} EDGES = ${edges};      // counted edges per turn
const ${o.overflow ? 'int' : 'long'} WINDOW = ${win};     // ms
${o.overflow ? 'int' : 'long'} count = 0;
int lastA = 0;
int lastB = 0;
unsigned long t0 = 0;

void setup() {
  Serial.begin(9600);
  pinMode(ENC_A, INPUT);
  pinMode(ENC_B, INPUT);
  lastA = digitalRead(ENC_A);
  lastB = digitalRead(ENC_B);
  t0 = millis();
}

void loop() {
  int a = digitalRead(ENC_A);
${counter}
${o.delayMs ? `  delay(${o.delayMs});\n` : ''}  if (millis() - t0 >= WINDOW) {
    ${o.overflow ? 'int rpm = count * 60 * 1000 / (EDGES * WINDOW);' : 'long rpm = count * 60000L / (EDGES * WINDOW);'}
    Serial.println(rpm);
    count = 0;
    t0 += WINDOW;
  }
}
`
}

const encS = (extra: Record<string, unknown> = {}) => ({ kind: 'encoder', ...extra })
const prog = (o: E) => ({ lang: 'arduino' as const, start: enc(o) })
const ok = (o: E, more: Record<string, unknown> = {}) => ({ config: { program: enc(o) }, ...more })
const bad = (o: E, why: L3, more: Record<string, unknown> = {}) => ({ config: { program: enc(o) }, why, ...more })
const errOk = (fail?: L3) => metric('maxErr', { max: 7, fail: fail ?? L('Показанная скорость расходится с настоящей.', 'Көрсетілген жылдамдық нақтысынан алшақ.', 'The shown speed differs from the real one.') })

const BENCH = L(
  '**Стенд.** Колесо на валу мотора, рядом датчик. Arduino Uno читает канал **A** (пин 2, `ENC_A`) и канал **B** (пин 3, `ENC_B`) функцией `digitalRead` — примерно тысячу раз в секунду, пока `loop()` ничем не занят. Скетч раз в окно печатает в Serial одно число — скорость в об/мин; лаборатория сравнивает его с настоящей скоростью колеса.\n\nКонтрольный опыт модуля: **20 учитываемых фронтов за оборот** и **30 фронтов за 0,5 с** дают **180 об/мин**.',
  '**Стенд.** Мотор білігіндегі доңғалақ, жанында датчик. Arduino Uno **A** арнасын (2-пин, `ENC_A`) және **B** арнасын (3-пин, `ENC_B`) `digitalRead` функциясымен оқиды — `loop()` бос болса, секундына шамамен мың рет. Скетч әр терезеде Serial-ға бір сан — айн/мин жылдамдықты басады; зертхана оны доңғалақтың нақты жылдамдығымен салыстырады.\n\nМодульдің бақылау тәжірибесі: **айналымға 20 есептелетін фронт** және **0,5 с-та 30 фронт** **180 айн/мин** береді.',
  '**The bench.** A wheel on the motor shaft with a sensor next to it. An Arduino Uno reads channel **A** (pin 2, `ENC_A`) and channel **B** (pin 3, `ENC_B`) with `digitalRead` — about a thousand times a second while `loop()` is otherwise idle. Once per window the sketch prints one number to Serial — the speed in rpm; the lab compares it with the wheel’s real speed.\n\nThe module’s control experiment: **20 counted edges per turn** and **30 edges in 0.5 s** give **180 rpm**.',
)

export const A05: ModuleSrc = {
  code: 'A05',
  family: 'arduino',
  track: 'ard-lab-a05',
  icon: 'Gauge',
  color: 'var(--blk-motion)',
  title: L('Энкодеры и скорость', 'Энкодерлер және жылдамдық', 'Encoders and speed'),
  description: L(
    'Энкодер на колесе: метка и импульсы за оборот, фронты, два канала и направление, модель прерывания, согласованное чтение, обороты в минуту без переполнения, скорость по периоду, нулевая скорость после остановки и потерянные импульсы.',
    'Доңғалақтағы энкодер: белгі және айналымдағы импульстер, фронттар, екі арна және бағыт, үзіліс моделі, келісілген оқу, толып кетусіз минуттағы айналым, период бойынша жылдамдық, тоқтағаннан кейінгі нөлдік жылдамдық және жоғалған импульстер.',
    'An encoder on a wheel: a mark and pulses per turn, edges, two channels and direction, an interrupt model, consistent reading, rpm without overflow, speed from the period, zero speed after a stop and lost pulses.',
  ),
  prerequisites: [],
  after: ['ard-lab-a04'],
  route: L('Arduino', 'Arduino', 'Arduino'),
  units: [L('Наблюдаем и строим модель', 'Бақылаймыз және модель құрамыз', 'Observe and model'), L('Собираем и программируем', 'Жинаймыз және бағдарламалаймыз', 'Build and program'), L('Испытываем и защищаем проект', 'Сынаймыз және жобаны қорғаймыз', 'Test and defend the project')],
  sim: 'encoder: колесо по профилю скорости (об/мин, знак — направление); одна метка (A HIGH на доле оборота) или диск со щелями и два канала в квадратуре (A пин 2, B пин 3, вперёд 00→10→11→01); все фронты A вычислены точно; опрос digitalRead около 1000 раз/с; учебная библиотека Enc — модель прерывания по A (CHANGE/RISING, знак по B, read/write/lastPeriod/sinceEdge), noInterrupts()/interrupts() с одним отложенным флагом; напечатанные числа сравниваются с настоящей скоростью вне 0,6 с после смены режима',
  project: { pass: 'На трёх участках со стоянками показана скорость со знаком (ошибка ≤ 7 об/мин), на стоянках — 0', catch: 'Счёт без канала B теряет знак; скорость по периоду без тайм-аута держит последнее значение после остановки' },
  lessons: [
    // 1
    {
      title: L('Метка на колесе', 'Доңғалақтағы белгі', 'A mark on the wheel'),
      goal: L('Посчитать обороты по одной метке: считать появления метки, а не проходы цикла, пока она видна.', 'Бір белгі бойынша айналымдарды санау: белгі көрінгенде цикл өтулерін емес, белгінің пайда болуын санау.', 'Count turns by one mark: count the mark’s appearances, not loop passes while it is visible.'),
      summary: L('Метка занимает десятую часть оборота. Пока она под датчиком, `digitalRead` возвращает HIGH сотни раз подряд. Один оборот — это одно появление метки: переход LOW → HIGH, то есть передний фронт.', 'Белгі айналымның оннан бір бөлігін алады. Ол датчик астында болғанда `digitalRead` қатарынан жүздеген рет HIGH қайтарады. Бір айналым — белгінің бір рет пайда болуы: LOW → HIGH ауысуы, яғни алдыңғы фронт.', 'The mark takes a tenth of a turn. While it is under the sensor, `digitalRead` returns HIGH hundreds of times in a row. One turn is one appearance of the mark: a LOW → HIGH change, that is a rising edge.'),
      minutes: 10,
      practice: 15,
      skills: ['microcontrollers'],
      steps: [
        theory('bench', L('Стенд', 'Стенд', 'The bench'), BENCH),
        lab({
          id: 'mark',
          title: L('Метка и уровень', 'Белгі және деңгей', 'The mark and the level'),
          task: L('Колесо крутится со скоростью 120 об/мин. Скетч показывает тысячи оборотов. Исправь счёт так, чтобы каждое появление метки давало один импульс.', 'Доңғалақ 120 айн/мин жылдамдықпен айналады. Скетч мыңдаған айналым көрсетеді. Белгінің әр пайда болуы бір импульс беретіндей санауды түзет.', 'The wheel turns at 120 rpm. The sketch shows thousands of rpm. Fix the counting so each appearance of the mark gives one pulse.'),
          scene: encS({ mark: true, duty: 0.1, profile: [[0, 120]], duration: 5 }),
          program: prog({ how: 'level', edges: 1, win: 1000 }),
          predict: { label: L('Что покажет скетч, который считает каждый проход с HIGH?', 'HIGH бар әр өтуді санайтын скетч нені көрсетеді?', 'What will a sketch counting every pass with HIGH show?'), unit: 'rpm', compare: 'lastRpm' },
          checks: [errOk()],
          hints: [
            L('Пока метка под датчиком, цикл проходит около ста раз.', 'Белгі датчик астында болғанда цикл шамамен жүз рет өтеді.', 'While the mark is under the sensor the loop runs about a hundred times.'),
            L('Запоминай прошлое значение в lastA.', 'Алдыңғы мәнді lastA-да сақта.', 'Remember the previous value in lastA.'),
            L('if (a == HIGH && lastA == LOW) count++; lastA = a;', 'if (a == HIGH && lastA == LOW) count++; lastA = a;', 'if (a == HIGH && lastA == LOW) count++; lastA = a;'),
          ],
          reference: ok({ how: 'rising', edges: 1, win: 1000 }),
          wrong: bad({ how: 'level', edges: 1, win: 1000 }, L('Счёт проходов цикла, а не меток.', 'Белгілерді емес, цикл өтулерін санау.', 'Counting loop passes, not marks.')),
          skill: 'microcontrollers',
        }),
        numberQuiz('per-s', L('Колесо 120 об/мин. Сколько раз в секунду появляется метка?', 'Доңғалақ 120 айн/мин. Белгі секундына неше рет пайда болады?', 'A wheel at 120 rpm. How many times a second does the mark appear?'), 2, 0, undefined, L('120 / 60 = 2.', '120 / 60 = 2.', '120 / 60 = 2.'), 'microcontrollers'),
      ],
    },
    // 2
    {
      title: L('Импульсы за оборот', 'Айналымдағы импульстер', 'Pulses per turn'),
      goal: L('Согласовать константу импульсов за оборот с тем, что скетч действительно считает.', 'Айналымдағы импульстер константасын скетч шын мәнінде санайтын нәрсемен келістіру.', 'Match the pulses-per-turn constant to what the sketch really counts.'),
      summary: L('Диск энкодера имеет 10 щелей. Канал A даёт 10 передних и 10 задних фронтов за оборот. Если скетч считает только передние, в формуле должно стоять 10, а не 20 — иначе скорость окажется вдвое меньше.', 'Энкодер дискісінде 10 саңылау бар. A арнасы айналымға 10 алдыңғы және 10 артқы фронт береді. Скетч тек алдыңғыларды санаса, формулада 20 емес, 10 тұруы керек — әйтпесе жылдамдық екі есе аз болады.', 'The encoder disk has 10 slots. Channel A gives 10 rising and 10 falling edges per turn. If the sketch counts only rising ones, the formula must use 10, not 20 — otherwise the speed comes out half.'),
      minutes: 10,
      practice: 15,
      skills: ['microcontrollers'],
      steps: [
        lab({
          id: 'ppr',
          title: L('Скорость вдвое меньше', 'Жылдамдық екі есе аз', 'Half the speed'),
          task: L('Колесо крутится 180 об/мин, а скетч показывает 90. Найди, что не так в константах, и исправь.', 'Доңғалақ 180 айн/мин айналады, ал скетч 90 көрсетеді. Константалардағы қатені тауып, түзет.', 'The wheel turns at 180 rpm, but the sketch shows 90. Find what is wrong in the constants and fix it.'),
          scene: encS({ slots: 10, profile: [[0, 180]], duration: 5 }),
          program: prog({ how: 'rising', edges: 20 }),
          predict: { label: L('Что покажет скетч?', 'Скетч нені көрсетеді?', 'What will the sketch show?'), unit: 'rpm', compare: 'lastRpm' },
          checks: [errOk()],
          hints: [
            L('Скетч считает только переходы LOW → HIGH.', 'Скетч тек LOW → HIGH ауысуларын санайды.', 'The sketch counts only LOW → HIGH changes.'),
            L('Передних фронтов за оборот столько же, сколько щелей.', 'Айналымдағы алдыңғы фронттар саңылаулар санындай.', 'Rising edges per turn equal the number of slots.'),
            L('EDGES = 10.', 'EDGES = 10.', 'EDGES = 10.'),
          ],
          reference: ok({ how: 'rising', edges: 10 }),
          wrong: bad({ how: 'rising', edges: 20 }, L('Константа не совпадает со счётом.', 'Константа санаумен сәйкес емес.', 'The constant does not match the counting.')),
          alt: [ok({ how: 'change', edges: 20 })],
          skill: 'microcontrollers',
        }),
        numberQuiz('ppr-n', L('Диск с 24 щелями, считаются оба фронта канала A. Сколько импульсов за оборот?', '24 саңылаулы диск, A арнасының екі фронты да саналады. Айналымға неше импульс?', 'A disk with 24 slots, both edges of channel A counted. How many pulses per turn?'), 48, 0, undefined, L('24 · 2 = 48.', '24 · 2 = 48.', '24 · 2 = 48.'), 'microcontrollers'),
        choice('const', L('Где ошибка «скорость вдвое меньше» встречается чаще всего?', '«Жылдамдық екі есе аз» қатесі көбінесе қайда кездеседі?', 'Where does the “half speed” mistake usually hide?'), [
          L('В числе импульсов за оборот, не совпадающем со способом счёта', 'Санау тәсілімен сәйкес келмейтін айналымдағы импульстер санында', 'In a pulses-per-turn number that does not match the counting method'),
          L('В Serial.begin', 'Serial.begin-де', 'In Serial.begin'),
          L('В питании', 'Қоректенуде', 'In the power supply'),
        ], 0, L('Константа и счёт описывают одно и то же — они должны совпадать.', 'Константа мен санау бір нәрсені сипаттайды — олар сәйкес болуы керек.', 'The constant and the counting describe the same thing — they must match.'), 'microcontrollers'),
      ],
    },
    // 3
    {
      title: L('Фронты и счёт', 'Фронттар және санау', 'Edges and counting'),
      goal: L('Считать оба фронта канала A, чтобы точность за окно 0,5 с была не хуже 7 об/мин.', '0,5 с терезеде дәлдік 7 айн/мин-нан нашар болмауы үшін A арнасының екі фронтын да санау.', 'Count both edges of channel A so the accuracy over a 0.5 s window is within 7 rpm.'),
      summary: L('За окно скетч насчитывает целое число фронтов, поэтому скорость меняется ступенями: шаг = 60 / (фронтов за оборот · окно). При 10 фронтах и окне 0,5 с шаг 12 об/мин, при 20 — 6 об/мин. Контрольный опыт: 30 фронтов за 0,5 с при 20 на оборот — 180 об/мин.', 'Терезеде скетч бүтін сан фронт санайды, сондықтан жылдамдық баспалдақпен өзгереді: қадам = 60 / (айналымдағы фронттар · терезе). 10 фронт пен 0,5 с терезеде қадам 12 айн/мин, 20-да — 6 айн/мин. Бақылау тәжірибесі: айналымға 20 болғанда 0,5 с-та 30 фронт — 180 айн/мин.', 'Over a window the sketch counts a whole number of edges, so the speed changes in steps: step = 60 / (edges per turn · window). With 10 edges and a 0.5 s window the step is 12 rpm, with 20 it is 6 rpm. The control experiment: 30 edges in 0.5 s with 20 per turn — 180 rpm.'),
      minutes: 11,
      practice: 15,
      skills: ['microcontrollers', 'data'],
      steps: [
        lab({
          id: 'edges',
          title: L('Ступени скорости', 'Жылдамдық баспалдақтары', 'Speed steps'),
          task: L('Контрольный опыт (180 об/мин) и второй вариант (170 об/мин). Сделай счёт таким, чтобы ошибка была не больше 7 об/мин в обоих.', 'Бақылау тәжірибесі (180 айн/мин) және екінші нұсқа (170 айн/мин). Екеуінде де қате 7 айн/мин-нан аспайтындай санауды жаса.', 'The control experiment (180 rpm) and a second variant (170 rpm). Make the counting accurate within 7 rpm in both.'),
          scene: encS({ slots: 10, duration: 5 }),
          variants: [{ profile: [[0, 180]] }, { profile: [[0, 170]] }],
          variantLabels: [L('180 об/мин', '180 айн/мин', '180 rpm'), L('170 об/мин', '170 айн/мин', '170 rpm')],
          program: prog({ how: 'rising', edges: 10 }),
          predict: { label: L('Какую наибольшую ошибку даст счёт только передних фронтов?', 'Тек алдыңғы фронттарды санау ең үлкен қандай қате береді?', 'What largest error will counting only rising edges give?'), unit: 'rpm', compare: 'maxErr' },
          checks: [errOk(L('Шаг скорости слишком крупный.', 'Жылдамдық қадамы тым үлкен.', 'The speed step is too coarse.'))],
          hints: [
            L('При 170 об/мин шаг 12 об/мин даёт ошибку до 12.', '170 айн/мин-да 12 айн/мин қадам 12-ге дейін қате береді.', 'At 170 rpm a 12 rpm step gives errors up to 12.'),
            L('Считай каждую смену уровня A, а не только подъём.', 'Тек көтерілуді емес, A деңгейінің әр ауысуын сана.', 'Count every change of A, not only the rise.'),
            L('if (a != lastA) count++; и EDGES = 20.', 'if (a != lastA) count++; және EDGES = 20.', 'if (a != lastA) count++; and EDGES = 20.'),
          ],
          reference: ok({ how: 'change', edges: 20 }),
          wrong: bad({ how: 'rising', edges: 10 }, L('Шаг 12 об/мин.', '12 айн/мин қадам.', 'A 12 rpm step.')),
          wrongs: [bad({ how: 'rising', edges: 20 }, L('Константа не совпадает со счётом.', 'Константа санаумен сәйкес емес.', 'The constant does not match the counting.'))],
          skill: 'microcontrollers',
        }),
        numberQuiz('ce', L('Контрольный опыт: 20 фронтов за оборот, 30 фронтов за 0,5 с. Сколько об/мин?', 'Бақылау тәжірибесі: айналымға 20 фронт, 0,5 с-та 30 фронт. Неше айн/мин?', 'Control experiment: 20 edges per turn, 30 edges in 0.5 s. How many rpm?'), 180, 0, L('об/мин', 'айн/мин', 'rpm'), L('30 / 20 = 1,5 оборота за 0,5 с → 3 об/с → 180 об/мин.', '30 / 20 = 0,5 с-та 1,5 айналым → 3 айн/с → 180 айн/мин.', '30 / 20 = 1.5 turns in 0.5 s → 3 turns/s → 180 rpm.'), 'data'),
        choice('res', L('Как уменьшить шаг скорости, не меняя диск?', 'Дискіні ауыстырмай жылдамдық қадамын қалай кішірейтуге болады?', 'How to make the speed step finer without changing the disk?'), [
          L('Считать больше фронтов за оборот или удлинить окно', 'Айналымға көбірек фронт санау немесе терезені ұзарту', 'Count more edges per turn or lengthen the window'),
          L('Чаще печатать', 'Жиірек басу', 'Print more often'),
          L('Уменьшить EDGES', 'EDGES-ті азайту', 'Lower EDGES'),
        ], 0, L('Шаг = 60 / (фронтов · окно).', 'Қадам = 60 / (фронттар · терезе).', 'Step = 60 / (edges · window).'), 'data'),
      ],
    },
    // 4
    {
      title: L('Два канала', 'Екі арна', 'Two channels'),
      goal: L('Считать фронты обоих каналов, чтобы на малой скорости шаг измерения уменьшился вдвое.', 'Төмен жылдамдықта өлшеу қадамы екі есе азаюы үшін екі арнаның фронттарын санау.', 'Count the edges of both channels so the measurement step halves at low speed.'),
      summary: L('Канал B сдвинут на четверть щели. Вместе A и B дают 4 фронта на щель: 40 на оборот у диска с 10 щелями. На 30 об/мин за окно 0,25 с это 5 фронтов вместо 2–3 — показания перестают прыгать.', 'B арнасы саңылаудың ширегіне ығысқан. A мен B бірге саңылауға 4 фронт береді: 10 саңылаулы дискте айналымға 40. 30 айн/мин-да 0,25 с терезеде бұл 2–3 орнына 5 фронт — көрсеткіштер секіруін тоқтатады.', 'Channel B is shifted by a quarter of a slot. Together A and B give 4 edges per slot: 40 per turn for a 10-slot disk. At 30 rpm over a 0.25 s window that is 5 edges instead of 2–3 — the readings stop jumping.'),
      minutes: 11,
      practice: 15,
      skills: ['microcontrollers'],
      steps: [
        lab({
          id: 'two',
          title: L('Медленное колесо', 'Баяу доңғалақ', 'A slow wheel'),
          task: L('Колесо 30 об/мин, окно 0,25 с. Показания прыгают между 24 и 36. Считай фронты обоих каналов и добейся ошибки не больше 3 об/мин.', 'Доңғалақ 30 айн/мин, терезе 0,25 с. Көрсеткіштер 24 пен 36 арасында секіреді. Екі арнаның фронттарын санап, қатені 3 айн/мин-нан асырма.', 'The wheel is at 30 rpm, the window 0.25 s. Readings jump between 24 and 36. Count the edges of both channels and keep the error within 3 rpm.'),
          scene: encS({ slots: 10, profile: [[0, 30]], duration: 5 }),
          program: prog({ how: 'change', edges: 20, win: 250 }),
          predict: { label: L('Какая наибольшая ошибка при счёте только A?', 'Тек A санағанда ең үлкен қате қандай?', 'What is the largest error counting A only?'), unit: 'rpm', compare: 'maxErr' },
          checks: [metric('maxErr', { max: 3, fail: L('Шаг измерения слишком крупный.', 'Өлшеу қадамы тым үлкен.', 'The measurement step is too coarse.') })],
          hints: [
            L('Читай и B: int b = digitalRead(ENC_B);', 'B-ны да оқы: int b = digitalRead(ENC_B);', 'Read B as well: int b = digitalRead(ENC_B);'),
            L('Считай, если изменился A или B; запоминай оба.', 'A немесе B өзгерсе, сана; екеуін де есте сақта.', 'Count if A or B changed; remember both.'),
            L('EDGES = 40.', 'EDGES = 40.', 'EDGES = 40.'),
          ],
          reference: ok({ how: 'both', edges: 40, win: 250 }),
          wrong: bad({ how: 'change', edges: 20, win: 250 }, L('Только канал A: шаг 12 об/мин.', 'Тек A арнасы: 12 айн/мин қадам.', 'Channel A only: a 12 rpm step.')),
          wrongs: [bad({ how: 'both', edges: 20, win: 250 }, L('Фронтов 40, а в формуле 20.', 'Фронттар 40, ал формулада 20.', '40 edges, but 20 in the formula.'))],
          skill: 'microcontrollers',
        }),
        numberQuiz('step', L('40 фронтов за оборот, окно 0,25 с. Каков шаг скорости, об/мин?', 'Айналымға 40 фронт, терезе 0,25 с. Жылдамдық қадамы қандай, айн/мин?', '40 edges per turn, a 0.25 s window. What is the speed step, rpm?'), 6, 0, L('об/мин', 'айн/мин', 'rpm'), L('60 / (40 · 0,25) = 6.', '60 / (40 · 0,25) = 6.', '60 / (40 · 0.25) = 6.'), 'data'),
        choice('why-b', L('Зачем второй канал, если и одного хватает для скорости?', 'Жылдамдыққа бір арна жетсе, екінші арна не үшін керек?', 'Why a second channel if one is enough for speed?'), [
          L('Он даёт направление и вдвое больше фронтов', 'Ол бағыт және екі есе көп фронт береді', 'It gives direction and twice the edges'),
          L('Для надёжности питания', 'Қоректену сенімділігі үшін', 'For power reliability'),
          L('Ни за чем', 'Ешнәрсе үшін', 'For nothing'),
        ], 0, L('Квадратура — это и знак, и точность.', 'Квадратура — таңба да, дәлдік те.', 'Quadrature is both sign and precision.'), 'microcontrollers'),
      ],
    },
    // 5
    {
      title: L('Направление', 'Бағыт', 'Direction'),
      goal: L('Определять знак скорости по каналу B: вперёд — плюс, назад — минус.', 'Жылдамдық таңбасын B арнасы бойынша анықтау: алға — плюс, артқа — минус.', 'Find the sign of the speed from channel B: forward plus, backward minus.'),
      summary: L('Когда колесо крутится вперёд, A меняется раньше B, и в момент смены A уровень B отличается от нового A. Назад — наоборот: B уже равен новому A. Правило: если после смены A уровень B ≠ A — шаг вперёд, иначе назад.', 'Доңғалақ алға айналғанда A B-дан бұрын өзгереді және A ауысқан сәтте B деңгейі жаңа A-дан өзгеше. Артқа — керісінше: B жаңа A-ға тең. Ереже: A ауысқаннан кейін B ≠ A болса — алға қадам, әйтпесе артқа.', 'When the wheel turns forward, A changes before B, and at the moment A changes the level of B differs from the new A. Backward it is the opposite: B already equals the new A. The rule: if B ≠ A after A changes — a step forward, otherwise backward.'),
      minutes: 11,
      practice: 15,
      skills: ['microcontrollers', 'conditions'],
      steps: [
        lab({
          id: 'dir',
          title: L('Реверс', 'Реверс', 'Reverse'),
          task: L('Колесо крутится 120 об/мин вперёд, на 2,5 с переключается на 120 об/мин назад. Скетч показывает 120 всё время. Добавь знак.', 'Доңғалақ 120 айн/мин алға айналады, 2,5 с-та 120 айн/мин артқа ауысады. Скетч үнемі 120 көрсетеді. Таңба қос.', 'The wheel turns forward at 120 rpm and switches to 120 rpm backward at 2.5 s. The sketch shows 120 all the time. Add the sign.'),
          scene: encS({ slots: 10, profile: [[0, 120], [2.5, -120]], duration: 5 }),
          program: prog({ how: 'change' }),
          predict: { label: L('Что покажет скетч после реверса?', 'Реверстен кейін скетч нені көрсетеді?', 'What will the sketch show after the reverse?'), unit: 'rpm', compare: 'lastRpm' },
          checks: [metric('signOk', { eq: true, fail: L('Знак скорости неверен.', 'Жылдамдық таңбасы қате.', 'The speed sign is wrong.') }), errOk()],
          hints: [
            L('В момент смены A прочитай B.', 'A ауысқан сәтте B-ны оқы.', 'Read B at the moment A changes.'),
            L('B ≠ A — вперёд, count++; иначе назад, count--.', 'B ≠ A — алға, count++; әйтпесе артқа, count--.', 'B ≠ A — forward, count++; otherwise backward, count--.'),
            L('if (a != lastA) { if (digitalRead(ENC_B) != a) count++; else count--; }', 'if (a != lastA) { if (digitalRead(ENC_B) != a) count++; else count--; }', 'if (a != lastA) { if (digitalRead(ENC_B) != a) count++; else count--; }'),
          ],
          reference: ok({ how: 'change', sign: true }),
          wrong: bad({ how: 'change' }, L('Без знака назад не отличить от вперёд.', 'Таңбасыз артқа алғадан ажыратылмайды.', 'Without the sign backward looks like forward.')),
          skill: 'microcontrollers',
        }),
        choice('seq', L('Вперёд состояния (A, B) идут 00 → 10 → 11 → 01. Как идут назад?', 'Алға (A, B) күйлері 00 → 10 → 11 → 01 жүреді. Артқа қалай жүреді?', 'Forward the (A, B) states go 00 → 10 → 11 → 01. How do they go backward?'), [
          L('00 → 01 → 11 → 10', '00 → 01 → 11 → 10', '00 → 01 → 11 → 10'),
          L('00 → 10 → 11 → 01', '00 → 10 → 11 → 01', '00 → 10 → 11 → 01'),
          L('00 → 11 → 00', '00 → 11 → 00', '00 → 11 → 00'),
        ], 0, L('Та же цепочка в обратном порядке.', 'Сол тізбек кері ретпен.', 'The same chain in reverse order.'), 'microcontrollers'),
        numberQuiz('neg', L('За окно 0,5 с счёт изменился на −40 при 20 фронтах за оборот. Сколько об/мин?', '0,5 с терезеде санау айналымға 20 фронтта −40-қа өзгерді. Неше айн/мин?', 'Over a 0.5 s window the count changed by −40 with 20 edges per turn. How many rpm?'), -240, 0, L('об/мин', 'айн/мин', 'rpm'), L('−40 / 20 = −2 оборота за 0,5 с → −240 об/мин.', '−40 / 20 = 0,5 с-та −2 айналым → −240 айн/мин.', '−40 / 20 = −2 turns in 0.5 s → −240 rpm.'), 'data'),
      ],
    },
    // 6
    {
      title: L('Прерывание в модели', 'Модельдегі үзіліс', 'An interrupt in the model'),
      goal: L('Перенести счёт фронтов в модель прерывания, чтобы скетч не терял фронты на 3000 об/мин.', 'Скетч 3000 айн/мин-да фронттарды жоғалтпауы үшін фронттар санауын үзіліс моделіне көшіру.', 'Move edge counting into the interrupt model so the sketch does not lose edges at 3000 rpm.'),
      summary: L('На 3000 об/мин канал A меняется 1000 раз в секунду. Если в loop() есть другая работа (здесь delay(2)), опрос пропускает большую часть фронтов. Прерывание срабатывает на каждом фронте само. В лаборатории его моделирует учебная библиотека Enc.', '3000 айн/мин-да A арнасы секундына 1000 рет өзгереді. loop()-та басқа жұмыс болса (мұнда delay(2)), сұрау фронттардың көбін өткізіп алады. Үзіліс әр фронтта өзі іске қосылады. Зертханада оны Enc оқу кітапханасы модельдейді.', 'At 3000 rpm channel A changes 1000 times a second. If loop() has other work (here delay(2)), polling misses most edges. An interrupt fires on every edge by itself. In the lab the teaching library Enc models it.'),
      minutes: 11,
      practice: 15,
      skills: ['microcontrollers'],
      steps: [
        theory('enc', L('Библиотека Enc', 'Enc кітапханасы', 'The Enc library'), L(
          'Учебная модель прерывания по каналу A:\n\n- `Enc.begin(CHANGE)` — считать оба фронта A (или `RISING` — только подъём);\n- `Enc.read()` — счёт со знаком (знак по каналу B);\n- `Enc.write(0)` — обнулить счёт;\n- `Enc.lastPeriod()` — микросекунды между двумя последними фронтами;\n- `Enc.sinceEdge()` — микросекунды с последнего фронта;\n- `noInterrupts()` / `interrupts()` — придержать прерывание: пока оно придержано, фронты только ставят один флаг.\n\nНа настоящей плате то же делают `attachInterrupt` и обработчик.',
          'A арнасы бойынша оқу үзіліс моделі:\n\n- `Enc.begin(CHANGE)` — A-ның екі фронтын санау (немесе `RISING` — тек көтерілу);\n- `Enc.read()` — таңбалы санау (таңба B арнасы бойынша);\n- `Enc.write(0)` — санауды нөлдеу;\n- `Enc.lastPeriod()` — соңғы екі фронт арасындағы микросекундтар;\n- `Enc.sinceEdge()` — соңғы фронттан бергі микросекундтар;\n- `noInterrupts()` / `interrupts()` — үзілісті ұстап тұру: ұсталғанда фронттар тек бір жалауша қояды.\n\nНақты платада мұны `attachInterrupt` және өңдеуші жасайды.',
          'A teaching model of an interrupt on channel A:\n\n- `Enc.begin(CHANGE)` — count both A edges (or `RISING` — rises only);\n- `Enc.read()` — the signed count (sign from channel B);\n- `Enc.write(0)` — reset the count;\n- `Enc.lastPeriod()` — microseconds between the last two edges;\n- `Enc.sinceEdge()` — microseconds since the last edge;\n- `noInterrupts()` / `interrupts()` — hold the interrupt: while held, edges only set one flag.\n\nOn a real board `attachInterrupt` and a handler do the same.',
        )),
        lab({
          id: 'isr',
          title: L('Быстрое колесо', 'Жылдам доңғалақ', 'A fast wheel'),
          task: L('Колесо 3000 об/мин, в loop() есть работа на 2 мс. Скетч показывает около 1000. Перейди на Enc и добейся ошибки не больше 2 %.', 'Доңғалақ 3000 айн/мин, loop()-та 2 мс жұмыс бар. Скетч шамамен 1000 көрсетеді. Enc-ке көшіп, қатені 2 %-дан асырма.', 'The wheel is at 3000 rpm, loop() has 2 ms of work. The sketch shows about 1000. Switch to Enc and keep the error within 2 %.'),
          scene: encS({ slots: 10, profile: [[0, 3000]], duration: 5, tol: 60 }),
          program: prog({ how: 'change', win: 200, delayMs: 2 }),
          predict: { label: L('Что покажет опрос?', 'Сұрау нені көрсетеді?', 'What will polling show?'), unit: 'rpm', compare: 'lastRpm' },
          checks: [metric('relErr', { max: 0.02, fail: L('Фронты теряются.', 'Фронттар жоғалады.', 'Edges are lost.') })],
          hints: [
            L('Опрос раз в 2 мс видит меньше половины фронтов.', '2 мс сайын сұрау фронттардың жартысынан азын көреді.', 'Polling every 2 ms sees less than half the edges.'),
            L('Enc.begin(CHANGE) в setup(), Enc.read() в окне.', 'setup()-та Enc.begin(CHANGE), терезеде Enc.read().', 'Enc.begin(CHANGE) in setup(), Enc.read() in the window.'),
            L('Скорость = (c − prev) · 60000 / (EDGES · окно).', 'Жылдамдық = (c − prev) · 60000 / (EDGES · терезе).', 'Speed = (c − prev) · 60000 / (EDGES · window).'),
          ],
          reference: ok({ enc: true, win: 200 }),
          wrong: bad({ how: 'change', win: 200, delayMs: 2 }, L('Опрос теряет фронты.', 'Сұрау фронттарды жоғалтады.', 'Polling loses edges.')),
          skill: 'microcontrollers',
        }),
        numberQuiz('rate', L('3000 об/мин, 20 фронтов за оборот. Сколько фронтов в секунду?', '3000 айн/мин, айналымға 20 фронт. Секундына неше фронт?', '3000 rpm, 20 edges per turn. How many edges per second?'), 1000, 0, undefined, L('3000 / 60 · 20 = 1000.', '3000 / 60 · 20 = 1000.', '3000 / 60 · 20 = 1000.'), 'microcontrollers'),
      ],
    },
    // 7
    {
      title: L('Согласованное чтение', 'Келісілген оқу', 'Consistent reading'),
      goal: L('Брать счёт и время из одного момента, чтобы скорость не прыгала.', 'Жылдамдық секірмеуі үшін санау мен уақытты бір сәттен алу.', 'Take the count and the time from one moment so the speed does not jump.'),
      summary: L('Скорость — это Δсчёт / Δвремя. Если между чтением счёта и чтением millis() скетч иногда перерисовывает дисплей (40 мс), числитель и знаменатель относятся к разным отрезкам времени. Счёт и время читают вместе, между noInterrupts() и interrupts(), а медленную работу делают после.', 'Жылдамдық — Δсанау / Δуақыт. Санауды оқу мен millis() оқу арасында скетч кейде дисплейді қайта салса (40 мс), алым мен бөлім әртүрлі уақыт кесінділеріне жатады. Санау мен уақытты бірге, noInterrupts() және interrupts() арасында оқиды, ал баяу жұмысты кейін жасайды.', 'Speed is Δcount / Δtime. If between reading the count and reading millis() the sketch sometimes redraws a display (40 ms), the numerator and the denominator refer to different spans of time. The count and the time are read together, between noInterrupts() and interrupts(), and slow work is done afterwards.'),
      minutes: 11,
      practice: 15,
      skills: ['microcontrollers'],
      steps: [
        lab({
          id: 'atomic',
          title: L('Прыгающая скорость', 'Секіретін жылдамдық', 'A jumping speed'),
          task: L('Колесо 600 об/мин, а скетч показывает то 517, то 696. Найди, почему счёт и время не согласованы, и исправь.', 'Доңғалақ 600 айн/мин, ал скетч бірде 517, бірде 696 көрсетеді. Санау мен уақыттың неге келісілмегенін тауып, түзет.', 'The wheel is at 600 rpm, but the sketch shows now 517, now 696. Find why the count and the time disagree and fix it.'),
          scene: encS({ slots: 10, profile: [[0, 600]], duration: 5 }),
          program: prog({ enc: true, win: 250, late: true }),
          predict: { label: L('Какая наибольшая ошибка?', 'Ең үлкен қате қандай?', 'What is the largest error?'), unit: 'rpm', compare: 'maxErr' },
          checks: [errOk()],
          hints: [
            L('delay(40) стоит между Enc.read() и millis().', 'delay(40) Enc.read() мен millis() арасында тұр.', 'delay(40) sits between Enc.read() and millis().'),
            L('Читай millis() сразу после Enc.read().', 'millis()-ті Enc.read()-тен кейін бірден оқы.', 'Read millis() right after Enc.read().'),
            L('noInterrupts(); long c = Enc.read(); unsigned long now = millis(); interrupts();', 'noInterrupts(); long c = Enc.read(); unsigned long now = millis(); interrupts();', 'noInterrupts(); long c = Enc.read(); unsigned long now = millis(); interrupts();'),
          ],
          reference: ok({ enc: true, win: 250 }),
          wrong: bad({ enc: true, win: 250, late: true }, L('Счёт и время из разных моментов.', 'Санау мен уақыт әртүрлі сәттерден.', 'The count and the time come from different moments.')),
          skill: 'microcontrollers',
        }),
        numberQuiz('skew', L('За 250 мс насчитано 50 фронтов (20 на оборот), но делят на 290 мс. Что покажет скетч, об/мин?', '250 мс-та 50 фронт саналды (айналымға 20), бірақ 290 мс-қа бөледі. Скетч нені көрсетеді, айн/мин?', '50 edges counted in 250 ms (20 per turn), but divided by 290 ms. What will the sketch show, rpm?'), 517, 1, L('об/мин', 'айн/мин', 'rpm'), L('50 · 60000 / (20 · 290) ≈ 517 вместо 600.', '50 · 60000 / (20 · 290) ≈ 517, 600 орнына.', '50 · 60000 / (20 · 290) ≈ 517 instead of 600.'), 'data'),
        choice('slow-after', L('Где делать медленную работу (дисплей), если нужна точная скорость?', 'Дәл жылдамдық керек болса, баяу жұмысты (дисплей) қайда жасау керек?', 'Where to do slow work (a display) when an accurate speed is needed?'), [
          L('После того как счёт и время прочитаны вместе', 'Санау мен уақыт бірге оқылғаннан кейін', 'After the count and the time are read together'),
          L('Между чтением счёта и времени', 'Санау мен уақытты оқу арасында', 'Between reading the count and the time'),
          L('Внутри noInterrupts()', 'noInterrupts() ішінде', 'Inside noInterrupts()'),
        ], 0, L('Снимок — сначала, работа — потом.', 'Алдымен сурет, кейін жұмыс.', 'Snapshot first, work afterwards.'), 'microcontrollers'),
      ],
    },
    // 8
    {
      title: L('Обороты в минуту', 'Минуттағы айналымдар', 'Revolutions per minute'),
      goal: L('Посчитать об/мин без переполнения 16-битного int на Arduino Uno.', 'Arduino Uno-дағы 16 биттік int толып кетпейтіндей айн/мин есептеу.', 'Compute rpm without overflowing the 16-bit int of the Arduino Uno.'),
      summary: L('На Uno int хранит числа от −32 768 до 32 767. Выражение count * 60 * 1000 уже на втором умножении выходит за предел и даёт мусор. Нужен long и литерал 60000L, чтобы всё выражение считалось в long.', 'Uno-да int −32 768-ден 32 767-ге дейінгі сандарды сақтайды. count * 60 * 1000 өрнегі екінші көбейтуде-ақ шектен шығып, қоқыс береді. Бүкіл өрнек long-та есептелуі үшін long және 60000L литералы керек.', 'On the Uno an int holds numbers from −32,768 to 32,767. The expression count * 60 * 1000 goes out of range at the second multiplication and gives garbage. You need long and the literal 60000L so the whole expression is computed in long.'),
      minutes: 10,
      practice: 15,
      skills: ['microcontrollers', 'variables'],
      steps: [
        lab({
          id: 'overflow',
          title: L('Скорость 3 об/мин', '3 айн/мин жылдамдық', 'A speed of 3 rpm'),
          task: L('Колесо 180 об/мин, а скетч показывает 3. Найди переполнение и исправь типы.', 'Доңғалақ 180 айн/мин, ал скетч 3 көрсетеді. Толып кетуді тауып, типтерді түзет.', 'The wheel is at 180 rpm, but the sketch shows 3. Find the overflow and fix the types.'),
          scene: encS({ slots: 10, profile: [[0, 180]], duration: 5 }),
          program: prog({ overflow: true }),
          predict: { label: L('Что покажет скетч?', 'Скетч нені көрсетеді?', 'What will the sketch show?'), unit: 'rpm', compare: 'lastRpm' },
          checks: [errOk()],
          hints: [
            L('30 · 60 · 1000 = 1 800 000 — не помещается в int.', '30 · 60 · 1000 = 1 800 000 — int-қа сыймайды.', '30 · 60 · 1000 = 1,800,000 — does not fit in int.'),
            L('Сделай count, EDGES, WINDOW и rpm типа long.', 'count, EDGES, WINDOW және rpm-ді long типті жаса.', 'Make count, EDGES, WINDOW and rpm long.'),
            L('long rpm = count * 60000L / (EDGES * WINDOW);', 'long rpm = count * 60000L / (EDGES * WINDOW);', 'long rpm = count * 60000L / (EDGES * WINDOW);'),
          ],
          reference: ok({}),
          wrong: bad({ overflow: true }, L('Переполнение int.', 'int толып кетуі.', 'An int overflow.')),
          skill: 'variables',
        }),
        numberQuiz('max', L('Какое наибольшее число помещается в int на Arduino Uno?', 'Arduino Uno-да int-қа сиятын ең үлкен сан қандай?', 'What is the largest number an int holds on an Arduino Uno?'), 32767, 0, undefined, L('2^15 − 1 = 32 767.', '2^15 − 1 = 32 767.', '2^15 − 1 = 32,767.'), 'variables'),
        choice('order', L('Почему 60000L, а не 60 * 1000?', 'Неге 60 * 1000 емес, 60000L?', 'Why 60000L and not 60 * 1000?'), [
          L('60 * 1000 считается в int и переполняется раньше, чем попадёт в long', '60 * 1000 int-та есептеліп, long-қа жеткенше толып кетеді', '60 * 1000 is computed in int and overflows before reaching long'),
          L('Так короче', 'Солай қысқа', 'It is shorter'),
          L('Разницы нет', 'Айырма жоқ', 'There is no difference'),
        ], 0, L('Тип выражения решают операнды, а не переменная слева.', 'Өрнек типін сол жақтағы айнымалы емес, операндтар шешеді.', 'The operands decide the type of an expression, not the variable on the left.'), 'variables'),
      ],
    },
    // 9
    {
      title: L('Скорость по периоду', 'Период бойынша жылдамдық', 'Speed from the period'),
      goal: L('На очень малой скорости считать скорость по времени между фронтами, а не по числу фронтов за окно.', 'Өте төмен жылдамдықта жылдамдықты терезедегі фронттар саны бойынша емес, фронттар арасындағы уақыт бойынша есептеу.', 'At a very low speed compute the speed from the time between edges, not from the number of edges per window.'),
      summary: L('На 6 об/мин колесо даёт 2 фронта в секунду: за окно 0,25 с их 0 или 1, и скетч показывает то 0, то 12. Период между фронтами измеряется точно в микросекундах: об/мин = 60 000 000 / (фронтов за оборот · период).', '6 айн/мин-да доңғалақ секундына 2 фронт береді: 0,25 с терезеде олар 0 немесе 1, және скетч бірде 0, бірде 12 көрсетеді. Фронттар арасындағы период микросекундпен дәл өлшенеді: айн/мин = 60 000 000 / (айналымдағы фронттар · период).', 'At 6 rpm the wheel gives 2 edges a second: over a 0.25 s window there are 0 or 1, and the sketch shows now 0, now 12. The period between edges is measured precisely in microseconds: rpm = 60,000,000 / (edges per turn · period).'),
      minutes: 11,
      practice: 15,
      skills: ['microcontrollers', 'data'],
      steps: [
        lab({
          id: 'period',
          title: L('Медленный ход', 'Баяу жүріс', 'A slow crawl'),
          task: L('Колесо ползёт со скоростью 6 об/мин. Перепиши скетч на скорость по периоду (Enc.lastPeriod) и добейся ошибки не больше 1 об/мин.', 'Доңғалақ 6 айн/мин жылдамдықпен жылжиды. Скетчті период бойынша жылдамдыққа (Enc.lastPeriod) қайта жазып, қатені 1 айн/мин-нан асырма.', 'The wheel crawls at 6 rpm. Rewrite the sketch to the speed from the period (Enc.lastPeriod) and keep the error within 1 rpm.'),
          scene: encS({ slots: 10, profile: [[0, 6]], duration: 6, settle: 1.2, tol: 1 }),
          program: prog({ how: 'change', win: 250 }),
          predict: { label: L('Какая наибольшая ошибка у счёта за окно 0,25 с?', '0,25 с терезеде санаудың ең үлкен қатесі қандай?', 'What is the largest error of counting over a 0.25 s window?'), unit: 'rpm', compare: 'maxErr' },
          checks: [metric('maxErr', { max: 1, fail: L('Показания прыгают.', 'Көрсеткіштер секіреді.', 'The readings jump.') })],
          hints: [
            L('Enc.begin(CHANGE) в setup().', 'setup()-та Enc.begin(CHANGE).', 'Enc.begin(CHANGE) in setup().'),
            L('long period = Enc.lastPeriod(); — микросекунды.', 'long period = Enc.lastPeriod(); — микросекундтар.', 'long period = Enc.lastPeriod(); — microseconds.'),
            L('rpm = 60000000L / (EDGES * period), если period > 0.', 'period > 0 болса, rpm = 60000000L / (EDGES * period).', 'rpm = 60000000L / (EDGES * period) if period > 0.'),
          ],
          reference: ok({ period: true }),
          wrong: bad({ how: 'change', win: 250 }, L('Окно слишком короткое для такой скорости.', 'Мұндай жылдамдық үшін терезе тым қысқа.', 'The window is too short for this speed.')),
          skill: 'microcontrollers',
        }),
        numberQuiz('per', L('20 фронтов за оборот, период 500 000 мкс. Сколько об/мин?', 'Айналымға 20 фронт, период 500 000 мкс. Неше айн/мин?', '20 edges per turn, a period of 500,000 µs. How many rpm?'), 6, 0, L('об/мин', 'айн/мин', 'rpm'), L('60 000 000 / (20 · 500 000) = 6.', '60 000 000 / (20 · 500 000) = 6.', '60,000,000 / (20 · 500,000) = 6.'), 'data'),
        choice('when', L('Когда лучше считать фронты за окно, а не период?', 'Қашан период емес, терезедегі фронттарды санаған жақсы?', 'When is counting edges per window better than the period?'), [
          L('На большой скорости: фронтов много, а период короткий и неточный', 'Жоғары жылдамдықта: фронттар көп, ал период қысқа және дәлсіз', 'At high speed: many edges, while the period is short and imprecise'),
          L('Всегда', 'Әрқашан', 'Always'),
          L('Никогда', 'Ешқашан', 'Never'),
        ], 0, L('Окно — для быстрых колёс, период — для медленных.', 'Терезе — жылдам доңғалақтарға, период — баяуларға.', 'A window for fast wheels, the period for slow ones.'), 'data'),
      ],
    },
    // 10
    {
      title: L('Нулевая скорость', 'Нөлдік жылдамдық', 'Zero speed'),
      goal: L('Воспроизвести ошибку «после остановки остаётся последнее значение», найти момент расхождения, изменить один параметр и проверить на новом варианте.', '«Тоқтағаннан кейін соңғы мән қалады» қатесін қайталау, ауытқу сәтін табу, бір параметрді өзгерту және жаңа нұсқада тексеру.', 'Reproduce the mistake “the last value stays after a stop”, find the divergence, change one parameter and check on a new variant.'),
      summary: L('Скорость по периоду обновляется только на фронтах. Колесо встало — фронтов нет, и lastPeriod хранит последний период: скетч показывает 60 об/мин у стоящего колеса. Нужен тайм-аут: если фронтов нет дольше TIMEOUT, скорость 0. Тайм-аут должен быть длиннее периода на самой малой рабочей скорости.', 'Период бойынша жылдамдық тек фронттарда жаңарады. Доңғалақ тоқтады — фронттар жоқ, ал lastPeriod соңғы периодты сақтайды: скетч тұрған доңғалақта 60 айн/мин көрсетеді. Тайм-аут керек: фронттар TIMEOUT-тан ұзақ болмаса, жылдамдық 0. Тайм-аут ең төмен жұмыс жылдамдығындағы периодтан ұзақ болуы керек.', 'The speed from the period updates only on edges. The wheel stopped — no edges, and lastPeriod keeps the last period: the sketch shows 60 rpm for a standing wheel. A timeout is needed: no edges for longer than TIMEOUT means speed 0. The timeout must be longer than the period at the lowest working speed.'),
      minutes: 12,
      practice: 16,
      skills: ['microcontrollers', 'conditions'],
      steps: [
        lab({
          id: 'zero',
          mode: 'experiment',
          title: L('Стоящее колесо', 'Тұрған доңғалақ', 'A standing wheel'),
          task: L('Колесо крутится 60 об/мин, на 2 с встаёт. Найди момент, где показания расходятся с правдой, измени одну константу и проверь на новом варианте с медленным ходом 30 об/мин.', 'Доңғалақ 60 айн/мин айналады, 2 с-та тоқтайды. Көрсеткіштер шындықтан алшақтайтын сәтті тауып, бір константаны өзгерт және 30 айн/мин баяу жүрісі бар жаңа нұсқада тексер.', 'The wheel turns at 60 rpm and stops at 2 s. Find the moment the readings diverge from the truth, change one constant and check on a new variant with a slow 30 rpm run.'),
          scene: encS({ slots: 10, duration: 5.5, tol: 3 }),
          variants: [{ profile: [[0, 60], [2, 0], [3.5, -60]] }, { profile: [[0, 30], [1.5, 0], [3, 90], [4, 0]] }],
          variantLabels: [L('Стоп и реверс', 'Тоқтау және реверс', 'Stop and reverse'), L('Новый вариант', 'Жаңа нұсқа', 'New variant')],
          program: prog({ period: true, timeout: 0 }),
          predict: { label: L('Что покажет скетч через секунду после остановки?', 'Тоқтағаннан бір секундтан кейін скетч нені көрсетеді?', 'What will the sketch show a second after the stop?'), unit: 'rpm', compare: 'maxErr' },
          checks: [metric('zeroOk', { eq: true, fail: L('Стоящее колесо показано движущимся.', 'Тұрған доңғалақ қозғалып тұрғандай көрсетілді.', 'A standing wheel is shown as moving.') }), metric('falseZero', { eq: 0, fail: L('Движущееся колесо показано стоящим.', 'Қозғалған доңғалақ тұрғандай көрсетілді.', 'A moving wheel is shown as standing.') }), metric('maxErr', { max: 3 })],
          hints: [
            L('Расхождение начинается сразу после 2 с.', 'Ауытқу 2 с-тан кейін бірден басталады.', 'The divergence starts right after 2 s.'),
            L('При 30 об/мин фронты идут каждые 100 мс.', '30 айн/мин-да фронттар әр 100 мс сайын келеді.', 'At 30 rpm edges come every 100 ms.'),
            L('TIMEOUT = 300.', 'TIMEOUT = 300.', 'TIMEOUT = 300.'),
          ],
          reference: ok({ period: true, timeout: 300 }),
          wrong: bad({ period: true, timeout: 0 }, L('Последнее значение остаётся после остановки.', 'Тоқтағаннан кейін соңғы мән қалады.', 'The last value stays after the stop.')),
          wrongs: [bad({ period: true, timeout: 30 }, L('Тайм-аут короче периода — ложные нули.', 'Тайм-аут периодтан қысқа — жалған нөлдер.', 'The timeout is shorter than the period — false zeros.'))],
          skill: 'microcontrollers',
        }),
        numberQuiz('min-to', L('Самая малая рабочая скорость 15 об/мин, 20 фронтов за оборот. Каков период между фронтами, мс?', 'Ең төмен жұмыс жылдамдығы 15 айн/мин, айналымға 20 фронт. Фронттар арасындағы период қандай, мс?', 'The lowest working speed is 15 rpm, 20 edges per turn. What is the period between edges, ms?'), 200, 0.5, L('мс', 'мс', 'ms'), L('60 000 / (15 · 20) = 200 мс — тайм-аут должен быть больше.', '60 000 / (15 · 20) = 200 мс — тайм-аут одан ұзақ болуы керек.', '60,000 / (15 · 20) = 200 ms — the timeout must be longer.'), 'data'),
        choice('long-to', L('Чем плох слишком длинный тайм-аут, например 3 с?', 'Тым ұзақ тайм-аут, мысалы 3 с, несімен жаман?', 'What is wrong with too long a timeout, say 3 s?'), [
          L('Ноль появится только через 3 с после остановки', 'Нөл тоқтағаннан кейін тек 3 с өткенде пайда болады', 'Zero appears only 3 s after the stop'),
          L('Будут ложные нули', 'Жалған нөлдер болады', 'There will be false zeros'),
          L('Ничем', 'Ештеңемен', 'Nothing'),
        ], 0, L('Тайм-аут — компромисс между малой скоростью и задержкой нуля.', 'Тайм-аут — төмен жылдамдық пен нөл кідірісі арасындағы ымыра.', 'The timeout trades the lowest speed against the delay of the zero.'), 'microcontrollers'),
      ],
    },
    // 11
    {
      title: L('Потерянные импульсы', 'Жоғалған импульстер', 'Lost pulses'),
      goal: L('Найти, где скетч надолго придерживает прерывание, и вернуть потерянные фронты.', 'Скетч үзілісті ұзақ ұстап тұратын жерді тауып, жоғалған фронттарды қайтару.', 'Find where the sketch holds the interrupt for long and get the lost edges back.'),
      summary: L('Пока прерывание придержано (noInterrupts), каждый новый фронт лишь ставит один флаг: из десяти фронтов засчитается один. Обновление индикатора на 10 мс внутри такого участка теряет около 9 фронтов на каждой строке. Внутри noInterrupts оставляют только короткое чтение.', 'Үзіліс ұсталғанда (noInterrupts) әр жаңа фронт тек бір жалауша қояды: он фронттың біреуі ғана есептеледі. Мұндай бөліктің ішіндегі 10 мс индикатор жаңартуы әр жолда шамамен 9 фронтты жоғалтады. noInterrupts ішінде тек қысқа оқуды қалдырады.', 'While the interrupt is held (noInterrupts), each new edge only sets one flag: of ten edges one gets counted. A 10 ms indicator update inside such a section loses about 9 edges per line. Only a short read stays inside noInterrupts.'),
      minutes: 11,
      practice: 15,
      skills: ['microcontrollers'],
      steps: [
        lab({
          id: 'lost',
          title: L('Скорость ниже настоящей', 'Жылдамдық нақтыдан төмен', 'A speed below the real one'),
          task: L('Колесо 3000 об/мин, скетч на Enc показывает около 2750. Найди, где теряются фронты, и добейся ошибки не больше 2 %.', 'Доңғалақ 3000 айн/мин, Enc-тегі скетч шамамен 2750 көрсетеді. Фронттар қайда жоғалатынын тауып, қатені 2 %-дан асырма.', 'The wheel is at 3000 rpm, the Enc sketch shows about 2750. Find where edges get lost and keep the error within 2 %.'),
          scene: encS({ slots: 10, profile: [[0, 3000]], duration: 5, tol: 60 }),
          program: prog({ enc: true, win: 100, hold: 10000 }),
          predict: { label: L('Что покажет скетч?', 'Скетч нені көрсетеді?', 'What will the sketch show?'), unit: 'rpm', compare: 'lastRpm' },
          checks: [metric('relErr', { max: 0.02, fail: L('Фронты теряются.', 'Фронттар жоғалады.', 'Edges are lost.') })],
          hints: [
            L('delayMicroseconds(10000) стоит внутри noInterrupts().', 'delayMicroseconds(10000) noInterrupts() ішінде тұр.', 'delayMicroseconds(10000) sits inside noInterrupts().'),
            L('Перенеси медленную работу после interrupts() — или убери её.', 'Баяу жұмысты interrupts()-тен кейін көшір — немесе алып таста.', 'Move the slow work after interrupts() — or remove it.'),
            L('noInterrupts(); long c = Enc.read(); unsigned long now = millis(); interrupts();', 'noInterrupts(); long c = Enc.read(); unsigned long now = millis(); interrupts();', 'noInterrupts(); long c = Enc.read(); unsigned long now = millis(); interrupts();'),
          ],
          reference: ok({ enc: true, win: 100 }),
          wrong: bad({ enc: true, win: 100, hold: 10000 }, L('Долгий участок без прерываний.', 'Үзіліссіз ұзақ бөлік.', 'A long section without interrupts.')),
          skill: 'microcontrollers',
        }),
        numberQuiz('lost-n', L('1000 фронтов в секунду, прерывание придержано на 10 мс. Сколько фронтов потеряно (засчитан один)?', 'Секундына 1000 фронт, үзіліс 10 мс ұсталды. Неше фронт жоғалды (біреуі есептелді)?', '1000 edges a second, the interrupt held for 10 ms. How many edges are lost (one is counted)?'), 9, 0, undefined, L('За 10 мс 10 фронтов, засчитан 1 — потеряно 9.', '10 мс-та 10 фронт, 1-і есептелді — 9 жоғалды.', '10 edges in 10 ms, 1 counted — 9 lost.'), 'microcontrollers'),
        choice('short', L('Что можно оставлять внутри noInterrupts()?', 'noInterrupts() ішінде нені қалдыруға болады?', 'What may stay inside noInterrupts()?'), [
          L('Только короткое чтение общих переменных', 'Тек ортақ айнымалыларды қысқа оқу', 'Only a short read of shared variables'),
          L('Вывод на дисплей', 'Дисплейге шығару', 'Display output'),
          L('delay()', 'delay()', 'delay()'),
        ], 0, L('Чем короче участок, тем меньше потерь.', 'Бөлік неғұрлым қысқа болса, жоғалту соғұрлым аз.', 'The shorter the section, the fewer the losses.'), 'microcontrollers'),
      ],
    },
    // 12
    {
      title: L('Проект «Тахометр с реверсом»', '«Реверсі бар тахометр» жобасы', 'Project “A tachometer with reverse”'),
      goal: L('Показать скорость и знак на трёх участках с остановками между ними.', 'Олардың арасында тоқтаулары бар үш бөлікте жылдамдық пен таңбаны көрсету.', 'Show the speed and the sign on three sections with stops between them.'),
      summary: L('Тахометр собирает всё: счёт фронтов, знак по каналу B, формулу без переполнения и ноль на стоянке. Защита — числа по участкам и честные границы: самая малая измеримая скорость и задержка нуля.', 'Тахометр бәрін жинайды: фронттарды санау, B арнасы бойынша таңба, толып кетусіз формула және тұрақта нөл. Қорғау — бөліктер бойынша сандар және адал шекаралар: ең төмен өлшенетін жылдамдық және нөлдің кідірісі.', 'The tachometer brings it all together: counting edges, the sign from channel B, a formula without overflow and zero at a stop. The defence is numbers per section and honest limits: the lowest measurable speed and the delay of the zero.'),
      minutes: 15,
      practice: 35,
      skills: ['microcontrollers'],
      steps: [
        theory('brief', L('Задача', 'Тапсырма', 'The task'), L(
          `${BENCH.ru}\n\n**Участки:** вперёд 180 об/мин → стоянка → назад 120 об/мин → стоянка → вперёд 60 об/мин. Второй вариант: другие скорости и порядок.`,
          `${BENCH.kk}\n\n**Бөліктер:** алға 180 айн/мин → тұрақ → артқа 120 айн/мин → тұрақ → алға 60 айн/мин. Екінші нұсқа: басқа жылдамдықтар мен рет.`,
          `${BENCH.en}\n\n**Sections:** forward 180 rpm → stop → backward 120 rpm → stop → forward 60 rpm. The second variant: other speeds and order.`,
        )),
        choice('zero-how', L('Какой способ даёт ноль на стоянке без особых усилий?', 'Қай тәсіл тұрақта ерекше күш салмай нөл береді?', 'Which method gives zero at a stop with no special effort?'), [
          L('Счёт фронтов за окно: нет фронтов — 0', 'Терезедегі фронттарды санау: фронт жоқ — 0', 'Counting edges per window: no edges — 0'),
          L('Скорость по периоду без тайм-аута', 'Тайм-аутсыз период бойынша жылдамдық', 'Speed from the period without a timeout'),
          L('Последнее напечатанное значение', 'Соңғы басылған мән', 'The last printed value'),
        ], 0, L('Периоду нужен тайм-аут, окну — нет.', 'Периодқа тайм-аут керек, терезеге — жоқ.', 'The period needs a timeout, the window does not.'), 'microcontrollers'),
        lab({
          id: 'project',
          mode: 'project',
          title: L('Тахометр', 'Тахометр', 'The tachometer'),
          task: L('Стартовый скетч считает фронты без знака. Пройди оба варианта, найди расхождения и защити решение числами.', 'Бастапқы скетч фронттарды таңбасыз санайды. Екі нұсқадан өтіп, ауытқуларды тап және шешімді сандармен қорға.', 'The starting sketch counts edges without a sign. Go through both variants, find the divergences and defend the solution with numbers.'),
          scene: encS({ slots: 10 }),
          variants: [
            { profile: [[0, 180], [2, 0], [3.5, -120], [5.5, 0], [7, 60]], duration: 9 },
            { profile: [[0, -90], [2, 0], [3.5, 150], [5.5, 0], [7, -60]], duration: 9 },
          ],
          variantLabels: [L('Вариант 1', '1-нұсқа', 'Variant 1'), L('Вариант 2', '2-нұсқа', 'Variant 2')],
          program: prog({ how: 'change' }),
          checks: [metric('signOk', { eq: true }), metric('zeroOk', { eq: true }), errOk(), explainCheck(25)],
          explain: {
            prompt: L('Защита: как скетч находит знак и ноль, какая ошибка на каждом участке и какова самая малая скорость, которую он покажет?', 'Қорғау: скетч таңба мен нөлді қалай табады, әр бөліктегі қате қандай және ол көрсететін ең төмен жылдамдық қандай?', 'Defence: how does the sketch find the sign and the zero, what is the error on each section and what is the lowest speed it will show?'),
            rubric: [
              L('Объяснён знак по каналу B', 'B арнасы бойынша таңба түсіндірілді', 'The sign from channel B is explained'),
              L('Объяснён ноль на стоянке', 'Тұрақтағы нөл түсіндірілді', 'Zero at a stop is explained'),
              L('Приведены ошибки по участкам', 'Бөліктер бойынша қателер келтірілді', 'Errors per section are given'),
              L('Названа граница метода', 'Әдіс шекарасы аталды', 'The limit of the method is named'),
            ],
          },
          hints: [
            L('Без знака назад показывается как вперёд.', 'Таңбасыз артқа алға болып көрсетіледі.', 'Without a sign backward shows as forward.'),
            L('Знак: в момент смены A сравни B с A.', 'Таңба: A ауысқан сәтте B-ны A-мен салыстыр.', 'The sign: compare B with A at the moment A changes.'),
            L('Счёт за окно сам даёт 0 на стоянке.', 'Терезедегі санау тұрақта өзі 0 береді.', 'Counting per window gives 0 at a stop by itself.'),
          ],
          reference: { ...ok({ how: 'change', sign: true }), explain: 'Знак беру по каналу B: в момент смены A, если B не равен A, шаг вперёд, иначе назад. Считаю фронты за окно 0,5 с, поэтому на стоянке фронтов нет и показано 0. Ошибка на участках 180, −120 и 60 об/мин не больше 6 об/мин — это шаг окна. Самая малая скорость — около 6 об/мин, ниже нужен счёт по периоду с тайм-аутом.' },
          wrong: bad({ how: 'change' }, L('Нет знака.', 'Таңба жоқ.', 'No sign.'), { explain: 'Скетч считает все фронты канала A за окно и показывает скорость, этого достаточно, потому что направление видно и так по самому колесу.' }),
          wrongs: [bad({ period: true, timeout: 0 }, L('Без тайм-аута остаётся последнее значение.', 'Тайм-аутсыз соңғы мән қалады.', 'Without a timeout the last value stays.'), { explain: 'Скорость считаю по периоду между фронтами, знак беру по каналу B, это точнее окна на всех участках и сразу показывает реверс.' })],
          skill: 'microcontrollers',
        }),
      ],
    },
  ],
}
