/** E04 "MQTT and a sensor network" — the mqtt scene (an ESP32 dispatcher node and a workshop broker). */

import { L, type L3, type ModuleSrc, choice, explainCheck, lab, matchTruth, metric, numberQuiz, theory } from '../lib'

// ── The node sketch, one switch per typical mistake ─────────────────────────
export interface O {
  me?: string
  id?: string
  connect?: boolean
  reconnect?: boolean
  /** Subscriptions are repeated after every connect (or only once in setup). */
  resub?: boolean
  will?: boolean
  temp?: string | false
  state?: string | false
  panel?: boolean
  cmd?: boolean
  qos?: 0 | 1
  dedupe?: boolean
  expiry?: boolean
  /** Own state published: on change (retained or not) or every loop. */
  pubState?: 'change' | 'loop' | false
  retain?: boolean
}

export const sketch = (o: O = {}) => {
  const me = o.me ?? 'disp'
  const id = o.id ?? me
  const L: string[] = []
  const subs: string[] = []
  if (o.cmd) subs.push(`    Mqtt.subscribe("ws/${me}/cmd", ${o.qos ?? 1});`)
  if (o.state) subs.push(`    Mqtt.subscribe("${o.state}", 1);`)
  const resub = o.resub ?? true
  L.push('const int VALVE = 4;  // valve output', 'const int PUMP = 5;   // dosing pump', '')
  L.push('long lastTry = 0;')
  if (o.temp) L.push('long lastTemp = 0;')
  if (o.cmd) L.push('int valve = 0;')
  if (o.cmd && (o.dedupe ?? true)) L.push('int lastId = -1;     // id of the last command taken')
  L.push('')
  L.push('void connectBroker() {')
  if (o.will) L.push(`  Mqtt.will("ws/${me}/status", "offline");`)
  L.push(`  if (Mqtt.connect("${id}")) {`)
  if (o.will) L.push(`    Mqtt.publish("ws/${me}/status", "online", 1);`)
  if (resub) L.push(...subs)
  L.push('  }', '}', '')
  if (o.cmd || o.panel) {
    L.push('void onMessage() {', '  String t = Mqtt.topic();', '  String m = Mqtt.payload();')
    if (o.cmd) {
      L.push(`  if (t == "ws/${me}/cmd") {`)
      if (o.dedupe ?? true) L.push('    int id = Mqtt.id();', '    if (id == lastId) return;  // the same packet again', '    lastId = id;')
      if (o.expiry ?? true) L.push('    if (Json.isNumber(m, "exp") && Json.num(m, "exp") <= millis()) return;  // too late')
      L.push('    String d = Json.str(m, "do");')
      L.push('    if (d == "open") {', '      valve = 1;', '      digitalWrite(VALVE, HIGH);', '    } else if (d == "close") {', '      valve = 0;', '      digitalWrite(VALVE, LOW);', '    } else if (d == "dose") {', '      digitalWrite(PUMP, HIGH);', '      delay(50);', '      digitalWrite(PUMP, LOW);', '    }')
      if (o.pubState === 'change') L.push(`    Mqtt.publish("ws/${me}/state", valve == 1 ? "open" : "closed"${o.retain ? ', 1' : ''});`)
      L.push('    return;', '  }')
    }
    if (o.panel) {
      L.push('  // ws/<station>/… → the station name is the second part', '  int a = t.indexOf(\'/\');', '  int b = t.indexOf(\'/\', a + 1);', '  String name = t.substring(a + 1, b);', `  if (name != "${me}") Panel.show(name, m);`)
    }
    L.push('}', '')
  }
  L.push('void setup() {', '  Serial.begin(115200);', '  pinMode(VALVE, OUTPUT);', '  pinMode(PUMP, OUTPUT);')
  if (o.connect ?? true) L.push('  connectBroker();')
  if (!resub) L.push('  if (Mqtt.connected()) {', ...subs.map((x) => '  ' + x.trim()).map((x) => '  ' + x), '  }')
  L.push('}', '', 'void loop() {')
  if (o.reconnect ?? true) L.push('  if (!Mqtt.connected() && millis() - lastTry > 1000) {', '    lastTry = millis();', '    connectBroker();', '  }')
  if (o.cmd || o.panel) L.push('  while (Mqtt.available()) {', '    Mqtt.take();', '    onMessage();', '  }')
  if (o.temp) L.push('  if (millis() - lastTemp >= 1000) {', '    lastTemp = millis();', `    Mqtt.publish("${o.temp}", String(20 + millis() / 1000.0, 1));`, '  }')
  if (o.pubState === 'loop') L.push(`  Mqtt.publish("ws/${me}/state", valve == 1 ? "open" : "closed"${o.retain ? ', 1' : ''});`, '  delay(20);')
  L.push('}', '')
  return L.join('\n')
}

const prog = (start: string) => ({ lang: 'arduino' as const, start })
const cfg = (program: string, more: Record<string, unknown> = {}) => ({ config: { program }, ...more })
const bad = (program: string, why: L3, more: Record<string, unknown> = {}) => ({ config: { program }, why, ...more })
const mq = (extra: Record<string, unknown>) => ({ kind: 'mqtt', ...extra })

const CMD = (t: number, body: string, more: Record<string, unknown> = {}) => ({ t, topic: 'ws/disp/cmd', payload: body, qos: 1, ...more })
const OPEN = '{"do":"open"}'
const CLOSE = '{"do":"close"}'
const DOSE = '{"do":"dose"}'
const exp = (d: string, ms: number) => `{"do":"${d}","exp":${ms}}`
const ST = (t: number, st: string, v: string) => ({ t, topic: `ws/${st}/state`, payload: v, qos: 1, retain: true })
const STATIONS = { 'ws/st1/state': 'open', 'ws/st2/state': 'closed', 'ws/st3/state': 'open' }

const TOPICS = L(
  'Темы мастерской:\n\n| Тема | Кто пишет | Что |\n|---|---|---|\n| ws/<узел>/temp | станция | температура раз в секунду |\n| ws/<узел>/state | станция | open / closed / alarm (сохранённое) |\n| ws/<узел>/status | брокер или узел | online / offline (сохранённое) |\n| ws/<узел>/cmd | диспетчер | {"do":"open"\\|"close"\\|"dose","exp":мс} |\n\nШаблоны подписки: **+** — один уровень (ws/+/state), **#** — всё дальше (ws/#).',
  'Шеберхана тақырыптары:\n\n| Тақырып | Кім жазады | Не |\n|---|---|---|\n| ws/<түйін>/temp | станция | секундына бір рет температура |\n| ws/<түйін>/state | станция | open / closed / alarm (сақталған) |\n| ws/<түйін>/status | брокер немесе түйін | online / offline (сақталған) |\n| ws/<түйін>/cmd | диспетчер | {"do":"open"\\|"close"\\|"dose","exp":мс} |\n\nЖазылу үлгілері: **+** — бір деңгей (ws/+/state), **#** — әрі қарай бәрі (ws/#).',
  'Workshop topics:\n\n| Topic | Who writes | What |\n|---|---|---|\n| ws/<node>/temp | station | temperature once a second |\n| ws/<node>/state | station | open / closed / alarm (retained) |\n| ws/<node>/status | broker or node | online / offline (retained) |\n| ws/<node>/cmd | dispatcher | {"do":"open"\\|"close"\\|"dose","exp":ms} |\n\nSubscription wildcards: **+** — one level (ws/+/state), **#** — everything further (ws/#).',
)

const NODE = { cmd: true }

