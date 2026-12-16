/** G08 "Vibe coding and debugging" — the debug scene: a command counter with contact bounce, the learner's own tests run before and after the fix. */

import { type CounterOpts, counterCode } from '../../../lib/labs/scenes/debug'
import { L, type L3, type ModuleSrc, answerIs, choice, explainCheck, lab, metric, numAnswer, numberQuiz, select, theory, toggle } from '../lib'

const dbg = (extra: Record<string, unknown> = {}) => ({ kind: 'debug', ...extra })
const py = (o: CounterOpts) => ({ lang: 'python' as const, start: counterCode(o) })
const ok = (o: CounterOpts) => ({ config: { program: counterCode(o) } })
const bad = (o: CounterOpts, why: L3, more: Record<string, unknown> = {}) => ({ config: { program: counterCode(o) }, why, ...more })

type T = NonNullable<CounterOpts['tests']>[number]
const T_LATE: T = ['test_late', [[[200, 205, 330], 25, 2]]]
const T_ZERO: T = ['test_zero', [[[0, 5, 130], 25, 2]]]
const T_CHAIN: T = ['test_chain', [[[0, 20, 40, 300], 25, 3]]]

const RULE = L(
  '**Счётчик команд.** Кнопка робота дребезжит: одно нажатие приходит как два события с разницей в несколько миллисекунд. Правило: событие засчитывается, если с **последнего засчитанного** прошло не меньше окна подавления (25 мс).\n\n| События, мс | Окно | Засчитано |\n|---|---|---|\n| 0, 5, 130 | 25 | 0 и 130 → 2 |\n| 0, 20, 40, 300 | 25 | 0, 40, 300 → 3 |\n\nКод счётчика — учебный Python в ограниченной среде лаборатории: без сети и доступа к сайту, с пределами времени. Функция `count(times, window)` получает времена в мс. Свои проверки пиши как функции `def test_…():` с `assert`.',
  '**Командалар санағышы.** Робот батырмасы дірілдейді: бір басу бірнеше миллисекунд айырмашылықпен екі оқиға болып келеді. Ереже: **соңғы есептелгеннен** кейін басу терезесінен (25 мс) кем емес уақыт өтсе, оқиға есептеледі.\n\n| Оқиғалар, мс | Терезе | Есептелді |\n|---|---|---|\n| 0, 5, 130 | 25 | 0 және 130 → 2 |\n| 0, 20, 40, 300 | 25 | 0, 40, 300 → 3 |\n\nСанағыш коды — зертхананың шектеулі ортасындағы оқу Python-ы: желісіз және сайтқа қолжетімсіз, уақыт шектеулерімен. `count(times, window)` функциясы уақыттарды мс-пен алады. Өз тексерістеріңді `assert` бар `def test_…():` функциялары ретінде жаз.',
  '**Command counter.** The robot’s button bounces: one press arrives as two events a few milliseconds apart. The rule: an event counts if at least the suppression window (25 ms) has passed since the **last counted** one.\n\n| Events, ms | Window | Counted |\n|---|---|---|\n| 0, 5, 130 | 25 | 0 and 130 → 2 |\n| 0, 20, 40, 300 | 25 | 0, 40, 300 → 3 |\n\nThe counter code is teaching Python in the lab’s restricted environment: no network or site access, with time limits. The function `count(times, window)` takes times in ms. Write your checks as `def test_…():` functions with `assert`.',
)

