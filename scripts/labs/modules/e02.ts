/** E02 "Wi-Fi and the local network" — the wifi scene (ESP32 weather station, a teaching Wi-Fi model with outages). */

import { L, type L3, type ModuleSrc, choice, explainCheck, lab, match, matchTruth, metric, numberQuiz } from '../lib'

const wifi = (extra: Record<string, unknown> = {}) => ({ kind: 'wifi', ...extra })
const prog = (start: string) => ({ lang: 'esp32' as const, start })
const cfg = (program: string) => ({ config: { program } })
const bad = (program: string, why: L3) => ({ config: { program }, why })

// ── Sketches ───────────────────────────────────────────────────────────────

const head = (ssid = 'RoboLab', pass = 'robot2024') => `#include <WiFi.h>

const char* SSID = "${ssid}";
const char* PASS = "${pass}";
`

const join = (ssid: string, pass = 'robot2024') => `${head(ssid, pass)}
unsigned long printAt = 0;

void setup() {
  Serial.begin(115200);
  WiFi.begin(SSID, PASS);
}

void loop() {
  if (millis() - printAt >= 500) {
    printAt += 500;
    Serial.println(WiFi.status());
  }
}
`

const BLOCKING = `${head()}const int SENSOR = 34;
unsigned long readAt = 0;

void setup() {
  Serial.begin(115200);
  while (WiFi.status() != WL_CONNECTED) {
    WiFi.begin(SSID, PASS);
    delay(2000);
  }
  readAt = millis();
}

void loop() {
  if (millis() - readAt >= 1000) {
    readAt += 1000;
    Serial.println(analogRead(SENSOR));
  }
}
`
const nonBlocking = (retry = 2000, led: 'none' | 'mirror' | 'onlyOnTry' | 'once' = 'none') => `${head()}const int SENSOR = 34;
const int LINK_LED = 2;
const unsigned long RETRY = ${retry};
unsigned long readAt = 0;
unsigned long tryAt = 0;

void setup() {
  Serial.begin(115200);
  pinMode(LINK_LED, OUTPUT);
  WiFi.begin(SSID, PASS);
}

void loop() {
  unsigned long now = millis();
  bool online = WiFi.status() == WL_CONNECTED;
${led === 'mirror' ? '  digitalWrite(LINK_LED, online);\n' : led === 'once' ? '  if (online) {\n    digitalWrite(LINK_LED, HIGH);\n  }\n' : ''}
  if (!online && now - tryAt >= RETRY) {
    WiFi.begin(SSID, PASS);
    tryAt = now;
${led === 'onlyOnTry' ? '    digitalWrite(LINK_LED, online);\n' : ''}  }

  if (now - readAt >= 1000) {
    readAt += 1000;
    Serial.println(analogRead(SENSOR));
  }
}
`
const SPAM = `${head()}const int SENSOR = 34;
const int LINK_LED = 2;
unsigned long readAt = 0;

void setup() {
  Serial.begin(115200);
  pinMode(LINK_LED, OUTPUT);
}

void loop() {
  unsigned long now = millis();
  bool online = WiFi.status() == WL_CONNECTED;
  digitalWrite(LINK_LED, online);

  if (!online) {
    WiFi.begin(SSID, PASS);
  }

  if (now - readAt >= 1000) {
    readAt += 1000;
    Serial.println(analogRead(SENSOR));
  }
}
`

/** Retry with doubling: `cap` 0 = no cap; `reset` = start over at 1 s after a success; `firstWait` 0 = double before the first wait. */
const backoff = (o: { cap?: number; reset?: boolean; doubleFirst?: boolean } = {}) => `${head()}const int SENSOR = 34;
const int LINK_LED = 2;
unsigned long readAt = 0;
unsigned long tryAt = 0;
unsigned long backoff = ${o.doubleFirst ? 2000 : 1000};

void setup() {
  Serial.begin(115200);
  pinMode(LINK_LED, OUTPUT);
}

void loop() {
  unsigned long now = millis();
  bool online = WiFi.status() == WL_CONNECTED;
  digitalWrite(LINK_LED, online);

  if (online) {
${o.reset === false ? '' : '    backoff = 1000;\n'}    tryAt = now;
  } else if (now - tryAt >= backoff) {
    WiFi.begin(SSID, PASS);
    tryAt = now;
    backoff = backoff * 2;
${o.cap ? `    if (backoff > ${o.cap}) {\n      backoff = ${o.cap};\n    }\n` : ''}  }

  if (now - readAt >= 1000) {
    readAt += 1000;
    Serial.println(analogRead(SENSOR));
  }
}
`
const FIXED_RETRY = backoff().replace('    backoff = backoff * 2;\n', '').replace('    backoff = 1000;\n', '').replace('unsigned long backoff = 1000;', 'unsigned long backoff = 2000;')

const rssi = (mode: 'raw' | 'avg' | 'avgHyst') => `${head()}const int WEAK_LED = 4;
const int N = 8;
int samples[N];
int filled = 0;
int pos = 0;
bool weak = false;
unsigned long rssiAt = 0;

void setup() {
  Serial.begin(115200);
  pinMode(WEAK_LED, OUTPUT);
  WiFi.begin(SSID, PASS);
}

void loop() {
  if (WiFi.status() != WL_CONNECTED) return;
  if (millis() - rssiAt < 250) return;
  rssiAt += 250;
  int r = WiFi.RSSI();
${
  mode === 'raw'
    ? `  weak = r < -75;
  digitalWrite(WEAK_LED, weak);
  Serial.println(r);
}
`
    : `  samples[pos] = r;
  pos = (pos + 1) % N;
  if (filled < N) filled++;
  long sum = 0;
  for (int i = 0; i < filled; i++) {
    sum += samples[i];
  }
  int avg = sum / filled;
${mode === 'avg' ? '  weak = avg < -75;\n' : '  if (!weak && avg < -75) {\n    weak = true;\n  }\n  if (weak && avg > -70) {\n    weak = false;\n  }\n'}  digitalWrite(WEAK_LED, weak);
  Serial.println(avg);
}
`
}`

/** The station with a buffer: `buf` 'none' drops offline readings, 'oldest' stops when full, 'ring' forgets the oldest; `stamp` read or send time. */
const station = (o: { buf?: 'none' | 'oldest' | 'ring'; size?: number; stamp?: 'read' | 'send'; cap?: number } = {}) => {
  const size = o.size ?? 32
  const buf = o.buf ?? 'ring'
  const stampAtRead = (o.stamp ?? 'read') === 'read'
  const cap = o.cap ?? 8000
  const top = `${head()}const int SENSOR = 34;
const int LINK_LED = 2;
`
  const retry = `
void setup() {
  Serial.begin(115200);
  pinMode(LINK_LED, OUTPUT);
}

void loop() {
  unsigned long now = millis();
  bool online = WiFi.status() == WL_CONNECTED;
  digitalWrite(LINK_LED, online);

  if (online) {
    backoff = 1000;
    tryAt = now;
  } else if (now - tryAt >= backoff) {
    WiFi.begin(SSID, PASS);
    tryAt = now;
    backoff = backoff * 2;
${cap ? `    if (backoff > ${cap}) {\n      backoff = ${cap};\n    }\n` : ''}  }
`
  const timers = `unsigned long readAt = 0;
unsigned long tryAt = 0;
unsigned long backoff = 1000;
`
  if (buf === 'none')
    return `${top}${timers}${retry}
  if (now - readAt >= 1000) {
    readAt += 1000;
    int raw = analogRead(SENSOR);
    if (online) {
      Cloud.send(raw, now);
    }
  }
}
`
  return `${top}const int BUF = ${size};

int bufVal[BUF];
${stampAtRead ? 'unsigned long bufStamp[BUF];\n' : ''}int head = 0;
int count = 0;
${timers}
void store(int v, unsigned long stamp) {
${
  buf === 'ring'
    ? `  if (count == BUF) {
    head = (head + 1) % BUF;
    count--;
  }
`
    : `  if (count == BUF) {
    return;
  }
`
}  int i = (head + count) % BUF;
  bufVal[i] = v;
${stampAtRead ? '  bufStamp[i] = stamp;\n' : ''}  count++;
}

void flush() {
  while (count > 0) {
    if (!Cloud.send(bufVal[head], ${stampAtRead ? 'bufStamp[head]' : 'millis()'})) {
      return;
    }
    head = (head + 1) % BUF;
    count--;
  }
}
${retry}
  if (now - readAt >= 1000) {
    readAt += 1000;
    store(analogRead(SENSOR), now);
  }
  if (online) {
    flush();
  }
}
`
}

/** Lesson 1: the station never asks to join. */
const NO_BEGIN = `${head()}
unsigned long printAt = 0;

void setup() {
  Serial.begin(115200);
}

void loop() {
  if (millis() - printAt >= 500) {
    printAt += 500;
    Serial.println(WiFi.status());
  }
}
`
/** begin every 0.5 s: each new begin aborts the 1.5 s join. */
const BEGIN_EVERY_PRINT = NO_BEGIN.replace('    Serial.println(WiFi.status());\n', '    WiFi.begin(SSID, PASS);\n    Serial.println(WiFi.status());\n')

/** Lesson 2: `leak` prints the password to the monitor. */
const joinLeak = (ssid: string, pass = 'robot2024', leak = true) =>
  leak ? join(ssid, pass).replace('  WiFi.begin(SSID, PASS);\n', '  Serial.print("Joining ");\n  Serial.print(SSID);\n  Serial.print(" with ");\n  Serial.println(PASS);\n  WiFi.begin(SSID, PASS);\n') : join(ssid, pass)

/** Lesson 4: when to read the address. */
const IP_EARLY = `${head()}
void setup() {
  Serial.begin(115200);
  WiFi.begin(SSID, PASS);
  Serial.println(WiFi.localIP());
}

void loop() {
}
`
const ipOnce = (mode: 'edge' | 'always' | 'wait') =>
  mode === 'wait'
    ? `${head()}
void setup() {
  Serial.begin(115200);
  WiFi.begin(SSID, PASS);
  while (WiFi.status() != WL_CONNECTED) {
    delay(100);
  }
  Serial.println(WiFi.localIP());
}

void loop() {
}
`
    : `${head()}
bool shown = false;

void setup() {
  Serial.begin(115200);
  WiFi.begin(SSID, PASS);
}

void loop() {
  bool online = WiFi.status() == WL_CONNECTED;
${
  mode === 'always'
    ? '  if (online) {\n    Serial.println(WiFi.localIP());\n  }\n'
    : '  if (online && !shown) {\n    Serial.println(WiFi.localIP());\n    shown = true;\n  }\n  if (!online) {\n    shown = false;\n  }\n'
}}
`

/** Lesson 5: the dashboard address. */
const dashboard = (server: string) => `${head()}const int SENSOR = 34;
unsigned long readAt = 0;
bool ready = false;

void setup() {
  Serial.begin(115200);
  WiFi.begin(SSID, PASS);
}

void loop() {
  if (!ready && WiFi.status() == WL_CONNECTED) {
${server}    ready = true;
  }
  if (ready && millis() - readAt >= 1000) {
    readAt += 1000;
    Cloud.send(analogRead(SENSOR));
  }
}
`
const FIXED_HOST = dashboard('    Cloud.begin("192.168.4.40");\n')
const HOST_FROM_IP = dashboard('    String ip = WiFi.localIP();\n    String server = ip.substring(0, ip.lastIndexOf(\'.\')) + ".40";\n    Serial.println(server);\n    Cloud.begin(server);\n')
const HOST_FROM_IP_ALT = dashboard('    String ip = WiFi.localIP();\n    int dot = ip.lastIndexOf(\'.\');\n    Cloud.begin(ip.substring(0, dot + 1) + "40");\n')
const HOST_GATEWAY = dashboard('    Cloud.begin(WiFi.gatewayIP());\n')

/** Lesson 7: a join loop inside loop() stops the measurements. */
const BLOCKING_LOOP = `${head()}const int SENSOR = 34;
unsigned long readAt = 0;

void setup() {
  Serial.begin(115200);
}

void loop() {
  while (WiFi.status() != WL_CONNECTED) {
    WiFi.begin(SSID, PASS);
    delay(2000);
  }
  if (millis() - readAt >= 1000) {
    readAt += 1000;
    Serial.println(analogRead(SENSOR));
  }
}
`

const MODEL = L(
  '_Сеть здесь — учебная модель с описанной областью: подключение занимает 1,5 с, потерю точки доступа станция замечает через 0,3 с, ток радио 130 мА при подключении, 100 мА при включённом радио и 30 мА с выключенным. Программа не выходит в настоящую сеть._',
  '_Мұндағы желі — сипатталған аясы бар оқу моделі: қосылу 1,5 с алады, станция қатынау нүктесінің жоғалғанын 0,3 с кейін байқайды, радио тогы қосылу кезінде 130 мА, радио қосулы кезде 100 мА, сөндірулі кезде 30 мА. Бағдарлама нағыз желіге шықпайды._',
  '_The network here is a teaching model with a described scope: joining takes 1.5 s, the station notices a lost access point after 0.3 s, the radio draws 130 mA while joining, 100 mA with the radio on and 30 mA with it off. The program never reaches a real network._',
)

