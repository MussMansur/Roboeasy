/** A10 "Autonomous sorting station" — the sorter scene (an Uno sorts parts on a belt: entry beam, width, dead band, servo flap, exit sensors, jam and resume). */

import { L, type L3, type ModuleSrc, answerIs, choice, explainCheck, lab, metric, numAnswer, numberQuiz, range, select, theory } from '../lib'

const sc = (extra: Record<string, unknown> = {}) => ({ kind: 'sorter', ...extra })
const opt = (value: string | number, ru: string, kk: string, en: string) => ({ value, label: L(ru, kk, en) })
const sorted = metric('misSorted', { eq: 0, fail: L('Есть детали не в своём ящике.', 'Өз жәшігінде емес бөлшектер бар.', 'Some parts are in the wrong bin.') })
const all6 = metric('processed', { eq: 6, fail: L('Обработаны не все шесть деталей.', 'Алты бөлшектің бәрі өңделмеді.', 'Not all six parts were processed.') })
const balance = metric('balanceOk', { eq: true, fail: L('Счётчики не сходятся с ящиками.', 'Санауыштар жәшіктермен сәйкес келмейді.', 'The counters do not match the bins.') })
const W2 = [12, 15.6, 17.5, 13, 15, 9]

const queueSel = select('queue', L('Детали между датчиком и заслонкой', 'Датчик пен қақпақ арасындағы бөлшектер', 'Parts between the sensor and the flap'), [opt('single', 'одна переменная «последняя деталь»', 'бір «соңғы бөлшек» айнымалысы', 'one variable “last part”'), opt('fifo', 'очередь FIFO', 'FIFO кезегі', 'a FIFO queue')])
const flapSel = select('flap', L('Когда поворачивать заслонку', 'Қақпақты қашан бұру керек', 'When to turn the flap'), [opt('late', 'когда деталь подошла к заслонке', 'бөлшек қақпаққа жақындағанда', 'when the part reaches the flap'), opt('early', 'как только предыдущая деталь прошла заслонку', 'алдыңғы бөлшек қақпақтан өткен бойда', 'as soon as the previous part passed the flap')])
const bandRange = range('band', L('Зона неопределённости ±', 'Белгісіздік аймағы ±', 'Dead band ±'), 0, 3, 1, 'mm')
const confirmSel = select('confirm', L('Подтверждение выхода', 'Шығуды растау', 'Exit confirmation'), [opt('off', 'нет', 'жоқ', 'no'), opt('on', 'ждать датчик своего ящика', 'өз жәшігінің датчигін күту', 'wait for the own bin’s sensor')])
const jamRange = range('jamTimeout', L('Затор: ждать выхода не дольше (0 — не следить)', 'Кептеліс: шығуды ұзақ күтпеу (0 — бақыламау)', 'Jam: wait for the exit no longer than (0 = off)'), 0, 1.5, 0.1, 's')
const resumeSel = select('resume', L('После разбора затора', 'Кептелісті тазалағаннан кейін', 'After clearing the jam'), [opt('restart', 'начать всё заново: очередь и счётчики с нуля', 'бәрін басынан: кезек пен санауыштар нөлден', 'start over: queue and counters from zero'), opt('discard', 'выбросить застрявшую деталь', 'кептелген бөлшекті тастау', 'throw away the stuck part'), opt('dropStuck', 'вернуть деталь на ленту, убрать её старую запись', 'бөлшекті таспаға қайтару, ескі жазбасын алып тастау', 'put the part back on the belt, drop its old record')])
const countSel = select('countAt', L('Где считать детали', 'Бөлшектерді қай жерде санау', 'Where to count parts'), [opt('entry', 'на входе', 'кіруде', 'at the entry'), opt('exit', 'по подтверждённому выходу', 'расталған шығу бойынша', 'at the confirmed exit')])

const BENCH: L3 = L(
  'Uno управляет лентой сортировки. Детали с уникальными номерами 1…6 едут со скоростью 100 мм/с. Луч датчика входа (x = 0) измеряет ширину детали по времени перекрытия: ширина = время · скорость. Граница — 15 мм: меньше — «малые», больше — «большие», возле границы — «на проверку». Через 150 мм стоит заслонка на сервоприводе (поворот занимает 300 мс), за ней три ящика с датчиками выхода. В ящиках видно: «деталей в ящике / насчитала программа».',
  'Uno сұрыптау таспасын басқарады. 1…6 бірегей нөмірлі бөлшектер 100 мм/с жылдамдықпен жүреді. Кіру датчигінің сәулесі (x = 0) бөлшек енін жабу уақыты бойынша өлшейді: ені = уақыт · жылдамдық. Шекара — 15 мм: кіші — «кішілер», үлкен — «үлкендер», шекара маңында — «тексеруге». 150 мм-ден кейін сервожетекті қақпақ тұр (бұрылу 300 мс алады), оның артында шығу датчиктері бар үш жәшік. Жәшіктерде көрінеді: «жәшіктегі бөлшектер / бағдарлама санағаны».',
  'An Uno runs a sorting belt. Parts with unique numbers 1…6 move at 100 mm/s. The entry sensor’s beam (x = 0) measures a part’s width by the time it is blocked: width = time · speed. The boundary is 15 mm: smaller is “small”, larger is “large”, near the boundary is “check”. 150 mm on stands a servo flap (turning takes 300 ms), behind it three bins with exit sensors. The bins show “parts in the bin / counted by the program”.',
)

