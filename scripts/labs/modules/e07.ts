/** E07 "Tasks and queues" — the rtos scene (a teaching scheduler: sampling task, SD writer, slow screen, a queue between them). */

import { L, type L3, type ModuleSrc, answerIs, choice, explainCheck, lab, metric, numAnswer, numberQuiz, range, select, theory } from '../lib'

const sc = (extra: Record<string, unknown> = {}) => ({ kind: 'rtos', ...extra })

const archSel = select('arch', L('Устройство программы', 'Бағдарлама құрылымы', 'Program structure'), [
  { value: 'loop', label: L('всё в loop()', 'бәрі loop()-та', 'everything in loop()') },
  { value: 'tasks', label: L('три задачи и очередь', 'үш тапсырма және кезек', 'three tasks and a queue') },
])
const waitSel = select('wait', L('Как задача ждёт следующего отсчёта', 'Тапсырма келесі есепті қалай күтеді', 'How the task waits for the next sample'), [
  { value: 'spin', label: L('крутится в цикле, проверяя millis()', 'millis()-ті тексеріп, циклде айналады', 'spins in a loop checking millis()') },
  { value: 'delay', label: L('vTaskDelay(10) после работы', 'жұмыстан кейін vTaskDelay(10)', 'vTaskDelay(10) after the work') },
  { value: 'until', label: L('vTaskDelayUntil(&last, 10)', 'vTaskDelayUntil(&last, 10)', 'vTaskDelayUntil(&last, 10)') },
])
const lenRange = range('queueLen', L('Длина очереди', 'Кезек ұзындығы', 'Queue length'), 1, 24, 1, '')
const batchSel = select('batch', L('Сколько записей берёт потребитель за раз', 'Тұтынушы бір ретте неше жазба алады', 'Items the consumer takes per wake'), [
  { value: '1', label: L('одну', 'біреу', 'one') },
  { value: '2', label: L('две', 'екеу', 'two') },
  { value: '0', label: L('все, что есть', 'барлығын', 'all there are') },
])
const fullSel = select('onFull', L('Очередь полна', 'Кезек толы', 'Queue full'), [
  { value: 'wait', label: L('ждать места (portMAX_DELAY)', 'орын күту (portMAX_DELAY)', 'wait for space (portMAX_DELAY)') },
  { value: 'drop', label: L('не ждать, считать потерю (таймаут 0)', 'күтпеу, жоғалтуды санау (таймаут 0)', 'do not wait, count the loss (timeout 0)') },
])
const busSel = select('bus', L('Шина SPI (SD и экран)', 'SPI шинасы (SD және экран)', 'SPI bus (SD and screen)'), [
  { value: 'none', label: L('каждый пишет, когда хочет', 'әркім қалаған кезде жазады', 'each writes when it likes') },
  { value: 'mutex', label: L('через мьютекс', 'мьютекс арқылы', 'through a mutex') },
])
const recvSel = select('recv', L('Как потребитель ждёт данных', 'Тұтынушы деректерді қалай күтеді', 'How the consumer waits for data'), [
  { value: 'poll', label: L('проверяет очередь без ожидания (таймаут 0) в цикле', 'кезекті циклде күтусіз тексереді (таймаут 0)', 'checks the queue without waiting (timeout 0) in a loop') },
  { value: 'block', label: L('спит до своего срока', 'өз мерзіміне дейін ұйықтайды', 'sleeps until its time') },
])
const prioS = range('prioS', L('Приоритет задачи отсчётов', 'Есеп тапсырмасының басымдығы', 'Sampling task priority'), 1, 3, 1, '')

const ALL = { arch: 'tasks', wait: 'until', prioS: 3, queueLen: 12, batch: '0', onFull: 'drop', bus: 'mutex', recv: 'block' }

const BENCH: L3 = L(
  'Регистратор на ESP32: задача отсчётов читает датчик каждые 10 мс и кладёт отсчёт в очередь; потребитель раз в 40 мс забирает отсчёты и пишет на SD-карту (1 мс на запись); экран раз в 100 мс перерисовывается 35 мс. SD и экран делят одну шину SPI. Учебный планировщик: одно ядро, такт 1 мс, работает готовая задача с наибольшим приоритетом, равные — по очереди, переключение бесплатно. Счёт ведётся на полуоткрытом отрезке [0; 1000) мс.',
  'ESP32-дегі тіркегіш: есеп тапсырмасы датчикті 10 мс сайын оқып, есепті кезекке салады; тұтынушы 40 мс сайын есептерді алып, SD картаға жазады (жазуға 1 мс); экран 100 мс сайын 35 мс қайта сызылады. SD мен экран бір SPI шинасын бөліседі. Оқу жоспарлағышы: бір ядро, такт 1 мс, ең жоғары басымдықты дайын тапсырма жұмыс істейді, теңдері — кезекпен, ауысу тегін. Есеп [0; 1000) мс жартылай ашық кесіндісінде жүргізіледі.',
  'A logger on an ESP32: the sampling task reads the sensor every 10 ms and puts the sample into a queue; the consumer takes samples every 40 ms and writes them to an SD card (1 ms per write); the screen redraws every 100 ms for 35 ms. SD and screen share one SPI bus. The teaching scheduler: one core, a 1 ms tick, the ready task with the highest priority runs, equals take turns, switching is free. Counting is on the half-open interval [0; 1000) ms.',
)

const CODE: L3 = L(
  '```\nvoid sampler(void *) {\n  TickType_t last = xTaskGetTickCount();\n  for (;;) {\n    Sample s = { millis(), analogRead(SENSOR) };\n    if (xQueueSend(q, &s, 0) != pdTRUE) dropped++;\n    vTaskDelayUntil(&last, pdMS_TO_TICKS(10));\n  }\n}\n```\nТак выглядит задача отсчётов. В лаборатории ты меняешь её настройки переключателями: способ ожидания, приоритет, длину очереди, поведение при полной очереди.',
  '```\nvoid sampler(void *) {\n  TickType_t last = xTaskGetTickCount();\n  for (;;) {\n    Sample s = { millis(), analogRead(SENSOR) };\n    if (xQueueSend(q, &s, 0) != pdTRUE) dropped++;\n    vTaskDelayUntil(&last, pdMS_TO_TICKS(10));\n  }\n}\n```\nЕсеп тапсырмасы осылай көрінеді. Зертханада оның баптауларын ауыстырғыштармен өзгертесің: күту тәсілі, басымдық, кезек ұзындығы, кезек толғандағы әрекет.',
  '```\nvoid sampler(void *) {\n  TickType_t last = xTaskGetTickCount();\n  for (;;) {\n    Sample s = { millis(), analogRead(SENSOR) };\n    if (xQueueSend(q, &s, 0) != pdTRUE) dropped++;\n    vTaskDelayUntil(&last, pdMS_TO_TICKS(10));\n  }\n}\n```\nThis is the sampling task. In the lab you change its settings with switches: the way it waits, its priority, the queue length, what to do when the queue is full.',
)

