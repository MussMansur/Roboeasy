/** E05 "Bluetooth Low Energy" — the ble scene (a phone joystick drives a virtual motor on an ESP32 over BLE). */

import { L, type L3, type ModuleSrc, choice, explainCheck, lab, metric, numberQuiz, select, theory } from '../lib'

// ── The peripheral sketch, one switch per typical mistake ───────────────────
interface B {
  name?: string
  svc?: string
  chr?: string
  props?: string
  /** read: update the value in loop (true) or only once in setup */
  value?: boolean
  /** notify: never, every loop, or every N ms */
  notify?: false | 'loop' | number
  limit?: boolean
  signed?: boolean
  /** ms without contact → stop (0 = none) */
  deadline?: number
  /** the deadline clears only the output target (true) or the command itself */
  outOnly?: boolean
  reset?: boolean
  /** at most STEP per 20 ms tick (0 = jump) */
  step?: number
}
const ble = (o: B = {}): string => {
  const step = o.step ?? 0
  const dl = o.deadline ?? 300
  const L: string[] = []
  L.push(`const int LIMIT = 100;          // the command range is -LIMIT…LIMIT`)
  L.push(`const long DEADLINE = ${dl};      // ms without contact → rest${dl ? '' : ' (0 = never)'}`)
  L.push(`const int STEP = ${step};             // the drive changes by at most STEP per tick${step ? '' : ' (0 = at once)'}`)
  L.push(`int cmd = 0;          // the last command from the phone`)
  L.push(`int out = 0;          // what the drive gets`)
  L.push(`unsigned long lastSeen = 0;`)
  if (o.notify && o.notify !== 'loop') L.push(`unsigned long lastNotify = 0;`)
  L.push('', 'void setup() {', '  Serial.begin(115200);')
  L.push(`  if (!Ble.begin("${o.name ?? 'RoboEasy'}")) {`, '    Serial.println("no BLE on this chip");', '  }')
  L.push(`  Ble.service("${o.svc ?? 'FFE0'}");`)
  L.push(`  Ble.characteristic("${o.chr ?? 'FFE1'}", ${o.props ?? 'READ + WRITE + NOTIFY'});`)
  if (o.value === false) L.push('  Ble.setValue(out);')
  L.push('}', '', 'void loop() {')
  if (o.reset) L.push('  if (Ble.newSession()) {', '    cmd = 0;                  // a new session starts from rest', '  }')
  L.push('  if (Ble.connected()) {', '    lastSeen = millis();', '  }')
  L.push('  if (Ble.written()) {', '    int b = Ble.byteAt(0);')
  if (o.signed ?? true) L.push('    if (b > 127) {', '      b = b - 256;            // one signed byte: 200 means -56', '    }')
  L.push(o.limit ?? true ? '    cmd = constrain(b, -LIMIT, LIMIT);' : '    cmd = b;')
  L.push('  }')
  L.push('  int target = cmd;')
  if (dl) {
    if (o.outOnly) L.push('  if (millis() - lastSeen > DEADLINE) {', '    target = 0;               // the link is lost: rest', '    out = 0;', '  }')
    else L.push('  if (millis() - lastSeen > DEADLINE) {', '    cmd = 0;                  // the link is lost: rest', '    target = 0;', '    out = 0;', '  }')
  }
  if (step) L.push('  if (target > out + STEP) {', '    out = out + STEP;', '  } else if (target < out - STEP) {', '    out = out - STEP;', '  } else {', '    out = target;', '  }')
  else L.push('  out = target;')
  L.push('  Drive.set(out);')
  if (o.value !== false) L.push('  Ble.setValue(out);')
  if (o.notify === 'loop') L.push('  Ble.notify(out);')
  else if (o.notify) L.push(`  if (Ble.subscribed() && millis() - lastNotify >= ${o.notify}) {`, '    Ble.notify(out);', '    lastNotify = millis();', '  }')
  L.push('  delay(20);', '}', '')
  return L.join('\n')
}

const prog = (o: B) => ({ lang: 'arduino' as const, start: ble(o) })
const ok = (o: B, more: Record<string, unknown> = {}) => ({ config: { program: ble(o) }, ...more })
const bad = (o: B, why: L3, more: Record<string, unknown> = {}) => ({ config: { program: ble(o) }, why, ...more })
const sc = (extra: Record<string, unknown>) => ({ kind: 'ble', ...extra })

/** The phone session: a few joystick positions, a read, a drop and a new session. */
const RIDE = [[0.6, 'write', 60], [1.2, 'write', -50], [1.8, 'read'], [2.2, 'write', 40], [2.6, 'drop'], [3.2, 'reconnect'], [3.7, 'write', 20]]
const RIDE2 = [[0.5, 'write', 80], [1.1, 'write', -30], [1.6, 'read'], [2.0, 'write', -70], [2.5, 'drop'], [3.0, 'reconnect'], [3.9, 'write', 10]]
const GOOD: B = { notify: 50, step: 10, reset: true }

const chipSel = select('chip', L('Чип', 'Чип', 'Chip'), [
  { value: 'devkit', label: L('ESP32 (WROOM-32)', 'ESP32 (WROOM-32)', 'ESP32 (WROOM-32)') },
  { value: 's2', label: L('ESP32-S2', 'ESP32-S2', 'ESP32-S2') },
  { value: 's3', label: L('ESP32-S3', 'ESP32-S3', 'ESP32-S3') },
  { value: 'c3', label: L('ESP32-C3', 'ESP32-C3', 'ESP32-C3') },
])
const roleSel = select('role', L('Роль платы', 'Плата рөлі', 'Board role'), [
  { value: 'central', label: L('центральное (ищет и подключается)', 'орталық (іздейді және қосылады)', 'central (scans and connects)') },
  { value: 'peripheral', label: L('периферийное (рекламирует и ждёт)', 'перифериялық (жарнамалайды және күтеді)', 'peripheral (advertises and waits)') },
])

const BENCH: L3 = L(
  'Телефон — центральное устройство: ищет платы по сервису FFE0, подключается, находит характеристику FFE1, подписывается на уведомления и пишет положение ручки одним байтом со знаком. ESP32 — периферийное устройство: рекламирует себя, принимает команду и передаёт её виртуальному приводу Drive.set() (−100…100). Скетч крутится раз в 20 мс.',
  'Телефон — орталық құрылғы: платаларды FFE0 сервисі бойынша іздейді, қосылады, FFE1 сипаттамасын табады, хабарламаларға жазылады және тұтқа күйін таңбасы бар бір байтпен жазады. ESP32 — перифериялық құрылғы: өзін жарнамалайды, команданы қабылдап, оны Drive.set() виртуалды жетегіне береді (−100…100). Скетч 20 мс сайын айналады.',
  'The phone is the central: it scans for boards by the service FFE0, connects, finds the characteristic FFE1, subscribes to notifications and writes the stick position as one signed byte. The ESP32 is the peripheral: it advertises, takes the command and passes it to the virtual drive Drive.set() (−100…100). The sketch loops every 20 ms.',
)