export const A10: ModuleSrc = {
  code: 'A10',
  family: 'arduino',
  track: 'ard-lab-a10',
  icon: 'Factory',
  color: 'var(--blk-control)',
  title: L('Автономная станция сортировки', 'Автономды сұрыптау станциясы', 'Autonomous sorting station'),
  description: L(
    'Сортировочная линия на Uno: требования к циклу, карта портов, очередь деталей, датчик входа, измерение размера, зона неопределённости, заслонка на сервоприводе, подтверждение выхода, обнаружение затора, возобновление работы и баланс партии.',
    'Uno-дағы сұрыптау желісі: цикл талаптары, порттар картасы, бөлшектер кезегі, кіру датчигі, өлшемді өлшеу, белгісіздік аймағы, сервожетекті қақпақ, шығуды растау, кептелісті анықтау, жұмысты жалғастыру және партия балансы.',
    'A sorting line on an Uno: cycle requirements, the port map, the part queue, the entry sensor, measuring size, the dead band, the servo flap, exit confirmation, jam detection, resuming work and the batch balance.',
  ),
  prerequisites: [],
  after: ['ard-lab-a03', 'ard-lab-a08', 'ard-lab-a09'],
  route: L('Arduino', 'Arduino', 'Arduino'),
  units: [L('Наблюдаем и строим модель', 'Бақылаймыз және модель құрамыз', 'Observe and model'), L('Собираем и программируем', 'Жинаймыз және бағдарламалаймыз', 'Build and program'), L('Испытываем и защищаем проект', 'Сынаймыз және жобаны қорғаймыз', 'Test and defend the project')],
  sim: 'sorter: лента с деталями заданной ширины и шага, луч входа с точным временем перекрытия и шумом ±0,3 мм, деталь с отверстием (дребезг), классификация 15 мм с зоной, очередь или одна переменная, сервозаслонка 300 мс, три ящика с датчиками выхода, конфликт пина 9, отскок детали, застревание у заслонки, сторожевой таймер затора, остановка ленты, разбор и повторная подача, счёт на входе или на выходе',
  project: { pass: 'Шесть деталей шириной 10, 22, 15, 11, 20 и 10 мм разложены: три малые, две большие, одна на проверку; затор после второй детали обнаружен, лента остановлена и после разбора работа продолжена; счётчики сходятся с ящиками', catch: 'Повторный старт дважды учитывает деталь' },
  lessons: [
    // 1
    {
      title: L('Требования к циклу', 'Цикл талаптары', 'Cycle requirements'),
      goal: L('Выбрать скорость ленты, при которой партия успевает за 8 с и заслонка успевает повернуться.', 'Партия 8 с-қа үлгеретін және қақпақ бұрылып үлгеретін таспа жылдамдығын таңдау.', 'Choose a belt speed at which the batch finishes within 8 s and the flap has time to turn.'),
      summary: L('У линии два требования, которые тянут в разные стороны: быстрее обработать партию и успеть повернуть заслонку между деталями. Между деталями 58–70 мм свободной ленты, заслонке нужно 300 мс. На 200 мм/с промежуток проходит за 0,29 с — заслонка не успевает. На 50 мм/с всё точно, но партия идёт 12 с.', 'Желінің екі талабы бар, олар әртүрлі жаққа тартады: партияны тезірек өңдеу және бөлшектер арасында қақпақты бұрып үлгеру. Бөлшектер арасында 58–70 мм бос таспа, қақпаққа 300 мс керек. 200 мм/с-та аралық 0,29 с-та өтеді — қақпақ үлгермейді. 50 мм/с-та бәрі дәл, бірақ партия 12 с жүреді.', 'The line has two requirements pulling opposite ways: process the batch faster and have time to turn the flap between parts. Between parts there are 58–70 mm of free belt; the flap needs 300 ms. At 200 mm/s the gap passes in 0.29 s — the flap is too slow. At 50 mm/s everything is exact but the batch takes 12 s.'),
      minutes: 10,
      practice: 16,
      skills: ['microcontrollers', 'control'],
      steps: [
        theory('bench', L('Линия', 'Желі', 'The line'), BENCH),
        lab({
          id: 'cycle',
          title: L('Быстро, но точно', 'Тез, бірақ дәл', 'Fast but exact'),
          task: L('Выбери скорость ленты: партия из шести деталей должна закончиться не позже 8 с, и все детали должны попасть в свои ящики.', 'Таспа жылдамдығын таңда: алты бөлшектен тұратын партия 8 с-тан кешіктірмей аяқталуы керек, және барлық бөлшектер өз жәшіктеріне түсуі керек.', 'Choose the belt speed: a batch of six parts must finish within 8 s, and all parts must land in their bins.'),
          scene: sc(),
          controls: [select('speed', L('Скорость ленты', 'Таспа жылдамдығы', 'Belt speed'), [opt(50, '50 мм/с', '50 мм/с', '50 mm/s'), opt(100, '100 мм/с', '100 мм/с', '100 mm/s'), opt(200, '200 мм/с', '200 мм/с', '200 mm/s')])],
          start: { speed: 200 },
          predict: { label: L('За сколько секунд пройдёт партия?', 'Партия неше секундта өтеді?', 'In how many seconds will the batch pass?'), unit: 's', compare: 'timeS' },
          checks: [sorted, metric('timeS', { max: 8 })],
          hints: [
            L('Сравни время между деталями с 300 мс.', 'Бөлшектер арасындағы уақытты 300 мс-пен салыстыр.', 'Compare the time between parts with 300 ms.'),
            L('50 мм/с — слишком долго.', '50 мм/с — тым ұзақ.', '50 mm/s is too slow.'),
            L('100 мм/с.', '100 мм/с.', '100 mm/s.'),
          ],
          reference: { config: { speed: 100 } },
          wrong: { config: { speed: 200 }, why: L('Заслонка не успевает.', 'Қақпақ үлгермейді.', 'The flap cannot keep up.') },
          wrongs: [{ config: { speed: 50 }, why: L('Слишком медленно.', 'Тым баяу.', 'Too slow.') }],
          skill: 'control',
        }),
        numberQuiz('gap', L('Между деталями 58 мм свободной ленты, скорость 200 мм/с. Сколько мс у заслонки?', 'Бөлшектер арасында 58 мм бос таспа, жылдамдық 200 мм/с. Қақпақта неше мс бар?', 'There are 58 mm of free belt between parts at 200 mm/s. How many ms does the flap have?'), 290, 2, L('мс', 'мс', 'ms'), L('58 / 200 = 0,29 с = 290 мс < 300 мс.', '58 / 200 = 0,29 с = 290 мс < 300 мс.', '58 / 200 = 0.29 s = 290 ms < 300 ms.'), 'control'),
      ],
    },
    // 2
    {
      title: L('Карта портов', 'Порттар картасы', 'The port map'),
      goal: L('Развести устройства по разным выводам Uno.', 'Құрылғыларды Uno-ның әртүрлі шықпаларына бөлу.', 'Put the devices on different Uno pins.'),
      summary: L('Сервопривод заслонки сидит на выводе 9 и получает импульсы 50 раз в секунду. Если датчик выхода «больших» тоже подключить к 9, программа будет читать импульсы сервопривода как детали — и не увидит настоящие. Карту портов составляют до сборки: один вывод — одно устройство.', 'Қақпақ сервожетегі 9-шықпада отырады және секундына 50 рет импульс алады. «Үлкендердің» шығу датчигін де 9-ға қосса, бағдарлама сервожетек импульстерін бөлшек ретінде оқиды — және шынайыларын көрмейді. Порттар картасын жинаудан бұрын құрады: бір шықпа — бір құрылғы.', 'The flap servo sits on pin 9 and gets pulses 50 times a second. Connect the “large” exit sensor to 9 too and the program will read the servo pulses as parts — and miss the real ones. The port map is drawn up before assembly: one pin, one device.'),
      minutes: 10,
      practice: 16,
      skills: ['microcontrollers', 'electricity'],
      steps: [
        lab({
          id: 'pins',
          title: L('Один вывод на двоих', 'Екеуіне бір шықпа', 'One pin for two'),
          task: L('Датчик выхода «больших» и сервопривод заслонки на одном выводе. Выбери вывод для датчика.', '«Үлкендердің» шығу датчигі мен қақпақ сервожетегі бір шықпада. Датчик үшін шықпаны таңда.', 'The “large” exit sensor and the flap servo share a pin. Choose a pin for the sensor.'),
          scene: sc({ pinConflict: true }),
          controls: [select('exitLargePin', L('Вывод датчика «больших»', '«Үлкендер» датчигінің шықпасы', 'Pin of the “large” sensor'), [opt(9, '9 (как у сервопривода)', '9 (сервожетектегідей)', '9 (same as the servo)'), opt(5, '5', '5', '5')])],
          start: { exitLargePin: 9 },
          predict: { label: L('Сколько деталей насчитает программа?', 'Бағдарлама неше бөлшек санайды?', 'How many parts will the program count?'), unit: '', compare: 'counted' },
          checks: [balance, metric('phantomExits', { eq: 0 })],
          hints: [
            L('Сравни счётчик «больших» с ящиком.', '«Үлкендер» санауышын жәшікпен салыстыр.', 'Compare the “large” counter with the bin.'),
            L('Вывод 9 занят сервоприводом.', '9-шықпаны сервожетек алған.', 'Pin 9 is taken by the servo.'),
            L('Вывод 5.', '5-шықпа.', 'Pin 5.'),
          ],
          reference: { config: { exitLargePin: 5 } },
          wrong: { config: { exitLargePin: 9 }, why: L('Конфликт выводов.', 'Шықпалар қақтығысы.', 'A pin conflict.') },
          skill: 'microcontrollers',
        }),
        choice('pwm', L('Почему сервопривод на Uno обычно ставят на вывод 9 или 10?', 'Неге Uno-да сервожетекті әдетте 9 немесе 10-шықпаға қояды?', 'Why is a servo on an Uno usually put on pin 9 or 10?'), [
          L('Библиотека Servo занимает таймер 1, связанный с этими выводами', 'Servo кітапханасы осы шықпалармен байланысты 1-таймерді алады', 'The Servo library takes timer 1, tied to these pins'),
          L('Это самые сильные выводы', 'Бұл ең күшті шықпалар', 'These are the strongest pins'),
          L('Так красивее на схеме', 'Схемада солай әдемірек', 'It looks nicer on the diagram'),
        ], 0, L('На этих выводах ШИМ через analogWrite уже не работает.', 'Бұл шықпаларда analogWrite арқылы ШИМ енді жұмыс істемейді.', 'On these pins PWM via analogWrite no longer works.'), 'microcontrollers'),
        numberQuiz('pulses', L('Сервопривод получает импульс каждые 20 мс. Сколько ложных «деталей» за 1 с увидит датчик на том же выводе?', 'Сервожетек әр 20 мс сайын импульс алады. Сол шықпадағы датчик 1 с-та неше жалған «бөлшек» көреді?', 'The servo gets a pulse every 20 ms. How many false “parts” per second will a sensor on the same pin see?'), 50, 0, undefined, L('1000 / 20 = 50.', '1000 / 20 = 50.', '1000 / 20 = 50.'), 'microcontrollers'),
      ],
    },
    // 3
    {
      title: L('Очередь деталей', 'Бөлшектер кезегі', 'The part queue'),
      goal: L('Помнить класс каждой детали между датчиком и заслонкой.', 'Датчик пен қақпақ арасындағы әр бөлшектің класын есте сақтау.', 'Remember the class of each part between the sensor and the flap.'),
      summary: L('Пока одна деталь едет от датчика к заслонке, следующая уже проходит датчик. Если программа хранит класс в одной переменной «последняя деталь», к заслонке приходит деталь, а в переменной уже класс следующей. Нужна очередь: измерил — добавил в конец, деталь дошла до заслонки — взял из начала.', 'Бір бөлшек датчиктен қақпаққа жүріп бара жатқанда, келесісі датчиктен өтіп жатыр. Бағдарлама класты бір «соңғы бөлшек» айнымалысында сақтаса, қақпаққа бөлшек келеді, ал айнымалыда келесісінің класы. Кезек керек: өлшедің — соңына қостың, бөлшек қақпаққа жетті — басынан алдың.', 'While one part travels from the sensor to the flap, the next one is already passing the sensor. If the program keeps the class in one variable “last part”, a part reaches the flap while the variable holds the next one’s class. A queue is needed: measured — add to the end; the part reached the flap — take from the front.'),
      minutes: 10,
      practice: 16,
      skills: ['data', 'microcontrollers'],
      steps: [
        lab({
          id: 'queue',
          title: L('Не тот класс', 'Басқа класс', 'The wrong class'),
          task: L('Детали попадают в чужие ящики. Выбери, как программа хранит детали между датчиком и заслонкой.', 'Бөлшектер бөтен жәшіктерге түседі. Бағдарлама датчик пен қақпақ арасындағы бөлшектерді қалай сақтайтынын таңда.', 'Parts land in the wrong bins. Choose how the program keeps parts between the sensor and the flap.'),
          scene: sc(),
          controls: [queueSel],
          start: { queue: 'single' },
          predict: { label: L('Сколько деталей попадёт не туда?', 'Неше бөлшек басқа жерге түседі?', 'How many parts will land in the wrong place?'), unit: '', compare: 'misSorted' },
          checks: [sorted],
          hints: [
            L('Сколько деталей одновременно между датчиком и заслонкой?', 'Датчик пен қақпақ арасында бір уақытта неше бөлшек?', 'How many parts are between the sensor and the flap at once?'),
            L('Одной переменной мало.', 'Бір айнымалы аз.', 'One variable is not enough.'),
            L('Очередь FIFO.', 'FIFO кезегі.', 'A FIFO queue.'),
          ],
          reference: { config: { queue: 'fifo' } },
          wrong: { config: { queue: 'single' }, why: L('Класс перезаписан.', 'Класс қайта жазылды.', 'The class is overwritten.') },
          skill: 'data',
        }),
        numberQuiz('inside', L('От датчика до заслонки 150 мм, детали идут через 80 мм. Сколько деталей максимум одновременно в пути?', 'Датчиктен қақпаққа дейін 150 мм, бөлшектер 80 мм сайын жүреді. Жолда бір уақытта ең көп неше бөлшек?', 'From the sensor to the flap is 150 mm, parts come every 80 mm. At most how many parts are on the way at once?'), 2, 0, undefined, L('150 / 80 ≈ 1,9 — значит до двух деталей.', '150 / 80 ≈ 1,9 — демек екі бөлшекке дейін.', '150 / 80 ≈ 1.9 — so up to two parts.'), 'data'),
        choice('size', L('Какой размер очереди нужен на Uno для этой линии?', 'Бұл желі үшін Uno-да кезектің қандай өлшемі керек?', 'What queue size does this line need on an Uno?'), [
          L('Небольшой массив с запасом, например 4 элемента', 'Қоры бар кішкене массив, мысалы 4 элемент', 'A small array with a margin, say 4 elements'),
          L('1000 элементов', '1000 элемент', '1000 elements'),
          L('Очередь не нужна', 'Кезек керек емес', 'No queue is needed'),
        ], 0, L('У Uno всего 2 КБ памяти; хватает запаса над максимумом.', 'Uno-да барлығы 2 КБ жад бар; максимумнан қор жеткілікті.', 'An Uno has only 2 KB of memory; a margin above the maximum is enough.'), 'microcontrollers'),
      ],
    },
    // 4
    {
      title: L('Датчик входа', 'Кіру датчигі', 'The entry sensor'),
      goal: L('Не считать отверстие в детали за промежуток между деталями.', 'Бөлшектегі тесікті бөлшектер арасындағы аралық деп санамау.', 'Not take a hole in a part for a gap between parts.'),
      summary: L('У второй детали посередине отверстие: луч на 20 мс проходит насквозь. Программа без задержки видит две детали — появляется фантом, очередь сдвигается, и все следующие детали едут не в свои ящики. Помогает подавление дребезга: промежуток считается настоящим, только если луч свободен дольше заданного времени. Время больше дырки, но меньше промежутка между деталями (0,58 с).', 'Екінші бөлшектің ортасында тесік бар: сәуле 20 мс бойы өтіп кетеді. Кідіріссіз бағдарлама екі бөлшек көреді — фантом пайда болады, кезек жылжиды, және келесі бөлшектердің бәрі өз жәшіктеріне бармайды. Дірілді басу көмектеседі: сәуле берілген уақыттан ұзақ бос болса ғана аралық шын деп саналады. Уақыт тесіктен үлкен, бірақ бөлшектер арасындағы аралықтан (0,58 с) кіші.', 'The second part has a hole in the middle: the beam passes through for 20 ms. Without a delay the program sees two parts — a phantom appears, the queue shifts and all the following parts go to the wrong bins. Debouncing helps: a gap counts as real only if the beam is free longer than a set time. The time is longer than the hole but shorter than the gap between parts (0.58 s).'),
      minutes: 10,
      practice: 16,
      skills: ['microcontrollers', 'conditions'],
      steps: [
        lab({
          id: 'debounce',
          title: L('Деталь с отверстием', 'Тесігі бар бөлшек', 'A part with a hole'),
          task: L('Луч видит отверстие во второй детали. Подбери подавление дребезга.', 'Сәуле екінші бөлшектегі тесікті көреді. Дірілді басуды таңда.', 'The beam sees the hole in the second part. Choose the debounce.'),
          scene: sc({ glitch: 1 }),
          controls: [range('debounce', L('Подавление дребезга', 'Дірілді басу', 'Debounce'), 0, 50, 10, 'ms')],
          start: { debounce: 0 },
          predict: { label: L('Сколько деталей попадёт не туда?', 'Неше бөлшек басқа жерге түседі?', 'How many parts will land in the wrong place?'), unit: '', compare: 'misSorted' },
          checks: [sorted, metric('phantom', { eq: 0 })],
          hints: [
            L('Отверстие — 20 мс свободного луча.', 'Тесік — 20 мс бос сәуле.', 'The hole is 20 ms of free beam.'),
            L('Задержка должна быть больше 20 мс.', 'Кідіріс 20 мс-тан үлкен болуы керек.', 'The delay must be longer than 20 ms.'),
            L('30 мс.', '30 мс.', '30 ms.'),
          ],
          reference: { config: { debounce: 30 } },
          wrong: { config: { debounce: 0 }, why: L('Фантомная деталь.', 'Фантом бөлшек.', 'A phantom part.') },
          wrongs: [{ config: { debounce: 10 }, why: L('Меньше отверстия.', 'Тесіктен кіші.', 'Shorter than the hole.') }],
          alt: [{ config: { debounce: 50 } }],
          skill: 'microcontrollers',
        }),
        numberQuiz('hole', L('Отверстие 2 мм, лента 100 мм/с. Сколько мс луч свободен?', 'Тесік 2 мм, таспа 100 мм/с. Сәуле неше мс бос?', 'A 2 mm hole, a belt at 100 mm/s. For how many ms is the beam free?'), 20, 0, L('мс', 'мс', 'ms'), L('2 / 100 = 0,02 с = 20 мс.', '2 / 100 = 0,02 с = 20 мс.', '2 / 100 = 0.02 s = 20 ms.'), 'data'),
        choice('long', L('Что будет, если подавление дребезга сделать 1 с?', 'Дірілді басуды 1 с етсе не болады?', 'What happens with a 1 s debounce?'), [
          L('Две соседние детали сольются в одну', 'Екі көрші бөлшек біреуге қосылады', 'Two neighbouring parts merge into one'),
          L('Станет ещё точнее', 'Одан да дәл болады', 'It gets even more exact'),
          L('Ничего', 'Ештеңе', 'Nothing'),
        ], 0, L('Задержка должна быть меньше промежутка между деталями.', 'Кідіріс бөлшектер арасындағы аралықтан кіші болуы керек.', 'The delay must be shorter than the gap between parts.'), 'conditions'),
      ],
    },
    // 5
    {
      title: L('Измерение размера', 'Өлшемді өлшеу', 'Measuring size'),
      goal: L('Пересчитать время перекрытия в ширину с настоящей скоростью ленты.', 'Жабу уақытын таспаның шын жылдамдығымен енге айналдыру.', 'Convert the blocked time into width with the belt’s real speed.'),
      summary: L('Луч перекрыт, пока деталь проходит мимо: время = ширина / скорость. Значит ширина = время · скорость. Если в программе записана скорость 80 мм/с, а лента идёт 100, все детали кажутся на 20 % меньше: 15 мм превращаются в 12 — спорная деталь уходит в малые.', 'Бөлшек өтіп бара жатқанда сәуле жабық: уақыт = ені / жылдамдық. Демек ені = уақыт · жылдамдық. Бағдарламада 80 мм/с жылдамдық жазылса, ал таспа 100 жүрсе, барлық бөлшектер 20 %-ға кіші көрінеді: 15 мм 12-ге айналады — даулы бөлшек кішілерге кетеді.', 'The beam is blocked while a part passes: time = width / speed. So width = time · speed. If the program has a speed of 80 mm/s and the belt goes 100, all parts look 20 % smaller: 15 mm becomes 12 — the disputed part goes to the small ones.'),
      minutes: 10,
      practice: 16,
      skills: ['data', 'calibration'],
      steps: [
        lab({
          id: 'width',
          title: L('Чужая скорость', 'Бөгде жылдамдық', 'The wrong speed'),
          task: L('Лента идёт 100 мм/с. Укажи в программе скорость, по которой считается ширина.', 'Таспа 100 мм/с жүреді. Бағдарламада ені есептелетін жылдамдықты көрсет.', 'The belt runs at 100 mm/s. Set the speed the program uses to compute width.'),
          scene: sc(),
          controls: [select('codeSpeed', L('Скорость в программе', 'Бағдарламадағы жылдамдық', 'Speed in the program'), [opt(80, '80 мм/с', '80 мм/с', '80 mm/s'), opt(100, '100 мм/с', '100 мм/с', '100 mm/s'), opt(120, '120 мм/с', '120 мм/с', '120 mm/s')])],
          start: { codeSpeed: 80 },
          predict: { label: L('Наибольшая ошибка измерения ширины, мм', 'Ен өлшеуінің ең үлкен қатесі, мм', 'Largest width measurement error, mm'), unit: 'mm', compare: 'measErr' },
          checks: [sorted, metric('measErr', { max: 0.5 })],
          hints: [
            L('Ширина = время · скорость.', 'Ені = уақыт · жылдамдық.', 'Width = time · speed.'),
            L('Скорость в программе должна совпадать с лентой.', 'Бағдарламадағы жылдамдық таспамен сәйкес болуы керек.', 'The speed in the program must match the belt.'),
            L('100 мм/с.', '100 мм/с.', '100 mm/s.'),
          ],
          reference: { config: { codeSpeed: 100 } },
          wrong: { config: { codeSpeed: 80 }, why: L('Ширины занижены.', 'Ендер азайтылған.', 'Widths are too small.') },
          wrongs: [{ config: { codeSpeed: 120 }, why: L('Ширины завышены.', 'Ендер көбейтілген.', 'Widths are too large.') }],
          skill: 'calibration',
        }),
        numberQuiz('t', L('Деталь 22 мм на ленте 100 мм/с. Сколько мс перекрыт луч?', '100 мм/с таспадағы 22 мм бөлшек. Сәуле неше мс жабық?', 'A 22 mm part on a belt at 100 mm/s. For how many ms is the beam blocked?'), 220, 0, L('мс', 'мс', 'ms'), L('22 / 100 = 0,22 с = 220 мс.', '22 / 100 = 0,22 с = 220 мс.', '22 / 100 = 0.22 s = 220 ms.'), 'data'),
        choice('micros', L('Чем на Uno лучше мерить время перекрытия?', 'Uno-да жабу уақытын немен өлшеген дұрыс?', 'What is best on an Uno to time the blocked beam?'), [
          L('micros() по фронтам сигнала датчика', 'Датчик сигналының фронттары бойынша micros()', 'micros() at the edges of the sensor signal'),
          L('delay(1) в цикле', 'Циклдегі delay(1)', 'delay(1) in a loop'),
          L('Секундомером', 'Секундомермен', 'A stopwatch'),
        ], 0, L('micros() даёт шаг 4 мкс — это 0,0004 мм на 100 мм/с.', 'micros() 4 мкс қадам береді — бұл 100 мм/с-та 0,0004 мм.', 'micros() gives a 4 µs step — 0.0004 mm at 100 mm/s.'), 'microcontrollers'),
      ],
    },
    // 6
    {
      title: L('Зона неопределённости', 'Белгісіздік аймағы', 'The dead band'),
      goal: L('Выбрать ширину зоны «на проверку» вокруг границы 15 мм.', '15 мм шекарасы маңында «тексеруге» аймағының енін таңдау.', 'Choose the width of the “check” band around the 15 mm boundary.'),
      summary: L('Измерение шумит на ±0,3 мм, а деталь 15 мм лежит точно на границе. Без зоны её класс решает шум. Слишком широкая зона (±3 мм) отправляет на проверку и детали, которые точно малые или большие. Зона ±1 мм — по ТЗ партии: спорные идут к человеку, остальные — по ящикам.', 'Өлшеу ±0,3 мм шулайды, ал 15 мм бөлшек дәл шекарада жатыр. Аймақсыз оның класын шу шешеді. Тым кең аймақ (±3 мм) нақты кіші немесе үлкен бөлшектерді де тексеруге жібереді. ±1 мм аймақ — партия ТТ бойынша: даулылар адамға, қалғандары — жәшіктерге.', 'The measurement is noisy by ±0.3 mm, and a 15 mm part lies right on the boundary. Without a band, noise decides its class. Too wide a band (±3 mm) sends to the check bin parts that are clearly small or large. A ±1 mm band follows the batch specification: disputed parts go to a person, the rest to their bins.'),
      minutes: 10,
      practice: 16,
      skills: ['data', 'conditions'],
      steps: [
        lab({
          id: 'band',
          title: L('Спорная деталь', 'Даулы бөлшек', 'A disputed part'),
          task: L('Подбери зону неопределённости и проверь на второй партии с деталями 12, 15,6, 17,5, 13, 15 и 9 мм.', 'Белгісіздік аймағын таңда және 12, 15,6, 17,5, 13, 15 және 9 мм бөлшектері бар екінші партияда тексер.', 'Choose the dead band and check on a second batch with parts of 12, 15.6, 17.5, 13, 15 and 9 mm.'),
          scene: sc(),
          variants: [{}, { widths: W2 }],
          variantLabels: [L('Партия 1', '1-партия', 'Batch 1'), L('Партия 2', '2-партия', 'Batch 2')],
          controls: [bandRange],
          start: { band: 0 },
          predict: { label: L('Сколько деталей уйдёт на проверку?', 'Неше бөлшек тексеруге кетеді?', 'How many parts will go to the check bin?'), unit: '', compare: 'check' },
          checks: [sorted],
          hints: [
            L('Без зоны 15 мм уходит по шуму.', 'Аймақсыз 15 мм шу бойынша кетеді.', 'Without a band 15 mm goes by noise.'),
            L('Широкая зона забирает и 13, и 17,5 мм.', 'Кең аймақ 13 және 17,5 мм-ді де алады.', 'A wide band takes 13 and 17.5 mm too.'),
            L('±1 мм.', '±1 мм.', '±1 mm.'),
          ],
          reference: { config: { band: 1 } },
          wrong: { config: { band: 0 }, why: L('Нет зоны.', 'Аймақ жоқ.', 'No band.') },
          wrongs: [{ config: { band: 3 }, why: L('Зона слишком широкая.', 'Аймақ тым кең.', 'The band is too wide.') }],
          skill: 'conditions',
        }),
        choice('why', L('Зачем отправлять спорную деталь на проверку, а не угадывать?', 'Неге даулы бөлшекті болжамай, тексеруге жіберу керек?', 'Why send a disputed part to the check bin instead of guessing?'), [
          L('Цена ошибки выше цены ручной проверки одной детали', 'Қате бағасы бір бөлшекті қолмен тексеру бағасынан жоғары', 'The cost of an error is higher than checking one part by hand'),
          L('Так быстрее', 'Солай жылдамырақ', 'It is faster'),
          L('Ящик «на проверку» пустой', '«Тексеруге» жәшігі бос', 'The check bin is empty'),
        ], 0, L('Неуверенность — повод спросить человека.', 'Сенімсіздік — адамнан сұрауға себеп.', 'Uncertainty is a reason to ask a person.'), 'data'),
        numberQuiz('noise', L('Деталь 15,6 мм, шум измерения ±0,3 мм. В каком наибольшем значении, мм, может оказаться измерение?', '15,6 мм бөлшек, өлшеу шуы ±0,3 мм. Өлшеу ең үлкен қандай мәнде болуы мүмкін, мм?', 'A 15.6 mm part, measurement noise ±0.3 mm. What is the largest value, mm, the measurement can be?'), 15.9, 0.01, L('мм', 'мм', 'mm'), L('15,6 + 0,3 = 15,9 мм — всё ещё в зоне 14…16 мм.', '15,6 + 0,3 = 15,9 мм — әлі де 14…16 мм аймағында.', '15.6 + 0.3 = 15.9 mm — still in the 14…16 mm band.'), 'data'),
      ],
    },
    // 7
    {
      title: L('Заслонка на сервоприводе', 'Сервожетекті қақпақ', 'The servo flap'),
      goal: L('Поворачивать заслонку заранее, пока к ней едет деталь.', 'Қақпаққа бөлшек келе жатқанда оны алдын ала бұру.', 'Turn the flap in advance while the part travels to it.'),
      summary: L('Сервоприводу нужно 300 мс, чтобы перейти в новое положение. Деталь проходит заслонку за 0,1–0,2 с. Если дать команду, когда деталь уже у заслонки, она проскочит в старый ящик. Команду дают сразу, как только предыдущая деталь прошла заслонку: у сервопривода есть всё время, пока следующая деталь едет.', 'Сервожетекке жаңа қалыпқа өту үшін 300 мс керек. Бөлшек қақпақтан 0,1–0,2 с-та өтеді. Бөлшек қақпақта болғанда команда берсе, ол ескі жәшікке өтіп кетеді. Команданы алдыңғы бөлшек қақпақтан өткен бойда береді: келесі бөлшек жүріп келе жатқанда сервожетекте бүкіл уақыт бар.', 'The servo needs 300 ms to reach a new position. A part passes the flap in 0.1–0.2 s. Give the command when the part is already at the flap and it slips into the old bin. The command is given as soon as the previous part has passed the flap: the servo has all the time the next part takes to arrive.'),
      minutes: 10,
      practice: 16,
      skills: ['microcontrollers', 'control'],
      steps: [
        lab({
          id: 'flap',
          title: L('Поздно повернул', 'Кеш бұрылды', 'Turned too late'),
          task: L('Детали проскакивают в старый ящик. Выбери момент команды заслонке.', 'Бөлшектер ескі жәшікке өтіп кетеді. Қақпаққа команда сәтін таңда.', 'Parts slip into the old bin. Choose when to command the flap.'),
          scene: sc(),
          controls: [flapSel],
          start: { flap: 'late' },
          predict: { label: L('Сколько деталей пройдёт мимо, пока заслонка движется?', 'Қақпақ қозғалып жатқанда неше бөлшек өтіп кетеді?', 'How many parts will pass while the flap is moving?'), unit: '', compare: 'lateFlap' },
          checks: [sorted, metric('lateFlap', { eq: 0 })],
          hints: [
            L('Сравни 300 мс со временем прохода детали.', '300 мс-ты бөлшектің өту уақытымен салыстыр.', 'Compare 300 ms with the time a part takes to pass.'),
            L('Команду надо дать раньше.', 'Команданы ертерек беру керек.', 'The command must come earlier.'),
            L('Как только предыдущая прошла.', 'Алдыңғысы өткен бойда.', 'As soon as the previous one passed.'),
          ],
          reference: { config: { flap: 'early' } },
          wrong: { config: { flap: 'late' }, why: L('Сервопривод не успевает.', 'Сервожетек үлгермейді.', 'The servo cannot keep up.') },
          skill: 'microcontrollers',
        }),
        numberQuiz('travel', L('Сервопривод поворачивается со скоростью 0,15 с на 60°. Сколько мс займёт поворот на 120°?', 'Сервожетек 60°-қа 0,15 с жылдамдықпен бұрылады. 120°-қа бұрылу неше мс алады?', 'The servo turns at 0.15 s per 60°. How many ms will a 120° turn take?'), 300, 0, L('мс', 'мс', 'ms'), L('0,15 · 2 = 0,3 с = 300 мс.', '0,15 · 2 = 0,3 с = 300 мс.', '0.15 · 2 = 0.3 s = 300 ms.'), 'data'),
        choice('nowait', L('Почему нельзя ждать поворота заслонки через delay(300)?', 'Неге қақпақтың бұрылуын delay(300) арқылы күтуге болмайды?', 'Why not wait for the flap with delay(300)?'), [
          L('Программа ослепнет: датчик входа не будет читаться 300 мс', 'Бағдарлама соқырланады: кіру датчигі 300 мс оқылмайды', 'The program goes blind: the entry sensor is not read for 300 ms'),
          L('Сервопривод сломается', 'Сервожетек бұзылады', 'The servo breaks'),
          L('Так нельзя писать на C++', 'C++-та солай жазуға болмайды', 'You cannot write that in C++'),
        ], 0, L('Ожидание делают через millis(), не останавливая цикл.', 'Күтуді циклды тоқтатпай millis() арқылы жасайды.', 'Waiting is done with millis() without stopping the loop.'), 'microcontrollers'),
      ],
    },
    // 8
    {
      title: L('Подтверждение выхода', 'Шығуды растау', 'Exit confirmation'),
      goal: L('Замечать деталь, которая попала не в тот ящик.', 'Басқа жәшікке түскен бөлшекті байқау.', 'Notice a part that landed in the wrong bin.'),
      summary: L('Заслонка повернулась правильно, но четвёртая деталь отскочила в соседний ящик. Программа без подтверждения считает, что всё в порядке. С подтверждением она ждёт сигнал датчика именно того ящика, куда направила деталь; сработал другой — тревога. Ошибку нельзя исправить, если её не видно.', 'Қақпақ дұрыс бұрылды, бірақ төртінші бөлшек көрші жәшікке секірді. Растаусыз бағдарлама бәрі дұрыс деп санайды. Растаумен ол бөлшекті жіберген жәшіктің дәл өз датчигінің сигналын күтеді; басқасы іске қосылды — дабыл. Қатені көрмесе, оны түзету мүмкін емес.', 'The flap turned correctly, but the fourth part bounced into the next bin. Without confirmation the program thinks all is well. With confirmation it waits for the sensor of exactly the bin it sent the part to; another one fired — alarm. You cannot fix an error you do not see.'),
      minutes: 10,
      practice: 16,
      skills: ['microcontrollers', 'conditions'],
      steps: [
        lab({
          id: 'confirm',
          title: L('Отскок', 'Секіру', 'A bounce'),
          task: L('Четвёртая деталь отскакивает в соседний ящик. Включи подтверждение выхода, чтобы программа это заметила.', 'Төртінші бөлшек көрші жәшікке секіреді. Бағдарлама оны байқауы үшін шығуды растауды қос.', 'The fourth part bounces into the next bin. Switch on exit confirmation so the program notices it.'),
          scene: sc({ bounce: 3 }),
          controls: [confirmSel],
          start: { confirm: 'off' },
          predict: { label: L('Сколько ошибок останется незамеченными?', 'Неше қате байқалмай қалады?', 'How many errors will go unnoticed?'), unit: '', compare: 'undetected' },
          checks: [metric('undetected', { eq: 0 }), metric('alarms', { min: 1 })],
          hints: [
            L('Программа знает, куда направила деталь.', 'Бағдарлама бөлшекті қайда жібергенін біледі.', 'The program knows where it sent the part.'),
            L('Нужно сверить с датчиком ящика.', 'Жәшік датчигімен салыстыру керек.', 'It must be checked against the bin’s sensor.'),
            L('Ждать датчик своего ящика.', 'Өз жәшігінің датчигін күту.', 'Wait for the own bin’s sensor.'),
          ],
          reference: { config: { confirm: 'on' } },
          wrong: { config: { confirm: 'off' }, why: L('Ошибка не видна.', 'Қате көрінбейді.', 'The error is invisible.') },
          skill: 'microcontrollers',
        }),
        choice('then', L('Тревога сработала. Что разумно сделать дальше?', 'Дабыл іске қосылды. Әрі қарай не істеген жөн?', 'The alarm went off. What is sensible next?'), [
          L('Записать номер детали и позвать человека переложить её', 'Бөлшек нөмірін жазып, оны ауыстыру үшін адамды шақыру', 'Log the part’s number and call a person to move it'),
          L('Сделать вид, что ничего не было', 'Ештеңе болмағандай кейіп таныту', 'Pretend nothing happened'),
          L('Остановить линию навсегда', 'Желіні мәңгіге тоқтату', 'Stop the line forever'),
        ], 0, L('Уникальный номер помогает найти деталь.', 'Бірегей нөмір бөлшекті табуға көмектеседі.', 'A unique number helps find the part.'), 'conditions'),
        numberQuiz('miss', L('Из 1000 деталей 3 отскакивают. Без подтверждения сколько ошибок останется незамеченными?', '1000 бөлшектің 3-і секіреді. Растаусыз неше қате байқалмай қалады?', 'Of 1000 parts, 3 bounce. Without confirmation, how many errors go unnoticed?'), 3, 0, undefined, L('Все 3 — программа их не видит.', 'Барлық 3 — бағдарлама оларды көрмейді.', 'All 3 — the program does not see them.'), 'data'),
      ],
    },
    // 9
    {
      title: L('Обнаружение затора', 'Кептелісті анықтау', 'Detecting a jam'),
      goal: L('Подобрать срок ожидания выхода, чтобы остановить ленту до того, как детали упрутся в застрявшую.', 'Бөлшектер кептелгенге тірелмей тұрып таспаны тоқтату үшін шығуды күту мерзімін таңдау.', 'Choose the exit wait limit so the belt stops before parts pile into the stuck one.'),
      summary: L('Третья деталь застряла у заслонки. Лента едет дальше, и следующие детали упираются в неё. Сторожевой таймер: каждая деталь, прошедшая заслонку, должна дойти до выхода за известное время (0,25–0,37 с). Не дошла — затор, лента стоп. Слишком короткий срок даёт ложные тревоги на обычных деталях, слишком длинный — детали успевают упереться.', 'Үшінші бөлшек қақпақта кептелді. Таспа әрі қарай жүреді, және келесі бөлшектер оған тіреледі. Күзет таймері: қақпақтан өткен әр бөлшек шығуға белгілі уақытта (0,25–0,37 с) жетуі керек. Жетпеді — кептеліс, таспа тоқта. Тым қысқа мерзім кәдімгі бөлшектерде жалған дабыл береді, тым ұзақ — бөлшектер тіреліп үлгереді.', 'The third part got stuck at the flap. The belt keeps going and the next parts pile into it. A watchdog: each part past the flap must reach the exit within a known time (0.25–0.37 s). It did not — a jam, belt stop. Too short a limit gives false alarms on normal parts, too long lets parts pile up.'),
      minutes: 10,
      practice: 16,
      skills: ['microcontrollers', 'control'],
      steps: [
        lab({
          id: 'jam',
          title: L('Затор у заслонки', 'Қақпақтағы кептеліс', 'A jam at the flap'),
          task: L('Третья деталь застревает. Подбери срок ожидания выхода: без ложных тревог и без упёршихся деталей.', 'Үшінші бөлшек кептеледі. Шығуды күту мерзімін таңда: жалған дабылсыз және тірелген бөлшектерсіз.', 'The third part gets stuck. Choose the exit wait limit: no false alarms and no piled-up parts.'),
          scene: sc({ jamAfter: 2 }),
          controls: [jamRange],
          start: { jamTimeout: 0 },
          predict: { label: L('Сколько деталей упрётся в застрявшую?', 'Кептелгенге неше бөлшек тіреледі?', 'How many parts will pile into the stuck one?'), unit: '', compare: 'pile' },
          checks: [metric('jamDetected', { eq: true }), metric('pile', { eq: 0 }), metric('falseJam', { eq: 0 }), all6],
          hints: [
            L('0 — линия не следит за заторами.', '0 — желі кептелістерді бақыламайды.', '0 means the line does not watch for jams.'),
            L('Обычной детали нужно до 0,37 с, следующая упрётся через 0,65 с.', 'Кәдімгі бөлшекке 0,37 с-қа дейін керек, келесісі 0,65 с-тан кейін тіреледі.', 'A normal part needs up to 0.37 s; the next one piles in after 0.65 s.'),
            L('0,5 с.', '0,5 с.', '0.5 s.'),
          ],
          reference: { config: { jamTimeout: 0.5 } },
          wrong: { config: { jamTimeout: 0 }, why: L('Затор не замечен.', 'Кептеліс байқалмады.', 'The jam is not noticed.') },
          wrongs: [{ config: { jamTimeout: 0.3 }, why: L('Ложные тревоги.', 'Жалған дабылдар.', 'False alarms.') }, { config: { jamTimeout: 0.8 }, why: L('Детали успели упереться.', 'Бөлшектер тіреліп үлгерді.', 'Parts piled up in time.') }],
          alt: [{ config: { jamTimeout: 0.4 } }, { config: { jamTimeout: 0.6 } }],
          skill: 'control',
        }),
        numberQuiz('exit', L('От заслонки до выхода 25 мм плюс ширина детали 22 мм, лента 100 мм/с. Сколько мс идёт деталь?', 'Қақпақтан шығуға дейін 25 мм плюс бөлшек ені 22 мм, таспа 100 мм/с. Бөлшек неше мс жүреді?', 'From the flap to the exit is 25 mm plus a 22 mm part width, the belt at 100 mm/s. How many ms does the part take?'), 470, 5, L('мс', 'мс', 'ms'), L('(25 + 22) / 100 = 0,47 с — с запасом на датчик срабатывает раньше, около 0,37 с.', '(25 + 22) / 100 = 0,47 с — датчик ертерек, шамамен 0,37 с-та іске қосылады.', '(25 + 22) / 100 = 0.47 s — the sensor fires earlier, around 0.37 s.'), 'data'),
        choice('stop', L('Почему при заторе останавливают ленту, а не только включают сирену?', 'Неге кептелісте тек сиренаны қоспай, таспаны тоқтатады?', 'Why stop the belt on a jam instead of only sounding an alarm?'), [
          L('Иначе следующие детали упрутся и затор станет больше', 'Әйтпесе келесі бөлшектер тіреліп, кептеліс үлкейеді', 'Otherwise the next parts pile in and the jam grows'),
          L('Так тише', 'Солай тыныштау', 'It is quieter'),
          L('Сирены нет', 'Сирена жоқ', 'There is no alarm'),
        ], 0, L('Безопасное состояние — лента стоит.', 'Қауіпсіз күй — таспа тұр.', 'The safe state is a stopped belt.'), 'control'),
      ],
    },
    // 10
    {
      title: L('Возобновление работы', 'Жұмысты жалғастыру', 'Resuming work'),
      goal: L('Продолжить партию после разбора затора, не потеряв ни детали, ни счёта.', 'Кептелісті тазалағаннан кейін бөлшекті де, есепті де жоғалтпай партияны жалғастыру.', 'Continue the batch after clearing the jam without losing a part or the count.'),
      summary: L('Человек вынул застрявшую деталь. Начать всё заново — значит обнулить счётчики: две уже разложенные детали пропадут из учёта. Выбросить деталь — партия неполная. Правильно: вернуть деталь на ленту перед датчиком и убрать её старую запись из очереди, остальное оставить как было.', 'Адам кептелген бөлшекті алып шықты. Бәрін басынан бастау — санауыштарды нөлдеу: екі салынған бөлшек есептен жоғалады. Бөлшекті тастау — партия толық емес. Дұрысы: бөлшекті датчиктің алдына таспаға қайтару және оның ескі жазбасын кезектен алып тастау, қалғанын сол күйі қалдыру.', 'A person took out the stuck part. Starting over means zeroing the counters: two parts already sorted vanish from the record. Throwing the part away leaves the batch incomplete. The right way: put the part back on the belt before the sensor and drop its old record from the queue, leaving the rest as it was.'),
      minutes: 10,
      practice: 16,
      skills: ['microcontrollers', 'data'],
      steps: [
        lab({
          id: 'resume',
          title: L('После затора', 'Кептелістен кейін', 'After the jam'),
          task: L('Затор обнаружен и разобран. Выбери, как продолжить работу.', 'Кептеліс анықталды және тазаланды. Жұмысты қалай жалғастыру керектігін таңда.', 'The jam was detected and cleared. Choose how to resume.'),
          scene: sc({ jamAfter: 2, jamTimeout: 0.5 }),
          controls: [resumeSel],
          start: { resume: 'restart' },
          predict: { label: L('Сколько деталей насчитает программа?', 'Бағдарлама неше бөлшек санайды?', 'How many parts will the program count?'), unit: '', compare: 'counted' },
          checks: [all6, sorted, balance],
          hints: [
            L('Что стало со счётчиками после перезапуска?', 'Қайта іске қосқаннан кейін санауыштарға не болды?', 'What happened to the counters after the restart?'),
            L('Деталь нужно вернуть, а не выбросить.', 'Бөлшекті тастамай, қайтару керек.', 'The part must be put back, not thrown away.'),
            L('Вернуть деталь, убрать старую запись.', 'Бөлшекті қайтару, ескі жазбаны алып тастау.', 'Put the part back, drop the old record.'),
          ],
          reference: { config: { resume: 'dropStuck' } },
          wrong: { config: { resume: 'restart' }, why: L('Учёт потерян.', 'Есеп жоғалды.', 'The record is lost.') },
          wrongs: [{ config: { resume: 'discard' }, why: L('Деталь потеряна.', 'Бөлшек жоғалды.', 'The part is lost.') }],
          skill: 'microcontrollers',
        }),
        choice('eeprom', L('Где Uno может сохранить счётчики, чтобы пережить выключение питания?', 'Uno қоректі өшіруден аман қалу үшін санауыштарды қайда сақтай алады?', 'Where can an Uno keep the counters to survive a power cut?'), [
          L('В EEPROM — 1 КБ энергонезависимой памяти', 'EEPROM-да — 1 КБ энергияға тәуелсіз жад', 'In EEPROM — 1 KB of non-volatile memory'),
          L('В обычной переменной', 'Кәдімгі айнымалыда', 'In an ordinary variable'),
          L('В регистре таймера', 'Таймер регистрінде', 'In a timer register'),
        ], 0, L('ОЗУ стирается при выключении, EEPROM — нет.', 'ЖЖҚ өшіргенде өшіріледі, EEPROM — жоқ.', 'RAM is wiped on power-off, EEPROM is not.'), 'microcontrollers'),
        numberQuiz('writes', L('EEPROM выдерживает 100 000 записей. Партия 6 деталей, запись после каждой. Сколько партий выдержит одна ячейка?', 'EEPROM 100 000 жазбаға шыдайды. Партия 6 бөлшек, әрқайсысынан кейін жазба. Бір ұяшық неше партияға шыдайды?', 'EEPROM takes 100,000 writes. A batch of 6 parts, a write after each. How many batches will one cell survive?'), 16667, 1, undefined, L('100 000 / 6 ≈ 16 667 партий.', '100 000 / 6 ≈ 16 667 партия.', '100,000 / 6 ≈ 16,667 batches.'), 'data'),
      ],
    },
    // 11
    {
      title: L('Баланс партии', 'Партия балансы', 'The batch balance'),
      goal: L('Воспроизвести ошибку «повторный старт дважды учитывает деталь», найти момент расхождения, изменить один параметр и проверить на новом варианте.', '«Қайта іске қосу бөлшекті екі рет есептейді» қатесін қайталау, ауытқу сәтін табу, бір параметрді өзгерту және жаңа нұсқада тексеру.', 'Reproduce the mistake “a restart counts a part twice”, find the divergence, change one parameter and check on a new variant.'),
      summary: L('Баланс партии: сколько деталей пришло, столько разложено по ящикам, и счётчики совпадают с ящиками. Программа считает детали на входе. Застрявшую деталь вернули на ленту — она второй раз прошла датчик и посчиталась ещё раз: 7 из 6. Расхождение видно в момент повторной подачи. Если считать по подтверждённому выходу, каждая деталь учитывается один раз — когда она в ящике.', 'Партия балансы: қанша бөлшек келді, сонша жәшіктерге салынды, және санауыштар жәшіктермен сәйкес. Бағдарлама бөлшектерді кіруде санайды. Кептелген бөлшекті таспаға қайтарды — ол датчиктен екінші рет өтіп, тағы саналды: 6-дан 7. Алшақтық қайта беру сәтінде көрінеді. Расталған шығу бойынша санаса, әр бөлшек бір рет есептеледі — жәшікте болғанда.', 'The batch balance: as many parts came in as were put into bins, and the counters match the bins. The program counts parts at the entry. The stuck part was put back on the belt — it passed the sensor a second time and was counted again: 7 of 6. The divergence shows at the moment of re-feeding. Count at the confirmed exit and each part is counted once — when it is in a bin.'),
      minutes: 12,
      practice: 18,
      skills: ['data', 'microcontrollers'],
      steps: [
        lab({
          id: 'double',
          mode: 'experiment',
          title: L('Семь из шести', 'Алтыдан жеті', 'Seven of six'),
          task: L('После затора программа насчитала 7 деталей из 6. Найди момент расхождения в журнале, измени один параметр и проверь на новом варианте — затор после четвёртой детали.', 'Кептелістен кейін бағдарлама 6-дан 7 бөлшек санады. Журналдан ауытқу сәтін тап, бір параметрді өзгерт және жаңа нұсқада тексер — төртінші бөлшектен кейін кептеліс.', 'After the jam the program counted 7 parts out of 6. Find the divergence in the log, change one parameter and check on a new variant — a jam after the fourth part.'),
          scene: sc({ jamTimeout: 0.5, resume: 'dropStuck' }),
          variants: [{ jamAfter: 2 }, { jamAfter: 4 }],
          variantLabels: [L('Затор после второй', 'Екіншіден кейін кептеліс', 'Jam after the second'), L('Затор после четвёртой', 'Төртіншіден кейін кептеліс', 'Jam after the fourth')],
          controls: [countSel],
          start: { countAt: 'entry' },
          predict: { label: L('Сколько деталей насчитает программа?', 'Бағдарлама неше бөлшек санайды?', 'How many parts will the program count?'), unit: '', compare: 'counted' },
          checks: [balance, metric('counted', { eq: 6 })],
          hints: [
            L('Найди в журнале второе измерение той же детали.', 'Журналдан сол бөлшектің екінші өлшеуін тап.', 'Find the second measurement of the same part in the log.'),
            L('Деталь прошла вход дважды, а в ящик попала один раз.', 'Бөлшек кіруден екі рет өтті, ал жәшікке бір рет түсті.', 'The part passed the entry twice but landed in a bin once.'),
            L('Считать по подтверждённому выходу.', 'Расталған шығу бойынша санау.', 'Count at the confirmed exit.'),
          ],
          reference: { config: { countAt: 'exit' } },
          wrong: { config: { countAt: 'entry' }, why: L('Двойной счёт.', 'Қос есеп.', 'Double counting.') },
          skill: 'data',
        }),
        choice('id', L('Как ещё защититься от двойного счёта?', 'Қос есептен тағы қалай қорғануға болады?', 'How else to guard against double counting?'), [
          L('Проверять уникальный номер: уже учтённый номер не считать', 'Бірегей нөмірді тексеру: есептелген нөмірді санамау', 'Check the unique number: do not count a number already counted'),
          L('Вычитать 1 из итога', 'Қорытындыдан 1-ді алу', 'Subtract 1 from the total'),
          L('Не возвращать детали после затора', 'Кептелістен кейін бөлшектерді қайтармау', 'Never put parts back after a jam'),
        ], 0, L('Номер делает каждую деталь узнаваемой.', 'Нөмір әр бөлшекті танымал етеді.', 'A number makes each part recognisable.'), 'data'),
        numberQuiz('bal', L('Пришло 6 деталей. В ящиках 3 малых и 2 больших. Сколько должно быть на проверке?', '6 бөлшек келді. Жәшіктерде 3 кіші және 2 үлкен. Тексеруде қанша болуы керек?', '6 parts came in. The bins hold 3 small and 2 large. How many should be in the check bin?'), 1, 0, undefined, L('6 − 3 − 2 = 1.', '6 − 3 − 2 = 1.', '6 − 3 − 2 = 1.'), 'data'),
      ],
    },
    // 12
    {
      title: L('Проект «Сортировочная линия Uno»', '«Uno сұрыптау желісі» жобасы', 'Project “The Uno sorting line”'),
      goal: L('Разложить шесть деталей, направить спорную на проверку и продолжить после затора с верным балансом.', 'Алты бөлшекті жіктеп, даулыны тексеруге жіберу және дұрыс баланспен кептелістен кейін жалғастыру.', 'Sort six parts, send the disputed one to the check bin and resume after a jam with the right balance.'),
      summary: L('Проект собирает модуль: очередь, зона неопределённости, ранняя команда заслонке, подтверждение выхода, сторожевой таймер затора, правильное возобновление и счёт по выходу. Защита — числами: сколько деталей в каждом ящике и совпадает ли это со счётчиками.', 'Жоба модульді жинайды: кезек, белгісіздік аймағы, қақпаққа ерте команда, шығуды растау, кептеліс күзет таймері, дұрыс жалғастыру және шығу бойынша есеп. Қорғау — сандармен: әр жәшікте неше бөлшек және бұл санауыштармен сәйкес пе.', 'The project brings the module together: the queue, the dead band, an early flap command, exit confirmation, a jam watchdog, the right resume and counting at the exit. The defence is numbers: how many parts are in each bin and whether that matches the counters.'),
      minutes: 15,
      practice: 35,
      skills: ['microcontrollers', 'data'],
      steps: [
        theory('brief', L('Задача', 'Тапсырма', 'The task'), L(
          `${BENCH.ru}\n\n**Контрольный опыт:** шесть уникальных номеров, ширины 10, 22, 15, 11, 20 и 10 мм. Граница 15 мм с зоной ±1 мм. Ожидаются три малые, две большие и одна спорная. Затор — после второй детали.`,
          `${BENCH.kk}\n\n**Бақылау тәжірибесі:** алты бірегей нөмір, ендері 10, 22, 15, 11, 20 және 10 мм. Шекара 15 мм, аймағы ±1 мм. Үш кіші, екі үлкен және бір даулы күтіледі. Кептеліс — екінші бөлшектен кейін.`,
          `${BENCH.en}\n\n**Control experiment:** six unique numbers, widths 10, 22, 15, 11, 20 and 10 mm. The boundary is 15 mm with a ±1 mm band. Expect three small, two large and one disputed. The jam comes after the second part.`,
        )),
        choice('plan', L('Какой ящик получит деталь 15 мм?', '15 мм бөлшек қай жәшікке түседі?', 'Which bin gets the 15 mm part?'), [
          L('«На проверку»', '«Тексеруге»', '“Check”'),
          L('«Малые»', '«Кішілер»', '“Small”'),
          L('«Большие»', '«Үлкендер»', '“Large”'),
        ], 0, L('|15 − 15| ≤ 1 — спорная.', '|15 − 15| ≤ 1 — даулы.', '|15 − 15| ≤ 1 — disputed.'), 'conditions'),
        lab({
          id: 'project',
          mode: 'project',
          title: L('Сортировочная линия', 'Сұрыптау желісі', 'The sorting line'),
          task: L('Стартовая версия собрана наспех. Настрой линию так, чтобы оба варианта прошли без ошибок, и запиши, сколько деталей в каждом ящике.', 'Бастапқы нұсқа асығыс жиналған. Екі нұсқа да қатесіз өтетіндей желіні бапта және әр жәшікте неше бөлшек екенін жаз.', 'The starting version was put together in a hurry. Set up the line so both variants pass without errors and record how many parts are in each bin.'),
          scene: sc(),
          variants: [{ jamAfter: 2 }, { jamAfter: 1, widths: W2 }],
          variantLabels: [L('Партия по ТЗ', 'ТТ бойынша партия', 'The specified batch'), L('Новая партия', 'Жаңа партия', 'A new batch')],
          controls: [queueSel, bandRange, flapSel, confirmSel, jamRange, resumeSel, countSel],
          start: { queue: 'single', band: 0, flap: 'late', confirm: 'off', jamTimeout: 0, resume: 'restart', countAt: 'entry' },
          answers: [numAnswer('small', L('Малых (вариант 1)', 'Кішілер (1-нұсқа)', 'Small (variant 1)')), numAnswer('large', L('Больших (вариант 1)', 'Үлкендер (1-нұсқа)', 'Large (variant 1)')), numAnswer('check', L('На проверке (вариант 1)', 'Тексеруде (1-нұсқа)', 'Check (variant 1)'))],
          predict: { label: L('Сколько деталей насчитает программа?', 'Бағдарлама неше бөлшек санайды?', 'How many parts will the program count?'), unit: '', compare: 'counted' },
          checks: [all6, sorted, balance, metric('jamDetected', { eq: true }), metric('pile', { eq: 0 }), answerIs('small', 'small', { variant: 0 }), answerIs('large', 'large', { variant: 0 }), answerIs('check', 'check', { variant: 0 }), explainCheck(25)],
          explain: {
            prompt: L('Защита: сколько деталей в каждом ящике, почему 15 мм ушла на проверку, как линия пережила затор и почему счётчики сошлись?', 'Қорғау: әр жәшікте неше бөлшек, неге 15 мм тексеруге кетті, желі кептелістен қалай өтті және неге санауыштар сәйкес келді?', 'Defence: how many parts in each bin, why did 15 mm go to the check bin, how did the line survive the jam and why do the counters match?'),
            rubric: [
              L('Названы числа по ящикам', 'Жәшіктер бойынша сандар аталды', 'The numbers per bin are named'),
              L('Объяснена зона ±1 мм', '±1 мм аймағы түсіндірілді', 'The ±1 mm band is explained'),
              L('Описаны обнаружение затора и возобновление', 'Кептелісті анықтау және жалғастыру сипатталды', 'Jam detection and resuming are described'),
              L('Объяснён счёт по выходу', 'Шығу бойынша есеп түсіндірілді', 'Counting at the exit is explained'),
            ],
          },
          hints: [
            L('Очередь, зона ±1 мм, ранняя команда заслонке.', 'Кезек, ±1 мм аймақ, қақпаққа ерте команда.', 'A queue, a ±1 mm band, an early flap command.'),
            L('Сторожевой таймер 0,5 с и возврат детали на ленту.', '0,5 с күзет таймері және бөлшекті таспаға қайтару.', 'A 0.5 s watchdog and putting the part back on the belt.'),
            L('Считать по подтверждённому выходу.', 'Расталған шығу бойынша санау.', 'Count at the confirmed exit.'),
          ],
          reference: { config: { queue: 'fifo', band: 1, flap: 'early', confirm: 'on', jamTimeout: 0.5, resume: 'dropStuck', countAt: 'exit' }, answers: { small: 3, large: 2, check: 1 }, explain: 'В ящиках три малые детали, две большие и одна на проверке. Деталь 15 мм лежит в зоне ±1 мм от границы, поэтому её проверит человек. Сторожевой таймер 0,5 с остановил ленту при заторе, деталь вернули на ленту, а её старую запись убрали из очереди. Счёт по подтверждённому выходу дал шесть деталей, как и в ящиках.' },
          wrong: { config: { queue: 'single', band: 0, flap: 'late', confirm: 'off', jamTimeout: 0, resume: 'restart', countAt: 'entry' }, answers: { small: 3, large: 2, check: 1 }, why: L('Линия собрана наспех.', 'Желі асығыс жиналған.', 'The line was put together in a hurry.'), explain: 'Линия считает детали на входе, поэтому знает про все шесть деталей, а затор человек всё равно увидит сам и уберёт.' },
          wrongs: [{ config: { queue: 'fifo', band: 1, flap: 'early', confirm: 'on', jamTimeout: 0.5, resume: 'dropStuck', countAt: 'entry' }, answers: { small: 3, large: 2, check: 1 }, why: L('Повторный старт дважды учитывает деталь.', 'Қайта іске қосу бөлшекті екі рет есептейді.', 'A restart counts a part twice.'), explain: 'Все детали разложены правильно, а счётчик на входе показывает семь, потому что одна деталь проехала дважды, это не страшно.' }],
          skill: 'microcontrollers',
        }),
      ],
    },
  ],
}