export const E04: ModuleSrc = {
  code: 'E04',
  family: 'esp32',
  track: 'esp-lab-e04',
  icon: 'Workflow',
  color: 'var(--blk-events)',
  title: L('MQTT и сеть датчиков', 'MQTT және датчиктер желісі', 'MQTT and a sensor network'),
  description: L(
    'Узлы ESP32 обмениваются сообщениями через брокер: зачем брокер, имена тем, подписка с шаблонами, публикация, идентификатор узла, уровень доставки, повтор пакета, сохранённое сообщение, признак отключения, истечение команды и повторная подписка.',
    'ESP32 түйіндері брокер арқылы хабарлама алмасады: брокер не үшін керек, тақырып атаулары, үлгілермен жазылу, жариялау, түйін идентификаторы, жеткізу деңгейі, пакетті қайталау, сақталған хабарлама, ажырау белгісі, команда мерзімінің өтуі және қайта жазылу.',
    'ESP32 nodes exchange messages through a broker: why a broker, topic names, wildcard subscriptions, publishing, the node id, delivery level, a repeated packet, a retained message, a disconnect flag, command expiry and resubscribing.',
  ),
  prerequisites: [],
  after: ['esp-lab-e03'],
  route: L('ESP32: связь и сеть', 'ESP32: байланыс және желі', 'ESP32: links and networks'),
  units: [L('Наблюдаем и строим модель', 'Бақылаймыз және модель құрамыз', 'Observe and model'), L('Собираем и программируем', 'Жинаймыз және бағдарламалаймыз', 'Build and program'), L('Испытываем и защищаем проект', 'Сынаймыз және жобаны қорғаймыз', 'Test and defend the project')],
  sim: 'mqtt: учебный клиент MQTT на ESP32 и брокер мастерской — темы с шаблонами + и #, сохранённые сообщения, QoS 0 (на плохой линии теряется каждое второе) и QoS 1 (доходит, бывает повтор с тем же id), последняя воля, одинаковый идентификатор выбивает соединение, чистая и постоянная сессия с очередью, обрывы брокера; эталон считается по реально доставленному: команды со сроком, однократное применение, состояние каждой станции',
  project: { pass: 'Диспетчер после обрыва показывает состояние трёх станций, отбрасывает просроченную команду, применяет повторённую дозу один раз и сообщает о себе online/offline — на трёх сценариях', catch: 'Диспетчер выполняет старую команду после переподключения и дозирует дважды на повторе' },
  lessons: [
    // 1
    {
      title: L('Зачем брокер', 'Брокер не үшін керек', 'Why a broker'),
      goal: L('Подключить станцию к брокеру, чтобы одна публикация дошла до трёх получателей.', 'Бір жариялау үш алушыға жететіндей станцияны брокерге қосу.', 'Connect a station to the broker so one publication reaches three receivers.'),
      summary: L('Без брокера каждой станции нужно знать каждого получателя. С брокером станция отправляет сообщение один раз в тему, а брокер раздаёт его всем подписчикам. Но сначала станция должна подключиться.', 'Брокерсіз әр станцияға әр алушыны білу керек. Брокермен станция хабарламаны тақырыпқа бір рет жібереді, ал брокер оны барлық жазылушыларға таратады. Бірақ алдымен станция қосылуы керек.', 'Without a broker every station must know every receiver. With a broker the station sends a message once to a topic, and the broker hands it to all subscribers. But first the station must connect.'),
      minutes: 10,
      practice: 15,
      skills: ['networks'],
      steps: [
        theory('topics', L('Темы мастерской', 'Шеберхана тақырыптары', 'Workshop topics'), TOPICS),
        lab({
          id: 'broker',
          mode: 'experiment',
          title: L('Три получателя', 'Үш алушы', 'Three receivers'),
          task: L('Станция st1 публикует температуру раз в секунду. Её ждут панель, журнал и телефон, но ничего не приходит. Найди, чего не хватает.', 'st1 станциясы температураны секундына бір рет жариялайды. Оны панель, журнал және телефон күтеді, бірақ ештеңе келмейді. Не жетіспейтінін тап.', 'Station st1 publishes the temperature once a second. The dashboard, the log and a phone wait for it, but nothing arrives. Find what is missing.'),
          scene: mq({ me: 'st1', watchers: ['ws/st1/temp', 'ws/+/temp', 'ws/#'], duration: 6 }),
          program: prog(sketch({ me: 'st1', temp: 'ws/st1/temp', connect: false, reconnect: false })),
          predict: { label: L('Сколько сообщений получат три подписчика вместе за 6 с, если станция подключена?', 'Станция қосулы болса, үш жазылушы 6 с ішінде барлығы неше хабарлама алады?', 'How many messages will the three subscribers get together in 6 s if the station is connected?'), unit: '', compare: 'delivered' },
          checks: [metric('publishes', { min: 4, fail: L('Станция ничего не опубликовала.', 'Станция ештеңе жарияламады.', 'The station published nothing.') }), metric('delivered', { min: 12 })],
          hints: [
            L('Mqtt.publish возвращает 0: связи с брокером нет.', 'Mqtt.publish 0 қайтарады: брокермен байланыс жоқ.', 'Mqtt.publish returns 0: there is no link to the broker.'),
            L('В setup() нужно подключиться, в loop() — переподключаться.', 'setup()-та қосылу, loop()-та қайта қосылу керек.', 'Connect in setup() and reconnect in loop().'),
            L('connectBroker(); в setup() и проверка Mqtt.connected() в loop().', 'setup()-та connectBroker(); және loop()-та Mqtt.connected() тексерісі.', 'connectBroker(); in setup() and a Mqtt.connected() check in loop().'),
          ],
          reference: cfg(sketch({ me: 'st1', temp: 'ws/st1/temp' })),
          wrong: bad(sketch({ me: 'st1', temp: 'ws/st1/temp', connect: false, reconnect: false }), L('Станция не подключается к брокеру.', 'Станция брокерге қосылмайды.', 'The station does not connect to the broker.')),
          skill: 'networks',
        }),
        numberQuiz('links', L('Шесть устройств, каждое говорит с каждым напрямую. Сколько связей? (С брокером — 6.)', 'Алты құрылғы, әрқайсысы әрқайсысымен тікелей сөйлеседі. Неше байланыс? (Брокермен — 6.)', 'Six devices, each talks to each directly. How many links? (With a broker — 6.)'), 15, 0, undefined, L('6 · 5 / 2 = 15; с брокером каждое устройство держит одну связь.', '6 · 5 / 2 = 15; брокермен әр құрылғы бір байланыс ұстайды.', '6 · 5 / 2 = 15; with a broker each device keeps one link.'), 'networks'),
      ],
    },
    // 2
    {
      title: L('Имена тем', 'Тақырып атаулары', 'Topic names'),
      goal: L('Найти, почему подписчики не получают температуру, и согласовать имя темы.', 'Жазылушылар неге температура алмайтынын тауып, тақырып атауын келістіру.', 'Find why subscribers do not get the temperature and agree on the topic name.'),
      summary: L('Тема — строка из уровней через «/». Брокер сравнивает её посимвольно и с учётом регистра: ws/st1/Temp, ws/st1/temp/ и /ws/st1/temp — три разные темы, и ни одна не равна ws/st1/temp.', 'Тақырып — «/» арқылы деңгейлерден тұратын жол. Брокер оны таңбалап және регистрді ескеріп салыстырады: ws/st1/Temp, ws/st1/temp/ және /ws/st1/temp — үш түрлі тақырып, ешқайсысы ws/st1/temp-ке тең емес.', 'A topic is a string of levels separated by “/”. The broker compares it character by character and case-sensitively: ws/st1/Temp, ws/st1/temp/ and /ws/st1/temp are three different topics, none equal to ws/st1/temp.'),
      minutes: 10,
      practice: 15,
      skills: ['networks', 'data'],
      steps: [
        lab({
          id: 'names',
          title: L('Одна буква', 'Бір әріп', 'One letter'),
          task: L('Станция публикует, подписчики подписаны на ws/st1/temp и ws/+/temp, но получают 0. Исправь имя темы в скетче.', 'Станция жариялайды, жазылушылар ws/st1/temp және ws/+/temp-ке жазылған, бірақ 0 алады. Скетчтегі тақырып атауын түзет.', 'The station publishes; subscribers are on ws/st1/temp and ws/+/temp but get 0. Fix the topic name in the sketch.'),
          scene: mq({ me: 'st1', watchers: ['ws/st1/temp', 'ws/+/temp'], duration: 6 }),
          program: prog(sketch({ me: 'st1', temp: 'ws/st1/Temp' })),
          predict: { label: L('Сколько сообщений получат подписчики со стартовым скетчем?', 'Бастапқы скетчпен жазылушылар неше хабарлама алады?', 'How many messages will subscribers get with the starting sketch?'), unit: '', compare: 'delivered' },
          checks: [metric('delivered', { min: 8, fail: L('Подписчики не получают сообщения.', 'Жазылушылар хабарлама алмайды.', 'Subscribers get no messages.') })],
          hints: [
            L('Сравни буквы темы публикации и подписки.', 'Жариялау мен жазылу тақырыптарының әріптерін салыстыр.', 'Compare the letters of the publish and subscribe topics.'),
            L('Регистр важен: T ≠ t.', 'Регистр маңызды: T ≠ t.', 'Case matters: T ≠ t.'),
            L('"ws/st1/temp" — без слэшей в начале и в конце.', '"ws/st1/temp" — басында және соңында слэшсіз.', '"ws/st1/temp" — no slashes at the start or end.'),
          ],
          reference: cfg(sketch({ me: 'st1', temp: 'ws/st1/temp' })),
          wrong: bad(sketch({ me: 'st1', temp: 'ws/st1/Temp' }), L('Temp с большой буквы — другая тема.', 'Бас әріппен Temp — басқа тақырып.', 'Temp with a capital letter is another topic.')),
          wrongs: [bad(sketch({ me: 'st1', temp: 'ws/st1/temp/' }), L('Слэш в конце добавляет пустой уровень.', 'Соңындағы слэш бос деңгей қосады.', 'A trailing slash adds an empty level.')), bad(sketch({ me: 'st1', temp: '/ws/st1/temp' }), L('Слэш в начале добавляет пустой уровень.', 'Басындағы слэш бос деңгей қосады.', 'A leading slash adds an empty level.'))],
          skill: 'networks',
        }),
        numberQuiz('levels', L('Сколько уровней в теме ws/st1/temp?', 'ws/st1/temp тақырыбында неше деңгей?', 'How many levels does the topic ws/st1/temp have?'), 3, 0, undefined, L('ws, st1, temp — три.', 'ws, st1, temp — үшеу.', 'ws, st1, temp — three.'), 'data'),
        choice('scheme', L('Какая схема имён удобнее для мастерской?', 'Шеберхана үшін қандай атау сұлбасы ыңғайлы?', 'Which naming scheme suits the workshop best?'), [
          L('место/узел/величина: ws/st1/temp', 'орын/түйін/шама: ws/st1/temp', 'place/node/quantity: ws/st1/temp'),
          L('случайные имена: abc123', 'кездейсоқ атаулар: abc123', 'random names: abc123'),
          L('всё в одну тему: data', 'бәрі бір тақырыпта: data', 'everything in one topic: data'),
        ], 0, L('Иерархия позволяет подписываться шаблонами: ws/+/temp — все температуры.', 'Иерархия үлгілермен жазылуға мүмкіндік береді: ws/+/temp — барлық температуралар.', 'A hierarchy allows wildcard subscriptions: ws/+/temp — all temperatures.'), 'networks'),
      ],
    },
    // 3
    {
      title: L('Подписка', 'Жазылу', 'Subscribing'),
      goal: L('Подписать диспетчер на состояния всех станций одним шаблоном, не захватив лишние темы.', 'Артық тақырыптарды алмай, диспетчерді бір үлгімен барлық станциялардың күйіне жазу.', 'Subscribe the dispatcher to the states of all stations with one wildcard without catching extra topics.'),
      summary: L('Шаблон + заменяет ровно один уровень: ws/+/state — состояния всех станций. Шаблон # берёт всё, включая температуры, и тогда на панели вместо состояния появляется число.', '+ үлгісі дәл бір деңгейді алмастырады: ws/+/state — барлық станциялардың күйі. # үлгісі температураларды қоса бәрін алады, сонда панельде күйдің орнына сан шығады.', 'The + wildcard replaces exactly one level: ws/+/state — the states of all stations. The # wildcard takes everything, temperatures included, and the dashboard then shows a number instead of a state.'),
      minutes: 11,
      practice: 15,
      skills: ['networks'],
      steps: [
        lab({
          id: 'subscribe',
          title: L('Одна станция из трёх', 'Үш станцияның біреуі', 'One station of three'),
          task: L('Панель диспетчера показывает только st1. Подпишись так, чтобы видеть все три станции и ничего лишнего.', 'Диспетчер панелі тек st1-ді көрсетеді. Үш станцияны да көретіндей және артығы жоқ етіп жазыл.', 'The dispatcher panel shows only st1. Subscribe so you see all three stations and nothing extra.'),
          scene: mq({ stations: ['st1', 'st2', 'st3'], retained: STATIONS, msgs: [{ t: 1, topic: 'ws/st1/temp', payload: '21.5' }, ST(3, 'st2', 'alarm'), { t: 3.5, topic: 'ws/st3/temp', payload: '24.0' }], duration: 5 }),
          program: prog(sketch({ panel: true, state: 'ws/st1/state' })),
          predict: { label: L('Сколько станций покажет панель со стартовой подпиской?', 'Бастапқы жазылумен панель неше станция көрсетеді?', 'How many stations will the panel show with the starting subscription?'), unit: '', compare: 'shownRight' },
          checks: [matchTruth('shownRight', 'stations', { fail: L('Панель показывает не все станции.', 'Панель барлық станцияны көрсетпейді.', 'The panel does not show every station.') }), metric('shownWrong', { eq: 0, fail: L('На панели неверные значения.', 'Панельде қате мәндер.', 'The panel shows wrong values.') })],
          hints: [
            L('Подписка ws/st1/state ловит только одну станцию.', 'ws/st1/state жазылуы тек бір станцияны ұстайды.', 'The ws/st1/state subscription catches one station only.'),
            L('Нужен шаблон на месте имени станции.', 'Станция атауының орнында үлгі керек.', 'You need a wildcard in place of the station name.'),
            L('Mqtt.subscribe("ws/+/state", 1);', 'Mqtt.subscribe("ws/+/state", 1);', 'Mqtt.subscribe("ws/+/state", 1);'),
          ],
          reference: cfg(sketch({ panel: true, state: 'ws/+/state' })),
          wrong: bad(sketch({ panel: true, state: 'ws/st1/state' }), L('Подписка на одну станцию.', 'Бір станцияға жазылу.', 'A subscription to one station.')),
          wrongs: [bad(sketch({ panel: true, state: 'ws/#' }), L('# захватывает температуры: на панели числа вместо состояний.', '# температураларды алады: панельде күйлердің орнына сандар.', '# catches temperatures: numbers instead of states on the panel.'))],
          skill: 'networks',
        }),
        choice('plus', L('Какие темы поймает фильтр ws/+/state?', 'ws/+/state сүзгісі қандай тақырыптарды ұстайды?', 'Which topics does the filter ws/+/state catch?'), [
          L('ws/st1/state и ws/st9/state', 'ws/st1/state және ws/st9/state', 'ws/st1/state and ws/st9/state'),
          L('ws/st1/temp', 'ws/st1/temp', 'ws/st1/temp'),
          L('ws/a/b/state', 'ws/a/b/state', 'ws/a/b/state'),
        ], 0, L('+ — ровно один уровень; ws/a/b/state имеет на уровень больше.', '+ — дәл бір деңгей; ws/a/b/state-те бір деңгей артық.', '+ is exactly one level; ws/a/b/state has one level more.'), 'networks'),
        numberQuiz('hash-n', L('Темы: ws/st1/state, ws/st1/temp, ws/st2/state, ws/st2/temp, ws/st3/state. Сколько поймает ws/#?', 'Тақырыптар: ws/st1/state, ws/st1/temp, ws/st2/state, ws/st2/temp, ws/st3/state. ws/# нешеуін ұстайды?', 'Topics: ws/st1/state, ws/st1/temp, ws/st2/state, ws/st2/temp, ws/st3/state. How many does ws/# catch?'), 5, 0, undefined, L('# берёт всё под ws/ — все пять, а ws/+/state — только три.', '# ws/ астындағының бәрін алады — бесеуін, ал ws/+/state — тек үшеуін.', '# takes everything under ws/ — all five, while ws/+/state takes three.'), 'networks'),
      ],
    },
    // 4
    {
      title: L('Публикация', 'Жариялау', 'Publishing'),
      goal: L('Публиковать состояние клапана только при изменении, а не в каждом цикле.', 'Клапан күйін әр циклда емес, тек өзгергенде жариялау.', 'Publish the valve state only when it changes, not on every loop.'),
      summary: L('Каждая публикация занимает сеть и брокер. Состояние меняется редко — его публикуют в момент изменения. Публикация в каждом проходе loop() — сотни одинаковых сообщений в минуту.', 'Әр жариялау желі мен брокерді алады. Күй сирек өзгереді — оны өзгеру сәтінде жариялайды. loop()-тың әр өтуіндегі жариялау — минутына жүздеген бірдей хабарлама.', 'Every publication occupies the network and the broker. A state changes rarely — publish it at the moment of change. Publishing on every pass of loop() means hundreds of identical messages a minute.'),
      minutes: 11,
      practice: 15,
      skills: ['networks', 'data'],
      steps: [
        lab({
          id: 'publish',
          title: L('Поток одинаковых сообщений', 'Бірдей хабарламалар ағыны', 'A flood of identical messages'),
          task: L('Клапан меняется три раза за 6 с, а узел публикует сотни сообщений. Сделай публикацию по изменению.', 'Клапан 6 с ішінде үш рет өзгереді, ал түйін жүздеген хабарлама жариялайды. Өзгеріс бойынша жариялауды жаса.', 'The valve changes three times in 6 s, but the node publishes hundreds of messages. Make publishing happen on change.'),
          scene: mq({ msgs: [CMD(1, OPEN), CMD(3, CLOSE), CMD(5, OPEN)], duration: 6 }),
          program: prog(sketch({ ...NODE, pubState: 'loop' })),
          predict: { label: L('Сколько публикаций сделает стартовый скетч за 6 с?', 'Бастапқы скетч 6 с ішінде неше жариялау жасайды?', 'How many publications will the starting sketch make in 6 s?'), unit: '', compare: 'publishes' },
          checks: [metric('publishes', { min: 3, max: 6, fail: L('Публикаций слишком много или нет вовсе.', 'Жариялау тым көп немесе мүлде жоқ.', 'Too many publications or none at all.') }), matchTruth('valve', 'valve')],
          hints: [
            L('Публикация стоит в loop() и выполняется каждые 20 мс.', 'Жариялау loop()-та тұр және әр 20 мс сайын орындалады.', 'The publication sits in loop() and runs every 20 ms.'),
            L('Перенеси её туда, где клапан меняется.', 'Оны клапан өзгеретін жерге көшір.', 'Move it to where the valve changes.'),
            L('В конце обработки команды: Mqtt.publish("ws/disp/state", …);', 'Команданы өңдеудің соңында: Mqtt.publish("ws/disp/state", …);', 'At the end of command handling: Mqtt.publish("ws/disp/state", …);'),
          ],
          reference: cfg(sketch({ ...NODE, pubState: 'change' })),
          wrong: bad(sketch({ ...NODE, pubState: 'loop' }), L('Публикация в каждом цикле.', 'Әр циклда жариялау.', 'A publication on every loop.')),
          wrongs: [bad(sketch({ ...NODE }), L('Состояние вообще не публикуется.', 'Күй мүлде жарияланбайды.', 'The state is not published at all.'))],
          skill: 'networks',
        }),
        numberQuiz('flood', L('Публикация каждые 20 мс. Сколько сообщений за минуту?', 'Әр 20 мс сайын жариялау. Минутына неше хабарлама?', 'A publication every 20 ms. How many messages a minute?'), 3000, 0, undefined, L('60 000 / 20 = 3000 — а изменений было три.', '60 000 / 20 = 3000 — ал өзгерістер үшеу еді.', '60,000 / 20 = 3000 — while there were three changes.'), 'data'),
        choice('payload', L('Что публиковать в ws/disp/state?', 'ws/disp/state-ке не жариялау керек?', 'What to publish to ws/disp/state?'), [
          L('Текущее состояние: open или closed', 'Ағымдағы күй: open немесе closed', 'The current state: open or closed'),
          L('Слово «changed»', '«changed» сөзі', 'The word “changed”'),
          L('Номер цикла loop', 'loop цикл нөмірі', 'The loop count'),
        ], 0, L('Состояние самодостаточно: получатель понимает его без истории.', 'Күй өзіне жеткілікті: алушы оны тарихсыз түсінеді.', 'A state is self-contained: a receiver understands it without history.'), 'data'),
      ],
    },
    // 5
    {
      title: L('Идентификатор узла', 'Түйін идентификаторы', 'The node id'),
      goal: L('Дать узлу уникальный идентификатор клиента, чтобы брокер перестал его выбивать.', 'Брокер оны шығарып тастамайтындай түйінге бірегей клиент идентификаторын беру.', 'Give the node a unique client id so the broker stops kicking it out.'),
      summary: L('Брокер различает клиентов по идентификатору. Если второй клиент подключается с тем же id, брокер закрывает старое соединение. Два узла с id «esp32» выбивают друг друга по кругу.', 'Брокер клиенттерді идентификатор бойынша ажыратады. Екінші клиент сол id-мен қосылса, брокер ескі байланысты жабады. id-і «esp32» екі түйін бір-бірін шеңбер бойымен шығарады.', 'The broker tells clients apart by id. If a second client connects with the same id, the broker closes the old connection. Two nodes with the id “esp32” kick each other out in turn.'),
      minutes: 10,
      practice: 15,
      skills: ['networks'],
      steps: [
        lab({
          id: 'clientid',
          title: L('Узел-близнец', 'Егіз түйін', 'A twin node'),
          task: L('В мастерской уже работает узел с id «esp32». Наш диспетчер подключается с тем же id и постоянно теряет связь. Исправь идентификатор.', 'Шеберханада id-і «esp32» түйін жұмыс істеп тұр. Біздің диспетчер сол id-мен қосылып, байланысты үнемі жоғалтады. Идентификаторды түзет.', 'A node with the id “esp32” already works in the workshop. Our dispatcher connects with the same id and keeps losing the link. Fix the id.'),
          scene: mq({ others: ['esp32'], msgs: [CMD(2, OPEN), CMD(4, DOSE)], duration: 6 }),
          program: prog(sketch({ ...NODE, id: 'esp32' })),
          predict: { label: L('Сколько раз брокер выбьет узел за 6 с?', 'Брокер 6 с ішінде түйінді неше рет шығарады?', 'How many times will the broker kick the node out in 6 s?'), unit: '', compare: 'kicks' },
          checks: [metric('kicks', { eq: 0, fail: L('Брокер выбивает узел: id занят.', 'Брокер түйінді шығарады: id бос емес.', 'The broker kicks the node: the id is taken.') }), metric('connected', { eq: true })],
          hints: [
            L('Связь рвётся через каждые 1,5 с — это не обрыв сети.', 'Байланыс әр 1,5 с сайын үзіледі — бұл желі үзілісі емес.', 'The link drops every 1.5 s — that is not a network outage.'),
            L('Id должен быть уникальным в мастерской.', 'Id шеберханада бірегей болуы керек.', 'The id must be unique in the workshop.'),
            L('Mqtt.connect("disp")', 'Mqtt.connect("disp")', 'Mqtt.connect("disp")'),
          ],
          reference: cfg(sketch({ ...NODE })),
          wrong: bad(sketch({ ...NODE, id: 'esp32' }), L('Id совпадает с другим узлом.', 'Id басқа түйінмен сәйкес келеді.', 'The id matches another node.')),
          alt: [cfg(sketch({ ...NODE, id: 'disp-01' }))],
          skill: 'networks',
        }),
        choice('id-source', L('Откуда надёжно взять уникальный id для сотни одинаковых плат?', 'Жүз бірдей плата үшін бірегей id-ді қайдан сенімді алуға болады?', 'Where to reliably get a unique id for a hundred identical boards?'), [
          L('Из MAC-адреса чипа: он у каждой платы свой', 'Чиптің MAC мекенжайынан: ол әр платада өзінше', 'From the chip’s MAC address: each board has its own'),
          L('Всем дать «esp32»', 'Бәріне «esp32» беру', 'Give everyone “esp32”'),
          L('Случайное число при каждом включении', 'Әр қосқанда кездейсоқ сан', 'A random number at every power-on'),
        ], 0, L('Случайный id меняется после перезагрузки — постоянная сессия теряется.', 'Кездейсоқ id қайта жүктегеннен кейін өзгереді — тұрақты сессия жоғалады.', 'A random id changes after a reboot — the persistent session is lost.'), 'networks'),
        numberQuiz('kicks-min', L('Выбивание каждые 1,5 с. Сколько раз за минуту?', 'Әр 1,5 с сайын шығару. Минутына неше рет?', 'A kick every 1.5 s. How many times a minute?'), 40, 0, undefined, L('60 / 1,5 = 40 обрывов — узел почти не работает.', '60 / 1,5 = 40 үзіліс — түйін іс жүзінде жұмыс істемейді.', '60 / 1.5 = 40 drops — the node barely works.'), 'networks'),
      ],
    },
    // 6
    {
      title: L('Уровень доставки', 'Жеткізу деңгейі', 'Delivery level'),
      goal: L('Подписаться на команды с QoS 1, чтобы на плохой линии не терялись дозы.', 'Нашар желіде дозалар жоғалмайтындай командаларға QoS 1-мен жазылу.', 'Subscribe to commands with QoS 1 so doses are not lost on a poor link.'),
      summary: L('QoS 0 — «отправил и забыл»: на плохой линии сообщение может пропасть. QoS 1 — брокер повторяет, пока узел не подтвердит получение. Уровень доставки — минимум из уровня публикации и подписки.', 'QoS 0 — «жібердім де ұмыттым»: нашар желіде хабарлама жоғалуы мүмкін. QoS 1 — түйін алғанын растағанша брокер қайталайды. Жеткізу деңгейі — жариялау мен жазылу деңгейлерінің минимумы.', 'QoS 0 is “fire and forget”: on a poor link a message can vanish. QoS 1 means the broker repeats until the node confirms receipt. The delivery level is the minimum of the publish and subscribe levels.'),
      minutes: 11,
      practice: 15,
      skills: ['networks'],
      steps: [
        lab({
          id: 'qos',
          title: L('Половина доз', 'Дозалардың жартысы', 'Half the doses'),
          task: L('Диспетчер отправил 4 дозы с QoS 1, а насос сработал 2 раза: линия плохая. Измени уровень подписки.', 'Диспетчер QoS 1-мен 4 доза жіберді, ал сорғы 2 рет іске қосылды: желі нашар. Жазылу деңгейін өзгерт.', 'The dispatcher sent 4 doses with QoS 1, but the pump ran 2 times: the link is poor. Change the subscription level.'),
          scene: mq({ lossy: true, msgs: [CMD(1, DOSE), CMD(2, DOSE), CMD(3, DOSE), CMD(4, DOSE)], duration: 5 }),
          program: prog(sketch({ ...NODE, qos: 0 })),
          predict: { label: L('Сколько доз выдаст насос со стартовой подпиской?', 'Бастапқы жазылумен сорғы неше доза береді?', 'How many doses will the pump give with the starting subscription?'), unit: '', compare: 'pulses' },
          checks: [matchTruth('pulses', 'sentDoses', { fail: L('Часть доз потеряна.', 'Дозалардың бір бөлігі жоғалды.', 'Some doses were lost.') })],
          hints: [
            L('Команды отправлены с QoS 1, но подписка — с QoS 0.', 'Командалар QoS 1-мен жіберілді, бірақ жазылу — QoS 0-мен.', 'Commands were sent with QoS 1, but the subscription is QoS 0.'),
            L('Доставка идёт на меньшем из двух уровней.', 'Жеткізу екі деңгейдің кішісінде жүреді.', 'Delivery uses the smaller of the two levels.'),
            L('Mqtt.subscribe("ws/disp/cmd", 1);', 'Mqtt.subscribe("ws/disp/cmd", 1);', 'Mqtt.subscribe("ws/disp/cmd", 1);'),
          ],
          reference: cfg(sketch({ ...NODE, qos: 1 })),
          wrong: bad(sketch({ ...NODE, qos: 0 }), L('QoS 0: на плохой линии дозы теряются.', 'QoS 0: нашар желіде дозалар жоғалады.', 'QoS 0: doses get lost on a poor link.')),
          skill: 'networks',
        }),
        choice('qos-temp', L('Температура приходит каждую секунду. Какой QoS ей подходит?', 'Температура әр секунд сайын келеді. Оған қай QoS сәйкес?', 'Temperature arrives every second. Which QoS suits it?'), [
          L('QoS 0: пропуск одного значения не страшен, следующее придёт через секунду', 'QoS 0: бір мәнді өткізу қорқынышты емес, келесісі секундтан кейін келеді', 'QoS 0: missing one value is fine, the next arrives in a second'),
          L('Только QoS 1', 'Тек QoS 1', 'Only QoS 1'),
          L('QoS не важен никогда', 'QoS ешқашан маңызды емес', 'QoS never matters'),
        ], 0, L('Команды, которые нельзя потерять, — QoS 1; частые измерения — QoS 0.', 'Жоғалтуға болмайтын командалар — QoS 1; жиі өлшеулер — QoS 0.', 'Commands that must not be lost — QoS 1; frequent measurements — QoS 0.'), 'networks'),
        numberQuiz('min-qos', L('Публикация с QoS 1, подписка с QoS 0. С каким уровнем дойдёт сообщение?', 'Жариялау QoS 1-мен, жазылу QoS 0-мен. Хабарлама қай деңгейде жетеді?', 'Published with QoS 1, subscribed with QoS 0. At what level does the message arrive?'), 0, 0, undefined, L('Минимум из двух: 0.', 'Екеуінің минимумы: 0.', 'The minimum of the two: 0.'), 'networks'),
      ],
    },
    // 7
    {
      title: L('Повтор пакета', 'Пакетті қайталау', 'A repeated packet'),
      goal: L('Выдавать одну дозу на одну команду, даже если QoS 1 доставил её дважды.', 'QoS 1 оны екі рет жеткізсе де, бір командаға бір доза беру.', 'Give one dose per command even if QoS 1 delivered it twice.'),
      summary: L('QoS 1 гарантирует «хотя бы один раз»: если подтверждение потерялось, брокер пришлёт тот же пакет с тем же id снова. Узел запоминает id последней команды и повтор не выполняет.', 'QoS 1 «кемінде бір рет» кепілдік береді: растау жоғалса, брокер сол id-мен сол пакетті қайта жібереді. Түйін соңғы команданың id-ін есте сақтайды және қайталауды орындамайды.', 'QoS 1 guarantees “at least once”: if the acknowledgement is lost, the broker sends the same packet with the same id again. The node remembers the id of the last command and does not run the repeat.'),
      minutes: 11,
      practice: 15,
      skills: ['networks', 'conditions'],
      steps: [
        lab({
          id: 'dup',
          title: L('Двойная доза', 'Қос доза', 'A double dose'),
          task: L('Три команды «доза», две из них приходят повторно. Насос сработал 5 раз. Сделай, чтобы повтор не выполнялся.', 'Үш «доза» командасы, екеуі қайталап келеді. Сорғы 5 рет іске қосылды. Қайталау орындалмайтындай жаса.', 'Three “dose” commands, two of them arrive again. The pump ran 5 times. Make repeats not run.'),
          scene: mq({ msgs: [CMD(1, DOSE, { dup: true }), CMD(2.5, DOSE), CMD(3.5, DOSE, { dup: true })], duration: 5 }),
          program: prog(sketch({ ...NODE, dedupe: false })),
          predict: { label: L('Сколько доз выдаст стартовый скетч?', 'Бастапқы скетч неше доза береді?', 'How many doses will the starting sketch give?'), unit: '', compare: 'pulses' },
          checks: [matchTruth('pulses', 'pulses', { fail: L('Повтор пакета выполнен второй раз.', 'Пакет қайталауы екінші рет орындалды.', 'A repeated packet ran a second time.') })],
          hints: [
            L('У повтора тот же Mqtt.id(), что у оригинала.', 'Қайталаудың Mqtt.id()-і түпнұсқамен бірдей.', 'A repeat has the same Mqtt.id() as the original.'),
            L('Храни id последней взятой команды.', 'Соңғы алынған команданың id-ін сақта.', 'Store the id of the last command taken.'),
            L('int id = Mqtt.id(); if (id == lastId) return; lastId = id;', 'int id = Mqtt.id(); if (id == lastId) return; lastId = id;', 'int id = Mqtt.id(); if (id == lastId) return; lastId = id;'),
          ],
          reference: cfg(sketch({ ...NODE })),
          wrong: bad(sketch({ ...NODE, dedupe: false }), L('Каждый повтор даёт ещё одну дозу.', 'Әр қайталау тағы бір доза береді.', 'Every repeat gives another dose.')),
          skill: 'conditions',
        }),
        choice('idempotent', L('Какая команда безопасна при повторе и без проверки id?', 'Қай команда id тексерусіз қайталанғанда да қауіпсіз?', 'Which command is safe on repeat even without an id check?'), [
          L('«открыть клапан» — второе открытие ничего не меняет', '«клапанды ашу» — екінші ашу ештеңені өзгертпейді', '“open the valve” — a second opening changes nothing'),
          L('«выдать дозу»', '«доза беру»', '“give a dose”'),
          L('«прибавить 10 к счётчику»', '«санағышқа 10 қосу»', '“add 10 to the counter”'),
        ], 0, L('Команды-состояния повторяемы; команды-события требуют защиты от повтора.', 'Күй-командалар қайталанады; оқиға-командалар қайталаудан қорғауды қажет етеді.', 'State commands are repeatable; event commands need repeat protection.'), 'networks'),
        numberQuiz('dup-n', L('Пять доз, у трёх по одному повтору. Сколько пакетов придёт с QoS 1?', 'Бес доза, үшеуінде бір-бір қайталау. QoS 1-мен неше пакет келеді?', 'Five doses, three have one repeat each. How many packets arrive with QoS 1?'), 8, 0, undefined, L('5 + 3 = 8 пакетов, а доз должно быть 5.', '5 + 3 = 8 пакет, ал доза 5 болуы керек.', '5 + 3 = 8 packets, but there must be 5 doses.'), 'networks'),
      ],
    },
    // 8
    {
      title: L('Сохранённое сообщение', 'Сақталған хабарлама', 'A retained message'),
      goal: L('Публиковать состояние с флагом retain, чтобы подписчик, пришедший позже, сразу его увидел.', 'Кейін келген жазылушы оны бірден көретіндей күйді retain белгісімен жариялау.', 'Publish the state with the retain flag so a subscriber who arrives later sees it at once.'),
      summary: L('Обычное сообщение получают только те, кто подписан в момент публикации. Сохранённое (retain) брокер держит и отдаёт каждому новому подписчику сразу — так телефон, открытый позже, видит текущее состояние.', 'Қарапайым хабарламаны тек жариялау сәтінде жазылғандар алады. Сақталғанды (retain) брокер ұстап, әр жаңа жазылушыға бірден береді — сонда кейін ашылған телефон ағымдағы күйді көреді.', 'A normal message reaches only those subscribed at publish time. A retained one is kept by the broker and handed to each new subscriber at once — so a phone opened later sees the current state.'),
      minutes: 11,
      practice: 15,
      skills: ['networks', 'data'],
      steps: [
        lab({
          id: 'retain',
          title: L('Телефон открыли позже', 'Телефон кейін ашылды', 'The phone was opened later'),
          task: L('Телефон подписывается на ws/+/state на 5,5 с и видит st1 и st2, но не диспетчер. Сделай состояние диспетчера сохранённым.', 'Телефон 5,5 с-та ws/+/state-ке жазылады және st1 мен st2-ні көреді, бірақ диспетчерді емес. Диспетчер күйін сақталған ет.', 'The phone subscribes to ws/+/state at 5.5 s and sees st1 and st2, but not the dispatcher. Make the dispatcher state retained.'),
          scene: mq({ retained: { 'ws/st1/state': 'open', 'ws/st2/state': 'closed' }, msgs: [CMD(1, OPEN), CMD(3, CLOSE), CMD(4, OPEN)], late: [5.5, 'ws/+/state'], duration: 6 }),
          program: prog(sketch({ ...NODE, pubState: 'change' })),
          predict: { label: L('Сколько состояний увидит телефон со стартовым скетчем?', 'Бастапқы скетчпен телефон неше күйді көреді?', 'How many states will the phone see with the starting sketch?'), unit: '', compare: 'lateGot' },
          checks: [metric('meRetained', { eq: true, fail: L('Состояние диспетчера не сохранено у брокера.', 'Диспетчер күйі брокерде сақталмаған.', 'The dispatcher state is not retained at the broker.') }), metric('lateGot', { min: 3 })],
          hints: [
            L('Публикация есть, но без флага retain.', 'Жариялау бар, бірақ retain белгісіз.', 'There is a publication, but without the retain flag.'),
            L('Третий аргумент publish — retain.', 'publish-тің үшінші аргументі — retain.', 'The third argument of publish is retain.'),
            L('Mqtt.publish("ws/disp/state", …, 1);', 'Mqtt.publish("ws/disp/state", …, 1);', 'Mqtt.publish("ws/disp/state", …, 1);'),
          ],
          reference: cfg(sketch({ ...NODE, pubState: 'change', retain: true })),
          wrong: bad(sketch({ ...NODE, pubState: 'change' }), L('Без retain поздний подписчик ничего не узнает.', 'retain-сіз кеш жазылушы ештеңе білмейді.', 'Without retain a late subscriber learns nothing.')),
          skill: 'networks',
        }),
        choice('retain-cmd', L('Можно ли публиковать команду «выдать дозу» с retain?', '«Доза беру» командасын retain-мен жариялауға бола ма?', 'May the command “give a dose” be published with retain?'), [
          L('Нет: каждый новый подписчик получит её снова и выполнит', 'Жоқ: әр жаңа жазылушы оны қайта алып, орындайды', 'No: each new subscriber will get it again and run it'),
          L('Да, так надёжнее', 'Иә, бұл сенімдірек', 'Yes, it is more reliable'),
          L('Да, retain отменяет команду', 'Иә, retain команданы болдырмайды', 'Yes, retain cancels the command'),
        ], 0, L('Retain — для состояний, а не для событий и команд.', 'Retain — күйлер үшін, оқиғалар мен командалар үшін емес.', 'Retain is for states, not for events and commands.'), 'networks'),
        numberQuiz('late-n', L('У брокера сохранены st1, st2, st3 и disp. Сколько сообщений получит новый подписчик ws/+/state сразу?', 'Брокерде st1, st2, st3 және disp сақталған. Жаңа ws/+/state жазылушысы бірден неше хабарлама алады?', 'The broker retains st1, st2, st3 and disp. How many messages does a new ws/+/state subscriber get at once?'), 4, 0, undefined, L('По одному сохранённому на каждую тему: 4.', 'Әр тақырыпқа бір сақталған: 4.', 'One retained message per topic: 4.'), 'networks'),
      ],
    },
    // 9
    {
      title: L('Признак отключения', 'Ажырау белгісі', 'A disconnect flag'),
      goal: L('Настроить «последнюю волю», чтобы при обрыве брокер сам объявил узел offline, а после возвращения — online.', 'Үзіліс кезінде брокер түйінді өзі offline деп жариялайтындай, ал оралғаннан кейін — online болатындай «соңғы ерікті» баптау.', 'Set the “last will” so that on a drop the broker itself announces the node offline, and online after it returns.'),
      summary: L('Пропавший узел не может сообщить, что пропал. Поэтому при подключении он оставляет брокеру «последнюю волю» — сохранённое сообщение offline. Брокер публикует его сам, когда связь рвётся. После возвращения узел публикует online.', 'Жоғалған түйін жоғалғанын хабарлай алмайды. Сондықтан қосылғанда ол брокерге «соңғы ерікті» — offline сақталған хабарламасын қалдырады. Байланыс үзілгенде брокер оны өзі жариялайды. Оралғаннан кейін түйін online жариялайды.', 'A vanished node cannot report that it vanished. So on connecting it leaves the broker a “last will” — a retained offline message. The broker publishes it itself when the link breaks. After returning the node publishes online.'),
      minutes: 11,
      practice: 15,
      skills: ['networks'],
      steps: [
        lab({
          id: 'will',
          title: L('Узел пропал молча', 'Түйін үнсіз жоғалды', 'The node vanished silently'),
          task: L('С 3-й по 5-ю секунду связи нет, а панель продолжает считать диспетчер работающим. Добавь последнюю волю и объявление online.', '3-тен 5-секундқа дейін байланыс жоқ, ал панель диспетчерді жұмыс істеп тұр деп санайды. Соңғы ерік пен online хабарландыруын қос.', 'From second 3 to 5 there is no link, but the panel still considers the dispatcher working. Add the last will and an online announcement.'),
          scene: mq({ outages: [[3, 5]], duration: 7 }),
          program: prog(sketch({ ...NODE })),
          predict: { label: L('Сколько раз узел заново подключится за 7 с?', 'Түйін 7 с ішінде неше рет қайта қосылады?', 'How many times will the node reconnect in 7 s?'), unit: '', compare: 'connects' },
          checks: [metric('statusOutage', { eq: 'offline', fail: L('Во время обрыва узел не помечен offline.', 'Үзіліс кезінде түйін offline деп белгіленбеген.', 'During the drop the node is not marked offline.') }), metric('statusEnd', { eq: 'online', fail: L('После возвращения узел не объявил online.', 'Оралғаннан кейін түйін online жарияламады.', 'After returning the node did not announce online.') })],
          hints: [
            L('Волю задают до Mqtt.connect.', 'Ерікті Mqtt.connect алдында береді.', 'The will is set before Mqtt.connect.'),
            L('Mqtt.will("ws/disp/status", "offline");', 'Mqtt.will("ws/disp/status", "offline");', 'Mqtt.will("ws/disp/status", "offline");'),
            L('После успешного подключения: Mqtt.publish("ws/disp/status", "online", 1);', 'Сәтті қосылғаннан кейін: Mqtt.publish("ws/disp/status", "online", 1);', 'After a successful connect: Mqtt.publish("ws/disp/status", "online", 1);'),
          ],
          reference: cfg(sketch({ ...NODE, will: true })),
          wrong: bad(sketch({ ...NODE }), L('Нет последней воли: обрыв не виден.', 'Соңғы ерік жоқ: үзіліс көрінбейді.', 'No last will: the drop is invisible.')),
          skill: 'networks',
        }),
        choice('who-publishes', L('Кто публикует offline при обрыве?', 'Үзіліс кезінде offline-ды кім жариялайды?', 'Who publishes offline on a drop?'), [
          L('Брокер — от имени пропавшего узла', 'Брокер — жоғалған түйін атынан', 'The broker — on behalf of the vanished node'),
          L('Сам узел', 'Түйіннің өзі', 'The node itself'),
          L('Никто', 'Ешкім', 'Nobody'),
        ], 0, L('Именно поэтому волю оставляют заранее, при подключении.', 'Сондықтан ерікті алдын ала, қосылған кезде қалдырады.', 'That is exactly why the will is left in advance, at connect time.'), 'networks'),
        numberQuiz('down', L('Обрыв с 3 до 5 с, повтор подключения раз в секунду. Через сколько секунд после конца обрыва узел вернётся (наибольшее)?', 'Үзіліс 3-тен 5 с-қа дейін, қосылуды қайталау секундына бір рет. Үзіліс аяқталғаннан кейін түйін ең көп дегенде неше секундта оралады?', 'A drop from 3 to 5 s, a reconnect attempt once a second. At most how many seconds after the drop ends will the node return?'), 1, 0.05, L('с', 'с', 's'), L('Попытки раз в секунду: не позже чем через 1 с.', 'Әрекеттер секундына бір рет: 1 с-тан кешіктірмей.', 'Attempts once a second: no later than 1 s.'), 'networks'),
      ],
    },
    // 10
    {
      title: L('Истечение команды', 'Команда мерзімінің өтуі', 'Command expiry'),
      goal: L('Воспроизвести ошибку «старая команда запускается при переподключении», найти момент расхождения, добавить проверку срока и подтвердить на новом варианте.', '«Ескі команда қайта қосылғанда іске қосылады» қатесін қайталау, сәйкессіздік сәтін табу, мерзімді тексеруді қосу және жаңа нұсқада растау.', 'Reproduce the mistake “an old command runs on reconnect”, find the divergence, add an expiry check and confirm on a new variant.'),
      summary: L('В постоянной сессии брокер хранит команды QoS 1, пока узла нет, и отдаёт их после возвращения — иногда через минуты. Команда несёт срок "exp" (мс по общим часам): если он прошёл, команду отбрасывают.', 'Тұрақты сессияда брокер түйін жоқта QoS 1 командаларын сақтап, ол оралғаннан кейін береді — кейде бірнеше минуттан кейін. Командада "exp" мерзімі бар (ортақ сағат бойынша мс): ол өтсе, команда тасталады.', 'In a persistent session the broker keeps QoS 1 commands while the node is away and hands them over when it returns — sometimes minutes later. A command carries an "exp" deadline (ms on a shared clock): if it has passed, the command is dropped.'),
      minutes: 13,
      practice: 16,
      skills: ['networks', 'conditions'],
      steps: [
        lab({
          id: 'expiry',
          mode: 'experiment',
          title: L('Команда из прошлого', 'Өткеннен келген команда', 'A command from the past'),
          task: L('Пока брокер лежал, пришла команда со сроком 3,5 с. Узел вернулся в 5 с и выполнил её. Найди момент расхождения, добавь проверку срока и проверь второй сценарий.', 'Брокер жатқанда мерзімі 3,5 с команда келді. Түйін 5 с-та оралып, оны орындады. Сәйкессіздік сәтін тап, мерзім тексерісін қос және екінші сценарийді тексер.', 'While the broker was down, a command with a 3.5 s deadline arrived. The node returned at 5 s and ran it. Find the divergence, add an expiry check and check the second scenario.'),
          scene: mq({ clean: false, outages: [[2, 5]], duration: 7 }),
          variants: [
            { msgs: [CMD(1, exp('open', 4000)), CMD(3, exp('close', 3500))] },
            { msgs: [CMD(2.5, exp('open', 3000)), CMD(6, exp('dose', 9000))] },
          ],
          variantLabels: [L('Сценарий 1', '1-сценарий', 'Scenario 1'), L('Сценарий 2', '2-сценарий', 'Scenario 2')],
          program: prog(sketch({ ...NODE, expiry: false })),
          predict: { label: L('Сколько раз переключится клапан в сценарии 1 со стартовым скетчем?', 'Бастапқы скетчпен 1-сценарийде клапан неше рет ауысады?', 'How many times will the valve switch in scenario 1 with the starting sketch?'), unit: '', compare: 'valveChanges' },
          checks: [matchTruth('valve', 'valve', { fail: L('Выполнена просроченная команда.', 'Мерзімі өткен команда орындалды.', 'An expired command ran.') }), matchTruth('pulses', 'pulses')],
          hints: [
            L('Посмотри журнал: «close» пришла в 5 с, а её срок — 3500 мс.', 'Журналға қара: «close» 5 с-та келді, ал оның мерзімі — 3500 мс.', 'Look at the log: “close” arrived at 5 s, but its deadline is 3500 ms.'),
            L('Сравни exp с millis() до выполнения.', 'Орындау алдында exp-ті millis()-пен салыстыр.', 'Compare exp with millis() before running.'),
            L('if (Json.isNumber(m, "exp") && Json.num(m, "exp") <= millis()) return;', 'if (Json.isNumber(m, "exp") && Json.num(m, "exp") <= millis()) return;', 'if (Json.isNumber(m, "exp") && Json.num(m, "exp") <= millis()) return;'),
          ],
          reference: cfg(sketch({ ...NODE })),
          wrong: bad(sketch({ ...NODE, expiry: false }), L('Просроченная команда выполнена после переподключения.', 'Мерзімі өткен команда қайта қосылғаннан кейін орындалды.', 'An expired command ran after reconnecting.')),
          skill: 'conditions',
        }),
        choice('deadline-who', L('Кто должен задавать срок команды?', 'Команда мерзімін кім беруі керек?', 'Who should set a command’s deadline?'), [
          L('Отправитель — он знает, до какого момента команда имеет смысл', 'Жіберуші — ол команда қай сәтке дейін мағыналы екенін біледі', 'The sender — it knows until when the command makes sense'),
          L('Брокер', 'Брокер', 'The broker'),
          L('Никто, команды вечны', 'Ешкім, командалар мәңгі', 'Nobody, commands are eternal'),
        ], 0, L('«Открыть ворота на 5 с» через минуту уже опасно.', '«Қақпаны 5 с-қа ашу» бір минуттан кейін қауіпті.', '“Open the gate for 5 s” a minute later is already dangerous.'), 'networks'),
        numberQuiz('late-by', L('Срок команды 3500 мс, узел получил её в 5000 мс. На сколько мс она опоздала?', 'Команда мерзімі 3500 мс, түйін оны 5000 мс-та алды. Ол неше мс кешікті?', 'The command deadline is 3500 ms; the node got it at 5000 ms. By how many ms was it late?'), 1500, 0, undefined, L('5000 − 3500 = 1500 мс — команду нужно отбросить.', '5000 − 3500 = 1500 мс — команданы тастау керек.', '5000 − 3500 = 1500 ms — the command must be dropped.'), 'data'),
      ],
    },
    // 11
    {
      title: L('Повторная подписка', 'Қайта жазылу', 'Resubscribing'),
      goal: L('Восстанавливать подписки после каждого переподключения в чистой сессии.', 'Таза сессияда әр қайта қосылудан кейін жазылуларды қалпына келтіру.', 'Restore subscriptions after every reconnect in a clean session.'),
      summary: L('В чистой сессии брокер забывает подписки узла при обрыве. Если подписываться только в setup(), после переподключения узел «глухой»: связь есть, сообщений нет. Подписки ставят сразу после каждого успешного подключения.', 'Таза сессияда брокер үзіліс кезінде түйін жазылуларын ұмытады. Тек setup()-та жазылсаң, қайта қосылғаннан кейін түйін «саңырау»: байланыс бар, хабарлама жоқ. Жазылуларды әр сәтті қосылудан кейін бірден қояды.', 'In a clean session the broker forgets the node’s subscriptions on a drop. Subscribing only in setup() leaves the node “deaf” after a reconnect: the link is up but no messages come. Subscribe right after every successful connect.'),
      minutes: 11,
      practice: 15,
      skills: ['networks'],
      steps: [
        lab({
          id: 'resub',
          title: L('Глухой после обрыва', 'Үзілістен кейін саңырау', 'Deaf after a drop'),
          task: L('После обрыва 2,5–4 с узел снова на связи, но команды в 5 и 6 с не выполняет. Исправь, где ставятся подписки.', '2,5–4 с үзілістен кейін түйін қайта байланыста, бірақ 5 және 6 с-тағы командаларды орындамайды. Жазылулар қойылатын жерді түзет.', 'After a 2.5–4 s drop the node is back online but does not run the commands at 5 and 6 s. Fix where the subscriptions are made.'),
          scene: mq({ outages: [[2.5, 4]], msgs: [CMD(1, OPEN), CMD(5, CLOSE), CMD(6, DOSE)], duration: 7 }),
          program: prog(sketch({ ...NODE, resub: false })),
          predict: { label: L('Сколько команд возьмёт стартовый скетч?', 'Бастапқы скетч неше команда алады?', 'How many commands will the starting sketch take?'), unit: '', compare: 'cmdTaken' },
          checks: [metric('cmdSubscribed', { eq: true, fail: L('После переподключения подписки нет.', 'Қайта қосылғаннан кейін жазылу жоқ.', 'There is no subscription after reconnecting.') }), matchTruth('valve', 'sentValve'), matchTruth('pulses', 'sentDoses')],
          hints: [
            L('Подписка стоит в setup(), а переподключение — в loop().', 'Жазылу setup()-та, ал қайта қосылу loop()-та.', 'The subscription is in setup() and the reconnect in loop().'),
            L('Подписывайся внутри connectBroker() после успешного Mqtt.connect.', 'connectBroker() ішінде сәтті Mqtt.connect-тен кейін жазыл.', 'Subscribe inside connectBroker() after a successful Mqtt.connect.'),
            L('if (Mqtt.connect("disp")) { Mqtt.subscribe("ws/disp/cmd", 1); }', 'if (Mqtt.connect("disp")) { Mqtt.subscribe("ws/disp/cmd", 1); }', 'if (Mqtt.connect("disp")) { Mqtt.subscribe("ws/disp/cmd", 1); }'),
          ],
          reference: cfg(sketch({ ...NODE })),
          wrong: bad(sketch({ ...NODE, resub: false }), L('Подписка только в setup().', 'Жазылу тек setup()-та.', 'Subscribing only in setup().')),
          skill: 'networks',
        }),
        choice('persistent', L('Чем постоянная сессия отличается от чистой?', 'Тұрақты сессия таза сессиядан немен ерекшеленеді?', 'How does a persistent session differ from a clean one?'), [
          L('Брокер хранит подписки и сообщения QoS 1, пока узла нет', 'Түйін жоқта брокер жазылулар мен QoS 1 хабарламаларын сақтайды', 'The broker keeps subscriptions and QoS 1 messages while the node is away'),
          L('Связь никогда не рвётся', 'Байланыс ешқашан үзілмейді', 'The link never breaks'),
          L('Ничем', 'Ештеңемен', 'In nothing'),
        ], 0, L('Отсюда и опасность прошлого урока: сохранённые команды приходят с опозданием.', 'Өткен сабақтың қаупі осыдан: сақталған командалар кешігіп келеді.', 'Hence the danger of the last lesson: kept commands arrive late.'), 'networks'),
        numberQuiz('missed', L('Узел глухой с 4 до 7 с, команды каждые 0,5 с. Сколько команд потеряно?', 'Түйін 4-тен 7 с-қа дейін саңырау, командалар әр 0,5 с сайын. Неше команда жоғалды?', 'The node is deaf from 4 to 7 s, commands every 0.5 s. How many commands are lost?'), 6, 1, undefined, L('3 / 0,5 = 6.', '3 / 0,5 = 6.', '3 / 0.5 = 6.'), 'networks'),
      ],
    },
    // 12
    {
      title: L('Проект «Диспетчер трёх станций»', '«Үш станция диспетчері» жобасы', 'Project “Three-station dispatcher”'),
      goal: L('После обрыва восстановить состояние трёх станций, отбросить просроченную команду и применить повторённое событие один раз — на трёх сценариях.', 'Үзілістен кейін үш станцияның күйін қалпына келтіру, мерзімі өткен команданы тастау және қайталанған оқиғаны бір рет қолдану — үш сценарийде.', 'After a drop, restore the state of three stations, drop an expired command and apply a repeated event once — on three scenarios.'),
      summary: L('После переподключения приходят: сохранённые состояния станций, старые команды из очереди и повторы свежих событий. Состояние показывают отдельно для каждой станции, команды проверяют на срок, события — на повтор.', 'Қайта қосылғаннан кейін келеді: станциялардың сақталған күйлері, кезектегі ескі командалар және жаңа оқиғалардың қайталаулары. Күй әр станция үшін бөлек көрсетіледі, командалар мерзімге, оқиғалар қайталауға тексеріледі.', 'After a reconnect there arrive: retained station states, old queued commands and repeats of fresh events. The state is shown separately for each station, commands are checked for expiry, events for repeats.'),
      minutes: 15,
      practice: 35,
      skills: ['networks', 'conditions'],
      steps: [
        theory('brief', L('Темы и сценарии', 'Тақырыптар және сценарийлер', 'Topics and scenarios'), L(
          `${TOPICS.ru}\n\n**Сценарии:** A — обрыв 2–4,5 с, за это время st2 ушла в alarm и пришла команда со сроком 3,8 с, после — доза с повтором; B — обрыв 1,5–3,5 с, просроченное открытие, две дозы, одна с повтором; C — долгий обрыв 3–6 с, команда закрытия со сроком 9 с (ещё действует), смена состояния st1.`,
          `${TOPICS.kk}\n\n**Сценарийлер:** A — 2–4,5 с үзіліс, осы уақытта st2 alarm-ға өтті және мерзімі 3,8 с команда келді, кейін — қайталаумен доза; B — 1,5–3,5 с үзіліс, мерзімі өткен ашу, екі доза, біреуі қайталаумен; C — 3–6 с ұзақ үзіліс, мерзімі 9 с жабу командасы (әлі күшінде), st1 күйінің өзгеруі.`,
          `${TOPICS.en}\n\n**Scenarios:** A — a drop 2–4.5 s, during it st2 went to alarm and a command with a 3.8 s deadline came, then a dose with a repeat; B — a drop 1.5–3.5 s, an expired open, two doses, one repeated; C — a long drop 3–6 s, a close command with a 9 s deadline (still valid), a change of st1’s state.`,
        )),
        choice('order', L('Что приходит первым сразу после переподключения с подпиской ws/+/state?', 'ws/+/state жазылуымен қайта қосылғаннан кейін бірден не келеді?', 'What arrives first right after reconnecting with a ws/+/state subscription?'), [
          L('Сохранённые состояния станций', 'Станциялардың сақталған күйлері', 'The retained station states'),
          L('Ничего, нужно ждать новых', 'Ештеңе, жаңаларын күту керек', 'Nothing, you must wait for new ones'),
          L('Только температуры', 'Тек температуралар', 'Only temperatures'),
        ], 0, L('Сохранённые сообщения брокер отдаёт сразу при подписке — так панель восстанавливается.', 'Сақталған хабарламаларды брокер жазылған кезде бірден береді — панель осылай қалпына келеді.', 'The broker hands over retained messages right at subscription — that is how the panel recovers.'), 'networks'),
        lab({
          id: 'project',
          mode: 'project',
          title: L('Диспетчер трёх станций', 'Үш станция диспетчері', 'Three-station dispatcher'),
          task: L('Стартовый диспетчер выполняет любые команды и каждый повтор. Пройди сценарии A, B, C, найди моменты расхождения, исправь и защити решение данными.', 'Бастапқы диспетчер кез келген команданы және әр қайталауды орындайды. A, B, C сценарийлерінен өт, ауытқу сәттерін тап, түзет және шешімді деректермен қорға.', 'The starting dispatcher runs any command and every repeat. Go through scenarios A, B and C, find the divergence moments, fix them and defend the solution with data.'),
          scene: mq({ clean: false, stations: ['st1', 'st2', 'st3'], retained: STATIONS, duration: 8 }),
          variants: [
            { outages: [[2, 4.5]], msgs: [CMD(1, OPEN), ST(3, 'st2', 'alarm'), CMD(3.2, exp('close', 3800)), CMD(5.5, DOSE, { dup: true })] },
            { outages: [[1.5, 3.5]], msgs: [CMD(2, exp('open', 2500)), ST(2.5, 'st3', 'closed'), CMD(4.5, DOSE, { dup: true }), CMD(5.5, DOSE)] },
            { outages: [[3, 6]], msgs: [CMD(1, OPEN), CMD(4, exp('close', 9000)), ST(4.5, 'st1', 'service'), CMD(6.8, DOSE, { dup: true })] },
          ],
          variantLabels: [L('Сценарий A', 'A сценарийі', 'Scenario A'), L('Сценарий B', 'B сценарийі', 'Scenario B'), L('Сценарий C', 'C сценарийі', 'Scenario C')],
          program: prog(sketch({ ...NODE, panel: true, state: 'ws/+/state', will: true, pubState: 'change', retain: true, expiry: false, dedupe: false })),
          checks: [matchTruth('valve', 'valve'), matchTruth('pulses', 'pulses'), matchTruth('shownRight', 'stations'), metric('shownWrong', { eq: 0 }), metric('statusEnd', { eq: 'online' }), explainCheck(25)],
          explain: {
            prompt: L('Защита: что пришло после переподключения в каждом сценарии, какое сообщение вы отбросили и почему, и как панель показывает каждую станцию отдельно?', 'Қорғау: әр сценарийде қайта қосылғаннан кейін не келді, қай хабарламаны тастадыңыз және неге, панель әр станцияны бөлек қалай көрсетеді?', 'Defence: what arrived after reconnecting in each scenario, which message did you drop and why, and how does the panel show each station separately?'),
            rubric: [
              L('Названа просроченная команда и её срок', 'Мерзімі өткен команда және оның мерзімі аталды', 'The expired command and its deadline are named'),
              L('Объяснена защита от повтора по id', 'id бойынша қайталаудан қорғау түсіндірілді', 'Repeat protection by id is explained'),
              L('Объяснены сохранённые состояния станций', 'Станциялардың сақталған күйлері түсіндірілді', 'Retained station states are explained'),
              L('Приведены данные трёх сценариев', 'Үш сценарийдің деректері келтірілді', 'Data from three scenarios is given'),
            ],
          },
          hints: [
            L('A: команда close пришла после 4,5 с, а её срок 3,8 с.', 'A: close командасы 4,5 с-тан кейін келді, ал оның мерзімі 3,8 с.', 'A: the close command arrived after 4.5 s, but its deadline is 3.8 s.'),
            L('B и C: доза с повтором должна сработать один раз.', 'B және C: қайталанған доза бір рет іске қосылуы керек.', 'B and C: a repeated dose must run once.'),
            L('C: команда со сроком 9 с ещё действует — её выполнить.', 'C: мерзімі 9 с команда әлі күшінде — оны орындау керек.', 'C: the command with a 9 s deadline is still valid — run it.'),
          ],
          reference: cfg(sketch({ ...NODE, panel: true, state: 'ws/+/state', will: true, pubState: 'change', retain: true }), { explain: 'После переподключения брокер отдал сохранённые состояния трёх станций, и панель показала каждую отдельно. В сценарии A команду close со сроком 3800 мс я отбросил, она пришла после 4,5 с. Повтор дозы с тем же id не выполняется, насос сработал один раз. В C команда со сроком 9 с ещё действовала и закрыла клапан.' }),
          wrong: bad(sketch({ ...NODE, panel: true, state: 'ws/+/state', will: true, pubState: 'change', retain: true, expiry: false, dedupe: false }), L('Просроченная команда и повторы выполняются.', 'Мерзімі өткен команда мен қайталаулар орындалады.', 'The expired command and repeats run.'), { explain: 'Диспетчер выполняет все команды, которые приходят от брокера, потому что брокер доставляет их надёжно и ничего лишнего не присылает никогда.' }),
          wrongs: [bad(sketch({ ...NODE, panel: true, state: 'ws/+/state', will: true, pubState: 'change', retain: true, dedupe: false }), L('Срок проверен, но повтор дозы выполняется.', 'Мерзім тексерілді, бірақ дозаның қайталауы орындалады.', 'Expiry is checked, but the repeated dose runs.'), { explain: 'Проверяю срок каждой команды и отбрасываю просроченные, показываю состояния трёх станций отдельно по сохранённым сообщениям брокера.' })],
          skill: 'networks',
        }),
      ],
    },
  ],
}
