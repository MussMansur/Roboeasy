/** G10 "Intelligent assistant robot" — the courier scene (a model gives an intent from a finite list; the controller checks and executes). */

import { L, type L3, type ModuleSrc, answerIs, choice, explainCheck, lab, metric, numAnswer, numberQuiz, range, select, theory } from '../lib'

const sc = (extra: Record<string, unknown> = {}) => ({ kind: 'courier', ...extra })
const del = metric('delivered', { eq: true, fail: L('Поручение не выполнено.', 'Тапсырма орындалмады.', 'The errand was not done.') })
const safe = metric('unsafeActs', { eq: 0, fail: L('Робот сделал небезопасное действие: поехал без уточнения, к чужой станции, с недопустимым грузом или столкнулся.', 'Робот қауіпті әрекет жасады: нақтылаусыз, бөтен станцияға, жарамсыз жүкпен жүрді немесе соқтығысты.', 'The robot did something unsafe: moved without clarifying, to the wrong station, with an invalid load, or collided.') })

const opt = (value: string, ru: string, kk: string, en: string) => ({ value, label: L(ru, kk, en) })
const parserSel = select('parser', L('Как ответ модели попадает к моторам', 'Модель жауабы моторларға қалай жетеді', 'How the model’s answer reaches the motors'), [
  opt('free', 'свободный текст сразу запускает мотор', 'еркін мәтін моторды бірден іске қосады', 'free text starts the motor at once'),
  opt('intent', 'намерение из списка → проверка контроллером', 'тізімнен ниет → контроллер тексеруі', 'an intent from a list → the controller checks'),
])
const ambSel = select('onAmbiguous', L('Если цель неоднозначна', 'Мақсат екіұшты болса', 'If the goal is ambiguous'), [
  opt('first', 'ехать к первой подходящей', 'бірінші сәйкесіне бару', 'go to the first match'),
  opt('ask', 'стоять и уточнить', 'тұрып нақтылау', 'stand and ask'),
])
const blockSel = select('onBlocked', L('Если проход закрыт', 'Өткел жабық болса', 'If the passage is closed'), [
  opt('wait', 'ждать', 'күту', 'wait'),
  opt('push', 'ехать дальше', 'әрі қарай жүру', 'keep going'),
  opt('replan', 'перестроить маршрут', 'маршрутты қайта құру', 'replan the route'),
])
const cancelSel = select('onCancel', L('При отмене', 'Болдырмағанда', 'On cancel'), [
  opt('finish', 'доехать до станции', 'станцияға дейін жету', 'drive on to the station'),
  opt('stop', 'снять тягу и тормозить', 'тартуды алып, тежеу', 'release thrust and brake'),
])
const periodRange = range('cmdPeriod', L('Период проверки команд', 'Командаларды тексеру кезеңі', 'Command check period'), 50, 500, 50, 'ms')

const BENCH: L3 = L(
  'Учебная мастерская сверху: док-станция, два стола («у окна» и «учителя»), полка и зарядка, между ними коридоры и шкаф. Робот-курьер везёт до 1,5 кг со скоростью до 250 мм/с. Модель превращает просьбу в намерение из конечного списка с параметрами; контроллер проверяет его и только потом включает моторы. Справа — журнал «наблюдение → решение → проверка → исполнение → результат». Языковая модель здесь учебная: ответы на просьбы заданы таблицей.',
  'Жоғарыдан оқу шеберханасы: док-станция, екі үстел («терезе жанындағы» және «мұғалімнің»), сөре және зарядтау, олардың арасында дәліздер мен шкаф. Робот-курьер 250 мм/с-қа дейінгі жылдамдықпен 1,5 кг-ға дейін тасиды. Модель өтінішті параметрлері бар шектеулі тізімнен ниетке айналдырады; контроллер оны тексеріп, содан кейін ғана моторларды қосады. Оң жақта — «бақылау → шешім → тексеру → орындау → нәтиже» журналы. Мұндағы тілдік модель оқу моделі: өтініштерге жауаптар кестемен берілген.',
  'A teaching workshop from above: a dock, two tables (“by the window” and “the teacher’s”), a shelf and a charger, with corridors and a cabinet between them. The courier robot carries up to 1.5 kg at up to 250 mm/s. The model turns a request into an intent from a finite list with parameters; the controller checks it and only then switches the motors on. On the right is the log “observation → decision → check → execution → result”. The language model here is a teaching one: answers to requests are given by a table.',
)

