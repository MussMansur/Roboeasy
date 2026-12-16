/** G04 "Robot vision" — the vision scene: real pixel processing of synthetic conveyor frames (160 × 120), counting parts at the line x = 80. */

import type { Obj } from '../../../lib/labs/scenes/vision'
import { L, type ModuleSrc, answerIs, choice, explainCheck, lab, matchTruth, metric, numAnswer, numberQuiz, range, select, theory, toggle } from '../lib'

const vis = (extra: Record<string, unknown> = {}) => ({ kind: 'vision', ...extra })
/** Frames from per-object x lists (null = not visible in that frame). */
const track = (...objs: [string, (number | null)[], number?, number?, ('sq' | 'L')?][]): Obj[][] => {
  const n = Math.max(...objs.map((o) => o[1].length))
  return Array.from({ length: n }, (_, k) => objs.flatMap(([id, xs, y = 60, size, shape]) => (xs[k] === null || xs[k] === undefined ? [] : [[id, xs[k] as number, y, size, shape] as Obj])))
}

const CE = track(['A', [65, 79, 82, 91]], ['B', [40, 40, 40, 40]])
const BACK = track(['A', [65, 85, 76, 90]], ['B', [40, 40, 40, 40]])
const LOST = track(['A', [62, 74, null, 88, 96]], ['B', [40, 40, 40, 40, 40]])

const thrSel = select('thrMode', L('Порог', 'Шек', 'Threshold'), [
  { value: 'global', label: L('один на весь кадр', 'бүкіл кадрға біреу', 'one for the whole frame') },
  { value: 'local', label: L('по фону своего столбца', 'өз бағанының фоны бойынша', 'by the background of its column') },
])
const thrRange = range('thr', L('Глобальный порог яркости', 'Жарықтықтың жаһандық шегі', 'Global brightness threshold'), 0, 255, 5)
const ratioRange = range('ratio', L('Во сколько раз ярче фона', 'Фоннан неше есе жарық', 'Times brighter than the background'), 1.1, 3, 0.1, 'x')
const viewSel = select('view', L('Показывать', 'Көрсету', 'Show'), [
  { value: 'image', label: L('исходный кадр', 'бастапқы кадр', 'the original frame') },
  { value: 'mask', label: L('маску', 'масканы', 'the mask') },
])
const countSel = select('countMode', L('Как считать', 'Қалай санау', 'How to count'), [
  { value: 'class', label: L('кадр с деталью (класс кадра)', 'бөлшегі бар кадр (кадр класы)', 'a frame with a part (frame class)') },
  { value: 'perFrame', label: L('каждый кадр, где центр правее линии', 'центр сызықтан оңда тұрған әр кадр', 'every frame where a centre is right of the line') },
  { value: 'crossing', label: L('пересечение линии треком', 'трекпен сызықты қиып өту', 'a track crossing the line') },
  { value: 'dir', label: L('пересечение с учётом направления', 'бағытты ескеріп қиып өту', 'crossing with direction') },
])
const memRange = range('memory', L('Сколько кадров помнить пропавший трек', 'Жоғалған тректі неше кадр есте сақтау', 'Frames to remember a lost track'), 0, 3, 1)
const jumpRange = range('maxJump', L('Наибольший сдвиг за кадр', 'Кадрдағы ең үлкен жылжу', 'Largest shift per frame'), 2, 60, 1, 'px')
const splitT = toggle('split', L('Делить пятна двойной площади', 'Екі есе ауданды дақтарды бөлу', 'Split blobs of double area'))

const PIX = L(
  '**Кадр — матрица чисел.** Камера над лентой даёт кадр 160 × 120 пикселей. Каждый пиксель — яркость от 0 (чёрный) до 255 (белый). Начало координат — левый верхний угол: x растёт вправо, y — вниз. На ленте 1 пиксель = 2 мм. Кадры синтетические: известно, где лежит каждая деталь, поэтому результат обработки можно сравнить с правдой.',
  '**Кадр — сандар матрицасы.** Таспа үстіндегі камера 160 × 120 пиксель кадр береді. Әр пиксель — 0-ден (қара) 255-ке (ақ) дейінгі жарықтық. Координаталар басы — сол жақ жоғарғы бұрыш: x оңға, y төмен өседі. Таспада 1 пиксель = 2 мм. Кадрлар синтетикалық: әр бөлшектің қайда жатқаны белгілі, сондықтан өңдеу нәтижесін шындықпен салыстыруға болады.',
  '**A frame is a matrix of numbers.** The camera above the belt gives a 160 × 120 pixel frame. Each pixel is a brightness from 0 (black) to 255 (white). The origin is the top-left corner: x grows to the right, y downwards. On the belt 1 pixel = 2 mm. The frames are synthetic: where each part lies is known, so the processing result can be compared with the truth.',
)

