/** A03 "Protocols and diagnostics" — the proto scene (UART commands in pieces, I²C thermometers, SPI chip select). */

import { L, type L3, type ModuleSrc, answerIs, choice, explainCheck, lab, matchTruth, metric, numAnswer, numberQuiz, theory } from '../lib'

const proto = (extra: Record<string, unknown> = {}) => ({ kind: 'proto', ...extra })
const prog = (start: string) => ({ lang: 'arduino' as const, start })
const cfg = (program: string, more: Record<string, unknown> = {}) => ({ config: { program }, ...more })
const bad = (program: string, why: L3, more: Record<string, unknown> = {}) => ({ config: { program }, why, ...more })

// ── UART command parser ────────────────────────────────────────────────────
interface P { baud?: number; trim?: boolean; lineMode?: 'char' | 'chunk'; range?: boolean; numCheck?: boolean; codes?: boolean; i2c?: 'check' | 'blocking' }
const parser = (o: P = {}) => {
  const codes = o.codes ?? true
  const e = (c: string) => (codes ? `ERR ${c}` : 'ERR')
  const numCheck = o.numCheck ?? true
  const i2c = o.i2c
  return `${i2c ? '#include <Wire.h>\n\n' : ''}const int FAN = 9;    // fan PWM
const int MAX = 100;  // allowed SET range 0…MAX
String line = "";
int fan = 0;
${numCheck ? `
bool isNumber(String s) {
  if (s.length() == 0) return false;
  for (int i = 0; i < s.length(); i++) {
    char c = s.charAt(i);
    if (i == 0 && c == '-' && s.length() > 1) continue;
    if (c < '0' || c > '9') return false;
  }
  return true;
}
` : ''}${i2c ? `
float readTemp(int addr) {
  Wire.beginTransmission(addr);
  Wire.write(0x00);
${i2c === 'check' ? `  if (Wire.endTransmission() != 0) return -999;
  if (Wire.requestFrom(addr, 2) != 2) return -999;
` : `  Wire.endTransmission();
  Wire.requestFrom(addr, 2);
  while (Wire.available() < 2) {
  }
`}  int hi = Wire.read();
  int lo = Wire.read();
  return (hi * 256 + lo) / 10.0;
}
` : ''}
void handle(String cmd) {
${o.trim ?? true ? '  cmd.trim();\n' : ''}  if (cmd == "PING") {
    Serial.println("PONG");
  } else if (cmd.startsWith("SET ")) {
    String arg = cmd.substring(4);
${numCheck ? `    if (!isNumber(arg)) {
      Serial.println("${e('3')}");
      return;
    }
` : ''}    int v = arg.toInt();
${o.range ?? true ? `    if (v < 0 || v > MAX) {
      Serial.println("${e('2')}");
      return;
    }
` : ''}    fan = v;
    analogWrite(FAN, fan);
    Serial.print("OK ");
    Serial.println(fan);
  } else if (cmd == "GET") {
    Serial.print("VAL ");
    Serial.println(fan);
${i2c ? `  } else if (cmd == "GET 1" || cmd == "GET 2") {
    String ks = cmd.substring(4);
    int k = ks.toInt();
    float t = readTemp(k == 1 ? 0x48 : 0x49);
    if (t < -100) {
      Serial.println("${e('4')}");
    } else {
      Serial.print("T");
      Serial.print(k);
      Serial.print(" ");
      Serial.println(t, 1);
    }
` : ''}  } else {
    Serial.println("${e('1')}");
  }
}

void setup() {
  Serial.begin(${o.baud ?? 9600});
  pinMode(FAN, OUTPUT);
${i2c ? '  Wire.begin();\n' : ''}}

void loop() {
${(o.lineMode ?? 'char') === 'char' ? `  while (Serial.available() > 0) {
    char c = Serial.read();
    if (c == '\\n') {
      handle(line);
      line = "";
    } else {
      line += c;
    }
  }` : `  if (Serial.available() > 0) {
    String chunk = "";
    while (Serial.available() > 0) {
      chunk += (char)Serial.read();
    }
    handle(chunk);
  }`}
}
`
}

const BYTES = `void setup() {
  Serial.begin(9600);
}

void loop() {
  while (Serial.available() > 0) {
    int b = Serial.read();
    Serial.println(b);  // the code of every received byte
  }
}
`

// ── I²C thermometers ───────────────────────────────────────────────────────
interface I { addr?: string; pull?: boolean; clock?: number; pointer?: boolean; wait?: 'check' | 'blocking'; two?: boolean; id?: boolean }
const thermo = (o: I = {}) => `#include <Wire.h>

const int ADDR1 = ${o.addr ?? '0x48'};  // thermometer address
${o.two ? 'const int ADDR2 = 0x49;  // second thermometer\n' : ''}
void setup() {
  Serial.begin(9600);
${o.pull ? '  pinMode(A4, INPUT_PULLUP);  // SDA\n  pinMode(A5, INPUT_PULLUP);  // SCL\n' : ''}  Wire.begin();
${o.clock ? `  Wire.setClock(${o.clock});\n` : ''}}
${o.id ? `
int readId(int addr) {
${o.pointer === false ? '' : `  Wire.beginTransmission(addr);
  Wire.write(0x0F);  // ID register
  if (Wire.endTransmission() != 0) return -1;
`}  if (Wire.requestFrom(addr, 1) != 1) return -1;
  return Wire.read();
}

void loop() {
  Serial.println(readId(ADDR1));
  delay(500);
}
` : `
float readTemp(int addr) {
  Wire.beginTransmission(addr);
  Wire.write(0x00);  // temperature register
${(o.wait ?? 'check') === 'check' ? `  if (Wire.endTransmission() != 0) return -999;
  if (Wire.requestFrom(addr, 2) != 2) return -999;
` : `  Wire.endTransmission();
  Wire.requestFrom(addr, 2);
  while (Wire.available() < 2) {
  }
`}  int hi = Wire.read();
  int lo = Wire.read();
  return (hi * 256 + lo) / 10.0;
}

void show(String name, float t) {
  Serial.print(name);
  Serial.print(" ");
  if (t < -100) {
    Serial.println("ERR 4");
  } else {
    Serial.println(t, 1);
  }
}

void loop() {
  show("T1", readTemp(ADDR1));
${o.two ? '  show("T2", readTemp(ADDR2));\n' : ''}  delay(250);
}
`}`

// ── SPI ────────────────────────────────────────────────────────────────────
const spiSketch = (o: { idle?: boolean; release?: boolean }) => `#include <SPI.h>

const int CS_A = 10;  // chip select of device A
const int CS_B = 7;   // chip select of device B

void setup() {
  Serial.begin(9600);
  pinMode(CS_A, OUTPUT);
  pinMode(CS_B, OUTPUT);
${o.idle ?? true ? '  digitalWrite(CS_A, HIGH);  // not selected\n  digitalWrite(CS_B, HIGH);\n' : ''}  SPI.begin();
}

int ask(int cs) {
  digitalWrite(cs, LOW);   // select
  int id = SPI.transfer(0x00);
${o.release ?? true ? '  digitalWrite(cs, HIGH);  // release\n' : ''}  return id;
}

void loop() {
  Serial.print("A ");
  Serial.println(ask(CS_A));
  Serial.print("B ");
  Serial.println(ask(CS_B));
  delay(500);
}
`

const PROTOCOL = L(
  'Протокол мастерской: одна команда — одна строка, конец строки `\\n`.\n\n| Команда | Ответ |\n|---|---|\n| PING | PONG |\n| SET n (0…100) | OK n — вентилятор D9 = n |\n| SET вне диапазона | ERR 2 |\n| SET не число | ERR 3 |\n| GET | VAL n |\n| GET 1 / GET 2 | T1 23.5 или ERR 4 |\n| другое | ERR 1 |',
  'Шеберхана протоколы: бір команда — бір жол, жол соңы `\\n`.\n\n| Команда | Жауап |\n|---|---|\n| PING | PONG |\n| SET n (0…100) | OK n — желдеткіш D9 = n |\n| SET ауқымнан тыс | ERR 2 |\n| SET сан емес | ERR 3 |\n| GET | VAL n |\n| GET 1 / GET 2 | T1 23.5 немесе ERR 4 |\n| басқа | ERR 1 |',
  'The workshop protocol: one command — one line, the line ends with `\\n`.\n\n| Command | Reply |\n|---|---|\n| PING | PONG |\n| SET n (0…100) | OK n — fan D9 = n |\n| SET out of range | ERR 2 |\n| SET not a number | ERR 3 |\n| GET | VAL n |\n| GET 1 / GET 2 | T1 23.5 or ERR 4 |\n| anything else | ERR 1 |',
)

const SPLIT: [number, string][] = [[0.5, 'SE'], [0.8, 'T 2'], [1.1, '5\n']]