export const E02: ModuleSrc = {
  code: 'E02',
  family: 'esp32',
  track: 'esp-lab-e02',
  icon: 'Wifi',
  color: 'var(--blk-motor)',
  title: L('Wi-Fi и локальная сеть', 'Wi-Fi және жергілікті желі', 'Wi-Fi and the local network'),
  description: L(
    'Метеостанция на ESP32 в учебной сети: узел и точка доступа, имя сети и секрет, состояния подключения, адрес и подсеть, уровень сигнала, потеря связи, тайм-аут и растущая пауза повтора, работа без сети с буфером и отметками времени и проект «Автономный сетевой маяк».',
    'Оқу желісіндегі ESP32 метеостанциясы: түйін және қатынау нүктесі, желі аты мен құпия, қосылу күйлері, мекенжай және ішкі желі, сигнал деңгейі, байланыстың жоғалуы, тайм-аут және өсетін қайталау үзілісі, буфер мен уақыт белгілері бар желісіз жұмыс және «Автономды желілік маяк» жобасы.',
    'An ESP32 weather station in a teaching network: a node and an access point, the network name and secret, connection states, the address and subnet, signal level, losing the link, a timeout and a growing retry pause, offline work with a buffer and timestamps, and the “Autonomous network beacon” project.',
  ),
  prerequisites: [],
  after: ['esp-lab-e01'],
  route: L('ESP32: связь и данные', 'ESP32: байланыс және деректер', 'ESP32: connectivity and data'),
  units: [L('Узел, сеть и адрес', 'Түйін, желі және мекенжай', 'Node, network and address'), L('Подсеть, сигнал и потеря связи', 'Ішкі желі, сигнал және байланыстың жоғалуы', 'Subnet, signal and link loss'), L('Повторы, буфер и проект', 'Қайталау, буфер және жоба', 'Retries, buffer and the project')],
  sim: 'wifi: скетч ESP32 (C++-подмножество, int 32 бит, АЦП 12 бит) с учебной моделью WiFi (begin/status/disconnect/RSSI/localIP/gatewayIP/subnetMask, адрес по DHCP, приборная панель на узле .40 своей подсети, подключение 1,5 с, обнаружение потери 0,3 с, расписание отключений точки доступа) и сервером Cloud.send; датчик температуры GPIO34 с линейным нагревом 0,25 °C/с; измерения попыток, разрывов, доставки, отметок времени, напечатанных адресов и утечки пароля',
  project: { pass: 'Измерения раз в секунду без пауз > 1,05 с, повторы 1, 2, 4, 8 с с потолком 8 с и сбросом после успеха, индикатор связи отстаёт ≤ 0,6 с, все измерения доставлены с отметкой времени точностью ≤ 0,5 с — при отключении на 12 с, двух отключениях и отключении на 30 с', catch: 'Скетч без потолка задержки не успевает переподключиться за опыт, без буфера теряет все измерения обрыва, с отметкой времени отправки сдвигает их на длину обрыва' },
  lessons: [
    // 1
    {
      title: L('Узел и точка доступа', 'Түйін және қатынау нүктесі', 'A node and an access point'),
      goal: L('Запустить станцию, расшифровать схему стенда и подключить узел к точке доступа: статус 3 не позже 2 с от старта.', 'Станцияны іске қосу, стенд сызбасын түсіну және түйінді қатынау нүктесіне қосу: бастаудан 2 с кешіктірмей 3 күйі.', 'Run the station, read the bench diagram and connect the node to the access point: status 3 within 2 s from the start.'),
      summary: L('Станция (узел, STA) сама просит точку доступа (AP) принять её: без WiFi.begin статус навсегда 0. Подключение занимает 1,5 с, и каждый новый begin начинает его заново.', 'Станция (түйін, STA) қатынау нүктесінен (AP) өзін қабылдауды өзі сұрайды: WiFi.begin болмаса, күй мәңгі 0. Қосылу 1,5 с алады, және әр жаңа begin оны қайтадан бастайды.', 'The station (node, STA) itself asks the access point (AP) to take it in: without WiFi.begin the status stays 0 forever. Joining takes 1.5 s, and each new begin starts it over.'),
      minutes: 12,
      practice: 14,
      skills: ['networks', 'microcontrollers'],
      steps: [
        { id: 'legend', type: 'theory', title: L('Что на стенде', 'Стендте не бар', 'What is on the bench'), body: L(
          `**Точка доступа** (access point, AP) — устройство, которое создаёт сеть и раз в 0,1 с рассылает маяк со своим именем. **Узел** (станция, STA) — наша плата ESP32: она слышит маяки, сама просит принять её и после этого может обмениваться данными.\n\nНа схеме слева — станция: температура камеры и светодиод связи GPIO2; справа — точка доступа; линия между ними — связь (зелёная — подключено, пунктир — идёт подключение). Внизу — шкала времени: красные полосы — точка доступа выключена, штрихи — попытки WiFi.begin.\n\n- \`WiFi.begin(имя, пароль)\` — начать подключение, не дожидаясь результата;\n- \`WiFi.status()\` — где сейчас подключение: 0 — begin не вызывали, 6 — идёт подключение, 3 — подключено.\n\n${MODEL.ru}`,
          `**Қатынау нүктесі** (access point, AP) — желіні құратын және 0,1 с сайын өз атымен маяк жіберетін құрылғы. **Түйін** (станция, STA) — біздің ESP32 платасы: ол маяктарды естиді, өзін қабылдауды өзі сұрайды және содан кейін деректер алмаса алады.\n\nСызбада сол жақта — станция: камера температурасы және GPIO2 байланыс жарықдиоды; оң жақта — қатынау нүктесі; олардың арасындағы сызық — байланыс (жасыл — қосылды, үзік сызық — қосылу жүріп жатыр). Төменде — уақыт шкаласы: қызыл жолақтар — қатынау нүктесі сөндірулі, штрихтар — WiFi.begin әрекеттері.\n\n- \`WiFi.begin(аты, құпиясөз)\` — нәтижені күтпей қосылуды бастау;\n- \`WiFi.status()\` — қосылу қазір қай жерде: 0 — begin шақырылмаған, 6 — қосылу жүріп жатыр, 3 — қосылды.\n\n${MODEL.kk}`,
          `The **access point** (AP) is the device that makes the network and sends a beacon with its name every 0.1 s. The **node** (station, STA) is our ESP32 board: it hears beacons, asks to be taken in and can then exchange data.\n\nOn the diagram the station is on the left: the chamber temperature and the GPIO2 link LED; the access point is on the right; the line between them is the link (green — connected, dashed — joining). At the bottom is the time strip: red bars — the access point is off, ticks — WiFi.begin attempts.\n\n- \`WiFi.begin(name, password)\` — start joining without waiting for the result;\n- \`WiFi.status()\` — where joining is now: 0 — begin not called, 6 — joining, 3 — connected.\n\n${MODEL.en}`,
        ) },
        lab({
          id: 'first',
          title: L('Первое подключение', 'Алғашқы қосылу', 'The first connection'),
          task: L('Запусти скетч как есть: он печатает статус каждые 0,5 с. Добавь подключение так, чтобы статус стал 3 не позже 2 с от старта и не сбрасывался.', 'Скетчті сол күйінде іске қос: ол күйді әр 0,5 с сайын басады. Күй бастаудан 2 с кешіктірмей 3 болып, қайта түспейтіндей қосылуды қос.', 'Run the sketch as it is: it prints the status every 0.5 s. Add joining so the status becomes 3 within 2 s from the start and stays there.'),
          scene: wifi({ duration: 5 }),
          program: prog(NO_BEGIN),
          predict: { label: L('Какой статус напечатает стартовый скетч в конце опыта?', 'Бастапқы скетч тәжірибе соңында қандай күйді басады?', 'Which status will the starting sketch print at the end?'), compare: 'status' },
          checks: [metric('connected', { eq: true, fail: L('Станция не подключилась.', 'Станция қосылмады.', 'The station did not connect.') }), metric('joinS', { min: 0, max: 2 }), metric('attempts', { max: 2, fail: L('Подключение начиналось слишком много раз.', 'Қосылу тым көп рет басталды.', 'Joining was started too many times.') })],
          hints: [
            L('Монитор печатает 0. Что значит 0 по таблице выше?', 'Монитор 0 басады. Жоғарыдағы кесте бойынша 0 нені білдіреді?', 'The monitor prints 0. What does 0 mean in the table above?'),
            L('Подключение начинают один раз — в setup(), а не на каждом проходе: каждый begin начинает 1,5 с подключения заново.', 'Қосылуды бір рет бастайды — setup()-та, әр өтуде емес: әр begin 1,5 с қосылуды қайтадан бастайды.', 'Joining is started once — in setup(), not on every pass: each begin restarts the 1.5 s join.'),
            L('Как для датчика: Serial.begin(115200); — один раз в setup(). Так же WiFi.begin(SSID, PASS);', 'Датчиктегідей: Serial.begin(115200); — setup()-та бір рет. WiFi.begin(SSID, PASS); да солай.', 'Like for a sensor: Serial.begin(115200); — once in setup(). The same for WiFi.begin(SSID, PASS);'),
          ],
          reference: cfg(join('RoboLab')),
          wrong: bad(NO_BEGIN, L('Без WiFi.begin станция даже не пробует подключиться: статус 0.', 'WiFi.begin болмаса, станция қосылуға тырыспайды да: күй 0.', 'Without WiFi.begin the station does not even try: status 0.')),
          wrongs: [bad(BEGIN_EVERY_PRINT, L('begin каждые 0,5 с обрывает подключение, которому нужно 1,5 с: статус всё время 6.', 'Әр 0,5 с сайынғы begin 1,5 с керек қосылуды үзеді: күй үнемі 6.', 'begin every 0.5 s aborts a join that needs 1.5 s: the status stays 6.'))],
          skill: 'networks',
        }),
        numberQuiz('beacons', L('Точка доступа рассылает маяк каждые 0,1 с. Сколько маяков она отправит за время одного подключения (1,5 с)?', 'Қатынау нүктесі маякты әр 0,1 с сайын жібереді. Бір қосылу уақытында (1,5 с) ол неше маяк жібереді?', 'The access point sends a beacon every 0.1 s. How many beacons will it send during one join (1.5 s)?'), 15, 0, undefined, L('1,5 с / 0,1 с = 15. Станция успевает услышать сеть быстро; основное время уходит на обмен «запрос — ответ» и проверку пароля.', '1,5 с / 0,1 с = 15. Станция желіні тез естиді; негізгі уақыт «сұрау — жауап» алмасуына және құпиясөзді тексеруге кетеді.', '1.5 s / 0.1 s = 15. The station hears the network quickly; most of the time goes to the request–reply exchange and the password check.'), 'networks'),
        choice('who', L('Кто начинает подключение в сети Wi-Fi?', 'Wi-Fi желісінде қосылуды кім бастайды?', 'Who starts joining in a Wi-Fi network?'), [
          L('Узел: он слышит маяк и сам просит точку доступа принять его', 'Түйін: ол маякты естиді және қатынау нүктесінен өзін қабылдауды өзі сұрайды', 'The node: it hears the beacon and asks the access point to take it in'),
          L('Точка доступа сама находит все платы и подключает их', 'Қатынау нүктесі барлық платаны өзі тауып, қосады', 'The access point finds all boards and connects them'),
          L('Подключение происходит при подаче питания без программы', 'Қосылу бағдарламасыз қуат берілгенде болады', 'Joining happens at power-up without a program'),
        ], 0, L('Точка доступа только объявляет о себе. Решение подключиться и его повторы — задача программы узла.', 'Қатынау нүктесі тек өзі туралы хабарлайды. Қосылу шешімі және оны қайталау — түйін бағдарламасының міндеті.', 'The access point only announces itself. Deciding to join and retrying are the node program’s job.'), 'networks'),
      ],
    },
    // 2
    {
      title: L('Имя сети и секрет', 'Желі аты және құпия', 'Network name and secret'),
      goal: L('Подключить станцию по имени сети и паролю, по кодам статуса найти, на каком шаге ошибка, и не выдавать пароль в монитор порта.', 'Станцияны желі аты мен құпиясөз бойынша қосу, күй кодтары бойынша қате қай қадамда екенін табу және құпиясөзді порт мониторына шығармау.', 'Connect the station by network name and password, find from the status codes at which step the error is, and keep the password out of the serial monitor.'),
      summary: L('WiFi.begin только начинает подключение; результат виден через WiFi.status(): 3 — подключено, 1 — сеть не найдена, 4 — неверный пароль, 6 — идёт подключение или нет связи.', 'WiFi.begin тек қосылуды бастайды; нәтиже WiFi.status() арқылы көрінеді: 3 — қосылды, 1 — желі табылмады, 4 — құпиясөз қате, 6 — қосылу жүріп жатыр немесе байланыс жоқ.', 'WiFi.begin only starts joining; the result is seen through WiFi.status(): 3 — connected, 1 — network not found, 4 — wrong password, 6 — joining or no link.'),
      minutes: 12,
      practice: 14,
      skills: ['networks', 'microcontrollers'],
      steps: [
        { id: 'codes', type: 'theory', title: L('Коды статуса', 'Күй кодтары', 'Status codes'), body: L(
          `Сеть стенда: имя **RoboLab**, пароль **robot2024** (имя чувствительно к регистру).\n\n| Код | Константа | Значит |\n|---|---|---|\n| 0 | WL_IDLE_STATUS | begin ещё не вызывали |\n| 6 | WL_DISCONNECTED | идёт подключение или связи нет |\n| 3 | WL_CONNECTED | подключено |\n| 1 | WL_NO_SSID_AVAIL | сеть с таким именем не найдена |\n| 4 | WL_CONNECT_FAILED | неверный пароль |\n| 5 | WL_CONNECTION_LOST | связь была и пропала |\n\n${MODEL.ru}`,
          `Стенд желісі: аты **RoboLab**, құпиясөзі **robot2024** (атта бас және кіші әріптер ерекшеленеді).\n\n| Код | Тұрақты | Мағынасы |\n|---|---|---|\n| 0 | WL_IDLE_STATUS | begin әлі шақырылмаған |\n| 6 | WL_DISCONNECTED | қосылу жүріп жатыр немесе байланыс жоқ |\n| 3 | WL_CONNECTED | қосылды |\n| 1 | WL_NO_SSID_AVAIL | мұндай атты желі табылмады |\n| 4 | WL_CONNECT_FAILED | құпиясөз қате |\n| 5 | WL_CONNECTION_LOST | байланыс болды және жоғалды |\n\n${MODEL.kk}`,
          `The bench network: name **RoboLab**, password **robot2024** (the name is case-sensitive).\n\n| Code | Constant | Meaning |\n|---|---|---|\n| 0 | WL_IDLE_STATUS | begin not called yet |\n| 6 | WL_DISCONNECTED | joining, or no link |\n| 3 | WL_CONNECTED | connected |\n| 1 | WL_NO_SSID_AVAIL | no network with that name |\n| 4 | WL_CONNECT_FAILED | wrong password |\n| 5 | WL_CONNECTION_LOST | the link was there and is gone |\n\n${MODEL.en}`,
        ) },
        lab({
          id: 'join',
          title: L('Станция в сети', 'Желідегі станция', 'The station online'),
          task: L('Скетч печатает статус каждые 0,5 с, а при старте — имя сети и пароль. Найди ошибку по коду статуса, добейся статуса 3 не позже 2 с от старта и убери пароль из монитора.', 'Скетч күйді әр 0,5 с сайын, ал бастағанда — желі аты мен құпиясөзді басады. Күй коды бойынша қатені тап, бастаудан 2 с кешіктірмей 3 күйіне қол жеткіз және құпиясөзді мониторнан алып таста.', 'The sketch prints the status every 0.5 s and, at the start, the network name and password. Find the error by the status code, reach status 3 within 2 s from the start and remove the password from the monitor.'),
          scene: wifi({ duration: 5 }),
          program: prog(joinLeak('Robolab')),
          predict: { label: L('Какой код статуса будет в конце опыта?', 'Тәжірибе соңында күй коды қандай болады?', 'Which status code will there be at the end?'), compare: 'status' },
          checks: [metric('connected', { eq: true, fail: L('Станция не подключилась.', 'Станция қосылмады.', 'The station did not connect.') }), metric('joinS', { min: 0, max: 2 }), metric('passLeak', { eq: false, fail: L('Пароль виден в мониторе порта.', 'Құпиясөз порт мониторында көрінеді.', 'The password shows in the serial monitor.') })],
          hints: [
            L('Монитор печатает 6, потом 1. Что значит 1?', 'Монитор 6, сосын 1 басады. 1 нені білдіреді?', 'The monitor prints 6, then 1. What does 1 mean?'),
            L('1 — сеть с таким именем не найдена. Сравни имя в скетче с именем сети буква в букву.', '1 — мұндай атты желі табылмады. Скетчтегі атты желі атымен әріп-әрпімен салыстыр.', '1 — no network with that name. Compare the name in the sketch with the network name letter by letter.'),
            L('const char* SSID = "RoboLab"; — заглавная L. Строку Serial.println(PASS); удали: имя сети печатать можно, секрет — нет.', 'const char* SSID = "RoboLab"; — бас әріп L. Serial.println(PASS); жолын өшір: желі атын басуға болады, құпияны — жоқ.', 'const char* SSID = "RoboLab"; — capital L. Delete Serial.println(PASS); — the network name may be printed, the secret may not.'),
          ],
          reference: cfg(join('RoboLab')),
          wrong: bad(joinLeak('Robolab'), L('Имя чувствительно к регистру: «Robolab» — другая сеть, статус 1.', 'Атта әріп регистрі маңызды: «Robolab» — басқа желі, күй 1.', 'The name is case-sensitive: “Robolab” is another network, status 1.')),
          wrongs: [bad(joinLeak('RoboLab'), L('Станция в сети, но пароль напечатан: его прочитает любой, кто подключит кабель к плате.', 'Станция желіде, бірақ құпиясөз басылған: оны платаға кабель қосқан кез келген адам оқиды.', 'The station is online, but the password is printed: anyone who plugs a cable into the board can read it.')), bad(join('RoboLab', 'Robot2024'), L('Имя верное, пароль нет: статус 4.', 'Аты дұрыс, құпиясөзі жоқ: күй 4.', 'The name is right, the password is not: status 4.'))],
          skill: 'networks',
        }),
        match('codes-match', L('Сопоставь код статуса и что исправлять.', 'Күй кодын және нені түзету керегін сәйкестендір.', 'Match the status code and what to fix.'), [
          { left: L('1', '1', '1'), right: L('имя сети', 'желі аты', 'the network name') },
          { left: L('4', '4', '4'), right: L('пароль', 'құпиясөз', 'the password') },
          { left: L('5', '5', '5'), right: L('связь пропала — нужен повтор', 'байланыс жоғалды — қайталау керек', 'the link is gone — a retry is needed') },
        ], L('Код показывает, на каком шаге ошибка: поиск сети, проверка пароля или уже рабочая связь.', 'Код қате қай қадамда екенін көрсетеді: желіні іздеу, құпиясөзді тексеру немесе жұмыс істеп тұрған байланыс.', 'The code shows at which step the error is: finding the network, checking the password or a working link.'), 'networks'),
        choice('secret', L('Почему пароль сети нельзя печатать в монитор порта, а имя сети — можно?', 'Неге желі құпиясөзін порт мониторына басуға болмайды, ал желі атын — болады?', 'Why may the network name be printed to the serial monitor but not the password?'), [
          L('Имя и так видно всем в маяке, а пароль — единственное, что не пускает чужих', 'Атты маякта бәрі көреді, ал құпиясөз — бөгделерді кіргізбейтін жалғыз нәрсе', 'The name is in every beacon anyway; the password is the only thing keeping strangers out'),
          L('Пароль слишком длинный для монитора', 'Құпиясөз монитор үшін тым ұзын', 'The password is too long for the monitor'),
          L('Печать пароля замедляет подключение', 'Құпиясөзді басу қосылуды баяулатады', 'Printing the password slows joining'),
        ], 0, L('Журнал монитора копируют в отчёты и чаты. Секрет держат только в одном месте — в константе скетча (а лучше в отдельном файле, который не публикуют).', 'Монитор журналын есептер мен чаттарға көшіреді. Құпияны тек бір жерде — скетч тұрақтысында (ал одан да жақсысы жарияланбайтын бөлек файлда) сақтайды.', 'Monitor logs get copied into reports and chats. Keep the secret in one place only — a sketch constant (better, a separate file that is never published).'), 'networks'),
      ],
    },
    // 3
    {
      title: L('Состояния подключения', 'Қосылу күйлері', 'Connection states'),
      goal: L('Показывать состояние связи светодиодом GPIO2 так, чтобы он отставал от настоящего состояния не больше чем на 0,6 с при обрыве и восстановлении.', 'Байланыс күйін GPIO2 жарықдиодымен үзілу мен қалпына келу кезінде нағыз күйден 0,6 с-тан артық қалмайтындай көрсету.', 'Show the link state with the GPIO2 LED so it lags the true state by no more than 0.6 s at loss and recovery.'),
      summary: L('Индикатор должен повторять статус на каждом проходе loop(), а не только в момент подключения или попытки.', 'Индикатор күйді тек қосылу немесе әрекет сәтінде емес, loop()-тың әр өтуінде қайталауы керек.', 'The indicator must mirror the status on every loop() pass, not only at the moment of joining or an attempt.'),
      minutes: 11,
      practice: 14,
      skills: ['networks', 'microcontrollers'],
      steps: [
        lab({
          id: 'link-led',
          mode: 'transfer',
          title: L('Светодиод не врёт', 'Жарықдиод алдамайды', 'The LED does not lie'),
          task: L('Точка доступа пропадает на время. Светодиод GPIO2 должен гаснуть при потере связи и загораться при восстановлении — с отставанием не больше 0,6 с — в обоих сценариях.', 'Қатынау нүктесі уақытша жоғалады. GPIO2 жарықдиоды байланыс жоғалғанда сөніп, қалпына келгенде жануы керек — 0,6 с-тан аспайтын кешігумен — екі сценарийде де.', 'The access point disappears for a while. The GPIO2 LED must go off when the link is lost and light up when it is back — lagging no more than 0.6 s — in both scenarios.'),
          scene: wifi({ duration: 14 }),
          variants: [{ outages: [[4, 9]] }, { outages: [[2, 4], [8, 11]] }],
          variantLabels: [L('Обрыв 4–9 с', '4–9 с үзілу', 'Outage 4–9 s'), L('Два обрыва', 'Екі үзілу', 'Two outages')],
          program: prog(nonBlocking(2000, 'once')),
          predict: { label: L('Сколько секунд светодиод показывает неправду в стартовом скетче (сценарий 1)?', 'Бастапқы скетчте жарықдиод неше секунд жалған көрсетеді (1-сценарий)?', 'For how many seconds does the LED show a falsehood in the starting sketch (scenario 1)?'), unit: 's', compare: 'ledLagS' },
          checks: [metric('ledLagS', { max: 0.6, fail: L('Светодиод долго показывает неверное состояние.', 'Жарықдиод ұзақ уақыт қате күйді көрсетеді.', 'The LED shows the wrong state for a long time.') }), metric('connected', { eq: true })],
          hints: [
            L('Где в скетче светодиод гаснет? Найди digitalWrite(LINK_LED, LOW) — его нет.', 'Скетчте жарықдиод қай жерде сөнеді? digitalWrite(LINK_LED, LOW) тап — ол жоқ.', 'Where does the sketch switch the LED off? Look for digitalWrite(LINK_LED, LOW) — it is not there.'),
            L('Записывай в светодиод сам результат проверки на каждом проходе.', 'Әр өтуде жарықдиодқа тексеру нәтижесінің өзін жаз.', 'Write the check result itself to the LED on every pass.'),
            L('digitalWrite(LINK_LED, online); сразу после bool online = …', 'bool online = … жолынан кейін бірден digitalWrite(LINK_LED, online);', 'digitalWrite(LINK_LED, online); right after bool online = …'),
          ],
          reference: cfg(nonBlocking(2000, 'mirror')),
          wrong: bad(nonBlocking(2000, 'once'), L('Светодиод только включается: после обрыва он горит, хотя связи нет.', 'Жарықдиод тек қосылады: үзілуден кейін байланыс жоқ болса да жанып тұрады.', 'The LED only turns on: after the outage it stays lit with no link.')),
          wrongs: [bad(nonBlocking(2000, 'onlyOnTry'), L('Светодиод обновляется только при попытке раз в 2 с: отставание до 2 с.', 'Жарықдиод тек 2 с сайынғы әрекетте жаңарады: кешігу 2 с-қа дейін.', 'The LED updates only on an attempt every 2 s: up to 2 s of lag.'))],
          skill: 'networks',
        }),
        numberQuiz('lag', L('Связь пропала в 4,0 с, станция заметила потерю в 4,3 с, светодиод обновляется на каждом проходе. Через сколько секунд от выключения точки доступа погаснет светодиод?', 'Байланыс 4,0 с-та жоғалды, станция жоғалуды 4,3 с-та байқады, жарықдиод әр өтуде жаңарады. Қатынау нүктесі сөнгеннен неше секундтан кейін жарықдиод сөнеді?', 'The link was lost at 4.0 s, the station noticed at 4.3 s, the LED updates every pass. How many seconds after the access point went off will the LED go dark?'), 0.3, 0.02, L('с', 'с', 's'), L('Светодиод не может знать больше, чем статус: 0,3 с — время, за которое станция замечает пропажу маяков точки доступа.', 'Жарықдиод күйден артық біле алмайды: 0,3 с — станция қатынау нүктесінің маяктары жоғалғанын байқайтын уақыт.', 'The LED cannot know more than the status: 0.3 s is how long the station takes to notice the access point’s beacons are gone.'), 'networks'),
        choice('led-why', L('Почему индикатор нельзя обновлять только в момент попытки подключения?', 'Неге индикаторды тек қосылу әрекеті сәтінде жаңартуға болмайды?', 'Why can the indicator not be updated only at the moment of a join attempt?'), [L('Связь меняется между попытками, и светодиод покажет старое состояние', 'Байланыс әрекеттер арасында өзгереді, ал жарықдиод ескі күйді көрсетеді', 'The link changes between attempts and the LED would show an old state'), L('digitalWrite мешает подключению', 'digitalWrite қосылуға кедергі жасайды', 'digitalWrite disturbs joining'), L('Светодиод быстро изнашивается', 'Жарықдиод тез тозады', 'The LED wears out quickly')], 0, L('Индикатор — это зеркало статуса: его пишут на каждом проходе, тогда отставание равно только времени обнаружения потери.', 'Индикатор — күйдің айнасы: оны әр өтуде жазады, сонда кешігу тек жоғалуды анықтау уақытына тең.', 'The indicator mirrors the status: write it on every pass and the lag equals only the loss detection time.'), 'networks'),
      ],
    },
    // 4
    {
      title: L('Получение адреса', 'Мекенжай алу', 'Getting an address'),
      goal: L('Узнать адрес, который точка доступа выдала станции, и напечатать его один раз — в момент, когда он появился, в двух разных сетях.', 'Қатынау нүктесі станцияға берген мекенжайды білу және оны пайда болған сәтте бір рет басу — екі түрлі желіде.', 'Find the address the access point gave the station and print it once — when it appears, in two different networks.'),
      summary: L('Адрес (IP) выдаёт точка доступа в конце подключения. До статуса 3 WiFi.localIP() возвращает 0.0.0.0. Печатать адрес нужно по событию «стал в сети», а не сразу после begin и не на каждом проходе.', 'Мекенжайды (IP) қатынау нүктесі қосылу соңында береді. 3 күйіне дейін WiFi.localIP() 0.0.0.0 қайтарады. Мекенжайды begin-нен кейін бірден де, әр өтуде де емес, «желіге кірді» оқиғасы бойынша басу керек.', 'The access point gives the address (IP) at the end of joining. Before status 3 WiFi.localIP() returns 0.0.0.0. Print the address on the “came online” event, not right after begin and not on every pass.'),
      minutes: 12,
      practice: 16,
      skills: ['networks', 'microcontrollers'],
      steps: [
        { id: 'dhcp', type: 'theory', title: L('Откуда берётся адрес', 'Мекенжай қайдан алынады', 'Where the address comes from'), body: L(
          'Чтобы узлы находили друг друга, у каждого в сети есть **адрес** — четыре числа от 0 до 255: `192.168.4.23`. Станция не выбирает его сама: в конце подключения она спрашивает точку доступа, и та выдаёт свободный адрес (служба **DHCP**).\n\n- `WiFi.localIP()` — адрес станции, `0.0.0.0` пока его нет;\n- `WiFi.gatewayIP()` — адрес точки доступа (шлюза).\n\nВ учебной модели `WiFi.localIP()` сразу возвращает текст; на настоящей плате пишут `WiFi.localIP().toString()`.',
          'Түйіндер бір-бірін табуы үшін желідегі әрқайсысының **мекенжайы** бар — 0-ден 255-ке дейінгі төрт сан: `192.168.4.23`. Станция оны өзі таңдамайды: қосылу соңында ол қатынау нүктесінен сұрайды, ал ол бос мекенжай береді (**DHCP** қызметі).\n\n- `WiFi.localIP()` — станция мекенжайы, ол жоқ кезде `0.0.0.0`;\n- `WiFi.gatewayIP()` — қатынау нүктесінің (шлюздің) мекенжайы.\n\nОқу моделінде `WiFi.localIP()` бірден мәтін қайтарады; нағыз платада `WiFi.localIP().toString()` деп жазады.',
          'For nodes to find each other, each one in the network has an **address** — four numbers from 0 to 255: `192.168.4.23`. The station does not pick it: at the end of joining it asks the access point, which hands out a free address (the **DHCP** service).\n\n- `WiFi.localIP()` — the station address, `0.0.0.0` while there is none;\n- `WiFi.gatewayIP()` — the access point (gateway) address.\n\nIn the teaching model `WiFi.localIP()` returns text directly; on a real board one writes `WiFi.localIP().toString()`.',
        ) },
        lab({
          id: 'ip',
          title: L('Адрес в мониторе', 'Монитордағы мекенжай', 'The address in the monitor'),
          task: L('Стартовый скетч печатает адрес сразу после WiFi.begin. Сделай так, чтобы в мониторе появился настоящий адрес станции ровно один раз — в обеих сетях.', 'Бастапқы скетч мекенжайды WiFi.begin-нен кейін бірден басады. Мониторда станцияның нағыз мекенжайы дәл бір рет пайда болатындай жаса — екі желіде де.', 'The starting sketch prints the address right after WiFi.begin. Make the real station address appear in the monitor exactly once — in both networks.'),
          scene: wifi({ duration: 5 }),
          variants: [{ ip: '192.168.4.23' }, { ip: '10.0.7.105' }],
          variantLabels: [L('Сеть класса', 'Сынып желісі', 'Classroom network'), L('Сеть мастерской', 'Шеберхана желісі', 'Workshop network')],
          program: prog(IP_EARLY),
          predict: { label: L('Сколько раз стартовый скетч напечатает настоящий адрес станции?', 'Бастапқы скетч станцияның нағыз мекенжайын неше рет басады?', 'How many times will the starting sketch print the real station address?'), compare: 'ipPrints' },
          checks: [
            metric('zeroShown', { eq: false, fail: L('В мониторе есть 0.0.0.0 — адрес прочитан до подключения.', 'Мониторда 0.0.0.0 бар — мекенжай қосылғанға дейін оқылды.', 'The monitor shows 0.0.0.0 — the address was read before connecting.') }),
            matchTruth('ipShown', 'ip'),
            metric('ipPrints', { eq: 1, fail: L('Адрес напечатан не один раз.', 'Мекенжай бір реттен көп басылды.', 'The address was printed more than once.') }),
          ],
          hints: [
            L('В момент печати статус ещё 6: адреса пока нет.', 'Басу сәтінде күй әлі 6: мекенжай әзірге жоқ.', 'At the moment of printing the status is still 6: there is no address yet.'),
            L('Нужно событие «стал в сети»: статус 3 сейчас, а напечатано ещё не было. Флаг shown помнит, что адрес уже показан.', '«Желіге кірді» оқиғасы керек: қазір күй 3, ал әлі басылмаған. shown жалаушасы мекенжай көрсетілгенін есте сақтайды.', 'You need the “came online” event: status 3 now and not printed yet. A shown flag remembers the address was shown.'),
            L('Как с кнопкой в A02: if (online && !shown) { печать; shown = true; } — и сброс флага, когда связи нет.', 'A02-дегі түймедегідей: if (online && !shown) { басу; shown = true; } — және байланыс жоқта жалаушаны тастау.', 'Like the button in A02: if (online && !shown) { print; shown = true; } — and reset the flag when there is no link.'),
          ],
          reference: cfg(ipOnce('edge')),
          wrong: bad(IP_EARLY, L('Адрес прочитан до конца подключения: 0.0.0.0.', 'Мекенжай қосылу аяқталғанға дейін оқылды: 0.0.0.0.', 'The address was read before joining ended: 0.0.0.0.')),
          wrongs: [bad(ipOnce('always'), L('Печать на каждом проходе: тысячи одинаковых строк, монитор не прочитать.', 'Әр өтуде басу: мыңдаған бірдей жол, мониторды оқу мүмкін емес.', 'Printing on every pass: thousands of identical lines, the monitor is unreadable.'))],
          alt: [cfg(ipOnce('wait'))],
          skill: 'networks',
        }),
        choice('ip-why', L('Почему адрес нельзя записать в скетч заранее, как имя сети?', 'Неге мекенжайды желі аты сияқты скетчке алдын ала жазуға болмайды?', 'Why can the address not be written into the sketch in advance, like the network name?'), [
          L('Его выдаёт точка доступа при подключении, и в другой сети он другой', 'Оны қатынау нүктесі қосылу кезінде береді, ал басқа желіде ол басқа', 'The access point gives it at joining, and in another network it is different'),
          L('Адрес слишком длинный для const char*', 'Мекенжай const char* үшін тым ұзын', 'The address is too long for const char*'),
          L('Адрес меняется каждую секунду', 'Мекенжай әр секунд сайын өзгереді', 'The address changes every second'),
        ], 0, L('Вкладки опыта показали: в классе 192.168.4.23, в мастерской 10.0.7.105 — тот же скетч, разные адреса.', 'Тәжірибе қойындылары көрсетті: сыныпта 192.168.4.23, шеберханада 10.0.7.105 — бір скетч, әртүрлі мекенжайлар.', 'The tabs showed it: 192.168.4.23 in the classroom, 10.0.7.105 in the workshop — the same sketch, different addresses.'), 'networks'),
        numberQuiz('octets', L('Сколько разных значений может принимать одно из четырёх чисел адреса?', 'Мекенжайдың төрт санының біреуі неше түрлі мән қабылдай алады?', 'How many different values can one of the four address numbers take?'), 256, 0, undefined, L('От 0 до 255 — это 256 значений, ровно один байт.', '0-ден 255-ке дейін — бұл 256 мән, дәл бір байт.', 'From 0 to 255 — 256 values, exactly one byte.'), 'networks'),
      ],
    },
    // 5
    {
      title: L('Локальная подсеть', 'Жергілікті ішкі желі', 'The local subnet'),
      goal: L('По адресу станции и маске найти адрес приборной панели в своей подсети и отправлять ей данные в трёх разных сетях.', 'Станция мекенжайы мен маска бойынша өз ішкі желісіндегі аспаптар панелінің мекенжайын табу және оған үш түрлі желіде деректер жіберу.', 'From the station address and the mask find the dashboard address in its own subnet and send data to it in three different networks.'),
      summary: L('Маска 255.255.255.0 говорит: первые три числа — номер сети, последнее — номер узла. Узлы одной подсети говорят напрямую; адрес из чужой подсети уходит на шлюз и в локальной сети без интернета теряется.', '255.255.255.0 маскасы айтады: алғашқы үш сан — желі нөмірі, соңғысы — түйін нөмірі. Бір ішкі желінің түйіндері тікелей сөйлеседі; бөгде ішкі желінің мекенжайы шлюзге кетеді және интернетсіз жергілікті желіде жоғалады.', 'The mask 255.255.255.0 says: the first three numbers are the network number, the last is the node number. Nodes of one subnet talk directly; an address from another subnet goes to the gateway and is lost in a local network without internet.'),
      minutes: 13,
      practice: 17,
      skills: ['networks', 'variables'],
      steps: [
        { id: 'mask', type: 'theory', title: L('Маска подсети', 'Ішкі желі маскасы', 'The subnet mask'), body: L(
          'Адрес состоит из двух частей: **номер сети** и **номер узла**. Где граница, говорит **маска**: там, где в маске 255, — номер сети, где 0 — номер узла.\n\n| | Сеть | Узел |\n|---|---|---|\n| Станция | 192.168.4 | 23 |\n| Маска | 255.255.255 | 0 |\n| Панель | 192.168.4 | 40 |\n\nНомер сети совпал — панель в той же подсети, пакет идёт напрямую. Номер узла 0 обозначает саму сеть, 255 — «всем сразу», поэтому узлам остаются 1…254.\n\nВ стенде приборная панель всегда стоит на узле **40** своей сети. Вызов `Cloud.begin(адрес)` задаёт, куда слать данные; `Cloud.send` возвращает 0, если по этому адресу никто не ответил.',
          'Мекенжай екі бөліктен тұрады: **желі нөмірі** және **түйін нөмірі**. Шекара қайда екенін **маска** айтады: маскада 255 тұрған жер — желі нөмірі, 0 тұрған жер — түйін нөмірі.\n\n| | Желі | Түйін |\n|---|---|---|\n| Станция | 192.168.4 | 23 |\n| Маска | 255.255.255 | 0 |\n| Панель | 192.168.4 | 40 |\n\nЖелі нөмірі сәйкес келді — панель сол ішкі желіде, пакет тікелей жүреді. 0 түйін нөмірі желінің өзін, 255 — «бәріне бірден» дегенді білдіреді, сондықтан түйіндерге 1…254 қалады.\n\nСтендте аспаптар панелі әрқашан өз желісінің **40** түйінінде тұрады. `Cloud.begin(мекенжай)` шақыруы деректерді қайда жіберуді береді; осы мекенжай бойынша ешкім жауап бермесе, `Cloud.send` 0 қайтарады.',
          'An address has two parts: the **network number** and the **node number**. Where the border is, the **mask** says: where the mask has 255 it is the network number, where 0 the node number.\n\n| | Network | Node |\n|---|---|---|\n| Station | 192.168.4 | 23 |\n| Mask | 255.255.255 | 0 |\n| Dashboard | 192.168.4 | 40 |\n\nThe network numbers match — the dashboard is in the same subnet and the packet goes directly. Node number 0 means the network itself, 255 “everyone at once”, so nodes get 1…254.\n\nOn the bench the dashboard always sits at node **40** of its network. `Cloud.begin(address)` sets where data go; `Cloud.send` returns 0 if nobody answered at that address.',
        ) },
        lab({
          id: 'subnet',
          title: L('Панель в своей сети', 'Өз желісіндегі панель', 'The dashboard in its own network'),
          task: L('Станцию переносят между тремя сетями. Скетч шлёт данные на адрес, записанный для сети класса. Вычисли адрес панели из адреса станции, чтобы данные доходили во всех трёх сетях.', 'Станцияны үш желі арасында тасиды. Скетч деректерді сынып желісі үшін жазылған мекенжайға жібереді. Деректер үш желінің бәрінде жететіндей панель мекенжайын станция мекенжайынан есепте.', 'The station is moved between three networks. The sketch sends data to the address written for the classroom network. Compute the dashboard address from the station address so data arrive in all three networks.'),
          scene: wifi({ duration: 12 }),
          variants: [{ ip: '192.168.4.23' }, { ip: '10.0.7.105' }, { ip: '172.16.9.57' }],
          variantLabels: [L('Класс', 'Сынып', 'Classroom'), L('Мастерская', 'Шеберхана', 'Workshop'), L('Выставка', 'Көрме', 'Exhibition')],
          program: prog(FIXED_HOST),
          predict: { label: L('Сколько отправок не дойдёт в сети мастерской за 12 с (вкладка 2)?', 'Шеберхана желісінде 12 с ішінде неше жіберу жетпейді (2-қойынды)?', 'How many sends will fail in the workshop network over 12 s (tab 2)?'), compare: 'hostFails' },
          checks: [
            metric('hostFails', { eq: 0, fail: L('Часть отправок ушла на адрес, где панели нет.', 'Жіберулердің бір бөлігі панель жоқ мекенжайға кетті.', 'Some sends went to an address with no dashboard.') }),
            metric('delivered', { min: 9 }),
          ],
          hints: [
            L('Вкладка 1 работает, 2 и 3 — нет. Чем адрес панели 192.168.4.40 отличается от адреса станции 10.0.7.105?', '1-қойынды жұмыс істейді, 2 және 3 — жоқ. 192.168.4.40 панель мекенжайы 10.0.7.105 станция мекенжайынан немен ерекшеленеді?', 'Tab 1 works, 2 and 3 do not. How does the dashboard address 192.168.4.40 differ from the station address 10.0.7.105?'),
            L('Номер сети — всё до последней точки. Возьми его из WiFi.localIP() и допиши «.40».', 'Желі нөмірі — соңғы нүктеге дейінгінің бәрі. Оны WiFi.localIP()-дан ал да «.40» деп жалғастыр.', 'The network number is everything before the last dot. Take it from WiFi.localIP() and append “.40”.'),
            L('String ip = WiFi.localIP(); String server = ip.substring(0, ip.lastIndexOf(\'.\')) + ".40"; Cloud.begin(server);', 'String ip = WiFi.localIP(); String server = ip.substring(0, ip.lastIndexOf(\'.\')) + ".40"; Cloud.begin(server);', 'String ip = WiFi.localIP(); String server = ip.substring(0, ip.lastIndexOf(\'.\')) + ".40"; Cloud.begin(server);'),
          ],
          reference: cfg(HOST_FROM_IP),
          wrong: bad(FIXED_HOST, L('Адрес панели записан для одной сети: в двух других пакеты уходят на шлюз и теряются.', 'Панель мекенжайы бір желі үшін жазылған: қалған екеуінде пакеттер шлюзге кетіп, жоғалады.', 'The dashboard address is written for one network: in the other two packets go to the gateway and are lost.')),
          wrongs: [bad(HOST_GATEWAY, L('Шлюз (.1) в своей сети, но панели на нём нет — нужен узел .40.', 'Шлюз (.1) өз желісінде, бірақ онда панель жоқ — .40 түйіні керек.', 'The gateway (.1) is in the network, but the dashboard is not there — node .40 is needed.'))],
          alt: [cfg(HOST_FROM_IP_ALT)],
          skill: 'networks',
        }),
        choice('same-net', L('Станция 192.168.4.23, маска 255.255.255.0. Какой адрес в той же подсети?', 'Станция 192.168.4.23, маска 255.255.255.0. Қай мекенжай сол ішкі желіде?', 'Station 192.168.4.23, mask 255.255.255.0. Which address is in the same subnet?'), [
          L('192.168.4.200', '192.168.4.200', '192.168.4.200'),
          L('192.168.5.23', '192.168.5.23', '192.168.5.23'),
          L('10.0.4.23', '10.0.4.23', '10.0.4.23'),
        ], 0, L('Сравниваем три первых числа: 192.168.4 = 192.168.4. У 192.168.5.23 совпал номер узла, но не номер сети.', 'Алғашқы үш санды салыстырамыз: 192.168.4 = 192.168.4. 192.168.5.23-те түйін нөмірі сәйкес, бірақ желі нөмірі емес.', 'Compare the first three numbers: 192.168.4 = 192.168.4. 192.168.5.23 has the same node number but not the network number.'), 'networks'),
        numberQuiz('hosts', L('Сколько адресов узлов в подсети с маской 255.255.255.0?', '255.255.255.0 маскалы ішкі желіде түйіндердің неше мекенжайы бар?', 'How many node addresses are there in a subnet with mask 255.255.255.0?'), 254, 0, undefined, L('256 значений последнего числа минус адрес сети (.0) и адрес «всем» (.255) = 254.', 'Соңғы санның 256 мәні минус желі мекенжайы (.0) және «бәріне» мекенжайы (.255) = 254.', '256 values of the last number minus the network address (.0) and the “everyone” address (.255) = 254.'), 'networks'),
      ],
    },
    // 6
    {
      title: L('Уровень сигнала', 'Сигнал деңгейі', 'Signal level'),
      goal: L('Сигнализировать слабую связь (< −75 дБм) один раз, без мигания из-за шума: усреднить 8 измерений RSSI и добавить гистерезис.', 'Әлсіз байланысты (< −75 дБм) шуға байланысты жыпылықтаусыз бір рет белгілеу: 8 RSSI өлшемін орташалау және гистерезис қосу.', 'Signal a weak link (< −75 dBm) once, without flicker from noise: average 8 RSSI readings and add hysteresis.'),
      summary: L('RSSI прыгает на ±10 дБм. Порог по одному измерению около границы мигает десятки раз. Среднее по 8 измерениям и два порога (включить < −75, выключить > −70) дают одно чистое переключение.', 'RSSI ±10 дБм секіреді. Шекара маңында бір өлшем бойынша шек ондаған рет жыпылықтайды. 8 өлшем бойынша орташа және екі шек (қосу < −75, сөндіру > −70) бір таза ауысу береді.', 'RSSI jumps by ±10 dBm. A threshold on a single reading near the border flickers dozens of times. The mean of 8 readings and two thresholds (on < −75, off > −70) give one clean switch.'),
      minutes: 12,
      practice: 16,
      skills: ['networks', 'signals'],
      steps: [
        { id: 'dbm', type: 'theory', title: L('Что такое дБм', 'дБм деген не', 'What dBm is'), body: L(
          '**RSSI** — мощность принятого сигнала в **дБм** (децибелы относительно 1 мВт). −50 дБм — отлично, −70 — нормально, −80 — слабо, −90 — на грани. Каждые −10 дБм — в 10 раз меньше мощности.\n\nВ опыте станцию уносят от точки доступа: средний уровень меняется от −62 до −82 дБм за 30 с, отдельные измерения скачут на ±10 дБм. Средний уровень пересекает −75 дБм около **19,5 с**. Светодиод GPIO4 — «слабая связь».',
          '**RSSI** — қабылданған сигнал қуаты, **дБм**-мен (1 мВт-қа қатысты децибелдер). −50 дБм — өте жақсы, −70 — қалыпты, −80 — әлсіз, −90 — шекте. Әр −10 дБм — қуат 10 есе аз.\n\nТәжірибеде станцияны қатынау нүктесінен алып кетеді: орташа деңгей 30 с ішінде −62-ден −82 дБм-ге дейін өзгереді, жеке өлшемдер ±10 дБм секіреді. Орташа деңгей −75 дБм-ді шамамен **19,5 с**-та қиып өтеді. GPIO4 жарықдиоды — «әлсіз байланыс».',
          '**RSSI** is the received signal power in **dBm** (decibels relative to 1 mW). −50 dBm is excellent, −70 fine, −80 weak, −90 at the edge. Each −10 dBm is 10 times less power.\n\nIn the experiment the station is carried away from the access point: the mean level goes from −62 to −82 dBm over 30 s, single readings jump by ±10 dBm. The mean crosses −75 dBm at about **19.5 s**. The GPIO4 LED means “weak link”.',
        ) },
        lab({
          id: 'rssi',
          title: L('Одно предупреждение', 'Бір ескерту', 'One warning'),
          task: L('Светодиод «слабая связь» должен включиться один раз — не раньше и не позже чем через 3 с от момента, когда средний уровень пересёк −75 дБм, — и больше не мигать.', '«Әлсіз байланыс» жарықдиоды бір рет қосылуы керек — орташа деңгей −75 дБм-ді қиып өткен сәттен 3 с-тан ерте немесе кеш емес — және бұдан әрі жыпылықтамауы керек.', 'The “weak link” LED must turn on once — no earlier or later than 3 s from the moment the mean level crossed −75 dBm — and never flicker again.'),
          scene: wifi({ duration: 30, rssi: { from: -62, to: -82, noise: 10 } }),
          program: prog(rssi('raw')),
          predict: { label: L('Сколько раз переключится светодиод в стартовом скетче?', 'Бастапқы скетчте жарықдиод неше рет ауысады?', 'How many times will the LED switch in the starting sketch?'), compare: 'weakToggles' },
          checks: [metric('weakToggles', { eq: 1, fail: L('Светодиод переключался больше одного раза.', 'Жарықдиод бір реттен көп ауысты.', 'The LED switched more than once.') }), matchTruth('weakAtS', 'weakTrueS', { tol: 3 })],
          hints: [
            L('Около 19 с отдельные измерения то выше, то ниже −75.', '19 с маңында жеке өлшемдер бірде −75-тен жоғары, бірде төмен.', 'Around 19 s single readings are sometimes above, sometimes below −75.'),
            L('Храни последние 8 измерений в массиве и сравнивай их среднее.', 'Соңғы 8 өлшемді массивте сақта және олардың орташасын салыстыр.', 'Keep the last 8 readings in an array and compare their mean.'),
            L('Два порога: включить при avg < −75, выключить только при avg > −70.', 'Екі шек: avg < −75 болғанда қосу, тек avg > −70 болғанда сөндіру.', 'Two thresholds: on at avg < −75, off only at avg > −70.'),
          ],
          reference: cfg(rssi('avgHyst')),
          wrong: bad(rssi('raw'), L('Порог по одному измерению: шум ±10 дБм даёт десятки переключений у границы.', 'Бір өлшем бойынша шек: ±10 дБм шу шекарада ондаған ауысу береді.', 'A threshold on a single reading: ±10 dBm of noise gives dozens of switches near the border.')),
          wrongs: [bad(rssi('avg'), L('Среднее без гистерезиса всё ещё дрожит у самой границы.', 'Гистерезиссіз орташа шекарада әлі де дірілдейді.', 'The mean without hysteresis still jitters right at the border.'))],
          skill: 'signals',
        }),
        numberQuiz('power', L('Сигнал упал с −60 до −80 дБм. Во сколько раз уменьшилась принятая мощность?', 'Сигнал −60-тан −80 дБм-ге түсті. Қабылданған қуат неше есе азайды?', 'The signal fell from −60 to −80 dBm. How many times smaller is the received power?'), 100, 0, undefined, L('−20 дБм — это 10 × 10 = 100 раз.', '−20 дБм — бұл 10 × 10 = 100 есе.', '−20 dB is 10 × 10 = 100 times.'), 'signals'),
      ],
    },
    // 7
    {
      title: L('Потеря связи', 'Байланыстың жоғалуы', 'Losing the link'),
      goal: L('Сделать так, чтобы при пропаже сети измерения продолжались раз в секунду, а переподключение шло в фоне — и при старте без сети, и при обрыве посреди работы.', 'Желі жоғалғанда өлшемдер секундына бір рет жалғасатындай, ал қайта қосылу фонда жүретіндей ету — желісіз бастағанда да, жұмыс ортасындағы үзілуде де.', 'Keep measurements running once a second while the network is gone and reconnect in the background — both when starting without a network and when it drops mid-run.'),
      summary: L('Цикл подключения while держит плату, пока сети нет: измерений нет до 8 с подряд. Проверка статуса на каждом проходе loop() и повтор по таймеру не мешают измерениям.', 'while қосылу циклы желі жоқ кезде платаны ұстайды: қатарынан 8 с-қа дейін өлшем жоқ. loop()-тың әр өтуінде күйді тексеру және таймер бойынша қайталау өлшемдерге кедергі жасамайды.', 'A while join loop holds the board while there is no network: no measurements for up to 8 s in a row. Checking the status on every loop() pass and retrying on a timer do not disturb measurements.'),
      minutes: 12,
      practice: 15,
      skills: ['networks', 'microcontrollers'],
      steps: [
        lab({
          id: 'nonblocking',
          mode: 'experiment',
          title: L('Измерения не ждут сеть', 'Өлшемдер желіні күтпейді', 'Measurements do not wait for the network'),
          task: L('Две вкладки: точка доступа включается в 6 с; точка доступа пропадает с 4 до 9 с. Стартовый скетч ждёт сеть в цикле while. Сделай так, чтобы измерения шли раз в секунду всё время, а станция возвращалась в сеть.', 'Екі қойынды: қатынау нүктесі 6 с-та қосылады; қатынау нүктесі 4-тен 9 с-қа дейін жоғалады. Бастапқы скетч желіні while циклында күтеді. Өлшемдер үнемі секундына бір рет жүретіндей және станция желіге оралатындай жаса.', 'Two tabs: the access point comes up at 6 s; the access point disappears from 4 to 9 s. The starting sketch waits for the network in a while loop. Make measurements run once a second all the time and the station come back online.'),
          scene: wifi({ duration: 12 }),
          variants: [{ outages: [[0, 6]] }, { outages: [[4, 9]] }],
          variantLabels: [L('Сеть появится в 6 с', 'Желі 6 с-та пайда болады', 'Network appears at 6 s'), L('Обрыв 4–9 с', '4–9 с үзілу', 'Outage 4–9 s')],
          program: prog(BLOCKING_LOOP),
          predict: { label: L('Когда будет первое измерение в стартовом скетче, с?', 'Бастапқы скетчте бірінші өлшем қашан болады, с?', 'When will the first measurement be in the starting sketch, s?'), unit: 's', compare: 'firstReadS' },
          checks: [metric('readGapS', { max: 1.05, fail: L('Есть перерыв в измерениях дольше секунды.', 'Өлшемдерде бір секундтан ұзақ үзіліс бар.', 'There is a gap in measurements longer than a second.') }), metric('connected', { eq: true })],
          hints: [
            L('Посмотри на журнал: пока идёт while, ни одного числа с датчика нет.', 'Журналға қара: while жүріп жатқанда датчиктен бірде-бір сан жоқ.', 'Look at the log: while the while loop runs there is not a single sensor number.'),
            L('Замени цикл на проверку: в setup() один WiFi.begin, в loop() повтор раз в 2 с, если статус не 3, — и сразу дальше к измерению.', 'Циклды тексерумен ауыстыр: setup()-та бір WiFi.begin, loop()-та күй 3 болмаса 2 с сайын қайталау — және бірден өлшеуге көш.', 'Replace the loop with a check: one WiFi.begin in setup(), in loop() a retry every 2 s if the status is not 3 — and straight on to the measurement.'),
            L('if (WiFi.status() != WL_CONNECTED && now - tryAt >= 2000) { WiFi.begin(SSID, PASS); tryAt = now; }', 'if (WiFi.status() != WL_CONNECTED && now - tryAt >= 2000) { WiFi.begin(SSID, PASS); tryAt = now; }', 'if (WiFi.status() != WL_CONNECTED && now - tryAt >= 2000) { WiFi.begin(SSID, PASS); tryAt = now; }'),
          ],
          reference: cfg(nonBlocking()),
          wrong: bad(BLOCKING_LOOP, L('Цикл подключения останавливает измерения: в обеих вкладках перерыв в несколько секунд.', 'Қосылу циклы өлшемдерді тоқтатады: екі қойындыда да бірнеше секундтық үзіліс.', 'The join loop stops the measurements: a gap of several seconds in both tabs.')),
          wrongs: [bad(BLOCKING, L('Ожидание только в setup(): при обрыве посреди работы станция больше не пробует подключиться.', 'Тек setup()-тағы күту: жұмыс ортасында үзілгенде станция енді қосылуға тырыспайды.', 'Waiting only in setup(): when the link drops mid-run the station never tries again.')), bad(nonBlocking(1000), L('Повтор каждую секунду обрывает подключение, которое длится 1,5 с: станция не подключается никогда.', 'Әр секунд сайын қайталау 1,5 с созылатын қосылуды үзеді: станция ешқашан қосылмайды.', 'A retry every second aborts a join that takes 1.5 s: the station never connects.'))],
          skill: 'networks',
        }),
        numberQuiz('gap', L('Сеть появилась в 6 с, цикл while проверяет её каждые 2 с, подключение 1,5 с. Попытки в 0, 2, 4, 6 с. Когда начнутся измерения, с?', 'Желі 6 с-та пайда болды, while циклы оны 2 с сайын тексереді, қосылу 1,5 с. Әрекеттер 0, 2, 4, 6 с-та. Өлшемдер қашан басталады, с?', 'The network appeared at 6 s, the while loop checks every 2 s, joining takes 1.5 s. Attempts at 0, 2, 4, 6 s. When do measurements start, s?'), 8, 0.1, L('с', 'с', 's'), L('Попытка в 6 с подключается в 7,5 с, но цикл заметит это после delay(2000) — в 8 с. Только тогда снова идут измерения.', '6 с-тағы әрекет 7,5 с-та қосылады, бірақ цикл мұны delay(2000)-нан кейін — 8 с-та байқайды. Тек содан кейін өлшемдер қайта жүреді.', 'The attempt at 6 s connects at 7.5 s, but the loop notices after delay(2000) — at 8 s. Only then do measurements resume.'), 'networks'),
        choice('loss-where', L('Связь пропала посреди работы. Что должна делать станция в первую очередь?', 'Байланыс жұмыс ортасында жоғалды. Станция ең алдымен не істеуі керек?', 'The link dropped mid-run. What should the station do first?'), [
          L('Продолжать измерять и хранить данные, а переподключаться в фоне по таймеру', 'Өлшеуді жалғастыру және деректерді сақтау, ал таймер бойынша фонда қайта қосылу', 'Keep measuring and storing data, and reconnect in the background on a timer'),
          L('Остановить всё и ждать сеть в цикле', 'Бәрін тоқтатып, желіні циклда күту', 'Stop everything and wait for the network in a loop'),
          L('Перезагрузить плату', 'Платаны қайта жүктеу', 'Reboot the board'),
        ], 0, L('Главная задача станции — измерять. Связь — способ доставки: её восстанавливают, не останавливая главную задачу.', 'Станцияның басты міндеті — өлшеу. Байланыс — жеткізу тәсілі: оны басты міндетті тоқтатпай қалпына келтіреді.', 'The station’s main job is measuring. The link is a delivery route: restore it without stopping the main job.'), 'networks'),
      ],
    },
    // 8
    {
      title: L('Тайм-аут подключения', 'Қосылу тайм-ауты', 'Join timeout'),
      goal: L('Дать каждой попытке время завершиться — тайм-аут 2 с вместо «попытки на каждом проходе» — и измерить, сколько попыток уходит за обрыв и как быстро станция возвращается.', 'Әр әрекетке аяқталуға уақыт беру — «әр өтуде әрекеттің» орнына 2 с тайм-аут — және үзілуге неше әрекет кететінін және станция қаншалықты тез оралатынын өлшеу.', 'Give each attempt time to finish — a 2 s timeout instead of “an attempt on every pass” — and measure how many attempts an outage takes and how fast the station comes back.'),
      summary: L('Попытка на каждом проходе не только засоряет эфир тысячами запросов, но и обрывает каждое подключение: станция не возвращается даже после включения точки доступа.', 'Әр өтудегі әрекет эфирді мыңдаған сұраумен ластап қана қоймай, әр қосылуды үзеді: станция қатынау нүктесі қосылғаннан кейін де оралмайды.', 'An attempt on every pass not only floods the air with thousands of requests but aborts every join: the station does not come back even after the access point is on.'),
      minutes: 12,
      practice: 15,
      skills: ['networks', 'microcontrollers'],
      steps: [
        lab({
          id: 'retry',
          mode: 'experiment',
          title: L('Тысячи попыток', 'Мыңдаған әрекет', 'Thousands of attempts'),
          task: L('Точка доступа выключена с 4 до 12 с. Стартовый скетч вызывает begin на каждом проходе. Сделай повтор с паузой: не больше 5 попыток за обрыв и возврат не позже 3,6 с после включения точки доступа.', 'Қатынау нүктесі 4-тен 12 с-қа дейін сөндірулі. Бастапқы скетч begin-ді әр өтуде шақырады. Үзіліспен қайталау жаса: үзілуге 5 әрекеттен артық емес және қатынау нүктесі қосылғаннан кейін 3,6 с кешіктірмей оралу.', 'The access point is off from 4 to 12 s. The starting sketch calls begin on every pass. Make a retry with a pause: no more than 5 attempts during the outage and back within 3.6 s after the access point is on.'),
          scene: wifi({ outages: [[4, 12]], duration: 18 }),
          program: prog(SPAM),
          predict: { label: L('Сколько попыток подключения сделает стартовый скетч за опыт?', 'Бастапқы скетч тәжірибе ішінде неше қосылу әрекетін жасайды?', 'How many join attempts will the starting sketch make during the run?'), compare: 'attempts' },
          checks: [metric('outageAttempts', { max: 5, fail: L('Слишком много попыток во время обрыва.', 'Үзілу кезінде тым көп әрекет.', 'Too many attempts during the outage.') }), metric('connected', { eq: true }), metric('reconnectS', { max: 3.6 })],
          hints: [
            L('Посмотри на статус после 12 с: точка доступа есть, а станция всё равно не подключена. Почему?', '12 с-тан кейінгі күйге қара: қатынау нүктесі бар, бірақ станция бәрібір қосылмаған. Неге?', 'Look at the status after 12 s: the access point is there but the station is still not connected. Why?'),
            L('Каждый begin начинает подключение заново, а оно длится 1,5 с.', 'Әр begin қосылуды қайтадан бастайды, ал ол 1,5 с созылады.', 'Each begin starts joining again, and it takes 1.5 s.'),
            L('Тайм-аут: запоминай момент попытки tryAt и начинай новую, только если now - tryAt >= 2000 (больше, чем 1,5 с подключения).', 'Тайм-аут: әрекет сәтін tryAt сақта және жаңасын тек now - tryAt >= 2000 болса баста (1,5 с қосылудан ұзақ).', 'A timeout: store the attempt moment tryAt and start a new one only if now - tryAt >= 2000 (longer than the 1.5 s join).'),
          ],
          reference: cfg(FIXED_RETRY),
          wrong: bad(SPAM, L('begin на каждом проходе обрывает каждое подключение — станция не вернётся никогда.', 'Әр өтудегі begin әр қосылуды үзеді — станция ешқашан оралмайды.', 'begin on every pass aborts every join — the station never comes back.')),
          wrongs: [bad(nonBlocking(1000, 'mirror'), L('Пауза 1 с короче подключения 1,5 с: каждое подключение обрывается.', '1 с үзіліс 1,5 с қосылудан қысқа: әр қосылу үзіледі.', 'A 1 s pause is shorter than the 1.5 s join: each join is aborted.'))],
          skill: 'networks',
        }),
        numberQuiz('worst', L('Повтор каждые 2 с, подключение 1,5 с. Точка доступа включилась сразу после очередной попытки. Наибольшее время до подключения, с?', 'Қайталау 2 с сайын, қосылу 1,5 с. Қатынау нүктесі кезекті әрекеттен кейін бірден қосылды. Қосылғанға дейінгі ең ұзақ уақыт, с?', 'A retry every 2 s, joining takes 1.5 s. The access point came up right after an attempt. The longest time until connected, s?'), 3.5, 0.1, L('с', 'с', 's'), L('Следующая попытка через 2 с, плюс 1,5 с подключения: 3,5 с. Поэтому требование — не больше 3,6 с.', 'Келесі әрекет 2 с кейін, плюс 1,5 с қосылу: 3,5 с. Сондықтан талап — 3,6 с-тан артық емес.', 'The next attempt in 2 s, plus 1.5 s of joining: 3.5 s. Hence the requirement — no more than 3.6 s.'), 'networks'),
        choice('retry-why', L('Что хуже всего в попытке подключения на каждом проходе loop()?', 'loop()-тың әр өтуіндегі қосылу әрекетінің ең жаманы не?', 'What is worst about a join attempt on every loop() pass?'), [L('Новые попытки обрывают начатое подключение, и станция не возвращается', 'Жаңа әрекеттер басталған қосылуды үзеді, және станция оралмайды', 'New attempts abort the started join and the station never returns'), L('Монитор порта переполняется', 'Порт мониторы толып кетеді', 'The serial monitor overflows'), L('Сенсор перестаёт измерять', 'Сенсор өлшеуді тоқтатады', 'The sensor stops measuring')], 0, L('Лишний эфир и ток тоже плохи, но главное — ни одно подключение не успевает завершиться за 1,5 с.', 'Артық эфир мен ток та жаман, бірақ ең бастысы — бірде-бір қосылу 1,5 с ішінде аяқталып үлгермейді.', 'Extra airtime and current are bad too, but the main thing is that no join can finish within 1.5 s.'), 'networks'),
        choice('why-join', L('Почему повтор каждые 1000 мс хуже, чем каждые 2000 мс, если подключение длится 1500 мс?', 'Қосылу 1500 мс созылса, неге 1000 мс сайын қайталау 2000 мс сайынғыдан нашар?', 'Why is a retry every 1000 ms worse than every 2000 ms if joining takes 1500 ms?'), [
          L('Каждый новый begin обрывает незаконченное подключение', 'Әр жаңа begin аяқталмаған қосылуды үзеді', 'Each new begin aborts the unfinished join'),
          L('Частые попытки разряжают батарею, но подключаются быстрее', 'Жиі әрекеттер батареяны отырғызады, бірақ тезірек қосылады', 'Frequent attempts drain the battery but connect faster'),
          L('Разницы нет', 'Айырма жоқ', 'There is no difference'),
        ], 0, L('Интервал повтора должен быть больше времени одного подключения, иначе ни одна попытка не дойдёт до конца.', 'Қайталау аралығы бір қосылу уақытынан ұзақ болуы керек, әйтпесе бірде-бір әрекет соңына жетпейді.', 'The retry interval must be longer than one join, otherwise no attempt reaches the end.'), 'networks'),
      ],
    },
    // 9
    {
      title: L('Увеличение паузы повтора', 'Қайталау үзілісін ұлғайту', 'Growing the retry pause'),
      goal: L('Воспроизвести контрольный опыт (точка доступа выключена 12 с, задержки 1, 2, 4, 8 с дают попытки в 1, 3, 7 и 15 с), а затем ограничить паузу 8 с и сбрасывать её после успеха.', 'Бақылау тәжірибесін қайталау (қатынау нүктесі 12 с сөндірулі, 1, 2, 4, 8 с кідірістер 1, 3, 7 және 15 с-та әрекеттер береді), содан кейін үзілісті 8 с-пен шектеу және сәттіліктен кейін тастау.', 'Reproduce the control experiment (the access point is off for 12 s, delays of 1, 2, 4, 8 s give attempts at 1, 3, 7 and 15 s), then cap the pause at 8 s and reset it after success.'),
      summary: L('Удвоение паузы после каждой неудачи бережёт эфир и батарею при долгом обрыве, а при коротком почти не задерживает возврат.', 'Әр сәтсіздіктен кейін үзілісті екі еселеу ұзақ үзілуде эфир мен батареяны үнемдейді, ал қысқа үзілуде оралуды іс жүзінде кешіктірмейді.', 'Doubling the pause after each failure spares the air and the battery in a long outage and barely delays the return in a short one.'),
      minutes: 14,
      practice: 24,
      skills: ['networks', 'variables'],
      steps: [
        { id: 'backoff-why', type: 'theory', title: L('Контрольный опыт', 'Бақылау тәжірибесі', 'Control experiment'), body: L(
          'Задержка перед попыткой: 1 с, после неудачи — вдвое больше: 1 → 2 → 4 → 8 с. Отсчёт идёт от предыдущей попытки:\n\n| Попытка | Задержка | Момент |\n|---|---|---|\n| 1 | 1 с | 1 с |\n| 2 | 2 с | 3 с |\n| 3 | 4 с | 7 с |\n| 4 | 8 с | 15 с |\n\nТочка доступа включается в 12 с; попытка в 15 с успешна, станция в сети в 16,5 с. С повтором каждые 2 с было бы 7 попыток вместо 4.',
          'Әрекет алдындағы кідіріс: 1 с, сәтсіздіктен кейін — екі есе көп: 1 → 2 → 4 → 8 с. Санақ алдыңғы әрекеттен жүреді:\n\n| Әрекет | Кідіріс | Сәт |\n|---|---|---|\n| 1 | 1 с | 1 с |\n| 2 | 2 с | 3 с |\n| 3 | 4 с | 7 с |\n| 4 | 8 с | 15 с |\n\nҚатынау нүктесі 12 с-та қосылады; 15 с-тағы әрекет сәтті, станция 16,5 с-та желіде. 2 с сайын қайталағанда 4 емес, 7 әрекет болар еді.',
          'The delay before an attempt: 1 s, after a failure twice as long: 1 → 2 → 4 → 8 s. It counts from the previous attempt:\n\n| Attempt | Delay | Moment |\n|---|---|---|\n| 1 | 1 s | 1 s |\n| 2 | 2 s | 3 s |\n| 3 | 4 s | 7 s |\n| 4 | 8 s | 15 s |\n\nThe access point comes up at 12 s; the attempt at 15 s succeeds, the station is online at 16.5 s. With a retry every 2 s there would be 7 attempts instead of 4.',
        ) },
        lab({
          id: 'backoff',
          title: L('Попытки в 1, 3, 7, 15 с', '1, 3, 7, 15 с-тағы әрекеттер', 'Attempts at 1, 3, 7, 15 s'),
          task: L('Сейчас повтор каждые 2 с. Сделай задержку, удваивающуюся после каждой попытки (старт 1 с), и получи моменты попыток 1, 3, 7, 15 с.', 'Қазір қайталау 2 с сайын. Әр әрекеттен кейін екі еселенетін кідіріс жаса (бастауы 1 с) және 1, 3, 7, 15 с әрекет сәттерін ал.', 'Now the retry is every 2 s. Make a delay that doubles after each attempt (starting at 1 s) and get attempt moments 1, 3, 7, 15 s.'),
          scene: wifi({ outages: [[0, 12]], duration: 20 }),
          program: prog(FIXED_RETRY),
          predict: { label: L('Сколько попыток сделает стартовый скетч с повтором каждые 2 с?', '2 с сайын қайталайтын бастапқы скетч неше әрекет жасайды?', 'How many attempts will the starting sketch with a 2 s retry make?'), compare: 'attempts' },
          checks: [metric('attemptTimes', { eq: '1,3,7,15', fail: L('Моменты попыток не 1, 3, 7, 15 с.', 'Әрекет сәттері 1, 3, 7, 15 с емес.', 'The attempt moments are not 1, 3, 7, 15 s.') }), metric('connected', { eq: true })],
          hints: [
            L('Заведи переменную backoff = 1000 и сравнивай now - tryAt с ней.', 'backoff = 1000 айнымалысын енгіз және now - tryAt-ты онымен салыстыр.', 'Add a variable backoff = 1000 and compare now - tryAt with it.'),
            L('После каждой попытки backoff = backoff * 2.', 'Әр әрекеттен кейін backoff = backoff * 2.', 'After each attempt backoff = backoff * 2.'),
            L('Начальное значение — 1000, а удваивать нужно после попытки, а не до неё.', 'Бастапқы мәні — 1000, ал екі еселеу әрекеттен бұрын емес, кейін керек.', 'The initial value is 1000, and doubling goes after the attempt, not before it.'),
          ],
          reference: cfg(backoff({ cap: 8000 })),
          wrong: bad(FIXED_RETRY, L('Постоянная пауза 2 с: попытки в 2, 4, 6 … с, их больше и моменты другие.', 'Тұрақты 2 с үзіліс: әрекеттер 2, 4, 6 … с-та, олар көбірек және сәттері басқа.', 'A constant 2 s pause: attempts at 2, 4, 6 … s, more of them and at other moments.')),
          wrongs: [bad(backoff({ cap: 8000, doubleFirst: true }), L('Удвоение до первой попытки: задержки 2, 4, 8 с — попытки в 2, 6, 14 с.', 'Бірінші әрекетке дейін екі еселеу: кідірістер 2, 4, 8 с — әрекеттер 2, 6, 14 с-та.', 'Doubling before the first attempt: delays 2, 4, 8 s — attempts at 2, 6, 14 s.'))],
          alt: [cfg(backoff({ cap: 16000 }))],
          skill: 'variables',
        }),
        numberQuiz('fifth', L('Задержки удваиваются без предела: 1, 2, 4, 8, 16 с. В какой момент будет пятая попытка, с?', 'Кідірістер шексіз екі еселенеді: 1, 2, 4, 8, 16 с. Бесінші әрекет қай сәтте болады, с?', 'Delays double without a limit: 1, 2, 4, 8, 16 s. When will the fifth attempt be, s?'), 31, 0, L('с', 'с', 's'), L('1 + 2 + 4 + 8 + 16 = 31 с. Без потолка паузы быстро становятся слишком длинными — дальше ограничим их потолком.', '1 + 2 + 4 + 8 + 16 = 31 с. Шексіз үзілістер тез тым ұзақ болады — әрі қарай оларды шекпен шектейміз.', '1 + 2 + 4 + 8 + 16 = 31 s. Without a ceiling the pauses quickly grow too long — next we cap them.'), 'variables'),
        lab({
          id: 'cap',
          mode: 'experiment',
          title: L('Два обрыва', 'Екі үзілу', 'Two outages'),
          task: L('Обрывы 0–12 с и 22–40 с. Задержка между попытками не должна превышать 8 с, первая попытка после потери связи — через 1 с, к концу опыта (50 с) станция в сети.', 'Үзілулер 0–12 с және 22–40 с. Әрекеттер арасындағы кідіріс 8 с-тан аспауы керек, байланыс жоғалғаннан кейінгі бірінші әрекет — 1 с кейін, тәжірибе соңында (50 с) станция желіде.', 'Outages 0–12 s and 22–40 s. The delay between attempts must not exceed 8 s, the first attempt after losing the link — after 1 s, and by the end (50 s) the station is online.'),
          scene: wifi({ outages: [[0, 12], [22, 40]], duration: 50 }),
          program: prog(backoff({ reset: false })),
          predict: { label: L('Самая длинная пауза между попытками в стартовом скетче, с', 'Бастапқы скетчтегі әрекеттер арасындағы ең ұзақ үзіліс, с', 'The longest pause between attempts in the starting sketch, s'), unit: 's', compare: 'maxAttemptGapS' },
          checks: [metric('maxAttemptGapS', { max: 8.05, fail: L('Пауза между попытками больше 8 с.', 'Әрекеттер арасындағы үзіліс 8 с-тан артық.', 'A pause between attempts is longer than 8 s.') }), metric('firstRetryS', { max: 1.1, fail: L('После потери связи станция долго не пробует снова.', 'Байланыс жоғалғаннан кейін станция ұзақ уақыт қайта әрекеттенбейді.', 'After losing the link the station waits long before trying again.') }), metric('connected', { eq: true })],
          hints: [
            L('Распечатай моменты попыток (показаны в измерениях): после 22 с паузы 16 и 32 с.', 'Әрекет сәттеріне қара (өлшемдерде көрсетілген): 22 с-тан кейін үзілістер 16 және 32 с.', 'Look at the attempt moments (shown in the measurements): after 22 s the pauses are 16 and 32 s.'),
            L('Потолок: после удвоения if (backoff > 8000) backoff = 8000;', 'Шек: екі еселегеннен кейін if (backoff > 8000) backoff = 8000;', 'Ceiling: after doubling, if (backoff > 8000) backoff = 8000;'),
            L('Сброс: пока online, держи backoff = 1000 и tryAt = now.', 'Сброс: online болғанша backoff = 1000 және tryAt = now ұста.', 'Reset: while online, keep backoff = 1000 and tryAt = now.'),
          ],
          reference: cfg(backoff({ cap: 8000 })),
          wrong: bad(backoff({ reset: false }), L('Нет потолка и сброса: после второго обрыва паузы 16 и 32 с, станция не возвращается.', 'Шек пен тастау жоқ: екінші үзілуден кейін үзілістер 16 және 32 с, станция оралмайды.', 'No ceiling and no reset: after the second outage the pauses are 16 and 32 s, the station does not return.')),
          wrongs: [bad(backoff({ cap: 8000, reset: false }), L('Потолок есть, сброса нет: первая попытка после потери — только через 8 с.', 'Шек бар, тастау жоқ: жоғалғаннан кейінгі бірінші әрекет — тек 8 с кейін.', 'A ceiling but no reset: the first attempt after the loss is only after 8 s.'))],
          skill: 'variables',
        }),
        numberQuiz('cap-count', L('Обрыв 60 с, задержки 1, 2, 4, 8, 8, 8 … с (потолок 8). Сколько попыток за обрыв, если первая — через 1 с после потери?', '60 с үзілу, кідірістер 1, 2, 4, 8, 8, 8 … с (шегі 8). Біріншісі жоғалғаннан 1 с кейін болса, үзілуге неше әрекет?', 'A 60 s outage, delays 1, 2, 4, 8, 8, 8 … s (ceiling 8). How many attempts during the outage if the first is 1 s after the loss?'), 9, 0, undefined, L('Моменты: 1, 3, 7, 15, 23, 31, 39, 47, 55 с — девять попыток до 60 с.', 'Сәттер: 1, 3, 7, 15, 23, 31, 39, 47, 55 с — 60 с-қа дейін тоғыз әрекет.', 'Moments: 1, 3, 7, 15, 23, 31, 39, 47, 55 s — nine attempts before 60 s.'), 'variables'),
        choice('reset-why', L('Зачем сбрасывать задержку до 1 с после успешного подключения?', 'Сәтті қосылғаннан кейін кідірісті неге 1 с-қа дейін тастау керек?', 'Why reset the delay to 1 s after a successful join?'), [L('Следующий обрыв может быть коротким — первая попытка должна быть быстрой', 'Келесі үзілу қысқа болуы мүмкін — бірінші әрекет жылдам болуы керек', 'The next outage may be short — the first attempt must be quick'), L('Чтобы попыток было больше', 'Әрекеттер көбірек болуы үшін', 'To make more attempts'), L('Иначе счётчик millis() переполнится', 'Әйтпесе millis() санауышы толып кетеді', 'Otherwise millis() overflows')], 0, L('Задержка описывает текущую неудачу. После успеха прошлые неудачи ничего не говорят о новой.', 'Кідіріс ағымдағы сәтсіздікті сипаттайды. Сәттіліктен кейін бұрынғы сәтсіздіктер жаңасы туралы ештеңе айтпайды.', 'The delay describes the current failure. After success past failures say nothing about a new one.'), 'networks'),
      ],
    },
    // 10
    {
      title: L('Работа без сети', 'Желісіз жұмыс', 'Working offline'),
      goal: L('Не терять измерения во время обрыва: хранить их в буфере, отправить после восстановления связи и решить, что выбросить, если обрыв длиннее буфера.', 'Үзілу кезінде өлшемдерді жоғалтпау: оларды буферде сақтау, байланыс қалпына келгеннен кейін жіберу және үзілу буферден ұзақ болса нені тастау керегін шешу.', 'Do not lose measurements during an outage: keep them in a buffer, send them once the link is back and decide what to drop when the outage outlasts the buffer.'),
      summary: L('Отправка «только если в сети» теряет всё, что измерено за обрыв (12 значений за 12 с). Очередь в массиве сохраняет их до восстановления связи.', '«Тек желіде болса» жіберу үзілу кезінде өлшенгеннің бәрін жоғалтады (12 с ішінде 12 мән). Массивтегі кезек оларды байланыс қалпына келгенше сақтайды.', 'Sending “only if online” loses everything measured during an outage (12 values in 12 s). A queue in an array keeps them until the link is back.'),
      minutes: 13,
      practice: 25,
      skills: ['networks', 'data'],
      steps: [
        lab({
          id: 'buffer',
          mode: 'experiment',
          title: L('Ничего не потерять', 'Ештеңе жоғалтпау', 'Lose nothing'),
          task: L('Обрыв 5–17 с. Стартовый скетч отправляет измерение, только если станция в сети. Добавь буфер на 32 значения, чтобы к концу опыта сервер получил все измерения.', 'Үзілу 5–17 с. Бастапқы скетч өлшемді станция желіде болса ғана жібереді. Тәжірибе соңында сервер барлық өлшемді алатындай 32 мәнге буфер қос.', 'Outage 5–17 s. The starting sketch sends a measurement only if the station is online. Add a 32-value buffer so the server gets every measurement by the end.'),
          scene: wifi({ outages: [[5, 17]], duration: 25 }),
          program: prog(station({ buf: 'none' })),
          predict: { label: L('Сколько измерений потеряет стартовый скетч?', 'Бастапқы скетч неше өлшемді жоғалтады?', 'How many measurements will the starting sketch lose?'), compare: 'lost' },
          checks: [metric('lost', { eq: 0, fail: L('Часть измерений не дошла до сервера.', 'Өлшемдердің бір бөлігі серверге жетпеді.', 'Some measurements did not reach the server.') }), metric('readGapS', { max: 1.05 })],
          hints: [
            L('Измерения за обрыв никуда не сохраняются.', 'Үзілу кезіндегі өлшемдер ешқайда сақталмайды.', 'Measurements during the outage are not stored anywhere.'),
            L('Складывай каждое измерение в массив bufVal[], а отправляй из массива, пока Cloud.send возвращает 1.', 'Әр өлшемді bufVal[] массивіне сал, ал Cloud.send 1 қайтарғанша массивтен жібер.', 'Put each measurement into bufVal[] and send from the array while Cloud.send returns 1.'),
            L('Очередь: head — самое старое, count — сколько лежит; новое кладём в (head + count) % BUF.', 'Кезек: head — ең ескісі, count — қаншасы жатыр; жаңасын (head + count) % BUF орнына саламыз.', 'A queue: head is the oldest, count how many are stored; a new one goes to (head + count) % BUF.'),
          ],
          reference: cfg(station({ buf: 'ring' })),
          wrong: bad(station({ buf: 'none' }), L('Без буфера 12 измерений обрыва пропадают навсегда.', 'Буферсіз үзілудің 12 өлшемі мәңгіге жоғалады.', 'Without a buffer the 12 outage measurements are lost forever.')),
          wrongs: [bad(station({ buf: 'ring', size: 8 }), L('Буфер на 8 значений меньше обрыва в 12 с: старые измерения вытесняются.', '8 мәндік буфер 12 с үзілуден кіші: ескі өлшемдер ығыстырылады.', 'An 8-value buffer is smaller than a 12 s outage: old measurements get pushed out.'))],
          skill: 'data',
        }),
        numberQuiz('size', L('Измерение раз в 5 с, самый долгий обрыв 3 минуты. Сколько ячеек нужно в буфере как минимум?', '5 с сайын өлшем, ең ұзақ үзілу 3 минут. Буферде кемінде неше ұяшық керек?', 'A measurement every 5 s, the longest outage 3 minutes. At least how many buffer cells are needed?'), 36, 0, undefined, L('180 с / 5 с = 36 измерений. На практике берут запас.', '180 с / 5 с = 36 өлшем. Іс жүзінде қор қалдырады.', '180 s / 5 s = 36 measurements. In practice one adds margin.'), 'data'),
        choice('queue', L('Какой элемент очереди отправлять первым?', 'Кезектің қай элементін бірінші жіберу керек?', 'Which queue element goes first?'), [L('Самый старый (head) — тогда сервер получает измерения по порядку', 'Ең ескісін (head) — сонда сервер өлшемдерді ретімен алады', 'The oldest (head) — then the server gets measurements in order'), L('Самый новый', 'Ең жаңасын', 'The newest'), L('Любой', 'Кез келгенін', 'Any')], 0, L('Очередь «первым пришёл — первым ушёл» сохраняет порядок; head сдвигается только после подтверждённой отправки.', '«Бірінші келді — бірінші кетті» кезегі ретті сақтайды; head тек расталған жіберуден кейін жылжиды.', 'A first-in-first-out queue keeps the order; head moves only after a confirmed send.'), 'data'),
        lab({
          id: 'ring',
          mode: 'experiment',
          title: L('Свежие важнее', 'Жаңалары маңыздырақ', 'Fresh matters more'),
          task: L('Обрыв 5–35 с, буфер на 20 значений. Стартовый скетч перестаёт сохранять, когда буфер полон. Сделай так, чтобы при восстановлении связи самое новое отправленное значение было не старше 2 с.', 'Үзілу 5–35 с, буфер 20 мәнге. Бастапқы скетч буфер толғанда сақтауды тоқтатады. Байланыс қалпына келгенде жіберілген ең жаңа мән 2 с-тан ескі болмайтындай жаса.', 'Outage 5–35 s, a 20-value buffer. The starting sketch stops storing when the buffer is full. Make the newest value sent at reconnection no older than 2 s.'),
          scene: wifi({ outages: [[5, 35]], duration: 45 }),
          program: prog(station({ buf: 'oldest', size: 20 })),
          predict: { label: L('Насколько устарело самое новое значение при восстановлении связи в стартовом скетче, с?', 'Бастапқы скетчте байланыс қалпына келгенде ең жаңа мән қаншалықты ескірген, с?', 'How old is the newest value at reconnection in the starting sketch, s?'), unit: 's', compare: 'staleS' },
          checks: [metric('staleS', { max: 2, fail: L('При восстановлении связи отправлены устаревшие данные.', 'Байланыс қалпына келгенде ескірген деректер жіберілді.', 'Out-of-date data were sent at reconnection.') }), metric('lost', { max: 12 })],
          hints: [
            L('Посмотри, какие значения уходят первыми после 37 с: из какого времени они?', '37 с-тан кейін алдымен қандай мәндер кетеді: олар қай уақыттан?', 'Look which values go first after 37 s: from which time are they?'),
            L('Когда буфер полон, освободи место, забыв самое старое значение.', 'Буфер толғанда ең ескі мәнді ұмытып, орын босат.', 'When the buffer is full, make room by forgetting the oldest value.'),
            L('if (count == BUF) { head = (head + 1) % BUF; count--; } — и дальше обычная запись.', 'if (count == BUF) { head = (head + 1) % BUF; count--; } — содан кейін әдеттегі жазу.', 'if (count == BUF) { head = (head + 1) % BUF; count--; } — then the usual write.'),
          ],
          reference: cfg(station({ buf: 'ring', size: 20 })),
          wrong: bad(station({ buf: 'oldest', size: 20 }), L('Полный буфер хранит первые 20 с обрыва, последние 10 с теряются — данные устарели.', 'Толық буфер үзілудің алғашқы 20 с-ін сақтайды, соңғы 10 с жоғалады — деректер ескірген.', 'A full buffer keeps the first 20 s of the outage, the last 10 s are lost — the data are stale.')),
          wrongs: [bad(station({ buf: 'none', size: 20 }), L('Без буфера свежо, но потеряно всё за 30 с.', 'Буферсіз жаңа, бірақ 30 с ішіндегінің бәрі жоғалды.', 'Without a buffer the data are fresh, but 30 s are lost.'))],
          skill: 'data',
        }),
        choice('policy', L('Для какой задачи лучше хранить САМЫЕ СТАРЫЕ значения, а не свежие?', 'Қай есеп үшін жаңа емес, ЕҢ ЕСКІ мәндерді сақтаған жақсы?', 'For which task is it better to keep the OLDEST values, not fresh ones?'), [
          L('Расследование: важно, что было в момент начала аварии', 'Тергеу: апат басталған сәтте не болғаны маңызды', 'An investigation: what happened when the failure started matters'),
          L('Индикатор текущей температуры', 'Ағымдағы температура индикаторы', 'A current-temperature display'),
          L('Сигнализация перегрева', 'Қызып кету дабылы', 'An overheating alarm'),
        ], 0, L('Политика буфера зависит от цели: управлению нужны свежие данные, журналу аварий — начало события.', 'Буфер саясаты мақсатқа байланысты: басқаруға жаңа деректер, апаттар журналына — оқиғаның басы керек.', 'The buffer policy depends on the purpose: control needs fresh data, a failure log needs the start of the event.'), 'data'),
        numberQuiz('ring-lost', L('Обрыв 30 с, измерение раз в секунду, кольцевой буфер на 20. Сколько измерений обрыва потеряется?', '30 с үзілу, секундына бір өлшем, 20-лық сақиналы буфер. Үзілудің неше өлшемі жоғалады?', 'A 30 s outage, one measurement a second, a 20-cell ring buffer. How many outage measurements are lost?'), 10, 1, undefined, L('30 − 20 = 10 самых старых. Плюс пара измерений, пока идёт подключение.', '30 − 20 = 10 ең ескісі. Плюс қосылу жүріп жатқандағы бірнеше өлшем.', '30 − 20 = 10 of the oldest. Plus a couple while joining.'), 'data'),
      ],
    },
    // 11
    {
      title: L('Синхронизация статуса', 'Күйді синхрондау', 'Syncing the status'),
      goal: L('После обрыва передать серверу накопленное состояние станции честно: каждое значение с моментом измерения, а не отправки, — и проверить точность отметок.', 'Үзілуден кейін серверге станцияның жиналған күйін адал беру: әр мәнді жіберу емес, өлшеу сәтімен — және белгілердің дәлдігін тексеру.', 'After an outage hand the server the station’s stored state honestly: each value with its measurement moment, not the send moment — and check the stamps’ accuracy.'),
      summary: L('Значения из буфера уходят пачкой после обрыва. С отметкой millis() в момент отправки все они «случились» в 18,5 с — график сдвигается на длину обрыва. Отметку нужно хранить в буфере рядом со значением.', 'Буфердегі мәндер үзілуден кейін топпен кетеді. Жіберу сәтіндегі millis() белгісімен олардың бәрі 18,5 с-та «болған» — график үзілу ұзақтығына жылжиды. Белгіні буферде мәннің жанында сақтау керек.', 'Buffered values leave in a batch after an outage. With a millis() stamp at sending, all of them “happened” at 18.5 s — the graph shifts by the outage length. The stamp must be kept in the buffer next to the value.'),
      minutes: 11,
      practice: 15,
      skills: ['networks', 'data'],
      steps: [
        { id: 'ramp', type: 'theory', title: L('Как проверяют отметки', 'Белгілер қалай тексеріледі', 'How stamps are checked'), body: L(
          'Камера нагревается равномерно: **0,25 °C/с**, датчик даёт 0,5 В + 10 мВ/°C, АЦП 12 бит на 3,3 В. Отсчёт АЦП растёт на ≈ 3,1 в секунду, поэтому по значению можно восстановить, **когда** оно измерено (с точностью ≈ 0,3 с из-за шага АЦП).\n\nСервер сравнивает это время с отметкой `stamp` из `Cloud.send(value, stamp)`. Ошибка отметки = |stamp − время измерения|.',
          'Камера біркелкі қызады: **0,25 °C/с**, датчик 0,5 В + 10 мВ/°C береді, АЦТ 12 бит 3,3 В-қа. АЦТ саны секундына ≈ 3,1-ге өседі, сондықтан мән бойынша оның **қашан** өлшенгенін қалпына келтіруге болады (АЦТ қадамына байланысты ≈ 0,3 с дәлдікпен).\n\nСервер бұл уақытты `Cloud.send(value, stamp)` ішіндегі `stamp` белгісімен салыстырады. Белгі қатесі = |stamp − өлшеу уақыты|.',
          'The chamber heats evenly: **0.25 °C/s**, the sensor gives 0.5 V + 10 mV/°C, a 12-bit ADC on 3.3 V. The ADC count grows by ≈ 3.1 a second, so from a value one can recover **when** it was measured (to ≈ 0.3 s because of the ADC step).\n\nThe server compares that time with the `stamp` in `Cloud.send(value, stamp)`. The stamp error = |stamp − measurement time|.',
        ) },
        lab({
          id: 'stamp',
          title: L('Время измерения', 'Өлшеу уақыты', 'Measurement time'),
          task: L('Обрыв 5–17 с. Буфер хранит только значения, а отметку ставит в момент отправки. Сделай ошибку отметок не больше 0,5 с.', 'Үзілу 5–17 с. Буфер тек мәндерді сақтайды, ал белгіні жіберу сәтінде қояды. Белгілер қатесін 0,5 с-тан аспайтындай жаса.', 'Outage 5–17 s. The buffer keeps only the values and stamps them at sending. Make the stamp error no more than 0.5 s.'),
          scene: wifi({ outages: [[5, 17]], duration: 25 }),
          program: prog(station({ stamp: 'send' })),
          predict: { label: L('Наибольшая ошибка отметки времени в стартовом скетче, с', 'Бастапқы скетчтегі уақыт белгісінің ең үлкен қатесі, с', 'The largest stamp error in the starting sketch, s'), unit: 's', compare: 'stampErrS' },
          checks: [metric('stampErrS', { max: 0.5, fail: L('Отметки времени не совпадают с моментами измерений.', 'Уақыт белгілері өлшеу сәттерімен сәйкес келмейді.', 'The timestamps do not match the measurement moments.') }), metric('stamped', { eq: true }), metric('lost', { eq: 0 })],
          hints: [
            L('Значение, измеренное в 6 с, отправлено в 18,5 с — какая у него отметка?', '6 с-та өлшенген мән 18,5 с-та жіберілді — оның белгісі қандай?', 'A value measured at 6 s is sent at 18.5 s — what stamp does it get?'),
            L('Заведи второй массив unsigned long bufStamp[BUF] и пиши туда now при измерении.', 'Екінші unsigned long bufStamp[BUF] массивін енгіз және өлшеу кезінде оған now жаз.', 'Add a second array unsigned long bufStamp[BUF] and write now into it at measurement.'),
            L('Cloud.send(bufVal[head], bufStamp[head]);', 'Cloud.send(bufVal[head], bufStamp[head]);', 'Cloud.send(bufVal[head], bufStamp[head]);'),
          ],
          reference: cfg(station()),
          wrong: bad(station({ stamp: 'send' }), L('Отметка в момент отправки: все значения обрыва «случились» после восстановления связи.', 'Жіберу сәтіндегі белгі: үзілудің барлық мәні байланыс қалпына келгеннен кейін «болған».', 'Stamped at sending: all outage values “happened” after the link came back.')),
          wrongs: [bad(station({ buf: 'none' }), L('Без буфера отметки верны, но 12 измерений обрыва потеряны.', 'Буферсіз белгілер дұрыс, бірақ үзілудің 12 өлшемі жоғалды.', 'Without a buffer the stamps are right, but the 12 outage measurements are lost.'))],
          skill: 'data',
        }),
        numberQuiz('stamp-err', L('Значение измерено в 6 с, отправлено после обрыва в 18,5 с с отметкой времени отправки. Ошибка отметки, с?', 'Мән 6 с-та өлшенді, үзілуден кейін 18,5 с-та жіберу уақытының белгісімен жіберілді. Белгі қатесі, с?', 'A value measured at 6 s is sent after the outage at 18.5 s with the sending-time stamp. The stamp error, s?'), 12.5, 0.1, L('с', 'с', 's'), L('18,5 − 6 = 12,5 с. Для температуры, растущей на 0,25 °C/с, это ошибка графика 3 °C.', '18,5 − 6 = 12,5 с. 0,25 °C/с өсетін температура үшін бұл графиктің 3 °C қатесі.', '18.5 − 6 = 12.5 s. For a temperature rising 0.25 °C/s that is a 3 °C graph error.'), 'data'),
      ],
    },
    // 12
    {
      title: L('Проект «Автономный сетевой маяк»', '«Автономды желілік маяк» жобасы', 'Project “Autonomous network beacon”'),
      goal: L('Собрать станцию, которая измеряет без пауз, переподключается с экспоненциальной задержкой, не теряет данные и честно показывает состояние связи, — и защитить её на трёх испытаниях.', 'Үзіліссіз өлшейтін, экспоненциалды кідіріспен қайта қосылатын, деректерді жоғалтпайтын және байланыс күйін адал көрсететін станция жинау — және оны үш сынақта қорғау.', 'Build a station that measures without pauses, reconnects with exponential backoff, loses no data and honestly shows the link state — and defend it in three tests.'),
      summary: L('Станция прошла три испытания с обрывами; найдено одно расхождение, изменён один параметр, результат подтверждён на новом сценарии.', 'Станция үзілулері бар үш сынақтан өтті; бір сәйкессіздік табылды, бір параметр өзгертілді, нәтиже жаңа сценарийде расталды.', 'The station passed three outage tests; one divergence was found, one parameter changed, and the result was confirmed on a new scenario.'),
      minutes: 15,
      practice: 35,
      skills: ['networks', 'data', 'microcontrollers'],
      steps: [
        { id: 'brief', type: 'theory', title: L('Требования', 'Талаптар', 'Requirements'), body: L(
          '1. Измерение GPIO34 раз в секунду; пауза между измерениями ≤ 1,05 с.\n2. Повторы подключения: 1, 2, 4, 8 с, потолок 8 с, после успеха — снова с 1 с (первая попытка ≤ 1,1 с после потери).\n3. Индикатор GPIO2 отстаёт от статуса ≤ 0,6 с.\n4. Все измерения доставлены, отметка времени точна до 0,5 с.\n\n**Испытания:** обрыв 0–12 с (контрольный опыт); два обрыва 0–12 и 22–40 с; обрыв 5–35 с.',
          '1. GPIO34 өлшемі секундына бір рет; өлшемдер арасындағы үзіліс ≤ 1,05 с.\n2. Қосылуды қайталау: 1, 2, 4, 8 с, шегі 8 с, сәттіліктен кейін — қайтадан 1 с-тан (жоғалғаннан кейінгі бірінші әрекет ≤ 1,1 с).\n3. GPIO2 индикаторы күйден ≤ 0,6 с қалады.\n4. Барлық өлшем жеткізілген, уақыт белгісі 0,5 с-қа дейін дәл.\n\n**Сынақтар:** 0–12 с үзілу (бақылау тәжірибесі); 0–12 және 22–40 с екі үзілу; 5–35 с үзілу.',
          '1. A GPIO34 measurement once a second; the pause between measurements ≤ 1.05 s.\n2. Join retries: 1, 2, 4, 8 s, ceiling 8 s, after success start over from 1 s (the first attempt ≤ 1.1 s after the loss).\n3. The GPIO2 indicator lags the status by ≤ 0.6 s.\n4. Every measurement delivered, the timestamp accurate to 0.5 s.\n\n**Tests:** outage 0–12 s (control experiment); two outages 0–12 and 22–40 s; outage 5–35 s.',
        ) },
        choice('risk', L('Какое испытание первым «сломает» буфер на 20 ячеек?', '20 ұяшықты буферді қай сынақ бірінші «сындырады»?', 'Which test will “break” a 20-cell buffer first?'), [
          L('Обрыв 5–35 с: 30 измерений больше 20 ячеек', '5–35 с үзілу: 30 өлшем 20 ұяшықтан көп', 'The 5–35 s outage: 30 measurements exceed 20 cells'),
          L('Обрыв 0–12 с', '0–12 с үзілу', 'The 0–12 s outage'),
          L('Ни одно', 'Ешқайсысы', 'None'),
        ], 0, L('Размер буфера считают по самому долгому обрыву: 30 с × 1 измерение/с = 30 ячеек, плюс запас — поэтому в проекте 32.', 'Буфер өлшемі ең ұзақ үзілу бойынша есептеледі: 30 с × 1 өлшем/с = 30 ұяшық, плюс қор — сондықтан жобада 32.', 'The buffer size is set by the longest outage: 30 s × 1 measurement/s = 30 cells, plus margin — hence 32 in the project.'), 'data'),
        lab({
          id: 'project',
          mode: 'project',
          title: L('Автономный сетевой маяк', 'Автономды желілік маяк', 'An autonomous network beacon'),
          task: L('Стартовый скетч проходит не все испытания. Запусти три вкладки, найди расхождение, исправь одну причину и проверь снова все испытания. Затем защити решение числами.', 'Бастапқы скетч барлық сынақтан өтпейді. Үш қойындыны іске қос, сәйкессіздікті тап, бір себепті түзет және барлық сынақты қайта тексер. Содан кейін шешімді сандармен қорға.', 'The starting sketch does not pass every test. Run the three tabs, find the divergence, fix one cause and check all the tests again. Then defend the solution with numbers.'),
          scene: wifi({}),
          variants: [{ outages: [[0, 12]], duration: 20 }, { outages: [[0, 12], [22, 40]], duration: 50 }, { outages: [[5, 35]], duration: 45 }],
          variantLabels: [L('Испытание 1: обрыв 12 с', '1-сынақ: 12 с үзілу', 'Test 1: 12 s outage'), L('Испытание 2: два обрыва', '2-сынақ: екі үзілу', 'Test 2: two outages'), L('Испытание 3: обрыв 30 с', '3-сынақ: 30 с үзілу', 'Test 3: 30 s outage')],
          program: prog(station({ cap: 0, size: 20 })),
          checks: [
            metric('readGapS', { max: 1.05 }),
            metric('maxAttemptGapS', { max: 8.05, fail: L('Пауза между попытками больше 8 с.', 'Әрекеттер арасындағы үзіліс 8 с-тан артық.', 'A pause between attempts exceeds 8 s.') }),
            metric('firstRetryS', { max: 1.1 }),
            metric('ledLagS', { max: 0.6 }),
            metric('connected', { eq: true, fail: L('К концу испытания станция не в сети.', 'Сынақ соңында станция желіде емес.', 'The station is not online by the end of the test.') }),
            metric('lost', { eq: 0, fail: L('Часть измерений потеряна.', 'Өлшемдердің бір бөлігі жоғалды.', 'Some measurements are lost.') }),
            metric('stampErrS', { max: 0.5 }),
            metric('attemptTimes', { eq: '1,3,7,15', variant: 0 }),
            explainCheck(25),
          ],
          explain: {
            prompt: L('Защита: какое расхождение ты нашёл, какой один параметр изменил, какие числа во всех трёх испытаниях это подтверждают и чего модель не учитывает?', 'Қорғау: қандай сәйкессіздік таптың, қай бір параметрді өзгерттің, мұны үш сынақтағы қандай сандар растайды және модель нені ескермейді?', 'Defence: which divergence did you find, which single parameter did you change, which numbers in all three tests confirm it and what does the model leave out?'),
            rubric: [
              L('Названы моменты попыток контрольного опыта (1, 3, 7, 15 с)', 'Бақылау тәжірибесінің әрекет сәттері аталды (1, 3, 7, 15 с)', 'The control experiment attempt moments are named (1, 3, 7, 15 s)'),
              L('Названо расхождение и одно изменение, которое его устранило', 'Сәйкессіздік және оны жойған бір өзгеріс аталды', 'The divergence and the single change that removed it are named'),
              L('Приведены потери и ошибка отметок по испытаниям', 'Сынақтар бойынша жоғалтулар мен белгі қатесі келтірілді', 'Losses and stamp error per test are given'),
              L('Названо ограничение модели сети', 'Желі моделінің шектеуі аталды', 'A limit of the network model is named'),
            ],
          },
          hints: [
            L('Во вкладке 2 станция не возвращается: какие паузы между попытками после 22 с? Во вкладке 3 потеряны измерения.', '2-қойындыда станция оралмайды: 22 с-тан кейін әрекеттер арасындағы үзілістер қандай? 3-қойындыда өлшемдер жоғалды.', 'In tab 2 the station does not return: what are the pauses after 22 s? In tab 3 measurements are lost.'),
            L('Потолок задержки 8 с — урок 9; размер буфера по самому долгому обрыву — урок 10.', 'Кідіріс шегі 8 с — 9-сабақ; ең ұзақ үзілу бойынша буфер өлшемі — 10-сабақ.', 'The 8 s backoff ceiling — lesson 9; the buffer size by the longest outage — lesson 10.'),
            L('После удвоения: if (backoff > 8000) backoff = 8000; и const int BUF = 32;', 'Екі еселегеннен кейін: if (backoff > 8000) backoff = 8000; және const int BUF = 32;', 'After doubling: if (backoff > 8000) backoff = 8000; and const int BUF = 32;'),
          ],
          reference: {
            config: { program: station() },
            explain: 'В контрольном опыте попытки в 1, 3, 7, 15 с, станция в сети в 16,5 с. Во втором испытании без потолка паузы росли до 16 и 32 с и станция не вернулась — добавил потолок 8 с, теперь попытки 23,3 … 45,3 с и подключение в 46,8 с. В третьем буфер 20 терял 10 измерений — поставил 32, потерь 0, ошибка отметок 0,27 с. Модель не учитывает помехи и задержки сервера.',
          },
          wrong: {
            config: { program: station({ cap: 0, size: 20 }) },
            explain: 'Станция подключается и отправляет данные, повторы удваиваются, как в уроке пять. Значит, всё работает правильно, менять ничего не нужно.',
            why: L('Без потолка задержки станция не успевает вернуться во втором испытании; буфер 20 теряет данные 30-секундного обрыва.', 'Кідіріс шегі болмаса, станция екінші сынақта оралып үлгермейді; 20 буфер 30 секундтық үзілу деректерін жоғалтады.', 'Without a backoff ceiling the station fails to return in test 2; a 20-cell buffer loses data of the 30 s outage.'),
          },
          alt: [{ config: { program: station({ size: 40 }) }, explain: 'Попытки в 1, 3, 7, 15 с; во втором испытании потолок 8 с вернул станцию к 46,8 с, первая попытка через 1 с после потери. Буфер 40 с запасом покрывает 30 с обрыва: потерь 0, ошибка отметок 0,27 с. В модели нет помех и очередей сервера.' }],
          wrongs: [
            {
              config: { program: station({ size: 32, stamp: 'send' }) },
              explain: 'Потолок 8 с и буфер 32: станция возвращается во всех испытаниях и ничего не теряет. Отметку ставлю при отправке, так проще.',
              why: L('Отметка при отправке сдвигает все значения обрыва на его длину.', 'Жіберу кезіндегі белгі үзілудің барлық мәнін оның ұзақтығына жылжытады.', 'Stamping at sending shifts all outage values by its length.'),
            },
          ],
          skill: 'networks',
        }),
      ],
    },
  ],
}