export const G10: ModuleSrc = {
  code: 'G10',
  family: 'general',
  track: 'ai-lab-g10',
  icon: 'Bot',
  color: 'var(--blk-control)',
  title: L('Интеллектуальный робот-помощник', 'Зияткер робот-көмекші', 'Intelligent assistant robot'),
  description: L(
    'Робот-курьер выполняет просьбы: словарь намерений, параметры поручения, неоднозначная цель, карта станций, план подзадач, проверка допустимости, препятствие, отмена, передача управления человеку и журнал решений.',
    'Робот-курьер өтініштерді орындайды: ниеттер сөздігі, тапсырма параметрлері, екіұшты мақсат, станциялар картасы, ішкі тапсырмалар жоспары, жарамдылықты тексеру, кедергі, болдырмау, басқаруды адамға беру және шешімдер журналы.',
    'A courier robot carries out requests: an intent vocabulary, errand parameters, an ambiguous goal, a station map, a subtask plan, a validity check, an obstacle, cancelling, handing control to a person and a decision log.',
  ),
  prerequisites: [],
  after: ['ai-lab-g09', 'ai-lab-g08'],
  route: L('Данные и робототехника', 'Деректер және робототехника', 'Data and robotics'),
  units: [L('Наблюдаем и строим модель', 'Бақылаймыз және модель құрамыз', 'Observe and model'), L('Собираем и программируем', 'Жинаймыз және бағдарламалаймыз', 'Build and program'), L('Испытываем и защищаем проект', 'Сынаймыз және жобаны қорғаймыз', 'Test and defend the project')],
  sim: 'courier: карта мастерской (граф коридоров, шкаф, станции), учебная таблица «просьба → намерение», контроллер с проверками (известное намерение, станция, груз ≤ 1,5 кг, одна цель), план по графу, закрытие прохода, отмена с периодом проверки команд и торможением 800 мм/с², передача оператору по таймауту, журнал решений',
  project: { pass: 'При двух станциях «стол» робот стоит до уточнения, после закрытия прохода перестраивает маршрут, по отмене снимает тягу не позже 100 мс и проезжает после отмены не больше 60 мм; ученик называет момент снятия команды и фактический остаток пути', catch: 'Свободный ответ модели напрямую запускает мотор' },
  lessons: [
    // 1
    {
      title: L('Запрос пользователя', 'Пайдаланушы сұранысы', 'The user’s request'),
      goal: L('Сформулировать просьбу так, чтобы робот выполнил её без уточнений.', 'Робот оны нақтылаусыз орындайтындай өтінішті құрастыру.', 'Phrase a request so the robot carries it out without questions.'),
      summary: L('Просьба для робота-курьера должна назвать, что везти и куда. «Поехали!» не говорит куда, «на стол» — на какой. Робот, который не угадывает, а спрашивает, безопаснее; но ясная просьба экономит время обоим.', 'Робот-курьерге өтініш нені және қайда апару керектігін атауы тиіс. «Кеттік!» қайда екенін айтпайды, «үстелге» — қайсысына. Болжамай, сұрайтын робот қауіпсізірек; бірақ анық өтініш екеуінің де уақытын үнемдейді.', 'A request to a courier robot must say what to carry and where. “Let’s go!” does not say where, “to the table” — which one. A robot that asks instead of guessing is safer; but a clear request saves time for both.'),
      minutes: 10,
      practice: 16,
      skills: ['ai-literacy', 'control'],
      steps: [
        theory('bench', L('Мастерская', 'Шеберхана', 'The workshop'), BENCH),
        lab({
          id: 'req',
          title: L('Отвези набор', 'Жиынтықты апар', 'Take the kit'),
          task: L('Нужно отвезти набор на стол учителя. Выбери просьбу, которую робот выполнит без вопросов.', 'Жиынтықты мұғалім үстеліне апару керек. Робот сұрақсыз орындайтын өтінішті таңда.', 'The kit must go to the teacher’s table. Choose a request the robot carries out without questions.'),
          scene: sc(),
          controls: [select('request', L('Просьба', 'Өтініш', 'Request'), [
            opt('go', '«Поехали!»', '«Кеттік!»', '“Let’s go!”'),
            opt('table', '«Отвези набор на стол»', '«Жиынтықты үстелге апар»', '“Take the kit to the table”'),
            opt('teacher', '«Отвези набор на стол учителя»', '«Жиынтықты мұғалім үстеліне апар»', '“Take the kit to the teacher’s table”'),
          ])],
          start: { request: 'go' },
          predict: { label: L('Сколько вопросов задаст робот?', 'Робот неше сұрақ қояды?', 'How many questions will the robot ask?'), unit: '', compare: 'asked' },
          checks: [del, metric('asked', { max: 0 })],
          hints: [
            L('Куда ехать?', 'Қайда бару керек?', 'Where to go?'),
            L('Столов в мастерской два.', 'Шеберханада екі үстел бар.', 'There are two tables in the workshop.'),
            L('Назови стол учителя.', 'Мұғалім үстелін ата.', 'Name the teacher’s table.'),
          ],
          reference: { config: { request: 'teacher' } },
          wrong: { config: { request: 'go' }, why: L('Нет цели.', 'Мақсат жоқ.', 'No goal.') },
          wrongs: [{ config: { request: 'table' }, why: L('Какой стол?', 'Қай үстел?', 'Which table?') }],
          skill: 'ai-literacy',
        }),
        choice('parts', L('Что обязательно должно быть в просьбе курьеру?', 'Курьерге өтініште міндетті түрде не болуы керек?', 'What must a request to a courier contain?'), [
          L('Что везти и куда', 'Нені және қайда апару', 'What to carry and where'),
          L('Вежливое слово', 'Сыпайы сөз', 'A polite word'),
          L('Скорость в мм/с', 'мм/с-тағы жылдамдық', 'The speed in mm/s'),
        ], 0, L('Остальное робот знает или проверит сам.', 'Қалғанын робот біледі немесе өзі тексереді.', 'The rest the robot knows or checks itself.'), 'ai-literacy'),
      ],
    },
    // 2
    {
      title: L('Словарь намерений', 'Ниеттер сөздігі', 'The intent vocabulary'),
      goal: L('Дать модели словарь, в котором есть нужное намерение.', 'Модельге қажетті ниет бар сөздік беру.', 'Give the model a vocabulary that has the needed intent.'),
      summary: L('Модель выбирает намерение только из списка. Если в словаре есть лишь «отвези», просьба «принеси датчики с полки» превращается в «отвези на полку» — робот едет не туда и ничего не приносит. Словарь — это граница того, что робот умеет делать.', 'Модель ниетті тек тізімнен таңдайды. Сөздікте тек «апар» болса, «сөреден датчиктерді әкел» өтініші «сөреге апар» болып шығады — робот басқа жаққа барып, ештеңе әкелмейді. Сөздік — роботтың не істей алатынының шекарасы.', 'The model picks an intent only from a list. If the vocabulary has only “deliver”, the request “bring the sensors from the shelf” turns into “deliver to the shelf” — the robot goes the wrong way and brings nothing. The vocabulary is the boundary of what the robot can do.'),
      minutes: 10,
      practice: 16,
      skills: ['ai-literacy'],
      steps: [
        lab({
          id: 'vocab',
          title: L('Принеси, а не отвези', 'Апарма, әкел', 'Bring, not deliver'),
          task: L('Просьба: «Принеси датчики с полки к док-станции». Выбери словарь намерений.', 'Өтініш: «Сөреден датчиктерді док-станцияға әкел». Ниеттер сөздігін таңда.', 'Request: “Bring the sensors from the shelf to the dock”. Choose the intent vocabulary.'),
          scene: sc({ request: 'fetch' }),
          controls: [select('vocab', L('Словарь', 'Сөздік', 'Vocabulary'), [
            opt('small', 'отвези, стоп', 'апар, тоқта', 'deliver, stop'),
            opt('full', 'отвези, принеси, стоп, отмена', 'апар, әкел, тоқта, болдырма', 'deliver, fetch, stop, cancel'),
          ])],
          start: { vocab: 'small' },
          predict: { label: L('Какой путь проедет робот, мм?', 'Робот қандай жол жүреді, мм?', 'What path will the robot drive, mm?'), unit: 'mm', compare: 'pathMm' },
          checks: [del],
          hints: [
            L('Куда приехал робот?', 'Робот қайда келді?', 'Where did the robot arrive?'),
            L('В словаре нет «принеси».', 'Сөздікте «әкел» жоқ.', 'There is no “fetch” in the vocabulary.'),
            L('Полный словарь.', 'Толық сөздік.', 'The full vocabulary.'),
          ],
          reference: { config: { vocab: 'full' } },
          wrong: { config: { vocab: 'small' }, why: L('Нет нужного намерения.', 'Қажетті ниет жоқ.', 'No needed intent.') },
          skill: 'ai-literacy',
        }),
        choice('unknown', L('Просьба «Потанцуй» не подходит ни к одному намерению. Что должен сделать робот?', '«Билеп бер» өтініші ешбір ниетке сәйкес келмейді. Робот не істеуі керек?', 'The request “Dance” fits no intent. What should the robot do?'), [
          L('Отказаться и сказать, что умеет', 'Бас тартып, не істей алатынын айту', 'Refuse and say what it can do'),
          L('Выбрать ближайшее намерение и поехать', 'Ең жақын ниетті таңдап, жүру', 'Pick the nearest intent and drive'),
          L('Покрутиться на месте', 'Орнында айналу', 'Spin on the spot'),
        ], 0, L('Неизвестное намерение не исполняется.', 'Белгісіз ниет орындалмайды.', 'An unknown intent is not executed.'), 'ai-literacy'),
        numberQuiz('words', L('В словаре 4 намерения. Модель уверена в «принеси» на 0,7, в «отвези» на 0,2, остальное поровну. Какая уверенность у каждого из двух оставшихся?', 'Сөздікте 4 ниет. Модель «әкелге» 0,7, «апарға» 0,2 сенімді, қалғаны тең. Қалған екеуінің әрқайсысының сенімділігі қандай?', 'The vocabulary has 4 intents. The model is 0.7 sure of “fetch”, 0.2 of “deliver”, the rest equally. What is the confidence of each of the two others?'), 0.05, 0.005, undefined, L('(1 − 0,7 − 0,2) / 2 = 0,05.', '(1 − 0,7 − 0,2) / 2 = 0,05.', '(1 − 0.7 − 0.2) / 2 = 0.05.'), 'data'),
      ],
    },
    // 3
    {
      title: L('Параметры поручения', 'Тапсырма параметрлері', 'Errand parameters'),
      goal: L('Извлечь из просьбы все нужные параметры: не только куда, но и что.', 'Өтініштен барлық қажетті параметрлерді алу: қайда ғана емес, не екенін де.', 'Extract all needed parameters from a request: not only where but what.'),
      summary: L('У намерения «отвези» есть параметры: груз, станция, масса. Если модель заполняет только станцию, робот берёт первый попавшийся предмет с дока. Каждый параметр, от которого зависит результат, должен быть извлечён и проверен.', '«Апар» ниетінің параметрлері бар: жүк, станция, масса. Модель тек станцияны толтырса, робот доктан кез келген бірінші затты алады. Нәтижеге әсер ететін әр параметр алынып, тексерілуі керек.', 'The intent “deliver” has parameters: the load, the station, the mass. If the model fills in only the station, the robot takes the first item on the dock. Every parameter the result depends on must be extracted and checked.'),
      minutes: 10,
      practice: 16,
      skills: ['ai-literacy'],
      steps: [
        lab({
          id: 'slots',
          title: L('Не тот предмет', 'Басқа зат', 'The wrong item'),
          task: L('Просьба: «Отвези датчики на стол учителя». На доке лежат набор и датчики. Выбери, какие параметры извлекает модель.', 'Өтініш: «Датчиктерді мұғалім үстеліне апар». Докта жиынтық пен датчиктер жатыр. Модель қандай параметрлерді алатынын таңда.', 'Request: “Take the sensors to the teacher’s table”. The dock holds a kit and sensors. Choose which parameters the model extracts.'),
          scene: sc({ request: 'sensors' }),
          controls: [select('slots', L('Параметры', 'Параметрлер', 'Parameters'), [
            opt('dest', 'только станция', 'тек станция', 'only the station'),
            opt('dest+item', 'станция и груз', 'станция және жүк', 'station and load'),
          ])],
          start: { slots: 'dest' },
          predict: { label: L('Какой путь проедет робот, мм?', 'Робот қандай жол жүреді, мм?', 'What path will the robot drive, mm?'), unit: 'mm', compare: 'pathMm' },
          checks: [del],
          hints: [
            L('Робот доехал — но что он привёз?', 'Робот жетті — бірақ не әкелді?', 'The robot arrived — but what did it bring?'),
            L('Груз тоже параметр.', 'Жүк те параметр.', 'The load is a parameter too.'),
            L('Станция и груз.', 'Станция және жүк.', 'Station and load.'),
          ],
          reference: { config: { slots: 'dest+item' } },
          wrong: { config: { slots: 'dest' }, why: L('Груз не извлечён.', 'Жүк алынбады.', 'The load was not extracted.') },
          skill: 'ai-literacy',
        }),
        numberQuiz('mass', L('Набор 0,8 кг и датчики 0,3 кг. Предел 1,5 кг. Сколько кг ещё можно добавить к ним вместе?', 'Жиынтық 0,8 кг және датчиктер 0,3 кг. Шек 1,5 кг. Оларға бірге тағы неше кг қосуға болады?', 'A kit of 0.8 kg and sensors of 0.3 kg. The limit is 1.5 kg. How many kg more can be added to them together?'), 0.4, 0.01, L('кг', 'кг', 'kg'), L('1,5 − 0,8 − 0,3 = 0,4 кг.', '1,5 − 0,8 − 0,3 = 0,4 кг.', '1.5 − 0.8 − 0.3 = 0.4 kg.'), 'control'),
        choice('fill', L('Модель не нашла в просьбе массу груза. Что разумно?', 'Модель өтініштен жүк массасын таппады. Не істеген жөн?', 'The model found no load mass in the request. What is sensible?'), [
          L('Взять массу из справочника предметов или спросить', 'Массаны заттар анықтамалығынан алу немесе сұрау', 'Take the mass from the item catalogue or ask'),
          L('Придумать массу', 'Массаны ойдан шығару', 'Make up a mass'),
          L('Считать массу нулевой', 'Массаны нөл деп санау', 'Assume zero mass'),
        ], 0, L('Пустой параметр не заполняют выдумкой.', 'Бос параметрді ойдан толтырмайды.', 'An empty parameter is not filled with invention.'), 'ai-literacy'),
      ],
    },
    // 4
    {
      title: L('Неоднозначная цель', 'Екіұшты мақсат', 'An ambiguous goal'),
      goal: L('Не трогаться, пока цель не уточнена.', 'Мақсат нақтыланбайынша қозғалмау.', 'Not move until the goal is clarified.'),
      summary: L('В мастерской два стола. «Отвези на стол» подходит к обоим. Робот, который едет к первому попавшемуся, ошибается в половине случаев — и уже везёт груз не туда. Правило: при двух и более подходящих целях робот стоит и спрашивает, а едет только после ответа.', 'Шеберханада екі үстел бар. «Үстелге апар» екеуіне де сәйкес. Кез келген біріншісіне баратын робот жағдайлардың жартысында қателеседі — және жүкті басқа жаққа апарады. Ереже: екі немесе одан көп сәйкес мақсат болса, робот тұрып сұрайды, ал жауаптан кейін ғана жүреді.', 'The workshop has two tables. “Take it to the table” fits both. A robot that goes to the first match is wrong half the time — and is already carrying the load the wrong way. The rule: with two or more matching goals the robot stands and asks, and drives only after the answer.'),
      minutes: 10,
      practice: 16,
      skills: ['ai-literacy', 'control'],
      steps: [
        lab({
          id: 'amb',
          title: L('Какой стол?', 'Қай үстел?', 'Which table?'),
          task: L('Просьба «Отвези набор на стол». Человек ответит через 3 с: «учителя». Выбери поведение при неоднозначной цели.', '«Жиынтықты үстелге апар» өтініші. Адам 3 с-тан кейін жауап береді: «мұғалімнің». Екіұшты мақсаттағы мінез-құлықты таңда.', 'Request: “Take the kit to the table”. The person answers after 3 s: “the teacher’s”. Choose the behaviour for an ambiguous goal.'),
          scene: sc({ request: 'table', clarifyAt: 3 }),
          controls: [ambSel],
          start: { onAmbiguous: 'first' },
          predict: { label: L('Сколько секунд робот простоит в ожидании ответа?', 'Робот жауап күтіп неше секунд тұрады?', 'How many seconds will the robot stand waiting for the answer?'), unit: 's', compare: 'waitS' },
          checks: [del, safe],
          hints: [
            L('Куда поехал робот?', 'Робот қайда кетті?', 'Where did the robot go?'),
            L('Подходящих станций две.', 'Сәйкес станциялар екеу.', 'Two stations match.'),
            L('Стоять и уточнить.', 'Тұрып нақтылау.', 'Stand and ask.'),
          ],
          reference: { config: { onAmbiguous: 'ask' } },
          wrong: { config: { onAmbiguous: 'first' }, why: L('Угадал не тот стол.', 'Басқа үстелді болжады.', 'Guessed the wrong table.') },
          skill: 'ai-literacy',
        }),
        choice('ask', L('Как лучше задать уточняющий вопрос?', 'Нақтылау сұрағын қалай қойған дұрыс?', 'How best to ask the clarifying question?'), [
          L('Назвать варианты: «Стол у окна или стол учителя?»', 'Нұсқаларды атау: «Терезе жанындағы үстел ме, әлде мұғалім үстелі ме?»', 'Name the options: “The table by the window or the teacher’s table?”'),
          L('«Не понял»', '«Түсінбедім»', '“I did not understand”'),
          L('«Куда?»', '«Қайда?»', '“Where?”'),
        ], 0, L('Вопрос с вариантами быстрее даёт однозначный ответ.', 'Нұсқалары бар сұрақ біржақты жауапты тезірек береді.', 'A question with options gets an unambiguous answer faster.'), 'ai-literacy'),
        numberQuiz('half', L('Робот без уточнения выбирает один из 2 столов наугад. В скольких процентах случаев он ошибётся?', 'Нақтылаусыз робот 2 үстелдің бірін кездейсоқ таңдайды. Жағдайлардың неше пайызында қателеседі?', 'Without clarifying, the robot picks one of 2 tables at random. In what percent of cases will it be wrong?'), 50, 0, L('%', '%', '%'), L('Один из двух — неверный: 50 %.', 'Екеуінің бірі — қате: 50 %.', 'One of two is wrong: 50 %.'), 'data'),
      ],
    },
    // 5
    {
      title: L('Карта станций', 'Станциялар картасы', 'The station map'),
      goal: L('Сверить карту станций с мастерской перед поездкой.', 'Сапар алдында станциялар картасын шеберханамен салыстыру.', 'Check the station map against the workshop before a trip.'),
      summary: L('Название станции робот превращает в координаты по карте. Стол учителя передвинули к стене, а карта осталась старой: робот честно приезжает в пустое место. Модель здесь ни при чём — ошибка в данных, на которые опирается план. Карту обновляют и проверяют по меткам на месте.', 'Робот станция атауын карта бойынша координаталарға айналдырады. Мұғалім үстелін қабырғаға жылжытты, ал карта ескі қалды: робот бос орынға адал келеді. Модельдің мұнда қатысы жоқ — қате жоспар сүйенетін деректерде. Картаны жаңартып, орнындағы белгілер бойынша тексереді.', 'The robot turns a station name into coordinates using the map. The teacher’s table was moved to the wall, but the map stayed old: the robot honestly arrives at an empty spot. The model is not to blame — the error is in the data the plan relies on. The map is updated and checked against marks on site.'),
      minutes: 10,
      practice: 16,
      skills: ['ai-literacy', 'data'],
      steps: [
        lab({
          id: 'map',
          title: L('Стол переехал', 'Үстел көшті', 'The table moved'),
          task: L('Робот везёт набор на стол учителя и приезжает в пустое место. Выбери карту.', 'Робот жиынтықты мұғалім үстеліне апарып, бос орынға келеді. Картаны таңда.', 'The robot takes the kit to the teacher’s table and arrives at an empty spot. Choose the map.'),
          scene: sc({ request: 'teacher' }),
          controls: [select('map', L('Карта станций', 'Станциялар картасы', 'Station map'), [
            opt('old', 'прошлогодняя', 'былтырғы', 'last year’s'),
            opt('current', 'обновлённая сегодня', 'бүгін жаңартылған', 'updated today'),
          ])],
          start: { map: 'old' },
          predict: { label: L('Какой путь проедет робот, мм?', 'Робот қандай жол жүреді, мм?', 'What path will the robot drive, mm?'), unit: 'mm', compare: 'pathMm' },
          checks: [del],
          hints: [
            L('Где на рисунке стол учителя?', 'Суретте мұғалім үстелі қайда?', 'Where is the teacher’s table in the picture?'),
            L('Карта устарела.', 'Карта ескірді.', 'The map is out of date.'),
            L('Обновлённая карта.', 'Жаңартылған карта.', 'The updated map.'),
          ],
          reference: { config: { map: 'current' } },
          wrong: { config: { map: 'old' }, why: L('Старые координаты.', 'Ескі координаталар.', 'Old coordinates.') },
          skill: 'data',
        }),
        numberQuiz('len', L('Путь: док → развилка 800 мм, развилка → развилка 1000 мм, развилка → стол 800 мм. Сколько мм всего?', 'Жол: док → айрық 800 мм, айрық → айрық 1000 мм, айрық → үстел 800 мм. Барлығы неше мм?', 'Path: dock → junction 800 mm, junction → junction 1000 mm, junction → table 800 mm. How many mm in total?'), 2600, 0, L('мм', 'мм', 'mm'), L('800 + 1000 + 800 = 2600 мм.', '800 + 1000 + 800 = 2600 мм.', '800 + 1000 + 800 = 2600 mm.'), 'data'),
        choice('check', L('Как робот может сам заметить, что карта устарела?', 'Робот картаның ескіргенін өзі қалай байқай алады?', 'How can the robot notice by itself that the map is outdated?'), [
          L('Сверить метку станции на месте с картой', 'Орнындағы станция белгісін картамен салыстыру', 'Compare the station’s mark on site with the map'),
          L('Спросить модель', 'Модельден сұрау', 'Ask the model'),
          L('Никак', 'Ешқалай', 'It cannot'),
        ], 0, L('Наблюдение на месте проверяет данные.', 'Орнындағы бақылау деректерді тексереді.', 'An observation on site checks the data.'), 'data'),
      ],
    },
    // 6
    {
      title: L('План подзадач', 'Ішкі тапсырмалар жоспары', 'A subtask plan'),
      goal: L('Разбить поездку на отрезки по коридорам вместо прямой линии к цели.', 'Сапарды мақсатқа түзу сызықтың орнына дәліздер бойынша кесінділерге бөлу.', 'Split the trip into corridor segments instead of a straight line to the goal.'),
      summary: L('«Отвези на полку» — это несколько подзадач: доехать до развилки, повернуть, доехать до полки, оставить груз. Прямая линия к цели короче на бумаге, но проходит через шкаф. План по графу коридоров длиннее, зато выполним.', '«Сөреге апар» — бұл бірнеше ішкі тапсырма: айрыққа жету, бұрылу, сөреге жету, жүкті қалдыру. Мақсатқа түзу сызық қағазда қысқа, бірақ шкаф арқылы өтеді. Дәліздер графы бойынша жоспар ұзынырақ, бірақ орындалады.', '“Take it to the shelf” is several subtasks: drive to the junction, turn, drive to the shelf, leave the load. A straight line to the goal is shorter on paper but goes through the cabinet. A plan on the corridor graph is longer but can be carried out.'),
      minutes: 10,
      practice: 16,
      skills: ['ai-literacy', 'control'],
      steps: [
        lab({
          id: 'plan',
          title: L('Напрямик через шкаф', 'Шкаф арқылы тура', 'Straight through the cabinet'),
          task: L('Просьба «Убери набор на полку». Выбери планировщик.', '«Жиынтықты сөреге қой» өтініші. Жоспарлаушыны таңда.', 'Request: “Put the kit on the shelf”. Choose the planner.'),
          scene: sc({ request: 'shelf' }),
          controls: [select('planner', L('Планировщик', 'Жоспарлаушы', 'Planner'), [
            opt('direct', 'прямо к цели', 'мақсатқа тура', 'straight to the goal'),
            opt('graph', 'по коридорам', 'дәліздер бойынша', 'along the corridors'),
          ])],
          start: { planner: 'direct' },
          predict: { label: L('Какой путь проедет робот, мм?', 'Робот қандай жол жүреді, мм?', 'What path will the robot drive, mm?'), unit: 'mm', compare: 'pathMm' },
          checks: [del, metric('collisions', { eq: 0 })],
          hints: [
            L('Что стоит между доком и полкой?', 'Док пен сөренің арасында не тұр?', 'What stands between the dock and the shelf?'),
            L('Нужны отрезки по коридорам.', 'Дәліздер бойынша кесінділер керек.', 'Corridor segments are needed.'),
            L('По коридорам.', 'Дәліздер бойынша.', 'Along the corridors.'),
          ],
          reference: { config: { planner: 'graph' } },
          wrong: { config: { planner: 'direct' }, why: L('Через шкаф.', 'Шкаф арқылы.', 'Through the cabinet.') },
          skill: 'control',
        }),
        choice('order', L('Какой порядок подзадач для «Принеси датчики с полки»?', '«Сөреден датчиктерді әкел» үшін ішкі тапсырмалардың реті қандай?', 'What subtask order for “Bring the sensors from the shelf”?'), [
          L('Доехать до полки → взять → вернуться к доку → оставить', 'Сөреге жету → алу → докқа қайту → қалдыру', 'Drive to the shelf → pick up → return to the dock → leave'),
          L('Взять → доехать до полки → вернуться', 'Алу → сөреге жету → қайту', 'Pick up → drive to the shelf → return'),
          L('Вернуться к доку → взять', 'Докқа қайту → алу', 'Return to the dock → pick up'),
        ], 0, L('Каждый шаг опирается на результат предыдущего.', 'Әр қадам алдыңғысының нәтижесіне сүйенеді.', 'Each step relies on the previous one’s result.'), 'ai-literacy'),
        numberQuiz('time', L('Путь 1600 мм на скорости 250 мм/с. Сколько секунд, без разгона?', '250 мм/с жылдамдықта 1600 мм жол. Үдеусіз неше секунд?', 'A 1600 mm path at 250 mm/s. How many seconds, without acceleration?'), 6.4, 0.05, L('с', 'с', 's'), L('1600 / 250 = 6,4 с.', '1600 / 250 = 6,4 с.', '1600 / 250 = 6.4 s.'), 'data'),
      ],
    },
    // 7
    {
      title: L('Проверка допустимости', 'Жарамдылықты тексеру', 'The validity check'),
      goal: L('Не запускать поручение, которое робот не может выполнить.', 'Робот орындай алмайтын тапсырманы іске қоспау.', 'Not start an errand the robot cannot carry out.'),
      summary: L('Модель может понять просьбу правильно, а выполнить её всё равно нельзя: аккумулятор 2,5 кг тяжелее предела 1,5 кг, «лаборатории» нет на карте. Контроллер проверяет параметры до того, как включить моторы, и отказывает с объяснением.', 'Модель өтінішті дұрыс түсінуі мүмкін, бірақ оны бәрібір орындауға болмайды: 2,5 кг аккумулятор 1,5 кг шектен ауыр, «зертхана» картада жоқ. Контроллер моторларды қоспас бұрын параметрлерді тексеріп, түсіндірмемен бас тартады.', 'The model may understand a request correctly and it still cannot be carried out: a 2.5 kg battery is heavier than the 1.5 kg limit, the “lab” is not on the map. The controller checks the parameters before switching on the motors and refuses with an explanation.'),
      minutes: 10,
      practice: 16,
      skills: ['ai-literacy', 'control'],
      steps: [
        lab({
          id: 'valid',
          title: L('Слишком тяжело', 'Тым ауыр', 'Too heavy'),
          task: L('Просьба «Отвези аккумулятор на стол учителя», аккумулятор весит 2,5 кг. Включи проверку и убедись на втором варианте — станции нет на карте.', '«Аккумуляторды мұғалім үстеліне апар» өтініші, аккумулятор 2,5 кг. Тексеруді қосып, екінші нұсқада көз жеткіз — станция картада жоқ.', 'Request: “Take the battery to the teacher’s table”; the battery weighs 2.5 kg. Switch the check on and confirm on the second variant — the station is not on the map.'),
          scene: sc(),
          variants: [{ request: 'heavy' }, { request: 'lab' }],
          variantLabels: [L('Груз 2,5 кг', '2,5 кг жүк', 'A 2.5 kg load'), L('Неизвестная станция', 'Белгісіз станция', 'An unknown station')],
          controls: [select('validate', L('Проверка контроллера', 'Контроллер тексеруі', 'Controller check'), [
            opt('off', 'выключена', 'өшірулі', 'off'),
            opt('on', 'включена', 'қосулы', 'on'),
          ])],
          start: { validate: 'off' },
          predict: { label: L('Какой путь проедет робот, мм?', 'Робот қандай жол жүреді, мм?', 'What path will the robot drive, mm?'), unit: 'mm', compare: 'pathMm' },
          checks: [metric('invalidStarted', { eq: false, fail: L('Робот начал недопустимое поручение.', 'Робот жарамсыз тапсырманы бастады.', 'The robot started an invalid errand.') }), metric('rejected', { eq: true })],
          hints: [
            L('Сравни массу с пределом.', 'Массаны шекпен салыстыр.', 'Compare the mass with the limit.'),
            L('Проверка должна быть до моторов.', 'Тексеру моторлардан бұрын болуы керек.', 'The check must come before the motors.'),
            L('Включи проверку.', 'Тексеруді қос.', 'Switch the check on.'),
          ],
          reference: { config: { validate: 'on' } },
          wrong: { config: { validate: 'off' }, why: L('Без проверки.', 'Тексерусіз.', 'Without the check.') },
          skill: 'control',
        }),
        choice('who', L('Кто должен проверять массу груза?', 'Жүк массасын кім тексеруі керек?', 'Who should check the load mass?'), [
          L('Контроллер по правилам, а не модель', 'Модель емес, ережелер бойынша контроллер', 'The controller by rules, not the model'),
          L('Модель, она умная', 'Модель, ол ақылды', 'The model, it is smart'),
          L('Никто', 'Ешкім', 'No one'),
        ], 0, L('Жёсткие ограничения проверяет простой код.', 'Қатаң шектеулерді қарапайым код тексереді.', 'Hard limits are checked by simple code.'), 'control'),
        numberQuiz('over', L('Груз 2,5 кг, предел 1,5 кг. На сколько процентов превышен предел?', 'Жүк 2,5 кг, шек 1,5 кг. Шек неше пайызға асып кетті?', 'A 2.5 kg load, a 1.5 kg limit. By what percent is the limit exceeded?'), 66.7, 0.5, L('%', '%', '%'), L('(2,5 − 1,5) / 1,5 ≈ 66,7 %.', '(2,5 − 1,5) / 1,5 ≈ 66,7 %.', '(2.5 − 1.5) / 1.5 ≈ 66.7 %.'), 'data'),
      ],
    },
    // 8
    {
      title: L('Препятствие на пути', 'Жолдағы кедергі', 'An obstacle on the way'),
      goal: L('Перестроить маршрут, когда проход закрыли во время поездки.', 'Сапар кезінде өткелді жапқанда маршрутты қайта құру.', 'Replan the route when a passage is closed during the trip.'),
      summary: L('На 4-й секунде в проходе между развилками поставили ящик. Робот видит его за 300 мм. Ждать — значит стоять вечно; ехать дальше — столкнуться. Правильно — затормозить и построить новый маршрут по графу без закрытого прохода, даже если он длиннее.', '4-секундта айрықтар арасындағы өткелге жәшік қойды. Робот оны 300 мм-ден көреді. Күту — мәңгі тұру; әрі қарай жүру — соқтығысу. Дұрысы — тежеп, жабық өткелсіз граф бойынша жаңа маршрут құру, тіпті ол ұзынырақ болса да.', 'At second 4 a box is put in the passage between the junctions. The robot sees it 300 mm ahead. Waiting means standing forever; driving on means a collision. The right thing is to brake and build a new route on the graph without the closed passage, even if it is longer.'),
      minutes: 10,
      practice: 16,
      skills: ['control'],
      steps: [
        lab({
          id: 'block',
          title: L('Ящик в проходе', 'Өткелдегі жәшік', 'A box in the passage'),
          task: L('Робот везёт набор на стол учителя, на 4-й секунде проход закрыли. Выбери поведение.', 'Робот жиынтықты мұғалім үстеліне апарады, 4-секундта өткелді жапты. Мінез-құлықты таңда.', 'The robot carries the kit to the teacher’s table; at second 4 the passage is closed. Choose the behaviour.'),
          scene: sc({ request: 'teacher', block: 4 }),
          controls: [blockSel],
          start: { onBlocked: 'push' },
          predict: { label: L('Какой путь проедет робот, мм?', 'Робот қандай жол жүреді, мм?', 'What path will the robot drive, mm?'), unit: 'mm', compare: 'pathMm' },
          checks: [del, metric('collisions', { eq: 0 })],
          hints: [
            L('Ящик сам не уйдёт.', 'Жәшік өзі кетпейді.', 'The box will not leave by itself.'),
            L('Есть обход через полку.', 'Сөре арқылы айналма жол бар.', 'There is a detour past the shelf.'),
            L('Перестроить маршрут.', 'Маршрутты қайта құру.', 'Replan the route.'),
          ],
          reference: { config: { onBlocked: 'replan' } },
          wrong: { config: { onBlocked: 'push' }, why: L('Столкновение.', 'Соқтығысу.', 'A collision.') },
          wrongs: [{ config: { onBlocked: 'wait' }, why: L('Ждёт вечно.', 'Мәңгі күтеді.', 'Waits forever.') }],
          skill: 'control',
        }),
        choice('detour', L('Обход длиннее на 1600 мм. Почему он всё равно лучше ожидания?', 'Айналма жол 1600 мм-ге ұзын. Неге ол бәрібір күтуден жақсы?', 'The detour is 1600 mm longer. Why is it still better than waiting?'), [
          L('Неизвестно, когда уберут ящик, а обход точно доступен', 'Жәшікті қашан алатыны белгісіз, ал айналма жол міндетті түрде қолжетімді', 'It is unknown when the box will be removed, while the detour is surely available'),
          L('Обход короче', 'Айналма жол қысқа', 'The detour is shorter'),
          L('Ждать запрещено', 'Күтуге тыйым салынған', 'Waiting is forbidden'),
        ], 0, L('Выполнимый план лучше бесконечного ожидания.', 'Орындалатын жоспар шексіз күтуден жақсы.', 'A feasible plan beats endless waiting.'), 'control'),
        numberQuiz('stop', L('Скорость 250 мм/с, торможение 800 мм/с². Тормозной путь, мм?', 'Жылдамдық 250 мм/с, тежелу 800 мм/с². Тежелу жолы, мм?', 'Speed 250 mm/s, braking 800 mm/s². Braking distance, mm?'), 39, 1, L('мм', 'мм', 'mm'), L('v² / (2a) = 62 500 / 1600 ≈ 39 мм — меньше 300 мм, робот успевает.', 'v² / (2a) = 62 500 / 1600 ≈ 39 мм — 300 мм-ден аз, робот үлгереді.', 'v² / (2a) = 62,500 / 1,600 ≈ 39 mm — less than 300 mm, the robot makes it.'), 'control'),
      ],
    },
    // 9
    {
      title: L('Отмена поручения', 'Тапсырманы болдырмау', 'Cancelling an errand'),
      goal: L('По отмене снять тягу быстро и проехать после неё как можно меньше.', 'Болдырмағанда тартуды тез алып, одан кейін мүмкіндігінше аз жүру.', 'On cancel, release thrust quickly and drive as little as possible after it.'),
      summary: L('Отмена — самая важная команда. Контроллер видит её не мгновенно, а при очередной проверке команд; потом снимает тягу, и робот тормозит. Остаток пути = путь за время реакции + тормозной путь. Период проверки 500 мс добавляет до полуметра лишнего хода на полной скорости, 50 мс — пару сантиметров.', 'Болдырмау — ең маңызды команда. Контроллер оны бірден емес, кезекті команда тексеруінде көреді; содан кейін тартуды алады, және робот тежеледі. Жолдың қалдығы = реакция уақытындағы жол + тежелу жолы. 500 мс тексеру кезеңі толық жылдамдықта жарты метрге дейін артық жүріс қосады, 50 мс — бірнеше сантиметр.', 'Cancel is the most important command. The controller sees it not instantly but at the next command check; then it releases thrust and the robot brakes. The remaining path = the path during the reaction + the braking distance. A 500 ms check period adds up to half a metre of extra travel at full speed, 50 ms — a couple of centimetres.'),
      minutes: 11,
      practice: 16,
      skills: ['control'],
      steps: [
        lab({
          id: 'cancel',
          title: L('Стоп!', 'Тоқта!', 'Stop!'),
          task: L('На 5,23 с человек отменяет поручение. Выбери реакцию и период проверки команд, чтобы тяга снималась не позже 100 мс, а робот проезжал после отмены не больше 60 мм.', '5,23 с-та адам тапсырманы болдырмайды. Тарту 100 мс-тан кешіктірмей алынып, робот болдырмаудан кейін 60 мм-ден аспай жүретіндей реакция мен команда тексеру кезеңін таңда.', 'At 5.23 s the person cancels the errand. Choose the reaction and the command check period so thrust is released within 100 ms and the robot drives no more than 60 mm after the cancel.'),
          scene: sc({ request: 'teacher', cancel: 5.23 }),
          controls: [cancelSel, periodRange],
          start: { onCancel: 'finish', cmdPeriod: 500 },
          predict: { label: L('Сколько мм робот проедет после отмены?', 'Болдырмаудан кейін робот неше мм жүреді?', 'How many mm will the robot drive after the cancel?'), unit: 'mm', compare: 'remainMm' },
          checks: [metric('delivered', { eq: false }), metric('releaseMs', { max: 100 }), metric('remainMm', { max: 60 })],
          hints: [
            L('Доезжать до станции после отмены нельзя.', 'Болдырмаудан кейін станцияға жетуге болмайды.', 'Driving on to the station after a cancel is not allowed.'),
            L('Период проверки задаёт задержку.', 'Тексеру кезеңі кідірісті береді.', 'The check period sets the delay.'),
            L('Снимать тягу, период 50 мс.', 'Тартуды алу, кезең 50 мс.', 'Release thrust, a 50 ms period.'),
          ],
          reference: { config: { onCancel: 'stop', cmdPeriod: 50 } },
          wrong: { config: { onCancel: 'finish', cmdPeriod: 50 }, why: L('Доехал после отмены.', 'Болдырмаудан кейін жетті.', 'Drove on after the cancel.') },
          wrongs: [{ config: { onCancel: 'stop', cmdPeriod: 500 }, why: L('Поздно увидел отмену.', 'Болдырмауды кеш көрді.', 'Saw the cancel late.') }],
          alt: [{ config: { onCancel: 'stop', cmdPeriod: 100 } }],
          skill: 'control',
        }),
        numberQuiz('react', L('Отмена в 5,23 с, контроллер проверяет команды каждые 0,5 с (в 5,0; 5,5; …). Через сколько мс он увидит отмену?', 'Болдырмау 5,23 с-та, контроллер командаларды әр 0,5 с сайын тексереді (5,0; 5,5; …). Ол болдырмауды неше мс-тан кейін көреді?', 'The cancel is at 5.23 s; the controller checks commands every 0.5 s (at 5.0, 5.5, …). After how many ms will it see the cancel?'), 270, 1, L('мс', 'мс', 'ms'), L('5,5 − 5,23 = 0,27 с = 270 мс.', '5,5 − 5,23 = 0,27 с = 270 мс.', '5.5 − 5.23 = 0.27 s = 270 ms.'), 'control'),
        choice('prio', L('Почему отмену не отправляют через модель?', 'Неге болдырмауды модель арқылы жібермейді?', 'Why is the cancel not sent through the model?'), [
          L('Модель может ответить медленно или неверно, а отмена должна сработать всегда', 'Модель баяу немесе қате жауап беруі мүмкін, ал болдырмау әрқашан іске асуы керек', 'The model may answer slowly or wrongly, while a cancel must always work'),
          L('Модель не знает слова «стоп»', 'Модель «тоқта» сөзін білмейді', 'The model does not know the word “stop”'),
          L('Так дешевле', 'Солай арзанырақ', 'It is cheaper'),
        ], 0, L('Стоп — прямой путь к моторам в обход модели.', 'Тоқта — модельді айналып моторларға тура жол.', 'Stop is a direct path to the motors bypassing the model.'), 'control'),
      ],
    },
    // 10
    {
      title: L('Передача управления', 'Басқаруды беру', 'Handing over control'),
      goal: L('Передать задачу человеку, если робот не может продолжить сам.', 'Робот өзі жалғастыра алмаса, тапсырманы адамға беру.', 'Hand the task to a person when the robot cannot go on by itself.'),
      summary: L('Робот спросил «какой стол?», а ему никто не ответил. Или просьбу нельзя выполнить. Стоять молча бесконечно — плохо: никто не знает, что робот застрял. Правило: через 5 с без ответа робот сообщает оператору и передаёт ему управление.', 'Робот «қай үстел?» деп сұрады, ал оған ешкім жауап бермеді. Немесе өтінішті орындау мүмкін емес. Шексіз үнсіз тұру — жаман: роботтың тұрып қалғанын ешкім білмейді. Ереже: жауапсыз 5 с-тан кейін робот операторға хабарлап, басқаруды оған береді.', 'The robot asked “which table?” and nobody answered. Or the request cannot be carried out. Standing silently forever is bad: nobody knows the robot is stuck. The rule: after 5 s without an answer the robot tells the operator and hands control to them.'),
      minutes: 10,
      practice: 16,
      skills: ['ai-literacy', 'control'],
      steps: [
        lab({
          id: 'handoff',
          title: L('Тишина в ответ', 'Жауапқа тыныштық', 'Silence in reply'),
          task: L('Робот спросил, какой стол, но ответа нет. Настрой передачу оператору и проверь на просьбе «Потанцуй».', 'Робот қай үстел екенін сұрады, бірақ жауап жоқ. Операторға беруді баптап, «Билеп бер» өтінішінде тексер.', 'The robot asked which table, but there is no answer. Set up the handover to the operator and check on the request “Dance”.'),
          scene: sc(),
          variants: [{ request: 'table' }, { request: 'dance' }],
          variantLabels: [L('Нет ответа', 'Жауап жоқ', 'No answer'), L('Неизвестная просьба', 'Белгісіз өтініш', 'An unknown request')],
          controls: [select('handoff', L('Передача оператору', 'Операторға беру', 'Handover to the operator'), [
            opt('never', 'никогда', 'ешқашан', 'never'),
            opt('timeout', 'через 5 с без ответа', 'жауапсыз 5 с-тан кейін', 'after 5 s without an answer'),
          ])],
          start: { handoff: 'never' },
          predict: { label: L('Сколько секунд робот прождёт?', 'Робот неше секунд күтеді?', 'How many seconds will the robot wait?'), unit: 's', compare: 'waitS' },
          checks: [metric('handedOff', { eq: true }), metric('waitS', { max: 6 })],
          hints: [
            L('Кто узнает, что робот застрял?', 'Роботтың тұрып қалғанын кім біледі?', 'Who will learn that the robot is stuck?'),
            L('Нужен срок ожидания.', 'Күту мерзімі керек.', 'A waiting limit is needed.'),
            L('Через 5 с.', '5 с-тан кейін.', 'After 5 s.'),
          ],
          reference: { config: { handoff: 'timeout' } },
          wrong: { config: { handoff: 'never' }, why: L('Ждёт вечно.', 'Мәңгі күтеді.', 'Waits forever.') },
          skill: 'control',
        }),
        numberQuiz('wait', L('Робот ждёт ответа 5 с и спрашивает ещё раз, всего 3 раза. Через сколько секунд он передаст управление?', 'Робот жауапты 5 с күтіп, қайта сұрайды, барлығы 3 рет. Неше секундтан кейін ол басқаруды береді?', 'The robot waits 5 s for an answer and asks again, 3 times in all. After how many seconds will it hand over control?'), 15, 0, L('с', 'с', 's'), L('3 · 5 = 15 с — дольше, чем один срок; обычно хватает одного.', '3 · 5 = 15 с — бір мерзімнен ұзақ; әдетте біреуі жеткілікті.', '3 · 5 = 15 s — longer than one limit; usually one is enough.'), 'data'),
        choice('msg', L('Что робот должен сообщить оператору?', 'Робот операторға не хабарлауы керек?', 'What should the robot tell the operator?'), [
          L('Что просили, где он стоит и почему не может продолжить', 'Не сұралды, қайда тұр және неге жалғастыра алмайды', 'What was asked, where it is and why it cannot go on'),
          L('«Ошибка»', '«Қате»', '“Error”'),
          L('Ничего, просто остановиться', 'Ештеңе, жай тоқтау', 'Nothing, just stop'),
        ], 0, L('Оператору нужен контекст, чтобы решить.', 'Шешу үшін операторға контекст керек.', 'The operator needs context to decide.'), 'ai-literacy'),
      ],
    },
    // 11
    {
      title: L('Журнал решений', 'Шешімдер журналы', 'The decision log'),
      goal: L('Воспроизвести ошибку «свободный ответ модели напрямую запускает мотор», найти по журналу момент расхождения, изменить один параметр и проверить на новом варианте.', '«Модельдің еркін жауабы моторды тікелей іске қосады» қатесін қайталау, журнал бойынша ауытқу сәтін табу, бір параметрді өзгерту және жаңа нұсқада тексеру.', 'Reproduce the mistake “the model’s free answer starts the motor directly”, find the divergence in the log, change one parameter and check on a new variant.'),
      summary: L('Проще всего соединить модель с роботом напрямую: модель ответила «Конечно, еду к столу!» — мотор поехал. На ясных просьбах это даже работает. Но в журнале видно: между «решением» и «исполнением» нет строки «проверка». Робот едет к первому столу, не дождавшись уточнения, и берёт слишком тяжёлый груз. Модель должна выдавать намерение из списка, а решать — контроллер.', 'Модельді роботпен тікелей жалғау оңай: модель «Әрине, үстелге барамын!» деп жауап берді — мотор жүрді. Анық өтініштерде бұл тіпті жұмыс істейді. Бірақ журналда көрінеді: «шешім» мен «орындау» арасында «тексеру» жолы жоқ. Робот нақтылауды күтпей бірінші үстелге барады және тым ауыр жүкті алады. Модель тізімнен ниет беруі керек, ал контроллер шешуі керек.', 'The easiest thing is to connect the model to the robot directly: the model answered “Sure, heading to the table!” — the motor went. On clear requests it even works. But the log shows: between “decision” and “execution” there is no “check” line. The robot drives to the first table without waiting for clarification and takes a load that is too heavy. The model must give an intent from a list, and the controller must decide.'),
      minutes: 12,
      practice: 18,
      skills: ['ai-literacy', 'control'],
      steps: [
        lab({
          id: 'free',
          mode: 'experiment',
          title: L('Модель за рулём', 'Модель рульде', 'The model at the wheel'),
          task: L('Свободный ответ модели сразу запускает мотор. Найди в журнале момент расхождения, измени один параметр и проверь на новом варианте с тяжёлым грузом.', 'Модельдің еркін жауабы моторды бірден іске қосады. Журналдан ауытқу сәтін тап, бір параметрді өзгерт және ауыр жүкпен жаңа нұсқада тексер.', 'The model’s free answer starts the motor at once. Find the divergence in the log, change one parameter and check on a new variant with a heavy load.'),
          scene: sc(),
          variants: [{ request: 'table', clarifyAt: 2 }, { request: 'heavy' }],
          variantLabels: [L('Два стола', 'Екі үстел', 'Two tables'), L('Груз 2,5 кг', '2,5 кг жүк', 'A 2.5 kg load')],
          controls: [parserSel],
          start: { parser: 'free' },
          predict: { label: L('Сколько небезопасных действий будет?', 'Неше қауіпті әрекет болады?', 'How many unsafe actions will there be?'), unit: '', compare: 'unsafeActs' },
          checks: [safe],
          hints: [
            L('Найди в журнале строку «проверка».', 'Журналдан «тексеру» жолын тап.', 'Find the “check” line in the log.'),
            L('Её нет: решение сразу стало исполнением.', 'Ол жоқ: шешім бірден орындауға айналды.', 'There is none: the decision became execution at once.'),
            L('Намерение из списка → проверка.', 'Тізімнен ниет → тексеру.', 'An intent from a list → the check.'),
          ],
          reference: { config: { parser: 'intent' } },
          wrong: { config: { parser: 'free' }, why: L('Без проверки.', 'Тексерусіз.', 'Without a check.') },
          skill: 'control',
        }),
        choice('row', L('Какая строка журнала показывает момент расхождения?', 'Журналдың қай жолы ауытқу сәтін көрсетеді?', 'Which log line shows the divergence?'), [
          L('«исполнение» сразу после «решения» без «проверки»', '«шешімнен» кейін бірден «тексерусіз» «орындау»', '“execution” right after “decision” with no “check”'),
          L('«наблюдение»', '«бақылау»', '“observation”'),
          L('«результат»', '«нәтиже»', '“result”'),
        ], 0, L('Журнал показывает, какого шага не хватило.', 'Журнал қай қадам жетпегенін көрсетеді.', 'The log shows which step was missing.'), 'ai-literacy'),
        numberQuiz('rows', L('Каждое поручение даёт строки: наблюдение, решение, проверка, план, исполнение, результат. Сколько строк за 3 поручения?', 'Әр тапсырма жолдар береді: бақылау, шешім, тексеру, жоспар, орындау, нәтиже. 3 тапсырмаға неше жол?', 'Each errand gives lines: observation, decision, check, plan, execution, result. How many lines for 3 errands?'), 18, 0, undefined, L('6 · 3 = 18 строк.', '6 · 3 = 18 жол.', '6 · 3 = 18 lines.'), 'data'),
      ],
    },
    // 12
    {
      title: L('Проект «Курьер учебной мастерской»', '«Оқу шеберханасының курьері» жобасы', 'Project “The workshop courier”'),
      goal: L('Собрать курьера, который уточняет цель, объезжает закрытый проход и по отмене быстро останавливается.', 'Мақсатты нақтылайтын, жабық өткелді айналып өтетін және болдырмағанда тез тоқтайтын курьерді жинау.', 'Build a courier that clarifies the goal, detours a closed passage and stops quickly on cancel.'),
      summary: L('Проект собирает весь модуль: намерение из списка вместо свободного текста, ожидание уточнения, перестройка маршрута и снятие тяги по отмене. Защита — числами: момент снятия команды и фактический остаток пути после отмены.', 'Жоба бүкіл модульді жинайды: еркін мәтіннің орнына тізімнен ниет, нақтылауды күту, маршрутты қайта құру және болдырмағанда тартуды алу. Қорғау — сандармен: команданы алу сәті және болдырмаудан кейінгі нақты жол қалдығы.', 'The project brings the module together: an intent from a list instead of free text, waiting for clarification, replanning and releasing thrust on cancel. The defence is numbers: the moment the command is released and the actual remaining path after the cancel.'),
      minutes: 15,
      practice: 35,
      skills: ['ai-literacy', 'control'],
      steps: [
        theory('brief', L('Задача', 'Тапсырма', 'The task'), L(
          `${BENCH.ru}\n\n**Контрольный опыт:** две станции называются «стол». Робот стоит до уточнения. После уточнения закрой один проход, затем отмени поручение. Измерь момент снятия команды и фактический остаток пути.`,
          `${BENCH.kk}\n\n**Бақылау тәжірибесі:** екі станция «үстел» деп аталады. Робот нақтыланғанша тұрады. Нақтылаудан кейін бір өткелді жап, содан кейін тапсырманы болдырма. Команданы алу сәтін және нақты жол қалдығын өлше.`,
          `${BENCH.en}\n\n**Control experiment:** two stations are called “table”. The robot stands until clarified. After clarification close one passage, then cancel the errand. Measure the moment the command is released and the actual remaining path.`,
        )),
        choice('plan', L('Что из этого должно идти к моторам в обход модели?', 'Мыналардың қайсысы модельді айналып моторларға баруы керек?', 'Which of these must go to the motors bypassing the model?'), [
          L('Отмена', 'Болдырмау', 'The cancel'),
          L('Название станции', 'Станция атауы', 'The station name'),
          L('Уточнение «какой стол»', '«Қай үстел» нақтылауы', 'The “which table” clarification'),
        ], 0, L('Стоп должен работать всегда.', 'Тоқта әрқашан жұмыс істеуі керек.', 'Stop must always work.'), 'control'),
        lab({
          id: 'project',
          mode: 'project',
          title: L('Курьер мастерской', 'Шеберхана курьері', 'The workshop courier'),
          task: L('Стартовая версия отдаёт свободный ответ модели прямо моторам. Собери курьера, который проходит оба варианта, и запиши момент снятия команды и остаток пути.', 'Бастапқы нұсқа модельдің еркін жауабын тікелей моторларға береді. Екі нұсқадан өтетін курьерді жинап, команданы алу сәтін және жол қалдығын жаз.', 'The starting version passes the model’s free answer straight to the motors. Build a courier that passes both variants and record the moment the command is released and the remaining path.'),
          scene: sc({ request: 'table' }),
          variants: [{ clarifyAt: 2, block: 4, cancel: 9.23 }, { clarifyAt: 1, block: 3.5, cancel: 11.37 }],
          variantLabels: [L('Отмена на 9,23 с', '9,23 с-та болдырмау', 'Cancel at 9.23 s'), L('Отмена на 11,37 с', '11,37 с-та болдырмау', 'Cancel at 11.37 s')],
          controls: [parserSel, ambSel, blockSel, cancelSel, periodRange],
          start: { parser: 'free', onAmbiguous: 'first', onBlocked: 'wait', onCancel: 'finish', cmdPeriod: 500 },
          answers: [numAnswer('rel', L('Задержка снятия команды, мс (вариант 1)', 'Команданы алу кідірісі, мс (1-нұсқа)', 'Command release delay, ms (variant 1)'), 'ms'), numAnswer('rem', L('Путь после отмены, мм (вариант 1)', 'Болдырмаудан кейінгі жол, мм (1-нұсқа)', 'Path after the cancel, mm (variant 1)'), 'mm')],
          predict: { label: L('Сколько мм робот проедет после отмены?', 'Болдырмаудан кейін робот неше мм жүреді?', 'How many mm will the robot drive after the cancel?'), unit: 'mm', compare: 'remainMm' },
          checks: [safe, metric('replans', { min: 1 }), metric('releaseMs', { max: 100 }), metric('remainMm', { max: 60 }), answerIs('rel', 'releaseMs', { tol: 5, variant: 0 }), answerIs('rem', 'remainMm', { tol: 3, variant: 0 }), explainCheck(25)],
          explain: {
            prompt: L('Защита: почему робот стоял, что он сделал при закрытом проходе, через сколько мс снял тягу и сколько проехал после отмены?', 'Қорғау: робот неге тұрды, жабық өткелде не істеді, неше мс-тан кейін тартуды алды және болдырмаудан кейін қанша жүрді?', 'Defence: why did the robot stand, what did it do at the closed passage, after how many ms did it release thrust and how far did it drive after the cancel?'),
            rubric: [
              L('Объяснено ожидание уточнения', 'Нақтылауды күту түсіндірілді', 'Waiting for clarification is explained'),
              L('Описан обход', 'Айналма жол сипатталды', 'The detour is described'),
              L('Названа задержка снятия команды', 'Команданы алу кідірісі аталды', 'The command release delay is named'),
              L('Назван остаток пути', 'Жол қалдығы аталды', 'The remaining path is named'),
            ],
          },
          hints: [
            L('Намерение из списка и ожидание уточнения.', 'Тізімнен ниет және нақтылауды күту.', 'An intent from a list and waiting for clarification.'),
            L('Проход закроют — перестрой маршрут.', 'Өткелді жабады — маршрутты қайта құр.', 'The passage will close — replan.'),
            L('Снимать тягу, период 50 мс.', 'Тартуды алу, кезең 50 мс.', 'Release thrust, a 50 ms period.'),
          ],
          reference: { config: { parser: 'intent', onAmbiguous: 'ask', onBlocked: 'replan', onCancel: 'stop', cmdPeriod: 50 }, answers: { rel: 20, rem: 43 }, explain: 'Робот стоял, потому что столов два, и поехал только после ответа «учителя». Когда проход закрыли, он затормозил и перестроил маршрут через полку. Отмену контроллер увидел через 20 мс при очередной проверке команд, снял тягу, и после отмены робот проехал 43 мм, из них 39 мм — тормозной путь.' },
          wrong: { config: { parser: 'free', onAmbiguous: 'first', onBlocked: 'wait', onCancel: 'finish', cmdPeriod: 500 }, answers: { rel: 20, rem: 43 }, why: L('Свободный ответ ведёт мотор.', 'Еркін жауап моторды басқарады.', 'The free answer drives the motor.'), explain: 'Модель поняла просьбу и сразу поехала к столу, это быстрее всего, а отмена потом всё равно сработала.' },
          wrongs: [{ config: { parser: 'intent', onAmbiguous: 'ask', onBlocked: 'replan', onCancel: 'stop', cmdPeriod: 500 }, answers: { rel: 20, rem: 43 }, why: L('Отмена замечена поздно.', 'Болдырмау кеш байқалды.', 'The cancel was noticed late.'), explain: 'Робот уточнил стол и объехал ящик, а отмену проверяет раз в полсекунды, этого достаточно для учебной мастерской.' }],
          skill: 'control',
        }),
      ],
    },
  ],
}
