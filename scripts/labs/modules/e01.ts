/** E01 "Board profiles and peripherals" — the pinmap scene (moving a measuring device from an Uno to ESP32 profiles). */

import { L, type L3, type ModuleSrc, answerIs, choice, explainCheck, lab, metric, numAnswer, numberQuiz, range, select, theory, toggle } from '../lib'

const pm = (extra: Record<string, unknown> = {}) => ({ kind: 'pinmap', ...extra })

const pin = (key: string, label: L3, max = 48) => range(key, label, 0, max, 1)
const LED = L('Светодиод, GPIO', 'Жарықдиод, GPIO', 'LED, GPIO')
const BTN = L('Кнопка, GPIO', 'Түйме, GPIO', 'Button, GPIO')
const SENSOR = L('Датчик, GPIO', 'Датчик, GPIO', 'Sensor, GPIO')
const SERVO = L('Сервопривод, GPIO', 'Серво, GPIO', 'Servo, GPIO')

const boardSel = select('board', L('Профиль платы', 'Плата профилі', 'Board profile'), [
  { value: 'uno', label: L('Arduino Uno R3', 'Arduino Uno R3', 'Arduino Uno R3') },
  { value: 'devkit', label: L('ESP32-DevKitC (WROOM-32)', 'ESP32-DevKitC (WROOM-32)', 'ESP32-DevKitC (WROOM-32)') },
  { value: 's3', label: L('ESP32-S3-DevKitC-1', 'ESP32-S3-DevKitC-1', 'ESP32-S3-DevKitC-1') },
])
const coreSel = select('core', L('Arduino Core ESP32', 'Arduino Core ESP32', 'Arduino Core ESP32'), [
  { value: '2', label: L('2.x', '2.x', '2.x') },
  { value: '3', label: L('3.x', '3.x', '3.x') },
])
const attenSel = select('atten', L('Ослабление АЦП', 'АЦП әлсіретуі', 'ADC attenuation'), [
  { value: '0', label: L('0 дБ (до 0,95 В)', '0 дБ (0,95 В дейін)', '0 dB (up to 0.95 V)') },
  { value: '2.5', label: L('2,5 дБ (до 1,25 В)', '2,5 дБ (1,25 В дейін)', '2.5 dB (up to 1.25 V)') },
  { value: '6', label: L('6 дБ (до 1,75 В)', '6 дБ (1,75 В дейін)', '6 dB (up to 1.75 V)') },
  { value: '11', label: L('11 дБ (до 3,1 В)', '11 дБ (3,1 В дейін)', '11 dB (up to 3.1 V)') },
])
const methodSel = select('method', L('Перевод в вольты', 'Вольтқа айналдыру', 'Conversion to volts'), [
  { value: 'raw', label: L('формула raw · Vref / max', 'raw · Vref / max формуласы', 'formula raw · Vref / max') },
  { value: 'mv', label: L('analogReadMilliVolts() (калибровка)', 'analogReadMilliVolts() (калибрлеу)', 'analogReadMilliVolts() (calibration)') },
])
const vrefSel = select('vref', L('Vref в формуле', 'Формуладағы Vref', 'Vref in the formula'), [{ value: 5, label: L('5 В', '5 В', '5 V') }, { value: 3.3, label: L('3,3 В', '3,3 В', '3.3 V') }])
const maxSel = select('adcMax', L('Максимум кода в формуле', 'Формуладағы код максимумы', 'Code maximum in the formula'), [{ value: 1023, label: L('1023', '1023', '1023') }, { value: 4095, label: L('4095', '4095', '4095') }])
const divToggle = toggle('divider', L('Делитель 1:2 на входе датчика', 'Датчик кірісінде 1:2 бөлгіш', '1:2 divider on the sensor input'))
const bitsRange = range('bits', L('Разрядность LEDC', 'LEDC разрядтылығы', 'LEDC resolution'), 8, 21, 1, 'bit')
const freqRange = range('freq', L('Частота LEDC', 'LEDC жиілігі', 'LEDC frequency'), 50, 5000, 50, 'Hz')

const OK_PINS = { core: '3', atten: '11', method: 'mv' }

const PROFILES = L(
  'Две проверенные платы мастерской (выжимка из документации):\n\n| | ESP32-DevKitC (WROOM-32) | ESP32-S3-DevKitC-1 |\n|---|---|---|\n| GPIO | 0–39 (нет 20, 24, 28–31) | 0–21, 26–48 |\n| Только вход | 34–39 | — |\n| Флеш-память (не трогать) | 6–11 | 26–37 |\n| Стартовые (strapping) | 0, 2, 5, 12, 15 | 0, 3, 45, 46 |\n| UART0 / USB | 1, 3 | 43, 44 / 19, 20 |\n| АЦП1 | 32–39 | 1–10 |\n| АЦП2 (не работает при Wi-Fi) | 0, 2, 4, 12–15, 25–27 | 11–20 |\n| Встроенный LED | 2 | 48 |\n\nЛогика 3,3 В (вход выдерживает до 3,6 В), АЦП 12 бит.',
  'Шеберхананың екі тексерілген платасы (құжаттамадан үзінді):\n\n| | ESP32-DevKitC (WROOM-32) | ESP32-S3-DevKitC-1 |\n|---|---|---|\n| GPIO | 0–39 (20, 24, 28–31 жоқ) | 0–21, 26–48 |\n| Тек кіріс | 34–39 | — |\n| Флеш-жад (тиіспе) | 6–11 | 26–37 |\n| Бастапқы (strapping) | 0, 2, 5, 12, 15 | 0, 3, 45, 46 |\n| UART0 / USB | 1, 3 | 43, 44 / 19, 20 |\n| АЦП1 | 32–39 | 1–10 |\n| АЦП2 (Wi-Fi кезінде істемейді) | 0, 2, 4, 12–15, 25–27 | 11–20 |\n| Кірістірілген LED | 2 | 48 |\n\nЛогика 3,3 В (кіріс 3,6 В-қа дейін шыдайды), АЦП 12 бит.',
  'The workshop’s two verified boards (a datasheet summary):\n\n| | ESP32-DevKitC (WROOM-32) | ESP32-S3-DevKitC-1 |\n|---|---|---|\n| GPIO | 0–39 (no 20, 24, 28–31) | 0–21, 26–48 |\n| Input only | 34–39 | — |\n| Flash (do not touch) | 6–11 | 26–37 |\n| Strapping | 0, 2, 5, 12, 15 | 0, 3, 45, 46 |\n| UART0 / USB | 1, 3 | 43, 44 / 19, 20 |\n| ADC1 | 32–39 | 1–10 |\n| ADC2 (not with Wi-Fi) | 0, 2, 4, 12–15, 25–27 | 11–20 |\n| Built-in LED | 2 | 48 |\n\n3.3 V logic (an input tolerates up to 3.6 V), 12-bit ADC.',
)

const UNO = { led: 13, btn: 2, sensor: 14, servo: 9, core: '2', atten: '0', method: 'raw', vref: 5, adcMax: 1023, bits: 16, divider: false }

