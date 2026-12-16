/** E03 "HTTP and a dashboard" — the http scene (an ESP32 serves the workshop dashboard). */

import { L, type L3, type ModuleSrc, choice, explainCheck, lab, matchTruth, metric, numberQuiz, theory } from '../lib'

// ── The device sketch, with one switch per typical mistake ─────────────────
interface O {
  /** Requests are checked only once in setup() instead of in loop(). */
  once?: boolean
  path?: string
  /** The temperature is measured once in setup(). */
  setupOnly?: boolean
  /** Status codes 404 / 405 are answered. */
  status?: boolean
  /** Field names are written in quotes. */
  quotes?: boolean
  /** The value's type is checked. */
  types?: boolean
  /** The time stamp is the measurement time (or the reply time). */
  stamp?: 'measure' | 'reply'
  /** The handler writes into a new local variable. */
  shadow?: boolean
  range?: boolean
  /** A repeated request id does not toggle again. */
  dedupe?: boolean
  /** The reply has age and stale. */
  stale?: boolean
  /** Which handlers exist. */
  set?: boolean
  toggle?: boolean
}

const ERR = (e: string) => `"{\\"error\\":\\"${e}\\"}"`

export const sketch = (o: O = {}) => {
  const q = o.quotes ?? true
  const k = (name: string) => (q ? `\\"${name}\\"` : name)
  const st = o.status ?? true
  const lines: string[] = []
  lines.push(`const int LAMP = 2;${' '.repeat(6)}// dashboard lamp`)
  if (o.set) lines.push('const int MAX_SET = 60;   // allowed setpoint 0…60')
  if (o.stale) lines.push('const float FRESH = 2.0;  // readings are fresh for 2 s')
  lines.push('', 'int setpoint = 20;', 'int lamp = 0;')
  if (o.toggle) lines.push('int lastId = -1;')
  lines.push('float temp = 0;', 'long tempMs = 0;', '')
  lines.push('String state() {')
  if (o.stale) lines.push('  float age = (millis() - tempMs) / 1000.0;')
  lines.push(`  String s = "{${k('set')}:" + String(setpoint);`)
  lines.push(`  s += ",${k('temp')}:" + String(temp, 1);`)
  lines.push(`  s += ",${k('t')}:" + String(${(o.stamp ?? 'measure') === 'measure' ? 'tempMs' : 'millis()'});`)
  if (o.stale) {
    lines.push(`  s += ",${k('age')}:" + String(age, 1);`)
    lines.push('  if (age > FRESH) {', `    s += ",${k('stale')}:true";`, '  } else {', `    s += ",${k('stale')}:false";`, '  }')
  }
  lines.push(`  s += ",${k('lamp')}:" + String(lamp) + "}";`, '  return s;', '}', '')
  lines.push('void handle() {', '  String m = Server.method();', '  String p = Server.path();')
  if (o.set) lines.push('  String b = Server.body();')
  lines.push(`  if (p == "${o.path ?? '/api/state'}") {`)
  if (st) lines.push(`    if (m != "GET") { Server.reply(405, ${ERR('method')}); return; }`)
  lines.push('    Server.reply(200, state());')
  if (o.set) {
    lines.push('  } else if (p == "/api/set") {')
    if (st) lines.push(`    if (m != "PUT") { Server.reply(405, ${ERR('method')}); return; }`)
    lines.push(`    if (Json.has(b, "value") == 0) { Server.reply(400, ${ERR('field')}); return; }`)
    if (o.types ?? true) lines.push(`    if (Json.isNumber(b, "value") == 0) { Server.reply(400, ${ERR('type')}); return; }`)
    lines.push('    int v = Json.num(b, "value");')
    if (o.range ?? true) lines.push(`    if (v < 0 || v > MAX_SET) { Server.reply(422, ${ERR('range')}); return; }`)
    lines.push(o.shadow ? '    int setpoint = v;' : '    setpoint = v;')
    lines.push('    Server.reply(200, "{\\"set\\":" + String(setpoint) + "}");')
  }
  if (o.toggle) {
    lines.push('  } else if (p == "/api/toggle") {')
    if (st) lines.push(`    if (m != "POST") { Server.reply(405, ${ERR('method')}); return; }`)
    if (o.dedupe ?? true) lines.push('    int id = Server.id();', '    if (id != lastId) {', '      lamp = 1 - lamp;', '      lastId = id;', '    }')
    else lines.push('    lamp = 1 - lamp;')
    lines.push('    digitalWrite(LAMP, lamp);', '    Server.reply(200, "{\\"lamp\\":" + String(lamp) + "}");')
  }
  lines.push('  } else {', st ? `    Server.reply(404, ${ERR('path')});` : '    Server.reply(200, state());', '  }', '}', '')
  lines.push('void setup() {', '  Serial.begin(115200);', '  pinMode(LAMP, OUTPUT);')
  if (o.setupOnly) lines.push('  temp = Sensor.value();', '  tempMs = Sensor.time();')
  if (o.once) lines.push('  if (Server.available()) {', '    handle();', '  }')
  lines.push('}', '', 'void loop() {')
  if (!o.setupOnly) lines.push('  if (Sensor.ready()) {', '    temp = Sensor.value();', '    tempMs = Sensor.time();', '  }')
  if (!o.once) lines.push('  if (Server.available()) {', '    handle();', '  }')
  lines.push('}', '')
  return lines.join('\n')
}

const prog = (start: string) => ({ lang: 'arduino' as const, start })
const cfg = (program: string, more: Record<string, unknown> = {}) => ({ config: { program }, ...more })
const bad = (program: string, why: L3, more: Record<string, unknown> = {}) => ({ config: { program }, why, ...more })
const http = (extra: Record<string, unknown>) => ({ kind: 'http', ...extra })

// ── Requests ───────────────────────────────────────────────────────────────
const GET = (t: number, p = '/api/state') => ({ t, m: 'GET', p })
const PUT = (t: number, value: string, p = '/api/set') => ({ t, m: 'PUT', p, b: `{"value":${value}}` })
const TOG = (t: number, id: number) => ({ t, m: 'POST', p: '/api/toggle', b: '{}', id })

const CONTRACT = L(
  'Договор мастерской (что панель ждёт от устройства):\n\n| Запрос | Ответ |\n|---|---|\n| GET /api/state | 200 {"set","temp","t","lamp"} (+ "age","stale") |\n| PUT /api/set {"value": n} | 200 {"set": n} |\n| — нет поля value | 400 {"error":"field"} |\n| — value не число | 400 {"error":"type"} |\n| — n вне 0…60 | 422 {"error":"range"} |\n| POST /api/toggle (id) | 200 {"lamp"}; повтор того же id не переключает |\n| другой путь | 404 {"error":"path"} |\n| известный путь, другой метод | 405 {"error":"method"} |',
  'Шеберхана келісімі (панель құрылғыдан не күтеді):\n\n| Сұрау | Жауап |\n|---|---|\n| GET /api/state | 200 {"set","temp","t","lamp"} (+ "age","stale") |\n| PUT /api/set {"value": n} | 200 {"set": n} |\n| — value өрісі жоқ | 400 {"error":"field"} |\n| — value сан емес | 400 {"error":"type"} |\n| — n 0…60-тан тыс | 422 {"error":"range"} |\n| POST /api/toggle (id) | 200 {"lamp"}; сол id қайталанса ауыспайды |\n| басқа жол | 404 {"error":"path"} |\n| белгілі жол, басқа әдіс | 405 {"error":"method"} |',
  'The workshop contract (what the dashboard expects from the device):\n\n| Request | Reply |\n|---|---|\n| GET /api/state | 200 {"set","temp","t","lamp"} (+ "age","stale") |\n| PUT /api/set {"value": n} | 200 {"set": n} |\n| — no value field | 400 {"error":"field"} |\n| — value not a number | 400 {"error":"type"} |\n| — n outside 0…60 | 422 {"error":"range"} |\n| POST /api/toggle (id) | 200 {"lamp"}; a repeat of the same id does not toggle |\n| another path | 404 {"error":"path"} |\n| known path, other method | 405 {"error":"method"} |',
)

const MATCH_FAIL = L('Ответы расходятся с договором.', 'Жауаптар келісімнен ауытқиды.', 'The replies diverge from the contract.')