export const E07: ModuleSrc = {
  code: 'E07',
  family: 'esp32',
  track: 'esp-lab-e07',
  icon: 'Timer',
  color: 'var(--blk-control)',
  title: L('Задачи и очереди', 'Тапсырмалар және кезектер', 'Tasks and queues'),
  description: L(
    'Регистратор реального времени на задачах FreeRTOS: время итерации, периодическая задача, готовность и ожидание, очередь измерений, производитель и потребитель, медленный экран, полная очередь, общий ресурс, приоритет, голодание и контроль задержки.',
    'FreeRTOS тапсырмаларындағы нақты уақыт тіркегіші: итерация уақыты, периодты тапсырма, дайындық пен күту, өлшеулер кезегі, өндіруші мен тұтынушы, баяу экран, толы кезек, ортақ ресурс, басымдық, аштық және кідірісті бақылау.',
    'A real-time logger on FreeRTOS tasks: iteration time, a periodic task, ready and waiting, a measurement queue, producer and consumer, a slow screen, a full queue, a shared resource, priority, starvation and latency control.',
  ),
  prerequisites: [],
  after: ['esp-lab-e04'],
  route: L('ESP32: связь и сеть', 'ESP32: байланыс және желі', 'ESP32: links and networks'),
  units: [L('Наблюдаем и строим модель', 'Бақылаймыз және модель құрамыз', 'Observe and model'), L('Собираем и программируем', 'Жинаймыз және бағдарламалаймыз', 'Build and program'), L('Испытываем и защищаем проект', 'Сынаймыз және жобаны қорғаймыз', 'Test and defend the project')],
  sim: 'rtos: учебный планировщик на одном ядре с тактом 1 мс — задача отсчётов (10 мс, 1 мс работы), потребитель на SD (раз в 40 мс, 1 мс на запись), экран (раз в 100 мс, 35 мс), общая шина SPI с мьютексом или без, приоритеты, очередь заданной длины, ожидание места или потеря, зависание SD; дорожки задач и глубина очереди во времени; счёт на [0; 1000) мс: отсчёты = обработано + потеряно + осталось',
  project: { pass: 'За 1 с ровно 100 отсчётов, наибольший промежуток 10 мс, отсчёты = обработано + потеряно + осталось, шина без конфликтов, экран обновляется — при экране 35 и 60 мс', catch: 'Всё в loop(): средняя частота выглядит терпимо, а промежуток выборки достигает почти 50 мс' },
  lessons: [
    // 1
    {
      title: L('Время одной итерации', 'Бір итерация уақыты', 'The time of one iteration'),
      goal: L('Измерить наибольший промежуток между отсчётами, когда всё делается в loop().', 'Бәрі loop()-та жасалғанда есептер арасындағы ең үлкен аралықты өлшеу.', 'Measure the longest gap between samples when everything happens in loop().'),
      summary: L('В loop() датчик, запись и экран идут друг за другом. Обычная итерация — 1 мс отсчёта и 10 мс delay(), но раз в 100 мс в неё попадает перерисовка на 35 мс. Промежуток между отсчётами в этот момент почти 50 мс, хотя «обычно» он 11 мс.', 'loop()-та датчик, жазу және экран бірінен соң бірі жүреді. Қалыпты итерация — 1 мс есеп және 10 мс delay(), бірақ 100 мс сайын оған 35 мс қайта сызу түседі. Осы сәтте есептер арасындағы аралық шамамен 50 мс, ал «әдетте» ол 11 мс.', 'In loop() the sensor, the write and the screen run one after another. A normal iteration is 1 ms of sampling and 10 ms of delay(), but every 100 ms a 35 ms redraw lands in it. The gap between samples then is almost 50 ms, though “usually” it is 11 ms.'),
      minutes: 10,
      practice: 16,
      skills: ['microcontrollers', 'data'],
      steps: [
        theory('bench', L('Регистратор', 'Тіркегіш', 'The logger'), BENCH),
        lab({
          id: 'iter',
          mode: 'explore',
          title: L('Самая длинная итерация', 'Ең ұзын итерация', 'The longest iteration'),
          task: L('Запусти регистратор, где всё в loop(). Посмотри на дорожку и запиши наибольший промежуток между отсчётами.', 'Бәрі loop()-та тұрған тіркегішті іске қос. Жолға қарап, есептер арасындағы ең үлкен аралықты жаз.', 'Run the logger with everything in loop(). Look at the lane and write down the longest gap between samples.'),
          scene: sc({ arch: 'loop' }),
          answers: [numAnswer('gap', L('Наибольший промежуток', 'Ең үлкен аралық', 'Longest gap'), 'ms')],
          predict: { label: L('Наибольший промежуток между отсчётами, мс', 'Есептер арасындағы ең үлкен аралық, мс', 'Longest gap between samples, ms'), unit: 'ms', compare: 'maxGap' },
          checks: [answerIs('gap', 'maxGap', { tol: 1 })],
          hints: [
            L('Найди место, где на дорожке длинная перерисовка.', 'Жолда ұзын қайта сызу тұрған жерді тап.', 'Find where a long redraw sits on the lane.'),
            L('Отсчёт + экран + delay().', 'Есеп + экран + delay().', 'Sample + screen + delay().'),
            L('Около 47 мс.', 'Шамамен 47 мс.', 'About 47 ms.'),
          ],
          reference: { config: {}, answers: { gap: 47 } },
          wrong: { config: {}, answers: { gap: 11 }, why: L('Это обычная итерация, не самая длинная.', 'Бұл қалыпты итерация, ең ұзыны емес.', 'That is a normal iteration, not the longest.') },
          skill: 'data',
        }),
        numberQuiz('normal', L('Отсчёт 1 мс и delay(10). Сколько мс длится обычная итерация?', 'Есеп 1 мс және delay(10). Қалыпты итерация неше мс?', 'A 1 ms sample and delay(10). How many ms is a normal iteration?'), 11, 0, L('мс', 'мс', 'ms'), L('1 + 10 = 11 мс — уже не 10.', '1 + 10 = 11 мс — енді 10 емес.', '1 + 10 = 11 ms — already not 10.'), 'microcontrollers'),
      ],
    },
    // 2
    {
      title: L('Периодическая задача', 'Периодты тапсырма', 'A periodic task'),
      goal: L('Получить ровно 100 отсчётов за секунду, даже если отсчёт занимает 2 мс.', 'Есеп 2 мс алса да, секундына дәл 100 есеп алу.', 'Get exactly 100 samples a second even if a sample takes 2 ms.'),
      summary: L('vTaskDelay(10) после работы ждёт 10 мс от конца работы: период становится 12 мс, и за секунду выходит 84 отсчёта. vTaskDelayUntil(&last, 10) отмеряет 10 мс от прошлого пробуждения — сетка не плывёт, сколько бы ни длилась работа (если меньше периода).', 'Жұмыстан кейінгі vTaskDelay(10) жұмыс аяқталғаннан бастап 10 мс күтеді: период 12 мс болады, және секундына 84 есеп шығады. vTaskDelayUntil(&last, 10) 10 мс-ты өткен оянудан бастап өлшейді — жұмыс қанша созылса да (периодтан аз болса), тор жылжымайды.', 'vTaskDelay(10) after the work waits 10 ms from the end of the work: the period becomes 12 ms and a second gives 84 samples. vTaskDelayUntil(&last, 10) measures 10 ms from the previous wake — the grid does not drift however long the work takes (if shorter than the period).'),
      minutes: 10,
      practice: 16,
      skills: ['microcontrollers'],
      steps: [
        theory('code', L('Задача в коде', 'Коддағы тапсырма', 'The task in code'), CODE),
        lab({
          id: 'period',
          title: L('Плывущий период', 'Жылжымалы период', 'A drifting period'),
          task: L('Отсчёт теперь занимает 2 мс, и за секунду выходит меньше 100 отсчётов. Выбери способ ожидания, при котором сетка не плывёт.', 'Есеп енді 2 мс алады, және секундына 100-ден аз есеп шығады. Тор жылжымайтын күту тәсілін таңда.', 'A sample now takes 2 ms and a second gives fewer than 100 samples. Choose the waiting method that keeps the grid.'),
          scene: sc({ sampleWork: 2 }),
          controls: [waitSel],
          start: { wait: 'delay' },
          predict: { label: L('Сколько отсчётов за секунду?', 'Секундына неше есеп?', 'How many samples in a second?'), unit: '', compare: 'samples' },
          checks: [metric('samples', { min: 100 }), metric('screenUpdates', { min: 9, fail: L('Экран не обновляется.', 'Экран жаңармайды.', 'The screen does not update.') })],
          hints: [
            L('vTaskDelay считает от конца работы.', 'vTaskDelay жұмыс соңынан санайды.', 'vTaskDelay counts from the end of the work.'),
            L('Нужно ждать до точки сетки.', 'Тор нүктесіне дейін күту керек.', 'You need to wait until the grid point.'),
            L('vTaskDelayUntil.', 'vTaskDelayUntil.', 'vTaskDelayUntil.'),
          ],
          reference: { config: { wait: 'until' } },
          wrong: { config: { wait: 'delay' }, why: L('Период плывёт.', 'Период жылжиды.', 'The period drifts.') },
          wrongs: [{ config: { wait: 'spin' }, why: L('Задача съедает процессор.', 'Тапсырма процессорды жейді.', 'The task eats the CPU.') }],
          skill: 'microcontrollers',
        }),
        numberQuiz('n84', L('Период 12 мс. Сколько отсчётов попадёт в [0; 1000) мс?', 'Период 12 мс. [0; 1000) мс-қа неше есеп түседі?', 'A 12 ms period. How many samples fall into [0; 1000) ms?'), 84, 0, undefined, L('0, 12, …, 996 — это 84 отсчёта.', '0, 12, …, 996 — бұл 84 есеп.', '0, 12, …, 996 — that is 84 samples.'), 'data'),
      ],
    },
    // 3
    {
      title: L('Готовность и ожидание', 'Дайындық пен күту', 'Ready and waiting'),
      goal: L('Отдать процессор другим задачам, пока задача отсчётов ждёт.', 'Есеп тапсырмасы күтіп тұрғанда процессорды басқа тапсырмаларға беру.', 'Give the CPU to other tasks while the sampling task waits.'),
      summary: L('Задача бывает готова (хочет работать) или ждёт (спит до события). Если ждать в цикле, проверяя millis(), задача всё время готова: процессор занят на 100 %, а задачи ниже по приоритету — запись и экран — не получают ни такта. Спящая задача не занимает процессор.', 'Тапсырма дайын (жұмыс істегісі келеді) немесе күтуде (оқиғаға дейін ұйықтайды) болады. millis()-ті тексеріп циклде күтсе, тапсырма үнемі дайын: процессор 100 % бос емес, ал басымдығы төмен тапсырмалар — жазу мен экран — бір такт та алмайды. Ұйықтаған тапсырма процессорды алмайды.', 'A task is ready (wants to run) or waiting (sleeps until an event). Waiting in a loop that checks millis() keeps the task ready all the time: the CPU is 100 % busy and lower-priority tasks — the writer and the screen — get no tick at all. A sleeping task takes no CPU.'),
      minutes: 10,
      practice: 16,
      skills: ['microcontrollers'],
      steps: [
        lab({
          id: 'ready',
          title: L('Вечно готовая задача', 'Мәңгі дайын тапсырма', 'A forever-ready task'),
          task: L('Задача отсчётов ждёт в цикле, и SD с экраном стоят. Выбери ожидание, при котором задача спит.', 'Есеп тапсырмасы циклде күтеді, және SD пен экран тұр. Тапсырма ұйықтайтын күтуді таңда.', 'The sampling task waits in a loop and the SD and screen stand still. Choose a wait in which the task sleeps.'),
          scene: sc(),
          controls: [waitSel],
          start: { wait: 'spin' },
          predict: { label: L('Загрузка процессора, %', 'Процессор жүктемесі, %', 'CPU load, %'), unit: 'pct', compare: 'cpu' },
          checks: [metric('cpu', { max: 80 }), metric('processed', { min: 90 }), metric('screenUpdates', { min: 9 })],
          hints: [
            L('Посмотри на дорожки записи и экрана.', 'Жазу мен экран жолдарына қара.', 'Look at the writer and screen lanes.'),
            L('Задача отсчётов не отдаёт процессор.', 'Есеп тапсырмасы процессорды бермейді.', 'The sampling task does not give up the CPU.'),
            L('vTaskDelayUntil.', 'vTaskDelayUntil.', 'vTaskDelayUntil.'),
          ],
          reference: { config: { wait: 'until' } },
          wrong: { config: { wait: 'spin' }, why: L('Ожидание в цикле.', 'Циклдегі күту.', 'Waiting in a loop.') },
          skill: 'microcontrollers',
        }),
        choice('state', L('В каком состоянии задача отсчётов между отсчётами после исправления?', 'Түзетуден кейін есеп тапсырмасы есептер арасында қандай күйде?', 'What state is the sampling task in between samples after the fix?'), [
          L('Ждёт (заблокирована до срока)', 'Күтуде (мерзімге дейін бұғатталған)', 'Waiting (blocked until its time)'),
          L('Готова', 'Дайын', 'Ready'),
          L('Удалена', 'Жойылған', 'Deleted'),
        ], 0, L('Ждущую задачу планировщик не запускает.', 'Күтудегі тапсырманы жоспарлағыш іске қоспайды.', 'The scheduler does not run a waiting task.'), 'microcontrollers'),
        numberQuiz('load', L('Отсчёт 1 мс каждые 10 мс. Какую долю процессора, %, занимает задача отсчётов?', 'Есеп 10 мс сайын 1 мс. Есеп тапсырмасы процессордың қанша үлесін, %, алады?', 'A 1 ms sample every 10 ms. What share of the CPU, %, does the sampling task take?'), 10, 0, L('%', '%', '%'), L('1 / 10 = 10 %.', '1 / 10 = 10 %.', '1 / 10 = 10 %.'), 'data'),
      ],
    },
    // 4
    {
      title: L('Очередь измерений', 'Өлшеулер кезегі', 'The measurement queue'),
      goal: L('Подобрать длину очереди, при которой между приходами потребителя ничего не теряется.', 'Тұтынушы келулері арасында ештеңе жоғалмайтын кезек ұзындығын таңдау.', 'Choose a queue length at which nothing is lost between the consumer’s visits.'),
      summary: L('Очередь — буфер между задачами: отсчёты копятся, пока потребитель спит. За 40 мс приходит 4 отсчёта, но потребитель иногда опаздывает — ждёт шину, пока рисует экран. Очередь на 2 места переполняется, и отсчёты теряются. Длину выбирают с запасом на худший случай.', 'Кезек — тапсырмалар арасындағы буфер: тұтынушы ұйықтап жатқанда есептер жиналады. 40 мс ішінде 4 есеп келеді, бірақ тұтынушы кейде кешігеді — экран сызып жатқанда шинаны күтеді. 2 орындық кезек толып, есептер жоғалады. Ұзындықты ең нашар жағдайға қормен таңдайды.', 'A queue is a buffer between tasks: samples pile up while the consumer sleeps. 4 samples arrive in 40 ms, but the consumer is sometimes late — it waits for the bus while the screen draws. A 2-place queue overflows and samples are lost. Choose the length with a margin for the worst case.'),
      minutes: 10,
      practice: 16,
      skills: ['data', 'microcontrollers'],
      steps: [
        lab({
          id: 'queue',
          title: L('Тесная очередь', 'Тар кезек', 'A tight queue'),
          task: L('Очередь на 2 места теряет половину отсчётов. Подбери длину, при которой потерь нет.', '2 орындық кезек есептердің жартысын жоғалтады. Жоғалту болмайтын ұзындықты таңда.', 'A 2-place queue loses half the samples. Choose a length with no losses.'),
          scene: sc(),
          controls: [lenRange],
          start: { queueLen: 2 },
          predict: { label: L('Сколько отсчётов потеряется?', 'Неше есеп жоғалады?', 'How many samples will be lost?'), unit: '', compare: 'dropped' },
          checks: [metric('dropped', { eq: 0 }), metric('accountOk', { eq: true })],
          hints: [
            L('Глубина очереди на графике — сколько ждёт записи.', 'Графиктегі кезек тереңдігі — жазуды қаншасы күтеді.', 'The queue depth on the chart is how many wait to be written.'),
            L('4 отсчёта за 40 мс плюс опоздание.', '40 мс-та 4 есеп плюс кешігу.', '4 samples per 40 ms plus lateness.'),
            L('Возьми 8.', '8 ал.', 'Take 8.'),
          ],
          reference: { config: { queueLen: 8 } },
          wrong: { config: { queueLen: 2 }, why: L('Мало места.', 'Орын аз.', 'Too little space.') },
          wrongs: [{ config: { queueLen: 4 }, why: L('Нет запаса на опоздание.', 'Кешігуге қор жоқ.', 'No margin for lateness.') }],
          skill: 'data',
        }),
        numberQuiz('four', L('Отсчёт каждые 10 мс, потребитель каждые 40 мс. Сколько отсчётов копится между его приходами?', 'Есеп 10 мс сайын, тұтынушы 40 мс сайын. Оның келулері арасында неше есеп жиналады?', 'A sample every 10 ms, the consumer every 40 ms. How many samples pile up between its visits?'), 4, 0, undefined, L('40 / 10 = 4.', '40 / 10 = 4.', '40 / 10 = 4.'), 'data'),
        choice('copy', L('Что кладут в очередь FreeRTOS?', 'FreeRTOS кезегіне не салады?', 'What goes into a FreeRTOS queue?'), [
          L('Копию структуры отсчёта', 'Есеп құрылымының көшірмесі', 'A copy of the sample struct'),
          L('Ссылку на переменную задачи', 'Тапсырма айнымалысына сілтеме', 'A reference to the task’s variable'),
          L('Номер задачи', 'Тапсырма нөмірі', 'The task number'),
        ], 0, L('Копия не испортится, когда задача запишет следующий отсчёт.', 'Тапсырма келесі есепті жазғанда көшірме бұзылмайды.', 'A copy is not spoiled when the task writes the next sample.'), 'data'),
      ],
    },
    // 5
    {
      title: L('Производитель и потребитель', 'Өндіруші мен тұтынушы', 'Producer and consumer'),
      goal: L('Сделать так, чтобы потребитель успевал за производителем.', 'Тұтынушы өндірушіге үлгеретіндей ету.', 'Make the consumer keep up with the producer.'),
      summary: L('Производитель кладёт 4 отсчёта за 40 мс. Если потребитель за один приход берёт одну запись, очередь растёт без конца: она заполняется, начинаются потери, а задержка доходит до сотен мс. Потребитель должен уносить хотя бы столько, сколько пришло.', 'Өндіруші 40 мс-та 4 есеп салады. Тұтынушы бір келуде бір жазба алса, кезек шексіз өседі: толады, жоғалтулар басталады, ал кідіріс жүздеген мс-қа жетеді. Тұтынушы кем дегенде келгенінше алып кетуі керек.', 'The producer puts 4 samples per 40 ms. If the consumer takes one item per visit, the queue grows endlessly: it fills, losses start and the latency reaches hundreds of ms. The consumer must carry away at least as much as arrived.'),
      minutes: 10,
      practice: 16,
      skills: ['data', 'microcontrollers'],
      steps: [
        lab({
          id: 'pc',
          title: L('Медленный потребитель', 'Баяу тұтынушы', 'A slow consumer'),
          task: L('Потребитель берёт по одной записи и не успевает. Выбери, сколько он берёт за раз.', 'Тұтынушы бір-бірден алады және үлгермейді. Ол бір ретте қаншасын алатынын таңда.', 'The consumer takes one item at a time and falls behind. Choose how many it takes per visit.'),
          scene: sc(),
          controls: [batchSel],
          start: { batch: '1' },
          predict: { label: L('Наибольшая задержка отсчёта до записи, мс', 'Есептен жазуға дейінгі ең үлкен кідіріс, мс', 'Longest sample-to-write latency, ms'), unit: 'ms', compare: 'maxLatency' },
          checks: [metric('dropped', { eq: 0 }), metric('maxLatency', { max: 60 })],
          hints: [
            L('Приходит 4, уходит 1.', '4 келеді, 1 кетеді.', '4 come in, 1 goes out.'),
            L('Две — тоже мало, если потребитель опоздал.', 'Екеу — да аз, егер тұтынушы кешіксе.', 'Two is too few too if the consumer is late.'),
            L('Все, что есть.', 'Барлығын.', 'All there are.'),
          ],
          reference: { config: { batch: '0' } },
          wrong: { config: { batch: '1' }, why: L('Уходит меньше, чем приходит.', 'Келгеннен аз кетеді.', 'Less leaves than arrives.') },
          skill: 'data',
        }),
        numberQuiz('grow', L('Приходит 4, уходит 1 за 40 мс. На сколько вырастет очередь за 200 мс?', '40 мс-та 4 келеді, 1 кетеді. Кезек 200 мс-та қаншаға өседі?', '4 come in, 1 goes out per 40 ms. How much does the queue grow in 200 ms?'), 15, 0, undefined, L('5 приходов · (4 − 1) = 15.', '5 келу · (4 − 1) = 15.', '5 visits · (4 − 1) = 15.'), 'data'),
        choice('rule', L('Какое правило очереди без потерь?', 'Жоғалтусыз кезектің ережесі қандай?', 'What is the rule of a lossless queue?'), [
          L('В среднем потребитель уносит не меньше, чем приносит производитель', 'Орташа есеппен тұтынушы өндіруші әкелгеннен кем алып кетпейді', 'On average the consumer carries away no less than the producer brings'),
          L('Очередь должна быть пустой всегда', 'Кезек әрқашан бос болуы керек', 'The queue must always be empty'),
          L('Производитель должен ждать', 'Өндіруші күтуі керек', 'The producer must wait'),
        ], 0, L('Очередь сглаживает всплески, но не лечит нехватку скорости.', 'Кезек секірістерді тегістейді, бірақ жылдамдық жетіспеушілігін емдемейді.', 'A queue smooths bursts but does not cure a lack of speed.'), 'data'),
      ],
    },
    // 6
    {
      title: L('Медленный экран', 'Баяу экран', 'A slow screen'),
      goal: L('Вынести экран в отдельную задачу, чтобы он не задерживал отсчёты.', 'Экран есептерді кідіртпейтіндей оны бөлек тапсырмаға шығару.', 'Move the screen into its own task so it does not delay samples.'),
      summary: L('В loop() экран на 35 мс останавливает всё: за секунду теряется почти половина отсчётов, промежуток — почти 50 мс. В задачах экран работает с низким приоритетом: задача отсчётов прерывает его каждые 10 мс, берёт отсчёт и уходит спать.', 'loop()-та 35 мс экран бәрін тоқтатады: секундына есептердің жартысына жуығы жоғалады, аралық — шамамен 50 мс. Тапсырмаларда экран төмен басымдықпен жұмыс істейді: есеп тапсырмасы оны 10 мс сайын үзіп, есеп алып, ұйықтауға кетеді.', 'In loop() a 35 ms screen stops everything: almost half the samples are lost per second and the gap is almost 50 ms. With tasks the screen runs at low priority: the sampling task interrupts it every 10 ms, takes a sample and goes back to sleep.'),
      minutes: 10,
      practice: 16,
      skills: ['microcontrollers'],
      steps: [
        lab({
          id: 'screen',
          title: L('Экран тормозит отсчёты', 'Экран есептерді тежейді', 'The screen slows the samples'),
          task: L('Переделай регистратор из одного loop() в три задачи и сравни промежутки.', 'Тіркегішті бір loop()-тан үш тапсырмаға қайта жаса және аралықтарды салыстыр.', 'Rebuild the logger from one loop() into three tasks and compare the gaps.'),
          scene: sc(),
          controls: [archSel],
          start: { arch: 'loop' },
          predict: { label: L('Наибольший промежуток, мс', 'Ең үлкен аралық, мс', 'Longest gap, ms'), unit: 'ms', compare: 'maxGap' },
          checks: [metric('maxGap', { max: 11 }), metric('samples', { min: 100 })],
          hints: [
            L('В loop() экран не прерывается.', 'loop()-та экран үзілмейді.', 'In loop() the screen is not interrupted.'),
            L('Задачу отсчётов планировщик запускает поверх экрана.', 'Жоспарлағыш есеп тапсырмасын экранның үстінен іске қосады.', 'The scheduler runs the sampling task over the screen.'),
            L('Три задачи и очередь.', 'Үш тапсырма және кезек.', 'Three tasks and a queue.'),
          ],
          reference: { config: { arch: 'tasks' } },
          wrong: { config: { arch: 'loop' }, why: L('Экран задерживает отсчёты.', 'Экран есептерді кідіртеді.', 'The screen delays samples.') },
          skill: 'microcontrollers',
        }),
        choice('preempt', L('Что значит «задача отсчётов прерывает экран»?', '«Есеп тапсырмасы экранды үзеді» дегені не?', 'What does “the sampling task preempts the screen” mean?'), [
          L('Планировщик останавливает экран на такт и запускает более важную задачу', 'Жоспарлағыш экранды тактіге тоқтатып, маңыздырақ тапсырманы іске қосады', 'The scheduler stops the screen for a tick and runs the more important task'),
          L('Экран выключается', 'Экран сөнеді', 'The screen turns off'),
          L('Экран рисует быстрее', 'Экран жылдамырақ сызады', 'The screen draws faster'),
        ], 0, L('Экран продолжит с того же места.', 'Экран сол жерден жалғастырады.', 'The screen continues from the same place.'), 'microcontrollers'),
        numberQuiz('lostloop', L('В loop() было 55 отсчётов из 100. Сколько потеряно?', 'loop()-та 100-ден 55 есеп болды. Қаншасы жоғалды?', 'loop() gave 55 samples out of 100. How many were lost?'), 45, 0, undefined, L('100 − 55 = 45 — их даже не измерили.', '100 − 55 = 45 — оларды тіпті өлшемеді.', '100 − 55 = 45 — they were never even measured.'), 'data'),
      ],
    },
    // 7
    {
      title: L('Заполненная очередь', 'Толған кезек', 'A full queue'),
      goal: L('Пережить зависание SD-карты на 150 мс без потерь.', 'SD картаның 150 мс қатып қалуын жоғалтусыз өткеру.', 'Survive a 150 ms SD card hang without losses.'),
      summary: L('Иногда SD-карта на запись думает 150 мс. Всё это время потребитель занят, а отсчёты продолжают приходить: 15 за зависание и ещё 4 до следующего прихода. Очередь на 8 мест переполняется, и отсчёты теряются. Длина очереди — это запас времени: 22 места × 10 мс = 220 мс.', 'Кейде SD карта жазуды 150 мс ойлайды. Осы уақыт бойы тұтынушы бос емес, ал есептер келе береді: қатуға 15 және келесі келуге дейін тағы 4. 8 орындық кезек толып, есептер жоғалады. Кезек ұзындығы — уақыт қоры: 22 орын × 10 мс = 220 мс.', 'Sometimes the SD card thinks 150 ms over a write. All that time the consumer is busy while samples keep coming: 15 during the hang and 4 more before the next visit. An 8-place queue overflows and samples are lost. The queue length is a time reserve: 22 places × 10 ms = 220 ms.'),
      minutes: 11,
      practice: 16,
      skills: ['data', 'microcontrollers'],
      steps: [
        lab({
          id: 'full',
          title: L('Зависшая карта', 'Қатып қалған карта', 'A hung card'),
          task: L('На 500 мс SD-карта зависает на 150 мс. Подбери длину очереди, при которой отсчёты не теряются.', '500 мс-та SD карта 150 мс қатып қалады. Есептер жоғалмайтын кезек ұзындығын таңда.', 'At 500 ms the SD card hangs for 150 ms. Choose a queue length at which no samples are lost.'),
          scene: sc({ stall: [500, 150] }),
          controls: [lenRange],
          start: { queueLen: 8 },
          predict: { label: L('Сколько отсчётов потеряется?', 'Неше есеп жоғалады?', 'How many samples will be lost?'), unit: '', compare: 'dropped' },
          checks: [metric('dropped', { eq: 0 }), metric('maxGap', { max: 11 }), metric('accountOk', { eq: true })],
          hints: [
            L('Посмотри на график глубины очереди во время зависания.', 'Қату кезіндегі кезек тереңдігі графигіне қара.', 'Look at the queue depth chart during the hang.'),
            L('150 мс зависания + 40 мс до следующего прихода.', '150 мс қату + келесі келуге дейін 40 мс.', '150 ms of hang + 40 ms to the next visit.'),
            L('Не меньше 22 мест.', 'Кемінде 22 орын.', 'At least 22 places.'),
          ],
          reference: { config: { queueLen: 22 } },
          wrong: { config: { queueLen: 8 }, why: L('Очередь переполняется.', 'Кезек толып кетеді.', 'The queue overflows.') },
          alt: [{ config: { queueLen: 24 } }],
          skill: 'data',
        }),
        numberQuiz('reserve', L('Очередь на 22 места, отсчёт каждые 10 мс. На сколько мс простоя потребителя её хватит?', '22 орындық кезек, есеп 10 мс сайын. Ол тұтынушының неше мс тұруына жетеді?', 'A 22-place queue, a sample every 10 ms. How many ms of consumer downtime does it cover?'), 220, 0, L('мс', 'мс', 'ms'), L('22 · 10 = 220 мс.', '22 · 10 = 220 мс.', '22 · 10 = 220 ms.'), 'data'),
        choice('mem', L('Почему не сделать очередь на 10 000 мест?', 'Неге 10 000 орындық кезек жасамасқа?', 'Why not make a 10 000-place queue?'), [
          L('Память ESP32 ограничена, а большая очередь лишь откладывает потери', 'ESP32 жады шектеулі, ал үлкен кезек жоғалтуларды тек кейінге қалдырады', 'ESP32 memory is limited, and a huge queue only postpones losses'),
          L('FreeRTOS запрещает', 'FreeRTOS тыйым салады', 'FreeRTOS forbids it'),
          L('Очередь станет медленной', 'Кезек баяу болады', 'The queue gets slow'),
        ], 0, L('Длину считают по худшему простою, а не «побольше».', 'Ұзындықты «көбірек» емес, ең нашар тұру бойынша санайды.', 'Size it by the worst downtime, not “bigger”.'), 'microcontrollers'),
      ],
    },
    // 8
    {
      title: L('Общий ресурс', 'Ортақ ресурс', 'A shared resource'),
      goal: L('Не дать SD и экрану перебивать друг друга на общей шине.', 'SD мен экранның ортақ шинада бір-бірін бөлуіне жол бермеу.', 'Keep SD and the screen from cutting into each other on the shared bus.'),
      summary: L('SD-карта и экран сидят на одной шине SPI. Если потребитель прерывает экран посреди передачи и начинает писать на карту, на шине смешиваются две передачи: на экране мусор, в файле испорченные блоки. Мьютекс — ключ от шины: кто взял, тот и передаёт, остальные ждут.', 'SD карта мен экран бір SPI шинасында отыр. Тұтынушы экранды беру ортасында үзіп, картаға жаза бастаса, шинада екі беру араласады: экранда қоқыс, файлда бұзылған блоктар. Мьютекс — шина кілті: кім алса, сол береді, қалғандары күтеді.', 'The SD card and the screen sit on one SPI bus. If the consumer interrupts the screen mid-transfer and starts writing to the card, two transfers mix on the bus: garbage on screen, broken blocks in the file. A mutex is the bus key: whoever holds it transfers, the rest wait.'),
      minutes: 10,
      practice: 16,
      skills: ['microcontrollers'],
      steps: [
        lab({
          id: 'mutex',
          title: L('Две передачи на одной шине', 'Бір шинадағы екі беру', 'Two transfers on one bus'),
          task: L('На экране появляется мусор, а в файле — битые блоки. Раздели шину между задачами.', 'Экранда қоқыс, ал файлда — бұзылған блоктар пайда болады. Шинаны тапсырмалар арасында бөліс.', 'Garbage shows on screen and broken blocks in the file. Share the bus between the tasks.'),
          scene: sc(),
          controls: [busSel],
          start: { bus: 'none' },
          predict: { label: L('Сколько раз передачи смешаются?', 'Берулер неше рет араласады?', 'How many times will transfers mix?'), unit: '', compare: 'corrupt' },
          checks: [metric('corrupt', { eq: 0 }), metric('dropped', { eq: 0 })],
          hints: [
            L('Потребитель важнее экрана и прерывает его.', 'Тұтынушы экраннан маңыздырақ және оны үзеді.', 'The consumer is more important and interrupts the screen.'),
            L('Шину надо брать и отдавать.', 'Шинаны алу және беру керек.', 'The bus must be taken and given back.'),
            L('Через мьютекс.', 'Мьютекс арқылы.', 'Through a mutex.'),
          ],
          reference: { config: { bus: 'mutex' } },
          wrong: { config: { bus: 'none' }, why: L('Шина без защиты.', 'Қорғаусыз шина.', 'An unprotected bus.') },
          skill: 'microcontrollers',
        }),
        choice('wait', L('Что делает потребитель, если экран держит мьютекс?', 'Экран мьютексті ұстап тұрса, тұтынушы не істейді?', 'What does the consumer do if the screen holds the mutex?'), [
          L('Ждёт, пока экран отдаст шину', 'Экран шинаны бергенше күтеді', 'Waits until the screen gives the bus back'),
          L('Пишет всё равно', 'Бәрібір жазады', 'Writes anyway'),
          L('Удаляет экран', 'Экранды жояды', 'Deletes the screen'),
        ], 0, L('Поэтому долгая передача экрана задерживает запись — нужна очередь с запасом.', 'Сондықтан экранның ұзақ беруі жазуды кідіртеді — қоры бар кезек керек.', 'So a long screen transfer delays writing — the queue needs a margin.'), 'microcontrollers'),
        choice('short', L('Как сократить ожидание мьютекса?', 'Мьютексті күтуді қалай қысқартуға болады?', 'How to shorten waiting for the mutex?'), [
          L('Держать его как можно меньше: брать перед передачей, отдавать сразу после', 'Оны мүмкіндігінше аз ұстау: берер алдында алу, бірден кейін беру', 'Hold it as briefly as possible: take before a transfer, give right after'),
          L('Держать всё время', 'Үнемі ұстау', 'Hold it all the time'),
          L('Брать два раза', 'Екі рет алу', 'Take it twice'),
        ], 0, L('Короткий захват — короткое ожидание.', 'Қысқа ұстау — қысқа күту.', 'A short hold, a short wait.'), 'microcontrollers'),
      ],
    },
    // 9
    {
      title: L('Приоритет задачи', 'Тапсырма басымдығы', 'Task priority'),
      goal: L('Дать задаче отсчётов приоритет, при котором экран её не задерживает.', 'Экран кідіртпейтін есеп тапсырмасына басымдық беру.', 'Give the sampling task a priority at which the screen does not delay it.'),
      summary: L('Кто-то поставил экрану приоритет 2, а задаче отсчётов — 1. Пока экран рисует 35 мс, отсчёты ждут: промежуток почти 50 мс, четверть отсчётов пропала. Приоритет выбирают по срочности: у отсчётов жёсткий срок 10 мс — им наибольший.', 'Біреу экранға 2 басымдық, ал есеп тапсырмасына — 1 қойған. Экран 35 мс сызып жатқанда, есептер күтеді: аралық шамамен 50 мс, есептердің төрттен бірі жоғалды. Басымдықты шұғылдық бойынша таңдайды: есептерде 10 мс қатаң мерзім — оларға ең жоғарысы.', 'Someone gave the screen priority 2 and the sampling task 1. While the screen draws for 35 ms, samples wait: the gap is almost 50 ms and a quarter of the samples are gone. Choose priority by urgency: samples have a hard 10 ms deadline — they get the highest.'),
      minutes: 10,
      practice: 16,
      skills: ['microcontrollers'],
      steps: [
        lab({
          id: 'prio',
          title: L('Экран важнее?', 'Экран маңыздырақ па?', 'The screen matters more?'),
          task: L('Экран (приоритет 2) задерживает отсчёты. Подбери приоритет задачи отсчётов.', 'Экран (2 басымдық) есептерді кідіртеді. Есеп тапсырмасының басымдығын таңда.', 'The screen (priority 2) delays samples. Choose the sampling task’s priority.'),
          scene: sc({ prioD: 2 }),
          controls: [prioS],
          start: { prioS: 1 },
          predict: { label: L('Наибольший промежуток, мс', 'Ең үлкен аралық, мс', 'Longest gap, ms'), unit: 'ms', compare: 'maxGap' },
          checks: [metric('maxGap', { max: 11 }), metric('samples', { min: 100 })],
          hints: [
            L('Сравни приоритеты на дорожках.', 'Жолдардағы басымдықтарды салыстыр.', 'Compare the priorities on the lanes.'),
            L('Отсчёт должен прерывать экран.', 'Есеп экранды үзуі керек.', 'A sample must interrupt the screen.'),
            L('Приоритет 3.', '3 басымдық.', 'Priority 3.'),
          ],
          reference: { config: { prioS: 3 } },
          wrong: { config: { prioS: 1 }, why: L('Ниже экрана.', 'Экраннан төмен.', 'Below the screen.') },
          skill: 'microcontrollers',
        }),
        choice('rm', L('Какое правило выбора приоритетов здесь работает?', 'Мұнда басымдықтарды таңдаудың қай ережесі жұмыс істейді?', 'Which priority rule works here?'), [
          L('Чем короче срок задачи, тем выше её приоритет', 'Тапсырма мерзімі неғұрлым қысқа болса, басымдығы соғұрлым жоғары', 'The shorter a task’s deadline, the higher its priority'),
          L('Чем длиннее работа, тем выше', 'Жұмыс неғұрлым ұзақ болса, соғұрлым жоғары', 'The longer the work, the higher'),
          L('Экран всегда главный', 'Экран әрқашан басты', 'The screen always comes first'),
        ], 0, L('10 мс отсчётов < 40 мс записи < 100 мс экрана.', 'Есептердің 10 мс < жазудың 40 мс < экранның 100 мс.', '10 ms samples < 40 ms writes < 100 ms screen.'), 'microcontrollers'),
        numberQuiz('quarter', L('При приоритете 1 вышло 76 отсчётов из 100. Сколько процентов потеряно?', '1 басымдықта 100-ден 76 есеп шықты. Неше пайыз жоғалды?', 'At priority 1 there were 76 samples out of 100. What percentage was lost?'), 24, 0, L('%', '%', '%'), L('100 − 76 = 24 %.', '100 − 76 = 24 %.', '100 − 76 = 24 %.'), 'data'),
      ],
    },
    // 10
    {
      title: L('Голодание', 'Аштық', 'Starvation'),
      goal: L('Не дать потребителю отнимать весь процессор у экрана.', 'Тұтынушының экраннан бүкіл процессорды тартып алуына жол бермеу.', 'Keep the consumer from taking the whole CPU away from the screen.'),
      summary: L('Потребитель проверяет очередь в цикле без ожидания. Он важнее экрана и всегда готов, поэтому экран не получает ни одного такта — голодает. Записи при этом идут идеально, и ошибку легко не заметить. Задача должна спать, когда ей нечего делать.', 'Тұтынушы кезекті күтусіз циклде тексереді. Ол экраннан маңыздырақ және әрқашан дайын, сондықтан экран бір такт та алмайды — аштықта. Жазбалар бұл кезде мінсіз жүреді, және қатені байқамау оңай. Тапсырма істейтін ісі жоқ кезде ұйықтауы керек.', 'The consumer checks the queue in a loop without waiting. It matters more than the screen and is always ready, so the screen gets no tick at all — it starves. Writes go perfectly meanwhile, and the mistake is easy to miss. A task must sleep when it has nothing to do.'),
      minutes: 10,
      practice: 16,
      skills: ['microcontrollers'],
      steps: [
        lab({
          id: 'starve',
          title: L('Голодный экран', 'Аш экран', 'A starving screen'),
          task: L('Экран не обновился ни разу. Выбери, как потребитель ждёт данных.', 'Экран бір рет те жаңарған жоқ. Тұтынушы деректерді қалай күтетінін таңда.', 'The screen has not updated once. Choose how the consumer waits for data.'),
          scene: sc(),
          controls: [recvSel],
          start: { recv: 'poll' },
          predict: { label: L('Сколько раз обновится экран?', 'Экран неше рет жаңарады?', 'How many times will the screen update?'), unit: '', compare: 'screenUpdates' },
          checks: [metric('screenUpdates', { min: 9 }), metric('dropped', { eq: 0 })],
          hints: [
            L('Посмотри на загрузку процессора.', 'Процессор жүктемесіне қара.', 'Look at the CPU load.'),
            L('Потребитель готов всегда.', 'Тұтынушы әрқашан дайын.', 'The consumer is always ready.'),
            L('Пусть спит до своего срока.', 'Өз мерзіміне дейін ұйықтасын.', 'Let it sleep until its time.'),
          ],
          reference: { config: { recv: 'block' } },
          wrong: { config: { recv: 'poll' }, why: L('Опрос в цикле.', 'Циклдегі сұрау.', 'Polling in a loop.') },
          skill: 'microcontrollers',
        }),
        choice('hidden', L('Почему голодание легко не заметить?', 'Неге аштықты байқамау оңай?', 'Why is starvation easy to miss?'), [
          L('Важная задача работает отлично — страдает только менее важная', 'Маңызды тапсырма тамаша жұмыс істейді — тек маңыздылығы төмені зардап шегеді', 'The important task works perfectly — only the less important one suffers'),
          L('Программа падает', 'Бағдарлама құлайды', 'The program crashes'),
          L('Его видно сразу', 'Ол бірден көрінеді', 'It shows at once'),
        ], 0, L('Проверяй все задачи, а не только главную.', 'Тек бастыны емес, барлық тапсырманы тексер.', 'Check every task, not just the main one.'), 'microcontrollers'),
        numberQuiz('idle', L('После исправления загрузка 65 %. Сколько процентов времени процессор свободен?', 'Түзетуден кейін жүктеме 65 %. Процессор уақыттың неше пайызында бос?', 'After the fix the load is 65 %. What percentage of time is the CPU free?'), 35, 0, L('%', '%', '%'), L('100 − 65 = 35 %.', '100 − 65 = 35 %.', '100 − 65 = 35 %.'), 'data'),
      ],
    },
    // 11
    {
      title: L('Контроль задержки', 'Кідірісті бақылау', 'Latency control'),
      goal: L('Воспроизвести ошибку «средняя частота скрывает длинную паузу», найти момент расхождения, изменить один параметр и проверить на новом варианте.', '«Орташа жиілік ұзақ үзілісті жасырады» қатесін қайталау, ауытқу сәтін табу, бір параметрді өзгерту және жаңа нұсқада тексеру.', 'Reproduce the mistake “the average rate hides a long pause”, find the divergence, change one parameter and check on a new variant.'),
      summary: L('При зависании SD очередь заполняется, и задача отсчётов, которая ждёт свободного места, сама встаёт. Средняя частота — 89 отсчётов в секунду, «почти норма», а в записи дыра больше 100 мс. Средняя частота не видит паузу — её видит наибольший промежуток. Задача с жёстким сроком не должна ждать места: лучше потерять отсчёт и посчитать потерю.', 'SD қатқанда кезек толады, және бос орын күтетін есеп тапсырмасы өзі тоқтайды. Орташа жиілік — секундына 89 есеп, «қалыпқа жуық», ал жазбада 100 мс-тан үлкен тесік. Орташа жиілік үзілісті көрмейді — оны ең үлкен аралық көреді. Қатаң мерзімді тапсырма орын күтпеуі керек: есепті жоғалтып, жоғалтуды санаған жақсы.', 'When the SD hangs, the queue fills and the sampling task that waits for a free place stops itself. The average rate is 89 samples a second, “almost fine”, while the record has a hole over 100 ms. The average rate does not see the pause — the longest gap does. A task with a hard deadline must not wait for space: better lose a sample and count the loss.'),
      minutes: 12,
      practice: 18,
      skills: ['data', 'microcontrollers'],
      steps: [
        lab({
          id: 'latency',
          mode: 'experiment',
          title: L('Дыра в записи', 'Жазбадағы тесік', 'A hole in the record'),
          task: L('При зависании SD средняя частота почти в норме, но в записи долгая пауза. Найди момент расхождения, измени один параметр, проверь на новом зависании и запиши, сколько отсчётов потеряно в первом варианте.', 'SD қатқанда орташа жиілік қалыпқа жуық, бірақ жазбада ұзақ үзіліс. Ауытқу сәтін тап, бір параметрді өзгерт, жаңа қатуда тексер және бірінші нұсқада неше есеп жоғалғанын жаз.', 'With the SD hang the average rate is almost normal, but the record has a long pause. Find the divergence, change one parameter, check on a new hang and write how many samples were lost in the first variant.'),
          scene: sc(),
          variants: [{ stall: [500, 150] }, { stall: [300, 120] }],
          variantLabels: [L('Зависание 150 мс', '150 мс қату', '150 ms hang'), L('Новое зависание', 'Жаңа қату', 'A new hang')],
          controls: [fullSel],
          start: { onFull: 'wait' },
          answers: [numAnswer('lost', L('Потеряно отсчётов (вариант 1)', 'Жоғалған есептер (1-нұсқа)', 'Samples lost (variant 1)'))],
          predict: { label: L('Наибольший промежуток, мс', 'Ең үлкен аралық, мс', 'Longest gap, ms'), unit: 'ms', compare: 'maxGap' },
          checks: [metric('maxGap', { max: 11, fail: L('В записи пауза.', 'Жазбада үзіліс.', 'The record has a pause.') }), metric('accountOk', { eq: true }), answerIs('lost', 'dropped', { variant: 0 })],
          hints: [
            L('Смотри не на среднюю частоту, а на наибольший промежуток.', 'Орташа жиілікке емес, ең үлкен аралыққа қара.', 'Look not at the average rate but at the longest gap.'),
            L('Расхождение — когда очередь заполнилась.', 'Ауытқу — кезек толған кезде.', 'The divergence is when the queue filled.'),
            L('Не ждать места: таймаут 0 и счёт потерь.', 'Орын күтпеу: 0 таймаут және жоғалтуларды санау.', 'Do not wait for space: timeout 0 and count losses.'),
          ],
          reference: { config: { onFull: 'drop' }, answers: { lost: 14 } },
          wrong: { config: { onFull: 'wait' }, answers: { lost: 0 }, why: L('Задача отсчётов ждёт места.', 'Есеп тапсырмасы орын күтеді.', 'The sampling task waits for space.') },
          skill: 'data',
        }),
        choice('metric', L('Какое число показывает пропуск в записи?', 'Жазбадағы өткізуді қай сан көрсетеді?', 'Which number shows a hole in the record?'), [
          L('Наибольший промежуток между отсчётами', 'Есептер арасындағы ең үлкен аралық', 'The longest gap between samples'),
          L('Средняя частота', 'Орташа жиілік', 'The average rate'),
          L('Загрузка процессора', 'Процессор жүктемесі', 'The CPU load'),
        ], 0, L('Средняя частота сглаживает, максимум — нет.', 'Орташа жиілік тегістейді, максимум — жоқ.', 'The average smooths, the maximum does not.'), 'data'),
        numberQuiz('avg', L('89 отсчётов за 1 с при одной паузе 127 мс. Какой средний промежуток, мс (до целых)?', '127 мс бір үзілісте 1 с-та 89 есеп. Орташа аралық қандай, мс (бүтінге дейін)?', '89 samples in 1 s with one 127 ms pause. What is the average gap, ms (whole)?'), 11, 0.5, L('мс', 'мс', 'ms'), L('1000 / 89 ≈ 11 мс — пауза в 127 мс в среднем почти не видна.', '1000 / 89 ≈ 11 мс — 127 мс үзіліс орташада көрінбейді дерлік.', '1000 / 89 ≈ 11 ms — a 127 ms pause hardly shows in the average.'), 'data'),
      ],
    },
    // 12
    {
      title: L('Проект «Регистратор реального времени»', '«Нақты уақыт тіркегіші» жобасы', 'Project “A real-time logger”'),
      goal: L('Собрать регистратор, который при медленном экране не пропускает ни одного отсчёта и честно считает записи.', 'Баяу экранда бір есепті де өткізбейтін және жазбаларды адал санайтын тіркегіш жинау.', 'Build a logger that misses no sample with a slow screen and counts its records honestly.'),
      summary: L('Проект собирает модуль: задачи вместо loop(), ожидание по сетке, приоритет по сроку, очередь с запасом, мьютекс на шине, потеря вместо ожидания при полной очереди. Защита — числами: отсчёты, наибольший промежуток, обработано, потеряно и осталось.', 'Жоба модульді жинайды: loop() орнына тапсырмалар, тор бойынша күту, мерзім бойынша басымдық, қоры бар кезек, шинада мьютекс, толы кезекте күту орнына жоғалту. Қорғау — сандармен: есептер, ең үлкен аралық, өңделді, жоғалды және қалды.', 'The project brings the module together: tasks instead of loop(), waiting on a grid, priority by deadline, a queue with a margin, a mutex on the bus, loss instead of waiting on a full queue. The defence is numbers: samples, the longest gap, processed, lost and left.'),
      minutes: 15,
      practice: 35,
      skills: ['microcontrollers', 'data'],
      steps: [
        theory('brief', L('Задача', 'Тапсырма', 'The task'), L(
          `${BENCH.ru}\n\n**Контрольный опыт:** за 1 с с интервалом 10 мс на полуоткрытом отрезке [0; 1000) ожидается 100 отсчётов. Потребитель работает раз в 40 мс. Учти остаток очереди, обработанные и отброшенные записи: отсчёты = обработано + потеряно + осталось. Второй вариант — экран рисуется 60 мс.`,
          `${BENCH.kk}\n\n**Бақылау тәжірибесі:** 1 с ішінде 10 мс аралықпен [0; 1000) жартылай ашық кесіндісінде 100 есеп күтіледі. Тұтынушы 40 мс сайын жұмыс істейді. Кезек қалдығын, өңделген және тасталған жазбаларды ескер: есептер = өңделді + жоғалды + қалды. Екінші нұсқа — экран 60 мс сызылады.`,
          `${BENCH.en}\n\n**Control experiment:** in 1 s with a 10 ms interval on the half-open interval [0; 1000) 100 samples are expected. The consumer runs every 40 ms. Account for the queue remainder, processed and dropped records: samples = processed + lost + left. The second variant: the screen draws for 60 ms.`,
        )),
        numberQuiz('hundred', L('Сколько отсчётов с шагом 10 мс попадает в [0; 1000) мс?', '10 мс қадаммен [0; 1000) мс-қа неше есеп түседі?', 'How many 10 ms samples fall into [0; 1000) ms?'), 100, 0, undefined, L('0, 10, …, 990 — 100 отсчётов; 1000 уже не входит.', '0, 10, …, 990 — 100 есеп; 1000 енді кірмейді.', '0, 10, …, 990 — 100 samples; 1000 is already out.'), 'data'),
        lab({
          id: 'project',
          mode: 'project',
          title: L('Регистратор', 'Тіркегіш', 'The logger'),
          task: L('Стартовый регистратор сделан в одном loop(). Собери его на задачах, пройди оба варианта экрана и защити решение числами.', 'Бастапқы тіркегіш бір loop()-та жасалған. Оны тапсырмаларға жина, экранның екі нұсқасынан өт және шешімді сандармен қорға.', 'The starting logger is one loop(). Build it on tasks, go through both screen variants and defend the solution with numbers.'),
          scene: sc(),
          variants: [{ screenWork: 35 }, { screenWork: 60 }],
          variantLabels: [L('Экран 35 мс', 'Экран 35 мс', 'Screen 35 ms'), L('Экран 60 мс', 'Экран 60 мс', 'Screen 60 ms')],
          controls: [archSel, waitSel, prioS, lenRange, fullSel, busSel],
          start: { arch: 'loop', wait: 'delay', prioS: 1, queueLen: 4, onFull: 'wait', bus: 'none' },
          answers: [numAnswer('processed', L('Обработано за 1 с (вариант 1)', '1 с-та өңделді (1-нұсқа)', 'Processed in 1 s (variant 1)')), numAnswer('left', L('Осталось в очереди (вариант 1)', 'Кезекте қалды (1-нұсқа)', 'Left in the queue (variant 1)'))],
          predict: { label: L('Сколько отсчётов за секунду?', 'Секундына неше есеп?', 'How many samples in a second?'), unit: '', compare: 'samples' },
          checks: [
            metric('samples', { min: 100 }),
            metric('maxGap', { max: 11 }),
            metric('dropped', { eq: 0 }),
            metric('corrupt', { eq: 0 }),
            metric('screenUpdates', { min: 9 }),
            metric('accountOk', { eq: true }),
            answerIs('processed', 'processed', { variant: 0 }),
            answerIs('left', 'remain', { variant: 0 }),
            explainCheck(25),
          ],
          explain: {
            prompt: L('Защита: сколько отсчётов и какой наибольший промежуток, как сходится счёт «обработано + потеряно + осталось», почему такие приоритеты и длина очереди?', 'Қорғау: неше есеп және ең үлкен аралық қандай, «өңделді + жоғалды + қалды» есебі қалай сәйкеседі, неге осындай басымдықтар мен кезек ұзындығы?', 'Defence: how many samples and what longest gap, how does “processed + lost + left” add up, why these priorities and queue length?'),
            rubric: [
              L('Названы 100 отсчётов и промежуток', '100 есеп және аралық аталды', '100 samples and the gap are named'),
              L('Сведён счёт записей', 'Жазбалар есебі келтірілді', 'The record count adds up'),
              L('Объяснены приоритеты', 'Басымдықтар түсіндірілді', 'Priorities are explained'),
              L('Объяснена длина очереди', 'Кезек ұзындығы түсіндірілді', 'The queue length is explained'),
            ],
          },
          hints: [
            L('Задачи, vTaskDelayUntil, приоритет 3 у отсчётов.', 'Тапсырмалар, vTaskDelayUntil, есептерге 3 басымдық.', 'Tasks, vTaskDelayUntil, priority 3 for samples.'),
            L('При экране 60 мс потребитель дольше ждёт шину — очереди нужен запас.', 'Экран 60 мс болғанда тұтынушы шинаны ұзағырақ күтеді — кезекке қор керек.', 'With a 60 ms screen the consumer waits longer for the bus — the queue needs a margin.'),
            L('Мьютекс на шине и потеря вместо ожидания.', 'Шинада мьютекс және күту орнына жоғалту.', 'A mutex on the bus and loss instead of waiting.'),
          ],
          reference: { config: ALL, answers: { processed: 97, left: 3 }, explain: 'За секунду 100 отсчётов, наибольший промежуток 10 мс в обоих вариантах. Обработано 97, потеряно 0, осталось в очереди 3, вместе 100. У отсчётов приоритет 3, потому что их срок 10 мс самый короткий. Очередь на 12 мест, потому что при экране 60 мс запись ждёт шину до 80 мс.' },
          wrong: { config: { arch: 'loop', wait: 'delay', prioS: 1, queueLen: 4, onFull: 'wait', bus: 'none' }, answers: { processed: 54, left: 1 }, why: L('Всё в loop().', 'Бәрі loop()-та.', 'Everything in loop().'), explain: 'Регистратор работает в одном цикле, частота в среднем нормальная, экран обновляется, данные пишутся на карту, значит всё хорошо и переделывать не нужно.' },
          wrongs: [{ config: { ...ALL, queueLen: 8 }, answers: { processed: 97, left: 3 }, why: L('Очереди не хватает при экране 60 мс.', 'Экран 60 мс болғанда кезек жетпейді.', 'The queue is too short with a 60 ms screen.'), explain: 'За секунду 100 отсчётов, промежуток 10 мс, обработано 97 и осталось 3, приоритет отсчётов 3, очередь на 8 мест, как в уроке про очередь измерений.' }],
          skill: 'microcontrollers',
        }),
      ],
    },
  ],
}
