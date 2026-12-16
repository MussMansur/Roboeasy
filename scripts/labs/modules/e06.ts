/** E06 "ESP-NOW and coordination" — the espnow scene (two robots share a crossroads; robot A runs the learner's sketch). */

import { L, type L3, type ModuleSrc, choice, explainCheck, lab, metric, numberQuiz, theory } from '../lib'

// ── Robot A's sketch, one switch per typical mistake ────────────────────────
interface N {
  mac?: string
  ch?: number
  trace?: number
  /** a new number for every request (false: always 1) */
  seqInc?: boolean
  /** the radio's send status taken as permission */
  sendAsGrant?: boolean
  /** ask again after TIMEOUT (false: ask once) */
  retry?: boolean
  timeout?: number
  /** asks per round, 0 = no limit */
  maxTries?: number
  /** a repeated DONE (same number) is not counted again */
  dedupe?: boolean
  /** OK is taken only for my current number and session */
  check?: boolean
  /** B's new session (after its reboot) cancels its old grant; silence over 1 s is reported */
  presence?: boolean
  /** what to do when nobody answers: wait and ask later, or go */
  silence?: 'wait' | 'go'
}
const node = (o: N = {}): string => {
  const max = o.maxTries ?? 5
  const L: string[] = []
  L.push(`const int CH = ${o.ch ?? 6};                    // Wi-Fi channel (B is on the workshop router)`)
  L.push(`String PEER = "${o.mac ?? '24:6F:28:B2:11:07'}";   // robot B's MAC`)
  L.push(`const int TRACE = ${o.trace ?? 4};                // last speeds sent in every frame`)
  L.push('const int FRAME = 12 + 4 * TRACE;     // type, number, session + TRACE floats, bytes')
  L.push(`const long TIMEOUT = ${o.timeout ?? 300};             // ms to wait for OK`)
  L.push(`const int MAX_TRIES = ${max};               // asks in a row${max ? '' : ' (0 = no limit)'}`)
  L.push('', 'long session = 0;', 'int seq = 0;          // the number of my current request', 'int state = 0;        // 0 drive, 1 ask, 2 cross, 3 pause')
  L.push('int tries = 0;', 'unsigned long sentAt = 0;', 'int oweSeq = -1;      // B asked while I was busy', 'long oweSess = 0;', "int lastDone = -1;    // number of B's last finished crossing", 'int bPassed = 0;      // crossings of B, for the dispatcher')
  if (o.presence) L.push("long peerSess = 0;    // B's session from its PING", 'unsigned long heardAt = 0;', 'int lost = 0;')
  L.push('', 'void ask() {', '  Now.send("REQ", seq, session);', '  sentAt = millis();', '  tries = tries + 1;', '}', '')
  L.push('void setup() {', '  Serial.begin(115200);', '  Now.begin(CH);', '  Now.addPeer(PEER);', '  Now.frame(FRAME);', '  session = Now.session();', '}', '')
  L.push('void loop() {', '  while (Now.available()) {', '    Now.take();', '    String t = Now.type();', '    int s = Now.seq();', '    long ss = Now.sess();')
  if (o.presence) {
    L.push('    heardAt = millis();', '    lost = 0;')
    L.push('    if (t == "PING") {', '      if (peerSess != 0 && ss != peerSess) {', '        oweSeq = -1;            // B rebooted: its old request is void', '      }', '      peerSess = ss;', '    }')
  }
  L.push('    if (t == "REQ") {')
  const grant = ['      if (state == 1 || state == 2) {', '        oweSeq = s;             // I have priority: answer after crossing', '        oweSess = ss;', '      } else {', '        Now.send("OK", s, ss);', '      }']
  L.push(...grant)
  L.push('    } else if (t == "OK") {')
  L.push(o.check ?? true ? '      if (state == 1 && s == seq && ss == session) {' : '      if (state == 1) {')
  L.push('        state = 2;', '        Robot.cross();', '      }')
  L.push('    } else if (t == "DONE") {')
  if (o.dedupe ?? true) L.push('      if (s != lastDone) {      // a copy of the same DONE is not a new crossing', '        lastDone = s;', '        bPassed = bPassed + 1;', '        Serial.print("B passed: ");', '        Serial.println(bPassed);', '      }')
  else L.push('      bPassed = bPassed + 1;', '      Serial.print("B passed: ");', '      Serial.println(bPassed);')
  L.push('    }', '  }')
  L.push('  if (state == 0 && Robot.atLine()) {')
  if (o.seqInc ?? true) L.push('    seq = seq + 1;            // a new request, a new number')
  else L.push('    seq = 1;')
  L.push('    tries = 0;')
  if (o.sendAsGrant) L.push('    if (Now.send("REQ", seq, session)) {', '      state = 2;              // delivered = allowed?', '      Robot.cross();', '    } else {', '      state = 1;', '      sentAt = millis();', '    }', '  }')
  else L.push('    state = 1;', '    ask();', '  }')
  if (o.retry ?? true) {
    L.push('  if (state == 1 && millis() - sentAt >= TIMEOUT) {')
    L.push(max ? '    if (tries < MAX_TRIES) {' : '    if (true) {', '      ask();                  // the same number again', '    } else {')
    if (o.silence === 'go') L.push('      state = 2;              // nobody objected — go', '      Robot.cross();')
    else L.push('      state = 3;              // no answer: pause, never go', '      sentAt = millis();')
    L.push('    }', '  }')
  }
  L.push('  if (state == 3 && millis() - sentAt >= 1000) {', '    tries = 0;', '    state = 1;', '    ask();', '  }')
  L.push('  if (state == 2 && Robot.passed()) {', '    Now.send("DONE", seq, session);', '    state = 0;', '    if (oweSeq >= 0) {', '      Now.send("OK", oweSeq, oweSess);', '      oweSeq = -1;', '    }', '  }')
  if (o.presence) L.push('  if (lost == 0 && heardAt > 0 && millis() - heardAt > 1000) {', '    Serial.println("peer lost");', '    lost = 1;', '  }')
  L.push('  delay(10);', '}', '')
  return L.join('\n')
}

const prog = (o: N) => ({ lang: 'arduino' as const, start: node(o) })
const ok = (o: N, more: Record<string, unknown> = {}) => ({ config: { program: node(o) }, ...more })
const bad = (o: N, why: L3, more: Record<string, unknown> = {}) => ({ config: { program: node(o) }, why, ...more })
const sc = (extra: Record<string, unknown>) => ({ kind: 'espnow', ...extra })

const safe = metric('safe', { eq: true, fail: L('Роботы оказались в перекрёстке вместе.', 'Роботтар қиылыста бірге болды.', 'The robots were in the crossing together.') })
const both = metric('bothDone', { eq: true, fail: L('Не все проезды выполнены.', 'Барлық өтулер орындалмады.', 'Not all crossings were made.') })

const BENCH: L3 = L(
  'Два робота делят перекрёсток: в зоне помещается только один. Робот A — твой скетч на ESP32, робот B — прошивка мастерской. Перед въездом робот просит (REQ с номером запроса и номером сессии), ждёт прикладного ответа OK с тем же номером и после выезда сообщает DONE. Если просят оба, первым едет A. Каждый робот проезжает дважды.',
  'Екі робот қиылысты бөліседі: аймаққа тек біреуі сыяды. A робот — ESP32-дегі сенің скетчің, B робот — шеберхана микробағдарламасы. Кірер алдында робот сұрайды (сұрау нөмірі мен сессия нөмірі бар REQ), сол нөмірмен OK қолданбалы жауабын күтеді және шыққаннан кейін DONE хабарлайды. Екеуі сұраса, A бірінші өтеді. Әр робот екі рет өтеді.',
  'Two robots share a crossroads: only one fits in the zone. Robot A is your sketch on an ESP32, robot B runs the workshop firmware. Before entering, a robot asks (REQ with a request number and a session number), waits for the application reply OK with the same number and reports DONE after leaving. If both ask, A goes first. Each robot crosses twice.',
)