export const E03: ModuleSrc = {
  code: 'E03',
  family: 'esp32',
  track: 'esp-lab-e03',
  icon: 'Gauge',
  color: 'var(--blk-control)',
  title: L('HTTP и приборная панель', 'HTTP және аспаптар панелі', 'HTTP and a dashboard'),
  description: L(
    'ESP32 отвечает приборной панели мастерской по HTTP: клиент и сервер, адрес ресурса, запрос состояния, статусы ответа, поля JSON, проверка типов, метка времени, команда настройки, недопустимое значение, повтор запроса и устаревшие показания.',
    'ESP32 шеберхананың аспаптар панеліне HTTP арқылы жауап береді: клиент және сервер, ресурс мекенжайы, күй сұрауы, жауап мәртебелері, JSON өрістері, түрлерді тексеру, уақыт белгісі, баптау командасы, рұқсат етілмеген мән, сұрауды қайталау және ескірген көрсеткіштер.',
    'An ESP32 answers the workshop dashboard over HTTP: client and server, resource address, a state request, reply statuses, JSON fields, type checks, a time stamp, a setting command, an invalid value, a repeated request and stale readings.',
  ),
  prerequisites: [],
  after: ['esp-lab-e02'],
  route: L('ESP32: связь и сеть', 'ESP32: байланыс және желі', 'ESP32: links and networks'),
  units: [L('Наблюдаем и строим модель', 'Бақылаймыз және модель құрамыз', 'Observe and model'), L('Собираем и программируем', 'Жинаймыз және бағдарламалаймыз', 'Build and program'), L('Испытываем и защищаем проект', 'Сынаймыз және жобаны қорғаймыз', 'Test and defend the project')],
  sim: 'http: скетч ESP32 обслуживает очередь запросов панели (Server.available/method/path/body/id/reply), Json.has/isNumber/num, датчик пишет измерение каждые 0,5 с с паузами записи; эталонный договор API даёт ожидаемый статус и поля каждого ответа в момент ответа; тайм-аут 1 с; повтор запроса с тем же id',
  project: { pass: 'Панель мастерской: одна установка 35, переданная дважды, даёт 35; строка вместо числа — 400 и 35 остаётся; повтор переключения лампы не инвертирует её; при задержке записи дольше 2 с ответ содержит возраст и признак устаревания — на трёх сценариях', catch: 'Устройство переключает лампу на каждый повтор, принимает строку как 0 и не сообщает возраст данных' },
  lessons: [
    // 1
    {
      title: L('Клиент и сервер', 'Клиент және сервер', 'Client and server'),
      goal: L('Сделать так, чтобы устройство-сервер отвечало на каждый запрос панели-клиента.', 'Сервер-құрылғы панель-клиенттің әр сұрауына жауап беретіндей ету.', 'Make the server device answer every request of the dashboard client.'),
      summary: L('Клиент (панель) начинает разговор запросом, сервер (ESP32) ждёт и отвечает. Сервер должен проверять очередь запросов постоянно — в loop(), а не один раз при старте.', 'Клиент (панель) сөйлесуді сұраумен бастайды, сервер (ESP32) күтіп, жауап береді. Сервер сұраулар кезегін үнемі — іске қосқанда бір рет емес, loop()-та тексеруі керек.', 'The client (dashboard) starts the talk with a request; the server (ESP32) waits and answers. The server must check its request queue all the time — in loop(), not once at start.'),
      minutes: 10,
      practice: 15,
      skills: ['networks', 'microcontrollers'],
      steps: [
        theory('contract', L('Договор мастерской', 'Шеберхана келісімі', 'The workshop contract'), CONTRACT),
        lab({
          id: 'serve',
          mode: 'experiment',
          title: L('Панель ждёт', 'Панель күтеді', 'The dashboard waits'),
          task: L('Панель трижды просит состояние, а устройство молчит. Найди, где скетч проверяет запросы, и исправь.', 'Панель күйді үш рет сұрайды, ал құрылғы үндемейді. Скетч сұрауларды қай жерде тексеретінін тауып, түзет.', 'The dashboard asks for the state three times and the device is silent. Find where the sketch checks for requests and fix it.'),
          scene: http({ requests: [GET(1), GET(2.5), GET(4)], fields: ['set'], duration: 5 }),
          program: prog(sketch({ once: true })),
          predict: { label: L('На сколько запросов ответит стартовый скетч?', 'Бастапқы скетч неше сұрауға жауап береді?', 'How many requests will the starting sketch answer?'), unit: '', compare: 'answered' },
          checks: [metric('timeouts', { eq: 0, fail: L('Запросы остались без ответа.', 'Сұраулар жауапсыз қалды.', 'Requests were left unanswered.') }), metric('replyMatch', { eq: true, fail: MATCH_FAIL })],
          hints: [
            L('При старте запросов ещё нет — проверка в setup() ничего не находит.', 'Іске қосқанда сұраулар әлі жоқ — setup()-тағы тексеру ештеңе таппайды.', 'At start there are no requests yet — a check in setup() finds nothing.'),
            L('Проверку очереди перенеси в loop().', 'Кезек тексерісін loop()-қа көшір.', 'Move the queue check into loop().'),
            L('void loop() { … if (Server.available()) { handle(); } }', 'void loop() { … if (Server.available()) { handle(); } }', 'void loop() { … if (Server.available()) { handle(); } }'),
          ],
          reference: cfg(sketch({})),
          wrong: bad(sketch({ once: true }), L('Запросы проверяются один раз до их прихода.', 'Сұраулар олар келгенге дейін бір рет тексеріледі.', 'Requests are checked once, before any arrive.')),
          skill: 'networks',
        }),
        choice('who', L('Кто начинает обмен в HTTP?', 'HTTP-да алмасуды кім бастайды?', 'Who starts an HTTP exchange?'), [
          L('Клиент — отправляет запрос', 'Клиент — сұрау жібереді', 'The client — it sends a request'),
          L('Сервер — сам присылает данные', 'Сервер — деректерді өзі жібереді', 'The server — it pushes data itself'),
          L('Оба одновременно', 'Екеуі бір мезгілде', 'Both at once'),
        ], 0, L('Сервер не знает, когда его спросят, поэтому всё время готов ответить.', 'Сервер қашан сұралатынын білмейді, сондықтан әрдайым жауап беруге дайын.', 'The server does not know when it will be asked, so it is always ready to answer.'), 'networks'),
      ],
    },
    // 2
    {
      title: L('Адрес ресурса', 'Ресурс мекенжайы', 'The resource address'),
      goal: L('Согласовать путь ресурса в скетче с договором: /api/state.', 'Скетчтегі ресурс жолын келісіммен сәйкестендіру: /api/state.', 'Match the resource path in the sketch to the contract: /api/state.'),
      summary: L('Адрес http://192.168.4.23/api/state — это узел (IP) и путь к ресурсу. Сервер сравнивает путь посимвольно: /state и /api/state — разные ресурсы. Неизвестный путь — 404.', 'http://192.168.4.23/api/state мекенжайы — түйін (IP) және ресурсқа жол. Сервер жолды таңбалап салыстырады: /state және /api/state — әр түрлі ресурстар. Белгісіз жол — 404.', 'The address http://192.168.4.23/api/state is a host (IP) and a resource path. The server compares paths character by character: /state and /api/state are different resources. An unknown path is 404.'),
      minutes: 10,
      practice: 15,
      skills: ['networks'],
      steps: [
        lab({
          id: 'path',
          title: L('404 вместо данных', 'Деректердің орнына 404', '404 instead of data'),
          task: L('Панель запрашивает /api/state и получает 404. Сверь путь в скетче с договором и исправь.', 'Панель /api/state сұрайды және 404 алады. Скетчтегі жолды келісіммен салыстырып, түзет.', 'The dashboard requests /api/state and gets 404. Compare the path in the sketch with the contract and fix it.'),
          scene: http({ requests: [GET(1), GET(2.5), GET(3.5, '/api/stat')], fields: ['set', 'error'], duration: 4.5 }),
          program: prog(sketch({ path: '/state' })),
          predict: { label: L('Сколько ответов совпадёт с договором у стартового скетча?', 'Бастапқы скетчте неше жауап келісіммен сәйкес келеді?', 'How many replies of the starting sketch will match the contract?'), unit: '', compare: 'matched' },
          checks: [metric('replyMatch', { eq: true, fail: MATCH_FAIL })],
          hints: [
            L('Первые два запроса — /api/state, третий с опечаткой должен получить 404.', 'Алғашқы екі сұрау — /api/state, қатесі бар үшіншісі 404 алуы керек.', 'The first two requests are /api/state; the third with a typo must get 404.'),
            L('В скетче сравнение с "/state".', 'Скетчте "/state"-пен салыстыру.', 'The sketch compares with "/state".'),
            L('if (p == "/api/state")', 'if (p == "/api/state")', 'if (p == "/api/state")'),
          ],
          reference: cfg(sketch({})),
          wrong: bad(sketch({ path: '/state' }), L('Путь /state не совпадает с /api/state.', '/state жолы /api/state-пен сәйкес емес.', 'The path /state does not match /api/state.')),
          wrongs: [bad(sketch({ path: '/api/stat' }), L('Скетч подогнан под опечатку панели.', 'Скетч панель қатесіне бейімделген.', 'The sketch was fitted to the dashboard’s typo.'))],
          skill: 'networks',
        }),
        choice('parts', L('В адресе http://192.168.4.23/api/state что такое 192.168.4.23?', 'http://192.168.4.23/api/state мекенжайында 192.168.4.23 деген не?', 'In http://192.168.4.23/api/state, what is 192.168.4.23?'), [
          L('Адрес узла — самой платы ESP32 в сети', 'Түйін мекенжайы — желідегі ESP32 платасының өзі', 'The host address — the ESP32 board itself on the network'),
          L('Путь к ресурсу', 'Ресурсқа жол', 'The resource path'),
          L('Пароль', 'Құпиясөз', 'A password'),
        ], 0, L('Узел выбирает устройство, путь — ресурс на нём.', 'Түйін құрылғыны таңдайды, жол — ондағы ресурсты.', 'The host picks the device, the path picks a resource on it.'), 'networks'),
        numberQuiz('code404', L('Какой код вернёт сервер на неизвестный путь?', 'Сервер белгісіз жолға қандай код қайтарады?', 'What code does the server return for an unknown path?'), 404, 0, undefined, L('404 Not Found — ресурса нет.', '404 Not Found — ресурс жоқ.', '404 Not Found — no such resource.'), 'networks'),
      ],
    },
    // 3
    {
      title: L('Запрос состояния', 'Күй сұрауы', 'A state request'),
      goal: L('Отвечать на GET /api/state текущей, а не стартовой температурой.', 'GET /api/state-ке бастапқы емес, ағымдағы температурамен жауап беру.', 'Answer GET /api/state with the current temperature, not the one from start-up.'),
      summary: L('GET не меняет состояние устройства, а читает его. Значит, ответ должен отражать последние данные: датчик опрашивают в loop(), а в ответ кладут последнее измерение.', 'GET құрылғы күйін өзгертпейді, оны оқиды. Демек, жауап соңғы деректерді көрсетуі керек: датчик loop()-та сұралады, жауапқа соңғы өлшеу салынады.', 'GET does not change the device state; it reads it. So the reply must reflect the latest data: poll the sensor in loop() and put the newest measurement in the reply.'),
      minutes: 10,
      practice: 15,
      skills: ['networks', 'data'],
      steps: [
        lab({
          id: 'state',
          title: L('Застывшая температура', 'Қатып қалған температура', 'A frozen temperature'),
          task: L('В мастерской теплеет, а панель всё время показывает 22,0 °C. Исправь, чтобы ответ содержал свежее измерение.', 'Шеберханада жылынып жатыр, ал панель үнемі 22,0 °C көрсетеді. Жауапта жаңа өлшеу болатындай түзет.', 'The workshop is warming up, but the dashboard keeps showing 22.0 °C. Fix it so the reply holds a fresh measurement.'),
          scene: http({ requests: [GET(1.2), GET(3.1), GET(5.4)], fields: ['set', 'temp'], duration: 6 }),
          program: prog(sketch({ setupOnly: true })),
          predict: { label: L('Какую температуру покажет панель на 5,4 с со стартовым скетчем?', 'Бастапқы скетчпен панель 5,4 с-та қандай температура көрсетеді?', 'What temperature will the dashboard show at 5.4 s with the starting sketch?'), unit: 'degC', compare: 'shownTemp' },
          checks: [metric('replyMatch', { eq: true, fail: MATCH_FAIL })],
          hints: [
            L('Датчик читается только в setup().', 'Датчик тек setup()-та оқылады.', 'The sensor is read only in setup().'),
            L('В loop() проверяй Sensor.ready() и сохраняй новое значение.', 'loop()-та Sensor.ready() тексеріп, жаңа мәнді сақта.', 'In loop() check Sensor.ready() and store the new value.'),
            L('if (Sensor.ready()) { temp = Sensor.value(); tempMs = Sensor.time(); }', 'if (Sensor.ready()) { temp = Sensor.value(); tempMs = Sensor.time(); }', 'if (Sensor.ready()) { temp = Sensor.value(); tempMs = Sensor.time(); }'),
          ],
          reference: cfg(sketch({})),
          wrong: bad(sketch({ setupOnly: true }), L('Температура измерена один раз при старте.', 'Температура іске қосқанда бір рет өлшенді.', 'The temperature was measured once at start.')),
          skill: 'data',
        }),
        choice('get-safe', L('Панель обновляет состояние GET-запросом каждые 2 с. Может ли это изменить уставку?', 'Панель күйді әр 2 с сайын GET сұрауымен жаңартады. Бұл баптауды өзгерте ме?', 'The dashboard refreshes the state with a GET every 2 s. Can that change the setpoint?'), [
          L('Нет: GET только читает, его можно повторять сколько угодно', 'Жоқ: GET тек оқиды, оны қанша болса да қайталауға болады', 'No: GET only reads; it can be repeated any number of times'),
          L('Да, каждый GET увеличивает уставку', 'Иә, әр GET баптауды арттырады', 'Yes, each GET increases the setpoint'),
          L('Зависит от погоды', 'Ауа райына байланысты', 'It depends on the weather'),
        ], 0, L('Безопасный метод не меняет состояние — это часть договора HTTP.', 'Қауіпсіз әдіс күйді өзгертпейді — бұл HTTP келісімінің бөлігі.', 'A safe method does not change state — that is part of the HTTP contract.'), 'networks'),
        numberQuiz('period', L('Датчик пишет раз в 0,5 с. Сколько измерений за 6 с?', 'Датчик әр 0,5 с сайын жазады. 6 с ішінде неше өлшеу?', 'The sensor writes every 0.5 s. How many measurements in 6 s?'), 12, 1, undefined, L('6 / 0,5 = 12 (с нулевым — 13).', '6 / 0,5 = 12 (нөлдікпен — 13).', '6 / 0.5 = 12 (13 with the one at zero).'), 'data'),
      ],
    },
    // 4
    {
      title: L('Ответ и статус', 'Жауап және мәртебе', 'Reply and status'),
      goal: L('Отвечать 404 на неизвестный путь и 405 на неверный метод вместо 200 со случайными данными.', 'Белгісіз жолға 404, қате әдіске 405 деп кездейсоқ деректермен 200 орнына жауап беру.', 'Answer 404 to an unknown path and 405 to a wrong method instead of 200 with random data.'),
      summary: L('Код статуса — первое, что читает клиент: 2xx — успех, 4xx — ошибка запроса, 5xx — ошибка сервера. Ответ 200 на неверный запрос обманывает панель: она решит, что всё в порядке.', 'Мәртебе коды — клиент бірінші оқитын нәрсе: 2xx — сәттілік, 4xx — сұрау қатесі, 5xx — сервер қатесі. Қате сұрауға 200 жауабы панельді алдайды: ол бәрі жақсы деп шешеді.', 'The status code is the first thing a client reads: 2xx is success, 4xx a request error, 5xx a server error. A 200 to a bad request deceives the dashboard: it decides all is well.'),
      minutes: 11,
      practice: 15,
      skills: ['networks', 'conditions'],
      steps: [
        lab({
          id: 'status',
          title: L('Всегда 200', 'Әрқашан 200', 'Always 200'),
          task: L('Устройство на всё отвечает 200 и состоянием. Добавь коды 404 и 405 по договору.', 'Құрылғы бәріне 200 және күймен жауап береді. Келісім бойынша 404 және 405 кодтарын қос.', 'The device answers everything with 200 and the state. Add codes 404 and 405 per the contract.'),
          scene: http({ requests: [GET(1), GET(2, '/api/temp'), { t: 3, m: 'PUT', p: '/api/state', b: '{}' }, GET(4)], fields: ['set', 'error'], duration: 5 }),
          program: prog(sketch({ status: false })),
          predict: { label: L('Сколько ответов совпадёт с договором у стартового скетча?', 'Бастапқы скетчте неше жауап келісіммен сәйкес келеді?', 'How many replies of the starting sketch will match the contract?'), unit: '', compare: 'matched' },
          checks: [metric('replyMatch', { eq: true, fail: MATCH_FAIL })],
          hints: [
            L('GET /api/temp — такого ресурса нет; PUT /api/state — метод не тот.', 'GET /api/temp — мұндай ресурс жоқ; PUT /api/state — әдіс басқа.', 'GET /api/temp — no such resource; PUT /api/state — the wrong method.'),
            L('В ветке пути проверь метод; в последней ветке else ответь 404.', 'Жол тармағында әдісті тексер; соңғы else тармағында 404 деп жауап бер.', 'In the path branch check the method; in the final else answer 404.'),
            L('if (m != "GET") { Server.reply(405, "{\\"error\\":\\"method\\"}"); return; } … else { Server.reply(404, "{\\"error\\":\\"path\\"}"); }', 'if (m != "GET") { Server.reply(405, "{\\"error\\":\\"method\\"}"); return; } … else { Server.reply(404, "{\\"error\\":\\"path\\"}"); }', 'if (m != "GET") { Server.reply(405, "{\\"error\\":\\"method\\"}"); return; } … else { Server.reply(404, "{\\"error\\":\\"path\\"}"); }'),
          ],
          reference: cfg(sketch({})),
          wrong: bad(sketch({ status: false }), L('200 на неверный путь и метод.', 'Қате жол мен әдіске 200.', '200 for a wrong path and method.')),
          skill: 'networks',
        }),
        choice('codes', L('Устройство перегрелось и не может выполнить команду, хотя запрос верный. Какой класс кода?', 'Құрылғы қызып кетті және сұрау дұрыс болса да команданы орындай алмайды. Қандай код класы?', 'The device overheated and cannot carry out a command although the request is valid. Which code class?'), [
          L('5xx — проблема на стороне сервера', '5xx — сервер жағындағы мәселе', '5xx — a problem on the server side'),
          L('4xx — клиент ошибся', '4xx — клиент қателесті', '4xx — the client made a mistake'),
          L('2xx — всё хорошо', '2xx — бәрі жақсы', '2xx — all is well'),
        ], 0, L('4xx — «исправь запрос», 5xx — «запрос верный, но сервер не смог».', '4xx — «сұрауды түзет», 5xx — «сұрау дұрыс, бірақ сервер істей алмады».', '4xx means “fix your request”, 5xx means “the request is fine but the server could not”.'), 'networks'),
        numberQuiz('code405', L('Какой код означает «метод не разрешён»?', 'Қай код «әдіс рұқсат етілмеген» дегенді білдіреді?', 'Which code means “method not allowed”?'), 405, 0, undefined, L('405 Method Not Allowed.', '405 Method Not Allowed.', '405 Method Not Allowed.'), 'networks'),
      ],
    },
    // 5
    {
      title: L('Поля JSON', 'JSON өрістері', 'JSON fields'),
      goal: L('Собирать ответ в виде корректного JSON, который панель может разобрать.', 'Панель талдай алатын дұрыс JSON түрінде жауап құрастыру.', 'Build the reply as valid JSON the dashboard can parse.'),
      summary: L('В JSON имя поля всегда в двойных кавычках: {"temp":23.5}. Запись {temp:23.5} — не JSON, панель отбросит такой ответ целиком. В строке C++ кавычку пишут как \\".', 'JSON-да өріс атауы әрдайым қос тырнақшада: {"temp":23.5}. {temp:23.5} жазбасы — JSON емес, панель мұндай жауапты толығымен тастайды. C++ жолында тырнақшаны \\" деп жазады.', 'In JSON a field name is always in double quotes: {"temp":23.5}. {temp:23.5} is not JSON; the dashboard drops such a reply entirely. In a C++ string a quote is written as \\".'),
      minutes: 11,
      practice: 15,
      skills: ['networks', 'data'],
      steps: [
        lab({
          id: 'json',
          title: L('Панель не понимает ответ', 'Панель жауапты түсінбейді', 'The dashboard cannot read the reply'),
          task: L('Ответы приходят со статусом 200, но панель показывает прочерки. Найди ошибку в сборке JSON и исправь.', 'Жауаптар 200 мәртебесімен келеді, бірақ панель сызықшалар көрсетеді. JSON құрастырудағы қатені тауып, түзет.', 'Replies arrive with status 200, but the dashboard shows dashes. Find the mistake in building the JSON and fix it.'),
          scene: http({ requests: [GET(1), GET(2.5), GET(4)], fields: ['set', 'temp', 'lamp'], duration: 5 }),
          program: prog(sketch({ quotes: false })),
          predict: { label: L('Сколько ответов панель не сможет разобрать?', 'Панель неше жауапты талдай алмайды?', 'How many replies will the dashboard fail to parse?'), unit: '', compare: 'badJson' },
          checks: [metric('jsonValid', { eq: true, fail: L('Есть ответы, которые не являются JSON.', 'JSON емес жауаптар бар.', 'Some replies are not JSON.') }), metric('replyMatch', { eq: true, fail: MATCH_FAIL })],
          hints: [
            L('Посмотри на ответ в журнале: {set:20,temp:…}.', 'Журналдағы жауапқа қара: {set:20,temp:…}.', 'Look at the reply in the log: {set:20,temp:…}.'),
            L('Имена полей должны быть в кавычках.', 'Өріс атаулары тырнақшада болуы керек.', 'Field names must be in quotes.'),
            L('"{\\"set\\":" + String(setpoint)', '"{\\"set\\":" + String(setpoint)', '"{\\"set\\":" + String(setpoint)'),
          ],
          reference: cfg(sketch({})),
          wrong: bad(sketch({ quotes: false }), L('Имена полей без кавычек — это не JSON.', 'Тырнақшасыз өріс атаулары — JSON емес.', 'Field names without quotes are not JSON.')),
          skill: 'data',
        }),
        choice('valid', L('Какая строка — корректный JSON?', 'Қай жол — дұрыс JSON?', 'Which string is valid JSON?'), [
          L('{"set":35,"lamp":1}', '{"set":35,"lamp":1}', '{"set":35,"lamp":1}'),
          L("{'set':35}", "{'set':35}", "{'set':35}"),
          L('{set:35, lamp:1,}', '{set:35, lamp:1,}', '{set:35, lamp:1,}'),
        ], 0, L('Только двойные кавычки и без лишней запятой в конце.', 'Тек қос тырнақша және соңында артық үтірсіз.', 'Only double quotes and no trailing comma.'), 'data'),
        numberQuiz('fields', L('Сколько полей в ответе {"set":20,"temp":22.4,"t":1500,"lamp":0}?', '{"set":20,"temp":22.4,"t":1500,"lamp":0} жауабында неше өріс?', 'How many fields are in {"set":20,"temp":22.4,"t":1500,"lamp":0}?'), 4, 0, undefined, L('set, temp, t, lamp — четыре.', 'set, temp, t, lamp — төртеу.', 'set, temp, t, lamp — four.'), 'data'),
      ],
    },
    // 6
    {
      title: L('Проверка типов', 'Түрлерді тексеру', 'Type checking'),
      goal: L('Отклонять {"value":"abc"} и {"value":"35"} с ответом 400 type, сохраняя прежнюю уставку.', '{"value":"abc"} және {"value":"35"}-ті 400 type жауабымен қабылдамау, бұрынғы баптауды сақтау.', 'Reject {"value":"abc"} and {"value":"35"} with 400 type while keeping the previous setpoint.'),
      summary: L('В JSON 35 и "35" — разные типы: число и строка. Если без проверки превращать строку в число, "abc" станет 0 и выключит нагрев. Проверь тип до изменения состояния.', 'JSON-да 35 және "35" — әр түрлі түрлер: сан және жол. Тексерусіз жолды санға айналдырсаң, "abc" 0-ге айналып, қыздыруды өшіреді. Түрді күйді өзгерткенге дейін тексер.', 'In JSON 35 and "35" are different types: a number and a string. Turning a string into a number without a check makes "abc" a 0 and switches heating off. Check the type before changing state.'),
      minutes: 12,
      practice: 16,
      skills: ['networks', 'conditions'],
      steps: [
        lab({
          id: 'types',
          mode: 'experiment',
          title: L('Строка вместо числа', 'Санның орнына жол', 'A string instead of a number'),
          task: L('Панель передаёт 35, затем строку "abc". Уставка становится 0. Добавь проверку типа и убедись на втором наборе.', 'Панель 35-ті, сосын "abc" жолын жібереді. Баптау 0 болады. Түр тексерісін қос және екінші жиында көз жеткіз.', 'The dashboard sends 35, then the string "abc". The setpoint becomes 0. Add a type check and confirm on the second set.'),
          scene: http({ fields: ['set', 'error'], duration: 5 }),
          variants: [{ requests: [PUT(1, '35'), PUT(2, '"abc"'), GET(3)] }, { requests: [PUT(1, '40'), PUT(1.8, '"35"'), PUT(2.6, 'true'), GET(3.5)] }],
          variantLabels: [L('Набор 1', '1-жиын', 'Set 1'), L('Набор 2', '2-жиын', 'Set 2')],
          program: prog(sketch({ set: true, types: false })),
          predict: { label: L('Какую уставку покажет панель после "abc"?', '"abc"-тен кейін панель қандай баптау көрсетеді?', 'What setpoint will the dashboard show after "abc"?'), unit: '', compare: 'shownSet' },
          checks: [matchTruth('shownSet', 'set', { fail: L('Уставка изменилась из-за неверного типа.', 'Қате түрден баптау өзгерді.', 'The setpoint changed because of a wrong type.') }), metric('replyMatch', { eq: true, fail: MATCH_FAIL })],
          hints: [
            L('Json.num("abc") даёт 0 — и это 0 записывается.', 'Json.num("abc") 0 береді — және бұл 0 жазылады.', 'Json.num("abc") gives 0 — and that 0 is stored.'),
            L('Перед Json.num проверь Json.isNumber.', 'Json.num алдында Json.isNumber тексер.', 'Before Json.num check Json.isNumber.'),
            L('if (Json.isNumber(b, "value") == 0) { Server.reply(400, "{\\"error\\":\\"type\\"}"); return; }', 'if (Json.isNumber(b, "value") == 0) { Server.reply(400, "{\\"error\\":\\"type\\"}"); return; }', 'if (Json.isNumber(b, "value") == 0) { Server.reply(400, "{\\"error\\":\\"type\\"}"); return; }'),
          ],
          reference: cfg(sketch({ set: true })),
          wrong: bad(sketch({ set: true, types: false }), L('Строка превращена в число 0.', 'Жол 0 санына айналдырылды.', 'The string was turned into the number 0.')),
          skill: 'conditions',
        }),
        choice('string-35', L('Панель шлёт {"value":"35"}. Почему не принять как 35?', 'Панель {"value":"35"} жібереді. Неге 35 деп қабылдамасқа?', 'The dashboard sends {"value":"35"}. Why not accept it as 35?'), [
          L('Договор требует число; угадывание скрывает ошибку в панели', 'Келісім сан талап етеді; болжау панельдегі қатені жасырады', 'The contract requires a number; guessing hides a bug in the dashboard'),
          L('Потому что 35 слишком много', 'Себебі 35 тым көп', 'Because 35 is too much'),
          L('Строки в JSON запрещены', 'JSON-да жолдарға тыйым салынған', 'Strings are forbidden in JSON'),
        ], 0, L('Ответ 400 type сразу покажет разработчику панели, что он отправляет не то.', '400 type жауабы панель әзірлеушісіне не жіберіп жатқанын бірден көрсетеді.', 'A 400 type reply immediately tells the dashboard developer they send the wrong thing.'), 'networks'),
        numberQuiz('type-code', L('Какой статус вернёт сервер на {"value":"abc"}?', '{"value":"abc"} сұрауына сервер қандай мәртебе қайтарады?', 'What status does the server return for {"value":"abc"}?'), 400, 0, undefined, L('400 Bad Request с {"error":"type"}; уставка не меняется.', '{"error":"type"} бар 400 Bad Request; баптау өзгермейді.', '400 Bad Request with {"error":"type"}; the setpoint does not change.'), 'networks'),
      ],
    },
    // 7
    {
      title: L('Метка времени', 'Уақыт белгісі', 'A time stamp'),
      goal: L('Ставить в поле "t" время измерения, а не время ответа.', '"t" өрісіне жауап уақытын емес, өлшеу уақытын қою.', 'Put the measurement time into the "t" field, not the reply time.'),
      summary: L('Метка времени говорит, когда данные получены. Если подставить millis() в момент ответа, старое значение будет выглядеть свежим. Время берут вместе с измерением: Sensor.time().', 'Уақыт белгісі деректер қашан алынғанын айтады. Жауап сәтіндегі millis()-ті қойсаң, ескі мән жаңа болып көрінеді. Уақытты өлшеумен бірге алады: Sensor.time().', 'A time stamp says when the data was obtained. Putting millis() at reply time makes an old value look fresh. Take the time together with the measurement: Sensor.time().'),
      minutes: 11,
      practice: 15,
      skills: ['data', 'networks'],
      steps: [
        lab({
          id: 'stamp',
          title: L('Свежее старое', 'Жаңа ескі', 'Fresh old data'),
          task: L('Поле "t" в ответе всегда равно моменту ответа. Исправь, чтобы оно показывало момент измерения.', 'Жауаптағы "t" өрісі әрдайым жауап сәтіне тең. Өлшеу сәтін көрсететіндей түзет.', 'The "t" field in the reply always equals the reply moment. Fix it to show the measurement moment.'),
          scene: http({ requests: [GET(1.2), GET(2.8), GET(4.3)], fields: ['temp', 't'], duration: 5 }),
          program: prog(sketch({ stamp: 'reply' })),
          predict: { label: L('Сколько ответов совпадёт с договором у стартового скетча?', 'Бастапқы скетчте неше жауап келісіммен сәйкес келеді?', 'How many replies of the starting sketch will match the contract?'), unit: '', compare: 'matched' },
          checks: [metric('replyMatch', { eq: true, fail: MATCH_FAIL })],
          hints: [
            L('Запрос в 1,2 с, а измерение было в 1,0 с: разница 200 мс.', 'Сұрау 1,2 с-та, ал өлшеу 1,0 с-та болды: айырмашылық 200 мс.', 'The request came at 1.2 s, but the measurement was at 1.0 s: 200 ms apart.'),
            L('В state() поле t берётся из millis().', 'state()-те t өрісі millis()-тен алынады.', 'In state() the t field comes from millis().'),
            L('s += ",\\"t\\":" + String(tempMs);', 's += ",\\"t\\":" + String(tempMs);', 's += ",\\"t\\":" + String(tempMs);'),
          ],
          reference: cfg(sketch({})),
          wrong: bad(sketch({ stamp: 'reply' }), L('Метка — время ответа, а не измерения.', 'Белгі — өлшеу емес, жауап уақыты.', 'The stamp is the reply time, not the measurement time.')),
          skill: 'data',
        }),
        numberQuiz('age-calc', L('Измерение в t = 4000 мс, ответ в 4300 мс. Возраст данных, с?', 'Өлшеу t = 4000 мс-та, жауап 4300 мс-та. Деректер жасы, с?', 'Measured at t = 4000 ms, replied at 4300 ms. The age of the data, s?'), 0.3, 0.01, L('с', 'с', 's'), L('(4300 − 4000) / 1000 = 0,3 с.', '(4300 − 4000) / 1000 = 0,3 с.', '(4300 − 4000) / 1000 = 0.3 s.'), 'data'),
        choice('clock', L('Почему millis() на ESP32 — не дата и время?', 'Неге ESP32-дегі millis() — күн мен уақыт емес?', 'Why is millis() on the ESP32 not a date and time?'), [
          L('Это миллисекунды с момента включения платы', 'Бұл плата қосылғаннан бергі миллисекундтар', 'It is milliseconds since the board powered on'),
          L('Это время в интернете', 'Бұл интернеттегі уақыт', 'It is internet time'),
          L('Это всегда 0', 'Бұл әрқашан 0', 'It is always 0'),
        ], 0, L('Для настоящего времени нужна синхронизация (NTP); для возраста данных достаточно millis().', 'Нақты уақыт үшін синхрондау (NTP) керек; деректер жасы үшін millis() жеткілікті.', 'Real time needs synchronisation (NTP); millis() is enough for data age.'), 'microcontrollers'),
      ],
    },
    // 8
    {
      title: L('Команда настройки', 'Баптау командасы', 'A setting command'),
      goal: L('Повторить контрольный опыт: одна установка 35, переданная дважды, даёт уставку 35, и GET её подтверждает.', 'Бақылау тәжірибесін қайталау: екі рет жіберілген бір 35 баптауы 35 баптауын береді, GET оны растайды.', 'Repeat the control experiment: the same setting 35 sent twice gives a setpoint of 35, and GET confirms it.'),
      summary: L('PUT задаёт значение целиком: повтор того же запроса даёт то же состояние (идемпотентность). Но значение должно попасть в глобальную переменную: «int setpoint = v;» внутри функции создаёт новую локальную, и состояние не меняется.', 'PUT мәнді толығымен береді: сол сұрауды қайталау сол күйді береді (идемпотенттілік). Бірақ мән жаһандық айнымалыға түсуі керек: функция ішіндегі «int setpoint = v;» жаңа жергілікті айнымалы жасайды, күй өзгермейді.', 'PUT sets a whole value: repeating the same request gives the same state (idempotence). But the value must land in the global variable: “int setpoint = v;” inside a function creates a new local one, and the state does not change.'),
      minutes: 12,
      practice: 16,
      skills: ['networks', 'variables'],
      steps: [
        lab({
          id: 'set',
          mode: 'experiment',
          title: L('Установка 35 дважды', '35 баптауы екі рет', 'Setting 35 twice'),
          task: L('Панель дважды передаёт {"value":35}. Ответы «OK 35», но GET показывает 20. Найди, куда пропадает значение, и исправь.', 'Панель {"value":35}-ті екі рет жібереді. Жауаптар «35», бірақ GET 20 көрсетеді. Мән қайда жоғалатынын тауып, түзет.', 'The dashboard sends {"value":35} twice. The replies say 35, but GET shows 20. Find where the value disappears and fix it.'),
          scene: http({ requests: [PUT(1, '35'), PUT(2, '35'), GET(3)], fields: ['set'], duration: 4 }),
          program: prog(sketch({ set: true, shadow: true })),
          predict: { label: L('Какую уставку покажет GET после двух установок 35?', 'Екі 35 баптауынан кейін GET қандай баптау көрсетеді?', 'What setpoint will GET show after two settings of 35?'), unit: '', compare: 'shownSet' },
          checks: [matchTruth('shownSet', 'set', { fail: L('Состояние не изменилось.', 'Күй өзгермеді.', 'The state did not change.') }), metric('replyMatch', { eq: true, fail: MATCH_FAIL })],
          hints: [
            L('Ответ на PUT печатает локальную переменную.', 'PUT жауабы жергілікті айнымалыны басады.', 'The PUT reply prints the local variable.'),
            L('Слово int перед setpoint создаёт новую переменную.', 'setpoint алдындағы int сөзі жаңа айнымалы жасайды.', 'The word int before setpoint creates a new variable.'),
            L('setpoint = v;', 'setpoint = v;', 'setpoint = v;'),
          ],
          reference: cfg(sketch({ set: true })),
          wrong: bad(sketch({ set: true, shadow: true }), L('Значение записано в локальную переменную.', 'Мән жергілікті айнымалыға жазылды.', 'The value went into a local variable.')),
          skill: 'variables',
        }),
        choice('idem', L('Какой запрос можно безопасно повторить при плохой связи?', 'Байланыс нашар болғанда қай сұрауды қауіпсіз қайталауға болады?', 'Which request can be safely repeated on a poor link?'), [
          L('PUT /api/set {"value":35} — результат тот же', 'PUT /api/set {"value":35} — нәтиже сол', 'PUT /api/set {"value":35} — the result is the same'),
          L('«прибавь 5» — уставка растёт с каждым повтором', '«5 қос» — баптау әр қайталауда өседі', '“add 5” — the setpoint grows with every repeat'),
          L('«переключи лампу» без номера запроса', 'сұрау нөмірісіз «шамды ауыстыр»', '“toggle the lamp” without a request number'),
        ], 0, L('Задавай целевое значение, а не изменение: тогда повтор ничего не испортит.', 'Өзгерісті емес, мақсатты мәнді бер: сонда қайталау ештеңені бұзбайды.', 'Send the target value, not a change: then a repeat spoils nothing.'), 'networks'),
        numberQuiz('add5', L('Уставка 20. Команда «прибавь 5» пришла трижды из-за повторов. Какая уставка?', 'Баптау 20. «5 қос» командасы қайталаулар салдарынан үш рет келді. Баптау қандай?', 'The setpoint is 20. The command “add 5” arrived three times because of repeats. What is the setpoint?'), 35, 0, undefined, L('20 + 3 · 5 = 35, хотя хотели 25.', '20 + 3 · 5 = 35, ал 25 керек еді.', '20 + 3 · 5 = 35, although 25 was wanted.'), 'variables'),
      ],
    },
    // 9
    {
      title: L('Недопустимое значение', 'Рұқсат етілмеген мән', 'An invalid value'),
      goal: L('Отвечать 422 range на значения вне 0…60 и сохранять прежнюю уставку.', '0…60-тан тыс мәндерге 422 range деп жауап беру және бұрынғы баптауды сақтау.', 'Answer 422 range to values outside 0…60 and keep the previous setpoint.'),
      summary: L('Число может быть правильного типа, но опасным: 999 °C для нагревателя. Проверка диапазона — последний рубеж перед исполнением. Код 422 — «понял, но выполнить нельзя».', 'Сан дұрыс түрде, бірақ қауіпті болуы мүмкін: қыздырғыш үшін 999 °C. Ауқымды тексеру — орындау алдындағы соңғы шекара. 422 коды — «түсіндім, бірақ орындауға болмайды».', 'A number can have the right type but be dangerous: 999 °C for a heater. A range check is the last line before execution. Code 422 means “understood, but cannot be done”.'),
      minutes: 11,
      practice: 15,
      skills: ['conditions', 'networks'],
      steps: [
        lab({
          id: 'range',
          title: L('999 градусов', '999 градус', '999 degrees'),
          task: L('После 35 приходит 999, потом −5. Устройство принимает всё. Добавь проверку диапазона 0…60.', '35-тен кейін 999, сосын −5 келеді. Құрылғы бәрін қабылдайды. 0…60 ауқым тексерісін қос.', 'After 35 come 999 and then −5. The device accepts everything. Add a 0…60 range check.'),
          scene: http({ requests: [PUT(1, '35'), PUT(1.8, '999'), PUT(2.6, '-5'), GET(3.4)], fields: ['set', 'error'], duration: 4.2 }),
          program: prog(sketch({ set: true, range: false })),
          predict: { label: L('Какую уставку покажет GET со стартовым скетчем?', 'Бастапқы скетчпен GET қандай баптау көрсетеді?', 'What setpoint will GET show with the starting sketch?'), unit: '', compare: 'shownSet' },
          checks: [matchTruth('shownSet', 'set', { fail: L('Принято недопустимое значение.', 'Рұқсат етілмеген мән қабылданды.', 'An invalid value was accepted.') }), metric('replyMatch', { eq: true, fail: MATCH_FAIL })],
          hints: [
            L('Тип проверен, а величина — нет.', 'Түр тексерілді, ал шама — жоқ.', 'The type is checked, the size is not.'),
            L('Проверь 0 ≤ v ≤ MAX_SET до записи.', 'Жазу алдында 0 ≤ v ≤ MAX_SET тексер.', 'Check 0 ≤ v ≤ MAX_SET before storing.'),
            L('if (v < 0 || v > MAX_SET) { Server.reply(422, "{\\"error\\":\\"range\\"}"); return; }', 'if (v < 0 || v > MAX_SET) { Server.reply(422, "{\\"error\\":\\"range\\"}"); return; }', 'if (v < 0 || v > MAX_SET) { Server.reply(422, "{\\"error\\":\\"range\\"}"); return; }'),
          ],
          reference: cfg(sketch({ set: true })),
          wrong: bad(sketch({ set: true, range: false }), L('999 и −5 приняты.', '999 және −5 қабылданды.', '999 and −5 were accepted.')),
          skill: 'conditions',
        }),
        numberQuiz('after', L('Уставка 35. Пришли 70, 60, 61. Какая уставка в итоге?', 'Баптау 35. 70, 60, 61 келді. Нәтижесінде баптау қандай?', 'The setpoint is 35. Then 70, 60, 61 arrive. What is the setpoint in the end?'), 60, 0, undefined, L('70 и 61 вне диапазона, 60 — граница, допустима.', '70 және 61 ауқымнан тыс, 60 — шекара, рұқсат.', '70 and 61 are out of range; 60 is the edge and allowed.'), 'conditions'),
        choice('order', L('В каком порядке проверять PUT?', 'PUT-ты қандай ретпен тексеру керек?', 'In what order should PUT be checked?'), [
          L('Есть поле → это число → в диапазоне → записать', 'Өріс бар → бұл сан → ауқымда → жазу', 'Field present → it is a number → in range → store'),
          L('Записать → проверить', 'Жазу → тексеру', 'Store → check'),
          L('Проверять не нужно', 'Тексеру керек емес', 'No checks needed'),
        ], 0, L('Каждая проверка опирается на предыдущую: диапазон нельзя проверить у строки.', 'Әр тексеріс алдыңғысына сүйенеді: жолдың ауқымын тексеруге болмайды.', 'Each check relies on the previous one: a string has no range.'), 'conditions'),
      ],
    },
    // 10
    {
      title: L('Повтор запроса', 'Сұрауды қайталау', 'A repeated request'),
      goal: L('Воспроизвести ошибку «повтор запроса инвертирует состояние», найти момент расхождения, изменить один параметр обработки и проверить на новом варианте.', '«Сұрауды қайталау күйді керісінше өзгертеді» қатесін қайталау, сәйкессіздік сәтін табу, өңдеудің бір параметрін өзгерту және жаңа нұсқада тексеру.', 'Reproduce the mistake “a repeated request inverts the state”, find the divergence, change one handling parameter and check on a new variant.'),
      summary: L('Ответ на «переключи лампу» потерялся, панель повторила запрос с тем же номером — лампа переключилась дважды и вернулась. Сервер запоминает номер последнего выполненного запроса и на повтор отвечает, не выполняя его снова.', '«Шамды ауыстыр» жауабы жоғалды, панель сұрауды сол нөмірмен қайталады — шам екі рет ауысып, қайта оралды. Сервер соңғы орындалған сұрау нөмірін есте сақтайды және қайталауға оны қайта орындамай жауап береді.', 'The reply to “toggle the lamp” was lost; the dashboard repeated the request with the same number — the lamp toggled twice and came back. The server remembers the last executed request number and answers a repeat without executing it again.'),
      minutes: 13,
      practice: 16,
      skills: ['networks', 'conditions'],
      steps: [
        lab({
          id: 'repeat',
          mode: 'experiment',
          title: L('Лампа мигнула и погасла', 'Шам жыпылықтап сөнді', 'The lamp blinked and went out'),
          task: L('Ответ на переключение №7 потерян, панель повторяет №7. Найди момент, когда лампа разошлась с ожиданием, исправь обработку повтора и проверь на втором сценарии.', '№7 ауыстыру жауабы жоғалды, панель №7-ні қайталайды. Шам күтілгеннен ауытқыған сәтті тап, қайталауды өңдеуді түзет және екінші сценарийде тексер.', 'The reply to toggle #7 was lost; the dashboard repeats #7. Find when the lamp diverged from the expectation, fix repeat handling and check on the second scenario.'),
          scene: http({ fields: ['lamp'], duration: 5 }),
          variants: [{ requests: [TOG(1, 7), TOG(2, 7), GET(3)] }, { requests: [TOG(0.8, 3), TOG(1.6, 4), TOG(2.4, 4), TOG(3.2, 4), GET(4)] }],
          variantLabels: [L('Сценарий 1', '1-сценарий', 'Scenario 1'), L('Сценарий 2, двойной повтор', '2-сценарий, қос қайталау', 'Scenario 2, a double repeat')],
          program: prog(sketch({ toggle: true, dedupe: false })),
          predict: { label: L('В какой момент (с) ответ впервые разойдётся с договором?', 'Жауап келісімнен алғаш қай сәтте (с) ауытқиды?', 'At what moment (s) will a reply first diverge from the contract?'), unit: 's', compare: 'firstBadT' },
          checks: [matchTruth('lamp', 'lamp', { fail: L('Лампа не в том состоянии: повтор выполнен заново.', 'Шам басқа күйде: қайталау қайта орындалды.', 'The lamp is in the wrong state: the repeat was executed again.') }), metric('replyMatch', { eq: true, fail: MATCH_FAIL })],
          hints: [
            L('Расхождение — на повторе с тем же id.', 'Ауытқу — сол id-мен қайталауда.', 'The divergence is at the repeat with the same id.'),
            L('Запомни id последнего переключения; одинаковый id — не переключать.', 'Соңғы ауыстырудың id-ін есте сақта; бірдей id — ауыстырма.', 'Remember the last toggle id; the same id — do not toggle.'),
            L('int id = Server.id(); if (id != lastId) { lamp = 1 - lamp; lastId = id; }', 'int id = Server.id(); if (id != lastId) { lamp = 1 - lamp; lastId = id; }', 'int id = Server.id(); if (id != lastId) { lamp = 1 - lamp; lastId = id; }'),
          ],
          reference: cfg(sketch({ toggle: true })),
          wrong: bad(sketch({ toggle: true, dedupe: false }), L('Каждый повтор переключает лампу снова.', 'Әр қайталау шамды қайта ауыстырады.', 'Every repeat toggles the lamp again.')),
          skill: 'networks',
        }),
        choice('better', L('Как ещё сделать команду лампы безопасной для повторов?', 'Шам командасын қайталауға қауіпсіз етудің тағы қандай жолы бар?', 'How else can the lamp command be made safe for repeats?'), [
          L('Передавать целевое состояние: PUT {"lamp":1}', 'Мақсатты күйді жіберу: PUT {"lamp":1}', 'Send the target state: PUT {"lamp":1}'),
          L('Отправлять запрос три раза', 'Сұрауды үш рет жіберу', 'Send the request three times'),
          L('Отключить повторы и терять команды', 'Қайталауларды өшіріп, командаларды жоғалту', 'Disable repeats and lose commands'),
        ], 0, L('«Включи» вместо «переключи» — повтор безвреден, как в уроке про уставку.', '«Ауыстыр» орнына «қос» — қайталау зиянсыз, баптау туралы сабақтағыдай.', '“Turn on” instead of “toggle” — a repeat is harmless, as in the setpoint lesson.'), 'networks'),
        numberQuiz('toggles', L('Лампа выключена. Переключение №4 пришло три раза (два повтора). Без защиты от повторов — сколько раз она переключится?', 'Шам сөндірулі. №4 ауыстыру үш рет келді (екі қайталау). Қайталаудан қорғаусыз — ол неше рет ауысады?', 'The lamp is off. Toggle #4 arrived three times (two repeats). Without repeat protection — how many times will it toggle?'), 3, 0, undefined, L('Три раза: выкл → вкл → выкл → вкл. С защитой — один.', 'Үш рет: сөнд → қос → сөнд → қос. Қорғаумен — бір рет.', 'Three times: off → on → off → on. With protection — once.'), 'networks'),
      ],
    },
    // 11
    {
      title: L('Устаревшие показания', 'Ескірген көрсеткіштер', 'Stale readings'),
      goal: L('Сообщать возраст данных и признак устаревания, когда датчик не пишет дольше 2 с.', 'Датчик 2 с-тан артық жазбағанда деректер жасы мен ескіру белгісін хабарлау.', 'Report data age and a stale flag when the sensor has not written for more than 2 s.'),
      summary: L('Если датчик замолчал, последнее значение остаётся в памяти и выглядит как свежее. Договор объявляет срок свежести 2 с: в ответе нужны "age" (секунды с измерения) и "stale": true, когда срок превышен.', 'Датчик үндемей қалса, соңғы мән жадта қалып, жаңа болып көрінеді. Келісім жаңалық мерзімін 2 с деп жариялайды: жауапта "age" (өлшеуден бергі секундтар) және мерзім асқанда "stale": true керек.', 'If the sensor goes quiet, the last value stays in memory and looks fresh. The contract declares a freshness term of 2 s: the reply needs "age" (seconds since measuring) and "stale": true when the term is exceeded.'),
      minutes: 12,
      practice: 16,
      skills: ['data', 'networks'],
      steps: [
        lab({
          id: 'stale',
          title: L('Датчик замолчал', 'Датчик үндемей қалды', 'The sensor went quiet'),
          task: L('С 3-й по 8-ю секунду датчик не пишет, а панель показывает старую температуру как текущую. Добавь в ответ возраст и признак устаревания.', '3-тен 8-секундқа дейін датчик жазбайды, ал панель ескі температураны ағымдағы ретінде көрсетеді. Жауапқа жас пен ескіру белгісін қос.', 'From second 3 to 8 the sensor does not write, and the dashboard shows the old temperature as current. Add age and a stale flag to the reply.'),
          scene: http({ gaps: [[3, 8]], requests: [GET(2.2), GET(4.6), GET(6.9)], fields: ['temp', 'age', 'stale'], duration: 7.5 }),
          program: prog(sketch({})),
          predict: { label: L('Сколько секунд будет данным при запросе в 6,9 с?', '6,9 с-тағы сұрауда деректерге неше секунд болады?', 'How many seconds old will the data be at the 6.9 s request?'), unit: 's', compare: 'lastAge' },
          checks: [metric('staleShown', { eq: true, fail: L('Панель не узнала, что данные устарели.', 'Панель деректердің ескіргенін білмеді.', 'The dashboard did not learn the data is stale.') }), metric('replyMatch', { eq: true, fail: MATCH_FAIL })],
          hints: [
            L('Последнее измерение — в 2,5 с; в 6,9 с ему 4,4 с.', 'Соңғы өлшеу — 2,5 с-та; 6,9 с-та оған 4,4 с.', 'The last measurement was at 2.5 s; at 6.9 s it is 4.4 s old.'),
            L('age = (millis() − tempMs) / 1000.0; сравни с FRESH = 2.0.', 'age = (millis() − tempMs) / 1000.0; FRESH = 2.0-мен салыстыр.', 'age = (millis() − tempMs) / 1000.0; compare with FRESH = 2.0.'),
            L('s += ",\\"age\\":" + String(age, 1); и "stale":true/false', 's += ",\\"age\\":" + String(age, 1); және "stale":true/false', 's += ",\\"age\\":" + String(age, 1); and "stale":true/false'),
          ],
          reference: cfg(sketch({ stale: true })),
          wrong: bad(sketch({}), L('В ответе нет возраста: старые данные выглядят свежими.', 'Жауапта жас жоқ: ескі деректер жаңа болып көрінеді.', 'The reply has no age: old data looks fresh.')),
          skill: 'data',
        }),
        numberQuiz('stale-at', L('Последнее измерение в 2,5 с, срок 2 с. С какой секунды данные устаревшие?', 'Соңғы өлшеу 2,5 с-та, мерзім 2 с. Деректер қай секундтан бастап ескірген?', 'The last measurement was at 2.5 s, the term is 2 s. From which second is the data stale?'), 4.5, 0.01, L('с', 'с', 's'), L('2,5 + 2 = 4,5 с.', '2,5 + 2 = 4,5 с.', '2.5 + 2 = 4.5 s.'), 'data'),
        choice('hide', L('Данные устарели. Что лучше показать на панели?', 'Деректер ескірді. Панельде не көрсеткен жөн?', 'The data is stale. What is best to show on the dashboard?'), [
          L('Последнее значение с пометкой «устарело, 4 с»', '«ескірді, 4 с» белгісімен соңғы мән', 'The last value marked “stale, 4 s”'),
          L('Последнее значение без пометки', 'Белгісіз соңғы мән', 'The last value without a mark'),
          L('Случайное число', 'Кездейсоқ сан', 'A random number'),
        ], 0, L('Честная панель не прячет значение, но говорит, насколько ему можно верить.', 'Адал панель мәнді жасырмайды, бірақ оған қаншалықты сенуге болатынын айтады.', 'An honest dashboard does not hide the value but says how far it can be trusted.'), 'data'),
      ],
    },
    // 12
    {
      title: L('Проект «Панель мастерской»', '«Шеберхана панелі» жобасы', 'Project “Workshop dashboard”'),
      goal: L('Собрать сервер панели по всему договору и пройти три сценария: двойная установка 35, строка вместо числа, недопустимое значение, повтор переключения и задержка записи датчика.', 'Панель серверін бүкіл келісім бойынша құрастыру және үш сценарийден өту: екі рет 35 баптау, санның орнына жол, рұқсат етілмеген мән, ауыстыруды қайталау және датчик жазуының кідірісі.', 'Build the dashboard server to the full contract and pass three scenarios: setting 35 twice, a string instead of a number, an invalid value, a repeated toggle and a delayed sensor write.'),
      summary: L('Надёжный сервер не доверяет запросам: проверяет путь, метод, поле, тип и диапазон, делает команды безопасными для повтора и честно сообщает возраст данных.', 'Сенімді сервер сұрауларға сенбейді: жолды, әдісті, өрісті, түрді және ауқымды тексереді, командаларды қайталауға қауіпсіз етеді және деректер жасын адал хабарлайды.', 'A reliable server does not trust requests: it checks path, method, field, type and range, makes commands safe to repeat and honestly reports data age.'),
      minutes: 15,
      practice: 35,
      skills: ['networks', 'conditions'],
      steps: [
        theory('brief', L('Договор и сценарии', 'Келісім және сценарийлер', 'Contract and scenarios'), L(
          `${CONTRACT.ru}\n\n**Сценарии:** A — 35 дважды, затем "35" строкой и GET; B — 999, повтор переключения №5, GET; C — датчик молчит 3–8 с, GET и переключения. Срок свежести 2 с.`,
          `${CONTRACT.kk}\n\n**Сценарийлер:** A — 35 екі рет, сосын "35" жол түрінде және GET; B — 999, №5 ауыстыруды қайталау, GET; C — датчик 3–8 с үндемейді, GET және ауыстырулар. Жаңалық мерзімі 2 с.`,
          `${CONTRACT.en}\n\n**Scenarios:** A — 35 twice, then "35" as a string and GET; B — 999, a repeat of toggle #5, GET; C — the sensor is quiet 3–8 s, GET and toggles. Freshness term 2 s.`,
        )),
        choice('plan', L('Сценарий B: первым расходится ответ на 999. Что делать?', 'B сценарийі: 999-ға жауап бірінші ауытқиды. Не істеу керек?', 'Scenario B: the reply to 999 diverges first. What to do?'), [
          L('Исправить проверку диапазона и перезапустить все три сценария', 'Ауқым тексерісін түзетіп, үш сценарийдің бәрін қайта іске қосу', 'Fix the range check and rerun all three scenarios'),
          L('Удалить запрос 999 из сценария', 'Сценарийден 999 сұрауын жою', 'Delete the 999 request from the scenario'),
          L('Сразу переписать всё', 'Бәрін бірден қайта жазу', 'Rewrite everything at once'),
        ], 0, L('По одному исправлению за раз и полная перепроверка — так ошибки не прячутся друг за другом.', 'Бір уақытта бір түзету және толық қайта тексеру — сонда қателер бір-бірінің артына жасырынбайды.', 'One fix at a time and a full recheck — that way errors do not hide behind each other.'), 'data'),
        lab({
          id: 'project',
          mode: 'project',
          title: L('Панель мастерской', 'Шеберхана панелі', 'Workshop dashboard'),
          task: L('Стартовый сервер принимает строки, не проверяет диапазон, переключает лампу на каждый повтор и не сообщает возраст. Пройди сценарии A, B, C, найди моменты расхождения, исправь и защити решение данными.', 'Бастапқы сервер жолдарды қабылдайды, ауқымды тексермейді, әр қайталауда шамды ауыстырады және жасты хабарламайды. A, B, C сценарийлерінен өт, ауытқу сәттерін тап, түзет және шешімді деректермен қорға.', 'The starting server accepts strings, skips the range check, toggles the lamp on every repeat and does not report age. Go through scenarios A, B and C, find the divergence moments, fix them and defend the solution with data.'),
          scene: http({ fields: ['set', 'temp', 't', 'age', 'stale', 'lamp', 'error'], duration: 9 }),
          variants: [
            { requests: [PUT(0.8, '35'), PUT(1.6, '35'), PUT(2.4, '"35"'), GET(3.2), PUT(4, '"abc"'), GET(4.8)] },
            { requests: [PUT(0.8, '50'), PUT(1.6, '999'), TOG(2.4, 5), TOG(3.2, 5), GET(4), { t: 4.8, m: 'DELETE', p: '/api/set' }, GET(5.6)] },
            { gaps: [[3, 8]], requests: [GET(2), TOG(2.8, 1), GET(4.4), TOG(5.2, 2), TOG(6, 2), GET(7.4)] },
          ],
          variantLabels: [L('Сценарий A', 'A сценарийі', 'Scenario A'), L('Сценарий B', 'B сценарийі', 'Scenario B'), L('Сценарий C', 'C сценарийі', 'Scenario C')],
          program: prog(sketch({ set: true, toggle: true, stale: false, types: false, range: false, dedupe: false })),
          checks: [metric('replyMatch', { eq: true, fail: MATCH_FAIL }), matchTruth('shownSet', 'set'), matchTruth('lamp', 'lamp'), explainCheck(25)],
          explain: {
            prompt: L('Защита: где в каждом сценарии ответ впервые разошёлся с договором, какое одно изменение закрыло каждое расхождение и что панель показывает при задержке данных?', 'Қорғау: әр сценарийде жауап келісімнен алғаш қай жерде ауытқыды, әр ауытқуды қандай бір өзгеріс жапты және деректер кідіргенде панель не көрсетеді?', 'Defence: where in each scenario did a reply first diverge from the contract, which single change closed each divergence and what does the dashboard show when data is delayed?'),
            rubric: [
              L('Названы моменты расхождения по данным', 'Деректер бойынша ауытқу сәттері аталды', 'Divergence moments are named from the data'),
              L('Объяснены проверки типа и диапазона', 'Түр мен ауқым тексерістері түсіндірілді', 'Type and range checks are explained'),
              L('Объяснена защита от повтора', 'Қайталаудан қорғау түсіндірілді', 'Repeat protection is explained'),
              L('Объяснены возраст и признак устаревания', 'Жас пен ескіру белгісі түсіндірілді', 'Age and the stale flag are explained'),
            ],
          },
          hints: [
            L('A: строка "35" должна дать 400 type, а уставка остаться 35.', 'A: "35" жолы 400 type беруі керек, ал баптау 35 болып қалуы керек.', 'A: the string "35" must give 400 type while the setpoint stays 35.'),
            L('B: 999 — 422 range; повтор №5 — лампа не меняется; DELETE — 405.', 'B: 999 — 422 range; №5 қайталау — шам өзгермейді; DELETE — 405.', 'B: 999 — 422 range; the repeat of #5 leaves the lamp; DELETE — 405.'),
            L('C: после 4,5 с ответ состояния должен содержать "stale":true и возраст.', 'C: 4,5 с-тан кейін күй жауабында "stale":true және жас болуы керек.', 'C: after 4.5 s the state reply must hold "stale":true and the age.'),
          ],
          reference: cfg(sketch({ set: true, toggle: true, stale: true }), { explain: 'В сценарии A расхождение на строке "35": добавил проверку типа, уставка осталась 35. В B на 999 добавил проверку диапазона 422, повтор номера 5 больше не переключает лампу, потому что храню последний id. В C после 4,5 с ответ даёт возраст и stale true.' }),
          wrong: bad(sketch({ set: true, toggle: true, stale: false, types: false, range: false, dedupe: false }), L('Строки, диапазон, повторы и возраст не обработаны.', 'Жолдар, ауқым, қайталаулар және жас өңделмеген.', 'Strings, range, repeats and age are not handled.'), { explain: 'Сервер принимает все команды как есть, потому что панель сама знает, что отправлять, а повторы помогают быть уверенным, что лампа точно переключилась вовремя.' }),
          wrongs: [bad(sketch({ set: true, toggle: true, stale: true, dedupe: false }), L('Всё, кроме повтора: лампа переключается дважды.', 'Қайталаудан басқасының бәрі: шам екі рет ауысады.', 'Everything but repeats: the lamp toggles twice.'), { explain: 'Проверил тип и диапазон уставки, добавил возраст данных и признак устаревания, на каждый запрос переключения лампа меняет своё состояние.' })],
          skill: 'networks',
        }),
      ],
    },
  ],
}