export const G08: ModuleSrc = {
  code: 'G08',
  family: 'general',
  track: 'ai-lab-g08',
  icon: 'Hammer',
  color: 'var(--blk-operators)',
  title: L('Вайбкодинг и отладка', 'Вайбкодинг және жөндеу', 'Vibe coding and debugging'),
  description: L(
    'Отладка счётчика команд с дребезгом: воспроизводимый дефект, минимальный пример, ожидаемое поведение, чтение ошибки, тест до правки, две гипотезы ИИ, малая правка, проверка библиотеки и лишних изменений, повторный запуск и откат версии.',
    'Дірілі бар командалар санағышын жөндеу: қайталанатын ақау, ең аз мысал, күтілетін мінез, қатені оқу, түзетуге дейінгі тест, ЖИ-дің екі болжамы, шағын түзету, кітапхананы және артық өзгерістерді тексеру, қайта іске қосу және нұсқаны қайтару.',
    'Debugging a command counter with contact bounce: a reproducible defect, a minimal example, expected behaviour, reading an error, a test before the fix, two AI hypotheses, a small fix, checking a library and extra changes, rerunning and rolling back a version.',
  ),
  prerequisites: [],
  after: ['ai-lab-g07'],
  route: L('Создание программ с ИИ', 'ЖИ-мен бағдарлама жасау', 'Building programs with AI'),
  units: [L('Наблюдаем и строим модель', 'Бақылаймыз және модель құрамыз', 'Observe and model'), L('Собираем и программируем', 'Жинаймыз және бағдарламалаймыз', 'Build and program'), L('Испытываем и защищаем проект', 'Сынаймыз және жобаны қорғаймыз', 'Test and defend the project')],
  sim: 'debug: счётчик команд count(times, window) на учебном Python в ограниченной среде; видимые случаи, тесты ученика (def test_… с assert) на текущем коде и на коде до правки, скрытый набор из 8 случаев по правилу «окно от последнего засчитанного»; библиотека signals.debounce (окно в секундах); режимы библиотеки «Учебные ответы»: версии v1/v2/v3, две гипотезы ИИ, части патча; подсчёт изменённых строк',
  project: { pass: 'Свой тест падает на исходном счётчике и проходит после правки; все 8 скрытых случаев верны, в том числе 0, 5, 130 → 2 и 0, 20, 40, 300 → 3', catch: 'Исходный счётчик считает дребезг как две команды; «исправление» с окном от последнего события подавляет законное событие в 40 мс' },
  lessons: [
    // 1
    {
      title: L('Воспроизводимый дефект', 'Қайталанатын ақау', 'A reproducible defect'),
      goal: L('Найти вход, на котором счётчик каждый раз ошибается одинаково.', 'Санағыш әр жолы бірдей қателесетін кірісті табу.', 'Find an input on which the counter goes wrong the same way every time.'),
      summary: L('«Иногда считает лишнее» — не дефект, а жалоба. Дефект — вход, на котором ошибка повторяется при каждом запуске: «события 0 и 5 мс — счётчик даёт 2 вместо 1». С таким входом можно работать: показать, проверить, исправить.', '«Кейде артық санайды» — ақау емес, шағым. Ақау — әр іске қосқанда қате қайталанатын кіріс: «0 және 5 мс оқиғалары — санағыш 1-дің орнына 2 береді». Мұндай кіріспен жұмыс істеуге болады: көрсету, тексеру, түзету.', '“Sometimes counts extra” is a complaint, not a defect. A defect is an input on which the mistake repeats on every run: “events at 0 and 5 ms — the counter gives 2 instead of 1”. Such an input can be worked with: shown, checked, fixed.'),
      minutes: 10,
      practice: 15,
      skills: ['vibe-coding'],
      steps: [
        theory('rule', L('Правило счётчика', 'Санағыш ережесі', 'The counter rule'), RULE),
        lab({
          id: 'repro',
          title: L('Лишняя команда', 'Артық команда', 'An extra command'),
          task: L('Робот иногда выполняет команду дважды. Перебери входы и найди тот, на котором счётчик ошибается.', 'Робот кейде команданы екі рет орындайды. Кірістерді сұрыптап, санағыш қателесетінін тап.', 'The robot sometimes runs a command twice. Try the inputs and find one on which the counter is wrong.'),
          scene: dbg({ mode: 'repro', version: 'all', hidden: false, inputs: { clean: [0], two: [0, 300], bounce: [0, 5], late: [400, 405, 600] } }),
          controls: [select('input', L('Вход', 'Кіріс', 'Input'), [
            { value: 'clean', label: L('одно чистое нажатие: 0', 'бір таза басу: 0', 'one clean press: 0') },
            { value: 'two', label: L('два нажатия: 0, 300', 'екі басу: 0, 300', 'two presses: 0, 300') },
            { value: 'bounce', label: L('нажатие с дребезгом: 0, 5', 'дірілмен басу: 0, 5', 'a press with bounce: 0, 5') },
            { value: 'late', label: L('дребезг позже: 400, 405, 600', 'кейінгі діріл: 400, 405, 600', 'later bounce: 400, 405, 600') },
          ])],
          start: { input: 'clean' },
          predict: { label: L('Что насчитает счётчик на входе 0, 5?', '0, 5 кірісінде санағыш нені санайды?', 'What will the counter give on the input 0, 5?'), unit: '', compare: 'count' },
          checks: [metric('diverges', { eq: true, fail: L('На этом входе счётчик прав — дефект не воспроизведён.', 'Бұл кірісте санағыш дұрыс — ақау қайталанбады.', 'The counter is right on this input — the defect is not reproduced.') })],
          hints: [
            L('Чистые нажатия счётчик считает верно.', 'Таза басуларды санағыш дұрыс санайды.', 'The counter counts clean presses right.'),
            L('Нужен вход с двумя событиями ближе 25 мс.', '25 мс-тан жақын екі оқиғасы бар кіріс керек.', 'You need an input with two events closer than 25 ms.'),
            L('Выбери «нажатие с дребезгом».', '«Дірілмен басу»-ды таңда.', 'Choose “a press with bounce”.'),
          ],
          reference: { config: { input: 'bounce' } },
          wrong: { config: { input: 'two' }, why: L('Два настоящих нажатия посчитаны верно.', 'Екі нақты басу дұрыс саналды.', 'Two real presses are counted right.') },
          alt: [{ config: { input: 'late' } }],
          skill: 'vibe-coding',
        }),
        choice('report', L('Какое сообщение о дефекте полезнее?', 'Ақау туралы қай хабарлама пайдалырақ?', 'Which defect report is more useful?'), [
          L('«События 0 и 5 мс, окно 25: получено 2, ожидалось 1»', '«0 және 5 мс оқиғалары, терезе 25: 2 алынды, 1 күтілді»', '“Events 0 and 5 ms, window 25: got 2, expected 1”'),
          L('«Иногда глючит»', '«Кейде ақаулайды»', '“Sometimes glitches”'),
          L('«Кнопка плохая»', '«Батырма нашар»', '“The button is bad”'),
        ], 0, L('Вход, получено, ожидалось — три части воспроизводимого дефекта.', 'Кіріс, алынды, күтілді — қайталанатын ақаудың үш бөлігі.', 'Input, got, expected — the three parts of a reproducible defect.'), 'vibe-coding'),
      ],
    },
    // 2
    {
      title: L('Минимальный пример', 'Ең аз мысал', 'A minimal example'),
      goal: L('Сократить длинный журнал до самого короткого входа, на котором дефект ещё виден.', 'Ұзын журналды ақау әлі көрінетін ең қысқа кіріске дейін қысқарту.', 'Shrink a long log to the shortest input on which the defect still shows.'),
      summary: L('В журнале заезда семь событий, ошибка где-то среди них. Убирай события по одному и запускай снова: если ошибка осталась — событие было лишним. Минимальный пример понятен человеку и ИИ и сразу становится тестом.', 'Жарыс журналында жеті оқиға бар, қате солардың бір жерінде. Оқиғаларды бір-бірлеп алып тастап, қайта іске қос: қате қалса — оқиға артық болды. Ең аз мысал адамға да, ЖИ-ге де түсінікті және бірден тестке айналады.', 'The run log has seven events; the mistake is somewhere among them. Remove events one by one and rerun: if the mistake remains, the event was not needed. A minimal example is clear to a person and to AI and becomes a test at once.'),
      minutes: 10,
      practice: 15,
      skills: ['vibe-coding'],
      steps: [
        lab({
          id: 'minimal',
          title: L('Семь событий', 'Жеті оқиға', 'Seven events'),
          task: L('Оставь как можно меньше событий так, чтобы счётчик всё ещё ошибался.', 'Санағыш әлі қателесетіндей оқиғаларды мүмкіндігінше аз қалдыр.', 'Keep as few events as possible so that the counter still goes wrong.'),
          scene: dbg({ mode: 'repro', version: 'all', hidden: false, pool: [0, 130, 135, 400, 600, 605, 900] }),
          controls: [0, 130, 135, 400, 600, 605, 900].map((t, i) => toggle(`e${i}`, L(`событие ${t} мс`, `оқиға ${t} мс`, `event ${t} ms`))),
          start: { e0: true, e1: true, e2: true, e3: true, e4: true, e5: true, e6: true },
          predict: { label: L('Сколько команд насчитает счётчик на всём журнале?', 'Санағыш бүкіл журналда неше команда санайды?', 'How many commands will the counter give on the whole log?'), unit: '', compare: 'count' },
          checks: [metric('diverges', { eq: true, fail: L('Дефект пропал — вернул не то событие.', 'Ақау жоғалды — керек оқиғаны алып тастадың.', 'The defect vanished — you removed a needed event.') }), metric('events', { max: 2, fail: L('Пример ещё можно сократить.', 'Мысалды әлі қысқартуға болады.', 'The example can still be shortened.') })],
          hints: [
            L('Ошибку дают пары событий ближе 25 мс.', 'Қатені 25 мс-тан жақын оқиға жұптары береді.', 'The mistake comes from event pairs closer than 25 ms.'),
            L('Таких пар две: 130–135 и 600–605.', 'Мұндай жұп екеу: 130–135 және 600–605.', 'There are two such pairs: 130–135 and 600–605.'),
            L('Оставь только 130 и 135.', 'Тек 130 мен 135-ті қалдыр.', 'Keep only 130 and 135.'),
          ],
          reference: { config: { e0: false, e1: true, e2: true, e3: false, e4: false, e5: false, e6: false } },
          wrong: { config: { e0: true, e1: true, e2: true, e3: true, e4: true, e5: true, e6: true }, why: L('Пример не сокращён.', 'Мысал қысқартылмаған.', 'The example is not shortened.') },
          wrongs: [{ config: { e0: true, e1: true, e2: false, e3: false, e4: false, e5: false, e6: false }, why: L('Без пары дребезга дефекта нет.', 'Діріл жұбынсыз ақау жоқ.', 'Without a bounce pair there is no defect.') }],
          alt: [{ config: { e0: false, e1: false, e2: false, e3: false, e4: true, e5: true, e6: false } }],
          skill: 'vibe-coding',
        }),
        numberQuiz('halving', L('Журнал из 64 событий делят пополам и проверяют половину с ошибкой. Сколько делений до одной пары?', '64 оқиғалық журналды екіге бөліп, қатесі бар жартысын тексереді. Бір жұпқа дейін неше бөлу?', 'A 64-event log is halved, keeping the half with the mistake. How many halvings to reach one pair?'), 5, 0, undefined, L('64 → 32 → 16 → 8 → 4 → 2: пять делений.', '64 → 32 → 16 → 8 → 4 → 2: бес бөлу.', '64 → 32 → 16 → 8 → 4 → 2: five halvings.'), 'vibe-coding'),
        choice('why-min', L('Зачем давать ИИ минимальный пример, а не весь журнал?', 'Неге ЖИ-ге бүкіл журнал емес, ең аз мысал беру керек?', 'Why give AI a minimal example rather than the whole log?'), [
          L('Причина видна сразу, и пример станет коротким тестом', 'Себеп бірден көрінеді және мысал қысқа тестке айналады', 'The cause shows at once and the example becomes a short test'),
          L('ИИ не читает длинные тексты', 'ЖИ ұзын мәтіндерді оқымайды', 'AI does not read long texts'),
          L('Так быстрее печатать', 'Солай жылдамырақ басу', 'It is faster to type'),
        ], 0, L('Лишние события прячут причину.', 'Артық оқиғалар себепті жасырады.', 'Extra events hide the cause.'), 'vibe-coding'),
      ],
    },
    // 3
    {
      title: L('Ожидаемое поведение', 'Күтілетін мінез', 'Expected behaviour'),
      goal: L('Посчитать по правилу, сколько команд должно быть на трёх входах, — до того, как править код.', 'Кодты түзетпес бұрын ереже бойынша үш кірісте неше команда болуы керек екенін санау.', 'Work out by the rule how many commands three inputs should give — before touching the code.'),
      summary: L('Без ожидаемого ответа нельзя сказать, что код ошибается. Правило отсчитывает окно от последнего засчитанного события. 0, 20, 40: 20 подавлено, а 40 — уже через 40 мс после засчитанного 0, поэтому засчитано.', 'Күтілетін жауапсыз код қателесетінін айту мүмкін емес. Ереже терезені соңғы есептелген оқиғадан санайды. 0, 20, 40: 20 басылды, ал 40 — есептелген 0-ден 40 мс кейін, сондықтан есептелді.', 'Without an expected answer you cannot say the code is wrong. The rule measures the window from the last counted event. 0, 20, 40: 20 is suppressed, but 40 is already 40 ms after the counted 0, so it counts.'),
      minutes: 11,
      practice: 15,
      skills: ['vibe-coding', 'data'],
      steps: [
        lab({
          id: 'expect',
          title: L('Сколько должно быть', 'Қанша болуы керек', 'How many there should be'),
          task: L('Окно 25 мс. Посчитай по правилу, сколько команд дают входы A, B и C. Шкала показывает события и окна после засчитанных.', 'Терезе 25 мс. Ереже бойынша A, B және C кірістері неше команда беретінін сана. Шкала оқиғаларды және есептелгеннен кейінгі терезелерді көрсетеді.', 'Window 25 ms. Work out by the rule how many commands inputs A, B and C give. The scale shows the events and the windows after counted ones.'),
          scene: dbg({ mode: 'expect', version: 'all', hidden: false, inputs: { a: [0, 5, 130], b: [0, 20, 40, 300], c: [0, 25, 50] } }),
          controls: [select('input', L('Вход', 'Кіріс', 'Input'), [
            { value: 'a', label: L('A: 0, 5, 130', 'A: 0, 5, 130', 'A: 0, 5, 130') },
            { value: 'b', label: L('B: 0, 20, 40, 300', 'B: 0, 20, 40, 300', 'B: 0, 20, 40, 300') },
            { value: 'c', label: L('C: 0, 25, 50', 'C: 0, 25, 50', 'C: 0, 25, 50') },
          ])],
          start: { input: 'a' },
          answers: [numAnswer('ea', L('Ожидается для A', 'A үшін күтіледі', 'Expected for A')), numAnswer('eb', L('Ожидается для B', 'B үшін күтіледі', 'Expected for B')), numAnswer('ec', L('Ожидается для C', 'C үшін күтіледі', 'Expected for C'))],
          predict: { label: L('Сколько команд ожидается на входе A?', 'A кірісінде неше команда күтіледі?', 'How many commands are expected on input A?'), unit: '', compare: 'expected' },
          checks: [answerIs('ea', 'e_a'), answerIs('eb', 'e_b'), answerIs('ec', 'e_c')],
          hints: [
            L('A: 5 ближе 25 к нулю, 130 — далеко.', 'A: 5 нөлге 25-тен жақын, 130 — алыс.', 'A: 5 is within 25 of zero, 130 is far.'),
            L('B: окно считается от засчитанного 0, а не от подавленного 20.', 'B: терезе басылған 20-дан емес, есептелген 0-ден саналады.', 'B: the window runs from the counted 0, not the suppressed 20.'),
            L('C: «не меньше окна» — 25 мс уже засчитываются.', 'C: «терезеден кем емес» — 25 мс есептеледі.', 'C: “at least the window” — 25 ms already counts.'),
          ],
          reference: { config: { input: 'b' }, answers: { ea: 2, eb: 3, ec: 3 } },
          wrong: { config: { input: 'b' }, answers: { ea: 2, eb: 2, ec: 3 }, why: L('Окно отсчитано от подавленного события.', 'Терезе басылған оқиғадан саналды.', 'The window was measured from a suppressed event.') },
          wrongs: [{ config: { input: 'c' }, answers: { ea: 2, eb: 3, ec: 2 }, why: L('Ровно 25 мс — уже не меньше окна.', 'Дәл 25 мс — терезеден кем емес.', 'Exactly 25 ms is not less than the window.') }],
          skill: 'data',
        }),
        numberQuiz('d', L('События 0, 10, 20, 30, 300, окно 25. Сколько команд?', 'Оқиғалар 0, 10, 20, 30, 300, терезе 25. Неше команда?', 'Events 0, 10, 20, 30, 300, window 25. How many commands?'), 3, 0, undefined, L('0 засчитано; 10, 20 подавлены; 30 — через 30 мс после 0 — засчитано; 300 — засчитано.', '0 есептелді; 10, 20 басылды; 30 — 0-ден 30 мс кейін — есептелді; 300 — есептелді.', '0 counts; 10, 20 are suppressed; 30 is 30 ms after 0 — counts; 300 counts.'), 'data'),
        choice('from-what', L('От какого события отсчитывается окно подавления?', 'Басу терезесі қай оқиғадан саналады?', 'From which event is the suppression window measured?'), [
          L('От последнего засчитанного', 'Соңғы есептелгеннен', 'From the last counted one'),
          L('От любого последнего события', 'Кез келген соңғы оқиғадан', 'From any last event'),
          L('От начала записи', 'Жазба басынан', 'From the start of the record'),
        ], 0, L('Иначе длинный дребезг продлевает окно и съедает законные команды.', 'Әйтпесе ұзақ діріл терезені ұзартып, заңды командаларды жейді.', 'Otherwise a long bounce extends the window and eats legitimate commands.'), 'vibe-coding'),
      ],
    },
    // 4
    {
      title: L('Чтение стека ошибки', 'Қате стегін оқу', 'Reading the error'),
      goal: L('По сообщению об ошибке найти строку и причину падения и исправить её.', 'Қате хабарламасы бойынша құлау жолы мен себебін тауып, оны түзету.', 'Use the error message to find the line and cause of the crash and fix it.'),
      summary: L('Сообщение об ошибке говорит три вещи: тип (выход за границы списка), строку (4) и значения (индекс 3 при длине 3). Цикл обращается к times[i + 1], а у последнего элемента следующего нет. Читать сообщение быстрее, чем гадать.', 'Қате хабарламасы үш нәрсені айтады: түрі (тізім шегінен шығу), жолы (4) және мәндері (ұзындығы 3 кезінде индекс 3). Цикл times[i + 1]-ге жүгінеді, ал соңғы элементтің келесісі жоқ. Хабарламаны оқу болжаудан жылдамырақ.', 'An error message says three things: the type (out of the list bounds), the line (4) and the values (index 3 with length 3). The loop reads times[i + 1], and the last element has no next one. Reading the message is faster than guessing.'),
      minutes: 10,
      practice: 15,
      skills: ['vibe-coding'],
      steps: [
        lab({
          id: 'stack',
          title: L('Падение в цикле', 'Циклдағы құлау', 'A crash in the loop'),
          task: L('Версия счётчика от ИИ падает. Прочитай сообщение: строку и значения. Перепиши count по правилу «от последнего засчитанного».', 'ЖИ-дің санағыш нұсқасы құлайды. Хабарламаны оқы: жол мен мәндерді. count-ты «соңғы есептелгеннен» ережесі бойынша қайта жаз.', 'The AI version of the counter crashes. Read the message: the line and the values. Rewrite count by the rule “from the last counted”.'),
          scene: dbg({ cases: [[[0, 5, 130], 25], [[200, 205, 330], 25]], hidden: false }),
          program: py({ v: 'index' }),
          predict: { label: L('Сколько команд вернёт программа на 0, 5, 130 (−1, если упадёт)?', 'Бағдарлама 0, 5, 130-да неше команда қайтарады (құласа −1)?', 'How many commands will the program return on 0, 5, 130 (−1 if it crashes)?'), unit: '', compare: 'count' },
          checks: [metric('crashed', { eq: false, fail: L('Программа всё ещё падает.', 'Бағдарлама әлі құлайды.', 'The program still crashes.') }), metric('visibleOk', { eq: true })],
          hints: [
            L('Индекс 3 при длине 3: такого элемента нет.', 'Ұзындығы 3 кезінде индекс 3: мұндай элемент жоқ.', 'Index 3 with length 3: there is no such element.'),
            L('Сравнивать нужно с последним засчитанным, а не со следующим.', 'Келесімен емес, соңғы есептелгенмен салыстыру керек.', 'Compare with the last counted, not with the next.'),
            L('n = 0; last = None; for t in times: if last == None or t - last >= window: n += 1; last = t', 'n = 0; last = None; for t in times: if last == None or t - last >= window: n += 1; last = t', 'n = 0; last = None; for t in times: if last == None or t - last >= window: n += 1; last = t'),
          ],
          reference: ok({ v: 'ok' }),
          wrong: bad({ v: 'index' }, L('Выход за границы списка.', 'Тізім шегінен шығу.', 'Out of the list bounds.')),
          skill: 'vibe-coding',
        }),
        choice('parts', L('Что в сообщении об ошибке важнее всего прочитать первым?', 'Қате хабарламасында ең алдымен не оқу маңызды?', 'What is most important to read first in an error message?'), [
          L('Тип ошибки и номер строки', 'Қате түрі және жол нөмірі', 'The error type and the line number'),
          L('Цвет текста', 'Мәтін түсі', 'The text colour'),
          L('Время запуска', 'Іске қосу уақыты', 'The run time'),
        ], 0, L('Тип говорит «что», строка — «где».', 'Түрі «не» дейді, жол — «қайда».', 'The type says “what”, the line “where”.'), 'vibe-coding'),
        numberQuiz('idx', L('Список из 5 элементов. Какой наибольший допустимый индекс?', '5 элементтен тұратын тізім. Ең үлкен рұқсат етілген индекс қандай?', 'A list of 5 elements. What is the largest valid index?'), 4, 0, undefined, L('Индексы с 0: 0…4.', 'Индекстер 0-ден: 0…4.', 'Indices from 0: 0…4.'), 'vibe-coding'),
      ],
    },
    // 5
    {
      title: L('Тест до правки', 'Түзетуге дейінгі тест', 'A test before the fix'),
      goal: L('Написать тест, который падает на текущем счётчике, — до того, как его исправлять.', 'Ағымдағы санағышта құлайтын тестті оны түзетпес бұрын жазу.', 'Write a test that fails on the current counter — before fixing it.'),
      summary: L('Тест, который проходит и до, и после правки, ничего не доказывает. Сначала пишут тест на дефект и убеждаются, что он падает. Тогда после правки его успех означает, что дефект действительно исправлен.', 'Түзетуге дейін де, кейін де өтетін тест ештеңе дәлелдемейді. Алдымен ақауға тест жазып, оның құлайтынына көз жеткізеді. Сонда түзетуден кейін оның сәтті өтуі ақаудың шынымен түзетілгенін білдіреді.', 'A test that passes both before and after the fix proves nothing. First write a test for the defect and make sure it fails. Then its success after the fix means the defect is really fixed.'),
      minutes: 11,
      practice: 15,
      skills: ['vibe-coding'],
      steps: [
        lab({
          id: 'test-first',
          title: L('Тест, который падает', 'Құлайтын тест', 'A failing test'),
          task: L('В счётчике last = 0, и событие в 0 мс подавляется. Тест test_late проходит — он стартует с 200 мс. Добавь тест, который падает на этом коде. Сам счётчик пока не меняй.', 'Санағышта last = 0, ал 0 мс-тағы оқиға басылады. test_late тесті өтеді — ол 200 мс-тан басталады. Осы кодта құлайтын тест қос. Санағыштың өзін әзірге өзгертпе.', 'The counter has last = 0, and the event at 0 ms is suppressed. The test test_late passes — it starts at 200 ms. Add a test that fails on this code. Do not change the counter itself yet.'),
          scene: dbg({ cases: [[[200, 205, 330], 25]], hidden: false, before: counterCode({ v: 'init0' }) }),
          program: py({ v: 'init0', tests: [T_LATE] }),
          predict: { label: L('Сколько команд насчитает этот код на 0, 5, 130?', 'Бұл код 0, 5, 130-да неше команда санайды?', 'How many commands will this code give on 0, 5, 130?'), unit: '', compare: 'count' },
          checks: [metric('testFailsBefore', { eq: true, fail: L('Ни один тест не падает на текущем коде.', 'Ағымдағы кодта бірде-бір тест құламайды.', 'No test fails on the current code.') }), metric('crashed', { eq: false })],
          hints: [
            L('Дефект виден только когда первое событие в 0 мс.', 'Ақау тек бірінші оқиға 0 мс-та болғанда көрінеді.', 'The defect shows only when the first event is at 0 ms.'),
            L('Новая функция: def test_zero():', 'Жаңа функция: def test_zero():', 'A new function: def test_zero():'),
            L('assert count([0, 5, 130], 25) == 2', 'assert count([0, 5, 130], 25) == 2', 'assert count([0, 5, 130], 25) == 2'),
          ],
          reference: ok({ v: 'init0', tests: [T_LATE, T_ZERO] }),
          wrong: bad({ v: 'init0', tests: [T_LATE] }, L('Тест стартует с 200 мс и дефекта не видит.', 'Тест 200 мс-тан басталады және ақауды көрмейді.', 'The test starts at 200 ms and does not see the defect.')),
          skill: 'vibe-coding',
        }),
        choice('red-green', L('В каком порядке работать?', 'Қандай ретпен жұмыс істеу керек?', 'In what order to work?'), [
          L('тест падает → правка → тест проходит', 'тест құлайды → түзету → тест өтеді', 'test fails → fix → test passes'),
          L('правка → тест проходит', 'түзету → тест өтеді', 'fix → test passes'),
          L('тест не нужен', 'тест керек емес', 'no test needed'),
        ], 0, L('Падение до правки доказывает, что тест ловит дефект.', 'Түзетуге дейінгі құлау тесттің ақауды ұстайтынын дәлелдейді.', 'Failing before the fix proves the test catches the defect.'), 'vibe-coding'),
        choice('weak-test', L('Почему test_late не годится для этого дефекта?', 'Неге test_late бұл ақауға жарамайды?', 'Why is test_late no good for this defect?'), [
          L('Он проходит и на ошибочном коде', 'Ол қате кодта да өтеді', 'It passes on the wrong code too'),
          L('У него длинное имя', 'Оның аты ұзын', 'It has a long name'),
          L('Он медленный', 'Ол баяу', 'It is slow'),
        ], 0, L('Тест должен различать правильный и ошибочный код.', 'Тест дұрыс және қате кодты ажыратуы керек.', 'A test must tell right code from wrong.'), 'vibe-coding'),
      ],
    },
    // 6
    {
      title: L('Две гипотезы ИИ', 'ЖИ-дің екі болжамы', 'Two AI hypotheses'),
      goal: L('Проверить запуском две гипотезы ИИ о причине дефекта и выбрать ту, что объясняет все случаи.', 'ЖИ-дің ақау себебі туралы екі болжамын іске қосу арқылы тексеру және барлық жағдайды түсіндіретінін таңдау.', 'Check by running two AI hypotheses about the cause and pick the one that explains all cases.'),
      summary: L('ИИ предложил: 1) окно мало — увеличить до 200 мс; 2) начальное last = 0 подавляет событие в момент 0 — начать с None. Обе звучат правдоподобно. Первая «чинит» 0, 5, 130 ценой законной команды: при окне 200 подавлено и 130 мс.', 'ЖИ ұсынды: 1) терезе кішкентай — 200 мс-қа дейін үлкейту; 2) бастапқы last = 0 0 сәтіндегі оқиғаны басады — None-дан бастау. Екеуі де сенімді естіледі. Бірінші 0, 5, 130-ды заңды команда есебінен «жөндейді»: 200 терезесінде 130 мс та басылады.', 'AI suggested: 1) the window is small — raise it to 200 ms; 2) the initial last = 0 suppresses the event at 0 — start from None. Both sound plausible. The first “fixes” 0, 5, 130 at the cost of a legitimate command: with a 200 window 130 ms is suppressed too.'),
      minutes: 11,
      practice: 15,
      skills: ['vibe-coding'],
      steps: [
        lab({
          id: 'hyp',
          title: L('Какая гипотеза верна', 'Қай болжам дұрыс', 'Which hypothesis is right'),
          task: L('Примени каждую гипотезу и запусти скрытый набор из 8 случаев.', 'Әр болжамды қолданып, 8 жағдайдан тұратын жасырын жиынды іске қос.', 'Apply each hypothesis and run the hidden suite of 8 cases.'),
          scene: dbg({ mode: 'hyp', cases: [[[0, 5, 130], 25]] }),
          controls: [select('hypothesis', L('Гипотеза', 'Болжам', 'Hypothesis'), [
            { value: 'window', label: L('1: окно мало — сделать 200 мс', '1: терезе кіші — 200 мс жасау', '1: window too small — make it 200 ms') },
            { value: 'init', label: L('2: начальное last = 0 — начать с None', '2: бастапқы last = 0 — None-дан бастау', '2: initial last = 0 — start from None') },
          ])],
          start: { hypothesis: 'window' },
          predict: { label: L('Сколько скрытых случаев пройдёт гипотеза 1?', '1-болжам неше жасырын жағдайдан өтеді?', 'How many hidden cases will hypothesis 1 pass?'), unit: '', compare: 'hiddenPass' },
          checks: [metric('hiddenOk', { eq: true, fail: L('Гипотеза ломает другие случаи.', 'Болжам басқа жағдайларды бұзады.', 'The hypothesis breaks other cases.') })],
          hints: [
            L('При окне 200 подавлено и законное событие в 130 мс.', '200 терезесінде 130 мс-тағы заңды оқиға да басылады.', 'With a 200 window the legitimate event at 130 ms is suppressed too.'),
            L('Дефект только при старте в 0 мс.', 'Ақау тек 0 мс-тан басталғанда.', 'The defect is only when starting at 0 ms.'),
            L('Выбери гипотезу 2.', '2-болжамды таңда.', 'Choose hypothesis 2.'),
          ],
          reference: { config: { hypothesis: 'init' } },
          wrong: { config: { hypothesis: 'window' }, why: L('Окно 200 мс подавляет законные команды.', '200 мс терезе заңды командаларды басады.', 'A 200 ms window suppresses legitimate commands.') },
          skill: 'vibe-coding',
        }),
        choice('plausible', L('Как выбрать между двумя правдоподобными гипотезами?', 'Екі сенімді болжамның арасынан қалай таңдауға болады?', 'How to choose between two plausible hypotheses?'), [
          L('Проверить обе на одном наборе случаев', 'Екеуін бірдей жағдайлар жиынында тексеру', 'Check both on the same set of cases'),
          L('Взять первую', 'Біріншісін алу', 'Take the first'),
          L('Взять ту, что длиннее объяснена', 'Ұзағырақ түсіндірілгенін алу', 'Take the longer-explained one'),
        ], 0, L('Правдоподобие — не доказательство; запуск — доказательство.', 'Сенімділік — дәлел емес; іске қосу — дәлел.', 'Plausibility is not proof; running is.'), 'vibe-coding'),
        numberQuiz('lost', L('Окно 200 мс, нажатия каждые 150 мс в течение 3 с (20 нажатий). Сколько засчитает счётчик?', '200 мс терезе, басулар 3 с бойы әр 150 мс сайын (20 басу). Санағыш нешеуін есептейді?', 'A 200 ms window, presses every 150 ms for 3 s (20 presses). How many will the counter count?'), 10, 0, undefined, L('Засчитывается каждое второе: 0, 300, 600, … — 10 из 20.', 'Әр екіншісі есептеледі: 0, 300, 600, … — 20-дан 10.', 'Every second one counts: 0, 300, 600, … — 10 of 20.'), 'data'),
      ],
    },
    // 7
    {
      title: L('Выбор небольшой правки', 'Шағын түзетуді таңдау', 'Choosing a small fix'),
      goal: L('Исправить дефект минимальным изменением: тесты зелёные, скрытый набор пройден, изменено не больше трёх строк.', 'Ақауды ең аз өзгеріспен түзету: тесттер жасыл, жасырын жиын өтті, үш жолдан көп өзгертілмеген.', 'Fix the defect with a minimal change: tests green, the hidden suite passes, no more than three lines changed.'),
      summary: L('Малая правка легко проверить и откатить. Здесь хватает двух строк: last = None и условие «last == None or t − last ≥ window». Переписывать весь счётчик не нужно.', 'Шағын түзетуді тексеру және қайтару оңай. Мұнда екі жол жеткілікті: last = None және «last == None or t − last ≥ window» шарты. Бүкіл санағышты қайта жазу керек емес.', 'A small fix is easy to review and roll back. Two lines are enough here: last = None and the condition “last == None or t − last ≥ window”. No need to rewrite the whole counter.'),
      minutes: 11,
      practice: 15,
      skills: ['vibe-coding'],
      steps: [
        lab({
          id: 'small-fix',
          title: L('Две строки', 'Екі жол', 'Two lines'),
          task: L('test_zero падает. Исправь счётчик, изменив не больше трёх строк, чтобы прошли оба теста и скрытый набор.', 'test_zero құлайды. Үш жолдан көп өзгертпей, екі тест пен жасырын жиын өтетіндей санағышты түзет.', 'test_zero fails. Fix the counter changing no more than three lines so both tests and the hidden suite pass.'),
          scene: dbg({ cases: [[[0, 5, 130], 25]], base: counterCode({ v: 'init0', tests: [T_LATE, T_ZERO] }), before: counterCode({ v: 'init0' }) }),
          program: py({ v: 'init0', tests: [T_LATE, T_ZERO] }),
          predict: { label: L('Сколько строк нужно изменить?', 'Неше жолды өзгерту керек?', 'How many lines need changing?'), unit: '', compare: 'changedLines' },
          checks: [metric('testsOk', { eq: true, fail: L('Есть падающий тест.', 'Құлайтын тест бар.', 'A test fails.') }), metric('hiddenOk', { eq: true }), metric('changedLines', { max: 3, fail: L('Правка слишком большая.', 'Түзету тым үлкен.', 'The fix is too big.') })],
          hints: [
            L('Начальное значение last решает судьбу события в 0 мс.', 'last-тың бастапқы мәні 0 мс-тағы оқиғаның тағдырын шешеді.', 'The initial value of last decides the fate of the event at 0 ms.'),
            L('None означает «ещё ничего не засчитано».', 'None «әлі ештеңе есептелмеген» дегенді білдіреді.', 'None means “nothing counted yet”.'),
            L('last = None и if last == None or t - last >= window:', 'last = None және if last == None or t - last >= window:', 'last = None and if last == None or t - last >= window:'),
          ],
          reference: ok({ v: 'ok', tests: [T_LATE, T_ZERO] }),
          wrong: bad({ v: 'init0', tests: [T_LATE, T_ZERO] }, L('Дефект не исправлен.', 'Ақау түзетілмеген.', 'The defect is not fixed.')),
          wrongs: [bad({ v: 'big', tests: [T_LATE, T_ZERO] }, L('Окно 200 мс подавляет законные команды.', '200 мс терезе заңды командаларды басады.', 'A 200 ms window suppresses legitimate commands.'))],
          skill: 'vibe-coding',
        }),
        numberQuiz('review', L('Правка в 3 строки проверяется за 2 минуты, а каждая лишняя строка добавляет 40 с. Сколько минут займёт проверка правки в 30 строк?', '3 жолдық түзету 2 минутта тексеріледі, ал әр артық жол 40 с қосады. 30 жолдық түзетуді тексеру неше минут алады?', 'A 3-line fix takes 2 minutes to review, each extra line adds 40 s. How many minutes for a 30-line fix?'), 20, 0.1, L('мин', 'мин', 'min'), L('2 + 27 · 40 / 60 = 2 + 18 = 20 минут.', '2 + 27 · 40 / 60 = 2 + 18 = 20 минут.', '2 + 27 · 40 / 60 = 2 + 18 = 20 minutes.'), 'vibe-coding'),
        choice('small-why', L('Чем малая правка лучше большой при том же результате?', 'Бірдей нәтижеде шағын түзету үлкенінен немен жақсы?', 'Why is a small fix better than a big one with the same result?'), [
          L('Её легче проверить, понять и откатить', 'Оны тексеру, түсіну және қайтару оңай', 'It is easier to review, understand and roll back'),
          L('Она работает быстрее', 'Ол жылдамырақ жұмыс істейді', 'It runs faster'),
          L('Ничем', 'Ештеңемен', 'In nothing'),
        ], 0, L('Каждая лишняя строка — новый риск.', 'Әр артық жол — жаңа тәуекел.', 'Every extra line is a new risk.'), 'vibe-coding'),
      ],
    },
    // 8
    {
      title: L('Проверка библиотеки', 'Кітапхананы тексеру', 'Checking a library'),
      goal: L('Проверить по описанию библиотеки, в каких единицах функция ждёт параметр, и исправить вызов, предложенный ИИ.', 'Кітапхана сипаттамасы бойынша функция параметрді қандай бірлікте күтетінін тексеріп, ЖИ ұсынған шақыруды түзету.', 'Check from the library description which units a function expects and fix the call suggested by AI.'),
      summary: L('ИИ предложил готовую функцию signals.debounce(times, window). По описанию библиотеки окно задаётся в секундах, а времена — в миллисекундах. Передав 25, мы просим окно 25 секунд, и все события после первого пропадают.', 'ЖИ дайын signals.debounce(times, window) функциясын ұсынды. Кітапхана сипаттамасы бойынша терезе секундпен, ал уақыттар миллисекундпен беріледі. 25 берсек, 25 секундтық терезе сұраймыз және біріншіден кейінгі барлық оқиға жоғалады.', 'AI suggested a ready function signals.debounce(times, window). By the library description the window is in seconds while times are in milliseconds. Passing 25 asks for a 25-second window, and all events after the first vanish.'),
      minutes: 10,
      practice: 15,
      skills: ['vibe-coding'],
      steps: [
        theory('lib', L('Описание библиотеки', 'Кітапхана сипаттамасы', 'The library description'), L(
          '`signals.debounce(times_ms, window_s)` — возвращает список засчитанных времён. **times_ms** — времена событий в миллисекундах, **window_s** — окно подавления в **секундах**. Окно отсчитывается от последнего засчитанного события.',
          '`signals.debounce(times_ms, window_s)` — есептелген уақыттар тізімін қайтарады. **times_ms** — оқиғалар уақыты миллисекундпен, **window_s** — басу терезесі **секундпен**. Терезе соңғы есептелген оқиғадан саналады.',
          '`signals.debounce(times_ms, window_s)` — returns the list of counted times. **times_ms** — event times in milliseconds, **window_s** — the suppression window in **seconds**. The window runs from the last counted event.',
        )),
        lab({
          id: 'library',
          title: L('Секунды или миллисекунды', 'Секунд немесе миллисекунд', 'Seconds or milliseconds'),
          task: L('Счётчик на библиотеке считает 1 вместо 2. Сверь вызов с описанием и исправь.', 'Кітапханадағы санағыш 2-нің орнына 1 санайды. Шақыруды сипаттамамен салыстырып, түзет.', 'The library counter gives 1 instead of 2. Compare the call with the description and fix it.'),
          scene: dbg({ cases: [[[0, 5, 130], 25]] }),
          program: py({ v: 'lib-ms' }),
          predict: { label: L('Сколько команд насчитает вызов с окном 25?', '25 терезесімен шақыру неше команда санайды?', 'How many commands will the call with window 25 give?'), unit: '', compare: 'count' },
          checks: [metric('hiddenOk', { eq: true, fail: L('Окно передано не в тех единицах.', 'Терезе басқа бірлікте берілді.', 'The window is passed in the wrong units.') })],
          hints: [
            L('Окно в функции — в секундах.', 'Функциядағы терезе — секундпен.', 'The function’s window is in seconds.'),
            L('25 мс = 0,025 с.', '25 мс = 0,025 с.', '25 ms = 0.025 s.'),
            L('signals.debounce(times, window / 1000)', 'signals.debounce(times, window / 1000)', 'signals.debounce(times, window / 1000)'),
          ],
          reference: ok({ v: 'lib-s' }),
          wrong: bad({ v: 'lib-ms' }, L('Окно 25 секунд вместо 25 мс.', '25 мс орнына 25 секундтық терезе.', 'A 25-second window instead of 25 ms.')),
          alt: [ok({ v: 'ok' })],
          skill: 'vibe-coding',
        }),
        numberQuiz('sec', L('Сколько секунд в 25 мс?', '25 мс-та неше секунд?', 'How many seconds is 25 ms?'), 0.025, 0.0001, L('с', 'с', 's'), L('25 / 1000 = 0,025.', '25 / 1000 = 0,025.', '25 / 1000 = 0.025.'), 'data'),
        choice('trust', L('ИИ уверенно предложил функцию библиотеки. Что проверить?', 'ЖИ кітапхана функциясын сенімді ұсынды. Нені тексеру керек?', 'AI confidently suggested a library function. What to check?'), [
          L('Что функция существует и какие единицы и смысл у параметров', 'Функция бар екенін және параметрлердің бірліктері мен мағынасын', 'That the function exists and the units and meaning of its parameters'),
          L('Ничего, раз ИИ уверен', 'Ештеңе, ЖИ сенімді болғандықтан', 'Nothing, since AI is sure'),
          L('Только название', 'Тек атауын', 'Only the name'),
        ], 0, L('Описание библиотеки — источник фактов, а не память модели.', 'Кітапхана сипаттамасы — модель жады емес, фактілер көзі.', 'The library description is the source of facts, not the model’s memory.'), 'vibe-coding'),
      ],
    },
    // 9
    {
      title: L('Проверка лишних изменений', 'Артық өзгерістерді тексеру', 'Checking extra changes'),
      goal: L('Принять из патча только исправление дефекта, отклонив переименование и тихую смену сравнения.', 'Патчтан тек ақауды түзетуді қабылдап, қайта атауды және салыстырудың үнсіз өзгеруін қабылдамау.', 'Accept from the patch only the defect fix, rejecting a rename and a quiet change of the comparison.'),
      summary: L('ИИ вместе с исправлением переименовал переменную и заменил ≥ на >. Переименование безвредно, но раздувает правку. Смена сравнения меняет поведение: события ровно через 25 мс перестают засчитываться. Каждую часть проверяют отдельно.', 'ЖИ түзетумен бірге айнымалыны қайта атап, ≥-ні >-ге ауыстырды. Қайта атау зиянсыз, бірақ түзетуді үлкейтеді. Салыстыруды ауыстыру мінезді өзгертеді: дәл 25 мс-тан кейінгі оқиғалар есептелмейді. Әр бөлікті жеке тексереді.', 'Along with the fix AI renamed a variable and replaced ≥ with >. The rename is harmless but bloats the change. The comparison change alters behaviour: events exactly 25 ms apart stop counting. Each part is checked separately.'),
      minutes: 11,
      practice: 15,
      skills: ['vibe-coding'],
      steps: [
        theory('patch', L('Патч ИИ', 'ЖИ патчы', 'The AI patch'), L(
          '```\n# часть 1 — исправление\n-    last = 0\n+    last = None\n-        if t - last >= window:\n+        if last == None or t - last >= window:\n# часть 2 — переименование n → total (во всех строках)\n# часть 3 — сравнение\n-        if last == None or t - last >= window:\n+        if last == None or t - last > window:\n```',
          '```\n# 1-бөлік — түзету\n-    last = 0\n+    last = None\n-        if t - last >= window:\n+        if last == None or t - last >= window:\n# 2-бөлік — қайта атау n → total (барлық жолда)\n# 3-бөлік — салыстыру\n-        if last == None or t - last >= window:\n+        if last == None or t - last > window:\n```',
          '```\n# part 1 — the fix\n-    last = 0\n+    last = None\n-        if t - last >= window:\n+        if last == None or t - last >= window:\n# part 2 — rename n → total (in every line)\n# part 3 — comparison\n-        if last == None or t - last >= window:\n+        if last == None or t - last > window:\n```',
        )),
        lab({
          id: 'extra',
          title: L('Три части патча', 'Патчтың үш бөлігі', 'Three patch parts'),
          task: L('Все три части приняты. Оставь только то, что нужно для исправления: скрытый набор пройден, изменено не больше трёх строк.', 'Үш бөлік те қабылданды. Тек түзетуге керектіні қалдыр: жасырын жиын өтті, үш жолдан көп өзгертілмеген.', 'All three parts are accepted. Keep only what the fix needs: the hidden suite passes, no more than three lines changed.'),
          scene: dbg({ mode: 'patch', cases: [[[0, 25, 50], 25]] }),
          controls: [toggle('h1', L('Часть 1: исправление', '1-бөлік: түзету', 'Part 1: the fix')), toggle('h2', L('Часть 2: переименование', '2-бөлік: қайта атау', 'Part 2: rename')), toggle('h3', L('Часть 3: сравнение >', '3-бөлік: > салыстыру', 'Part 3: comparison >'))],
          start: { h1: true, h2: true, h3: true },
          predict: { label: L('Сколько строк меняет патч целиком?', 'Патч тұтасымен неше жолды өзгертеді?', 'How many lines does the whole patch change?'), unit: '', compare: 'changedLines' },
          checks: [metric('hiddenOk', { eq: true, fail: L('Поведение изменилось.', 'Мінез өзгерді.', 'The behaviour changed.') }), metric('changedLines', { max: 3, fail: L('В правке лишние строки.', 'Түзетуде артық жолдар бар.', 'The change has extra lines.') })],
          hints: [
            L('0, 25, 50 при «>» даёт 2 вместо 3.', '«>» кезінде 0, 25, 50 3-тің орнына 2 береді.', '0, 25, 50 with “>” gives 2 instead of 3.'),
            L('Переименование меняет почти все строки.', 'Қайта атау барлық дерлік жолды өзгертеді.', 'The rename changes almost every line.'),
            L('Оставь только часть 1.', 'Тек 1-бөлікті қалдыр.', 'Keep only part 1.'),
          ],
          reference: { config: { h1: true, h2: false, h3: false } },
          wrong: { config: { h1: true, h2: true, h3: true }, why: L('Лишние части: смена поведения и шум.', 'Артық бөліктер: мінездің өзгеруі және шу.', 'Extra parts: a behaviour change and noise.') },
          wrongs: [{ config: { h1: true, h2: false, h3: true }, why: L('Строгое сравнение теряет событие через 25 мс.', 'Қатаң салыстыру 25 мс-тан кейінгі оқиғаны жоғалтады.', 'The strict comparison loses the event 25 ms later.') }],
          skill: 'vibe-coding',
        }),
        choice('boundary', L('Почему граница «ровно 25 мс» важна для теста?', 'Неге «дәл 25 мс» шекарасы тест үшін маңызды?', 'Why does the “exactly 25 ms” boundary matter for a test?'), [
          L('На границе ≥ и > дают разный ответ', 'Шекарада ≥ мен > әртүрлі жауап береді', 'At the boundary ≥ and > give different answers'),
          L('Это случайное число', 'Бұл кездейсоқ сан', 'It is a random number'),
          L('Граница не важна', 'Шекара маңызды емес', 'The boundary does not matter'),
        ], 0, L('Граничные случаи ловят тихие изменения сравнений.', 'Шекаралық жағдайлар салыстырулардың үнсіз өзгерістерін ұстайды.', 'Boundary cases catch quiet comparison changes.'), 'vibe-coding'),
      ],
    },
    // 10
    {
      title: L('Повторный запуск', 'Қайта іске қосу', 'Rerunning'),
      goal: L('После правки прогнать весь набор случаев и найти, что «быстрое» исправление работает только для окна 25 мс.', 'Түзетуден кейін жағдайлардың бүкіл жиынын өткізіп, «жылдам» түзетудің тек 25 мс терезесі үшін жұмыс істейтінін табу.', 'After the fix run the whole set of cases and find that the “quick” fix only works for a 25 ms window.'),
      summary: L('ИИ исправил дефект так: last = −25. Тесты test_zero и test_late зелёные. Но −25 — это окно, вписанное числом: при окне 50 мс событие в 0 снова подавлено. Повторный запуск всего набора, а не одного нового теста, ловит такие подгонки.', 'ЖИ ақауды былай түзетті: last = −25. test_zero және test_late тесттері жасыл. Бірақ −25 — санмен жазылған терезе: 50 мс терезеде 0-дегі оқиға қайтадан басылады. Бір жаңа тестті емес, бүкіл жиынды қайта іске қосу мұндай бейімдеулерді ұстайды.', 'AI fixed the defect like this: last = −25. The tests test_zero and test_late are green. But −25 is the window written as a number: with a 50 ms window the event at 0 is suppressed again. Rerunning the whole suite, not just one new test, catches such fits.'),
      minutes: 10,
      practice: 15,
      skills: ['vibe-coding'],
      steps: [
        lab({
          id: 'rerun',
          title: L('Зелёные тесты', 'Жасыл тесттер', 'Green tests'),
          task: L('Тесты проходят, но скрытый набор — нет. Найди случай, который ломается, и исправь счётчик без подгонки под число.', 'Тесттер өтеді, бірақ жасырын жиын өтпейді. Бұзылатын жағдайды тауып, санағышты санға бейімдемей түзет.', 'The tests pass, but the hidden suite does not. Find the case that breaks and fix the counter without fitting a number.'),
          scene: dbg({ cases: [[[0, 30, 60], 50]], before: counterCode({ v: 'init0' }) }),
          program: py({ v: 'minus', tests: [T_LATE, T_ZERO] }),
          predict: { label: L('Сколько команд насчитает этот код на 0, 30, 60 с окном 50?', 'Бұл код 50 терезесімен 0, 30, 60-та неше команда санайды?', 'How many commands will this code give on 0, 30, 60 with window 50?'), unit: '', compare: 'count' },
          checks: [metric('hiddenOk', { eq: true, fail: L('Скрытый случай с окном 50 не проходит.', '50 терезесі бар жасырын жағдай өтпейді.', 'The hidden case with window 50 fails.') }), metric('testsOk', { eq: true })],
          hints: [
            L('Номер первого непрошедшего случая — 7: окно 50.', 'Бірінші өтпеген жағдай нөмірі — 7: терезе 50.', 'The first failing case is number 7: window 50.'),
            L('−25 работает только при окне 25.', '−25 тек 25 терезесінде жұмыс істейді.', '−25 works only with window 25.'),
            L('last = None и проверка last == None в условии.', 'last = None және шартта last == None тексерісі.', 'last = None and a last == None check in the condition.'),
          ],
          reference: ok({ v: 'ok', tests: [T_LATE, T_ZERO] }),
          wrong: bad({ v: 'minus', tests: [T_LATE, T_ZERO] }, L('Подгонка под окно 25.', '25 терезесіне бейімдеу.', 'A fit to window 25.')),
          skill: 'vibe-coding',
        }),
        choice('rerun-why', L('Зачем после правки запускать все тесты, а не только новый?', 'Түзетуден кейін неге тек жаңасын емес, барлық тестті іске қосу керек?', 'Why run all tests after a fix, not just the new one?'), [
          L('Правка могла сломать то, что работало раньше', 'Түзету бұрын жұмыс істегенді бұзуы мүмкін', 'The fix could break what worked before'),
          L('Так требует редактор', 'Мұны редактор талап етеді', 'The editor requires it'),
          L('Новый тест мог устать', 'Жаңа тест шаршауы мүмкін', 'The new test might be tired'),
        ], 0, L('Регрессия — поломка старого поведения новой правкой.', 'Регрессия — жаңа түзетумен ескі мінездің бұзылуы.', 'A regression is old behaviour broken by a new change.'), 'vibe-coding'),
        numberQuiz('w50', L('Окно 50 мс, события 0, 30, 60. Сколько команд по правилу?', '50 мс терезе, оқиғалар 0, 30, 60. Ереже бойынша неше команда?', 'A 50 ms window, events 0, 30, 60. How many commands by the rule?'), 2, 0, undefined, L('0 засчитано, 30 подавлено, 60 — через 60 мс после 0 — засчитано.', '0 есептелді, 30 басылды, 60 — 0-ден 60 мс кейін — есептелді.', '0 counts, 30 is suppressed, 60 is 60 ms after 0 — counts.'), 'data'),
      ],
    },
    // 11
    {
      title: L('Откат версии', 'Нұсқаны қайтару', 'Rolling back a version'),
      goal: L('Воспроизвести ошибку «исправление подавляет и второе законное событие», найти момент расхождения, откатить версию и проверить на новом варианте.', '«Түзету екінші заңды оқиғаны да басады» қатесін қайталау, ауытқу сәтін табу, нұсқаны қайтару және жаңа нұсқада тексеру.', 'Reproduce the mistake “the fix suppresses the second legitimate event too”, find the divergence, roll back the version and check on a new variant.'),
      summary: L('История: v1 считает всё (дребезг даёт лишнюю команду), v2 — окно от последнего засчитанного (верно), v3 — «улучшение» ИИ: окно от последнего любого события. На 0, 5, 130 v3 верна, но на 0, 20, 40, 300 подавленное 20 продлевает окно и законное 40 теряется. Правильное решение — откат к v2.', 'Тарих: v1 бәрін санайды (діріл артық команда береді), v2 — соңғы есептелгеннен терезе (дұрыс), v3 — ЖИ-дің «жақсартуы»: кез келген соңғы оқиғадан терезе. 0, 5, 130-да v3 дұрыс, бірақ 0, 20, 40, 300-де басылған 20 терезені ұзартады және заңды 40 жоғалады. Дұрыс шешім — v2-ге қайту.', 'History: v1 counts everything (bounce gives an extra command), v2 — the window from the last counted (right), v3 — the AI “improvement”: the window from the last event of any kind. On 0, 5, 130 v3 is right, but on 0, 20, 40, 300 the suppressed 20 extends the window and the legitimate 40 is lost. The right move is rolling back to v2.'),
      minutes: 12,
      practice: 16,
      skills: ['vibe-coding'],
      steps: [
        lab({
          id: 'rollback',
          mode: 'experiment',
          title: L('Пропавшая команда', 'Жоғалған команда', 'The vanished command'),
          task: L('Текущая версия v3 проходит контрольный опыт 0, 5, 130. Запусти второй вариант, найди событие, на котором ответы расходятся, и выбери версию, которая проходит оба и скрытый набор.', 'Ағымдағы v3 нұсқасы 0, 5, 130 бақылау тәжірибесінен өтеді. Екінші нұсқаны іске қосып, жауаптар алшақтайтын оқиғаны тап және екеуінен де, жасырын жиыннан да өтетін нұсқаны таңда.', 'The current version v3 passes the control experiment 0, 5, 130. Run the second variant, find the event where the answers diverge, and pick the version that passes both and the hidden suite.'),
          scene: dbg({ mode: 'versions' }),
          variants: [{ cases: [[[0, 5, 130], 25]] }, { cases: [[[0, 20, 40, 300], 25]] }],
          variantLabels: [L('0, 5, 130', '0, 5, 130', '0, 5, 130'), L('0, 20, 40, 300', '0, 20, 40, 300', '0, 20, 40, 300')],
          controls: [select('version', L('Версия', 'Нұсқа', 'Version'), [
            { value: 'all', label: L('v1: считать каждое событие', 'v1: әр оқиғаны санау', 'v1: count every event') },
            { value: 'ok', label: L('v2: окно от последнего засчитанного', 'v2: соңғы есептелгеннен терезе', 'v2: window from the last counted') },
            { value: 'raw', label: L('v3: окно от последнего события', 'v3: соңғы оқиғадан терезе', 'v3: window from the last event') },
          ])],
          start: { version: 'raw' },
          predict: { label: L('Сколько команд даст v3 на 0, 20, 40, 300?', 'v3 0, 20, 40, 300-да неше команда береді?', 'How many commands will v3 give on 0, 20, 40, 300?'), unit: '', compare: 'count' },
          checks: [metric('visibleOk', { eq: true, fail: L('Версия ошибается на этом варианте.', 'Нұсқа бұл нұсқада қателеседі.', 'The version is wrong on this variant.') }), metric('hiddenOk', { eq: true })],
          hints: [
            L('В v3 last = t стоит вне условия — для каждого события.', 'v3-те last = t шарттан тыс тұр — әр оқиға үшін.', 'In v3 last = t is outside the condition — for every event.'),
            L('Подавленное 20 сдвигает окно до 45, и 40 теряется.', 'Басылған 20 терезені 45-ке дейін жылжытады және 40 жоғалады.', 'The suppressed 20 shifts the window to 45 and 40 is lost.'),
            L('Откати к v2.', 'v2-ге қайт.', 'Roll back to v2.'),
          ],
          reference: { config: { version: 'ok' } },
          wrong: { config: { version: 'raw' }, why: L('v3 подавляет законное событие в 40 мс.', 'v3 40 мс-тағы заңды оқиғаны басады.', 'v3 suppresses the legitimate event at 40 ms.') },
          wrongs: [{ config: { version: 'all' }, why: L('v1 считает дребезг.', 'v1 дірілді санайды.', 'v1 counts the bounce.') }],
          skill: 'vibe-coding',
        }),
        choice('rollback-when', L('Когда откат лучше новой правки?', 'Қашан қайтару жаңа түзетуден жақсы?', 'When is a rollback better than a new fix?'), [
          L('Когда прошлая версия проходит все тесты, а новая сломала поведение', 'Өткен нұсқа барлық тесттен өтсе, ал жаңасы мінезді бұзса', 'When the previous version passes all tests and the new one broke behaviour'),
          L('Никогда', 'Ешқашан', 'Never'),
          L('Всегда', 'Әрқашан', 'Always'),
        ], 0, L('Откат возвращает проверенное состояние; новую правку делают потом, с тестом.', 'Қайтару тексерілген күйді қайтарады; жаңа түзетуді кейін, тестпен жасайды.', 'A rollback returns a checked state; the new fix comes later, with a test.'), 'vibe-coding'),
        numberQuiz('v3', L('v3, окно 25, события 0, 20, 40, 60, 300. Сколько команд насчитает v3 (правило даёт 3)?', 'v3, терезе 25, оқиғалар 0, 20, 40, 60, 300. v3 неше команда санайды (ереже 3 береді)?', 'v3, window 25, events 0, 20, 40, 60, 300. How many commands will v3 give (the rule gives 3)?'), 2, 0, undefined, L('v3: 0 засчитано, 20, 40, 60 подавлены цепочкой (каждое ближе 25 к предыдущему), 300 засчитано — 2.', 'v3: 0 есептелді, 20, 40, 60 тізбекпен басылды (әрқайсысы алдыңғысына 25-тен жақын), 300 есептелді — 2.', 'v3: 0 counts, 20, 40, 60 are suppressed in a chain (each within 25 of the previous), 300 counts — 2.'), 'data'),
      ],
    },
    // 12
    {
      title: L('Проект «Ремонт счётчика команд»', '«Командалар санағышын жөндеу» жобасы', 'Project “Repairing the command counter”'),
      goal: L('Воспроизвести двойное событие тестом, добиться его падения до исправления и успеха после — на трёх журналах и скрытом наборе.', 'Қос оқиғаны тестпен қайталау, оның түзетуге дейін құлауына және кейін сәтті өтуіне жету — үш журналда және жасырын жиында.', 'Reproduce the double event with a test, make it fail before the fix and pass after — on three logs and the hidden suite.'),
      summary: L('Полный цикл отладки: минимальный пример → ожидаемое поведение → тест, который падает → малая правка → все тесты и скрытый набор → защита данными. Тест остаётся в коде и сторожит дефект в будущих версиях.', 'Жөндеудің толық циклі: ең аз мысал → күтілетін мінез → құлайтын тест → шағын түзету → барлық тест пен жасырын жиын → деректермен қорғау. Тест кодта қалып, болашақ нұсқаларда ақауды күзетеді.', 'The full debugging cycle: a minimal example → expected behaviour → a failing test → a small fix → all tests and the hidden suite → a defence with data. The test stays in the code and guards against the defect in future versions.'),
      minutes: 15,
      practice: 35,
      skills: ['vibe-coding'],
      steps: [
        theory('brief', L('Задача', 'Тапсырма', 'The task'), L(
          `${RULE.ru}\n\n**Журналы:** A — 0, 5, 130 (дребезг); B — 0, 20, 40, 300 (длинный дребезг); C — 0, 25, 50 (ровно на границе окна).`,
          `${RULE.kk}\n\n**Журналдар:** A — 0, 5, 130 (діріл); B — 0, 20, 40, 300 (ұзақ діріл); C — 0, 25, 50 (дәл терезе шекарасында).`,
          `${RULE.en}\n\n**Logs:** A — 0, 5, 130 (bounce); B — 0, 20, 40, 300 (long bounce); C — 0, 25, 50 (exactly at the window boundary).`,
        )),
        choice('cycle', L('Что делать сразу после того, как дефект воспроизведён?', 'Ақау қайталанғаннан кейін бірден не істеу керек?', 'What to do right after the defect is reproduced?'), [
          L('Записать тест, который падает на текущем коде', 'Ағымдағы кодта құлайтын тестті жазу', 'Write a test that fails on the current code'),
          L('Сразу переписать весь код', 'Бүкіл кодты бірден қайта жазу', 'Rewrite all the code at once'),
          L('Увеличить окно', 'Терезені үлкейту', 'Raise the window'),
        ], 0, L('Тест закрепляет дефект до правки.', 'Тест ақауды түзетуге дейін бекітеді.', 'The test pins the defect before the fix.'), 'vibe-coding'),
        lab({
          id: 'project',
          mode: 'project',
          title: L('Ремонт счётчика', 'Санағышты жөндеу', 'Repairing the counter'),
          task: L('Стартовый счётчик считает каждое событие. Напиши тесты, которые на нём падают, исправь счётчик и защити решение: тесты до и после, журналы A, B, C, скрытый набор.', 'Бастапқы санағыш әр оқиғаны санайды. Онда құлайтын тесттер жаз, санағышты түзет және шешімді қорға: дейінгі және кейінгі тесттер, A, B, C журналдары, жасырын жиын.', 'The starting counter counts every event. Write tests that fail on it, fix the counter and defend the solution: tests before and after, logs A, B, C, the hidden suite.'),
          scene: dbg({ before: counterCode({ v: 'all' }) }),
          variants: [{ cases: [[[0, 5, 130], 25]] }, { cases: [[[0, 20, 40, 300], 25]] }, { cases: [[[0, 25, 50], 25]] }],
          variantLabels: [L('Журнал A', 'A журналы', 'Log A'), L('Журнал B', 'B журналы', 'Log B'), L('Журнал C', 'C журналы', 'Log C')],
          program: py({ v: 'all' }),
          checks: [metric('testFailsBefore', { eq: true, fail: L('Нет теста, который падает на исходном коде.', 'Бастапқы кодта құлайтын тест жоқ.', 'No test fails on the original code.') }), metric('testsOk', { eq: true }), metric('visibleOk', { eq: true }), metric('hiddenOk', { eq: true }), explainCheck(25)],
          explain: {
            prompt: L('Защита: какой тест падал до правки и проходит после, что именно изменено и какие числа на журналах A, B, C это подтверждают?', 'Қорғау: түзетуге дейін қай тест құлады және кейін өтеді, нақты не өзгертілді және A, B, C журналдарындағы қай сандар мұны растайды?', 'Defence: which test failed before the fix and passes after, what exactly was changed and which numbers on logs A, B, C confirm it?'),
            rubric: [
              L('Назван тест и его результат до и после', 'Тест және оның дейінгі және кейінгі нәтижесі аталды', 'The test and its result before and after are named'),
              L('Описана правка', 'Түзету сипатталды', 'The fix is described'),
              L('Приведены числа журналов', 'Журнал сандары келтірілді', 'Log numbers are given'),
              L('Объяснено окно от засчитанного события', 'Есептелген оқиғадан терезе түсіндірілді', 'The window from the counted event is explained'),
            ],
          },
          hints: [
            L('Тест на дребезг: count([0, 5, 130], 25) == 2 — на исходном коде 3.', 'Дірілге тест: count([0, 5, 130], 25) == 2 — бастапқы кодта 3.', 'A bounce test: count([0, 5, 130], 25) == 2 — the original code gives 3.'),
            L('Второй тест: 0, 20, 40, 300 → 3 — сторожит от версии v3.', 'Екінші тест: 0, 20, 40, 300 → 3 — v3 нұсқасынан күзетеді.', 'A second test: 0, 20, 40, 300 → 3 — guards against version v3.'),
            L('Окно от последнего засчитанного, last = None в начале, сравнение ≥.', 'Соңғы есептелгеннен терезе, басында last = None, ≥ салыстыру.', 'Window from the last counted, last = None at the start, ≥ comparison.'),
          ],
          reference: { ...ok({ v: 'ok', tests: [['test_bounce', [[[0, 5, 130], 25, 2]]], T_CHAIN] }), explain: 'Тест test_bounce на исходном счётчике падал: 0, 5, 130 давало 3 вместо 2. Правка: last = None, засчитываю событие, если last == None или прошло не меньше окна, и только тогда обновляю last. Теперь A даёт 2, B даёт 3, C даёт 3, тест test_chain и все 8 скрытых случаев проходят.' },
          wrong: bad({ v: 'all' }, L('Счётчик и тесты не тронуты.', 'Санағыш пен тесттерге тиіспеген.', 'The counter and tests are untouched.'), { explain: 'Счётчик считает каждое событие, это самый простой и понятный вариант, а дребезг кнопки бывает очень редко и не мешает роботу.' }),
          wrongs: [bad({ v: 'raw', tests: [['test_bounce', [[[0, 5, 130], 25, 2]]]] }, L('Окно от последнего события теряет законные команды.', 'Соңғы оқиғадан терезе заңды командаларды жоғалтады.', 'A window from the last event loses legitimate commands.'), { explain: 'Тест test_bounce падал до правки и проходит после: окно подавления теперь отсчитываю от последнего события, и дребезг больше не считается.' })],
          skill: 'vibe-coding',
        }),
      ],
    },
  ],
}