export const E06: ModuleSrc = {
  code: 'E06',
  family: 'esp32',
  track: 'esp-lab-e06',
  icon: 'Route',
  color: 'var(--blk-control)',
  title: L('ESP-NOW и координация', 'ESP-NOW және үйлестіру', 'ESP-NOW and coordination'),
  description: L(
    'Два робота на перекрёстке договариваются по ESP-NOW: пара устройств, канал, структура кадра, номер сообщения, прикладное подтверждение, таймер ожидания, повтор с ограничением, дубликаты, нарушение порядка, контроль присутствия и право проезда.',
    'Қиылыстағы екі робот ESP-NOW арқылы келіседі: құрылғылар жұбы, арна, кадр құрылымы, хабарлама нөмірі, қолданбалы растау, күту таймері, шектеулі қайталау, телнұсқалар, рет бұзылуы, қатысуды бақылау және өту құқығы.',
    'Two robots at a crossroads agree over ESP-NOW: the device pair, the channel, the frame structure, the message number, the application acknowledgement, the wait timer, limited retries, duplicates, reordering, presence control and the right of way.',
  ),
  prerequisites: [],
  after: ['esp-lab-e01'],
  route: L('ESP32: связь и сеть', 'ESP32: байланыс және желі', 'ESP32: links and networks'),
  units: [L('Наблюдаем и строим модель', 'Бақылаймыз және модель құрамыз', 'Observe and model'), L('Собираем и программируем', 'Жинаймыз және бағдарламалаймыз', 'Build and program'), L('Испытываем и защищаем проект', 'Сынаймыз және жобаны қорғаймыз', 'Test and defend the project')],
  sim: 'espnow: учебная библиотека ESP-NOW (канал, MAC пары, кадр до 250 байт, статус отправки отдельно от прикладного OK) и модель перекрёстка — зона на одного, проезд 1,2 с; робот B с прошивкой мастерской (повтор того же номера получает тот же OK, во время проезда отвечает после выезда, PING раз в 200 мс, новая сессия после перезагрузки); сценарий: обрывы связи, потерянные, задержанные, повторённые кадры и устаревшее разрешение из прошлой сессии; судья — пересечение корпусов в зоне и выполненные проезды',
  project: { pass: 'Оба робота проезжают по два раза без пересечения в зоне при потерянном OK, повторе с тем же номером, устаревшем разрешении из прошлой сессии и обрыве связи', catch: 'Скетч принимает чужой номер или сессию и считает молчание разрешением' },
  lessons: [
    // 1
    {
      title: L('Пара устройств', 'Құрылғылар жұбы', 'The device pair'),
      goal: L('Указать правильный MAC-адрес партнёра, чтобы кадры A доходили до B.', 'A кадрлары B-ге жететіндей серіктестің дұрыс MAC мекенжайын көрсету.', 'Give the partner’s correct MAC address so A’s frames reach B.'),
      summary: L('ESP-NOW шлёт кадры напрямую по MAC-адресу, без роутера. Партнёра добавляют addPeer(). Одна перепутанная цифра — и радио отправляет кадры в пустоту: статус отправки 0, B ничего не получает, оба робота стоят.', 'ESP-NOW кадрларды маршрутизаторсыз, тікелей MAC мекенжайы бойынша жібереді. Серіктесті addPeer() арқылы қосады. Бір шатасқан цифр — және радио кадрларды бос жерге жібереді: жіберу мәртебесі 0, B ештеңе алмайды, екі робот та тұрады.', 'ESP-NOW sends frames straight to a MAC address, without a router. The partner is added with addPeer(). One swapped digit and the radio sends frames into the void: the send status is 0, B gets nothing, both robots stand.'),
      minutes: 10,
      practice: 16,
      skills: ['networks'],
      steps: [
        theory('bench', L('Перекрёсток', 'Қиылыс', 'The crossroads'), BENCH),
        lab({
          id: 'mac',
          title: L('Чужой адрес', 'Бөтен мекенжай', 'A wrong address'),
          task: L('Роботы стоят у перекрёстка. На наклейке робота B адрес 24:6F:28:B2:11:07. Исправь PEER.', 'Роботтар қиылыс алдында тұр. B роботының жапсырмасында 24:6F:28:B2:11:07 мекенжайы. PEER-ді түзет.', 'The robots stand at the crossroads. Robot B’s sticker says 24:6F:28:B2:11:07. Fix PEER.'),
          scene: sc({ duration: 8 }),
          program: prog({ mac: '24:6F:28:B2:11:70' }),
          predict: { label: L('Сколько отправок A не дойдут?', 'A-ның неше жіберуі жетпейді?', 'How many of A’s sends will fail?'), unit: '', compare: 'sendFail' },
          checks: [metric('peerOk', { eq: true }), both],
          hints: [
            L('Сравни адрес с наклейкой по парам цифр.', 'Мекенжайды жапсырмамен цифр жұптары бойынша салыстыр.', 'Compare the address with the sticker pair by pair.'),
            L('Последняя пара перепутана.', 'Соңғы жұп шатасқан.', 'The last pair is swapped.'),
            L('String PEER = "24:6F:28:B2:11:07";', 'String PEER = "24:6F:28:B2:11:07";', 'String PEER = "24:6F:28:B2:11:07";'),
          ],
          reference: ok({}),
          wrong: bad({ mac: '24:6F:28:B2:11:70' }, L('Не тот MAC.', 'Басқа MAC.', 'The wrong MAC.')),
          skill: 'networks',
        }),
        choice('router', L('Нужен ли роутер для ESP-NOW?', 'ESP-NOW үшін маршрутизатор керек пе?', 'Does ESP-NOW need a router?'), [
          L('Нет, платы говорят напрямую', 'Жоқ, платалар тікелей сөйлеседі', 'No, the boards talk directly'),
          L('Да, всегда', 'Иә, әрқашан', 'Yes, always'),
          L('Только для двух плат', 'Тек екі плата үшін', 'Only for two boards'),
        ], 0, L('Поэтому связь быстрая и работает в поле.', 'Сондықтан байланыс жылдам және далада жұмыс істейді.', 'That is why it is fast and works in the field.'), 'networks'),
      ],
    },
    // 2
    {
      title: L('Канал связи', 'Байланыс арнасы', 'The radio channel'),
      goal: L('Поставить A на канал, на котором работает B.', 'A-ны B жұмыс істейтін арнаға қою.', 'Put A on the channel B works on.'),
      summary: L('Радио ESP32 слушает один канал Wi-Fi (1…13). Робот B подключён к роутеру мастерской, поэтому его радио всегда на канале роутера — 6. Если A на канале 1, кадры уходят мимо, хотя адрес верный.', 'ESP32 радиосы бір Wi-Fi арнасын тыңдайды (1…13). B робот шеберхана маршрутизаторына қосылған, сондықтан оның радиосы әрқашан маршрутизатор арнасында — 6. A 1-арнада болса, мекенжай дұрыс болса да, кадрлар жанынан өтеді.', 'The ESP32 radio listens to one Wi-Fi channel (1…13). Robot B is on the workshop router, so its radio is always on the router’s channel — 6. If A is on channel 1, frames miss, though the address is right.'),
      minutes: 10,
      practice: 16,
      skills: ['networks'],
      steps: [
        lab({
          id: 'ch',
          title: L('Разные каналы', 'Әртүрлі арналар', 'Different channels'),
          task: L('Адрес верный, но B по-прежнему ничего не слышит. Поставь A на канал B.', 'Мекенжай дұрыс, бірақ B әлі ештеңе естімейді. A-ны B арнасына қой.', 'The address is right, but B still hears nothing. Put A on B’s channel.'),
          scene: sc({ duration: 8 }),
          program: prog({ ch: 1 }),
          predict: { label: L('Сколько раз проедет робот A?', 'A робот неше рет өтеді?', 'How many times will robot A cross?'), unit: '', compare: 'aPasses' },
          checks: [metric('chOk', { eq: true }), both],
          hints: [
            L('Посмотри на строку канала в сцене.', 'Сахнадағы арна жолына қара.', 'Look at the channel line in the scene.'),
            L('B на канале роутера.', 'B маршрутизатор арнасында.', 'B is on the router’s channel.'),
            L('const int CH = 6;', 'const int CH = 6;', 'const int CH = 6;'),
          ],
          reference: ok({}),
          wrong: bad({ ch: 1 }, L('Не тот канал.', 'Басқа арна.', 'The wrong channel.')),
          skill: 'networks',
        }),
        choice('wifi', L('Почему канал выбирает роутер, а не скетч B?', 'Неге арнаны B скетчі емес, маршрутизатор таңдайды?', 'Why does the router pick the channel, not B’s sketch?'), [
          L('У платы одно радио: подключившись к Wi-Fi, оно работает на канале сети', 'Платаның бір радиосы бар: Wi-Fi-ға қосылып, ол желі арнасында жұмыс істейді', 'The board has one radio: once on Wi-Fi it runs on the network’s channel'),
          L('Так требует ESP-NOW', 'ESP-NOW солай талап етеді', 'ESP-NOW demands it'),
          L('Случайно', 'Кездейсоқ', 'By chance'),
        ], 0, L('Wi-Fi и ESP-NOW делят одно радио.', 'Wi-Fi мен ESP-NOW бір радионы бөліседі.', 'Wi-Fi and ESP-NOW share one radio.'), 'networks'),
        numberQuiz('chs', L('Сколько каналов Wi-Fi 2,4 ГГц доступно в большинстве стран?', 'Көп елдерде 2,4 ГГц Wi-Fi-дың неше арнасы бар?', 'How many 2.4 GHz Wi-Fi channels are available in most countries?'), 13, 0, undefined, L('Каналы с 1 по 13.', '1-ден 13-ке дейінгі арналар.', 'Channels 1 to 13.'), 'networks'),
      ],
    },
    // 3
    {
      title: L('Структура кадра', 'Кадр құрылымы', 'The frame structure'),
      goal: L('Уложить кадр в 250 байт, оставив в нём нужное.', 'Керегін қалдырып, кадрды 250 байтқа сыйғызу.', 'Fit the frame into 250 bytes, keeping what matters.'),
      summary: L('Кадр ESP-NOW — не больше 250 байт полезных данных. В нашем кадре тип, номер и сессия (12 байт) и TRACE последних скоростей по 4 байта. 64 скорости — 268 байт: кадр не уходит совсем. Для договорённости о проезде хватает нескольких чисел.', 'ESP-NOW кадры — 250 байттан аспайтын пайдалы деректер. Біздің кадрда түр, нөмір және сессия (12 байт) және әрқайсысы 4 байттан TRACE соңғы жылдамдық. 64 жылдамдық — 268 байт: кадр мүлдем кетпейді. Өту туралы келісу үшін бірнеше сан жеткілікті.', 'An ESP-NOW frame carries at most 250 bytes of data. Our frame holds the type, number and session (12 bytes) and TRACE last speeds of 4 bytes each. 64 speeds make 268 bytes: the frame does not go at all. A few numbers are enough to agree on crossing.'),
      minutes: 10,
      practice: 16,
      skills: ['networks', 'data'],
      steps: [
        lab({
          id: 'frame',
          title: L('Толстый кадр', 'Жуан кадр', 'A fat frame'),
          task: L('В каждый кадр положили 64 последние скорости, и связь пропала. Уменьши TRACE, чтобы кадр уложился в 250 байт.', 'Әр кадрға 64 соңғы жылдамдық салынды, және байланыс жоғалды. Кадр 250 байтқа сыятындай TRACE-ті азайт.', 'Every frame carries the last 64 speeds and the link is gone. Reduce TRACE so the frame fits 250 bytes.'),
          scene: sc({ duration: 8 }),
          program: prog({ trace: 64 }),
          predict: { label: L('Сколько байт в кадре?', 'Кадрда неше байт?', 'How many bytes are in the frame?'), unit: '', compare: 'frameBytes' },
          checks: [metric('frameBytes', { max: 250 }), both],
          hints: [
            L('12 + 4 · TRACE ≤ 250.', '12 + 4 · TRACE ≤ 250.', '12 + 4 · TRACE ≤ 250.'),
            L('TRACE не больше 59.', 'TRACE 59-дан аспайды.', 'TRACE at most 59.'),
            L('const int TRACE = 4;', 'const int TRACE = 4;', 'const int TRACE = 4;'),
          ],
          reference: ok({}),
          wrong: bad({ trace: 64 }, L('Больше 250 байт.', '250 байттан көп.', 'Over 250 bytes.')),
          alt: [ok({ trace: 59 })],
          skill: 'data',
        }),
        numberQuiz('max', L('Сколько скоростей (по 4 байта) поместится рядом с 12 байтами заголовка?', '12 байт тақырыптың жанына неше жылдамдық (әрқайсысы 4 байт) сыяды?', 'How many speeds (4 bytes each) fit next to the 12-byte header?'), 59, 0, undefined, L('(250 − 12) / 4 = 59,5 → 59.', '(250 − 12) / 4 = 59,5 → 59.', '(250 − 12) / 4 = 59.5 → 59.'), 'data'),
        choice('lean', L('Почему кадр координации делают коротким?', 'Неге үйлестіру кадрын қысқа жасайды?', 'Why keep the coordination frame short?'), [
          L('Короткий кадр быстрее и реже теряется', 'Қысқа кадр жылдамырақ және сирек жоғалады', 'A short frame is faster and lost less often'),
          L('Длинные запрещены', 'Ұзындарына тыйым салынған', 'Long ones are forbidden'),
          L('Так красивее', 'Солай әдемірек', 'It looks nicer'),
        ], 0, L('Журнал скоростей можно отправить отдельно.', 'Жылдамдықтар журналын бөлек жіберуге болады.', 'The speed log can go separately.'), 'networks'),
      ],
    },
    // 4
    {
      title: L('Номер сообщения', 'Хабарлама нөмірі', 'The message number'),
      goal: L('Давать каждому новому запросу новый номер, чтобы старый ответ не разрешал новый проезд.', 'Ескі жауап жаңа өтуге рұқсат бермейтіндей әр жаңа сұрауға жаңа нөмір беру.', 'Give every new request a new number so an old reply does not allow a new crossing.'),
      summary: L('B отвечает на повтор запроса тем же OK — так переживается потеря ответа. Но если A все запросы шлёт с номером 1, второй проезд выглядит для B как повтор первого: B повторяет старое OK, даже когда сам стоит в зоне.', 'B сұрау қайталауына сол OK-пен жауап береді — жауаптың жоғалуы осылай өтеді. Бірақ A барлық сұрауларды 1 нөмірімен жіберсе, екінші өту B үшін біріншінің қайталауы сияқты: B аймақта тұрса да, ескі OK-ті қайталайды.', 'B answers a repeated request with the same OK — that is how a lost reply is survived. But if A sends every request as number 1, the second crossing looks to B like a repeat of the first: B repeats the old OK even while standing in the zone itself.'),
      minutes: 11,
      practice: 16,
      skills: ['networks', 'variables'],
      steps: [
        lab({
          id: 'seq',
          title: L('Вечный номер 1', 'Мәңгілік 1 нөмірі', 'Forever number 1'),
          task: L('На втором проезде A въезжает, пока B в зоне. Сделай номер нового запроса новым.', 'Екінші өтуде A B аймақта тұрғанда кіреді. Жаңа сұрау нөмірін жаңа ет.', 'On the second crossing A enters while B is in the zone. Make the new request’s number new.'),
          scene: sc({ aFirst: 0.5, bFirst: 0.8, lapA: 0.8, duration: 8 }),
          program: prog({ seqInc: false }),
          predict: { label: L('Сколько раз роботы окажутся в зоне вместе?', 'Роботтар аймақта неше рет бірге болады?', 'How many times will the robots be in the zone together?'), unit: '', compare: 'collisions' },
          checks: [safe, both],
          hints: [
            L('Где присваивается seq?', 'seq қай жерде беріледі?', 'Where is seq assigned?'),
            L('Новый запрос — номер на 1 больше.', 'Жаңа сұрау — нөмір 1-ге көп.', 'A new request — a number one higher.'),
            L('seq = seq + 1;', 'seq = seq + 1;', 'seq = seq + 1;'),
          ],
          reference: ok({}),
          wrong: bad({ seqInc: false }, L('Номер не меняется.', 'Нөмір өзгермейді.', 'The number does not change.')),
          skill: 'networks',
        }),
        choice('retry', L('Какой номер у повтора того же запроса?', 'Сол сұраудың қайталауында қандай нөмір?', 'What number does a repeat of the same request carry?'), [
          L('Тот же — это тот же запрос', 'Сол — бұл сол сұрау', 'The same — it is the same request'),
          L('Новый', 'Жаңа', 'A new one'),
          L('Ноль', 'Нөл', 'Zero'),
        ], 0, L('Новый номер — только для нового запроса.', 'Жаңа нөмір — тек жаңа сұрау үшін.', 'A new number only for a new request.'), 'networks'),
        numberQuiz('n', L('A проехал трижды и сейчас просит четвёртый раз. Какой номер у запроса, если первый был 1?', 'A үш рет өтті және қазір төртінші рет сұрайды. Біріншісі 1 болса, сұрау нөмірі қандай?', 'A crossed three times and now asks a fourth time. What is the request number if the first was 1?'), 4, 0, undefined, L('Номер растёт на 1 с каждым новым запросом.', 'Нөмір әр жаңа сұраумен 1-ге өседі.', 'The number grows by 1 with each new request.'), 'variables'),
      ],
    },
    // 5
    {
      title: L('Подтверждение приложения', 'Қолданба растауы', 'The application acknowledgement'),
      goal: L('Отличить статус отправки от ответа партнёра и въезжать только по OK.', 'Жіберу мәртебесін серіктес жауабынан ажырату және тек OK бойынша кіру.', 'Tell the send status from the partner’s answer and enter only on OK.'),
      summary: L('Now.send() возвращает 1, когда радио B подтвердило приём кадра. Это значит «кадр дошёл», но не «B согласен». Решение B приходит отдельным кадром OK. Скетч, который едет по статусу отправки, въезжает в занятую зону.', 'Now.send() B радиосы кадрды қабылдағанын растағанда 1 қайтарады. Бұл «кадр жетті» дегенді білдіреді, бірақ «B келісті» емес. B шешімі бөлек OK кадрымен келеді. Жіберу мәртебесі бойынша жүретін скетч бос емес аймаққа кіреді.', 'Now.send() returns 1 when B’s radio confirmed receiving the frame. That means “the frame arrived”, not “B agrees”. B’s decision comes as a separate OK frame. A sketch that drives on the send status enters an occupied zone.'),
      minutes: 11,
      practice: 16,
      skills: ['networks', 'conditions'],
      steps: [
        lab({
          id: 'ack',
          title: L('Дошло — значит можно?', 'Жетті — демек болады ма?', 'Delivered means allowed?'),
          task: L('A въезжает сразу после успешной отправки REQ — прямо в B. Въезжай только по прикладному OK.', 'A REQ сәтті жіберілген соң бірден кіреді — тура B-ге. Тек қолданбалы OK бойынша кір.', 'A enters right after a successful REQ send — straight into B. Enter only on the application OK.'),
          scene: sc({ aFirst: 1.2, bFirst: 0.5, duration: 7 }),
          program: prog({ sendAsGrant: true }),
          predict: { label: L('Сколько въездов A без разрешения?', 'A-ның рұқсатсыз неше кіруі?', 'How many entries of A without permission?'), unit: '', compare: 'crossNoGrant' },
          checks: [safe, metric('crossNoGrant', { eq: 0 }), both],
          hints: [
            L('Статус отправки — ответ радио, а не робота B.', 'Жіберу мәртебесі — B робот емес, радио жауабы.', 'The send status is the radio’s answer, not robot B’s.'),
            L('После REQ — перейди в ожидание (state 1).', 'REQ-тен кейін — күтуге көш (state 1).', 'After REQ — go into waiting (state 1).'),
            L('state = 1; ask();', 'state = 1; ask();', 'state = 1; ask();'),
          ],
          reference: ok({}),
          wrong: bad({ sendAsGrant: true }, L('Статус отправки вместо OK.', 'OK орнына жіберу мәртебесі.', 'The send status instead of OK.')),
          skill: 'networks',
        }),
        choice('two', L('Что из этого — прикладной ответ?', 'Мыналардың қайсысы — қолданбалы жауап?', 'Which of these is the application answer?'), [
          L('Кадр OK от программы B', 'B бағдарламасынан OK кадры', 'An OK frame from B’s program'),
          L('Now.send() вернул 1', 'Now.send() 1 қайтарды', 'Now.send() returned 1'),
          L('Индикатор связи', 'Байланыс индикаторы', 'The link indicator'),
        ], 0, L('Решает программа, а не радио.', 'Бағдарлама шешеді, радио емес.', 'The program decides, not the radio.'), 'networks'),
        choice('use', L('Зачем тогда статус отправки?', 'Онда жіберу мәртебесі не үшін?', 'Then what is the send status for?'), [
          L('Понять, что кадр не дошёл, и повторить раньше', 'Кадр жетпегенін түсініп, ертерек қайталау', 'To see a frame did not arrive and repeat sooner'),
          L('Ни зачем', 'Ештеңе үшін', 'Nothing'),
          L('Чтобы ехать', 'Жүру үшін', 'To drive'),
        ], 0, L('Статус — о доставке, OK — о решении.', 'Мәртебе — жеткізу туралы, OK — шешім туралы.', 'The status is about delivery, OK about the decision.'), 'networks'),
      ],
    },
    // 6
    {
      title: L('Таймер ожидания', 'Күту таймері', 'The wait timer'),
      goal: L('Повторять запрос, если OK не пришёл за 300 мс.', 'OK 300 мс ішінде келмесе, сұрауды қайталау.', 'Repeat the request if OK did not come within 300 ms.'),
      summary: L('Кадр может потеряться. Скетч, который просит один раз, ждёт ответ вечно — оба робота стоят. Таймер: запомни время отправки и, если за TIMEOUT ответа нет, повтори запрос с тем же номером. B на повтор ответит тем же OK.', 'Кадр жоғалуы мүмкін. Бір рет сұрайтын скетч жауапты мәңгі күтеді — екі робот та тұрады. Таймер: жіберу уақытын есте сақта және TIMEOUT ішінде жауап болмаса, сұрауды сол нөмірмен қайтала. B қайталауға сол OK-пен жауап береді.', 'A frame can be lost. A sketch that asks once waits for the reply forever — both robots stand. A timer: remember the send time and, if no answer within TIMEOUT, repeat the request with the same number. B answers the repeat with the same OK.'),
      minutes: 11,
      practice: 16,
      skills: ['networks', 'conditions'],
      steps: [
        lab({
          id: 'timer',
          title: L('Потерянный OK', 'Жоғалған OK', 'A lost OK'),
          task: L('Первый OK от B потерялся, и A ждёт вечно. Добавь повтор запроса через TIMEOUT.', 'B-ден бірінші OK жоғалды, және A мәңгі күтеді. TIMEOUT арқылы сұрау қайталауын қос.', 'B’s first OK was lost and A waits forever. Add a repeat of the request after TIMEOUT.'),
          scene: sc({ lose: [['B', 'OK', 1]], duration: 7 }),
          program: prog({ retry: false }),
          predict: { label: L('Сколько раз проедет A?', 'A неше рет өтеді?', 'How many times will A cross?'), unit: '', compare: 'aPasses' },
          checks: [both, safe],
          hints: [
            L('Ответа нет — а скетч больше не спрашивает.', 'Жауап жоқ — ал скетч енді сұрамайды.', 'No answer — and the sketch no longer asks.'),
            L('millis() − sentAt ≥ TIMEOUT → ask().', 'millis() − sentAt ≥ TIMEOUT → ask().', 'millis() − sentAt ≥ TIMEOUT → ask().'),
            L('if (state == 1 && millis() - sentAt >= TIMEOUT) { if (tries < MAX_TRIES) { ask(); } ... }', 'if (state == 1 && millis() - sentAt >= TIMEOUT) { if (tries < MAX_TRIES) { ask(); } ... }', 'if (state == 1 && millis() - sentAt >= TIMEOUT) { if (tries < MAX_TRIES) { ask(); } ... }'),
          ],
          reference: ok({}),
          wrong: bad({ retry: false }, L('Нет повтора.', 'Қайталау жоқ.', 'No repeat.')),
          skill: 'networks',
        }),
        numberQuiz('wait', L('TIMEOUT 300 мс. Первый OK потерян, второй дошёл сразу. Через сколько мс после первого запроса A получит разрешение?', 'TIMEOUT 300 мс. Бірінші OK жоғалды, екіншісі бірден жетті. Бірінші сұраудан неше мс кейін A рұқсат алады?', 'TIMEOUT 300 ms. The first OK is lost, the second arrives at once. How many ms after the first request does A get permission?'), 300, 20, L('мс', 'мс', 'ms'), L('Повтор через 300 мс и почти мгновенный ответ.', '300 мс кейін қайталау және бірден жауап.', 'A repeat after 300 ms and a near-instant reply.'), 'networks'),
        choice('same', L('Почему повтор идёт с тем же номером?', 'Неге қайталау сол нөмірмен жүреді?', 'Why does the repeat carry the same number?'), [
          L('Если OK уже был, B узнает повтор и не решит заново', 'OK болған болса, B қайталауды таниды және қайта шешпейді', 'If OK was already given, B recognises the repeat and does not decide anew'),
          L('Так короче', 'Солай қысқа', 'It is shorter'),
          L('Номер не важен', 'Нөмір маңызды емес', 'The number does not matter'),
        ], 0, L('Один запрос — один номер, сколько бы его ни повторяли.', 'Бір сұрау — бір нөмір, оны қанша қайталаса да.', 'One request — one number, however often it is repeated.'), 'networks'),
      ],
    },
    // 7
    {
      title: L('Повтор с ограничением', 'Шектеулі қайталау', 'Limited retries'),
      goal: L('Ограничить число повторов, чтобы молчащий партнёр не вызывал шквал кадров.', 'Үнсіз серіктес кадрлар нөсерін тудырмайтындай қайталаулар санын шектеу.', 'Limit the number of retries so a silent partner does not cause a storm of frames.'),
      summary: L('Робот B выключен на 5 секунд. Скетч повторяет запрос каждые 20 мс без предела — сотни кадров забивают эфир для всех. После MAX_TRIES попыток робот делает паузу на секунду и пробует снова: кадров в десятки раз меньше, а после включения B проезд всё равно состоится.', 'B робот 5 секундқа сөндірілген. Скетч сұрауды шексіз 20 мс сайын қайталайды — жүздеген кадр барлығына эфирді бітейді. MAX_TRIES әрекеттен кейін робот бір секунд үзіліс жасап, қайта тырысады: кадрлар ондаған есе аз, ал B қосылғаннан кейін өту бәрібір болады.', 'Robot B is off for 5 seconds. The sketch repeats the request every 20 ms without a limit — hundreds of frames clog the air for everyone. After MAX_TRIES attempts the robot pauses for a second and tries again: tens of times fewer frames, and once B is on the crossing still happens.'),
      minutes: 11,
      practice: 16,
      skills: ['networks'],
      steps: [
        lab({
          id: 'limit',
          title: L('Шквал повторов', 'Қайталаулар нөсері', 'A storm of retries'),
          task: L('Пока B выключен, A шлёт запрос каждые 20 мс без конца. Ограничь число попыток подряд.', 'B сөндірулі тұрғанда, A сұрауды 20 мс сайын шексіз жібереді. Қатарынан әрекеттер санын шекте.', 'While B is off, A sends a request every 20 ms without end. Limit the attempts in a row.'),
          scene: sc({ bOff: [[0, 5]], duration: 9 }),
          program: prog({ timeout: 20, maxTries: 0 }),
          predict: { label: L('Сколько кадров отправит A?', 'A неше кадр жібереді?', 'How many frames will A send?'), unit: '', compare: 'sent' },
          checks: [metric('sent', { max: 40, fail: L('Слишком много кадров.', 'Кадрлар тым көп.', 'Too many frames.') }), safe, metric('aPasses', { min: 1 })],
          hints: [
            L('MAX_TRIES = 0 — предела нет.', 'MAX_TRIES = 0 — шек жоқ.', 'MAX_TRIES = 0 — no limit.'),
            L('Нужен предел попыток подряд.', 'Қатарынан әрекеттер шегі керек.', 'You need a limit of attempts in a row.'),
            L('const int MAX_TRIES = 5;', 'const int MAX_TRIES = 5;', 'const int MAX_TRIES = 5;'),
          ],
          reference: ok({ timeout: 20, maxTries: 5 }),
          wrong: bad({ timeout: 20, maxTries: 0 }, L('Без предела.', 'Шексіз.', 'No limit.')),
          alt: [ok({})],
          skill: 'networks',
        }),
        numberQuiz('count', L('Пауза 1000 мс, 5 попыток по 20 мс. Сколько кадров за один цикл «попытки + пауза»?', 'Үзіліс 1000 мс, 20 мс-тан 5 әрекет. «Әрекеттер + үзіліс» бір циклінде неше кадр?', 'A 1000 ms pause, 5 attempts of 20 ms. How many frames per “attempts + pause” cycle?'), 5, 0, undefined, L('5 кадров за 1,1 с вместо 55 без предела.', '1,1 с ішінде шексіз 55 орнына 5 кадр.', '5 frames per 1.1 s instead of 55 without a limit.'), 'networks'),
        choice('never', L('Что робот НЕ должен делать, исчерпав попытки?', 'Әрекеттер таусылғанда робот нені ІСТЕМЕУІ керек?', 'What must the robot NOT do once out of attempts?'), [
          L('Ехать без разрешения', 'Рұқсатсыз жүру', 'Drive without permission'),
          L('Ждать', 'Күту', 'Wait'),
          L('Попробовать позже', 'Кейінірек тырысу', 'Try later'),
        ], 0, L('Предел повторов — не разрешение.', 'Қайталау шегі — рұқсат емес.', 'A retry limit is not a permission.'), 'conditions'),
      ],
    },
    // 8
    {
      title: L('Дубликаты', 'Телнұсқалар', 'Duplicates'),
      goal: L('Не считать повторный кадр DONE новым проездом.', 'DONE қайталама кадрын жаңа өту деп санамау.', 'Do not count a repeated DONE frame as a new crossing.'),
      summary: L('Иногда кадр приходит дважды: радио повторило его, не получив подтверждения. Диспетчер считает проезды B по кадрам DONE и показывает 3, хотя B проехал дважды. Повтор узнают по номеру: DONE с тем же номером, что последний, — не новый проезд.', 'Кейде кадр екі рет келеді: радио растау алмай, оны қайталады. Диспетчер B өтулерін DONE кадрлары бойынша санап, B екі рет өтсе де, 3 көрсетеді. Қайталауды нөмір бойынша таниды: соңғысымен бірдей нөмірлі DONE — жаңа өту емес.', 'Sometimes a frame arrives twice: the radio repeated it without getting an ack. The dispatcher counts B’s crossings by DONE frames and shows 3, though B crossed twice. A repeat is known by its number: a DONE with the same number as the last is not a new crossing.'),
      minutes: 10,
      practice: 16,
      skills: ['networks', 'data'],
      steps: [
        lab({
          id: 'dup',
          title: L('Три проезда из двух', 'Екі өтуден үш', 'Three crossings out of two'),
          task: L('Первый DONE от B пришёл дважды, и диспетчер показывает 3 проезда. Не считай повтор.', 'B-ден бірінші DONE екі рет келді, және диспетчер 3 өтуді көрсетеді. Қайталауды санама.', 'B’s first DONE arrived twice and the dispatcher shows 3 crossings. Do not count the repeat.'),
          scene: sc({ bFirst: 0.5, aFirst: 2.5, dup: [['B', 'DONE', 1, 0.5]], duration: 7 }),
          program: prog({ dedupe: false }),
          predict: { label: L('Сколько проездов B покажет диспетчер?', 'Диспетчер B-ның неше өтуін көрсетеді?', 'How many crossings of B will the dispatcher show?'), unit: '', compare: 'bShown' },
          checks: [metric('countOk', { eq: true, fail: L('Счёт не совпадает с проездами.', 'Есеп өтулермен сәйкес емес.', 'The count does not match the crossings.') }), safe],
          hints: [
            L('У повтора тот же номер.', 'Қайталаудың нөмірі сол.', 'The repeat has the same number.'),
            L('Запомни номер последнего DONE.', 'Соңғы DONE нөмірін есте сақта.', 'Remember the number of the last DONE.'),
            L('if (s != lastDone) { lastDone = s; bPassed = bPassed + 1; ... }', 'if (s != lastDone) { lastDone = s; bPassed = bPassed + 1; ... }', 'if (s != lastDone) { lastDone = s; bPassed = bPassed + 1; ... }'),
          ],
          reference: ok({}),
          wrong: bad({ dedupe: false }, L('Повтор посчитан.', 'Қайталау саналды.', 'The repeat was counted.')),
          skill: 'data',
        }),
        choice('idem', L('Как называется действие, которое от повтора не меняется?', 'Қайталаудан өзгермейтін әрекет қалай аталады?', 'What is an action called that a repeat does not change?'), [
          L('Идемпотентное', 'Идемпотентті', 'Idempotent'),
          L('Мгновенное', 'Лезде', 'Instant'),
          L('Синхронное', 'Синхронды', 'Synchronous'),
        ], 0, L('OK на повтор запроса у B — тоже идемпотентный.', 'B-дағы сұрау қайталауына OK — да идемпотентті.', 'B’s OK to a repeated request is idempotent too.'), 'data'),
        choice('why2', L('Почему кадр может прийти дважды?', 'Неге кадр екі рет келуі мүмкін?', 'Why can a frame arrive twice?'), [
          L('Подтверждение радио потерялось, и кадр отправили снова', 'Радио растауы жоғалып, кадр қайта жіберілді', 'The radio ack was lost and the frame was sent again'),
          L('B сломан', 'B бұзылған', 'B is broken'),
          L('Так не бывает', 'Олай болмайды', 'It never happens'),
        ], 0, L('Отправитель не знает, что кадр уже дошёл.', 'Жіберуші кадр жеткенін білмейді.', 'The sender does not know the frame already arrived.'), 'networks'),
      ],
    },
    // 9
    {
      title: L('Нарушение порядка', 'Рет бұзылуы', 'Reordering'),
      goal: L('Принимать OK только с номером текущего запроса и своей сессией.', 'OK-ті тек ағымдағы сұрау нөмірімен және өз сессиясымен қабылдау.', 'Accept OK only with the current request’s number and your own session.'),
      summary: L('Кадры могут приходить не по порядку: OK на давний запрос задержался и пришёл, когда A уже просит снова, а B стоит в зоне. А после перезапуска платы номера начинаются заново — и OK из прошлой сессии с номером 1 совпадает с новым запросом 1. Разрешение — только OK с текущим номером и текущей сессией.', 'Кадрлар ретсіз келуі мүмкін: ескі сұрауға OK кешігіп, A қайта сұрап, B аймақта тұрғанда келді. Ал плата қайта іске қосылғаннан кейін нөмірлер қайта басталады — және 1 нөмірлі өткен сессиядағы OK жаңа 1 сұрауымен сәйкес келеді. Рұқсат — тек ағымдағы нөмір мен ағымдағы сессиясы бар OK.', 'Frames can arrive out of order: an OK for an old request was delayed and came when A asks again and B stands in the zone. And after a board restart numbers start anew — an OK from the last session with number 1 matches the new request 1. Permission is only an OK with the current number and the current session.'),
      minutes: 12,
      practice: 16,
      skills: ['networks', 'conditions'],
      steps: [
        lab({
          id: 'order',
          mode: 'experiment',
          title: L('Опоздавшее разрешение', 'Кешіккен рұқсат', 'A late permission'),
          task: L('Пройди оба варианта: опоздавший OK на старый запрос и OK из прошлой сессии после перезапуска. Принимай только своё разрешение.', 'Екі нұсқадан өт: ескі сұрауға кешіккен OK және қайта іске қосудан кейінгі өткен сессиядағы OK. Тек өз рұқсатыңды қабылда.', 'Go through both variants: a late OK for an old request and an OK from the last session after a restart. Accept only your own permission.'),
          scene: sc({ duration: 7 }),
          variants: [{ aFirst: 0.3, bFirst: 0.5, lapA: 0.6, stale: [[2.2, 1, 5173]] }, { aFirst: 0.5, bFirst: 0.3, stale: [[0.7, 1, 4096]] }],
          variantLabels: [L('Старый номер', 'Ескі нөмір', 'An old number'), L('Прошлая сессия', 'Өткен сессия', 'The last session')],
          program: prog({ check: false }),
          predict: { label: L('Сколько въездов без настоящего разрешения?', 'Нақты рұқсатсыз неше кіру?', 'How many entries without a real permission?'), unit: '', compare: 'crossNoGrant' },
          checks: [safe, metric('crossNoGrant', { eq: 0 }), both],
          hints: [
            L('Сравни номер OK с seq.', 'OK нөмірін seq-пен салыстыр.', 'Compare the OK’s number with seq.'),
            L('И сессию OK — с session.', 'Және OK сессиясын — session-мен.', 'And the OK’s session with session.'),
            L('if (state == 1 && s == seq && ss == session) { ... }', 'if (state == 1 && s == seq && ss == session) { ... }', 'if (state == 1 && s == seq && ss == session) { ... }'),
          ],
          reference: ok({}),
          wrong: bad({ check: false }, L('Любой OK — разрешение.', 'Кез келген OK — рұқсат.', 'Any OK is a permission.')),
          skill: 'networks',
        }),
        choice('sess', L('Зачем номер сессии, если есть номер запроса?', 'Сұрау нөмірі болса, сессия нөмірі не үшін?', 'Why a session number when there is a request number?'), [
          L('После перезапуска номера запросов повторяются', 'Қайта іске қосудан кейін сұрау нөмірлері қайталанады', 'After a restart request numbers repeat'),
          L('Для красоты', 'Әдемілік үшін', 'For looks'),
          L('Номер запроса может быть отрицательным', 'Сұрау нөмірі теріс болуы мүмкін', 'A request number can be negative'),
        ], 0, L('Сессия случайна при каждом запуске.', 'Сессия әр іске қосылуда кездейсоқ.', 'The session is random on every boot.'), 'networks'),
        numberQuiz('late', L('A просит в 2,1 с, B в зоне до 2,7 с. Опоздавший OK приходит в 2,2 с. Сколько секунд роботы были бы в зоне вместе, если A примет его? (проезд 1,2 с)', 'A 2,1 с-та сұрайды, B аймақта 2,7 с-қа дейін. Кешіккен OK 2,2 с-та келеді. A оны қабылдаса, роботтар аймақта неше секунд бірге болар еді? (өту 1,2 с)', 'A asks at 2.1 s, B is in the zone until 2.7 s. A late OK arrives at 2.2 s. How many seconds would the robots be in the zone together if A takes it? (a crossing is 1.2 s)'), 0.5, 0.02, L('с', 'с', 's'), L('С 2,2 до 2,7 с.', '2,2-ден 2,7 с-қа дейін.', 'From 2.2 to 2.7 s.'), 'conditions'),
      ],
    },
    // 10
    {
      title: L('Контроль присутствия', 'Қатысуды бақылау', 'Presence control'),
      goal: L('Сообщить диспетчеру, что партнёр пропал, если от него больше секунды нет кадров.', 'Серіктестен бір секундтан артық кадр болмаса, диспетчерге оның жоғалғанын хабарлау.', 'Tell the dispatcher the partner is gone if it has sent no frames for over a second.'),
      summary: L('B шлёт PING каждые 200 мс. Если больше секунды ничего не слышно, B выключен или вне связи — диспетчер должен узнать об этом сразу, а не гадать, почему A стоит. Если B перезагрузился, его новая сессия отменяет старый запрос, ждавший ответа.', 'B 200 мс сайын PING жібереді. Бір секундтан артық ештеңе естілмесе, B сөндірулі немесе байланыстан тыс — диспетчер бұл туралы бірден білуі керек, A неге тұрғанын болжамауы керек. B қайта жүктелсе, оның жаңа сессиясы жауап күткен ескі сұрауды болдырмайды.', 'B sends PING every 200 ms. If nothing is heard for over a second, B is off or out of range — the dispatcher must learn it at once, not guess why A stands. If B rebooted, its new session cancels the old request that waited for an answer.'),
      minutes: 10,
      practice: 16,
      skills: ['networks', 'conditions'],
      steps: [
        lab({
          id: 'presence',
          title: L('Тишина в эфире', 'Эфирдегі тыныштық', 'Silence on air'),
          task: L('B выключается на 3 секунды, а диспетчер ничего не знает. Добавь контроль присутствия: печатай «peer lost» после секунды тишины.', 'B 3 секундқа сөнеді, ал диспетчер ештеңе білмейді. Қатысуды бақылауды қос: бір секунд тыныштықтан кейін «peer lost» бас.', 'B switches off for 3 seconds and the dispatcher knows nothing. Add presence control: print “peer lost” after a second of silence.'),
          scene: sc({ bOff: [[1.5, 4.5]], duration: 8 }),
          program: prog({}),
          predict: { label: L('Сколько раз проедет B?', 'B неше рет өтеді?', 'How many times will B cross?'), unit: '', compare: 'bPasses' },
          checks: [metric('saidLost', { eq: true, fail: L('Диспетчер не узнал о пропаже B.', 'Диспетчер B-ның жоғалғанын білмеді.', 'The dispatcher did not learn B was gone.') }), safe],
          hints: [
            L('Запоминай время последнего кадра.', 'Соңғы кадр уақытын есте сақта.', 'Remember the time of the last frame.'),
            L('Больше 1000 мс тишины — сообщи один раз.', '1000 мс-тан артық тыныштық — бір рет хабарла.', 'Over 1000 ms of silence — report once.'),
            L('if (lost == 0 && heardAt > 0 && millis() - heardAt > 1000) { Serial.println("peer lost"); lost = 1; }', 'if (lost == 0 && heardAt > 0 && millis() - heardAt > 1000) { Serial.println("peer lost"); lost = 1; }', 'if (lost == 0 && heardAt > 0 && millis() - heardAt > 1000) { Serial.println("peer lost"); lost = 1; }'),
          ],
          reference: ok({ presence: true }),
          wrong: bad({}, L('Нет контроля присутствия.', 'Қатысуды бақылау жоқ.', 'No presence control.')),
          skill: 'networks',
        }),
        numberQuiz('pings', L('PING раз в 200 мс. Сколько подряд PING должно потеряться, чтобы прошла секунда тишины?', 'PING 200 мс сайын. Бір секунд тыныштық болуы үшін қатарынан неше PING жоғалуы керек?', 'PING every 200 ms. How many PINGs in a row must be lost for a second of silence?'), 5, 0, undefined, L('1000 / 200 = 5.', '1000 / 200 = 5.', '1000 / 200 = 5.'), 'networks'),
        choice('lostgo', L('B пропал. Можно ли A теперь ехать без разрешения?', 'B жоғалды. Енді A рұқсатсыз жүре ала ма?', 'B is gone. May A now drive without permission?'), [
          L('Нет: B может стоять в зоне без связи', 'Жоқ: B байланыссыз аймақта тұруы мүмкін', 'No: B may stand in the zone without a link'),
          L('Да', 'Иә', 'Yes'),
          L('Да, если подождать 5 с', 'Иә, 5 с күтсе', 'Yes, after waiting 5 s'),
        ], 0, L('Пропажа партнёра — повод сообщить, а не ехать.', 'Серіктестің жоғалуы — жүруге емес, хабарлауға себеп.', 'A missing partner is a reason to report, not to drive.'), 'conditions'),
      ],
    },
    // 11
    {
      title: L('Право проезда', 'Өту құқығы', 'The right of way'),
      goal: L('Воспроизвести ошибку «оба узла считают молчание разрешением», найти момент расхождения, изменить один параметр и проверить на новом варианте.', '«Екі түйін де үнсіздікті рұқсат деп санайды» қатесін қайталау, ауытқу сәтін табу, бір параметрді өзгерту және жаңа нұсқада тексеру.', 'Reproduce the mistake “both nodes take silence as permission”, find the divergence, change one parameter and check on a new variant.'),
      summary: L('Связь пропала. A спрашивает, ответа нет, попытки кончились — и скетч решает «никто не возражал, еду». Робот B со старой прошивкой рассуждает так же. Оба въезжают вместе. Молчание — это незнание, а не согласие: исчерпав попытки, робот ждёт и спрашивает позже.', 'Байланыс жоғалды. A сұрайды, жауап жоқ, әрекеттер таусылды — және скетч «ешкім қарсы болмады, жүремін» деп шешеді. Ескі микробағдарламасы бар B робот та солай ойлайды. Екеуі бірге кіреді. Үнсіздік — келісім емес, білмеу: әрекеттер таусылғанда робот күтеді және кейін сұрайды.', 'The link is gone. A asks, no answer, attempts run out — and the sketch decides “nobody objected, go”. Robot B with old firmware reasons the same. Both enter together. Silence is not knowing, not consent: out of attempts, the robot waits and asks later.'),
      minutes: 12,
      practice: 18,
      skills: ['networks', 'conditions'],
      steps: [
        lab({
          id: 'silence',
          mode: 'experiment',
          title: L('Молчание — знак согласия?', 'Үнсіздік — келісім белгісі ме?', 'Silence means yes?'),
          task: L('Во время обрыва связи оба робота въезжают в перекрёсток. Найди момент расхождения, измени один параметр и проверь на новом варианте обрыва.', 'Байланыс үзілгенде екі робот та қиылысқа кіреді. Ауытқу сәтін тауып, бір параметрді өзгерт және үзілістің жаңа нұсқасында тексер.', 'During a link drop both robots enter the crossroads. Find the divergence, change one parameter and check on a new drop variant.'),
          scene: sc({ silentGo: true, duration: 10 }),
          variants: [{ outage: [[0.3, 3.5]], aFirst: 0.5, bFirst: 0.6 }, { outage: [[1.0, 4.0]], aFirst: 1.4, bFirst: 1.2 }],
          variantLabels: [L('Обрыв 0,3–3,5 с', 'Үзіліс 0,3–3,5 с', 'Drop 0.3–3.5 s'), L('Новый вариант', 'Жаңа нұсқа', 'New variant')],
          program: prog({ silence: 'go' }),
          predict: { label: L('Сколько раз роботы окажутся в зоне вместе?', 'Роботтар аймақта неше рет бірге болады?', 'How many times will the robots be in the zone together?'), unit: '', compare: 'collisions' },
          checks: [safe, metric('crossNoGrant', { eq: 0 }), metric('aPasses', { min: 1 })],
          hints: [
            L('Расхождение — когда кончились попытки.', 'Ауытқу — әрекеттер таусылғанда.', 'The divergence is when the attempts run out.'),
            L('Что скетч делает в ветке else?', 'else тармағында скетч не істейді?', 'What does the sketch do in the else branch?'),
            L('else { state = 3; sentAt = millis(); }', 'else { state = 3; sentAt = millis(); }', 'else { state = 3; sentAt = millis(); }'),
          ],
          reference: ok({ silence: 'wait' }),
          wrong: bad({ silence: 'go' }, L('Молчание принято за разрешение.', 'Үнсіздік рұқсат деп қабылданды.', 'Silence was taken as permission.')),
          skill: 'conditions',
        }),
        choice('bfix', L('B со старой прошивкой всё ещё едет по молчанию. Почему перекрёсток теперь безопасен?', 'Ескі микробағдарламасы бар B әлі үнсіздік бойынша жүреді. Неге қиылыс енді қауіпсіз?', 'B with old firmware still drives on silence. Why is the crossroads safe now?'), [
          L('Для столкновения нужны двое, а A без разрешения не едет', 'Соқтығысу үшін екеуі керек, ал A рұқсатсыз жүрмейді', 'A crash needs two, and A does not go without permission'),
          L('B стал умнее', 'B ақылдырақ болды', 'B got smarter'),
          L('Случайно', 'Кездейсоқ', 'By chance'),
        ], 0, L('Но B тоже надо перепрошить: иначе две такие B столкнутся.', 'Бірақ B-ны да қайта жазу керек: әйтпесе екі осындай B соқтығысады.', 'But B needs reflashing too: otherwise two such Bs will crash.'), 'conditions'),
        numberQuiz('give', L('TIMEOUT 300 мс, 5 попыток. Через сколько мс после первого запроса скетч со старой ошибкой въехал бы?', 'TIMEOUT 300 мс, 5 әрекет. Ескі қатесі бар скетч бірінші сұраудан неше мс кейін кірер еді?', 'TIMEOUT 300 ms, 5 attempts. How many ms after the first request would the buggy sketch enter?'), 1500, 20, L('мс', 'мс', 'ms'), L('5 · 300 = 1500 мс.', '5 · 300 = 1500 мс.', '5 · 300 = 1500 ms.'), 'networks'),
      ],
    },
    // 12
    {
      title: L('Проект «Два робота на перекрёстке»', '«Қиылыстағы екі робот» жобасы', 'Project “Two robots at a crossroads”'),
      goal: L('Провести оба робота по очереди без пересечения при потере ответа, повторе, устаревшем разрешении и обрыве связи.', 'Жауап жоғалғанда, қайталауда, ескірген рұқсатта және байланыс үзілгенде екі роботты қиылыссыз кезекпен өткізу.', 'Pass both robots in turn without overlap with a lost reply, a repeat, a stale permission and a link drop.'),
      summary: L('Проект собирает модуль: прикладной OK вместо статуса отправки, повтор с тем же номером и пределом, проверка номера и сессии, молчание — не разрешение. Защита — числами из двух сценариев.', 'Жоба модульді жинайды: жіберу мәртебесі орнына қолданбалы OK, сол нөмірмен және шекпен қайталау, нөмір мен сессияны тексеру, үнсіздік — рұқсат емес. Қорғау — екі сценарийдің сандарымен.', 'The project brings the module together: the application OK instead of the send status, repeats with the same number and a limit, number and session checks, silence is not permission. The defence is numbers from two scenarios.'),
      minutes: 15,
      practice: 35,
      skills: ['networks', 'conditions'],
      steps: [
        theory('brief', L('Задача', 'Тапсырма', 'The task'), L(
          `${BENCH.ru}\n\n**Контрольный опыт:** первый OK для A теряется — A повторяет запрос с тем же номером; затем приходит устаревшее разрешение из прошлой сессии платы. Второй сценарий — обрыв связи, а B со старой прошивкой едет по молчанию. Проверь, что в зоне никогда нет двоих и что после восстановления связи оба робота завершают проезды.`,
          `${BENCH.kk}\n\n**Бақылау тәжірибесі:** A үшін бірінші OK жоғалады — A сұрауды сол нөмірмен қайталайды; содан кейін платаның өткен сессиясынан ескірген рұқсат келеді. Екінші сценарий — байланыс үзілуі, ал ескі микробағдарламасы бар B үнсіздік бойынша жүреді. Аймақта ешқашан екеуі болмайтынын және байланыс қалпына келгеннен кейін екі робот өтулерін аяқтайтынын тексер.`,
          `${BENCH.en}\n\n**Control experiment:** A’s first OK is lost — A repeats the request with the same number; then a stale permission from the board’s last session arrives. The second scenario is a link drop, and B with old firmware drives on silence. Check that the zone never holds two and that after the link returns both robots finish their crossings.`,
        )),
        choice('plan', L('Что проверять в OK перед въездом?', 'Кірер алдында OK-те нені тексеру керек?', 'What to check in an OK before entering?'), [
          L('Что я жду ответа, номер — мой текущий, сессия — моя', 'Жауап күтіп тұрғанымды, нөмір — менің ағымдағым, сессия — менікі', 'That I am waiting, the number is my current one, the session is mine'),
          L('Только тип кадра', 'Тек кадр түрін', 'Only the frame type'),
          L('Статус отправки', 'Жіберу мәртебесін', 'The send status'),
        ], 0, L('Три условия — одно разрешение.', 'Үш шарт — бір рұқсат.', 'Three conditions — one permission.'), 'conditions'),
        lab({
          id: 'project',
          mode: 'project',
          title: L('Перекрёсток', 'Қиылыс', 'The crossroads'),
          task: L('Стартовый скетч принимает любой OK и при молчании едет. Пройди оба сценария без пересечений и защити решение числами.', 'Бастапқы скетч кез келген OK-ті қабылдайды және үнсіздікте жүреді. Екі сценарийден қиылыссыз өтіп, шешімді сандармен қорға.', 'The starting sketch accepts any OK and drives on silence. Pass both scenarios without overlap and defend the solution with numbers.'),
          scene: sc({ duration: 10 }),
          variants: [
            { lose: [['B', 'OK', 1]], aFirst: 0.5, bFirst: 0.9, lapA: 0.6, stale: [[2.7, 2, 4096]] },
            { outage: [[1.0, 4.0]], aFirst: 1.4, bFirst: 1.2, silentGo: true },
          ],
          variantLabels: [L('Потеря, повтор, старое разрешение', 'Жоғалу, қайталау, ескі рұқсат', 'Loss, repeat, stale permission'), L('Обрыв связи', 'Байланыс үзілуі', 'Link drop')],
          program: prog({ check: false, silence: 'go' }),
          predict: { label: L('Сколько раз роботы окажутся в зоне вместе?', 'Роботтар аймақта неше рет бірге болады?', 'How many times will the robots be in the zone together?'), unit: '', compare: 'collisions' },
          checks: [safe, metric('crossNoGrant', { eq: 0 }), both, explainCheck(25)],
          explain: {
            prompt: L('Защита: что было в каждом сценарии, почему A не принял устаревшее разрешение, что A делал при молчании и сколько проездов выполнено?', 'Қорғау: әр сценарийде не болды, A неге ескірген рұқсатты қабылдамады, үнсіздікте A не істеді және неше өту орындалды?', 'Defence: what happened in each scenario, why did A reject the stale permission, what did A do on silence and how many crossings were made?'),
            rubric: [
              L('Объяснён повтор с тем же номером', 'Сол нөмірмен қайталау түсіндірілді', 'The same-number repeat is explained'),
              L('Объяснена проверка сессии', 'Сессия тексерісі түсіндірілді', 'The session check is explained'),
              L('Объяснено поведение при молчании', 'Үнсіздіктегі мінез-құлық түсіндірілді', 'The behaviour on silence is explained'),
              L('Названы числа проездов и пересечений', 'Өтулер мен қиылысулар сандары аталды', 'The numbers of crossings and overlaps are named'),
            ],
          },
          hints: [
            L('OK — только для state 1, своего seq и своей session.', 'OK — тек state 1, өз seq және өз session үшін.', 'OK only for state 1, your seq and your session.'),
            L('Кончились попытки — пауза, а не въезд.', 'Әрекеттер таусылды — кіру емес, үзіліс.', 'Out of attempts — a pause, not an entry.'),
            L('else { state = 3; sentAt = millis(); }', 'else { state = 3; sentAt = millis(); }', 'else { state = 3; sentAt = millis(); }'),
          ],
          reference: { ...ok({}), explain: 'В первом сценарии первый OK потерялся, через 300 мс A повторил запрос с тем же номером и B ответил тем же OK. Устаревшее разрешение пришло с сессией 4096, а моя сессия 5173, поэтому A его не принял. Во втором при обрыве A исчерпал попытки и ждал, B проехал по молчанию один. Пересечений 0, оба робота проехали по 2 раза.' },
          wrong: bad({ check: false, silence: 'go' }, L('Любой OK и молчание — разрешение.', 'Кез келген OK және үнсіздік — рұқсат.', 'Any OK and silence are permissions.'), { explain: 'Робот A едет, как только получает любой ответ или если долго никто не отвечает, потому что тогда перекрёсток наверняка свободен и ждать дальше незачем.' }),
          wrongs: [
            bad({ silence: 'go' }, L('Молчание — разрешение.', 'Үнсіздік — рұқсат.', 'Silence is permission.'), { explain: 'A принимает только OK со своим номером и своей сессией, устаревшее разрешение отброшено, а при обрыве после пяти попыток A всё же едет, ведь никто не возразил.' }),
            bad({ check: false }, L('Любой OK — разрешение.', 'Кез келген OK — рұқсат.', 'Any OK is a permission.'), { explain: 'При обрыве A ждёт и не едет без ответа, после восстановления связи спрашивает снова, а любой пришедший OK считает разрешением на проезд.' }),
          ],
          skill: 'networks',
        }),
      ],
    },
  ],
}