export const E01: ModuleSrc = {
  code: 'E01',
  family: 'esp32',
  track: 'esp-lab-e01',
  icon: 'Cpu',
  color: 'var(--blk-sensors)',
  title: L('Профили плат и периферия', 'Плата профильдері және перифериялар', 'Board profiles and peripherals'),
  description: L(
    'Переносим измеритель с Arduino Uno на два профиля ESP32: чип и плата, версия Arduino Core, распиновка, выводы только для входа, стартовые уровни, занятые линии, уровни логики, АЦП и ослабление, калиброванное напряжение, LEDC и конфликт ресурсов.',
    'Өлшегішті Arduino Uno-дан ESP32-нің екі профиліне көшіреміз: чип және плата, Arduino Core нұсқасы, шықпалар картасы, тек кіріс шықпалары, бастапқы деңгейлер, бос емес желілер, логика деңгейлері, АЦП және әлсірету, калибрленген кернеу, LEDC және ресурстар қақтығысы.',
    'Moving a meter from an Arduino Uno to two ESP32 profiles: chip and board, Arduino Core version, pinout, input-only pins, boot levels, busy lines, logic levels, ADC and attenuation, calibrated voltage, LEDC and resource conflicts.',
  ),
  prerequisites: [],
  after: ['esp32'],
  route: L('ESP32: связь и сеть', 'ESP32: байланыс және желі', 'ESP32: links and networks'),
  units: [L('Наблюдаем и строим модель', 'Бақылаймыз және модель құрамыз', 'Observe and model'), L('Собираем и программируем', 'Жинаймыз және бағдарламалаймыз', 'Build and program'), L('Испытываем и защищаем проект', 'Сынаймыз және жобаны қорғаймыз', 'Test and defend the project')],
  sim: 'pinmap: назначение выводов и настроек сверяется с профилем платы (DevKitC WROOM-32, S3-DevKitC-1, Uno) как по документации — флеш, только вход, стартовые выводы, UART/USB, АЦП1/АЦП2 при Wi-Fi, предел 3,6 В, ослабление АЦП, нелинейность сырого АЦП и калибровка, LEDC freq·2^bits ≤ 80 МГц, версия Core 2.x/3.x; затем устройство «запускается»: загрузка, LED, кнопка, развёртка датчика, серво',
  project: { pass: 'Карта выводов и настроек для DevKitC и S3: оба профиля загружаются, все узлы работают, датчик 0…4,5 В читается через делитель с ошибкой ≤ 0,05 В', catch: 'Номера ножек и шкала перенесены с Uno буквально: GPIO 9 — флеш, GPIO 14 — АЦП2 при Wi-Fi, 5/1023 вместо калибровки' },
  lessons: [
    // 1
    {
      title: L('Чип и плата разработки', 'Чип және әзірлеу платасы', 'Chip and development board'),
      goal: L('Отличить чип ESP32, модуль и плату разработки и найти встроенный светодиод профиля.', 'ESP32 чипін, модульді және әзірлеу платасын ажырату және профильдің кірістірілген жарықдиодын табу.', 'Tell the ESP32 chip, the module and the development board apart and find the profile’s built-in LED.'),
      summary: L('Чип ESP32 спрятан в модуле (WROOM-32) вместе с флеш-памятью и антенной; модуль распаян на плате разработки со своей распиновкой. Программа работает с номерами GPIO чипа, а не с подписями Uno.', 'ESP32 чипі флеш-жадпен және антеннамен бірге модульде (WROOM-32) жасырылған; модуль өз шықпалар картасы бар әзірлеу платасына дәнекерленген. Бағдарлама Uno жазуларымен емес, чиптің GPIO нөмірлерімен жұмыс істейді.', 'The ESP32 chip hides in a module (WROOM-32) with flash and an antenna; the module sits on a development board with its own pinout. The program uses the chip’s GPIO numbers, not Uno labels.'),
      minutes: 10,
      practice: 15,
      skills: ['microcontrollers'],
      steps: [
        theory('profiles', L('Два профиля', 'Екі профиль', 'Two profiles'), PROFILES),
        lab({
          id: 'board',
          mode: 'experiment',
          title: L('Чья это плата?', 'Бұл кімнің платасы?', 'Whose board is this?'),
          task: L('Мастерская выдала ESP32-DevKitC. Выбери профиль платы, чтобы светодиод GPIO 2 заработал, и запиши номер встроенного светодиода этого профиля.', 'Шеберхана ESP32-DevKitC берді. GPIO 2 жарықдиоды жұмыс істейтіндей плата профилін таңда және осы профильдің кірістірілген жарықдиод нөмірін жаз.', 'The workshop issued an ESP32-DevKitC. Choose the board profile so the GPIO 2 LED works, and write the number of this profile’s built-in LED.'),
          scene: pm({ need: ['led'], defaults: { led: 2, ...OK_PINS } }),
          controls: [boardSel],
          start: { board: 'uno' },
          answers: [numAnswer('led', L('Встроенный LED, GPIO', 'Кірістірілген LED, GPIO', 'Built-in LED, GPIO'), '')],
          predict: { label: L('Сколько проблем найдёт проверка, если оставить профиль Uno?', 'Uno профилін қалдырсаң, тексеру неше мәселе табады?', 'How many problems will the check find if the Uno profile stays?'), unit: '', compare: 'issues' },
          checks: [metric('board', { eq: 'devkit', fail: L('Выбран не тот профиль.', 'Профиль дұрыс таңдалмады.', 'The wrong profile is chosen.') }), metric('ledWorks', { eq: true }), answerIs('led', 'led')],
          hints: [
            L('На плате написано ESP32-DevKitC, на модуле — WROOM-32.', 'Платада ESP32-DevKitC, модульде WROOM-32 деп жазылған.', 'The board says ESP32-DevKitC, the module says WROOM-32.'),
            L('Встроенный светодиод смотри в таблице профилей.', 'Кірістірілген жарықдиодты профильдер кестесінен қара.', 'Look up the built-in LED in the profile table.'),
            L('Профиль DevKitC, светодиод на GPIO 2.', 'DevKitC профилі, жарықдиод GPIO 2-де.', 'Profile DevKitC, LED on GPIO 2.'),
          ],
          reference: { config: { board: 'devkit' }, answers: { led: 2 } },
          wrong: { config: { board: 'devkit' }, answers: { led: 13 }, why: L('13 — светодиод Uno; на DevKitC он на GPIO 2.', '13 — Uno жарықдиоды; DevKitC-те ол GPIO 2-де.', '13 is the Uno LED; on the DevKitC it is GPIO 2.') },
          wrongs: [{ config: { board: 's3' }, answers: { led: 48 }, why: L('Выдана DevKitC, а не S3.', 'S3 емес, DevKitC берілген.', 'A DevKitC was issued, not an S3.') }],
          skill: 'microcontrollers',
        }),
        choice('module', L('Что находится внутри модуля WROOM-32, кроме чипа?', 'WROOM-32 модулінің ішінде чиптен басқа не бар?', 'What is inside the WROOM-32 module besides the chip?'), [
          L('Флеш-память, кварц и антенна', 'Флеш-жад, кварц және антенна', 'Flash memory, a crystal and an antenna'),
          L('Аккумулятор', 'Аккумулятор', 'A battery'),
          L('Ещё один процессор Uno', 'Тағы бір Uno процессоры', 'Another Uno processor'),
        ], 0, L('Поэтому выводы 6–11 DevKitC заняты: по ним чип читает флеш-память модуля.', 'Сондықтан DevKitC-тің 6–11 шықпалары бос емес: олар арқылы чип модульдің флеш-жадын оқиды.', 'That is why DevKitC pins 6–11 are busy: the chip reads the module’s flash through them.'), 'microcontrollers'),
      ],
    },
    // 2
    {
      title: L('Версия Arduino Core', 'Arduino Core нұсқасы', 'Arduino Core version'),
      goal: L('Подобрать версию Arduino Core ESP32, с которой собирается скетч на ledcAttach().', 'ledcAttach() қолданатын скетч жиналатын Arduino Core ESP32 нұсқасын таңдау.', 'Choose the Arduino Core ESP32 version that builds a sketch using ledcAttach().'),
      summary: L('В Core 3.x функции ШИМ поменялись: ledcAttach(pin, freq, bits) вместо пары ledcSetup + ledcAttachPin. Скетч под одну версию не собирается в другой — версию указывают в описании проекта.', 'Core 3.x-те ШИМ функциялары өзгерді: ledcSetup + ledcAttachPin жұбының орнына ledcAttach(pin, freq, bits). Бір нұсқаға арналған скетч басқасында жиналмайды — нұсқаны жоба сипаттамасында көрсетеді.', 'In Core 3.x the PWM functions changed: ledcAttach(pin, freq, bits) instead of the ledcSetup + ledcAttachPin pair. A sketch for one version does not build in the other — state the version in the project description.'),
      minutes: 10,
      practice: 15,
      skills: ['microcontrollers'],
      steps: [
        lab({
          id: 'core',
          title: L('Не собирается', 'Жиналмайды', 'It does not build'),
          task: L('Скетч светодиода написан для ledcAttach(). Сборка падает. Выбери версию Core, с которой он собирается.', 'Жарықдиод скетчі ledcAttach() үшін жазылған. Жинау құлайды. Ол жиналатын Core нұсқасын таңда.', 'The LED sketch is written for ledcAttach(). The build fails. Choose the Core version that builds it.'),
          scene: pm({ api: 'v3', need: ['led'], defaults: { board: 'devkit', led: 2, atten: '11', method: 'mv' } }),
          controls: [coreSel],
          start: { core: '2' },
          predict: { label: L('Сколько проблем покажет проверка с Core 2.x?', 'Core 2.x-пен тексеру неше мәселе көрсетеді?', 'How many problems will the check show with Core 2.x?'), unit: '', compare: 'issues' },
          checks: [metric('compiles', { eq: true, fail: L('Скетч не собирается в этой версии.', 'Скетч бұл нұсқада жиналмайды.', 'The sketch does not build in this version.') }), metric('ledWorks', { eq: true })],
          hints: [
            L('ledcAttach появилась в новой линейке.', 'ledcAttach жаңа желіде пайда болды.', 'ledcAttach appeared in the new line.'),
            L('В 2.x были ledcSetup и ledcAttachPin.', '2.x-те ledcSetup және ledcAttachPin болды.', '2.x had ledcSetup and ledcAttachPin.'),
            L('Core 3.x.', 'Core 3.x.', 'Core 3.x.'),
          ],
          reference: { config: { core: '3' } },
          wrong: { config: { core: '2' }, why: L('В Core 2.x нет ledcAttach().', 'Core 2.x-те ledcAttach() жоқ.', 'Core 2.x has no ledcAttach().') },
          skill: 'microcontrollers',
        }),
        choice('pin-version', L('Как избежать «у меня собирается, у тебя нет»?', '«Менде жиналады, сенде жоқ» жағдайынан қалай аулақ болу керек?', 'How to avoid “it builds for me but not for you”?'), [
          L('Записать версию Core и библиотек в описание проекта', 'Core және кітапханалар нұсқасын жоба сипаттамасына жазу', 'Write the Core and library versions in the project description'),
          L('Всегда ставить самую новую', 'Әрқашан ең жаңасын орнату', 'Always install the newest'),
          L('Не обновлять ничего никогда', 'Ешқашан ештеңе жаңартпау', 'Never update anything'),
        ], 0, L('Версия — часть проекта, как схема. Обновление — отдельный шаг с проверкой.', 'Нұсқа — сұлба сияқты жобаның бөлігі. Жаңарту — тексерісі бар бөлек қадам.', 'The version is part of the project, like the schematic. Updating is a separate, tested step.'), 'microcontrollers'),
        numberQuiz('ledc-args', L('Сколько аргументов у ledcAttach(pin, freq, bits)?', 'ledcAttach(pin, freq, bits) неше аргумент алады?', 'How many arguments does ledcAttach(pin, freq, bits) take?'), 3, 0, undefined, L('Вывод, частота и разрядность — канал Core 3.x выбирает сам.', 'Шықпа, жиілік және разрядтылық — Core 3.x арнаны өзі таңдайды.', 'Pin, frequency and resolution — Core 3.x picks the channel itself.'), 'microcontrollers'),
      ],
    },
    // 3
    {
      title: L('Чтение распиновки', 'Шықпалар картасын оқу', 'Reading the pinout'),
      goal: L('По таблице профиля выбрать для датчика вывод, на котором есть АЦП.', 'Профиль кестесі бойынша датчикке АЦП бар шықпаны таңдау.', 'Use the profile table to pick a pin with an ADC for the sensor.'),
      summary: L('Не каждый GPIO умеет измерять напряжение. Аналоговый вход — только на выводах АЦП1 или АЦП2. GPIO 5 — цифровой, 6–11 заняты флешем, 20 на DevKitC вообще нет.', 'Әр GPIO кернеуді өлшей алмайды. Аналогтық кіріс — тек АЦП1 немесе АЦП2 шықпаларында. GPIO 5 — цифрлық, 6–11 флешпен бос емес, DevKitC-те 20 мүлде жоқ.', 'Not every GPIO can measure voltage. An analog input exists only on ADC1 or ADC2 pins. GPIO 5 is digital, 6–11 belong to the flash, and the DevKitC has no GPIO 20 at all.'),
      minutes: 10,
      practice: 15,
      skills: ['microcontrollers', 'signals'],
      steps: [
        theory('profiles', L('Таблица профилей', 'Профильдер кестесі', 'The profile table'), PROFILES),
        lab({
          id: 'pinout',
          title: L('Вход для датчика', 'Датчикке кіріс', 'An input for the sensor'),
          task: L('Датчик 0…2,5 В подключили к GPIO 5 на DevKitC — показания нулевые. По таблице выбери вывод с АЦП.', '0…2,5 В датчигі DevKitC-те GPIO 5-ке қосылды — көрсеткіштер нөл. Кесте бойынша АЦП бар шықпаны таңда.', 'A 0…2.5 V sensor was wired to GPIO 5 on the DevKitC — the readings are zero. Use the table to pick a pin with an ADC.'),
          scene: pm({ need: ['sensor'], defaults: { board: 'devkit', ...OK_PINS } }),
          controls: [pin('sensor', SENSOR, 39)],
          start: { sensor: 5 },
          predict: { label: L('Какое наибольшее напряжение покажет GPIO 5 при развёртке до 2,5 В?', '2,5 В-қа дейінгі өрісте GPIO 5 ең үлкен қандай кернеу көрсетеді?', 'What is the highest voltage GPIO 5 will show on a sweep up to 2.5 V?'), unit: 'V', compare: 'readMax' },
          checks: [metric('sensorOk', { eq: true, fail: L('На этом выводе датчик не читается.', 'Бұл шықпада датчик оқылмайды.', 'The sensor cannot be read on this pin.') })],
          hints: [
            L('GPIO 5 нет ни в строке АЦП1, ни в строке АЦП2.', 'GPIO 5 АЦП1 жолында да, АЦП2 жолында да жоқ.', 'GPIO 5 is in neither the ADC1 nor the ADC2 row.'),
            L('АЦП1 на DevKitC — 32…39.', 'DevKitC-те АЦП1 — 32…39.', 'ADC1 on the DevKitC is 32…39.'),
            L('Например, GPIO 34.', 'Мысалы, GPIO 34.', 'For example, GPIO 34.'),
          ],
          reference: { config: { sensor: 34 } },
          wrong: { config: { sensor: 5 }, why: L('У GPIO 5 нет АЦП.', 'GPIO 5-те АЦП жоқ.', 'GPIO 5 has no ADC.') },
          wrongs: [{ config: { sensor: 7 }, why: L('GPIO 7 занят флеш-памятью: плата даже не загрузится.', 'GPIO 7 флеш-жадпен бос емес: плата тіпті жүктелмейді.', 'GPIO 7 belongs to the flash: the board will not even boot.') }],
          alt: [{ config: { sensor: 32 } }, { config: { sensor: 36 } }],
          skill: 'signals',
        }),
        numberQuiz('adc1-count', L('Сколько выводов АЦП1 у DevKitC (32…39)?', 'DevKitC-те неше АЦП1 шықпасы бар (32…39)?', 'How many ADC1 pins does the DevKitC have (32…39)?'), 8, 0, undefined, L('32, 33, 34, 35, 36, 37, 38, 39 — восемь (на плате выведены не все).', '32, 33, 34, 35, 36, 37, 38, 39 — сегіз (платаға бәрі шығарылмаған).', '32, 33, 34, 35, 36, 37, 38, 39 — eight (not all are broken out on the board).'), 'microcontrollers'),
      ],
    },
    // 4
    {
      title: L('Выводы только для входа', 'Тек кіріс шықпалары', 'Input-only pins'),
      goal: L('Найти выход, непригодный на DevKitC, и переназначить светодиод.', 'DevKitC-те жарамсыз шығысты тауып, жарықдиодты қайта тағайындау.', 'Find an output that is unusable on the DevKitC and reassign the LED.'),
      summary: L('GPIO 34–39 у DevKitC — только входы: у них нет выходного каскада и внутренней подтяжки. Светодиод на GPIO 35 не загорится никогда. На S3 таких выводов нет — тот же номер там работает.', 'DevKitC-тің GPIO 34–39 — тек кірістер: оларда шығыс каскады мен ішкі тарту жоқ. GPIO 35-тегі жарықдиод ешқашан жанбайды. S3-те мұндай шықпалар жоқ — сол нөмір онда жұмыс істейді.', 'DevKitC GPIO 34–39 are inputs only: they have no output stage and no internal pull-up. An LED on GPIO 35 will never light. The S3 has no such pins — the same number works there.'),
      minutes: 10,
      practice: 15,
      skills: ['microcontrollers'],
      steps: [
        lab({
          id: 'input-only',
          mode: 'experiment',
          title: L('Тёмный светодиод', 'Сөнген жарықдиод', 'A dark LED'),
          task: L('Светодиод и кнопку подключили к GPIO 35 и 27. На S3 всё работает, на DevKitC светодиод тёмный. Сверь тип ножки с документацией и переназначь светодиод так, чтобы работало на обеих.', 'Жарықдиод пен түйме GPIO 35 және 27-ге қосылды. S3-те бәрі жұмыс істейді, DevKitC-те жарықдиод сөнген. Аяқ түрін құжаттамамен салыстырып, жарықдиодты екеуінде де жұмыс істейтіндей қайта тағайында.', 'The LED and the button were wired to GPIO 35 and 27. On the S3 everything works; on the DevKitC the LED is dark. Check the pin type against the datasheet and reassign the LED so it works on both.'),
          scene: pm({ need: ['led', 'btn'], defaults: { btn: 4, ...OK_PINS } }),
          variants: [{ board: 'devkit' }, { board: 's3' }],
          variantLabels: [L('DevKitC', 'DevKitC', 'DevKitC'), L('S3', 'S3', 'S3')],
          controls: [pin('led', LED, 39)],
          start: { led: 35 },
          predict: { label: L('Сколько проблем найдёт проверка на DevKitC?', 'DevKitC-те тексеру неше мәселе табады?', 'How many problems will the check find on the DevKitC?'), unit: '', compare: 'issues' },
          checks: [metric('ledWorks', { eq: true, fail: L('Светодиод на этом выводе не работает.', 'Бұл шықпадағы жарықдиод жұмыс істемейді.', 'The LED does not work on this pin.') }), metric('inputOnlyOut', { eq: false })],
          hints: [
            L('Найди строку «Только вход» в таблице.', 'Кестеден «Тек кіріс» жолын тап.', 'Find the “Input only” row in the table.'),
            L('Нужен вывод, обычный на обеих платах.', 'Екі платада да қарапайым шықпа керек.', 'You need a pin that is ordinary on both boards.'),
            L('Например, GPIO 18.', 'Мысалы, GPIO 18.', 'For example, GPIO 18.'),
          ],
          reference: { config: { led: 18 } },
          wrong: { config: { led: 35 }, why: L('GPIO 35 на DevKitC — только вход.', 'DevKitC-те GPIO 35 — тек кіріс.', 'GPIO 35 on the DevKitC is input only.') },
          wrongs: [{ config: { led: 33 }, why: L('GPIO 33 на S3 занят памятью.', 'S3-те GPIO 33 жадпен бос емес.', 'GPIO 33 on the S3 belongs to the memory.') }],
          alt: [{ config: { led: 16 } }],
          skill: 'microcontrollers',
        }),
        numberQuiz('only-in', L('Сколько выводов «только вход» у DevKitC (34…39)?', 'DevKitC-те неше «тек кіріс» шықпасы бар (34…39)?', 'How many input-only pins does the DevKitC have (34…39)?'), 6, 0, undefined, L('34, 35, 36, 37, 38, 39 — шесть. Им подходит роль датчика, но не светодиода.', '34, 35, 36, 37, 38, 39 — алты. Оларға датчик рөлі сәйкес, жарықдиод емес.', '34, 35, 36, 37, 38, 39 — six. They suit a sensor but not an LED.'), 'microcontrollers'),
        choice('btn-34', L('Кнопку подключили к GPIO 34 с INPUT_PULLUP. Что не так?', 'Түйме INPUT_PULLUP-пен GPIO 34-ке қосылды. Не дұрыс емес?', 'A button is on GPIO 34 with INPUT_PULLUP. What is wrong?'), [
          L('У 34–39 нет внутренней подтяжки — нужен внешний резистор', '34–39-да ішкі тарту жоқ — сыртқы резистор керек', 'Pins 34–39 have no internal pull-up — an external resistor is needed'),
          L('Всё правильно', 'Бәрі дұрыс', 'Everything is right'),
          L('Кнопки на ESP32 не работают', 'ESP32-де түймелер жұмыс істемейді', 'Buttons do not work on an ESP32'),
        ], 0, L('Без подтяжки вход «висит» и сам собой переключается.', 'Тартусыз кіріс «ілініп» өздігінен ауысады.', 'Without a pull-up the input floats and switches by itself.'), 'electricity'),
      ],
    },
    // 5
    {
      title: L('Стартовые уровни', 'Бастапқы деңгейлер', 'Boot levels'),
      goal: L('Убрать кнопку со стартового вывода, из-за которого плата не загружается.', 'Плата жүктелмейтін бастапқы шықпадан түймені алып тастау.', 'Move the button off the strapping pin that stops the board from booting.'),
      summary: L('В момент сброса чип читает уровни стартовых выводов: GPIO 12 задаёт напряжение флеша, GPIO 0 в LOW включает режим прошивки. Кнопка с подтяжкой на GPIO 12 держит HIGH — флеш получает неверное питание, плата не стартует.', 'Қалпына келтіру сәтінде чип бастапқы шықпалардың деңгейлерін оқиды: GPIO 12 флеш кернеуін береді, LOW-дағы GPIO 0 жүктеу режимін қосады. GPIO 12-дегі тартуы бар түйме HIGH ұстайды — флеш қате қорек алады, плата іске қосылмайды.', 'At reset the chip reads the strapping pins: GPIO 12 sets the flash voltage, GPIO 0 LOW enters download mode. A button with a pull-up on GPIO 12 holds it HIGH — the flash gets the wrong supply and the board does not start.'),
      minutes: 11,
      practice: 15,
      skills: ['microcontrollers', 'electricity'],
      steps: [
        lab({
          id: 'strap',
          title: L('Плата не стартует', 'Плата іске қосылмайды', 'The board does not start'),
          task: L('Кнопку повесили на GPIO 12 с подтяжкой — DevKitC перестала загружаться. Переназначь кнопку на обычный вывод.', 'Түйме тартумен GPIO 12-ге ілінді — DevKitC жүктелуін тоқтатты. Түймені қарапайым шықпаға қайта тағайында.', 'The button was put on GPIO 12 with a pull-up — the DevKitC stopped booting. Reassign the button to an ordinary pin.'),
          scene: pm({ need: ['led', 'btn'], defaults: { board: 'devkit', led: 2, ...OK_PINS } }),
          controls: [pin('btn', BTN, 39)],
          start: { btn: 12 },
          predict: { label: L('Сколько узлов заработает (0 — плата не загрузилась)?', 'Неше түйін жұмыс істейді (0 — плата жүктелмеді)?', 'How many parts will work (0 — the board did not boot)?'), unit: '', compare: 'issues' },
          checks: [metric('booted', { eq: true, fail: L('Плата не загрузилась.', 'Плата жүктелмеді.', 'The board did not boot.') }), metric('btnWorks', { eq: true }), metric('strap', { eq: false })],
          hints: [
            L('Найди строку «Стартовые» в таблице.', 'Кестеден «Бастапқы» жолын тап.', 'Find the “Strapping” row in the table.'),
            L('0, 2, 5, 12, 15 для кнопки с подтяжкой не годятся.', '0, 2, 5, 12, 15 тартуы бар түймеге жарамайды.', '0, 2, 5, 12, 15 do not suit a button with a pull-up.'),
            L('Например, GPIO 27.', 'Мысалы, GPIO 27.', 'For example, GPIO 27.'),
          ],
          reference: { config: { btn: 27 } },
          wrong: { config: { btn: 12 }, why: L('GPIO 12 в HIGH при старте ломает питание флеша.', 'Іске қосу кезінде HIGH-тағы GPIO 12 флеш қорегін бұзады.', 'GPIO 12 HIGH at boot breaks the flash supply.') },
          wrongs: [{ config: { btn: 0 }, why: L('GPIO 0 — тоже стартовый: нажатие при сбросе включит режим прошивки.', 'GPIO 0 — бұл да бастапқы: қалпына келтіру кезінде басу жүктеу режимін қосады.', 'GPIO 0 is a strapping pin too: a press at reset enters download mode.') }],
          alt: [{ config: { btn: 33 } }],
          skill: 'electricity',
        }),
        choice('boot-btn', L('Для чего на DevKitC кнопка BOOT на GPIO 0?', 'DevKitC-тегі GPIO 0-дегі BOOT түймесі не үшін?', 'What is the BOOT button on GPIO 0 of the DevKitC for?'), [
          L('Держать GPIO 0 в LOW при сбросе, чтобы залить прошивку', 'Микробағдарлама жүктеу үшін қалпына келтіру кезінде GPIO 0-ді LOW-да ұстау', 'To hold GPIO 0 LOW at reset to upload firmware'),
          L('Включать Wi-Fi', 'Wi-Fi қосу', 'To turn on Wi-Fi'),
          L('Перезагружать плату', 'Платаны қайта жүктеу', 'To restart the board'),
        ], 0, L('Перезагрузка — кнопка EN. BOOT меняет то, что чип сделает после сброса.', 'Қайта жүктеу — EN түймесі. BOOT чиптің қалпына келгеннен кейін не істейтінін өзгертеді.', 'Restart is the EN button. BOOT changes what the chip does after reset.'), 'microcontrollers'),
        numberQuiz('strap-count', L('Сколько стартовых выводов у DevKitC (0, 2, 5, 12, 15)?', 'DevKitC-тің неше бастапқы шықпасы бар (0, 2, 5, 12, 15)?', 'How many strapping pins does the DevKitC have (0, 2, 5, 12, 15)?'), 5, 0, undefined, L('Пять. Светодиод на GPIO 2 допустим: он не мешает уровню при старте.', 'Бесеу. GPIO 2-дегі жарықдиод рұқсат: ол іске қосу деңгейіне кедергі жасамайды.', 'Five. The LED on GPIO 2 is allowed: it does not disturb the boot level.'), 'microcontrollers'),
      ],
    },
    // 6
    {
      title: L('Занятые линии', 'Бос емес желілер', 'Busy lines'),
      goal: L('Воспроизвести ошибку «номера ножек перенесены буквально», найти момент расхождения, изменить один параметр и проверить на новом варианте.', '«Аяқ нөмірлері сөзбе-сөз көшірілді» қатесін қайталау, сәйкессіздік сәтін табу, бір параметрді өзгерту және жаңа нұсқада тексеру.', 'Reproduce the mistake “pin numbers copied literally”, find the divergence, change one parameter and check on a new variant.'),
      summary: L('На Uno сервопривод висел на выводе 9. На DevKitC GPIO 9 — линия флеш-памяти: скетч, который трогает её, не даёт чипу читать программу. Номер ножки — свойство платы, его не переносят, а назначают по таблице.', 'Uno-да серво 9-шықпада болды. DevKitC-те GPIO 9 — флеш-жад желісі: оған тиетін скетч чипке бағдарламаны оқуға мүмкіндік бермейді. Аяқ нөмірі — платаның қасиеті, оны көшірмейді, кесте бойынша тағайындайды.', 'On the Uno the servo was on pin 9. On the DevKitC GPIO 9 is a flash line: a sketch touching it stops the chip from reading its program. A pin number belongs to the board; it is assigned from the table, not copied.'),
      minutes: 12,
      practice: 16,
      skills: ['microcontrollers'],
      steps: [
        lab({
          id: 'busy',
          mode: 'experiment',
          title: L('Сервопривод с Uno', 'Uno-дан серво', 'The servo from the Uno'),
          task: L('Номера перенесены с Uno: светодиод 13, серво 9. Найди, какой узел ломает загрузку, измени один вывод и проверь на втором устройстве с кнопкой.', 'Нөмірлер Uno-дан көшірілді: жарықдиод 13, серво 9. Қай түйін жүктеуді бұзатынын тап, бір шықпаны өзгерт және түймесі бар екінші құрылғыда тексер.', 'The numbers were copied from the Uno: LED 13, servo 9. Find which part breaks booting, change one pin and check on the second device with a button.'),
          scene: pm({ servoHz: 50, defaults: { board: 'devkit', led: 13, btn: 27, ...OK_PINS, bits: 16 } }),
          variants: [{ need: ['led', 'servo'] }, { need: ['led', 'btn', 'servo'] }],
          variantLabels: [L('Светодиод + серво', 'Жарықдиод + серво', 'LED + servo'), L('Новый вариант: + кнопка', 'Жаңа нұсқа: + түйме', 'New variant: + button')],
          controls: [pin('servo', SERVO, 39)],
          start: { servo: 9 },
          predict: { label: L('Сколько проблем покажет проверка карты с Uno?', 'Uno картасын тексеру неше мәселе көрсетеді?', 'How many problems will the check of the Uno map show?'), unit: '', compare: 'issues' },
          checks: [metric('booted', { eq: true, fail: L('Плата не загрузилась: вывод занят флешем.', 'Плата жүктелмеді: шықпа флешпен бос емес.', 'The board did not boot: the pin belongs to the flash.') }), metric('allOk', { eq: true })],
          hints: [
            L('Проблема — servo-flash: GPIO 9 в строке «Флеш-память».', 'Мәселе — servo-flash: GPIO 9 «Флеш-жад» жолында.', 'The problem is servo-flash: GPIO 9 is in the “Flash” row.'),
            L('Меняй только вывод сервопривода.', 'Тек серво шықпасын өзгерт.', 'Change only the servo pin.'),
            L('Например, GPIO 18.', 'Мысалы, GPIO 18.', 'For example, GPIO 18.'),
          ],
          reference: { config: { servo: 18 } },
          wrong: { config: { servo: 9 }, why: L('GPIO 9 — линия флеша: плата не загружается.', 'GPIO 9 — флеш желісі: плата жүктелмейді.', 'GPIO 9 is a flash line: the board does not boot.') },
          wrongs: [{ config: { servo: 27 }, why: L('GPIO 27 уже занят кнопкой во втором варианте.', 'GPIO 27 екінші нұсқада түймемен бос емес.', 'GPIO 27 is already used by the button in the second variant.') }, { config: { servo: 1 }, why: L('GPIO 1 — TX порта: монитор и загрузка сломаются.', 'GPIO 1 — порттың TX-і: монитор мен жүктеу бұзылады.', 'GPIO 1 is the port TX: the monitor and upload will break.') }],
          alt: [{ config: { servo: 25 } }],
          skill: 'microcontrollers',
        }),
        choice('uart-lines', L('Почему GPIO 1 и 3 на DevKitC лучше не занимать?', 'DevKitC-тегі GPIO 1 мен 3-ті неге алмаған жөн?', 'Why should GPIO 1 and 3 on the DevKitC stay free?'), [
          L('Это линии UART0: по ним идут загрузка скетча и монитор порта', 'Бұл UART0 желілері: олар арқылы скетч жүктеу және порт мониторы жүреді', 'They are UART0: sketch upload and the port monitor use them'),
          L('Они слишком слабые', 'Олар тым әлсіз', 'They are too weak'),
          L('Их нет', 'Олар жоқ', 'They do not exist'),
        ], 0, L('То же на S3 — 43 и 44, а 19 и 20 занимает USB.', 'S3-те де солай — 43 және 44, ал 19 бен 20-ны USB алады.', 'The same on the S3 — 43 and 44, and USB takes 19 and 20.'), 'microcontrollers'),
        numberQuiz('flash-n', L('Сколько выводов DevKitC (6…11) занято флеш-памятью?', 'DevKitC-тің неше шықпасы (6…11) флеш-жадпен бос емес?', 'How many DevKitC pins (6…11) belong to the flash?'), 6, 0, undefined, L('6, 7, 8, 9, 10, 11 — шесть. Uno-шные 9 и 10 здесь недоступны.', '6, 7, 8, 9, 10, 11 — алты. Uno-дағы 9 бен 10 мұнда қолжетімсіз.', '6, 7, 8, 9, 10, 11 — six. The Uno’s 9 and 10 are unavailable here.'), 'microcontrollers'),
      ],
    },
    // 7
    {
      title: L('Проверка уровней логики', 'Логика деңгейлерін тексеру', 'Checking logic levels'),
      goal: L('Не допустить 4,5 В на входе ESP32 и пересчитать максимум на выводе.', 'ESP32 кірісінде 4,5 В болдырмау және шықпадағы максимумды қайта есептеу.', 'Keep 4.5 V off an ESP32 input and recalculate the maximum at the pin.'),
      summary: L('Uno живёт на 5 В, ESP32 — на 3,3 В, вход выдерживает не больше 3,6 В. Датчик с выходом до 4,5 В подключают через делитель 1:2: на выводе будет не больше 2,25 В.', 'Uno 5 В-та, ESP32 3,3 В-та жұмыс істейді, кіріс 3,6 В-тан аспайды. Шығысы 4,5 В-қа дейінгі датчикті 1:2 бөлгіш арқылы қосады: шықпада 2,25 В-тан аспайды.', 'The Uno lives at 5 V, the ESP32 at 3.3 V; an input tolerates no more than 3.6 V. A sensor with an output up to 4.5 V is wired through a 1:2 divider: the pin sees at most 2.25 V.'),
      minutes: 11,
      practice: 15,
      skills: ['electricity', 'signals'],
      steps: [
        lab({
          id: 'levels',
          title: L('Датчик на 5 В', '5 В датчик', 'A 5 V sensor'),
          task: L('Датчик с Uno даёт 0…4,5 В. Защити вход ESP32 и запиши максимальное напряжение на выводе.', 'Uno датчигі 0…4,5 В береді. ESP32 кірісін қорға және шықпадағы ең үлкен кернеуді жаз.', 'The sensor from the Uno gives 0…4.5 V. Protect the ESP32 input and write the maximum voltage at the pin.'),
          scene: pm({ need: ['sensor'], sensorMax: 4.5, sensor5v: true, defaults: { board: 'devkit', sensor: 34, ...OK_PINS } }),
          controls: [divToggle],
          start: { divider: false },
          answers: [numAnswer('vpin', L('Максимум на выводе', 'Шықпадағы максимум', 'Maximum at the pin'), 'V')],
          predict: { label: L('Какое напряжение без делителя попадёт на вывод в худшем случае?', 'Бөлгішсіз ең нашар жағдайда шықпаға қандай кернеу түседі?', 'What voltage reaches the pin in the worst case without a divider?'), unit: 'V', compare: 'vPinMax' },
          checks: [metric('over36', { eq: false, fail: L('На выводе больше 3,6 В — вход повреждается.', 'Шықпада 3,6 В-тан көп — кіріс бүлінеді.', 'More than 3.6 V on the pin — the input gets damaged.') }), metric('sensorOk', { eq: true }), answerIs('vpin', 'vPinMax', { tol: 0.03 })],
          hints: [
            L('4,5 В > 3,6 В: напрямую нельзя.', '4,5 В > 3,6 В: тікелей болмайды.', '4.5 V > 3.6 V: not directly.'),
            L('Включи делитель 1:2.', '1:2 бөлгішті қос.', 'Enable the 1:2 divider.'),
            L('4,5 / 2 = 2,25 В.', '4,5 / 2 = 2,25 В.', '4.5 / 2 = 2.25 V.'),
          ],
          reference: { config: { divider: true }, answers: { vpin: 2.25 } },
          wrong: { config: { divider: false }, answers: { vpin: 4.5 }, why: L('Без делителя на вход идёт 4,5 В.', 'Бөлгішсіз кіріске 4,5 В барады.', 'Without a divider 4.5 V reaches the input.') },
          wrongs: [{ config: { divider: true }, answers: { vpin: 4.5 }, why: L('Делитель включён, но максимум не пересчитан.', 'Бөлгіш қосылған, бірақ максимум қайта есептелмеген.', 'The divider is on but the maximum was not recalculated.') }],
          skill: 'electricity',
        }),
        numberQuiz('div', L('Делитель из 10 кОм сверху и 20 кОм снизу, вход 4,5 В. Сколько на выводе?', 'Жоғарыда 10 кОм және төменде 20 кОм бөлгіш, кіріс 4,5 В. Шықпада қанша?', 'A divider of 10 kΩ on top and 20 kΩ below, input 4.5 V. What is at the pin?'), 3, 0.02, L('В', 'В', 'V'), L('4,5 · 20 / 30 = 3,0 В — укладывается в 3,6 В, но почти без запаса.', '4,5 · 20 / 30 = 3,0 В — 3,6 В-қа сыяды, бірақ қоры аз.', '4.5 · 20 / 30 = 3.0 V — within 3.6 V but with little margin.'), 'electricity'),
        choice('out-5v', L('Выход ESP32 3,3 В управляет входом 5-вольтового модуля. Что проверить?', 'ESP32-нің 3,3 В шығысы 5 вольттық модуль кірісін басқарады. Нені тексеру керек?', 'A 3.3 V ESP32 output drives a 5 V module input. What to check?'), [
          L('Порог HIGH модуля: 3,3 В может быть ниже него', 'Модульдің HIGH шегі: 3,3 В одан төмен болуы мүмкін', 'The module’s HIGH threshold: 3.3 V may be below it'),
          L('Ничего — 3,3 < 5, значит безопасно и работает', 'Ештеңе — 3,3 < 5, демек қауіпсіз және жұмыс істейді', 'Nothing — 3.3 < 5 so it is safe and works'),
          L('Сопротивление провода', 'Сым кедергісі', 'The wire resistance'),
        ], 0, L('Безопасно — да, но работать может не всегда: нужен модуль с порогом ниже 3,3 В или преобразователь уровней.', 'Қауіпсіз — иә, бірақ әрдайым жұмыс істемеуі мүмкін: шегі 3,3 В-тан төмен модуль немесе деңгей түрлендіргіші керек.', 'Safe — yes, but it may not always work: you need a module with a threshold below 3.3 V or a level shifter.'), 'electricity'),
      ],
    },
    // 8
    {
      title: L('АЦП и ослабление', 'АЦП және әлсірету', 'ADC and attenuation'),
      goal: L('Подобрать ослабление АЦП, чтобы датчик 0…2,5 В не упирался в потолок шкалы.', '0…2,5 В датчигі шкала төбесіне тірелмейтіндей АЦП әлсіретуін таңдау.', 'Choose the ADC attenuation so a 0…2.5 V sensor does not hit the scale ceiling.'),
      summary: L('Ослабление задаёт шкалу АЦП ESP32: 0 дБ — до 0,95 В, 2,5 дБ — 1,25 В, 6 дБ — 1,75 В, 11 дБ — около 3,1 В. Выше шкалы показания застывают на максимуме.', 'Әлсірету ESP32 АЦП шкаласын береді: 0 дБ — 0,95 В дейін, 2,5 дБ — 1,25 В, 6 дБ — 1,75 В, 11 дБ — шамамен 3,1 В. Шкаладан жоғары көрсеткіштер максимумда қатып қалады.', 'Attenuation sets the ESP32 ADC scale: 0 dB — up to 0.95 V, 2.5 dB — 1.25 V, 6 dB — 1.75 V, 11 dB — about 3.1 V. Above the scale the readings freeze at the maximum.'),
      minutes: 11,
      practice: 15,
      skills: ['signals', 'microcontrollers'],
      steps: [
        lab({
          id: 'atten',
          mode: 'experiment',
          title: L('Потолок шкалы', 'Шкала төбесі', 'The scale ceiling'),
          task: L('Датчик 0…2,5 В на GPIO 34. С ослаблением 0 дБ график упирается в полку. Подбери ослабление, при котором вся развёртка видна.', 'GPIO 34-те 0…2,5 В датчик. 0 дБ әлсіретуде график сөреге тіреледі. Бүкіл өріс көрінетін әлсіретуді таңда.', 'A 0…2.5 V sensor on GPIO 34. With 0 dB the graph hits a shelf. Choose an attenuation that shows the whole sweep.'),
          scene: pm({ need: ['sensor'], sensorMax: 2.5, defaults: { board: 'devkit', sensor: 34, core: '3', method: 'mv' } }),
          controls: [attenSel],
          start: { atten: '0' },
          predict: { label: L('До какого напряжения поднимется показание при 0 дБ?', '0 дБ кезінде көрсеткіш қандай кернеуге дейін көтеріледі?', 'Up to what voltage will the reading rise at 0 dB?'), unit: 'V', compare: 'readMax' },
          checks: [metric('saturates', { eq: false, fail: L('Сигнал выше шкалы: показания на полке.', 'Сигнал шкаладан жоғары: көрсеткіштер сөреде.', 'The signal is above the scale: the readings sit on a shelf.') }), metric('sensorOk', { eq: true })],
          hints: [
            L('Полка на 0,95 В — это предел шкалы 0 дБ.', '0,95 В-тағы сөре — 0 дБ шкаласының шегі.', 'The shelf at 0.95 V is the 0 dB scale limit.'),
            L('Нужна шкала больше 2,5 В.', '2,5 В-тан үлкен шкала керек.', 'You need a scale above 2.5 V.'),
            L('11 дБ — до 3,1 В.', '11 дБ — 3,1 В дейін.', '11 dB — up to 3.1 V.'),
          ],
          reference: { config: { atten: '11' } },
          wrong: { config: { atten: '0' }, why: L('Шкала 0,95 В меньше 2,5 В.', '0,95 В шкала 2,5 В-тан кіші.', 'A 0.95 V scale is smaller than 2.5 V.') },
          wrongs: [{ config: { atten: '6' }, why: L('1,75 В — всё ещё меньше 2,5 В.', '1,75 В — әлі де 2,5 В-тан кіші.', '1.75 V is still below 2.5 V.') }],
          skill: 'signals',
        }),
        numberQuiz('full11', L('Сколько вольт шкала АЦП ESP32 при ослаблении 11 дБ (около)?', '11 дБ әлсіретуде ESP32 АЦП шкаласы шамамен неше вольт?', 'About how many volts is the ESP32 ADC scale at 11 dB?'), 3.1, 0.05, L('В', 'В', 'V'), L('Около 3,1 В, а не 3,3 В: верх шкалы ESP32 не доходит до питания.', 'Шамамен 3,1 В, 3,3 В емес: ESP32 шкаласының жоғарғы жағы қорекке жетпейді.', 'About 3.1 V, not 3.3 V: the top of the ESP32 scale does not reach the supply.'), 'signals'),
        choice('small-sig', L('Сигнал 0…0,8 В. Какое ослабление выбрать?', 'Сигнал 0…0,8 В. Қандай әлсіретуді таңдау керек?', 'A 0…0.8 V signal. Which attenuation to choose?'), [
          L('0 дБ — самая мелкая шкала, которая вмещает сигнал', '0 дБ — сигналды сыйдыратын ең ұсақ шкала', '0 dB — the finest scale that fits the signal'),
          L('11 дБ — всегда', '11 дБ — әрқашан', '11 dB — always'),
          L('Без разницы', 'Айырмашылық жоқ', 'It makes no difference'),
        ], 0, L('Чем меньше шкала, тем меньше милливольт на один шаг кода.', 'Шкала неғұрлым кіші болса, код қадамына милливольт соғұрлым аз.', 'The smaller the scale, the fewer millivolts per code step.'), 'signals'),
      ],
    },
    // 9
    {
      title: L('Калиброванное напряжение', 'Калибрленген кернеу', 'Calibrated voltage'),
      goal: L('Пересчитать шкалу после переноса с Uno и получить ошибку не больше 0,05 В.', 'Uno-дан көшіргеннен кейін шкаланы қайта есептеу және 0,05 В-тан аспайтын қате алу.', 'Recalculate the scale after moving from the Uno and get an error of at most 0.05 V.'),
      summary: L('Формула Uno raw · 5 / 1023 на ESP32 врёт вдвое. Даже raw · 3,3 / 4095 ошибается до 0,1 В: АЦП ESP32 нелинеен. analogReadMilliVolts() использует заводскую калибровку чипа.', 'Uno-ның raw · 5 / 1023 формуласы ESP32-де екі есе қателеседі. Тіпті raw · 3,3 / 4095 0,1 В-қа дейін қателеседі: ESP32 АЦП-ы сызықты емес. analogReadMilliVolts() чиптің зауыттық калибрлеуін пайдаланады.', 'The Uno formula raw · 5 / 1023 is twice wrong on an ESP32. Even raw · 3.3 / 4095 errs by up to 0.1 V: the ESP32 ADC is non-linear. analogReadMilliVolts() uses the chip’s factory calibration.'),
      minutes: 12,
      practice: 16,
      skills: ['signals', 'data'],
      steps: [
        lab({
          id: 'calib',
          title: L('Шкала с Uno', 'Uno шкаласы', 'The Uno scale'),
          task: L('Измеритель перенесён с формулой 5 / 1023. Добейся ошибки по всей развёртке 0…2,5 В не больше 0,05 В.', 'Өлшегіш 5 / 1023 формуласымен көшірілді. 0…2,5 В бүкіл өрісте 0,05 В-тан аспайтын қатеге қол жеткіз.', 'The meter was moved with the formula 5 / 1023. Get an error of at most 0.05 V over the whole 0…2.5 V sweep.'),
          scene: pm({ need: ['sensor'], sensorMax: 2.5, defaults: { board: 'devkit', sensor: 34, core: '3', atten: '11' } }),
          controls: [methodSel, vrefSel, maxSel],
          start: { method: 'raw', vref: 5, adcMax: 1023 },
          predict: { label: L('Какой будет наибольшая ошибка с формулой Uno?', 'Uno формуласымен ең үлкен қате қандай болады?', 'What will the largest error be with the Uno formula?'), unit: 'V', compare: 'maxErr' },
          checks: [metric('maxErr', { max: 0.05, fail: L('Ошибка больше 0,05 В.', 'Қате 0,05 В-тан көп.', 'The error is above 0.05 V.') }), metric('sensorOk', { eq: true })],
          hints: [
            L('Код ESP32 — до 4095, питание 3,3 В: формула Uno не подходит.', 'ESP32 коды 4095-ке дейін, қорек 3,3 В: Uno формуласы жарамайды.', 'The ESP32 code goes to 4095 at 3.3 V: the Uno formula does not fit.'),
            L('Даже 3,3 / 4095 даёт до 0,1 В ошибки посередине.', 'Тіпті 3,3 / 4095 ортасында 0,1 В-қа дейін қате береді.', 'Even 3.3 / 4095 errs by up to 0.1 V in the middle.'),
            L('analogReadMilliVolts() — калиброванное значение.', 'analogReadMilliVolts() — калибрленген мән.', 'analogReadMilliVolts() gives a calibrated value.'),
          ],
          reference: { config: { method: 'mv', vref: 5, adcMax: 1023 } },
          wrong: { config: { method: 'raw', vref: 5, adcMax: 1023 }, why: L('Формула Uno: показания в разы больше.', 'Uno формуласы: көрсеткіштер бірнеше есе көп.', 'The Uno formula: readings several times too high.') },
          wrongs: [{ config: { method: 'raw', vref: 3.3, adcMax: 4095 }, why: L('Формула 3,3 / 4095 не учитывает нелинейность АЦП.', '3,3 / 4095 формуласы АЦП сызықсыздығын ескермейді.', 'The 3.3 / 4095 formula ignores the ADC non-linearity.') }],
          alt: [{ config: { method: 'mv', vref: 3.3, adcMax: 4095 } }],
          skill: 'signals',
        }),
        numberQuiz('uno-err', L('Код 2048 по формуле Uno (5 / 1023): сколько вольт покажет ESP32 (до сотых)?', 'Uno формуласы (5 / 1023) бойынша 2048 коды: ESP32 неше вольт көрсетеді (жүздікке дейін)?', 'Code 2048 with the Uno formula (5 / 1023): how many volts will the ESP32 show (to hundredths)?'), 10.01, 0.02, L('В', 'В', 'V'), L('2048 · 5 / 1023 ≈ 10,01 В — невозможное значение для входа 3,3 В.', '2048 · 5 / 1023 ≈ 10,01 В — 3,3 В кіріс үшін мүмкін емес мән.', '2048 · 5 / 1023 ≈ 10.01 V — impossible for a 3.3 V input.'), 'data'),
        choice('two-point', L('Калибровки нет. Как улучшить формулу?', 'Калибрлеу жоқ. Формуланы қалай жақсартуға болады?', 'There is no calibration. How to improve the formula?'), [
          L('Измерить две известные точки и построить поправку по ним', 'Екі белгілі нүктені өлшеп, солар бойынша түзету құру', 'Measure two known points and build a correction from them'),
          L('Умножить на 2', '2-ге көбейту', 'Multiply by 2'),
          L('Никак', 'Ешқалай', 'There is no way'),
        ], 0, L('Две точки задают наклон и смещение; лучше — несколько точек по всей шкале.', 'Екі нүкте көлбеу мен ығысуды береді; бүкіл шкала бойынша бірнеше нүкте жақсырақ.', 'Two points give the slope and offset; several points across the scale are better.'), 'data'),
      ],
    },
    // 10
    {
      title: L('Частота и разрядность LEDC', 'LEDC жиілігі және разрядтылығы', 'LEDC frequency and resolution'),
      goal: L('Подобрать разрядность ШИМ для сервопривода 50 Гц в пределах 80 МГц таймера.', 'Таймердің 80 МГц шегінде 50 Гц серво үшін ШИМ разрядтылығын таңдау.', 'Choose the PWM resolution for a 50 Hz servo within the 80 MHz timer limit.'),
      summary: L('LEDC ESP32 считает импульсы от 80 МГц: частота × 2^разрядность не может превышать 80 МГц. Для 50 Гц предел — 20 бит; 16 бит дают шаг около 0,3 мкс — с запасом для серво.', 'ESP32 LEDC 80 МГц-тен импульстерді санайды: жиілік × 2^разрядтылық 80 МГц-тен аспауы керек. 50 Гц үшін шек — 20 бит; 16 бит шамамен 0,3 мкс қадам береді — серво үшін қормен.', 'The ESP32 LEDC counts pulses from 80 MHz: frequency × 2^resolution cannot exceed 80 MHz. For 50 Hz the limit is 20 bits; 16 bits give a step of about 0.3 µs — plenty for a servo.'),
      minutes: 11,
      practice: 15,
      skills: ['microcontrollers', 'control'],
      steps: [
        lab({
          id: 'ledc',
          title: L('Слишком точный ШИМ', 'Тым дәл ШИМ', 'Too fine a PWM'),
          task: L('Для плавного серво поставили 21 бит — ШИМ не запускается. Подбери разрядность и запиши наибольшую допустимую для 50 Гц.', 'Тегіс серво үшін 21 бит қойылды — ШИМ іске қосылмайды. Разрядтылықты таңдап, 50 Гц үшін ең үлкен рұқсат етілгенін жаз.', 'For a smooth servo 21 bits were set — the PWM does not start. Choose the resolution and write the largest allowed for 50 Hz.'),
          scene: pm({ need: ['servo'], servoHz: 50, defaults: { board: 'devkit', servo: 18, ...OK_PINS } }),
          controls: [freqRange, bitsRange],
          start: { freq: 50, bits: 21 },
          answers: [numAnswer('maxbits', L('Наибольшая разрядность при 50 Гц', '50 Гц кезіндегі ең үлкен разрядтылық', 'Largest resolution at 50 Hz'), 'bit')],
          predict: { label: L('Какую тактовую частоту (МГц) требуют 50 Гц и 21 бит?', '50 Гц және 21 бит қандай такт жиілігін (МГц) талап етеді?', 'What clock (MHz) do 50 Hz and 21 bits require?'), unit: 'MHz', compare: 'ledcHz' },
          checks: [metric('ledcOk', { eq: true, fail: L('freq · 2^bits больше 80 МГц.', 'freq · 2^bits 80 МГц-тен көп.', 'freq · 2^bits exceeds 80 MHz.') }), metric('servoOk', { eq: true }), answerIs('maxbits', 'maxLedcBits')],
          hints: [
            L('50 · 2²¹ ≈ 105 МГц > 80 МГц.', '50 · 2²¹ ≈ 105 МГц > 80 МГц.', '50 · 2²¹ ≈ 105 MHz > 80 MHz.'),
            L('Частоту не трогай: серво нужно 50 Гц.', 'Жиілікке тиіспе: сервоға 50 Гц керек.', 'Leave the frequency: the servo needs 50 Hz.'),
            L('50 · 2²⁰ ≈ 52 МГц — ещё можно; возьми 16 бит с запасом.', '50 · 2²⁰ ≈ 52 МГц — әлі болады; қормен 16 бит ал.', '50 · 2²⁰ ≈ 52 MHz still fits; take 16 bits with margin.'),
          ],
          reference: { config: { freq: 50, bits: 16 }, answers: { maxbits: 20 } },
          wrong: { config: { freq: 50, bits: 21 }, answers: { maxbits: 21 }, why: L('21 бит при 50 Гц требуют 105 МГц.', '50 Гц кезінде 21 бит 105 МГц талап етеді.', '21 bits at 50 Hz need 105 MHz.') },
          wrongs: [{ config: { freq: 1000, bits: 14 }, answers: { maxbits: 20 }, why: L('Частота 1000 Гц не подходит сервоприводу.', '1000 Гц жиілігі сервоға жарамайды.', 'A 1000 Hz frequency does not suit a servo.') }],
          alt: [{ config: { freq: 50, bits: 20 }, answers: { maxbits: 20 } }],
          skill: 'control',
        }),
        numberQuiz('step-us', L('Период 50 Гц — 20 000 мкс. Шаг при 16 битах (до сотых), мкс?', '50 Гц периоды — 20 000 мкс. 16 биттегі қадам (жүздікке дейін), мкс?', 'The 50 Hz period is 20,000 µs. The step at 16 bits (to hundredths), µs?'), 0.31, 0.01, L('мкс', 'мкс', 'µs'), L('20 000 / 65 536 ≈ 0,31 мкс — серво различает около 1 мкс.', '20 000 / 65 536 ≈ 0,31 мкс — серво шамамен 1 мкс-ты ажыратады.', '20,000 / 65,536 ≈ 0.31 µs — a servo resolves about 1 µs.'), 'control'),
        numberQuiz('led-bits', L('Светодиод на 5000 Гц. Наибольшая разрядность (80 МГц)?', '5000 Гц-тегі жарықдиод. Ең үлкен разрядтылық (80 МГц)?', 'An LED at 5000 Hz. The largest resolution (80 MHz)?'), 13, 0, undefined, L('5000 · 2¹⁴ ≈ 82 МГц — много; 5000 · 2¹³ ≈ 41 МГц — 13 бит.', '5000 · 2¹⁴ ≈ 82 МГц — көп; 5000 · 2¹³ ≈ 41 МГц — 13 бит.', '5000 · 2¹⁴ ≈ 82 MHz is too much; 5000 · 2¹³ ≈ 41 MHz — 13 bits.'), 'microcontrollers'),
      ],
    },
    // 11
    {
      title: L('Конфликт ресурсов', 'Ресурстар қақтығысы', 'A resource conflict'),
      goal: L('Перенести датчик с АЦП2 на АЦП1, когда устройство включает Wi-Fi.', 'Құрылғы Wi-Fi қосқанда датчикті АЦП2-ден АЦП1-ге көшіру.', 'Move the sensor from ADC2 to ADC1 when the device turns on Wi-Fi.'),
      summary: L('Радиомодуль ESP32 использует АЦП2: пока работает Wi-Fi, analogRead на GPIO 0, 2, 4, 12–15, 25–27 возвращает ошибку. Датчики устройства с сетью ставят на АЦП1.', 'ESP32 радиомодулі АЦП2-ні пайдаланады: Wi-Fi жұмыс істеп тұрғанда GPIO 0, 2, 4, 12–15, 25–27-дегі analogRead қате қайтарады. Желісі бар құрылғының датчиктерін АЦП1-ге қояды.', 'The ESP32 radio uses ADC2: while Wi-Fi runs, analogRead on GPIO 0, 2, 4, 12–15, 25–27 returns an error. Sensors of a networked device go on ADC1.'),
      minutes: 11,
      practice: 15,
      skills: ['microcontrollers', 'networks'],
      steps: [
        lab({
          id: 'adc2',
          mode: 'experiment',
          title: L('Датчик пропал с Wi-Fi', 'Датчик Wi-Fi-мен жоғалды', 'The sensor vanished with Wi-Fi'),
          task: L('Без сети датчик на GPIO 25 работал. Когда устройство включило Wi-Fi, показания пропали. Перенеси датчик на вывод, который работает в обоих режимах.', 'Желісіз GPIO 25-тегі датчик жұмыс істеді. Құрылғы Wi-Fi қосқанда көрсеткіштер жоғалды. Датчикті екі режимде де жұмыс істейтін шықпаға көшір.', 'Without the network the sensor on GPIO 25 worked. When the device turned on Wi-Fi, the readings vanished. Move the sensor to a pin that works in both modes.'),
          scene: pm({ need: ['sensor'], defaults: { board: 'devkit', ...OK_PINS } }),
          variants: [{ wifi: false }, { wifi: true }],
          variantLabels: [L('Без Wi-Fi', 'Wi-Fi-сыз', 'Without Wi-Fi'), L('С Wi-Fi', 'Wi-Fi-мен', 'With Wi-Fi')],
          controls: [pin('sensor', SENSOR, 39)],
          start: { sensor: 25 },
          predict: { label: L('Сколько проблем покажет проверка с Wi-Fi?', 'Wi-Fi-мен тексеру неше мәселе көрсетеді?', 'How many problems will the check show with Wi-Fi?'), unit: '', compare: 'issues' },
          checks: [metric('sensorOk', { eq: true, fail: L('Датчик не читается в одном из режимов.', 'Датчик режимдердің бірінде оқылмайды.', 'The sensor cannot be read in one of the modes.') }), metric('adc2Wifi', { eq: false })],
          hints: [
            L('GPIO 25 — в строке АЦП2.', 'GPIO 25 — АЦП2 жолында.', 'GPIO 25 is in the ADC2 row.'),
            L('АЦП2 занят радио, пока работает Wi-Fi.', 'Wi-Fi жұмыс істеп тұрғанда АЦП2 радиомен бос емес.', 'ADC2 is taken by the radio while Wi-Fi runs.'),
            L('АЦП1: 32…39, например 33.', 'АЦП1: 32…39, мысалы 33.', 'ADC1: 32…39, for example 33.'),
          ],
          reference: { config: { sensor: 33 } },
          wrong: { config: { sensor: 25 }, why: L('GPIO 25 — АЦП2: с Wi-Fi не читается.', 'GPIO 25 — АЦП2: Wi-Fi-мен оқылмайды.', 'GPIO 25 is ADC2: unreadable with Wi-Fi.') },
          wrongs: [{ config: { sensor: 4 }, why: L('GPIO 4 — тоже АЦП2.', 'GPIO 4 — бұл да АЦП2.', 'GPIO 4 is ADC2 too.') }],
          alt: [{ config: { sensor: 36 } }],
          skill: 'networks',
        }),
        choice('shared', L('Какой ещё ресурс часто делят несколько узлов?', 'Тағы қандай ресурсты бірнеше түйін жиі бөліседі?', 'Which other resource do several parts often share?'), [
          L('Таймеры и каналы LEDC', 'Таймерлер және LEDC арналары', 'Timers and LEDC channels'),
          L('Цвет платы', 'Плата түсі', 'The board colour'),
          L('Длина проводов', 'Сымдар ұзындығы', 'Wire length'),
        ], 0, L('Два ШИМ с разными частотами на одном таймере мешают друг другу — та же проблема, что с АЦП2.', 'Бір таймердегі әр түрлі жиіліктегі екі ШИМ бір-біріне кедергі жасайды — АЦП2-дегідей мәселе.', 'Two PWMs with different frequencies on one timer interfere — the same problem as with ADC2.'), 'microcontrollers'),
        numberQuiz('adc2-n', L('Сколько выводов АЦП2 у DevKitC (0, 2, 4, 12, 13, 14, 15, 25, 26, 27)?', 'DevKitC-те неше АЦП2 шықпасы бар (0, 2, 4, 12, 13, 14, 15, 25, 26, 27)?', 'How many ADC2 pins does the DevKitC have (0, 2, 4, 12, 13, 14, 15, 25, 26, 27)?'), 10, 0, undefined, L('Десять — и все недоступны для analogRead при включённом Wi-Fi.', 'Он — және Wi-Fi қосулы кезде бәрі analogRead үшін қолжетімсіз.', 'Ten — and all are unavailable to analogRead while Wi-Fi is on.'), 'networks'),
      ],
    },
    // 12
    {
      title: L('Проект «Перенос измерителя с Uno»', '«Өлшегішті Uno-дан көшіру» жобасы', 'Project “Moving the meter from the Uno”'),
      goal: L('Составить карту выводов и настроек измерителя для DevKitC и S3 с Wi-Fi: оба профиля загружаются, все узлы работают, датчик 0…4,5 В читается с ошибкой ≤ 0,05 В.', 'Wi-Fi-мен DevKitC және S3 үшін өлшегіштің шықпалар мен баптаулар картасын құру: екі профиль жүктеледі, барлық түйін жұмыс істейді, 0…4,5 В датчик ≤ 0,05 В қатемен оқылады.', 'Make the meter’s pin and settings map for a DevKitC and an S3 with Wi-Fi: both profiles boot, every part works, the 0…4.5 V sensor reads with an error ≤ 0.05 V.'),
      summary: L('Перенос — это не копирование номеров, а проверка каждого узла по документации профиля: тип ножки, стартовые уровни, занятые линии, уровни логики, шкала АЦП, ресурсы LEDC и радио.', 'Көшіру — нөмірлерді көшіру емес, әр түйінді профиль құжаттамасы бойынша тексеру: аяқ түрі, бастапқы деңгейлер, бос емес желілер, логика деңгейлері, АЦП шкаласы, LEDC және радио ресурстары.', 'Moving is not copying numbers but checking every part against the profile’s datasheet: pin type, boot levels, busy lines, logic levels, ADC scale, LEDC and radio resources.'),
      minutes: 15,
      practice: 35,
      skills: ['microcontrollers', 'signals'],
      steps: [
        theory('brief', L('Требования', 'Талаптар', 'Requirements'), L(
          `${PROFILES.ru}\n\n**Устройство:** светодиод, кнопка (с подтяжкой), датчик 0…4,5 В, сервопривод 50 Гц, Wi-Fi включён. Карта с Uno: LED 13, кнопка 2, датчик A0 (14), серво 9, Core 2.x, формула 5 / 1023. Для каждого профиля своя колонка выводов.`,
          `${PROFILES.kk}\n\n**Құрылғы:** жарықдиод, түйме (тартумен), 0…4,5 В датчик, 50 Гц серво, Wi-Fi қосулы. Uno картасы: LED 13, түйме 2, датчик A0 (14), серво 9, Core 2.x, 5 / 1023 формуласы. Әр профильге шықпалардың өз бағаны.`,
          `${PROFILES.en}\n\n**Device:** LED, button (with pull-up), 0…4.5 V sensor, 50 Hz servo, Wi-Fi on. The Uno map: LED 13, button 2, sensor A0 (14), servo 9, Core 2.x, formula 5 / 1023. Each profile has its own pin column.`,
        )),
        choice('first-check', L('С чего начать перенос?', 'Көшіруді неден бастау керек?', 'Where to start the move?'), [
          L('Прогнать проверку с картой Uno и выписать каждую проблему', 'Uno картасымен тексеруді өткізіп, әр мәселені жазып алу', 'Run the check with the Uno map and write down every problem'),
          L('Сразу всё поменять наугад', 'Бәрін бірден кездейсоқ өзгерту', 'Change everything at random right away'),
          L('Купить другую плату', 'Басқа плата сатып алу', 'Buy another board'),
        ], 0, L('Список проблем — это план: каждая закрывается одним изменением, и проверка подтверждает его.', 'Мәселелер тізімі — жоспар: әрқайсысы бір өзгеріспен жабылады, тексеру оны растайды.', 'The problem list is the plan: each one is closed by one change, and the check confirms it.'), 'microcontrollers'),
        lab({
          id: 'project',
          mode: 'project',
          title: L('Измеритель на двух профилях', 'Екі профильдегі өлшегіш', 'The meter on two profiles'),
          task: L('Начни с карты Uno. Найди проблемы на DevKitC и S3, переназначь выводы для каждого профиля, пересчитай шкалу, защити вход, выбери Core и проверь оба варианта.', 'Uno картасынан баста. DevKitC және S3-тегі мәселелерді тап, әр профиль үшін шықпаларды қайта тағайында, шкаланы қайта есепте, кірісті қорға, Core таңда және екі нұсқаны тексер.', 'Start from the Uno map. Find the problems on the DevKitC and the S3, reassign pins for each profile, recalculate the scale, protect the input, choose the Core and check both variants.'),
          scene: pm({ need: ['led', 'btn', 'sensor', 'servo'], wifi: true, sensorMax: 4.5, sensor5v: true, servoHz: 50, api: 'v3', defaults: { freq: 50, bits: 16 } }),
          variants: [{ board: 'devkit' }, { board: 's3' }],
          variantLabels: [L('ESP32-DevKitC', 'ESP32-DevKitC', 'ESP32-DevKitC'), L('ESP32-S3-DevKitC-1', 'ESP32-S3-DevKitC-1', 'ESP32-S3-DevKitC-1')],
          controls: [
            pin('led_devkit', L('DevKitC: светодиод', 'DevKitC: жарықдиод', 'DevKitC: LED'), 39),
            pin('btn_devkit', L('DevKitC: кнопка', 'DevKitC: түйме', 'DevKitC: button'), 39),
            pin('sensor_devkit', L('DevKitC: датчик', 'DevKitC: датчик', 'DevKitC: sensor'), 39),
            pin('servo_devkit', L('DevKitC: серво', 'DevKitC: серво', 'DevKitC: servo'), 39),
            pin('led_s3', L('S3: светодиод', 'S3: жарықдиод', 'S3: LED')),
            pin('btn_s3', L('S3: кнопка', 'S3: түйме', 'S3: button')),
            pin('sensor_s3', L('S3: датчик', 'S3: датчик', 'S3: sensor')),
            pin('servo_s3', L('S3: серво', 'S3: серво', 'S3: servo')),
            coreSel, attenSel, methodSel, divToggle,
          ],
          start: { led_devkit: 13, btn_devkit: 2, sensor_devkit: 14, servo_devkit: 9, led_s3: 13, btn_s3: 2, sensor_s3: 14, servo_s3: 9, core: '2', atten: '0', method: 'raw', divider: false },
          checks: [metric('booted', { eq: true }), metric('allOk', { eq: true, fail: L('Не все узлы работают на этом профиле.', 'Бұл профильде барлық түйін жұмыс істемейді.', 'Not every part works on this profile.') }), metric('maxErr', { max: 0.05 }), explainCheck(25)],
          explain: {
            prompt: L('Защита: какие проблемы карты Uno нашлись на каждом профиле, какой параметр закрыл каждую и почему один и тот же вывод не подходит на одной из плат?', 'Қорғау: әр профильде Uno картасының қандай мәселелері табылды, әрқайсысын қандай параметр жапты және неге бір шықпа платалардың бірінде жарамайды?', 'Defence: which problems of the Uno map appeared on each profile, which parameter closed each, and why does one and the same pin not suit one of the boards?'),
            rubric: [
              L('Названы флеш/стартовые/АЦП2 выводы', 'Флеш/бастапқы/АЦП2 шықпалары аталды', 'Flash/strapping/ADC2 pins are named'),
              L('Объяснены делитель и уровень 3,6 В', 'Бөлгіш пен 3,6 В деңгейі түсіндірілді', 'The divider and the 3.6 V level are explained'),
              L('Объяснены ослабление и калибровка', 'Әлсірету мен калибрлеу түсіндірілді', 'Attenuation and calibration are explained'),
              L('Приведены данные проверки на обоих профилях', 'Екі профильдегі тексеру деректері келтірілді', 'Check data on both profiles is given'),
            ],
          },
          hints: [
            L('DevKitC: серво 9 — флеш, кнопка 2 — стартовый, датчик 14 — АЦП2 при Wi-Fi.', 'DevKitC: серво 9 — флеш, түйме 2 — бастапқы, датчик 14 — Wi-Fi кезінде АЦП2.', 'DevKitC: servo 9 is flash, button 2 is strapping, sensor 14 is ADC2 with Wi-Fi.'),
            L('S3: АЦП1 — только 1…10, светодиод — 48.', 'S3: АЦП1 — тек 1…10, жарықдиод — 48.', 'S3: ADC1 is only 1…10, LED is 48.'),
            L('Общие настройки: Core 3.x, 11 дБ, analogReadMilliVolts(), делитель 1:2.', 'Ортақ баптаулар: Core 3.x, 11 дБ, analogReadMilliVolts(), 1:2 бөлгіш.', 'Shared settings: Core 3.x, 11 dB, analogReadMilliVolts(), a 1:2 divider.'),
          ],
          reference: { config: { led_devkit: 2, btn_devkit: 27, sensor_devkit: 34, servo_devkit: 18, led_s3: 48, btn_s3: 5, sensor_s3: 1, servo_s3: 18, core: '3', atten: '11', method: 'mv', divider: true }, explain: 'На DevKitC серво 9 сидел на флеше и плата не грузилась, кнопка 2 стартовая, датчик 14 на АЦП2 при Wi-Fi пропадал: перенёс на 18, 27 и 34. На S3 датчик поставил на АЦП1 GPIO 1. Делитель даёт 2,25 В, 11 дБ и милливольты дают ошибку 0,02 В на обоих профилях.' },
          wrong: { config: { led_devkit: 13, btn_devkit: 2, sensor_devkit: 14, servo_devkit: 9, led_s3: 13, btn_s3: 2, sensor_s3: 14, servo_s3: 9, core: '2', atten: '0', method: 'raw', divider: false }, why: L('Карта Uno перенесена буквально.', 'Uno картасы сөзбе-сөз көшірілді.', 'The Uno map was copied literally.'), explain: 'Номера выводов одинаковые на всех платах ардуино, поэтому я оставил схему от Uno как есть и всё должно работать без изменений, проверять не нужно.' },
          wrongs: [{ config: { led_devkit: 2, btn_devkit: 27, sensor_devkit: 34, servo_devkit: 18, led_s3: 48, btn_s3: 5, sensor_s3: 34, servo_s3: 18, core: '3', atten: '11', method: 'mv', divider: true }, why: L('Вывод 34 подходит DevKitC, но на S3 он занят памятью.', '34-шықпа DevKitC-ке жарайды, бірақ S3-те жадпен бос емес.', 'Pin 34 suits the DevKitC but on the S3 it belongs to the memory.'), explain: 'Перенёс серво на 18, кнопку на 27, датчик на 34 на обеих платах, включил делитель, ослабление 11 дБ и калибровку милливольтами, Core выбрал третий.' }],
          skill: 'microcontrollers',
        }),
      ],
    },
  ],
}