export const E05: ModuleSrc = {
  code: 'E05',
  family: 'esp32',
  track: 'esp-lab-e05',
  icon: 'Radar',
  color: 'var(--blk-events)',
  title: L('Bluetooth Low Energy', 'Bluetooth Low Energy', 'Bluetooth Low Energy'),
  description: L(
    'Беспроводная ручка управления на BLE: поддержка BLE у чипа, роли устройств, рекламный пакет, сервис и характеристика, чтение, подписка на уведомления, запись команды, формат байтов, частота уведомлений и обрыв сессии.',
    'BLE арқылы сымсыз басқару тұтқасы: чиптің BLE қолдауы, құрылғы рөлдері, жарнама пакеті, сервис пен сипаттама, оқу, хабарламаларға жазылу, команда жазу, байт пішімі, хабарлама жиілігі және сессия үзілуі.',
    'A wireless BLE control stick: BLE support of the chip, device roles, the advertising packet, service and characteristic, reading, subscribing to notifications, writing a command, the byte format, notification rate and a lost session.',
  ),
  prerequisites: [],
  after: ['esp-lab-e01'],
  route: L('ESP32: связь и сеть', 'ESP32: байланыс және желі', 'ESP32: links and networks'),
  units: [L('Наблюдаем и строим модель', 'Бақылаймыз және модель құрамыз', 'Observe and model'), L('Собираем и программируем', 'Жинаймыз және бағдарламалаймыз', 'Build and program'), L('Испытываем и защищаем проект', 'Сынаймыз және жобаны қорғаймыз', 'Test and defend the project')],
  sim: 'ble: учебная BLE-библиотека на ESP32 и телефон-центральное устройство — профили чипов (ESP32 BLE 4.2, S3 и C3 BLE 5.0, у S2 BLE нет), рекламный пакет 31 байт (без UUID сервиса телефон плату не находит), сервис FFE0 и характеристика FFE1 со свойствами, чтение, подписка, очередь уведомлений на 4 с одним событием связи раз в 30 мс, запись одним байтом со знаком, обрыв и новая сессия; привод −100…100, плавность — наибольший рост |команды| за такт',
  project: { pass: 'Ручка управляет приводом плавно (рост не больше 10 за такт), через 300 мс после обрыва привод в покое, новая сессия начинается с нуля — на двух сценариях', catch: 'Старое положение ручки применяется при новой сессии, а привод крутится после обрыва' },
  lessons: [
    // 1
    {
      title: L('Поддержка BLE у выбранного чипа', 'Таңдалған чиптің BLE қолдауы', 'BLE support of the chosen chip'),
      goal: L('Выбрать чип ESP32, на котором вообще есть BLE.', 'BLE бар ESP32 чипін таңдау.', 'Choose an ESP32 chip that has BLE at all.'),
      summary: L('Не у каждого ESP32 есть Bluetooth. Классический ESP32 умеет BLE 4.2 и классический Bluetooth, ESP32-S3 и ESP32-C3 — только BLE 5.0, а у ESP32-S2 Bluetooth нет совсем: Ble.begin() вернёт 0. Чип проверяют до того, как писать скетч.', 'Әр ESP32-де Bluetooth жоқ. Классикалық ESP32 BLE 4.2 және классикалық Bluetooth біледі, ESP32-S3 пен ESP32-C3 — тек BLE 5.0, ал ESP32-S2-де Bluetooth мүлдем жоқ: Ble.begin() 0 қайтарады. Чипті скетч жазбас бұрын тексереді.', 'Not every ESP32 has Bluetooth. The classic ESP32 does BLE 4.2 and classic Bluetooth, the ESP32-S3 and ESP32-C3 only BLE 5.0, and the ESP32-S2 has no Bluetooth at all: Ble.begin() returns 0. Check the chip before writing the sketch.'),
      minutes: 8,
      practice: 18,
      skills: ['networks'],
      steps: [
        theory('bench', L('Стенд', 'Стенд', 'The bench'), BENCH),
        choice('classic', L('Какой чип умеет и BLE, и классический Bluetooth?', 'Қай чип BLE-ді де, классикалық Bluetooth-ты да біледі?', 'Which chip does both BLE and classic Bluetooth?'), [
          L('Классический ESP32', 'Классикалық ESP32', 'The classic ESP32'),
          L('ESP32-S3', 'ESP32-S3', 'ESP32-S3'),
          L('ESP32-C3', 'ESP32-C3', 'ESP32-C3'),
        ], 0, L('S3 и C3 — только BLE 5.0.', 'S3 және C3 — тек BLE 5.0.', 'The S3 and C3 have BLE 5.0 only.'), 'networks'),
        lab({
          id: 'chip',
          title: L('Чип без BLE', 'BLE жоқ чип', 'A chip without BLE'),
          task: L('Плата на ESP32-S2 молчит: телефон её не видит. Выбери чип, у которого есть BLE.', 'ESP32-S2 платасы үнсіз: телефон оны көрмейді. BLE бар чипті таңда.', 'The ESP32-S2 board is silent: the phone does not see it. Choose a chip that has BLE.'),
          scene: sc({ duration: 1 }),
          controls: [chipSel],
          start: { chip: 's2' },
          checks: [metric('bleOk', { eq: true, fail: L('У этого чипа нет BLE.', 'Бұл чипте BLE жоқ.', 'This chip has no BLE.') }), metric('found', { eq: true })],
          hints: [
            L('S2 — чип только с Wi-Fi.', 'S2 — тек Wi-Fi бар чип.', 'The S2 is a Wi-Fi-only chip.'),
            L('Подойдёт классический ESP32, S3 или C3.', 'Классикалық ESP32, S3 немесе C3 жарайды.', 'The classic ESP32, the S3 or the C3 will do.'),
            L('Выбери ESP32-S3.', 'ESP32-S3 таңда.', 'Choose the ESP32-S3.'),
          ],
          reference: { config: { chip: 's3' } },
          wrong: { config: { chip: 's2' }, why: L('Нет BLE.', 'BLE жоқ.', 'No BLE.') },
          alt: [{ config: { chip: 'c3' } }],
          skill: 'networks',
        }),
      ],
    },
    // 2
    {
      title: L('Роли устройств', 'Құрылғы рөлдері', 'Device roles'),
      goal: L('Назначить плате роль, при которой телефон может к ней подключиться.', 'Телефон оған қосыла алатын рөлді платаға тағайындау.', 'Give the board the role that lets the phone connect to it.'),
      summary: L('В BLE одно устройство рекламирует себя и ждёт — это периферийное. Другое ищет и подключается — центральное. Телефон всегда ищет, поэтому ручке-приводу нужна роль периферийного устройства. Два центральных друг друга не найдут.', 'BLE-де бір құрылғы өзін жарнамалап, күтеді — бұл перифериялық. Екіншісі іздеп, қосылады — орталық. Телефон әрқашан іздейді, сондықтан жетек-тұтқаға перифериялық құрылғы рөлі керек. Екі орталық бір-бірін таппайды.', 'In BLE one device advertises and waits — the peripheral. The other scans and connects — the central. The phone always scans, so the drive needs the peripheral role. Two centrals never find each other.'),
      minutes: 8,
      practice: 18,
      skills: ['networks'],
      steps: [
        choice('who', L('Кто начинает соединение в BLE?', 'BLE-де қосылуды кім бастайды?', 'Who starts a BLE connection?'), [
          L('Центральное устройство', 'Орталық құрылғы', 'The central'),
          L('Периферийное', 'Перифериялық', 'The peripheral'),
          L('Тот, кто включился первым', 'Бірінші қосылғаны', 'Whoever powered up first'),
        ], 0, L('Периферийное только рекламирует себя.', 'Перифериялық тек өзін жарнамалайды.', 'The peripheral only advertises.'), 'networks'),
        lab({
          id: 'role',
          title: L('Две ищущие стороны', 'Екі іздеуші жақ', 'Two scanning sides'),
          task: L('Плата настроена как центральное устройство, и телефон её не находит. Поменяй роль.', 'Плата орталық құрылғы ретінде бапталған, телефон оны таппайды. Рөлді ауыстыр.', 'The board is set up as a central and the phone cannot find it. Change the role.'),
          scene: sc({ duration: 1, chip: 'devkit' }),
          controls: [roleSel],
          start: { role: 'central' },
          checks: [metric('connected', { eq: true, fail: L('Телефон не подключился.', 'Телефон қосылмады.', 'The phone did not connect.') })],
          hints: [
            L('Кто из двоих рекламирует себя?', 'Екеуінің қайсысы өзін жарнамалайды?', 'Which of the two advertises?'),
            L('Телефон — центральное устройство.', 'Телефон — орталық құрылғы.', 'The phone is the central.'),
            L('Плата — периферийное.', 'Плата — перифериялық.', 'The board is the peripheral.'),
          ],
          reference: { config: { role: 'peripheral' } },
          wrong: { config: { role: 'central' }, why: L('Обе стороны ищут.', 'Екі жақ та іздейді.', 'Both sides scan.') },
          skill: 'networks',
        }),
        choice('many', L('Может ли телефон держать связь с двумя платами сразу?', 'Телефон екі платамен бірден байланыс ұстай ала ма?', 'Can the phone keep links to two boards at once?'), [
          L('Да, центральное может вести несколько соединений', 'Иә, орталық бірнеше қосылым жүргізе алады', 'Yes, a central can hold several connections'),
          L('Нет, только одно', 'Жоқ, тек біреу', 'No, only one'),
          L('Только если обе — центральные', 'Екеуі де орталық болса ғана', 'Only if both are centrals'),
        ], 0, L('Так телефон управляет, например, двумя моделями.', 'Солай телефон, мысалы, екі модельді басқарады.', 'That is how a phone runs, say, two models.'), 'networks'),
      ],
    },
    // 3
    {
      title: L('Рекламный пакет', 'Жарнама пакеті', 'The advertising packet'),
      goal: L('Уложить имя и сервис в рекламный пакет 31 байт, чтобы телефон нашёл плату по сервису.', 'Телефон платаны сервис бойынша табуы үшін атау мен сервисті 31 байт жарнама пакетіне сыйғызу.', 'Fit the name and service into the 31-byte advertising packet so the phone finds the board by its service.'),
      summary: L('Рекламный пакет BLE — 31 байт: флаги (3 байта), имя (2 + длина имени) и UUID сервиса (4 байта для 16-битного). Длинное имя вытесняет UUID, и телефон, который ищет платы по сервису, такую плату пропускает.', 'BLE жарнама пакеті — 31 байт: жалаушалар (3 байт), атау (2 + атау ұзындығы) және сервис UUID (16 биттік үшін 4 байт). Ұзын атау UUID-ті ығыстырады, және сервис бойынша іздейтін телефон мұндай платаны өткізіп жібереді.', 'A BLE advertising packet is 31 bytes: flags (3 bytes), the name (2 + name length) and the service UUID (4 bytes for a 16-bit one). A long name pushes the UUID out, and the phone that scans by service skips such a board.'),
      minutes: 10,
      practice: 16,
      skills: ['networks', 'data'],
      steps: [
        lab({
          id: 'adv',
          title: L('Слишком длинное имя', 'Тым ұзын атау', 'Too long a name'),
          task: L('Плата называется «RoboEasy-Drive-Controller-2026», и телефон её не находит. Сократи имя, чтобы пакет уложился в 31 байт.', 'Плата «RoboEasy-Drive-Controller-2026» деп аталады, және телефон оны таппайды. Пакет 31 байтқа сыйатындай атауды қысқарт.', 'The board is called “RoboEasy-Drive-Controller-2026” and the phone cannot find it. Shorten the name so the packet fits 31 bytes.'),
          scene: sc({ duration: 1 }),
          program: prog({ ...GOOD, name: 'RoboEasy-Drive-Controller-2026' }),
          predict: { label: L('Сколько байт займёт пакет?', 'Пакет неше байт алады?', 'How many bytes will the packet take?'), unit: '', compare: 'advBytes' },
          checks: [metric('advBytes', { max: 31 }), metric('found', { eq: true, fail: L('Телефон не нашёл плату.', 'Телефон платаны таппады.', 'The phone did not find the board.') })],
          hints: [
            L('3 + 2 + длина имени + 4 ≤ 31.', '3 + 2 + атау ұзындығы + 4 ≤ 31.', '3 + 2 + name length + 4 ≤ 31.'),
            L('Имя — не длиннее 22 символов.', 'Атау — 22 таңбадан аспауы керек.', 'The name — at most 22 characters.'),
            L('Ble.begin("RoboEasy");', 'Ble.begin("RoboEasy");', 'Ble.begin("RoboEasy");'),
          ],
          reference: ok(GOOD),
          wrong: bad({ ...GOOD, name: 'RoboEasy-Drive-Controller-2026' }, L('UUID не влез.', 'UUID сыймады.', 'The UUID did not fit.')),
          skill: 'networks',
        }),
        numberQuiz('maxname', L('Какая наибольшая длина имени, если в пакете ещё флаги и 16-битный UUID?', 'Пакетте жалаушалар мен 16 биттік UUID болса, атаудың ең үлкен ұзындығы қандай?', 'What is the longest name if the packet also holds the flags and a 16-bit UUID?'), 22, 0, undefined, L('31 − 3 − 2 − 4 = 22 символа.', '31 − 3 − 2 − 4 = 22 таңба.', '31 − 3 − 2 − 4 = 22 characters.'), 'data'),
        choice('filter', L('Почему телефон ищет по сервису, а не по имени?', 'Неге телефон атау бойынша емес, сервис бойынша іздейді?', 'Why does the phone scan by service, not by name?'), [
          L('Сервис говорит, что плата умеет; имя может быть любым', 'Сервис плата не істей алатынын айтады; атау кез келген болуы мүмкін', 'The service says what the board can do; the name can be anything'),
          L('Имя не передаётся', 'Атау берілмейді', 'The name is not sent'),
          L('Так быстрее', 'Солай жылдамырақ', 'It is faster'),
        ], 0, L('Имя — для человека, сервис — для программы.', 'Атау — адам үшін, сервис — бағдарлама үшін.', 'The name is for people, the service for programs.'), 'networks'),
      ],
    },
    // 4
    {
      title: L('Поиск сервиса', 'Сервисті іздеу', 'Finding the service'),
      goal: L('Объявить сервис с тем UUID, который ищет приложение.', 'Қосымша іздейтін UUID-пен сервис жариялау.', 'Declare the service with the UUID the app looks for.'),
      summary: L('Сервис — это папка с данными устройства, у неё есть номер UUID. Приложение ручки ищет сервис FFE0. Если скетч объявил FFF0, плата рекламирует чужой сервис, и приложение её не видит, хотя Bluetooth работает.', 'Сервис — құрылғы деректері бар бума, оның UUID нөмірі бар. Тұтқа қосымшасы FFE0 сервисін іздейді. Скетч FFF0 жарияласа, плата бөтен сервисті жарнамалайды, және Bluetooth жұмыс істесе де, қосымша оны көрмейді.', 'A service is a folder of the device’s data with a UUID number. The stick app looks for the service FFE0. If the sketch declares FFF0, the board advertises a foreign service and the app does not see it, though Bluetooth works.'),
      minutes: 9,
      practice: 17,
      skills: ['networks'],
      steps: [
        choice('tree', L('Как устроены данные BLE-устройства?', 'BLE құрылғысының деректері қалай құрылған?', 'How are a BLE device’s data organised?'), [
          L('Сервисы, в них — характеристики со значениями', 'Сервистер, оларда — мәндері бар сипаттамалар', 'Services holding characteristics with values'),
          L('Один общий буфер', 'Бір ортақ буфер', 'One common buffer'),
          L('Список файлов', 'Файлдар тізімі', 'A list of files'),
        ], 0, L('Сервис — папка, характеристика — ячейка в ней.', 'Сервис — бума, сипаттама — ондағы ұяшық.', 'A service is a folder, a characteristic a cell in it.'), 'networks'),
        lab({
          id: 'svc',
          title: L('Чужой сервис', 'Бөтен сервис', 'A foreign service'),
          task: L('Плата рекламирует себя, но приложение ручки её не находит. Исправь UUID сервиса.', 'Плата өзін жарнамалайды, бірақ тұтқа қосымшасы оны таппайды. Сервис UUID-ін түзет.', 'The board advertises, but the stick app does not find it. Fix the service UUID.'),
          scene: sc({ duration: 1 }),
          program: prog({ ...GOOD, svc: 'FFF0' }),
          checks: [metric('serviceOk', { eq: true, fail: L('Сервис не найден.', 'Сервис табылмады.', 'The service was not found.') })],
          hints: [
            L('Приложение ищет FFE0.', 'Қосымша FFE0 іздейді.', 'The app looks for FFE0.'),
            L('Одна буква в UUID.', 'UUID-дегі бір әріп.', 'One letter of the UUID.'),
            L('Ble.service("FFE0");', 'Ble.service("FFE0");', 'Ble.service("FFE0");'),
          ],
          reference: ok(GOOD),
          wrong: bad({ ...GOOD, svc: 'FFF0' }, L('Не тот UUID.', 'Басқа UUID.', 'The wrong UUID.')),
          skill: 'networks',
        }),
        choice('uuid16', L('Сколько байт занимает 16-битный UUID в рекламном пакете вместе с заголовком?', '16 биттік UUID жарнама пакетінде тақырыппен бірге неше байт алады?', 'How many bytes does a 16-bit UUID take in the packet with its header?'), [
          L('4', '4', '4'),
          L('2', '2', '2'),
          L('16', '16', '16'),
        ], 0, L('2 байта номер + 2 байта длина и тип.', 'Нөмірге 2 байт + ұзындық пен түрге 2 байт.', '2 bytes of number + 2 bytes of length and type.'), 'data'),
      ],
    },
    // 5
    {
      title: L('Характеристика', 'Сипаттама', 'The characteristic'),
      goal: L('Дать характеристике свойства, которые нужны ручке: чтение, запись и уведомления.', 'Сипаттамаға тұтқаға керек қасиеттерді беру: оқу, жазу және хабарламалар.', 'Give the characteristic the properties the stick needs: read, write and notify.'),
      summary: L('Характеристика FFE1 — ячейка, через которую идут данные. Её свойства говорят телефону, что с ней можно делать: READ — прочитать, WRITE — записать, NOTIFY — подписаться на изменения. Если указан только READ, телефон не сможет отправить команду.', 'FFE1 сипаттамасы — деректер өтетін ұяшық. Оның қасиеттері телефонға онымен не істеуге болатынын айтады: READ — оқу, WRITE — жазу, NOTIFY — өзгерістерге жазылу. Тек READ көрсетілсе, телефон команда жібере алмайды.', 'The characteristic FFE1 is the cell the data go through. Its properties tell the phone what it may do: READ — read it, WRITE — write it, NOTIFY — subscribe to changes. With READ only, the phone cannot send a command.'),
      minutes: 9,
      practice: 17,
      skills: ['networks'],
      steps: [
        lab({
          id: 'props',
          title: L('Только чтение', 'Тек оқу', 'Read only'),
          task: L('Телефон подключается, но ручка не двигает привод. Дай характеристике нужные свойства.', 'Телефон қосылады, бірақ тұтқа жетекті қозғалтпайды. Сипаттамаға керек қасиеттерді бер.', 'The phone connects, but the stick does not move the drive. Give the characteristic the needed properties.'),
          scene: sc({ events: RIDE, duration: 2 }),
          program: prog({ ...GOOD, props: 'READ' }),
          predict: { label: L('Сколько записей ручки дойдёт до платы?', 'Тұтқаның неше жазбасы платаға жетеді?', 'How many stick writes will reach the board?'), unit: '', compare: 'writes' },
          checks: [metric('charOk', { eq: true, fail: L('Характеристика не подходит ручке.', 'Сипаттама тұтқаға сай емес.', 'The characteristic does not suit the stick.') }), metric('writes', { min: 2 })],
          hints: [
            L('Ручка пишет и слушает уведомления.', 'Тұтқа жазады және хабарламаларды тыңдайды.', 'The stick writes and listens to notifications.'),
            L('Свойства складываются: READ + WRITE + NOTIFY.', 'Қасиеттер қосылады: READ + WRITE + NOTIFY.', 'Properties add up: READ + WRITE + NOTIFY.'),
            L('Ble.characteristic("FFE1", READ + WRITE + NOTIFY);', 'Ble.characteristic("FFE1", READ + WRITE + NOTIFY);', 'Ble.characteristic("FFE1", READ + WRITE + NOTIFY);'),
          ],
          reference: ok(GOOD),
          wrong: bad({ ...GOOD, props: 'READ' }, L('Нет записи.', 'Жазу жоқ.', 'No write.')),
          wrongs: [bad({ ...GOOD, props: 'READ + WRITE' }, L('Нет уведомлений.', 'Хабарламалар жоқ.', 'No notifications.'))],
          skill: 'networks',
        }),
        numberQuiz('sum', L('READ = 1, WRITE = 2, NOTIFY = 4. Какое число у READ + WRITE + NOTIFY?', 'READ = 1, WRITE = 2, NOTIFY = 4. READ + WRITE + NOTIFY саны қандай?', 'READ = 1, WRITE = 2, NOTIFY = 4. What number is READ + WRITE + NOTIFY?'), 7, 0, undefined, L('1 + 2 + 4 = 7: каждое свойство — свой бит.', '1 + 2 + 4 = 7: әр қасиет — өз биті.', '1 + 2 + 4 = 7: each property is its own bit.'), 'data'),
        choice('bits', L('Почему свойства — степени двойки?', 'Неге қасиеттер — екінің дәрежелері?', 'Why are properties powers of two?'), [
          L('Сумма однозначно показывает, какие включены', 'Қосынды қайсысы қосылғанын бір мәнді көрсетеді', 'The sum shows unambiguously which are on'),
          L('Так короче писать', 'Солай қысқа жазылады', 'It is shorter to write'),
          L('Случайно', 'Кездейсоқ', 'By chance'),
        ], 0, L('7 = 1 + 2 + 4 и никак иначе.', '7 = 1 + 2 + 4 және басқаша емес.', '7 = 1 + 2 + 4 and nothing else.'), 'data'),
      ],
    },
    // 6
    {
      title: L('Чтение значения', 'Мәнді оқу', 'Reading the value'),
      goal: L('Сделать так, чтобы телефон при чтении получал текущую скорость привода.', 'Телефон оқығанда жетектің ағымдағы жылдамдығын алатындай ету.', 'Make the phone get the drive’s current speed when it reads.'),
      summary: L('Чтение возвращает то значение, которое плата последней положила в характеристику через setValue(). Если сделать это один раз в setup(), телефон всегда читает 0, даже когда привод крутится. Значение обновляют в loop() вместе с приводом.', 'Оқу плата setValue() арқылы сипаттамаға соңғы салған мәнді қайтарады. Мұны setup()-та бір рет жасаса, жетек айналса да, телефон әрқашан 0 оқиды. Мәнді loop()-та жетекпен бірге жаңартады.', 'A read returns the value the board last put into the characteristic with setValue(). Done once in setup(), the phone always reads 0, even while the drive turns. Update the value in loop() along with the drive.'),
      minutes: 9,
      practice: 17,
      skills: ['networks', 'variables'],
      steps: [
        lab({
          id: 'read',
          title: L('Всегда ноль', 'Әрқашан нөл', 'Always zero'),
          task: L('Телефон читает скорость на 1,8 с и получает 0, хотя привод крутится на −50. Исправь.', 'Телефон 1,8 с-та жылдамдықты оқып, 0 алады, бірақ жетек −50-де айналып тұр. Түзет.', 'The phone reads the speed at 1.8 s and gets 0, though the drive runs at −50. Fix it.'),
          scene: sc({ events: RIDE, duration: 2 }),
          program: prog({ ...GOOD, value: false }),
          predict: { label: L('На сколько прочитанное отличается от скорости?', 'Оқылған мән жылдамдықтан қаншаға өзгеше?', 'How far is the read value from the speed?'), unit: '', compare: 'readErr' },
          checks: [metric('readErr', { max: 2 })],
          hints: [
            L('setValue() вызывается только в setup().', 'setValue() тек setup()-та шақырылады.', 'setValue() is called only in setup().'),
            L('Перенеси его в loop(), после Drive.set().', 'Оны loop()-қа, Drive.set()-тен кейін ауыстыр.', 'Move it into loop(), after Drive.set().'),
            L('Ble.setValue(out);', 'Ble.setValue(out);', 'Ble.setValue(out);'),
          ],
          reference: ok(GOOD),
          wrong: bad({ ...GOOD, value: false }, L('Значение не обновляется.', 'Мән жаңармайды.', 'The value is not updated.')),
          skill: 'networks',
        }),
        choice('poll', L('Телефон хочет видеть скорость 10 раз в секунду. Чем плохо читать её 10 раз в секунду?', 'Телефон жылдамдықты секундына 10 рет көргісі келеді. Оны секундына 10 рет оқудың несі жаман?', 'The phone wants the speed 10 times a second. What is bad about reading it 10 times a second?'), [
          L('Каждое чтение — запрос и ответ, вдвое больше обменов', 'Әр оқу — сұрау мен жауап, алмасу екі есе көп', 'Each read is a request and a reply, twice the exchanges'),
          L('Чтение запрещено чаще раза в секунду', 'Секундына бір реттен жиі оқуға болмайды', 'Reading more than once a second is forbidden'),
          L('Ничем', 'Ештеңе', 'Nothing'),
        ], 0, L('Для потока данных есть уведомления.', 'Деректер ағыны үшін хабарламалар бар.', 'Notifications exist for a stream of data.'), 'networks'),
        numberQuiz('now', L('Привод на −50. Что прочитает телефон после исправления?', 'Жетек −50-де. Түзетуден кейін телефон не оқиды?', 'The drive is at −50. What will the phone read after the fix?'), -50, 0, undefined, L('Значение совпадает с приводом.', 'Мән жетекпен сәйкес.', 'The value matches the drive.'), 'variables'),
      ],
    },
    // 7
    {
      title: L('Подписка на уведомления', 'Хабарламаларға жазылу', 'Subscribing to notifications'),
      goal: L('Посылать телефону уведомления о скорости, пока он подписан.', 'Телефон жазылып тұрғанда оған жылдамдық туралы хабарламалар жіберу.', 'Send the phone speed notifications while it is subscribed.'),
      summary: L('Подписка — телефон говорит «сообщай мне изменения». Дальше плата сама шлёт Ble.notify(), и телефону не нужно спрашивать. Без notify() экран телефона стоит на месте.', 'Жазылу — телефон «өзгерістерді маған хабарла» дейді. Содан кейін плата өзі Ble.notify() жібереді, және телефонға сұраудың қажеті жоқ. notify() болмаса, телефон экраны орнында тұрады.', 'A subscription is the phone saying “tell me the changes”. Then the board sends Ble.notify() itself and the phone need not ask. Without notify() the phone screen stands still.'),
      minutes: 10,
      practice: 16,
      skills: ['networks'],
      steps: [
        lab({
          id: 'notify',
          title: L('Немой экран', 'Үнсіз экран', 'A silent screen'),
          task: L('Телефон подписался, но скорость на экране не меняется. Добавь уведомления раз в 50 мс, пока телефон подписан.', 'Телефон жазылды, бірақ экрандағы жылдамдық өзгермейді. Телефон жазылып тұрғанда 50 мс сайын хабарламалар қос.', 'The phone subscribed, but the speed on screen does not change. Add notifications every 50 ms while the phone is subscribed.'),
          scene: sc({ events: RIDE, duration: 2.5 }),
          program: prog({ ...GOOD, notify: false }),
          predict: { label: L('Сколько уведомлений получит телефон?', 'Телефон неше хабарлама алады?', 'How many notifications will the phone get?'), unit: '', compare: 'notified' },
          checks: [metric('notified', { min: 20, fail: L('Уведомлений почти нет.', 'Хабарламалар жоққа тән.', 'Hardly any notifications.') }), metric('dropped', { eq: 0 })],
          hints: [
            L('Ble.subscribed() — телефон слушает.', 'Ble.subscribed() — телефон тыңдап тұр.', 'Ble.subscribed() — the phone listens.'),
            L('Раз в 50 мс: сравни millis() с lastNotify.', '50 мс сайын: millis()-ті lastNotify-пен салыстыр.', 'Every 50 ms: compare millis() with lastNotify.'),
            L('if (Ble.subscribed() && millis() - lastNotify >= 50) { Ble.notify(out); lastNotify = millis(); }', 'if (Ble.subscribed() && millis() - lastNotify >= 50) { Ble.notify(out); lastNotify = millis(); }', 'if (Ble.subscribed() && millis() - lastNotify >= 50) { Ble.notify(out); lastNotify = millis(); }'),
          ],
          reference: ok(GOOD),
          wrong: bad({ ...GOOD, notify: false }, L('Уведомлений нет.', 'Хабарламалар жоқ.', 'No notifications.')),
          skill: 'networks',
        }),
        choice('nosub', L('Что будет с notify(), пока телефон не подписан?', 'Телефон жазылмаған кезде notify()-ге не болады?', 'What happens to notify() while the phone is not subscribed?'), [
          L('Вернёт 0, уведомление никуда не уйдёт', '0 қайтарады, хабарлама ешқайда кетпейді', 'It returns 0, the notification goes nowhere'),
          L('Сохранится до подписки', 'Жазылғанға дейін сақталады', 'It is kept until a subscription'),
          L('Плата перезагрузится', 'Плата қайта жүктеледі', 'The board reboots'),
        ], 0, L('Подписка — разрешение слать.', 'Жазылу — жіберуге рұқсат.', 'A subscription is a permission to send.'), 'networks'),
        numberQuiz('rate', L('Уведомление раз в 50 мс. Сколько их в секунду?', 'Хабарлама 50 мс сайын. Секундына нешеу?', 'A notification every 50 ms. How many per second?'), 20, 0, undefined, L('1000 / 50 = 20.', '1000 / 50 = 20.', '1000 / 50 = 20.'), 'networks'),
      ],
    },
    // 8
    {
      title: L('Запись команды', 'Команда жазу', 'Writing a command'),
      goal: L('Принять команду с телефона и ограничить её диапазоном −100…100.', 'Телефоннан команданы қабылдап, оны −100…100 ауқымымен шектеу.', 'Take the phone’s command and limit it to −100…100.'),
      summary: L('Телефон пишет в характеристику байт; written() сообщает о новой записи, byteAt(0) отдаёт байт. Команду нельзя передавать приводу как есть: приложение может прислать 120. Предел constrain(b, −100, 100) — граница, за которую команда не выходит.', 'Телефон сипаттамаға байт жазады; written() жаңа жазба туралы хабарлайды, byteAt(0) байтты береді. Команданы жетекке сол күйінде беруге болмайды: қосымша 120 жіберуі мүмкін. constrain(b, −100, 100) шегі — команда шықпайтын шекара.', 'The phone writes a byte into the characteristic; written() reports a new write, byteAt(0) gives the byte. Do not pass the command to the drive as it is: the app may send 120. The limit constrain(b, −100, 100) is the border the command never crosses.'),
      minutes: 9,
      practice: 17,
      skills: ['networks', 'conditions'],
      steps: [
        numberQuiz('clamp', L('Пришло −130. Что получит привод?', '−130 келді. Жетек не алады?', '−130 arrived. What does the drive get?'), -100, 0, undefined, L('constrain(−130, −100, 100) = −100.', 'constrain(−130, −100, 100) = −100.', 'constrain(−130, −100, 100) = −100.'), 'conditions'),
        lab({
          id: 'limit',
          title: L('Команда 120', '120 командасы', 'Command 120'),
          task: L('Приложение прислало 120 — привод получил больше предела. Ограничь команду.', 'Қосымша 120 жіберді — жетек шектен көп алды. Команданы шекте.', 'The app sent 120 — the drive got more than the limit. Limit the command.'),
          scene: sc({ events: [[0.6, 'write', 120], [1.4, 'write', -40]], duration: 2 }),
          program: prog({ ...GOOD, limit: false }),
          checks: [metric('outOfRange', { eq: false, fail: L('Привод получил команду вне −100…100.', 'Жетек −100…100-ден тыс команда алды.', 'The drive got a command outside −100…100.') }), metric('driveOk', { eq: true })],
          hints: [
            L('Где команда попадает в cmd?', 'Команда cmd-ге қай жерде түседі?', 'Where does the command get into cmd?'),
            L('constrain(x, a, b) ограничивает x.', 'constrain(x, a, b) x-ті шектейді.', 'constrain(x, a, b) limits x.'),
            L('cmd = constrain(b, -LIMIT, LIMIT);', 'cmd = constrain(b, -LIMIT, LIMIT);', 'cmd = constrain(b, -LIMIT, LIMIT);'),
          ],
          reference: ok(GOOD),
          wrong: bad({ ...GOOD, limit: false }, L('Нет предела.', 'Шек жоқ.', 'No limit.')),
          skill: 'conditions',
        }),
        choice('where', L('Почему предел ставят на плате, а не только в приложении?', 'Неге шекті тек қосымшада емес, платада қояды?', 'Why put the limit on the board, not only in the app?'), [
          L('Плата отвечает за привод, приложение может ошибиться', 'Жетекке плата жауапты, қосымша қателесуі мүмкін', 'The board owns the drive, the app may be wrong'),
          L('Приложение не умеет ограничивать', 'Қосымша шектей алмайды', 'The app cannot limit'),
          L('Так требует BLE', 'BLE солай талап етеді', 'BLE demands it'),
        ], 0, L('Последнее слово — у того, кто крутит мотор.', 'Соңғы сөз — моторды айналдыратында.', 'The last word belongs to whoever turns the motor.'), 'conditions'),
      ],
    },
    // 9
    {
      title: L('Формат байтов', 'Байт пішімі', 'The byte format'),
      goal: L('Прочитать байт команды как число со знаком, чтобы «назад» не превращалось в «полный вперёд».', '«Артқа» «толық алға» болып кетпейтіндей команда байтын таңбасы бар сан ретінде оқу.', 'Read the command byte as a signed number so “back” does not turn into “full ahead”.'),
      summary: L('Байт хранит 0…255. Приложение кодирует −50 как 206 (256 − 50) — это «дополнительный код». Если скетч читает байт без знака, 206 после предела становится +100: ручка назад гонит привод вперёд. Байты больше 127 надо переводить: b − 256.', 'Байт 0…255 сақтайды. Қосымша −50-ді 206 (256 − 50) деп кодтайды — бұл «қосымша код». Скетч байтты таңбасыз оқыса, 206 шектен кейін +100 болады: артқа тұтқа жетекті алға айдайды. 127-ден үлкен байттарды аудару керек: b − 256.', 'A byte holds 0…255. The app encodes −50 as 206 (256 − 50) — “two’s complement”. If the sketch reads the byte unsigned, 206 becomes +100 after the limit: stick back drives the motor ahead. Bytes above 127 must be converted: b − 256.'),
      minutes: 10,
      practice: 16,
      skills: ['data', 'networks'],
      steps: [
        lab({
          id: 'signed',
          title: L('Назад — это вперёд', 'Артқа — бұл алға', 'Back means ahead'),
          task: L('Ручка уходит на −50, а привод разгоняется до +100. Прочитай байт как число со знаком.', 'Тұтқа −50-ге кетеді, ал жетек +100-ге дейін үдейді. Байтты таңбасы бар сан ретінде оқы.', 'The stick goes to −50, and the drive speeds up to +100. Read the byte as a signed number.'),
          scene: sc({ events: RIDE, duration: 2.5 }),
          program: prog({ ...GOOD, signed: false }),
          predict: { label: L('Что получит привод при ручке −50?', 'Тұтқа −50 болғанда жетек не алады?', 'What does the drive get with the stick at −50?'), unit: '', compare: 'drive' },
          checks: [metric('driveOk', { eq: true, fail: L('Привод не совпадает с ручкой.', 'Жетек тұтқамен сәйкес емес.', 'The drive does not match the stick.') })],
          hints: [
            L('−50 приходит как 206.', '−50 206 болып келеді.', '−50 arrives as 206.'),
            L('Больше 127 — отрицательное число.', '127-ден үлкені — теріс сан.', 'Above 127 is a negative number.'),
            L('if (b > 127) { b = b - 256; }', 'if (b > 127) { b = b - 256; }', 'if (b > 127) { b = b - 256; }'),
          ],
          reference: ok(GOOD),
          wrong: bad({ ...GOOD, signed: false }, L('Байт без знака.', 'Таңбасыз байт.', 'An unsigned byte.')),
          skill: 'data',
        }),
        numberQuiz('b200', L('Пришёл байт 200. Какая это команда со знаком?', '200 байты келді. Бұл таңбасы бар қандай команда?', 'Byte 200 arrived. What signed command is it?'), -56, 0, undefined, L('200 − 256 = −56.', '200 − 256 = −56.', '200 − 256 = −56.'), 'data'),
        choice('agree', L('Что важнее всего в формате байтов?', 'Байт пішімінде ең маңыздысы не?', 'What matters most in a byte format?'), [
          L('Обе стороны понимают байты одинаково', 'Екі жақ та байттарды бірдей түсінеді', 'Both sides read the bytes the same way'),
          L('Меньше байтов', 'Азырақ байт', 'Fewer bytes'),
          L('Порядок свойств', 'Қасиеттер реті', 'The order of properties'),
        ], 0, L('Формат — договор между приложением и платой.', 'Пішім — қосымша мен плата арасындағы келісім.', 'A format is a contract between the app and the board.'), 'data'),
      ],
    },
    // 10
    {
      title: L('Частота уведомлений', 'Хабарлама жиілігі', 'Notification rate'),
      goal: L('Посылать уведомления не чаще, чем их уносит связь, чтобы не терять их в очереди.', 'Кезекте жоғалтпау үшін хабарламаларды байланыс алып кететіннен жиі жібермеу.', 'Send notifications no faster than the link carries them, so none is lost in the queue.'),
      summary: L('Связь BLE просыпается раз в интервал соединения (здесь 30 мс) и уносит одно уведомление. Если notify() звать в каждом проходе loop(), очередь на 4 места переполняется и уведомления теряются — notify() вернёт 0. Частоту выбирают по интервалу: раз в 50 мс хватает экрану и не переполняет очередь.', 'BLE байланысы қосылым аралығы сайын (мұнда 30 мс) оянады және бір хабарламаны алып кетеді. notify()-ді loop()-тың әр өтуінде шақырса, 4 орындық кезек толып, хабарламалар жоғалады — notify() 0 қайтарады. Жиілікті аралық бойынша таңдайды: 50 мс сайын экранға жетеді және кезекті толтырмайды.', 'The BLE link wakes once per connection interval (here 30 ms) and carries one notification. Calling notify() on every pass of loop() overflows the 4-place queue and notifications are lost — notify() returns 0. Choose the rate by the interval: every 50 ms is enough for the screen and does not overflow the queue.'),
      minutes: 10,
      practice: 16,
      skills: ['networks', 'data'],
      steps: [
        lab({
          id: 'rate',
          title: L('Переполненная очередь', 'Толған кезек', 'An overflowing queue'),
          task: L('Скетч зовёт notify() в каждом проходе loop(), и уведомления теряются. Посылай их раз в 50 мс.', 'Скетч notify()-ді loop()-тың әр өтуінде шақырады, және хабарламалар жоғалады. Оларды 50 мс сайын жібер.', 'The sketch calls notify() on every loop pass and notifications are lost. Send them every 50 ms.'),
          scene: sc({ events: RIDE, duration: 2.5 }),
          program: prog({ ...GOOD, notify: 'loop' }),
          predict: { label: L('Сколько уведомлений потеряется?', 'Неше хабарлама жоғалады?', 'How many notifications will be lost?'), unit: '', compare: 'dropped' },
          checks: [metric('dropped', { eq: 0, fail: L('Уведомления теряются в очереди.', 'Хабарламалар кезекте жоғалады.', 'Notifications are lost in the queue.') }), metric('notified', { min: 20 })],
          hints: [
            L('loop() идёт раз в 20 мс, связь — раз в 30 мс.', 'loop() 20 мс сайын жүреді, байланыс — 30 мс сайын.', 'loop() runs every 20 ms, the link every 30 ms.'),
            L('Отмеряй время с последнего уведомления.', 'Соңғы хабарламадан бергі уақытты өлше.', 'Measure the time since the last notification.'),
            L('if (Ble.subscribed() && millis() - lastNotify >= 50) { ... }', 'if (Ble.subscribed() && millis() - lastNotify >= 50) { ... }', 'if (Ble.subscribed() && millis() - lastNotify >= 50) { ... }'),
          ],
          reference: ok(GOOD),
          wrong: bad({ ...GOOD, notify: 'loop' }, L('Слишком часто.', 'Тым жиі.', 'Too often.')),
          skill: 'networks',
        }),
        numberQuiz('max', L('Интервал соединения 30 мс, одно уведомление за интервал. Сколько уведомлений в секунду унесёт связь (целых)?', 'Қосылым аралығы 30 мс, аралыққа бір хабарлама. Байланыс секундына неше хабарлама алып кетеді (бүтін)?', 'Connection interval 30 ms, one notification per interval. How many notifications a second does the link carry (whole)?'), 33, 0, undefined, L('1000 / 30 ≈ 33.', '1000 / 30 ≈ 33.', '1000 / 30 ≈ 33.'), 'networks'),
        choice('check', L('Как скетч может узнать, что уведомление потерялось?', 'Скетч хабарламаның жоғалғанын қалай біле алады?', 'How can the sketch know a notification was lost?'), [
          L('notify() вернёт 0', 'notify() 0 қайтарады', 'notify() returns 0'),
          L('Никак', 'Ешқалай', 'It cannot'),
          L('Телефон пришлёт ошибку', 'Телефон қате жібереді', 'The phone sends an error'),
        ], 0, L('Результат вызова — тоже данные.', 'Шақыру нәтижесі — да деректер.', 'A call’s result is data too.'), 'networks'),
      ],
    },
    // 11
    {
      title: L('Обрыв сессии', 'Сессия үзілуі', 'A lost session'),
      goal: L('Воспроизвести ошибку «старое положение ручки применяется при новой сессии», найти момент расхождения, изменить один параметр и проверить на новом варианте.', '«Тұтқаның ескі күйі жаңа сессияда қолданылады» қатесін қайталау, ауытқу сәтін табу, бір параметрді өзгерту және жаңа нұсқада тексеру.', 'Reproduce the mistake “the old stick position applies in a new session”, find the divergence, change one parameter and check on a new variant.'),
      summary: L('При обрыве скетч через 300 мс ставит привод в покой, но сама команда cmd остаётся. Телефон переподключается — lastSeen обновился, и привод снова получает старую команду, хотя ручку ещё никто не трогал. Новая сессия должна начинаться с нуля: при Ble.newSession() команду сбрасывают.', 'Үзіліс кезінде скетч 300 мс-тан кейін жетекті тыныштыққа қояды, бірақ cmd командасының өзі қалады. Телефон қайта қосылады — lastSeen жаңарды, және тұтқаны әлі ешкім ұстамаса да, жетек қайтадан ескі команданы алады. Жаңа сессия нөлден басталуы керек: Ble.newSession() кезінде команданы тастайды.', 'On a drop the sketch puts the drive at rest after 300 ms, but the command cmd itself stays. The phone reconnects — lastSeen is fresh, and the drive gets the old command again, though nobody has touched the stick yet. A new session must start from zero: reset the command on Ble.newSession().'),
      minutes: 12,
      practice: 16,
      skills: ['networks', 'conditions'],
      steps: [
        lab({
          id: 'stale',
          mode: 'experiment',
          title: L('Привет из прошлой сессии', 'Өткен сессиядан сәлем', 'Hello from the last session'),
          task: L('После переподключения привод сам трогается со старой скоростью. Найди момент расхождения, измени один параметр и проверь на новом сценарии.', 'Қайта қосылғаннан кейін жетек ескі жылдамдықпен өзі қозғалады. Ауытқу сәтін тауып, бір параметрді өзгерт және жаңа сценарийде тексер.', 'After reconnecting the drive starts by itself at the old speed. Find the divergence, change one parameter and check on a new scenario.'),
          scene: sc({ duration: 4.5 }),
          variants: [{ events: RIDE }, { events: RIDE2 }],
          variantLabels: [L('Сценарий 1', '1-сценарий', 'Scenario 1'), L('Новый сценарий', 'Жаңа сценарий', 'New scenario')],
          program: prog({ ...GOOD, reset: false, outOnly: true }),
          predict: { label: L('Сколько мс привод крутится по старой команде?', 'Жетек ескі команда бойынша неше мс айналады?', 'How many ms does the drive run on the old command?'), unit: 'ms', compare: 'staleMs' },
          checks: [metric('staleMs', { eq: 0, fail: L('Привод выполняет команду прошлой сессии.', 'Жетек өткен сессия командасын орындайды.', 'The drive runs the last session’s command.') }), metric('zeroOk', { eq: true })],
          hints: [
            L('Расхождение — в момент переподключения.', 'Ауытқу — қайта қосылу сәтінде.', 'The divergence is at the reconnect.'),
            L('Покой сбрасывает только target, а cmd живёт.', 'Тыныштық тек target-ті тастайды, ал cmd тірі қалады.', 'Rest clears only target, cmd lives on.'),
            L('if (Ble.newSession()) { cmd = 0; }', 'if (Ble.newSession()) { cmd = 0; }', 'if (Ble.newSession()) { cmd = 0; }'),
          ],
          reference: ok({ ...GOOD, outOnly: true }),
          wrong: bad({ ...GOOD, reset: false, outOnly: true }, L('Команда переживает сессию.', 'Команда сессиядан өтіп кетеді.', 'The command outlives the session.')),
          alt: [ok(GOOD)],
          skill: 'networks',
        }),
        choice('fresh', L('Почему новая сессия начинается с нуля, а не с последней команды?', 'Неге жаңа сессия соңғы командадан емес, нөлден басталады?', 'Why does a new session start from zero, not the last command?'), [
          L('Пока человек не тронул ручку, движение никто не разрешал', 'Адам тұтқаны ұстағанша, қозғалысқа ешкім рұқсат бермеді', 'Until someone touches the stick, nobody allowed motion'),
          L('Так меньше байтов', 'Солай байт аз', 'It takes fewer bytes'),
          L('Иначе BLE не подключится', 'Әйтпесе BLE қосылмайды', 'Otherwise BLE will not connect'),
        ], 0, L('Команда живёт, пока жива сессия, которая её дала.', 'Команда оны берген сессия тірі тұрғанда ғана тірі.', 'A command lives only as long as the session that gave it.'), 'conditions'),
        numberQuiz('dl', L('Связь оборвалась на 2,6 с, срок 300 мс, такт 20 мс. Когда привод будет в покое (с)?', 'Байланыс 2,6 с-та үзілді, мерзім 300 мс, такт 20 мс. Жетек қашан тыныштықта болады (с)?', 'The link dropped at 2.6 s, the deadline is 300 ms, the tick 20 ms. When will the drive rest (s)?'), 2.92, 0.02, L('с', 'с', 's'), L('2,6 + 0,3 = 2,9 с; первый такт после срока — около 2,92 с.', '2,6 + 0,3 = 2,9 с; мерзімнен кейінгі бірінші такт — шамамен 2,92 с.', '2.6 + 0.3 = 2.9 s; the first tick after the deadline is about 2.92 s.'), 'conditions'),
      ],
    },
    // 12
    {
      title: L('Проект «Беспроводная ручка управления»', '«Сымсыз басқару тұтқасы» жобасы', 'Project “A wireless control stick”'),
      goal: L('Собрать ручку, которая двигает привод плавно и надёжно останавливает его при обрыве.', 'Жетекті бірқалыпты қозғалтатын және үзілісте оны сенімді тоқтататын тұтқа жинау.', 'Build a stick that moves the drive smoothly and reliably stops it on a drop.'),
      summary: L('Проект собирает весь модуль: сервис и характеристика, байт со знаком, предел −100…100, уведомления раз в 50 мс, плавный разгон не больше 10 за такт, покой через 300 мс после обрыва и чистая новая сессия. Защита — числами из двух сценариев.', 'Жоба бүкіл модульді жинайды: сервис пен сипаттама, таңбасы бар байт, −100…100 шегі, 50 мс сайын хабарламалар, тактіге 10-нан аспайтын бірқалыпты үдеу, үзілістен 300 мс кейін тыныштық және таза жаңа сессия. Қорғау — екі сценарийдің сандарымен.', 'The project brings the module together: service and characteristic, a signed byte, the −100…100 limit, notifications every 50 ms, a smooth speed-up of at most 10 per tick, rest 300 ms after a drop and a clean new session. The defence is numbers from two scenarios.'),
      minutes: 15,
      practice: 35,
      skills: ['networks', 'conditions'],
      steps: [
        theory('brief', L('Задача', 'Тапсырма', 'The task'), L(
          `${BENCH.ru}\n\n**Контрольный опыт:** предел команды −100…100, срок 300 мс. Связь рвётся после ненулевой команды — на следующем такте после срока привод в покое. Разгон — не больше 10 за такт. После новой сессии привод стоит, пока ручку не тронут.`,
          `${BENCH.kk}\n\n**Бақылау тәжірибесі:** команда шегі −100…100, мерзім 300 мс. Байланыс нөлдік емес командадан кейін үзіледі — мерзімнен кейінгі келесі тактіде жетек тыныштықта. Үдеу — тактіге 10-нан аспайды. Жаңа сессиядан кейін тұтқаны ұстағанша жетек тұрады.`,
          `${BENCH.en}\n\n**Control experiment:** command limit −100…100, deadline 300 ms. The link drops after a non-zero command — on the next tick after the deadline the drive is at rest. Speed-up — at most 10 per tick. After a new session the drive stands until the stick is touched.`,
        )),
        choice('order', L('Что должно сработать раньше: плавный разгон или остановка при обрыве?', 'Қайсысы бұрын іске қосылуы керек: бірқалыпты үдеу ме, үзілісте тоқтау ма?', 'Which must win: the smooth speed-up or the stop on a drop?'), [
          L('Остановка при обрыве — она сразу ставит 0', 'Үзілісте тоқтау — ол бірден 0 қояды', 'The stop on a drop — it sets 0 at once'),
          L('Плавный разгон', 'Бірқалыпты үдеу', 'The smooth speed-up'),
          L('Всё равно', 'Бәрібір', 'It does not matter'),
        ], 0, L('Плавным должен быть старт, а не аварийный стоп.', 'Бірқалыпты старт болуы керек, апаттық тоқтау емес.', 'The start must be smooth, not the emergency stop.'), 'conditions'),
        lab({
          id: 'project',
          mode: 'project',
          title: L('Ручка управления', 'Басқару тұтқасы', 'The control stick'),
          task: L('Стартовый скетч передаёт ручку приводу скачком и не следит за связью. Сделай разгон плавным, покой через 300 мс после обрыва и чистую новую сессию. Пройди оба сценария и защити решение числами.', 'Бастапқы скетч тұтқаны жетекке секіріспен береді және байланысты бақыламайды. Үдеуді бірқалыпты, үзілістен 300 мс кейін тыныштықты және таза жаңа сессияны жаса. Екі сценарийден өтіп, шешімді сандармен қорға.', 'The starting sketch passes the stick to the drive in a jump and does not watch the link. Make the speed-up smooth, rest 300 ms after a drop and a clean new session. Go through both scenarios and defend the solution with numbers.'),
          scene: sc({ duration: 4.5 }),
          variants: [{ events: RIDE }, { events: RIDE2 }],
          variantLabels: [L('Сценарий 1', '1-сценарий', 'Scenario 1'), L('Сценарий 2', '2-сценарий', 'Scenario 2')],
          program: prog({ notify: 50, deadline: 0, step: 0 }),
          predict: { label: L('Через сколько мс после обрыва привод встанет?', 'Үзілістен неше мс кейін жетек тоқтайды?', 'How many ms after the drop will the drive stop?'), unit: 'ms', compare: 'zeroDelay' },
          checks: [
            metric('zeroOk', { eq: true, fail: L('После обрыва привод не встал вовремя.', 'Үзілістен кейін жетек уақытында тоқтамады.', 'The drive did not stop in time after the drop.') }),
            metric('staleMs', { eq: 0, fail: L('Новая сессия применила старую команду.', 'Жаңа сессия ескі команданы қолданды.', 'The new session applied the old command.') }),
            metric('maxJump', { max: 10, fail: L('Привод разгоняется скачком.', 'Жетек секіріспен үдейді.', 'The drive speeds up in a jump.') }),
            metric('driveOk', { eq: true }),
            explainCheck(25),
          ],
          explain: {
            prompt: L('Защита: за сколько мс привод встал после обрыва, какой наибольший рост за такт и что делает новая сессия?', 'Қорғау: үзілістен кейін жетек неше мс-та тоқтады, тактідегі ең үлкен өсу қандай және жаңа сессия не істейді?', 'Defence: how many ms after the drop did the drive stop, what is the largest growth per tick and what does a new session do?'),
            rubric: [
              L('Названо время остановки', 'Тоқтау уақыты аталды', 'The stop time is named'),
              L('Назван рост за такт', 'Тактідегі өсу аталды', 'The growth per tick is named'),
              L('Объяснена новая сессия', 'Жаңа сессия түсіндірілді', 'The new session is explained'),
              L('Есть второй сценарий', 'Екінші сценарий бар', 'The second scenario is there'),
            ],
          },
          hints: [
            L('Срок: если millis() − lastSeen > DEADLINE — cmd, target и out в ноль.', 'Мерзім: millis() − lastSeen > DEADLINE болса — cmd, target және out нөлге.', 'Deadline: if millis() − lastSeen > DEADLINE — cmd, target and out to zero.'),
            L('Разгон: out меняется не больше чем на STEP за такт.', 'Үдеу: out тактіге STEP-тен артық өзгермейді.', 'Speed-up: out changes by at most STEP per tick.'),
            L('Новая сессия: if (Ble.newSession()) { cmd = 0; }', 'Жаңа сессия: if (Ble.newSession()) { cmd = 0; }', 'New session: if (Ble.newSession()) { cmd = 0; }'),
          ],
          reference: { ...ok(GOOD), explain: 'В обоих сценариях привод встал через 300 мс после обрыва, на первом такте после срока. Наибольший рост команды за такт 10, поэтому разгон плавный, а остановка сразу. При новой сессии команда сбрасывается в ноль, и привод стоит, пока ручку не тронут, во втором сценарии тоже.' },
          wrong: bad({ notify: 50, deadline: 0, step: 0 }, L('Нет срока, нет плавности, нет сброса.', 'Мерзім, бірқалыптылық, тастау жоқ.', 'No deadline, no smoothness, no reset.'), { explain: 'Ручка передаёт положение на привод сразу, без задержек, поэтому привод быстро слушается и это удобно, связь у телефона надёжная, обрывов почти не бывает.' }),
          wrongs: [
            bad({ ...GOOD, step: 0 }, L('Разгон скачком.', 'Секіріспен үдеу.', 'A jump start.'), { explain: 'Привод встал через 300 мс после обрыва, новая сессия сбрасывает команду в ноль, а ручку я передаю на привод сразу целиком.' }),
            bad({ ...GOOD, reset: false, outOnly: true }, L('Старая команда в новой сессии.', 'Жаңа сессиядағы ескі команда.', 'The old command in a new session.'), { explain: 'Привод встал через 300 мс после обрыва, рост команды за такт 10, а после переподключения ручка продолжает с того места, где была.' }),
          ],
          skill: 'networks',
        }),
      ],
    },
  ],
}