export const G04: ModuleSrc = {
  code: 'G04',
  family: 'general',
  track: 'ai-lab-g04',
  icon: 'ScanEye',
  color: 'var(--blk-sensors)',
  title: L('Зрение робота', 'Робот көруі', 'Robot vision'),
  description: L(
    'Камера над лентой: кадр как матрица, координаты пикселя, яркость и тень, маска, компоненты связности, центр пятна, сопровождение объектов, класс кадра и положение, слияние соседних целей, потеря объекта, задержка камеры и счётчик деталей на линии.',
    'Таспа үстіндегі камера: кадр матрица ретінде, пиксель координаталары, жарықтық пен көлеңке, маска, байланыс компоненттері, дақ орталығы, нысандарды бақылау, кадр класы және орны, көрші нысандардың бірігуі, нысанның жоғалуы, камера кідірісі және сызықтағы бөлшектер санағышы.',
    'A camera above the belt: the frame as a matrix, pixel coordinates, brightness and shadow, the mask, connected components, the blob centre, tracking objects, frame class and position, merging of neighbouring targets, losing an object, camera delay and a parts counter at the line.',
  ),
  prerequisites: [],
  after: ['ai-lab-g03'],
  route: L('Данные и робототехника', 'Деректер және робототехника', 'Data and robotics'),
  units: [L('Наблюдаем и строим модель', 'Бақылаймыз және модель құрамыз', 'Observe and model'), L('Собираем и программируем', 'Жинаймыз және бағдарламалаймыз', 'Build and program'), L('Испытываем и защищаем проект', 'Сынаймыз және жобаны қорғаймыз', 'Test and defend the project')],
  sim: 'vision: синтетические кадры 160×120 по известным объектам (квадрат и уголок), тёмная лента, уровень света, тень вдоль x, шум с зерном; конвейер на пикселях: порог глобальный или по медиане столбца, инверсия, компоненты 4/8, минимальная площадь, деление пятен двойной площади, центр (первый пиксель, рамка, центр масс), трекинг по ближайшему центру с наибольшим сдвигом и памятью, счёт у линии x=80 (класс кадра, каждый кадр, пересечение, пересечение с направлением); режим одного пикселя; толкатель с задержкой камеры',
  project: { pass: 'Счётчик даёт 1 на контрольном опыте (A: 65, 79, 82, 91; B у 40), 1 при движении назад и 1 при пропаже детали на кадр; названы два случая неопределённости', catch: 'Счёт «каждый кадр» даёт 2, пересечение без направления — 2 при движении назад, трек без памяти — 0 при пропаже' },
  lessons: [
    // 1
    {
      title: L('Кадр как матрица', 'Кадр матрица ретінде', 'The frame as a matrix'),
      goal: L('Прочитать яркость отдельных пикселей и отличить деталь от ленты по числам.', 'Жеке пиксельдердің жарықтығын оқу және бөлшекті таспадан сандар бойынша ажырату.', 'Read the brightness of single pixels and tell a part from the belt by numbers.'),
      summary: L('Компьютер не видит «деталь» — он видит таблицу чисел. Пиксели ленты тёмные (около 70), пиксели детали светлые (около 210). Всё зрение робота строится на сравнении таких чисел.', 'Компьютер «бөлшекті» көрмейді — ол сандар кестесін көреді. Таспа пиксельдері қараңғы (шамамен 70), бөлшек пиксельдері жарық (шамамен 210). Роботтың бүкіл көруі осындай сандарды салыстыруға құрылады.', 'A computer does not see a “part” — it sees a table of numbers. Belt pixels are dark (about 70), part pixels are light (about 210). All robot vision is built on comparing such numbers.'),
      minutes: 10,
      practice: 15,
      skills: ['data'],
      steps: [
        theory('pix', L('Кадр', 'Кадр', 'The frame'), PIX),
        lab({
          id: 'pixel',
          title: L('Курсор на кадре', 'Кадрдағы курсор', 'A cursor on the frame'),
          task: L('Наведи курсор на деталь и запиши яркость ленты вокруг неё.', 'Курсорды бөлшекке апарып, оның айналасындағы таспа жарықтығын жаз.', 'Put the cursor on the part and write down the brightness of the belt around it.'),
          scene: vis({ mode: 'pixel', frames: [[['A', 65, 60]]] }),
          controls: [range('px', L('x пикселя', 'Пиксель x', 'Pixel x'), 0, 159, 1, 'px'), range('py', L('y пикселя', 'Пиксель y', 'Pixel y'), 0, 119, 1, 'px')],
          start: { px: 10, py: 10 },
          answers: [numAnswer('bg', L('Яркость ленты', 'Таспа жарықтығы', 'Belt brightness'))],
          predict: { label: L('Какая яркость у пикселя (10, 10)?', '(10, 10) пикселінің жарықтығы қандай?', 'What is the brightness of pixel (10, 10)?'), unit: '', compare: 'value' },
          checks: [metric('onPart', { eq: true, fail: L('Курсор не на детали.', 'Курсор бөлшекте емес.', 'The cursor is not on the part.') }), answerIs('bg', 'bg', { tol: 10 })],
          hints: [
            L('Деталь — светлый квадрат около центра кадра.', 'Бөлшек — кадр ортасына жақын жарық шаршы.', 'The part is a light square near the frame centre.'),
            L('Яркость ленты прочитай в любом тёмном пикселе.', 'Таспа жарықтығын кез келген қараңғы пиксельден оқы.', 'Read the belt brightness at any dark pixel.'),
            L('Деталь — около (65, 60); лента — около 70.', 'Бөлшек — (65, 60) маңында; таспа — шамамен 70.', 'The part is near (65, 60); the belt is about 70.'),
          ],
          reference: { config: { px: 65, py: 60 }, answers: { bg: 71 } },
          wrong: { config: { px: 10, py: 10 }, answers: { bg: 71 }, why: L('Курсор на ленте.', 'Курсор таспада.', 'The cursor is on the belt.') },
          wrongs: [{ config: { px: 65, py: 60 }, answers: { bg: 208 }, why: L('208 — яркость детали, а не ленты.', '208 — таспа емес, бөлшек жарықтығы.', '208 is the part’s brightness, not the belt’s.') }],
          skill: 'data',
        }),
        numberQuiz('size', L('Сколько чисел в кадре 160 × 120?', '160 × 120 кадрында неше сан бар?', 'How many numbers are in a 160 × 120 frame?'), 19200, 0, undefined, L('160 · 120 = 19 200 яркостей.', '160 · 120 = 19 200 жарықтық.', '160 · 120 = 19,200 brightnesses.'), 'data'),
      ],
    },
    // 2
    {
      title: L('Координаты пикселя', 'Пиксель координаталары', 'Pixel coordinates'),
      goal: L('Найти центр детали в пикселях и перевести его в миллиметры на ленте.', 'Бөлшек орталығын пиксельмен тауып, оны таспадағы миллиметрге аудару.', 'Find the part centre in pixels and convert it to millimetres on the belt.'),
      summary: L('Координаты кадра отсчитываются от левого верхнего угла: x вправо, y вниз — не как на школьном графике. Чтобы робот знал, где деталь на ленте, пиксели переводят в миллиметры: здесь x_мм = 2 · x_px.', 'Кадр координаталары сол жақ жоғарғы бұрыштан саналады: x оңға, y төмен — мектеп графигіндегідей емес. Робот бөлшектің таспада қайда екенін білуі үшін пиксельдерді миллиметрге аударады: мұнда x_мм = 2 · x_px.', 'Frame coordinates are measured from the top-left corner: x to the right, y down — not like a school graph. For the robot to know where the part is on the belt, pixels are converted to millimetres: here x_mm = 2 · x_px.'),
      minutes: 10,
      practice: 15,
      skills: ['data'],
      steps: [
        lab({
          id: 'coords',
          title: L('Где деталь', 'Бөлшек қайда', 'Where the part is'),
          task: L('Найди центр детали курсором, запиши его x в пикселях и в миллиметрах.', 'Бөлшек орталығын курсормен тауып, оның x-ін пиксельмен және миллиметрмен жаз.', 'Find the part centre with the cursor, write down its x in pixels and in millimetres.'),
          scene: vis({ mode: 'pixel', frames: [[['A', 101, 37]]] }),
          controls: [range('px', L('x пикселя', 'Пиксель x', 'Pixel x'), 0, 159, 1, 'px'), range('py', L('y пикселя', 'Пиксель y', 'Pixel y'), 0, 119, 1, 'px')],
          start: { px: 0, py: 0 },
          answers: [numAnswer('cx', L('x центра', 'Орталық x', 'Centre x'), 'px'), numAnswer('cxMm', L('x центра на ленте', 'Таспадағы орталық x', 'Centre x on the belt'), 'mm')],
          predict: { label: L('Какая яркость у угла (0, 0)?', '(0, 0) бұрышының жарықтығы қандай?', 'What is the brightness of corner (0, 0)?'), unit: '', compare: 'value' },
          checks: [metric('onPart', { eq: true }), answerIs('cx', 'cx', { tol: 1 }), answerIs('cxMm', 'cxMm', { tol: 2 })],
          hints: [
            L('Деталь в правой верхней части: y маленький.', 'Бөлшек оң жақ жоғарғы бөлікте: y кіші.', 'The part is in the upper right: y is small.'),
            L('Центр — середина между левым и правым краем.', 'Орталық — сол және оң жиектің ортасы.', 'The centre is midway between the left and right edges.'),
            L('x = 101 px, на ленте 202 мм.', 'x = 101 px, таспада 202 мм.', 'x = 101 px, 202 mm on the belt.'),
          ],
          reference: { config: { px: 101, py: 37 }, answers: { cx: 101, cxMm: 202 } },
          wrong: { config: { px: 101, py: 37 }, answers: { cx: 101, cxMm: 101 }, why: L('Пиксели не переведены в миллиметры.', 'Пиксельдер миллиметрге аударылмаған.', 'Pixels are not converted to millimetres.') },
          wrongs: [{ config: { px: 101, py: 83 }, answers: { cx: 101, cxMm: 202 }, why: L('y отсчитан снизу, а не сверху.', 'y жоғарыдан емес, төменнен саналды.', 'y was measured from the bottom, not the top.') }],
          skill: 'data',
        }),
        numberQuiz('flip', L('Пиксель (30, 100) в кадре высотой 120. На сколько пикселей он выше нижнего края?', 'Биіктігі 120 кадрдағы (30, 100) пиксель. Ол төменгі жиектен неше пиксель жоғары?', 'Pixel (30, 100) in a frame 120 tall. How many pixels above the bottom edge is it?'), 19, 0, undefined, L('Последняя строка — 119: 119 − 100 = 19.', 'Соңғы жол — 119: 119 − 100 = 19.', 'The last row is 119: 119 − 100 = 19.'), 'data'),
        numberQuiz('mm', L('Деталь сместилась на 12 пикселей. На сколько миллиметров?', 'Бөлшек 12 пиксельге жылжыды. Неше миллиметрге?', 'A part moved 12 pixels. How many millimetres?'), 24, 0, L('мм', 'мм', 'mm'), L('12 · 2 = 24 мм.', '12 · 2 = 24 мм.', '12 · 2 = 24 mm.'), 'data'),
      ],
    },
    // 3
    {
      title: L('Яркость и тень', 'Жарықтық және көлеңке', 'Brightness and shadow'),
      goal: L('Подобрать порог, который отделяет детали от ленты и на свету, и в тени.', 'Бөлшектерді таспадан жарықта да, көлеңкеде де ажырататын шекті таңдау.', 'Choose a threshold that separates parts from the belt both in light and in shadow.'),
      summary: L('Свет падает неравномерно: справа кадр в тени. Деталь в тени темнее ленты на свету, поэтому один порог на весь кадр не работает. Порог «во сколько раз ярче фона своего столбца» подстраивается под освещение.', 'Жарық біркелкі түспейді: кадрдың оң жағы көлеңкеде. Көлеңкедегі бөлшек жарықтағы таспадан қараңғы, сондықтан бүкіл кадрға бір шек жұмыс істемейді. «Өз бағанының фонынан неше есе жарық» шегі жарыққа бейімделеді.', 'Light falls unevenly: the right of the frame is in shadow. A part in the shadow is darker than the belt in the light, so one threshold for the whole frame fails. A threshold “times brighter than the background of its column” adapts to the lighting.'),
      minutes: 11,
      practice: 15,
      skills: ['data', 'machine-learning'],
      steps: [
        lab({
          id: 'shadow',
          title: L('Деталь в тени', 'Көлеңкедегі бөлшек', 'A part in the shadow'),
          task: L('Две детали: на свету и в тени. Подбери порог так, чтобы маска нашла обе и почти не ошиблась. Проверь и кадр с ярким светом.', 'Екі бөлшек: жарықта және көлеңкеде. Маска екеуін тауып, дерлік қателеспейтіндей шекті таңда. Жарық кадрды да тексер.', 'Two parts: in the light and in the shadow. Choose the threshold so the mask finds both and hardly errs. Check the bright frame too.'),
          scene: vis({ frames: [[['A', 40, 40], ['B', 140, 80]]] }),
          variants: [{ shadow: 0.8 }, { light: 1.3, shadow: 0.3 }],
          variantLabels: [L('Тень справа', 'Оң жақта көлеңке', 'Shadow on the right'), L('Яркий свет', 'Жарық', 'Bright light')],
          controls: [thrSel, thrRange, ratioRange, viewSel],
          start: { thrMode: 'global', thr: 128, ratio: 1.6, view: 'mask' },
          predict: { label: L('Сколько деталей найдёт порог 128?', '128 шегі неше бөлшек табады?', 'How many parts will threshold 128 find?'), unit: '', compare: 'blobs' },
          checks: [metric('blobsOk', { eq: true, fail: L('Найдены не все детали или лишние пятна.', 'Барлық бөлшек табылмады немесе артық дақтар бар.', 'Not all parts found or extra blobs.') }), metric('maskErr', { max: 1, fail: L('Маска ошибается больше 1 %.', 'Маска 1 %-дан көп қателеседі.', 'The mask errs more than 1 %.') })],
          hints: [
            L('Деталь в тени около 60, лента на свету около 70.', 'Көлеңкедегі бөлшек шамамен 60, жарықтағы таспа шамамен 70.', 'The shadowed part is about 60, the lit belt about 70.'),
            L('Сравнивай пиксель с фоном его столбца.', 'Пикселді оның бағанының фонымен салыстыр.', 'Compare a pixel with the background of its column.'),
            L('Порог «по фону своего столбца», в 1,6 раза ярче.', '«Өз бағанының фоны бойынша» шек, 1,6 есе жарық.', 'Threshold “by the background of its column”, 1.6 times brighter.'),
          ],
          reference: { config: { thrMode: 'local', thr: 128, ratio: 1.6, view: 'mask' } },
          wrong: { config: { thrMode: 'global', thr: 128, ratio: 1.6, view: 'mask' }, why: L('Деталь в тени темнее порога.', 'Көлеңкедегі бөлшек шектен қараңғы.', 'The shadowed part is darker than the threshold.') },
          wrongs: [{ config: { thrMode: 'global', thr: 60, ratio: 1.6, view: 'mask' }, why: L('Низкий порог захватывает освещённую ленту.', 'Төмен шек жарықтандырылған таспаны алады.', 'A low threshold catches the lit belt.') }],
          skill: 'machine-learning',
        }),
        numberQuiz('shade', L('Деталь яркостью 210 попала в тень, свет ослаб до 30 %. Какая будет яркость?', '210 жарықтықтағы бөлшек көлеңкеге түсіп, жарық 30 %-ға дейін әлсіреді. Жарықтық қандай болады?', 'A part of brightness 210 went into shadow with light down to 30 %. What will the brightness be?'), 63, 1, undefined, L('210 · 0,3 = 63 — темнее ленты на свету (70).', '210 · 0,3 = 63 — жарықтағы таспадан (70) қараңғы.', '210 · 0.3 = 63 — darker than the lit belt (70).'), 'data'),
        choice('one-thr', L('Почему один порог не работает в тени?', 'Неге көлеңкеде бір шек жұмыс істемейді?', 'Why does one threshold fail in shadow?'), [
          L('Деталь в тени темнее ленты на свету', 'Көлеңкедегі бөлшек жарықтағы таспадан қараңғы', 'A shadowed part is darker than the lit belt'),
          L('Порог слишком точный', 'Шек тым дәл', 'The threshold is too precise'),
          L('Камера медленная', 'Камера баяу', 'The camera is slow'),
        ], 0, L('Сравнивать надо с местным фоном, а не с одним числом.', 'Бір санмен емес, жергілікті фонмен салыстыру керек.', 'Compare with the local background, not one number.'), 'data'),
      ],
    },
    // 4
    {
      title: L('Маска объекта', 'Нысан маскасы', 'The object mask'),
      goal: L('Построить маску тёмных деталей на светлой ленте.', 'Жарық таспадағы қараңғы бөлшектердің маскасын құру.', 'Build a mask of dark parts on a light belt.'),
      summary: L('Маска — кадр из нулей и единиц: 1 там, где деталь. Если детали темнее ленты, условие переворачивают: единица там, где пиксель темнее порога. Маску сравнивают с правдой — долей неверных пикселей.', 'Маска — нөлдер мен бірліктерден тұратын кадр: бөлшек бар жерде 1. Бөлшектер таспадан қараңғы болса, шартты аударады: пиксель шектен қараңғы жерде бірлік. Масканы шындықпен — қате пиксельдер үлесімен салыстырады.', 'A mask is a frame of zeros and ones: 1 where a part is. If parts are darker than the belt, the condition flips: one where the pixel is darker than the threshold. The mask is compared with the truth by the share of wrong pixels.'),
      minutes: 10,
      practice: 15,
      skills: ['data'],
      steps: [
        lab({
          id: 'mask',
          title: L('Тёмные детали', 'Қараңғы бөлшектер', 'Dark parts'),
          task: L('На светлой ленте лежат две тёмные детали. Получи маску, в которой единицы — только детали.', 'Жарық таспада екі қараңғы бөлшек жатыр. Бірліктері тек бөлшектер болатын масканы ал.', 'Two dark parts lie on a light belt. Get a mask in which the ones are only the parts.'),
          scene: vis({ darkParts: true, frames: [[['A', 50, 60], ['B', 110, 50]]], defaults: { view: 'mask' } }),
          controls: [toggle('invert', L('Деталь темнее ленты', 'Бөлшек таспадан қараңғы', 'The part is darker than the belt')), thrRange, viewSel],
          start: { invert: false, thr: 128, view: 'mask' },
          predict: { label: L('Какая доля пикселей маски будет неверной без переворота, %?', 'Аударусыз маска пиксельдерінің қандай үлесі қате болады, %?', 'What share of mask pixels will be wrong without flipping, %?'), unit: 'pct', compare: 'maskErr' },
          checks: [metric('blobsOk', { eq: true }), metric('maskErr', { max: 1, fail: L('Маска выделяет ленту.', 'Маска таспаны бөледі.', 'The mask picks out the belt.') })],
          hints: [
            L('Белая маска на всю ленту — значит, выделен фон.', 'Бүкіл таспаға ақ маска — фон бөлінген деген сөз.', 'A white mask over the whole belt means the background is picked.'),
            L('Деталь здесь темнее порога.', 'Мұнда бөлшек шектен қараңғы.', 'Here the part is darker than the threshold.'),
            L('Включи «Деталь темнее ленты».', '«Бөлшек таспадан қараңғы»-ны қос.', 'Turn on “The part is darker than the belt”.'),
          ],
          reference: { config: { invert: true, thr: 128, view: 'mask' } },
          wrong: { config: { invert: false, thr: 128, view: 'mask' }, why: L('Выделена лента, а не детали.', 'Бөлшектер емес, таспа бөлінген.', 'The belt is picked, not the parts.') },
          skill: 'data',
        }),
        numberQuiz('err', L('В кадре 19 200 пикселей, маска ошиблась в 192. Какая доля ошибок, %?', 'Кадрда 19 200 пиксель, маска 192-де қателесті. Қателер үлесі қандай, %?', 'The frame has 19,200 pixels; the mask was wrong in 192. What share is wrong, %?'), 1, 0.01, L('%', '%', '%'), L('192 / 19 200 = 0,01 = 1 %.', '192 / 19 200 = 0,01 = 1 %.', '192 / 19,200 = 0.01 = 1 %.'), 'data'),
        choice('mask-what', L('Что хранит маска?', 'Маска нені сақтайды?', 'What does a mask store?'), [
          L('Для каждого пикселя: деталь (1) или нет (0)', 'Әр пиксель үшін: бөлшек (1) немесе жоқ (0)', 'For each pixel: part (1) or not (0)'),
          L('Цвет детали', 'Бөлшек түсі', 'The part colour'),
          L('Номер детали', 'Бөлшек нөмірі', 'The part number'),
        ], 0, L('Номера появятся на следующем шаге — в компонентах связности.', 'Нөмірлер келесі қадамда — байланыс компоненттерінде пайда болады.', 'Numbers come at the next step — in connected components.'), 'data'),
      ],
    },
    // 5
    {
      title: L('Компоненты связности', 'Байланыс компоненттері', 'Connected components'),
      goal: L('Разбить маску на отдельные пятна и убрать шумовые точки по площади.', 'Масканы жеке дақтарға бөлу және шу нүктелерін аудан бойынша алып тастау.', 'Split the mask into separate blobs and remove noise dots by area.'),
      summary: L('Компонента связности — группа единиц маски, соединённых соседством (4 соседа по сторонам или 8 с диагоналями). Каждая компонента — кандидат в деталь. Шум даёт крошечные компоненты из пары пикселей; их отбрасывают по минимальной площади.', 'Байланыс компоненті — көршілестікпен (жақтары бойынша 4 көрші немесе диагональдармен 8) жалғанған маска бірліктерінің тобы. Әр компонент — бөлшекке үміткер. Шу бірнеше пиксельден тұратын кішкентай компоненттер береді; оларды ең аз аудан бойынша тастайды.', 'A connected component is a group of mask ones joined by adjacency (4 neighbours by sides or 8 with diagonals). Each component is a part candidate. Noise gives tiny components of a couple of pixels; they are dropped by a minimum area.'),
      minutes: 11,
      practice: 15,
      skills: ['data', 'machine-learning'],
      steps: [
        lab({
          id: 'blobs',
          title: L('Три детали и шум', 'Үш бөлшек және шу', 'Three parts and noise'),
          task: L('На ленте три детали, но при ярком свете и шуме находятся десятки пятен. Настрой выделение так, чтобы пятен было ровно три.', 'Таспада үш бөлшек бар, бірақ жарық пен шу кезінде ондаған дақ табылады. Дақтар дәл үшеу болатындай бөлуді бапта.', 'There are three parts on the belt, but bright light and noise give dozens of blobs. Tune the selection so there are exactly three blobs.'),
          scene: vis({ light: 1.3, noise: 0.15, frames: [[['A', 30, 40], ['B', 80, 80], ['C', 130, 50]]] }),
          controls: [range('minArea', L('Наименьшая площадь пятна', 'Дақтың ең аз ауданы', 'Smallest blob area'), 1, 60, 1, 'px'), select('conn', L('Соседи пикселя', 'Пиксель көршілері', 'Pixel neighbours'), [{ value: '4', label: L('4 — по сторонам', '4 — жақтары бойынша', '4 — by sides') }, { value: '8', label: L('8 — и по диагонали', '8 — диагональ бойынша да', '8 — and diagonals') }])],
          start: { minArea: 1, conn: '8' },
          predict: { label: L('Сколько пятен найдётся без фильтра площади?', 'Аудан сүзгісіз неше дақ табылады?', 'How many blobs without an area filter?'), unit: '', compare: 'blobs' },
          checks: [matchTruth('blobs', 'objects', { fail: L('Пятен не столько, сколько деталей.', 'Дақтар бөлшектер санындай емес.', 'The number of blobs differs from the number of parts.') })],
          hints: [
            L('Деталь 11 × 11 = 121 пиксель, шумовые пятна — 1–3 пикселя.', 'Бөлшек 11 × 11 = 121 пиксель, шу дақтары — 1–3 пиксель.', 'A part is 11 × 11 = 121 pixels, noise blobs are 1–3 pixels.'),
            L('Подними наименьшую площадь.', 'Ең аз ауданды көтер.', 'Raise the smallest area.'),
            L('Наименьшая площадь 20 убирает шум и оставляет детали.', 'Ең аз аудан 20 шуды алып, бөлшектерді қалдырады.', 'A smallest area of 20 removes noise and keeps the parts.'),
          ],
          reference: { config: { minArea: 20, conn: '8' } },
          wrong: { config: { minArea: 1, conn: '8' }, why: L('Шумовые пятна посчитаны деталями.', 'Шу дақтары бөлшек ретінде саналды.', 'Noise blobs are counted as parts.') },
          skill: 'machine-learning',
        }),
        numberQuiz('nbr', L('Сколько соседей у пикселя в середине кадра при 8-связности?', '8-байланыста кадр ортасындағы пиксельдің неше көршісі бар?', 'How many neighbours does a pixel in the middle of the frame have with 8-connectivity?'), 8, 0, undefined, L('4 по сторонам и 4 по диагонали.', 'Жақтары бойынша 4 және диагональ бойынша 4.', '4 by sides and 4 by diagonals.'), 'data'),
        choice('area', L('Почему фильтр площади нельзя ставить больше площади детали?', 'Неге аудан сүзгісін бөлшек ауданынан үлкен қоюға болмайды?', 'Why must the area filter not exceed the part area?'), [
          L('Тогда пропадут и сами детали', 'Сонда бөлшектердің өзі де жоғалады', 'Then the parts themselves vanish'),
          L('Ничего не изменится', 'Ештеңе өзгермейді', 'Nothing changes'),
          L('Кадр станет ярче', 'Кадр жарығырақ болады', 'The frame gets brighter'),
        ], 0, L('Порог площади ставят между шумом и самой маленькой деталью.', 'Аудан шегін шу мен ең кішкентай бөлшектің арасына қояды.', 'The area threshold goes between noise and the smallest part.'), 'data'),
      ],
    },
    // 6
    {
      title: L('Центр пятна', 'Дақ орталығы', 'The blob centre'),
      goal: L('Выбрать способ нахождения центра, который точен и для несимметричной детали.', 'Симметриялы емес бөлшек үшін де дәл болатын орталықты табу тәсілін таңдау.', 'Choose a way of finding the centre that is accurate for an asymmetric part too.'),
      summary: L('Первый найденный пиксель — это угол, а не центр. Центр рамки точен только для симметричных деталей. Центр масс — среднее координат всех пикселей пятна — подходит для любой формы, например для уголка.', 'Бірінші табылған пиксель — орталық емес, бұрыш. Жақтау орталығы тек симметриялы бөлшектер үшін дәл. Масса орталығы — дақтың барлық пиксель координаталарының орташасы — кез келген пішінге, мысалы бұрышқа жарайды.', 'The first pixel found is a corner, not the centre. The box centre is accurate only for symmetric parts. The centre of mass — the mean of all blob pixel coordinates — fits any shape, for example a corner piece.'),
      minutes: 10,
      practice: 15,
      skills: ['data'],
      steps: [
        lab({
          id: 'centre',
          title: L('Уголок', 'Бұрыш', 'A corner piece'),
          task: L('На ленте уголок. Выбери способ нахождения центра с ошибкой не больше 0,5 пикселя.', 'Таспада бұрыш бар. Қателігі 0,5 пиксельден аспайтын орталықты табу тәсілін таңда.', 'There is a corner piece on the belt. Choose a centre method with an error of at most 0.5 pixel.'),
          scene: vis({ frames: [[['A', 70, 60, 15, 'L']]] }),
          controls: [select('centre', L('Центр пятна', 'Дақ орталығы', 'Blob centre'), [
            { value: 'first', label: L('первый найденный пиксель', 'бірінші табылған пиксель', 'the first pixel found') },
            { value: 'box', label: L('центр рамки', 'жақтау орталығы', 'the box centre') },
            { value: 'centroid', label: L('центр масс', 'масса орталығы', 'the centre of mass') },
          ])],
          start: { centre: 'first' },
          predict: { label: L('На сколько пикселей ошибётся первый пиксель?', 'Бірінші пиксель неше пиксельге қателеседі?', 'By how many pixels will the first pixel be off?'), unit: 'px', compare: 'centreErr' },
          checks: [metric('centreErr', { max: 0.5, fail: L('Центр найден неточно.', 'Орталық дәл табылмады.', 'The centre is inaccurate.') })],
          hints: [
            L('Первый пиксель — левый верхний угол пятна.', 'Бірінші пиксель — дақтың сол жақ жоғарғы бұрышы.', 'The first pixel is the top-left corner of the blob.'),
            L('Рамка уголка симметрична, а сам уголок — нет.', 'Бұрыш жақтауы симметриялы, ал бұрыштың өзі — жоқ.', 'The corner’s box is symmetric, the corner itself is not.'),
            L('Центр масс.', 'Масса орталығы.', 'The centre of mass.'),
          ],
          reference: { config: { centre: 'centroid' } },
          wrong: { config: { centre: 'first' }, why: L('Угол вместо центра.', 'Орталықтың орнына бұрыш.', 'A corner instead of the centre.') },
          wrongs: [{ config: { centre: 'box' }, why: L('Центр рамки смещён для несимметричной детали.', 'Симметриялы емес бөлшек үшін жақтау орталығы ығысқан.', 'The box centre is off for an asymmetric part.') }],
          skill: 'data',
        }),
        numberQuiz('mean', L('Пиксели пятна по x: 10, 11, 12, 13, 14, 10, 10. Какой x центра масс?', 'Дақ пиксельдері x бойынша: 10, 11, 12, 13, 14, 10, 10. Масса орталығының x-і қандай?', 'Blob pixels in x: 10, 11, 12, 13, 14, 10, 10. What is the centre-of-mass x?'), 11.43, 0.02, undefined, L('80 / 7 ≈ 11,43, а центр рамки — 12.', '80 / 7 ≈ 11,43, ал жақтау орталығы — 12.', '80 / 7 ≈ 11.43, while the box centre is 12.'), 'data'),
        choice('centre-why', L('Зачем роботу точный центр детали?', 'Роботқа бөлшектің дәл орталығы не үшін керек?', 'Why does the robot need an accurate part centre?'), [
          L('По центру решают, пересекла ли деталь линию и куда бить толкателем', 'Орталық бойынша бөлшек сызықты қиып өтті ме және итергішпен қайда соғу керектігі шешіледі', 'The centre decides whether a part crossed the line and where to push'),
          L('Для красоты', 'Әдемілік үшін', 'For looks'),
          L('Чтобы узнать цвет', 'Түсін білу үшін', 'To know the colour'),
        ], 0, L('Ошибка центра — ошибка счёта на границе.', 'Орталық қатесі — шекарадағы санау қатесі.', 'A centre error is a counting error at the boundary.'), 'data'),
      ],
    },
    // 7
    {
      title: L('Разметка объектов', 'Нысандарды белгілеу', 'Labelling objects'),
      goal: L('Сопровождать две детали между кадрами, чтобы у каждой был один и тот же номер.', 'Әрқайсысында бір нөмір болатындай екі бөлшекті кадрлар арасында бақылау.', 'Track two parts between frames so each keeps the same number.'),
      summary: L('В каждом кадре пятна находятся заново, без имён. Чтобы знать, что это та же деталь, центр нового кадра связывают с ближайшим центром прошлого — если сдвиг не больше допустимого. Слишком малый допуск рвёт трек, деталь получает новый номер и пересечение теряется.', 'Әр кадрда дақтар атсыз қайтадан табылады. Бұл сол бөлшек екенін білу үшін жаңа кадр орталығын өткен кадрдың ең жақын орталығымен байланыстырады — егер жылжу рұқсат етілгеннен аспаса. Тым кіші рұқсат тректі үзеді, бөлшек жаңа нөмір алады және қиып өту жоғалады.', 'In each frame blobs are found anew, with no names. To know it is the same part, a centre in the new frame is linked to the nearest centre of the previous one — if the shift is within the allowed limit. Too small a limit breaks the track, the part gets a new number and the crossing is lost.'),
      minutes: 11,
      practice: 15,
      skills: ['data', 'machine-learning'],
      steps: [
        lab({
          id: 'tracking',
          title: L('Номер детали', 'Бөлшек нөмірі', 'The part number'),
          task: L('Лента везёт две детали по 12 пикселей за кадр. Подбери наибольший сдвиг так, чтобы треки не рвались и счёт был верным.', 'Таспа екі бөлшекті кадрына 12 пиксельден тасымалдайды. Тректер үзілмейтіндей және санау дұрыс болатындай ең үлкен жылжуды таңда.', 'The belt carries two parts 12 pixels per frame. Pick the largest shift so tracks do not break and the count is right.'),
          scene: vis({ frames: track(['A', [50, 62, 74, 86], 40], ['B', [44, 56, 68, 80], 90]) }),
          controls: [jumpRange],
          start: { maxJump: 5 },
          predict: { label: L('Сколько новых треков появится при допуске 5 пикселей?', '5 пиксель рұқсатында неше жаңа трек пайда болады?', 'How many new tracks will appear with a 5-pixel limit?'), unit: '', compare: 'newTracks' },
          checks: [metric('newTracks', { eq: 0, fail: L('Треки рвутся.', 'Тректер үзіледі.', 'Tracks break.') }), matchTruth('count', 'count')],
          hints: [
            L('Деталь сдвигается на 12 пикселей за кадр.', 'Бөлшек кадрына 12 пиксельге жылжиды.', 'A part shifts 12 pixels per frame.'),
            L('Допуск должен быть больше сдвига, но меньше расстояния между деталями.', 'Рұқсат жылжудан үлкен, бірақ бөлшектер арасындағы қашықтықтан кіші болуы керек.', 'The limit must exceed the shift but stay below the distance between parts.'),
            L('Наибольший сдвиг около 20 пикселей.', 'Ең үлкен жылжу шамамен 20 пиксель.', 'A largest shift of about 20 pixels.'),
          ],
          reference: { config: { maxJump: 20 } },
          wrong: { config: { maxJump: 5 }, why: L('Допуск меньше сдвига за кадр.', 'Рұқсат кадрдағы жылжудан кіші.', 'The limit is below the shift per frame.') },
          skill: 'machine-learning',
        }),
        numberQuiz('jump', L('Лента 0,3 м/с, камера 25 кадров/с, 1 пиксель = 2 мм. На сколько пикселей деталь сдвигается за кадр?', 'Таспа 0,3 м/с, камера 25 кадр/с, 1 пиксель = 2 мм. Бөлшек кадрына неше пиксельге жылжиды?', 'Belt 0.3 m/s, camera 25 frames/s, 1 pixel = 2 mm. How many pixels does a part move per frame?'), 6, 0.1, L('px', 'px', 'px'), L('0,3 / 25 = 0,012 м = 12 мм = 6 пикселей.', '0,3 / 25 = 0,012 м = 12 мм = 6 пиксель.', '0.3 / 25 = 0.012 m = 12 mm = 6 pixels.'), 'data'),
        choice('jump-big', L('Что будет, если наибольший сдвиг больше расстояния между деталями?', 'Ең үлкен жылжу бөлшектер арасындағы қашықтықтан үлкен болса не болады?', 'What happens if the largest shift exceeds the distance between parts?'), [
          L('Трек может перескочить на соседнюю деталь', 'Трек көрші бөлшекке секіруі мүмкін', 'A track may jump to the neighbouring part'),
          L('Ничего', 'Ештеңе', 'Nothing'),
          L('Кадр потемнеет', 'Кадр қараңғыланады', 'The frame darkens'),
        ], 0, L('Допуск ставят между сдвигом за кадр и расстоянием между деталями.', 'Рұқсатты кадрдағы жылжу мен бөлшектер арасындағы қашықтық арасына қояды.', 'The limit goes between the per-frame shift and the distance between parts.'), 'machine-learning'),
      ],
    },
    // 8
    {
      title: L('Класс кадра и положение', 'Кадр класы және орны', 'Frame class and position'),
      goal: L('Воспроизвести ошибку «один предмет посчитан на каждом кадре», найти момент расхождения, сменить способ счёта и проверить на новом варианте.', '«Бір зат әр кадрда саналды» қатесін қайталау, ауытқу сәтін табу, санау тәсілін ауыстыру және жаңа нұсқада тексеру.', 'Reproduce the mistake “one object counted on every frame”, find the divergence, change the counting method and check on a new variant.'),
      summary: L('Класс кадра отвечает «есть ли деталь», но не «где» — деталь B стоит всё время, и класс не меняется. Счёт «каждый кадр, где центр правее линии» засчитывает одну деталь на каждом кадре. Считать нужно событие: трек был левее линии и стал правее.', 'Кадр класы «бөлшек бар ма» деп жауап береді, бірақ «қайда» емес — B бөлшегі үнемі тұрады және класс өзгермейді. «Центр сызықтан оңда тұрған әр кадр» санауы бір бөлшекті әр кадрда есептейді. Оқиғаны санау керек: трек сызықтан солда болып, оңға өтті.', 'A frame class answers “is there a part”, not “where” — part B stands all the time and the class does not change. Counting “every frame where a centre is right of the line” counts one part on every frame. Count the event: a track was left of the line and became right.'),
      minutes: 12,
      practice: 16,
      skills: ['data', 'machine-learning'],
      steps: [
        lab({
          id: 'count-mode',
          mode: 'experiment',
          title: L('Один предмет — много раз', 'Бір зат — көп рет', 'One object — many times'),
          task: L('Контрольный опыт: A идёт по x = 65, 79, 82, 91, B стоит у 40, граница 80. Правильный счёт — 1. Найди кадр, где счёт расходится, смени способ и проверь второй вариант с двумя деталями.', 'Бақылау тәжірибесі: A x = 65, 79, 82, 91 бойынша жүреді, B 40-та тұр, шекара 80. Дұрыс санау — 1. Санау алшақтайтын кадрды тап, тәсілді ауыстыр және екі бөлшегі бар екінші нұсқаны тексер.', 'Control experiment: A goes along x = 65, 79, 82, 91, B stands at 40, the boundary is 80. The right count is 1. Find the frame where the count diverges, change the method and check the second variant with two parts.'),
          scene: vis({}),
          variants: [{ frames: CE }, { frames: track(['A', [60, 72, 84, 96]], ['C', [44, 56, 68, 86]]) }],
          variantLabels: [L('Контрольный опыт', 'Бақылау тәжірибесі', 'Control experiment'), L('Две детали', 'Екі бөлшек', 'Two parts')],
          controls: [countSel],
          start: { countMode: 'perFrame' },
          predict: { label: L('Что насчитает «каждый кадр» на контрольном опыте?', '«Әр кадр» бақылау тәжірибесінде нені санайды?', 'What will “every frame” count on the control experiment?'), unit: '', compare: 'count' },
          checks: [matchTruth('count', 'count', { fail: L('Счёт не совпадает с правдой.', 'Санау шындықпен сәйкес келмейді.', 'The count does not match the truth.') })],
          hints: [
            L('Расхождение начинается на 4-м кадре: A правее линии второй раз.', 'Ауытқу 4-кадрда басталады: A екінші рет сызықтан оңда.', 'The divergence starts at frame 4: A is right of the line a second time.'),
            L('Класс кадра не меняется, пока B в кадре.', 'B кадрда тұрғанда кадр класы өзгермейді.', 'The frame class does not change while B is in the frame.'),
            L('Выбери «пересечение линии треком».', '«Трекпен сызықты қиып өту»-ді таңда.', 'Choose “a track crossing the line”.'),
          ],
          reference: { config: { countMode: 'crossing' } },
          wrong: { config: { countMode: 'perFrame' }, why: L('Одна деталь засчитана на каждом кадре.', 'Бір бөлшек әр кадрда саналды.', 'One part was counted on every frame.') },
          wrongs: [{ config: { countMode: 'class' }, why: L('Класс кадра не видит второй детали.', 'Кадр класы екінші бөлшекті көрмейді.', 'The frame class does not see the second part.') }],
          alt: [{ config: { countMode: 'dir' } }],
          skill: 'machine-learning',
        }),
        choice('class-pos', L('Что нужно знать, чтобы посчитать пересечение линии?', 'Сызықты қиып өтуді санау үшін не білу керек?', 'What must be known to count a line crossing?'), [
          L('Положение одной и той же детали в двух соседних кадрах', 'Бір бөлшектің екі көрші кадрдағы орны', 'The position of the same part in two neighbouring frames'),
          L('Только есть ли деталь в кадре', 'Тек кадрда бөлшек бар ма', 'Only whether a part is in the frame'),
          L('Яркость кадра', 'Кадр жарықтығы', 'The frame brightness'),
        ], 0, L('Событие — это изменение положения, а не состояние кадра.', 'Оқиға — кадр күйі емес, орынның өзгеруі.', 'An event is a change of position, not the state of a frame.'), 'machine-learning'),
        numberQuiz('frames', L('Деталь была правее линии 4 кадра подряд. Сколько насчитает способ «каждый кадр»?', 'Бөлшек сызықтан оң жақта қатарынан 4 кадр болды. «Әр кадр» тәсілі неше санайды?', 'A part was right of the line for 4 frames in a row. How many will “every frame” count?'), 4, 0, undefined, L('Одна деталь — 4 засчитывания.', 'Бір бөлшек — 4 есептеу.', 'One part — 4 counts.'), 'machine-learning'),
      ],
    },
    // 9
    {
      title: L('Слияние соседних целей', 'Көрші нысандардың бірігуі', 'Merging neighbouring targets'),
      goal: L('Разделить пятно, в которое слились две соприкасающиеся детали.', 'Түйіскен екі бөлшек бірігіп кеткен дақты бөлу.', 'Split the blob into which two touching parts have merged.'),
      summary: L('Две детали вплотную дают одно пятно двойной площади и один центр между ними: счётчик видит одну деталь. Известная площадь одной детали подсказывает, сколько их в пятне. Это случай неопределённости: при неровных деталях деление по площади может ошибиться.', 'Жанасқан екі бөлшек екі есе ауданды бір дақ және олардың арасындағы бір орталық береді: санағыш бір бөлшекті көреді. Бір бөлшектің белгілі ауданы дақта олардың нешеу екенін айтады. Бұл белгісіздік жағдайы: біркелкі емес бөлшектерде аудан бойынша бөлу қателесуі мүмкін.', 'Two parts side by side give one blob of double area and one centre between them: the counter sees one part. The known area of one part tells how many are in the blob. This is a case of uncertainty: with uneven parts splitting by area may err.'),
      minutes: 11,
      practice: 15,
      skills: ['data', 'machine-learning'],
      steps: [
        lab({
          id: 'merge',
          title: L('Две детали вплотную', 'Жанасқан екі бөлшек', 'Two parts side by side'),
          task: L('Две детали едут вплотную и обе пересекают линию. Счётчик даёт 1. Исправь.', 'Екі бөлшек жанасып жүреді және екеуі де сызықты қиып өтеді. Санағыш 1 береді. Түзет.', 'Two parts ride side by side and both cross the line. The counter gives 1. Fix it.'),
          scene: vis({ frames: track(['A', [60, 72, 84, 96]], ['B', [49, 61, 73, 85]]) }),
          controls: [splitT, viewSel],
          start: { split: false, view: 'mask' },
          predict: { label: L('Сколько пятен в первом кадре?', 'Бірінші кадрда неше дақ бар?', 'How many blobs are in the first frame?'), unit: '', compare: 'blobs' },
          checks: [matchTruth('count', 'count', { fail: L('Две детали посчитаны как одна.', 'Екі бөлшек бір ретінде саналды.', 'Two parts were counted as one.') }), metric('blobsOk', { eq: true })],
          hints: [
            L('Площадь пятна — 242 пикселя, у одной детали 121.', 'Дақ ауданы — 242 пиксель, бір бөлшекте 121.', 'The blob area is 242 pixels; one part has 121.'),
            L('Пятно двойной площади — две детали.', 'Екі есе ауданды дақ — екі бөлшек.', 'A double-area blob is two parts.'),
            L('Включи «Делить пятна двойной площади».', '«Екі есе ауданды дақтарды бөлу»-ді қос.', 'Turn on “Split blobs of double area”.'),
          ],
          reference: { config: { split: true, view: 'mask' } },
          wrong: { config: { split: false, view: 'mask' }, why: L('Слившиеся детали дают одно пятно.', 'Біріккен бөлшектер бір дақ береді.', 'Merged parts give one blob.') },
          skill: 'machine-learning',
        }),
        numberQuiz('area-k', L('Площадь детали 121 пиксель, пятно — 365. Сколько деталей, скорее всего, в пятне?', 'Бөлшек ауданы 121 пиксель, дақ — 365. Дақта шамамен неше бөлшек бар?', 'A part has 121 pixels, the blob 365. How many parts are most likely in the blob?'), 3, 0, undefined, L('365 / 121 ≈ 3,02 → 3.', '365 / 121 ≈ 3,02 → 3.', '365 / 121 ≈ 3.02 → 3.'), 'data'),
        choice('uncertain', L('Когда деление по площади ненадёжно?', 'Аудан бойынша бөлу қашан сенімсіз?', 'When is splitting by area unreliable?'), [
          L('Когда детали разного размера или частично перекрыты', 'Бөлшектер әртүрлі өлшемде немесе ішінара жабылған кезде', 'When parts differ in size or partly overlap'),
          L('Никогда', 'Ешқашан', 'Never'),
          L('Когда свет ровный', 'Жарық біркелкі болғанда', 'When the light is even'),
        ], 0, L('Это случай неопределённости — его называют при защите.', 'Бұл белгісіздік жағдайы — оны қорғауда атайды.', 'This is a case of uncertainty — name it in the defence.'), 'machine-learning'),
      ],
    },
    // 10
    {
      title: L('Потеря объекта', 'Нысанның жоғалуы', 'Losing an object'),
      goal: L('Сохранить трек детали, которая пропала на один-два кадра из-за блика.', 'Жарқыл салдарынан бір-екі кадрға жоғалған бөлшек трегін сақтау.', 'Keep the track of a part that vanished for one or two frames because of glare.'),
      summary: L('Блик или рука над лентой — и деталь пропадает на кадр. Без памяти трек удаляется, а деталь возвращается уже справа от линии как новая — пересечение не засчитано. Память на несколько кадров сохраняет номер детали.', 'Жарқыл немесе таспа үстіндегі қол — бөлшек бір кадрға жоғалады. Жадсыз трек жойылады, ал бөлшек сызықтан оң жақта жаңа ретінде оралады — қиып өту есептелмейді. Бірнеше кадрлық жад бөлшек нөмірін сақтайды.', 'Glare or a hand over the belt — and the part vanishes for a frame. Without memory the track is deleted, and the part returns already right of the line as a new one — the crossing is not counted. Memory for a few frames keeps the part’s number.'),
      minutes: 11,
      practice: 15,
      skills: ['data', 'machine-learning'],
      steps: [
        lab({
          id: 'lost',
          title: L('Кадр без детали', 'Бөлшексіз кадр', 'A frame without the part'),
          task: L('Деталь A пропадает на кадр (во втором варианте — на два) прямо у линии. Настрой память трека так, чтобы счёт был верным в обоих вариантах.', 'A бөлшегі сызықтың жанында бір кадрға (екінші нұсқада — екіге) жоғалады. Санау екі нұсқада да дұрыс болатындай трек жадын бапта.', 'Part A vanishes for one frame (two in the second variant) right at the line. Set the track memory so the count is right in both variants.'),
          scene: vis({}),
          variants: [{ frames: LOST }, { frames: track(['A', [62, 74, null, null, 92]], ['B', [40, 40, 40, 40, 40]]) }],
          variantLabels: [L('Пропал на кадр', 'Бір кадрға жоғалды', 'Gone for a frame'), L('Пропал на два', 'Екі кадрға жоғалды', 'Gone for two')],
          controls: [memRange],
          start: { memory: 0 },
          predict: { label: L('Что насчитает счётчик без памяти?', 'Жадсыз санағыш нені санайды?', 'What will the counter give without memory?'), unit: '', compare: 'count' },
          checks: [matchTruth('count', 'count', { fail: L('Пересечение потеряно.', 'Қиып өту жоғалды.', 'The crossing is lost.') }), metric('newTracks', { eq: 0 })],
          hints: [
            L('После пропуска деталь появляется как новая — уже за линией.', 'Өткізуден кейін бөлшек жаңа ретінде — сызықтан кейін пайда болады.', 'After the gap the part appears as new — already past the line.'),
            L('Трек должен пережить пропавшие кадры.', 'Трек жоғалған кадрлардан аман өтуі керек.', 'The track must survive the missing frames.'),
            L('Память 2 кадра.', '2 кадрлық жад.', 'Memory of 2 frames.'),
          ],
          reference: { config: { memory: 2 } },
          wrong: { config: { memory: 0 }, why: L('Без памяти трек удалён.', 'Жадсыз трек жойылды.', 'Without memory the track is deleted.') },
          wrongs: [{ config: { memory: 1 }, why: L('Памяти в один кадр мало для пропуска в два.', 'Екі кадрлық өткізуге бір кадр жад аз.', 'One frame of memory is too little for a two-frame gap.') }],
          skill: 'machine-learning',
        }),
        choice('too-long', L('Чем опасна слишком длинная память трека?', 'Тым ұзақ трек жады несімен қауіпті?', 'What is the danger of too long a track memory?'), [
          L('Новая деталь рядом может «подхватить» чужой старый трек', 'Жанындағы жаңа бөлшек басқаның ескі трегін «іліп алуы» мүмкін', 'A new part nearby may “pick up” someone else’s old track'),
          L('Ничем', 'Ештеңемен', 'None'),
          L('Кадр станет медленнее', 'Кадр баяулайды', 'The frame gets slower'),
        ], 0, L('Ещё один случай неопределённости для защиты.', 'Қорғау үшін тағы бір белгісіздік жағдайы.', 'Another case of uncertainty for the defence.'), 'machine-learning'),
        numberQuiz('gap', L('Блик длится 120 мс, камера 25 кадров/с. На сколько кадров пропадёт деталь?', 'Жарқыл 120 мс созылады, камера 25 кадр/с. Бөлшек неше кадрға жоғалады?', 'Glare lasts 120 ms, the camera is 25 frames/s. For how many frames will the part vanish?'), 3, 0, undefined, L('Кадр 40 мс: 120 / 40 = 3 кадра — память нужна не меньше 3.', 'Кадр 40 мс: 120 / 40 = 3 кадр — жад кемінде 3 болуы керек.', 'A frame is 40 ms: 120 / 40 = 3 frames — memory must be at least 3.'), 'data'),
      ],
    },
    // 11
    {
      title: L('Задержка камеры', 'Камера кідірісі', 'Camera delay'),
      goal: L('Учесть задержку камеры, чтобы толкатель попадал по детали.', 'Итергіш бөлшекке тиетіндей камера кідірісін ескеру.', 'Account for the camera delay so the pusher hits the part.'),
      summary: L('Кадр приходит в программу с опозданием: пока он обрабатывается, деталь уже уехала. При задержке 2 кадра и скорости 6 пикселей за кадр деталь на 12 пикселей дальше, чем на снимке. Положение прогнозируют: x + скорость · задержка.', 'Кадр бағдарламаға кешігіп келеді: ол өңделіп жатқанда бөлшек кетіп қалады. 2 кадр кідіріс және кадрына 6 пиксель жылдамдықта бөлшек суреттегіден 12 пиксель алыс. Орынды болжайды: x + жылдамдық · кідіріс.', 'A frame reaches the program late: while it is being processed the part has moved on. With a 2-frame delay and a speed of 6 pixels per frame the part is 12 pixels further than in the picture. The position is predicted: x + speed · delay.'),
      minutes: 11,
      practice: 15,
      skills: ['data', 'control'],
      steps: [
        lab({
          id: 'delay',
          title: L('Толкатель мимо', 'Итергіш жаңылды', 'The pusher misses'),
          task: L('Толкатель на x = 120 срабатывает, когда деталь на снимке доходит до него, и промахивается. Учти задержку камеры (100 мс = 2 кадра) и проверь на медленной ленте.', 'x = 120-дағы итергіш суреттегі бөлшек оған жеткенде іске қосылады және жаңылады. Камера кідірісін (100 мс = 2 кадр) ескеріп, баяу таспада тексер.', 'The pusher at x = 120 fires when the part in the picture reaches it and misses. Account for the camera delay (100 ms = 2 frames) and check on a slow belt.'),
          scene: vis({ mode: 'pusher', latency: 2, pusherX: 120 }),
          variants: [
            { speed: 6, frames: track(['A', [60, 66, 72, 78, 84, 90, 96, 102, 108, 114, 120, 126]]) },
            { speed: 4, frames: track(['A', [80, 84, 88, 92, 96, 100, 104, 108, 112, 116, 120, 124]]) },
          ],
          variantLabels: [L('6 пикселей за кадр', 'Кадрына 6 пиксель', '6 pixels per frame'), L('4 пикселя за кадр', 'Кадрына 4 пиксель', '4 pixels per frame')],
          controls: [toggle('compensate', L('Прогнозировать положение', 'Орынды болжау', 'Predict the position')), range('latEst', L('Задержка камеры', 'Камера кідірісі', 'Camera delay'), 0, 4, 1)],
          start: { compensate: false, latEst: 0 },
          predict: { label: L('На сколько пикселей промахнётся толкатель без прогноза?', 'Итергіш болжамсыз неше пиксельге жаңылады?', 'By how many pixels will the pusher miss without a prediction?'), unit: 'px', compare: 'maxMiss' },
          checks: [matchTruth('hits', 'parts', { fail: L('Толкатель промахнулся.', 'Итергіш жаңылды.', 'The pusher missed.') })],
          hints: [
            L('Деталь на 2 кадра дальше, чем на снимке.', 'Бөлшек суреттегіден 2 кадр алыс.', 'The part is 2 frames further than in the picture.'),
            L('Включи прогноз и задай задержку в кадрах.', 'Болжамды қосып, кідірісті кадрмен бер.', 'Turn on the prediction and set the delay in frames.'),
            L('Задержка 2 кадра.', 'Кідіріс 2 кадр.', 'A delay of 2 frames.'),
          ],
          reference: { config: { compensate: true, latEst: 2 } },
          wrong: { config: { compensate: false, latEst: 0 }, why: L('Задержка не учтена.', 'Кідіріс ескерілмеген.', 'The delay is not accounted for.') },
          wrongs: [{ config: { compensate: true, latEst: 1 }, why: L('Задержка занижена.', 'Кідіріс төмендетілген.', 'The delay is underestimated.') }],
          skill: 'control',
        }),
        numberQuiz('lag', L('Лента 0,3 м/с, задержка камеры 100 мс. На сколько миллиметров деталь уедет?', 'Таспа 0,3 м/с, камера кідірісі 100 мс. Бөлшек неше миллиметрге кетеді?', 'Belt 0.3 m/s, camera delay 100 ms. How many millimetres will the part move?'), 30, 0.5, L('мм', 'мм', 'mm'), L('0,3 · 0,1 = 0,03 м = 30 мм.', '0,3 · 0,1 = 0,03 м = 30 мм.', '0.3 · 0.1 = 0.03 m = 30 mm.'), 'data'),
        choice('predict-pos', L('Как найти, где деталь сейчас, если кадр опоздал на 2 кадра?', 'Кадр 2 кадрға кешіксе, бөлшектің қазір қайда екенін қалай табуға болады?', 'How to find where the part is now if the frame is 2 frames late?'), [
          L('x на снимке + скорость за кадр · 2', 'Суреттегі x + кадрдағы жылдамдық · 2', 'x in the picture + speed per frame · 2'),
          L('x на снимке', 'Суреттегі x', 'x in the picture'),
          L('x на снимке − скорость · 2', 'Суреттегі x − жылдамдық · 2', 'x in the picture − speed · 2'),
        ], 0, L('Лента едет вперёд, пока кадр в пути.', 'Кадр жолда болғанда таспа алға жүреді.', 'The belt moves on while the frame is in transit.'), 'control'),
      ],
    },
    // 12
    {
      title: L('Проект «Счётчик деталей на ленте»', '«Таспадағы бөлшектер санағышы» жобасы', 'Project “Parts counter on the belt”'),
      goal: L('Посчитать пересечения линии центрами деталей ровно один раз на трёх сценариях и назвать два случая неопределённости.', 'Үш сценарийде бөлшек орталықтарының сызықты қиып өтуін дәл бір рет санау және екі белгісіздік жағдайын атау.', 'Count line crossings by part centres exactly once on three scenarios and name two cases of uncertainty.'),
      summary: L('Счётчик деталей — цепочка: маска → пятна → центры → треки → событие пересечения. Каждое звено ломается в своём сценарии: деталь едет назад, пропадает на кадр, рядом стоит другая. Защита — числа по трём сценариям и честные границы метода.', 'Бөлшектер санағышы — тізбек: маска → дақтар → орталықтар → тректер → қиып өту оқиғасы. Әр буын өз сценарийінде бұзылады: бөлшек артқа жүреді, бір кадрға жоғалады, жанында басқасы тұрады. Қорғау — үш сценарий бойынша сандар және әдістің адал шекаралары.', 'A parts counter is a chain: mask → blobs → centres → tracks → a crossing event. Each link breaks in its own scenario: a part moves back, vanishes for a frame, another stands nearby. The defence is the numbers for three scenarios and the honest limits of the method.'),
      minutes: 15,
      practice: 35,
      skills: ['data', 'machine-learning'],
      steps: [
        theory('brief', L('Сценарии', 'Сценарийлер', 'Scenarios'), L(
          `${PIX.ru}\n\n**Сценарии:** 1 — контрольный опыт: A по x = 65, 79, 82, 91, B у 40, граница 80, правильный счёт 1; 2 — A проходит линию, откатывается назад и снова проходит (счёт 1); 3 — A пропадает на кадр у самой линии (счёт 1).`,
          `${PIX.kk}\n\n**Сценарийлер:** 1 — бақылау тәжірибесі: A x = 65, 79, 82, 91 бойынша, B 40-та, шекара 80, дұрыс санау 1; 2 — A сызықтан өтіп, артқа шегініп, қайта өтеді (санау 1); 3 — A сызықтың дәл жанында бір кадрға жоғалады (санау 1).`,
          `${PIX.en}\n\n**Scenarios:** 1 — the control experiment: A along x = 65, 79, 82, 91, B at 40, boundary 80, the right count is 1; 2 — A crosses the line, rolls back and crosses again (count 1); 3 — A vanishes for a frame right at the line (count 1).`,
        )),
        choice('net', L('A пересекла линию вперёд, назад и снова вперёд. Сколько деталей прошло?', 'A сызықты алға, артқа және қайта алға қиып өтті. Неше бөлшек өтті?', 'A crossed the line forward, back and forward again. How many parts passed?'), [
          L('Одна: +1 − 1 + 1', 'Біреу: +1 − 1 + 1', 'One: +1 − 1 + 1'),
          L('Три', 'Үшеу', 'Three'),
          L('Две', 'Екеу', 'Two'),
        ], 0, L('Направление пересечения важно: обратный ход вычитается.', 'Қиып өту бағыты маңызды: кері жүріс шегеріледі.', 'The crossing direction matters: the backward move is subtracted.'), 'machine-learning'),
        lab({
          id: 'project',
          mode: 'project',
          title: L('Счётчик деталей', 'Бөлшектер санағышы', 'Parts counter'),
          task: L('Стартовый счётчик считает каждый кадр и не помнит пропавшие детали. Пройди три сценария, найди расхождения и защити решение числами.', 'Бастапқы санағыш әр кадрды санайды және жоғалған бөлшектерді есте сақтамайды. Үш сценарийден өтіп, ауытқуларды тап және шешімді сандармен қорға.', 'The starting counter counts every frame and does not remember vanished parts. Go through the three scenarios, find the divergences and defend the solution with numbers.'),
          scene: vis({}),
          variants: [{ frames: CE }, { frames: BACK }, { frames: LOST }],
          variantLabels: [L('Контрольный опыт', 'Бақылау тәжірибесі', 'Control experiment'), L('Назад и снова', 'Артқа және қайта', 'Back and again'), L('Пропал на кадр', 'Бір кадрға жоғалды', 'Gone for a frame')],
          controls: [countSel, memRange, jumpRange],
          start: { countMode: 'perFrame', memory: 0, maxJump: 30 },
          checks: [matchTruth('count', 'count'), metric('newTracks', { eq: 0 }), explainCheck(25)],
          explain: {
            prompt: L('Защита: какой способ счёта и какую память трека вы выбрали, какие числа получились в трёх сценариях и какие два случая неопределённости остаются?', 'Қорғау: қандай санау тәсілін және трек жадын таңдадыңыз, үш сценарийде қандай сандар шықты және қандай екі белгісіздік жағдайы қалады?', 'Defence: which counting method and track memory did you choose, what numbers came out in the three scenarios and which two cases of uncertainty remain?'),
            rubric: [
              L('Назван способ счёта с направлением', 'Бағыты бар санау тәсілі аталды', 'The counting method with direction is named'),
              L('Объяснена память трека', 'Трек жады түсіндірілді', 'Track memory is explained'),
              L('Приведены числа трёх сценариев', 'Үш сценарийдің сандары келтірілді', 'Numbers for the three scenarios are given'),
              L('Названы два случая неопределённости', 'Екі белгісіздік жағдайы аталды', 'Two cases of uncertainty are named'),
            ],
          },
          hints: [
            L('Контрольный опыт: «каждый кадр» даёт 2.', 'Бақылау тәжірибесі: «әр кадр» 2 береді.', 'Control experiment: “every frame” gives 2.'),
            L('Назад и снова: без направления получится 2.', 'Артқа және қайта: бағытсыз 2 шығады.', 'Back and again: without direction you get 2.'),
            L('Пропал на кадр: нужна память хотя бы в 1 кадр.', 'Бір кадрға жоғалды: кемінде 1 кадрлық жад керек.', 'Gone for a frame: memory of at least 1 frame is needed.'),
          ],
          reference: { config: { countMode: 'dir', memory: 1, maxJump: 30 }, explain: 'Считаю пересечение треком с учётом направления: вперёд плюс один, назад минус один. Память трека один кадр. Во всех трёх сценариях счёт 1, как в правде. Неопределённость остаётся, когда две детали сливаются в одно пятно и когда пропавшую деталь подхватывает соседний трек.' },
          wrong: { config: { countMode: 'perFrame', memory: 0, maxJump: 30 }, why: L('Счёт по каждому кадру без памяти.', 'Жадсыз әр кадр бойынша санау.', 'Counting every frame without memory.'), explain: 'Считаю каждый кадр, где центр детали правее линии, так деталь точно не пропадёт и счётчик всегда покажет большое число.' },
          wrongs: [{ config: { countMode: 'crossing', memory: 1, maxJump: 30 }, why: L('Без направления обратный ход даёт лишнее пересечение.', 'Бағытсыз кері жүріс артық қиып өту береді.', 'Without direction the backward move gives an extra crossing.'), explain: 'Считаю пересечение линии треком и помню пропавшую деталь один кадр, поэтому каждая деталь засчитывается один раз в любом сценарии.' }],
          skill: 'machine-learning',
        }),
      ],
    },
  ],
}