export const A03: ModuleSrc = {
  code: 'A03',
  family: 'arduino',
  track: 'ard-lab-a03',
  icon: 'Workflow',
  color: 'var(--blk-events)',
  title: L('Протоколы и диагностика', 'Хаттамалар және диагностика', 'Protocols and diagnostics'),
  description: L(
    'Arduino Uno разговаривает с терминалом и приборами: байт и сообщение, скорость UART, конец строки, команда по частям, проверка диапазона, коды ошибок, адрес и подтяжка I²C, чтение регистра, выбор устройства SPI, тайм-аут ответа и проект «Пульт двух приборов».',
    'Arduino Uno терминалмен және аспаптармен сөйлеседі: байт және хабарлама, UART жылдамдығы, жол соңы, бөліктерге бөлінген команда, ауқымды тексеру, қате кодтары, I²C мекенжайы мен тартуы, регистрді оқу, SPI құрылғысын таңдау, жауап тайм-ауты және «Екі аспаптың пульті» жобасы.',
    'An Arduino Uno talks to a terminal and instruments: a byte and a message, UART speed, end of line, a command in pieces, range checking, error codes, I²C address and pull-ups, reading a register, selecting an SPI device, a reply timeout and the “Two-instrument console” project.',
  ),
  prerequisites: [],
  after: ['ard-lab-a02'],
  route: L('Arduino: связь и протоколы', 'Arduino: байланыс және хаттамалар', 'Arduino: links and protocols'),
  units: [L('Наблюдаем и строим модель', 'Бақылаймыз және модель құрамыз', 'Observe and model'), L('Собираем и программируем', 'Жинаймыз және бағдарламалаймыз', 'Build and program'), L('Испытываем и защищаем проект', 'Сынаймыз және жобаны қорғаймыз', 'Test and defend the project')],
  sim: 'proto: скетч Arduino Uno; терминал шлёт куски текста в заданные моменты на своей скорости (несовпадение скорости — мусор); протокол мастерской (PING, SET n, GET, GET k, коды ERR 1–4) — ожидаемые ответы сцена считает сама; I²C-термометры 0x48/0x49 (регистр 0 — температура ×10, 0x0F — ID), без подтяжки шина не работает, внутренняя подтяжка — только на 100 кГц, прибор может пропадать; SPI с выбором по CS, два выбранных устройства — конфликт',
  project: { pass: 'Пульт собирает команду по байтам до \\n, отвечает по протоколу с кодами ошибок, проверяет число и диапазон, опрашивает два термометра с проверкой ответа и продолжает работу, когда второй пропал, — на трёх сценариях связи', catch: 'Пульт, разбирающий каждый кусок как команду, принимает «SET 2?5» за 2 и зависает в ожидании пропавшего прибора' },
  lessons: [
    // 1
    {
      title: L('Байт и сообщение', 'Байт және хабарлама', 'A byte and a message'),
      goal: L('Увидеть, из каких байтов состоит команда SET 25 и чем отмечен её конец.', 'SET 25 командасы қандай байттардан тұратынын және оның соңы немен белгіленгенін көру.', 'See which bytes make up the command SET 25 and what marks its end.'),
      summary: L('Сообщение — это последовательность байтов. «SET 25» и перевод строки — 7 байтов: 83 69 84 32 50 53 10. Байт 10 (\\n) — граница сообщения.', 'Хабарлама — байттар тізбегі. «SET 25» және жол ауыстыру — 7 байт: 83 69 84 32 50 53 10. 10 байты (\\n) — хабарлама шекарасы.', 'A message is a sequence of bytes. “SET 25” plus a newline is 7 bytes: 83 69 84 32 50 53 10. Byte 10 (\\n) is the message boundary.'),
      minutes: 11,
      practice: 15,
      skills: ['microcontrollers', 'data'],
      steps: [
        theory('protocol', L('Протокол мастерской', 'Шеберхана протоколы', 'The workshop protocol'), PROTOCOL),
        lab({
          id: 'bytes',
          mode: 'experiment',
          title: L('Байты команды', 'Команда байттары', 'The bytes of a command'),
          task: L('Терминал отправляет «SET 25» с переводом строки. Скетч печатает код каждого байта. Запиши, сколько байтов пришло и какой код у последнего.', 'Терминал «SET 25»-ті жол ауыстырумен жібереді. Скетч әр байттың кодын басады. Неше байт келгенін және соңғысының коды қандай екенін жаз.', 'The terminal sends “SET 25” with a newline. The sketch prints the code of every byte. Write down how many bytes arrived and the code of the last one.'),
          scene: proto({ packets: [[0.5, 'SET 25\n']], duration: 2 }),
          program: prog(BYTES),
          answers: [numAnswer('bytes', L('Сколько байтов', 'Неше байт', 'How many bytes'), ''), numAnswer('last', L('Код последнего байта', 'Соңғы байттың коды', 'Code of the last byte'), '')],
          predict: { label: L('Сколько байтов в «SET 25» с переводом строки?', 'Жол ауыстыруы бар «SET 25»-те неше байт?', 'How many bytes in “SET 25” with a newline?'), unit: '', compare: 'bytes' },
          checks: [answerIs('bytes', 'bytes'), answerIs('last', 'lastByte')],
          hints: [
            L('Посчитай строки в мониторе — одна строка на байт.', 'Мониторда жолдарды сана — бір байтқа бір жол.', 'Count the lines in the monitor — one line per byte.'),
            L('Пробел — тоже байт (32).', 'Бос орын да байт (32).', 'A space is a byte too (32).'),
            L('7 байтов; последний — перевод строки, код 10.', '7 байт; соңғысы — жол ауыстыру, коды 10.', '7 bytes; the last is the newline, code 10.'),
          ],
          reference: cfg(BYTES, { answers: { bytes: 7, last: 10 } }),
          wrong: bad(BYTES, L('Перевод строки — тоже байт: их 7, а не 6.', 'Жол ауыстыру да байт: олар 6 емес, 7.', 'The newline is a byte too: there are 7, not 6.'), { answers: { bytes: 6, last: 53 } }),
          skill: 'data',
        }),
        choice('why-eol', L('Зачем протоколу нужен перевод строки в конце?', 'Хаттамаға соңында жол ауыстыру не үшін керек?', 'Why does the protocol need a newline at the end?'), [
          L('Чтобы приёмник знал, где кончается команда', 'Қабылдағыш команда қай жерде аяқталатынын білу үшін', 'So the receiver knows where the command ends'),
          L('Чтобы текст был красивым', 'Мәтін әдемі болу үшін', 'To make the text pretty'),
          L('Для скорости', 'Жылдамдық үшін', 'For speed'),
        ], 0, L('Байты приходят потоком, без пауз-разделителей. Только маркер конца говорит: команда целиком здесь.', 'Байттар үзіліссіз ағынмен келеді. Тек соңғы маркер айтады: команда толық осында.', 'Bytes arrive as a stream with no separating pauses. Only an end marker says the whole command is here.'), 'data'),
      ],
    },
    // 2
    {
      title: L('Скорость UART', 'UART жылдамдығы', 'UART speed'),
      goal: L('Найти, почему плата не отвечает на PING, и согласовать скорость с терминалом.', 'Плата неге PING-ке жауап бермейтінін табу және жылдамдықты терминалмен келістіру.', 'Find why the board does not answer PING and match the speed with the terminal.'),
      summary: L('Обе стороны UART должны работать на одной скорости. Терминал на 115200 бод, плата на 9600 — каждый бит читается не в тот момент, и вместо букв приходит мусор.', 'UART-тың екі жағы бір жылдамдықта жұмыс істеуі керек. Терминал 115200 бодта, плата 9600-да — әр бит дұрыс емес сәтте оқылады, әріптердің орнына қоқыс келеді.', 'Both sides of UART must run at the same speed. The terminal at 115200 baud, the board at 9600 — every bit is read at the wrong moment and garbage arrives instead of letters.'),
      minutes: 11,
      practice: 15,
      skills: ['microcontrollers'],
      steps: [
        lab({
          id: 'baud',
          title: L('Тишина в ответ', 'Жауапта тыныштық', 'Silence in reply'),
          task: L('Терминал шлёт PING на 115200 бод. Плата молчит. Найди и исправь одну настройку.', 'Терминал PING-ті 115200 бодпен жібереді. Плата үндемейді. Бір баптауды тауып, түзет.', 'The terminal sends PING at 115200 baud. The board is silent. Find and fix one setting.'),
          scene: proto({ baud: 115200, packets: [[0.5, 'PING\n'], [1.5, 'PING\n']], duration: 2.5 }),
          program: prog(parser({ baud: 9600 })),
          predict: { label: L('Сколько раз плата ответит PONG?', 'Плата неше рет PONG деп жауап береді?', 'How many times will the board answer PONG?'), unit: '', compare: 'pong' },
          checks: [metric('pong', { eq: 2, fail: L('Плата не получила PING: скорости не совпадают.', 'Плата PING алмады: жылдамдықтар сәйкес емес.', 'The board did not get PING: the speeds differ.') })],
          hints: [
            L('Посмотри на Serial.begin — какая скорость у платы?', 'Serial.begin-ге қара — платаның жылдамдығы қандай?', 'Look at Serial.begin — what speed does the board use?'),
            L('Терминал работает на 115200.', 'Терминал 115200-де жұмыс істейді.', 'The terminal runs at 115200.'),
            L('Serial.begin(115200);', 'Serial.begin(115200);', 'Serial.begin(115200);'),
          ],
          reference: cfg(parser({ baud: 115200 })),
          wrong: bad(parser({ baud: 9600 }), L('9600 против 115200: плата получает мусор.', '9600 мен 115200: плата қоқыс алады.', '9600 versus 115200: the board receives garbage.')),
          wrongs: [bad(parser({ baud: 57600 }), L('57600 — тоже не 115200.', '57600 — бұл да 115200 емес.', '57600 is not 115200 either.'))],
          skill: 'microcontrollers',
        }),
        numberQuiz('bit-time', L('Сколько микросекунд длится один бит при 9600 бод (до целых)?', '9600 бод кезінде бір бит неше микросекунд созылады (бүтінге дейін)?', 'How many microseconds does one bit last at 9600 baud (whole number)?'), 104, 1, L('мкс', 'мкс', 'µs'), L('1 / 9600 с ≈ 104 мкс. При 115200 — около 8,7 мкс: приёмник на 9600 смотрит в 12 раз реже.', '1 / 9600 с ≈ 104 мкс. 115200 кезінде — шамамен 8,7 мкс: 9600-дегі қабылдағыш 12 есе сирек қарайды.', '1 / 9600 s ≈ 104 µs. At 115200 — about 8.7 µs: a 9600 receiver looks 12 times less often.'), 'microcontrollers'),
        choice('garbage', L('В мониторе «Ã¿Ð». Что проверить первым?', 'Мониторда «Ã¿Ð». Алдымен нені тексеру керек?', 'The monitor shows “Ã¿Ð”. What to check first?'), [
          L('Совпадает ли скорость монитора и Serial.begin', 'Монитор жылдамдығы мен Serial.begin сәйкес пе', 'Whether the monitor speed matches Serial.begin'),
          L('Не сломан ли кабель', 'Кабель бұзылмады ма', 'Whether the cable is broken'),
          L('Заменить плату', 'Платаны ауыстыру', 'Replace the board'),
        ], 0, L('Мусор вместо текста — почти всегда несовпадение скорости. Сломанный кабель обычно даёт тишину.', 'Мәтіннің орнына қоқыс — әрдайым дерлік жылдамдық сәйкессіздігі. Бұзылған кабель әдетте тыныштық береді.', 'Garbage instead of text is almost always a speed mismatch. A broken cable usually gives silence.'), 'microcontrollers'),
      ],
    },
    // 3
    {
      title: L('Конец строки', 'Жол соңы', 'End of line'),
      goal: L('Сделать так, чтобы команды из терминала с концом строки «\\n» и «\\r\\n» понимались одинаково.', '«\\n» және «\\r\\n» жол соңы бар терминал командалары бірдей түсінілетіндей ету.', 'Make commands from terminals ending in “\\n” and “\\r\\n” understood the same way.'),
      summary: L('Монитор порта Windows-программ часто шлёт «\\r\\n». Символ \\r остаётся в строке, и "PING\\r" ≠ "PING". cmd.trim() убирает пробелы и \\r по краям.', 'Windows бағдарламаларының порт мониторы жиі «\\r\\n» жібереді. \\r таңбасы жолда қалады, ал "PING\\r" ≠ "PING". cmd.trim() шеттердегі бос орындар мен \\r-ды алады.', 'Port monitors of Windows programs often send “\\r\\n”. The \\r stays in the string, and "PING\\r" ≠ "PING". cmd.trim() removes spaces and \\r at the edges.'),
      minutes: 11,
      practice: 15,
      skills: ['microcontrollers', 'conditions'],
      steps: [
        lab({
          id: 'crlf',
          title: L('Два терминала', 'Екі терминал', 'Two terminals'),
          task: L('Первый терминал заканчивает строки «\\n», второй — «\\r\\n». На втором плата отвечает ERR 1. Исправь разбор, чтобы оба получали верные ответы.', 'Бірінші терминал жолдарды «\\n»-мен, екіншісі «\\r\\n»-мен аяқтайды. Екіншісінде плата ERR 1 деп жауап береді. Екеуі де дұрыс жауап алатындай талдауды түзет.', 'The first terminal ends lines with “\\n”, the second with “\\r\\n”. On the second the board answers ERR 1. Fix the parsing so both get the right replies.'),
          scene: proto({ duration: 3 }),
          variants: [{ packets: [[0.5, 'PING\n'], [1.2, 'SET 40\n'], [2, 'GET\n']] }, { packets: [[0.5, 'PING\r\n'], [1.2, 'SET 40\r\n'], [2, 'GET\r\n']] }],
          variantLabels: [L('Терминал «\\n»', '«\\n» терминалы', 'Terminal “\\n”'), L('Терминал «\\r\\n»', '«\\r\\n» терминалы', 'Terminal “\\r\\n”')],
          program: prog(parser({ trim: false })),
          predict: { label: L('Сколько команд второго терминала получат ERR 1?', 'Екінші терминалдың неше командасы ERR 1 алады?', 'How many commands of the second terminal will get ERR 1?'), unit: '', compare: 'errLines' },
          checks: [metric('replyMatch', { eq: true, fail: L('Ответы не совпадают с протоколом.', 'Жауаптар хаттамаға сәйкес емес.', 'The replies do not match the protocol.') })],
          hints: [
            L('Выведи длину команды: у "PING\\r" она 5, а не 4.', 'Команда ұзындығын шығар: "PING\\r"-да ол 4 емес, 5.', 'Print the command length: "PING\\r" has 5, not 4.'),
            L('Перед сравнением убери невидимые символы по краям строки.', 'Салыстыру алдында жол шеттеріндегі көрінбейтін таңбаларды алып таста.', 'Before comparing, remove invisible characters at the edges.'),
            L('Первой строкой handle(): cmd.trim();', 'handle() бірінші жолы: cmd.trim();', 'The first line of handle(): cmd.trim();'),
          ],
          reference: cfg(parser({})),
          wrong: bad(parser({ trim: false }), L('\\r остаётся в команде: "PING\\r" не равно "PING".', '\\r командада қалады: "PING\\r" "PING"-ке тең емес.', '\\r stays in the command: "PING\\r" is not "PING".')),
          skill: 'conditions',
        }),
        numberQuiz('cr-code', L('Какой код у символа \\r?', '\\r таңбасының коды қандай?', 'What is the code of the \\r character?'), 13, 0, undefined, L('\\r — 13 (возврат каретки), \\n — 10 (перевод строки).', '\\r — 13 (кареткаға оралу), \\n — 10 (жол ауыстыру).', '\\r is 13 (carriage return), \\n is 10 (line feed).'), 'data'),
        choice('robust', L('Какое правило делает приёмник надёжнее?', 'Қандай ереже қабылдағышты сенімдірек етеді?', 'Which rule makes a receiver more robust?'), [
          L('Строго отправляй, мягко принимай', 'Қатаң жібер, жұмсақ қабылда', 'Be strict in what you send, lenient in what you accept'),
          L('Принимай только идеальные команды', 'Тек мінсіз командаларды қабылда', 'Accept only perfect commands'),
          L('Отвечай на всё OK', 'Бәріне OK деп жауап бер', 'Answer OK to everything'),
        ], 0, L('Лишний \\r или пробел — не повод отказать. Но неверное число — повод: мягкость не означает угадывание.', 'Артық \\r немесе бос орын — бас тартуға себеп емес. Бірақ қате сан — себеп: жұмсақтық болжау дегенді білдірмейді.', 'An extra \\r or space is no reason to refuse. A wrong number is: leniency does not mean guessing.'), 'conditions'),
      ],
    },
    // 4
    {
      title: L('Команда по частям', 'Бөліктерге бөлінген команда', 'A command in pieces'),
      goal: L('Повторить контрольный опыт: «SET 25» с переводом строки приходит тремя пакетами, а ответ OK 25 появляется один раз и только после конца строки.', 'Бақылау тәжірибесін қайталау: жол ауыстыруы бар «SET 25» үш пакетпен келеді, ал OK 25 жауабы бір рет және тек жол соңынан кейін шығады.', 'Repeat the control experiment: “SET 25” with a newline arrives in three packets, and the reply OK 25 appears once and only after the end of line.'),
      summary: L('Порт не знает о командах: байты приходят кусками как попало. Приёмник копит байты в строку и разбирает её только по \\n. Иначе «SE», «T 2», «5» станут тремя неизвестными командами.', 'Порт командалар туралы білмейді: байттар кез келген бөліктермен келеді. Қабылдағыш байттарды жолға жинап, оны тек \\n бойынша талдайды. Әйтпесе «SE», «T 2», «5» үш белгісіз командаға айналады.', 'The port knows nothing about commands: bytes arrive in arbitrary pieces. The receiver accumulates bytes into a line and parses it only at \\n. Otherwise “SE”, “T 2”, “5” become three unknown commands.'),
      minutes: 12,
      practice: 16,
      skills: ['microcontrollers', 'variables'],
      steps: [
        lab({
          id: 'pieces',
          mode: 'experiment',
          title: L('Три пакета', 'Үш пакет', 'Three packets'),
          task: L('Команда приходит кусками «SE», «T 2», «5\\n». Стартовый скетч разбирает каждый кусок сразу. Переделай приём так, чтобы ответ был один — OK 25 — и вентилятор стал 25. Проверь на втором разбиении.', 'Команда «SE», «T 2», «5\\n» бөліктерімен келеді. Бастапқы скетч әр бөлікті бірден талдайды. Жауап біреу — OK 25 — болатындай және желдеткіш 25 болатындай қабылдауды қайта жаса. Екінші бөлуде тексер.', 'The command arrives in pieces “SE”, “T 2”, “5\\n”. The starting sketch parses each piece at once. Rework reception so there is a single reply — OK 25 — and the fan becomes 25. Check on the second split.'),
          scene: proto({ duration: 2.5 }),
          variants: [{ packets: SPLIT }, { packets: [[0.4, 'S'], [0.6, 'ET'], [0.9, ' 25'], [1.3, '\n']] }],
          variantLabels: [L('Разбиение 1', '1-бөлу', 'Split 1'), L('Разбиение 2', '2-бөлу', 'Split 2')],
          program: prog(parser({ lineMode: 'chunk' })),
          predict: { label: L('Сколько ответов даст стартовый скетч?', 'Бастапқы скетч неше жауап береді?', 'How many replies will the starting sketch give?'), unit: '', compare: 'replyCount' },
          checks: [metric('replyMatch', { eq: true, fail: L('Ответы не совпадают: команда разобрана по кускам.', 'Жауаптар сәйкес емес: команда бөліктер бойынша талданды.', 'The replies differ: the command was parsed in pieces.') }), metric('earlyReplies', { eq: 0 }), matchTruth('fan', 'fan')],
          hints: [
            L('Три ответа ERR 1 — по одному на каждый кусок.', 'Үш ERR 1 жауабы — әр бөлікке бір.', 'Three ERR 1 replies — one per piece.'),
            L('Копи байты в строку line и вызывай handle() только когда пришёл \\n.', 'Байттарды line жолына жинап, handle()-ды тек \\n келгенде шақыр.', 'Accumulate bytes in the string line and call handle() only when \\n arrives.'),
            L('char c = Serial.read(); if (c == \'\\n\') { handle(line); line = ""; } else { line += c; }', 'char c = Serial.read(); if (c == \'\\n\') { handle(line); line = ""; } else { line += c; }', 'char c = Serial.read(); if (c == \'\\n\') { handle(line); line = ""; } else { line += c; }'),
          ],
          reference: cfg(parser({})),
          wrong: bad(parser({ lineMode: 'chunk' }), L('Каждый кусок разобран как команда: три ERR 1, вентилятор не включён.', 'Әр бөлік команда ретінде талданды: үш ERR 1, желдеткіш қосылмады.', 'Each piece was parsed as a command: three ERR 1, the fan is off.')),
          skill: 'microcontrollers',
        }),
        choice('when-reply', L('Когда приёмник должен ответить на команду?', 'Қабылдағыш командаға қашан жауап беруі керек?', 'When must the receiver reply to a command?'), [
          L('Один раз, после конца строки', 'Бір рет, жол соңынан кейін', 'Once, after the end of line'),
          L('На каждый пришедший кусок', 'Келген әр бөлікке', 'For every piece that arrives'),
          L('Через фиксированную паузу', 'Белгіленген үзілістен кейін', 'After a fixed pause'),
        ], 0, L('Пауза ненадёжна: сеть может задержать кусок на любое время. Маркер конца строки — нет.', 'Үзіліс сенімсіз: желі бөлікті кез келген уақытқа кідіртуі мүмкін. Жол соңы маркері — жоқ.', 'A pause is unreliable: the network may delay a piece for any time. An end-of-line marker is not.'), 'microcontrollers'),
        numberQuiz('line-len', L('После кусков «SE» и «T 2» что лежит в line и какой длины?', '«SE» және «T 2» бөліктерінен кейін line-да не жатыр және ұзындығы қандай?', 'After the pieces “SE” and “T 2”, what is in line and how long is it?'), 5, 0, undefined, L('"SET 2" — 5 символов; команда ещё не полная, отвечать рано.', '"SET 2" — 5 таңба; команда әлі толық емес, жауап беруге ерте.', '"SET 2" — 5 characters; the command is not complete yet, too early to reply.'), 'variables'),
      ],
    },
    // 5
    {
      title: L('Проверка диапазона', 'Ауқымды тексеру', 'Range checking'),
      goal: L('Отклонять SET 999 и SET -5 с ответом ERR 2, сохраняя прежнюю уставку 25.', 'SET 999 және SET -5-ті ERR 2 жауабымен қабылдамау, бұрынғы 25 баптауын сақтау.', 'Reject SET 999 and SET -5 with ERR 2 while keeping the previous setpoint of 25.'),
      summary: L('Команда может быть синтаксически верной, но опасной. Диапазон 0…100 проверяют до изменения состояния: при ошибке уставка остаётся прежней.', 'Команда синтаксистік тұрғыдан дұрыс, бірақ қауіпті болуы мүмкін. 0…100 ауқымын күйді өзгерткенге дейін тексереді: қателікте баптау бұрынғы күйінде қалады.', 'A command can be syntactically right but dangerous. The 0…100 range is checked before the state changes: on error the setpoint stays as it was.'),
      minutes: 12,
      practice: 15,
      skills: ['conditions', 'microcontrollers'],
      steps: [
        lab({
          id: 'range',
          title: L('SET 999', 'SET 999', 'SET 999'),
          task: L('После SET 25 приходит SET 999. Вентилятор не должен измениться. Добавь проверку диапазона и проверь второй сценарий.', 'SET 25-тен кейін SET 999 келеді. Желдеткіш өзгермеуі керек. Ауқым тексерісін қос және екінші сценарийді тексер.', 'After SET 25 comes SET 999. The fan must not change. Add a range check and check the second scenario.'),
          scene: proto({ duration: 3 }),
          variants: [{ packets: [[0.5, 'SET 25\n'], [1.2, 'SET 999\n'], [2, 'GET\n']] }, { packets: [[0.5, 'SET 60\n'], [1, 'SET -5\n'], [1.6, 'SET 101\n'], [2.2, 'GET\n']] }],
          variantLabels: [L('Сценарий 1', '1-сценарий', 'Scenario 1'), L('Сценарий 2', '2-сценарий', 'Scenario 2')],
          program: prog(parser({ range: false })),
          predict: { label: L('Какое значение получит вентилятор после SET 999 (ШИМ до 255)?', 'SET 999-дан кейін желдеткіш қандай мән алады (ШИМ 255-ке дейін)?', 'What value will the fan get after SET 999 (PWM up to 255)?'), unit: '', compare: 'fan' },
          checks: [matchTruth('fan', 'fan', { fail: L('Уставка изменилась на недопустимую.', 'Баптау рұқсат етілмегенге өзгерді.', 'The setpoint changed to a forbidden value.') }), metric('replyMatch', { eq: true })],
          hints: [
            L('analogWrite(9, 999) превращается в 255 — вентилятор на полную.', 'analogWrite(9, 999) 255-ке айналады — желдеткіш толық қуатта.', 'analogWrite(9, 999) becomes 255 — the fan at full power.'),
            L('Проверку ставь до fan = v.', 'Тексерісті fan = v-ге дейін қой.', 'Put the check before fan = v.'),
            L('if (v < 0 || v > MAX) { Serial.println("ERR 2"); return; }', 'if (v < 0 || v > MAX) { Serial.println("ERR 2"); return; }', 'if (v < 0 || v > MAX) { Serial.println("ERR 2"); return; }'),
          ],
          reference: cfg(parser({})),
          wrong: bad(parser({ range: false }), L('Без проверки SET 999 включил вентилятор на полную.', 'Тексерусіз SET 999 желдеткішті толық қосты.', 'Without a check SET 999 put the fan to full power.')),
          skill: 'conditions',
        }),
        choice('order', L('Где проверять диапазон?', 'Ауқымды қай жерде тексеру керек?', 'Where should the range be checked?'), [
          L('До изменения состояния и до ответа OK', 'Күйді өзгерткенге дейін және OK жауабына дейін', 'Before changing the state and before replying OK'),
          L('После analogWrite', 'analogWrite-тан кейін', 'After analogWrite'),
          L('В терминале — плате не нужно', 'Терминалда — платаға керек емес', 'In the terminal — the board does not need it'),
        ], 0, L('Терминалу нельзя доверять: команду может прислать кто угодно. Последний рубеж — сама плата.', 'Терминалға сенуге болмайды: команданы кез келген адам жіберуі мүмкін. Соңғы шекара — платаның өзі.', 'The terminal cannot be trusted: anyone can send a command. The last line of defence is the board itself.'), 'conditions'),
        numberQuiz('kept', L('SET 60, SET -5, SET 101, GET. Какое число вернёт GET?', 'SET 60, SET -5, SET 101, GET. GET қандай сан қайтарады?', 'SET 60, SET -5, SET 101, GET. What number will GET return?'), 60, 0, undefined, L('-5 и 101 вне диапазона и отклонены, остаётся 60.', '-5 пен 101 ауқымнан тыс және қабылданбады, 60 қалады.', '-5 and 101 are out of range and rejected; 60 remains.'), 'conditions'),
      ],
    },
    // 6
    {
      title: L('Ответ с кодом ошибки', 'Қате коды бар жауап', 'A reply with an error code'),
      goal: L('Воспроизвести ошибку «повреждённый пакет меняет уставку», найти момент расхождения, изменить одну проверку и подтвердить на новом наборе команд.', '«Зақымдалған пакет баптауды өзгертеді» қатесін қайталау, сәйкессіздік сәтін табу, бір тексерісті өзгерту және жаңа командалар жиынында растау.', 'Reproduce the mistake “a damaged packet changes the setpoint”, find the divergence, change one check and confirm on a new set of commands.'),
      summary: L('toInt() читает цифры до первого чужого символа: «2?5» превращается в 2. Повреждённый пакет становится настоящей командой. Проверка «всё — цифры» отвечает ERR 3 и сохраняет уставку.', 'toInt() бірінші бөгде таңбаға дейінгі цифрларды оқиды: «2?5» 2-ге айналады. Зақымдалған пакет нағыз командаға айналады. «Бәрі — цифр» тексерісі ERR 3 деп жауап беріп, баптауды сақтайды.', 'toInt() reads digits up to the first foreign character: “2?5” becomes 2. A damaged packet turns into a real command. A check that “all are digits” replies ERR 3 and keeps the setpoint.'),
      minutes: 13,
      practice: 16,
      skills: ['conditions', 'microcontrollers'],
      steps: [
        lab({
          id: 'damaged',
          mode: 'experiment',
          title: L('Помеха на линии', 'Желідегі кедергі', 'Interference on the line'),
          task: L('Помеха испортила один байт: пришло «SET 2?5». Найди момент, когда вентилятор изменился, исправь одну проверку и убедись на втором наборе: все ответы по протоколу с кодами.', 'Кедергі бір байтты бұзды: «SET 2?5» келді. Желдеткіш өзгерген сәтті тап, бір тексерісті түзет және екінші жиында көз жеткіз: барлық жауап кодтармен хаттама бойынша.', 'Interference spoiled one byte: “SET 2?5” arrived. Find the moment the fan changed, fix one check and make sure on the second set: every reply follows the protocol with codes.'),
          scene: proto({ duration: 3 }),
          variants: [{ packets: [[0.5, 'SET 25\n'], [1.2, 'SET 2?5\n'], [2, 'GET\n']] }, { packets: [[0.5, 'SET 70\n'], [1, 'SET 7O\n'], [1.5, 'SET 1.5\n'], [2, 'FAN 3\n'], [2.4, 'GET\n']] }],
          variantLabels: [L('Набор 1', '1-жиын', 'Set 1'), L('Набор 2, новые помехи', '2-жиын, жаңа кедергілер', 'Set 2, new interference')],
          program: prog(parser({ numCheck: false })),
          predict: { label: L('Какой будет уставка после «SET 2?5»?', '«SET 2?5»-тен кейін баптау қандай болады?', 'What will the setpoint be after “SET 2?5”?'), unit: '', compare: 'fan' },
          checks: [matchTruth('fan', 'fan', { fail: L('Повреждённый пакет изменил уставку.', 'Зақымдалған пакет баптауды өзгертті.', 'A damaged packet changed the setpoint.') }), metric('replyMatch', { eq: true })],
          hints: [
            L('В мониторе «OK 2» — плата приняла мусор за число.', 'Мониторда «OK 2» — плата қоқысты сан деп қабылдады.', 'The monitor shows “OK 2” — the board took garbage for a number.'),
            L('Перед toInt() проверь, что аргумент состоит только из цифр (и, может быть, минуса в начале).', 'toInt() алдында аргумент тек цифрлардан (және, мүмкін, басындағы минустан) тұратынын тексер.', 'Before toInt() check the argument consists only of digits (and maybe a leading minus).'),
            L('if (!isNumber(arg)) { Serial.println("ERR 3"); return; }', 'if (!isNumber(arg)) { Serial.println("ERR 3"); return; }', 'if (!isNumber(arg)) { Serial.println("ERR 3"); return; }'),
          ],
          reference: cfg(parser({})),
          wrong: bad(parser({ numCheck: false }), L('«2?5» прочитано как 2: уставка испорчена.', '«2?5» 2 ретінде оқылды: баптау бұзылды.', '“2?5” was read as 2: the setpoint is spoiled.')),
          wrongs: [bad(parser({ codes: false }), L('Ответы без кодов: оператор не узнает, что именно не так.', 'Кодсыз жауаптар: оператор нақты не дұрыс емес екенін білмейді.', 'Replies without codes: the operator will not know what exactly is wrong.'))],
          skill: 'conditions',
        }),
        choice('code-why', L('Зачем ответу ERR нужен номер?', 'ERR жауабына нөмір не үшін керек?', 'Why does an ERR reply need a number?'), [
          L('Программа на другой стороне решает по номеру: повторить, исправить или сообщить человеку', 'Екінші жақтағы бағдарлама нөмір бойынша шешеді: қайталау, түзету немесе адамға хабарлау', 'The program on the other side decides by the number: retry, correct or tell a person'),
          L('Для красоты', 'Әдемілік үшін', 'For looks'),
          L('Чтобы занять больше байтов', 'Көбірек байт алу үшін', 'To use more bytes'),
        ], 0, L('ERR 2 (диапазон) — человек ввёл не то; ERR 3 (не число) — возможна помеха, стоит повторить.', 'ERR 2 (ауқым) — адам басқасын енгізді; ERR 3 (сан емес) — кедергі болуы мүмкін, қайталаған жөн.', 'ERR 2 (range) — a person typed the wrong thing; ERR 3 (not a number) — possibly interference, worth retrying.'), 'conditions'),
        numberQuiz('toint', L('Что вернёт "7O".toInt() (буква O вместо нуля)?', '"7O".toInt() не қайтарады (нөлдің орнына O әрпі)?', 'What does "7O".toInt() return (the letter O instead of zero)?'), 7, 0, undefined, L('toInt останавливается на букве: 7. Без проверки уставка стала бы 7 вместо 70.', 'toInt әріпте тоқтайды: 7. Тексерусіз баптау 70 орнына 7 болар еді.', 'toInt stops at the letter: 7. Without a check the setpoint would be 7 instead of 70.'), 'variables'),
      ],
    },
    // 7
    {
      title: L('Адрес I²C', 'I²C мекенжайы', 'The I²C address'),
      goal: L('Найти правильный адрес термометра на шине I²C и прочитать температуру без ошибок.', 'I²C шинасындағы термометрдің дұрыс мекенжайын табу және температураны қатесіз оқу.', 'Find the thermometer’s correct address on the I²C bus and read the temperature without errors.'),
      summary: L('На шине I²C каждый прибор отвечает только на свой 7-битный адрес. Чужой адрес — тишина (NACK), endTransmission() возвращает 2. Адрес берут из документации или сканируют шину.', 'I²C шинасында әр аспап тек өзінің 7 биттік мекенжайына жауап береді. Бөгде мекенжай — тыныштық (NACK), endTransmission() 2 қайтарады. Мекенжайды құжаттамадан алады немесе шинаны сканерлейді.', 'On the I²C bus each instrument answers only its own 7-bit address. A wrong address gets silence (NACK); endTransmission() returns 2. The address comes from the datasheet or a bus scan.'),
      minutes: 12,
      practice: 15,
      skills: ['microcontrollers'],
      steps: [
        lab({
          id: 'addr',
          title: L('Не тот адрес', 'Басқа мекенжай', 'The wrong address'),
          task: L('Скетч обращается к 0x40, и каждый ответ — ERR 4. По паспорту термометра (адрес 0x48) исправь адрес и запиши его в десятичном виде.', 'Скетч 0x40-қа жүгінеді, әр жауап — ERR 4. Термометр паспорты бойынша (мекенжай 0x48) мекенжайды түзет және оны ондық түрде жаз.', 'The sketch addresses 0x40 and every reply is ERR 4. Using the thermometer passport (address 0x48), fix the address and write it in decimal.'),
          scene: proto({ i2c: [{ addr: 0x48, temp: 23.5 }], duration: 3 }),
          program: prog(thermo({ addr: '0x40' })),
          answers: [numAnswer('addr', L('Адрес в десятичном виде', 'Ондық түрдегі мекенжай', 'Address in decimal'), '')],
          predict: { label: L('Сколько раз прибор не ответит (NACK) за 3 с?', '3 с ішінде аспап неше рет жауап бермейді (NACK)?', 'How many times will the instrument not answer (NACK) in 3 s?'), unit: '', compare: 'nacks' },
          checks: [metric('nacks', { eq: 0 }), metric('dev1Lines', { min: 10 }), answerIs('addr', 'addr')],
          hints: [
            L('Счётчик NACK растёт на каждом опросе: прибора с адресом 0x40 нет.', 'NACK санағышы әр сұрауда өседі: 0x40 мекенжайлы аспап жоқ.', 'The NACK counter grows on each poll: there is no instrument at 0x40.'),
            L('const int ADDR1 = 0x48;', 'const int ADDR1 = 0x48;', 'const int ADDR1 = 0x48;'),
            L('0x48 = 4 · 16 + 8 = 72.', '0x48 = 4 · 16 + 8 = 72.', '0x48 = 4 · 16 + 8 = 72.'),
          ],
          reference: cfg(thermo({}), { answers: { addr: 72 } }),
          wrong: bad(thermo({ addr: '0x40' }), L('По адресу 0x40 никого нет.', '0x40 мекенжайында ешкім жоқ.', 'Nobody is at 0x40.'), { answers: { addr: 64 } }),
          wrongs: [bad(thermo({}), L('0x48 в десятичном виде — 72, а не 48.', 'Ондық түрде 0x48 — 48 емес, 72.', '0x48 in decimal is 72, not 48.'), { answers: { addr: 48 } })],
          skill: 'microcontrollers',
        }),
        numberQuiz('addr-count', L('Сколько разных адресов даёт 7-битный адрес I²C?', '7 биттік I²C мекенжайы неше түрлі мекенжай береді?', 'How many different addresses does a 7-bit I²C address give?'), 128, 0, undefined, L('2⁷ = 128 (часть зарезервирована, обычно используют 0x08…0x77).', '2⁷ = 128 (бір бөлігі резервте, әдетте 0x08…0x77 қолданады).', '2⁷ = 128 (some are reserved; usually 0x08…0x77 are used).'), 'microcontrollers'),
        choice('same-addr', L('Два одинаковых термометра с адресом 0x48 на одной шине. Что будет?', 'Бір шинада 0x48 мекенжайлы екі бірдей термометр. Не болады?', 'Two identical thermometers at 0x48 on one bus. What happens?'), [
          L('Они ответят одновременно и испортят данные — второму меняют адрес перемычкой', 'Олар бір уақытта жауап беріп, деректерді бұзады — екіншісінің мекенжайын секіргішпен өзгертеді', 'They answer at once and spoil the data — the second one’s address is changed with a jumper'),
          L('Ответит тот, что ближе', 'Жақынырағы жауап береді', 'The closer one answers'),
          L('Ничего страшного', 'Қорқынышты ештеңе жоқ', 'Nothing bad'),
        ], 0, L('У многих датчиков есть выводы A0–A2 для выбора адреса: 0x48, 0x49 и т. д.', 'Көп датчиктерде мекенжай таңдауға арналған A0–A2 шықпалары бар: 0x48, 0x49 және т. б.', 'Many sensors have A0–A2 pins to pick the address: 0x48, 0x49 and so on.'), 'microcontrollers'),
      ],
    },
    // 8
    {
      title: L('Подтяжка линий', 'Желілерді тарту', 'Pull-up lines'),
      goal: L('Заставить шину без внешних резисторов работать, включив внутреннюю подтяжку, и выяснить, на какой частоте её хватает.', 'Ішкі тартуды қосып, сыртқы резисторларсыз шинаны жұмыс істету және ол қандай жиілікте жететінін анықтау.', 'Make a bus without external resistors work by enabling the internal pull-ups, and find out at which frequency they suffice.'),
      summary: L('Линии SDA и SCL только «тянут вниз»; вверх их возвращают резисторы подтяжки. Без них шина молчит. Внутренние (~35 кОм) — слабые: хватает на 100 кГц, но не на 400 кГц. Надёжно — внешние 4,7 кОм.', 'SDA және SCL желілері тек «төмен тартады»; жоғары оларды тарту резисторлары қайтарады. Оларсыз шина үндемейді. Ішкілері (~35 кОм) — әлсіз: 100 кГц-ке жетеді, бірақ 400 кГц-ке емес. Сенімдісі — сыртқы 4,7 кОм.', 'SDA and SCL only “pull down”; pull-up resistors bring them back up. Without them the bus is silent. Internal ones (~35 kΩ) are weak: enough for 100 kHz but not 400 kHz. Reliable: external 4.7 kΩ.'),
      minutes: 12,
      practice: 15,
      skills: ['microcontrollers', 'electricity'],
      steps: [
        lab({
          id: 'pullup',
          title: L('Шина без резисторов', 'Резисторсыз шина', 'A bus without resistors'),
          task: L('На макете забыли резисторы подтяжки. Включи внутреннюю подтяжку SDA (A4) и SCL (A5) и добейся ответов термометра.', 'Макетте тарту резисторларын ұмытқан. SDA (A4) және SCL (A5) ішкі тартуын қосып, термометр жауаптарына қол жеткіз.', 'The pull-up resistors were forgotten on the breadboard. Enable the internal pull-ups of SDA (A4) and SCL (A5) and get replies from the thermometer.'),
          scene: proto({ i2c: [{ addr: 0x48, temp: 23.5 }], pullups: false, duration: 3 }),
          program: prog(thermo({ clock: 400000 })),
          predict: { label: L('Сколько верных строк с температурой выведет стартовый скетч?', 'Бастапқы скетч температурамен неше дұрыс жол шығарады?', 'How many correct temperature lines will the starting sketch print?'), unit: '', compare: 'dev1Lines' },
          checks: [metric('dev1Lines', { min: 10, fail: L('Термометр не отвечает: шина не работает.', 'Термометр жауап бермейді: шина жұмыс істемейді.', 'The thermometer does not answer: the bus is not working.') })],
          hints: [
            L('Без подтяжки линии не возвращаются в 1 — ни одного ответа.', 'Тартусыз желілер 1-ге оралмайды — бірде-бір жауап жоқ.', 'Without pull-ups the lines do not return to 1 — no replies.'),
            L('pinMode(A4, INPUT_PULLUP); pinMode(A5, INPUT_PULLUP); — перед Wire.begin().', 'pinMode(A4, INPUT_PULLUP); pinMode(A5, INPUT_PULLUP); — Wire.begin() алдында.', 'pinMode(A4, INPUT_PULLUP); pinMode(A5, INPUT_PULLUP); — before Wire.begin().'),
            L('Слабой подтяжке не хватает на 400 кГц: убери Wire.setClock(400000).', 'Әлсіз тартуға 400 кГц жетпейді: Wire.setClock(400000) алып таста.', 'Weak pull-ups are not enough for 400 kHz: remove Wire.setClock(400000).'),
          ],
          reference: cfg(thermo({ pull: true })),
          wrong: bad(thermo({ clock: 400000 }), L('Без подтяжки шина молчит.', 'Тартусыз шина үндемейді.', 'Without pull-ups the bus is silent.')),
          wrongs: [bad(thermo({ pull: true, clock: 400000 }), L('Внутренней подтяжки не хватает на 400 кГц.', 'Ішкі тарту 400 кГц-ке жетпейді.', 'Internal pull-ups are not enough for 400 kHz.'))],
          alt: [cfg(thermo({ pull: true, clock: 100000 }))],
          skill: 'electricity',
        }),
        choice('fix-hw', L('Какое решение правильное для готового прибора?', 'Дайын аспап үшін қандай шешім дұрыс?', 'Which solution is right for a finished device?'), [
          L('Поставить внешние резисторы 4,7 кОм на SDA и SCL', 'SDA мен SCL-ге 4,7 кОм сыртқы резисторлар қою', 'Fit external 4.7 kΩ resistors on SDA and SCL'),
          L('Оставить внутренние и снизить частоту до 10 кГц', 'Ішкілерін қалдырып, жиілікті 10 кГц-ке түсіру', 'Keep the internal ones and lower the frequency to 10 kHz'),
          L('Подтяжка не нужна', 'Тарту керек емес', 'Pull-ups are not needed'),
        ], 0, L('Внутренняя подтяжка — временная заплатка для макета. Внешние резисторы дают крутые фронты и запас по длине проводов.', 'Ішкі тарту — макетке арналған уақытша жамау. Сыртқы резисторлар тік фронттар мен сым ұзындығы бойынша қор береді.', 'Internal pull-ups are a temporary patch for a breadboard. External resistors give sharp edges and margin for wire length.'), 'electricity'),
        numberQuiz('i2c-a4', L('Какой номер вывода у A4 на Uno (A0 = 14)?', 'Uno-да A4 шықпасының нөмірі қандай (A0 = 14)?', 'What pin number does A4 have on the Uno (A0 = 14)?'), 18, 0, undefined, L('A0…A5 — это 14…19, значит A4 = 18 (SDA), A5 = 19 (SCL).', 'A0…A5 — бұл 14…19, демек A4 = 18 (SDA), A5 = 19 (SCL).', 'A0…A5 are 14…19, so A4 = 18 (SDA), A5 = 19 (SCL).'), 'microcontrollers'),
      ],
    },
    // 9
    {
      title: L('Чтение регистра', 'Регистрді оқу', 'Reading a register'),
      goal: L('Прочитать регистр ID (0x0F) термометра и получить 163, а не температуру.', 'Термометрдің ID регистрін (0x0F) оқу және температураны емес, 163-ті алу.', 'Read the thermometer’s ID register (0x0F) and get 163, not the temperature.'),
      summary: L('Чтение регистра — два шага: записать номер регистра (указатель), затем запросить байты. Без первого шага прибор отдаёт регистр, на который указатель смотрел раньше.', 'Регистрді оқу — екі қадам: регистр нөмірін (көрсеткішті) жазу, сосын байттарды сұрау. Бірінші қадамсыз аспап көрсеткіш бұрын қараған регистрді береді.', 'Reading a register takes two steps: write the register number (the pointer), then request bytes. Without the first step the device returns whichever register the pointer was on before.'),
      minutes: 12,
      practice: 15,
      skills: ['microcontrollers', 'data'],
      steps: [
        lab({
          id: 'register',
          title: L('Кто ты?', 'Сен кімсің?', 'Who are you?'),
          task: L('Скетч должен печатать ID прибора (регистр 0x0F, ожидается 163), а печатает 0. Исправь чтение.', 'Скетч аспап ID-ін (0x0F регистрі, 163 күтіледі) басуы керек, ал ол 0 басады. Оқуды түзет.', 'The sketch must print the device ID (register 0x0F, 163 expected) but prints 0. Fix the reading.'),
          scene: proto({ i2c: [{ addr: 0x48, temp: 23.5, id: 0xa3 }], duration: 2 }),
          program: prog(thermo({ id: true, pointer: false })),
          predict: { label: L('Какое число печатает стартовый скетч?', 'Бастапқы скетч қандай сан басады?', 'What number does the starting sketch print?'), unit: '', compare: 'lastNum' },
          checks: [matchTruth('lastNum', 'id', { fail: L('Прочитан не регистр ID.', 'ID регистрі оқылмады.', 'The ID register was not read.') })],
          hints: [
            L('0 — это старший байт температуры (регистр 0).', '0 — бұл температураның жоғарғы байты (0 регистрі).', '0 is the high byte of the temperature (register 0).'),
            L('Перед requestFrom запиши номер регистра: beginTransmission, write(0x0F), endTransmission.', 'requestFrom алдында регистр нөмірін жаз: beginTransmission, write(0x0F), endTransmission.', 'Before requestFrom write the register number: beginTransmission, write(0x0F), endTransmission.'),
            L('Wire.beginTransmission(addr); Wire.write(0x0F); if (Wire.endTransmission() != 0) return -1;', 'Wire.beginTransmission(addr); Wire.write(0x0F); if (Wire.endTransmission() != 0) return -1;', 'Wire.beginTransmission(addr); Wire.write(0x0F); if (Wire.endTransmission() != 0) return -1;'),
          ],
          reference: cfg(thermo({ id: true })),
          wrong: bad(thermo({ id: true, pointer: false }), L('Указатель не установлен: прочитан регистр 0.', 'Көрсеткіш орнатылмаған: 0 регистрі оқылды.', 'The pointer was not set: register 0 was read.')),
          skill: 'microcontrollers',
        }),
        numberQuiz('hex', L('ID 0xA3 — сколько это в десятичном виде?', 'ID 0xA3 — ондық түрде бұл қанша?', 'ID 0xA3 — what is it in decimal?'), 163, 0, undefined, L('A = 10: 10 · 16 + 3 = 163.', 'A = 10: 10 · 16 + 3 = 163.', 'A = 10: 10 · 16 + 3 = 163.'), 'data'),
        numberQuiz('temp-bytes', L('Регистр температуры дал байты 0 и 235 (температура × 10). Какая температура, °C?', 'Температура регистрі 0 және 235 байттарын берді (температура × 10). Температура қандай, °C?', 'The temperature register gave bytes 0 and 235 (temperature × 10). What is the temperature, °C?'), 23.5, 0.01, L('°C', '°C', '°C'), L('(0 · 256 + 235) / 10 = 23,5 °C.', '(0 · 256 + 235) / 10 = 23,5 °C.', '(0 · 256 + 235) / 10 = 23.5 °C.'), 'data'),
      ],
    },
    // 10
    {
      title: L('Выбор устройства SPI', 'SPI құрылғысын таңдау', 'Selecting an SPI device'),
      goal: L('Опросить два устройства SPI по очереди без конфликтов на линии MISO.', 'Екі SPI құрылғысын MISO желісінде қақтығыссыз кезекпен сұрау.', 'Poll two SPI devices in turn without conflicts on the MISO line.'),
      summary: L('В SPI устройство слушает, пока его линия CS в LOW. Если CS не вернуть в HIGH, при обращении к другому устройству ответят оба — данные испорчены. В setup обе линии ставят HIGH.', 'SPI-да құрылғы оның CS желісі LOW болғанша тыңдайды. CS HIGH-қа қайтарылмаса, басқа құрылғыға жүгінгенде екеуі де жауап береді — деректер бұзылады. setup-та екі желі де HIGH-қа қойылады.', 'In SPI a device listens while its CS line is LOW. If CS is not returned HIGH, both devices answer when the other one is addressed — data is spoiled. In setup both lines are set HIGH.'),
      minutes: 12,
      practice: 15,
      skills: ['microcontrollers'],
      steps: [
        lab({
          id: 'spi',
          title: L('Два голоса на одной линии', 'Бір желіде екі дауыс', 'Two voices on one line'),
          task: L('Устройство A отвечает 90, B — 195. Скетч печатает нули. Найди, почему выбраны оба, и исправь.', 'A құрылғысы 90, B — 195 деп жауап береді. Скетч нөлдер басады. Неге екеуі де таңдалғанын тауып, түзет.', 'Device A answers 90, B answers 195. The sketch prints zeros. Find why both are selected and fix it.'),
          scene: proto({ spi: [{ cs: 10, id: 90 }, { cs: 7, id: 195 }], duration: 2.5 }),
          program: prog(spiSketch({ release: false })),
          predict: { label: L('Сколько конфликтов на линии будет за 2,5 с?', '2,5 с ішінде желіде неше қақтығыс болады?', 'How many line conflicts will there be in 2.5 s?'), unit: '', compare: 'conflicts' },
          checks: [metric('conflicts', { eq: 0 }), metric('spiWrong', { eq: 0 }), metric('spiRight', { min: 8 })],
          hints: [
            L('После первого ask(CS_A) линия CS_A так и осталась в LOW.', 'Бірінші ask(CS_A)-дан кейін CS_A желісі LOW күйінде қалды.', 'After the first ask(CS_A) the CS_A line stayed LOW.'),
            L('После transfer() отпусти устройство.', 'transfer()-ден кейін құрылғыны босат.', 'Release the device after transfer().'),
            L('digitalWrite(cs, HIGH); перед return id;', 'return id; алдында digitalWrite(cs, HIGH);', 'digitalWrite(cs, HIGH); before return id;'),
          ],
          reference: cfg(spiSketch({})),
          wrong: bad(spiSketch({ release: false }), L('CS не отпускается: выбраны оба устройства.', 'CS босатылмайды: екі құрылғы да таңдалған.', 'CS is never released: both devices are selected.')),
          wrongs: [bad(spiSketch({ idle: false }), L('В начале обе линии CS в LOW: первый опрос испорчен.', 'Басында екі CS желісі де LOW: бірінші сұрау бұзылды.', 'At the start both CS lines are LOW: the first poll is spoiled.'))],
          skill: 'microcontrollers',
        }),
        choice('spi-vs-i2c', L('Чем выбор устройства в SPI отличается от I²C?', 'SPI-да құрылғыны таңдау I²C-ден немен ерекшеленеді?', 'How does device selection in SPI differ from I²C?'), [
          L('SPI — отдельный провод CS на устройство, I²C — адрес в сообщении', 'SPI — құрылғыға бөлек CS сымы, I²C — хабарламадағы мекенжай', 'SPI uses a separate CS wire per device, I²C an address in the message'),
          L('Ничем', 'Ештеңемен', 'In nothing'),
          L('В SPI адрес длиннее', 'SPI-да мекенжай ұзынырақ', 'SPI addresses are longer'),
        ], 0, L('Поэтому SPI быстрее и проще, но тратит по выводу на каждое устройство.', 'Сондықтан SPI жылдамырақ және қарапайым, бірақ әр құрылғыға бір шықпа жұмсайды.', 'That is why SPI is faster and simpler but costs a pin per device.'), 'microcontrollers'),
        numberQuiz('spi-pins', L('Сколько выводов нужно для SPI с тремя устройствами (MOSI, MISO, SCK и CS)?', 'Үш құрылғысы бар SPI үшін неше шықпа керек (MOSI, MISO, SCK және CS)?', 'How many pins does SPI with three devices need (MOSI, MISO, SCK and CS)?'), 6, 0, undefined, L('3 общих + 3 линии CS = 6.', '3 ортақ + 3 CS желісі = 6.', '3 shared + 3 CS lines = 6.'), 'microcontrollers'),
      ],
    },
    // 11
    {
      title: L('Тайм-аут ответа', 'Жауап тайм-ауты', 'A reply timeout'),
      goal: L('Сделать так, чтобы пропажа второго термометра не останавливала опрос первого.', 'Екінші термометрдің жоғалуы біріншісін сұрауды тоқтатпайтындай ету.', 'Make the loss of the second thermometer not stop polling the first.'),
      summary: L('Цикл «ждать, пока придут 2 байта» без ограничения вечен, если прибор пропал. Проверяй, что вернули endTransmission() и requestFrom(), и при ошибке отвечай ERR 4 и иди дальше.', 'Аспап жоғалса, «2 байт келгенше күту» шектеусіз циклі мәңгі. endTransmission() мен requestFrom() не қайтарғанын тексер, қатеде ERR 4 деп жауап беріп, әрі қарай жүр.', 'A “wait until 2 bytes arrive” loop with no limit is endless if the device vanished. Check what endTransmission() and requestFrom() returned; on error reply ERR 4 and move on.'),
      minutes: 12,
      practice: 16,
      skills: ['microcontrollers', 'conditions'],
      steps: [
        lab({
          id: 'timeout',
          title: L('Пропавший прибор', 'Жоғалған аспап', 'A vanished instrument'),
          task: L('Второй термометр (0x49) пропадает на 2-й секунде. Скетч замирает, и первый (0x48) тоже перестаёт показываться. Исправь ожидание ответа, проверь на втором сценарии.', 'Екінші термометр (0x49) 2-секундта жоғалады. Скетч қатып қалады, біріншісі (0x48) де көрсетілмей қалады. Жауап күтуді түзет, екінші сценарийде тексер.', 'The second thermometer (0x49) vanishes at second 2. The sketch freezes and the first (0x48) stops showing too. Fix the reply wait, check on the second scenario.'),
          scene: proto({ duration: 5 }),
          variants: [{ i2c: [{ addr: 0x48, temp: 23.5 }, { addr: 0x49, temp: 41.2, off: [2, 6] }] }, { i2c: [{ addr: 0x48, temp: 19.0 }, { addr: 0x49, temp: 36.8, off: [1, 3] }] }],
          variantLabels: [L('Сценарий 1', '1-сценарий', 'Scenario 1'), L('Сценарий 2, прибор вернулся', '2-сценарий, аспап оралды', 'Scenario 2, the instrument came back')],
          program: prog(thermo({ two: true, wait: 'blocking' })),
          predict: { label: L('Сколько строк T1 появится после пропажи второго?', 'Екіншісі жоғалғаннан кейін неше T1 жолы шығады?', 'How many T1 lines will appear after the second vanishes?'), unit: '', compare: 'dev1After' },
          checks: [metric('dev1After', { min: 8, fail: L('После пропажи второго прибора первый перестал опрашиваться.', 'Екінші аспап жоғалғаннан кейін біріншісі сұралмай қалды.', 'After the second instrument vanished the first stopped being polled.') }), metric('errLines', { min: 3 })],
          hints: [
            L('Скетч застрял в while (Wire.available() < 2).', 'Скетч while (Wire.available() < 2) ішінде тұрып қалды.', 'The sketch is stuck in while (Wire.available() < 2).'),
            L('requestFrom() сразу говорит, сколько байт пришло: 0 — прибора нет.', 'requestFrom() қанша байт келгенін бірден айтады: 0 — аспап жоқ.', 'requestFrom() tells at once how many bytes came: 0 means no instrument.'),
            L('if (Wire.endTransmission() != 0) return -999; if (Wire.requestFrom(addr, 2) != 2) return -999;', 'if (Wire.endTransmission() != 0) return -999; if (Wire.requestFrom(addr, 2) != 2) return -999;', 'if (Wire.endTransmission() != 0) return -999; if (Wire.requestFrom(addr, 2) != 2) return -999;'),
          ],
          reference: cfg(thermo({ two: true })),
          wrong: bad(thermo({ two: true, wait: 'blocking' }), L('Бесконечное ожидание: опрос остановился целиком.', 'Шексіз күту: сұрау толығымен тоқтады.', 'An endless wait: polling stopped entirely.')),
          skill: 'conditions',
        }),
        choice('timeout-rule', L('Какое правило защищает от зависания на связи?', 'Байланыста қатып қалудан қандай ереже қорғайды?', 'Which rule protects against hanging on a link?'), [
          L('Любое ожидание ответа ограничено по времени или числу попыток', 'Жауапты кез келген күту уақытпен немесе әрекеттер санымен шектелген', 'Every wait for a reply is limited in time or attempts'),
          L('Ждать, пока прибор ответит', 'Аспап жауап бергенше күту', 'Wait until the device answers'),
          L('Опрашивать только один прибор', 'Тек бір аспапты сұрау', 'Poll only one device'),
        ], 0, L('Отказ одного прибора не должен валить остальные. Это главный принцип диагностики.', 'Бір аспаптың істен шығуы қалғандарын құлатпауы керек. Бұл диагностиканың басты қағидасы.', 'One device failing must not bring down the others. That is the core principle of diagnostics.'), 'conditions'),
        numberQuiz('t1-count', L('Опрос каждые 250 мс. Сколько строк T1 должно выйти за 3 с после пропажи второго?', 'Сұрау әр 250 мс сайын. Екіншісі жоғалғаннан кейін 3 с ішінде неше T1 жолы шығуы керек?', 'Polling every 250 ms. How many T1 lines should appear in the 3 s after the second vanishes?'), 12, 1, undefined, L('3000 / 250 = 12.', '3000 / 250 = 12.', '3000 / 250 = 12.'), 'data'),
      ],
    },
    // 12
    {
      title: L('Проект «Пульт двух приборов»', '«Екі аспаптың пульті» жобасы', 'Project “Two-instrument console”'),
      goal: L('Собрать пульт: команды по протоколу из кусков, проверка числа и диапазона, опрос двух термометров по команде GET 1/GET 2 с продолжением работы при пропаже прибора — на трёх сценариях.', 'Пультті құрастыру: бөліктерден хаттама бойынша командалар, сан мен ауқымды тексеру, GET 1/GET 2 командасы бойынша екі термометрді сұрау, аспап жоғалғанда жұмысты жалғастыру — үш сценарийде.', 'Build a console: protocol commands from pieces, number and range checks, polling two thermometers on GET 1/GET 2, continuing when a device vanishes — on three scenarios.'),
      summary: L('Пульт объединяет всё: приём строки до \\n, trim, проверки числа и диапазона с кодами, опрос I²C с проверкой ответа. Каждая проверка закрывает свой сбой связи.', 'Пульт бәрін біріктіреді: \\n-ге дейін жолды қабылдау, trim, кодтармен сан мен ауқымды тексеру, жауапты тексерумен I²C сұрау. Әр тексеріс өз байланыс ақауын жабады.', 'The console combines everything: receiving a line up to \\n, trim, number and range checks with codes, I²C polling with reply checks. Each check closes its own link failure.'),
      minutes: 15,
      practice: 35,
      skills: ['microcontrollers', 'conditions'],
      steps: [
        theory('brief', L('Требования', 'Талаптар', 'Requirements'), L(
          `${PROTOCOL.ru}\n\n**Сценарии:** A — команды кусками и «SET 2?5»; B — «\\r\\n» и SET 999; C — второй термометр пропадает и возвращается. Все ответы должны совпасть с протоколом, уставка — сохраниться.`,
          `${PROTOCOL.kk}\n\n**Сценарийлер:** A — бөліктердегі командалар және «SET 2?5»; B — «\\r\\n» және SET 999; C — екінші термометр жоғалып, қайта оралады. Барлық жауап хаттамаға сәйкес келуі, баптау сақталуы керек.`,
          `${PROTOCOL.en}\n\n**Scenarios:** A — commands in pieces and “SET 2?5”; B — “\\r\\n” and SET 999; C — the second thermometer vanishes and comes back. All replies must match the protocol and the setpoint must survive.`,
        )),
        choice('plan', L('С чего начать отладку пульта?', 'Пульт жөндеуін неден бастау керек?', 'Where to start debugging the console?'), [
          L('Прогнать три сценария и сравнить ответы с протоколом построчно', 'Үш сценарийді өткізіп, жауаптарды хаттамамен жол бойынша салыстыру', 'Run the three scenarios and compare replies with the protocol line by line'),
          L('Переписать всё с нуля', 'Бәрін нөлден қайта жазу', 'Rewrite everything from scratch'),
          L('Поднять скорость порта', 'Порт жылдамдығын көтеру', 'Raise the port speed'),
        ], 0, L('Расхождение в первой же неверной строке показывает, какая проверка отсутствует.', 'Бірінші қате жолдағы сәйкессіздік қай тексеріс жоқ екенін көрсетеді.', 'The divergence at the first wrong line shows which check is missing.'), 'data'),
        lab({
          id: 'project',
          mode: 'project',
          title: L('Пульт двух приборов', 'Екі аспаптың пульті', 'Two-instrument console'),
          task: L('Стартовый пульт разбирает каждый кусок как команду, верит toInt() и ждёт прибор бесконечно. Пройди три сценария, найди расхождения, исправь, проверь снова все и защити решение.', 'Бастапқы пульт әр бөлікті команда ретінде талдайды, toInt()-ке сенеді және аспапты шексіз күтеді. Үш сценарийден өт, сәйкессіздіктерді тап, түзет, бәрін қайта тексер және шешімді қорға.', 'The starting console parses each piece as a command, trusts toInt() and waits for a device forever. Go through the three scenarios, find the divergences, fix them, check all again and defend the solution.'),
          scene: proto({ duration: 4.5 }),
          variants: [
            { i2c: [{ addr: 0x48, temp: 23.5 }, { addr: 0x49, temp: 41.2 }], packets: [[0.3, 'SE'], [0.5, 'T 3'], [0.7, '0\n'], [1.2, 'SET 2?5\n'], [1.8, 'GET 1\n'], [2.4, 'GET\n']] },
            { i2c: [{ addr: 0x48, temp: 21.0 }, { addr: 0x49, temp: 38.4 }], packets: [[0.3, 'PING\r\n'], [0.8, 'SET 55\r\n'], [1.3, 'SET 999\r\n'], [1.9, 'GET 2\r\n'], [2.5, 'GET\r\n']] },
            { i2c: [{ addr: 0x48, temp: 19.5 }, { addr: 0x49, temp: 44.0, off: [1, 2.6] }], packets: [[0.4, 'SET 40\n'], [1.4, 'GET 2\n'], [1.8, 'GET 1\n'], [3.2, 'GET 2\n'], [3.8, 'GET\n']] },
          ],
          variantLabels: [L('Сценарий A', 'A сценарийі', 'Scenario A'), L('Сценарий B', 'B сценарийі', 'Scenario B'), L('Сценарий C', 'C сценарийі', 'Scenario C')],
          program: prog(parser({ lineMode: 'chunk', numCheck: false, i2c: 'blocking' })),
          checks: [
            metric('replyMatch', { eq: true, fail: L('Ответы расходятся с протоколом.', 'Жауаптар хаттамадан ауытқиды.', 'The replies diverge from the protocol.') }),
            matchTruth('fan', 'fan'),
            metric('earlyReplies', { eq: 0 }),
            explainCheck(25),
          ],
          explain: {
            prompt: L('Защита: какие сбои связи были в сценариях A, B и C, какая проверка закрывает каждый и что пульт отвечает, когда прибор пропал?', 'Қорғау: A, B және C сценарийлерінде қандай байланыс ақаулары болды, әрқайсысын қандай тексеріс жабады және аспап жоғалғанда пульт не жауап береді?', 'Defence: what link failures were in scenarios A, B and C, which check closes each and what does the console reply when a device is gone?'),
            rubric: [
              L('Объяснён приём строки до \\n', '\\n-ге дейін жол қабылдау түсіндірілді', 'Receiving a line up to \\n is explained'),
              L('Объяснены проверки числа и диапазона с кодами', 'Кодтармен сан мен ауқым тексерістері түсіндірілді', 'Number and range checks with codes are explained'),
              L('Объяснена проверка ответа I²C и ERR 4', 'I²C жауабын тексеру және ERR 4 түсіндірілді', 'The I²C reply check and ERR 4 are explained'),
              L('Сказано, что уставка сохраняется', 'Баптау сақталатыны айтылды', 'It is said that the setpoint is kept'),
            ],
          },
          hints: [
            L('Сценарий A: три ответа на один SET — разбор по кускам; «OK 2» — нет проверки числа.', 'A сценарийі: бір SET-ке үш жауап — бөліктер бойынша талдау; «OK 2» — сан тексерісі жоқ.', 'Scenario A: three replies to one SET — parsing by pieces; “OK 2” — no number check.'),
            L('Сценарий C: после GET 2 пульт замолкает — бесконечное ожидание I²C.', 'C сценарийі: GET 2-ден кейін пульт үндемей қалады — шексіз I²C күту.', 'Scenario C: after GET 2 the console goes silent — an endless I²C wait.'),
            L('Нужны: приём по \\n, isNumber, проверка endTransmission/requestFrom.', 'Керек: \\n бойынша қабылдау, isNumber, endTransmission/requestFrom тексерісі.', 'Needed: receive by \\n, isNumber, checking endTransmission/requestFrom.'),
          ],
          reference: cfg(parser({ i2c: 'check' }), { explain: 'Строку собираю по байтам до перевода строки и убираю \\r через trim. Аргумент SET проверяю на цифры (ERR 3) и диапазон (ERR 2), уставка при ошибке не меняется. Ответ термометра проверяю, при пропаже отвечаю ERR 4 и продолжаю работу.' }),
          wrong: bad(parser({ lineMode: 'chunk', numCheck: false, i2c: 'blocking' }), L('Разбор по кускам, «SET 2?5» = 2, зависание на пропавшем приборе.', 'Бөліктер бойынша талдау, «SET 2?5» = 2, жоғалған аспапта қатып қалу.', 'Parsing by pieces, “SET 2?5” = 2, freezing on a vanished device.'), { explain: 'Пульт отвечает на каждую пришедшую часть сразу, поэтому работает быстро, а прибор всегда дождётся ответа от термометра, если подождать подольше.' }),
          wrongs: [bad(parser({ i2c: 'blocking' }), L('Протокол верный, но ожидание I²C бесконечное: сценарий C замирает.', 'Хаттама дұрыс, бірақ I²C күту шексіз: C сценарийі қатып қалады.', 'The protocol is right but the I²C wait is endless: scenario C freezes.'), { explain: 'Собираю строку до перевода строки, проверяю число и диапазон с кодами ошибок, а термометр жду до тех пор, пока он не ответит, так надёжнее.' })],
          skill: 'microcontrollers',
        }),
      ],
    },
  ],
}
