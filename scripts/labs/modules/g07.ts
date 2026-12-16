/** G07 "Vibe coding from idea to prototype" — the dash scene: a robot dashboard in the teaching Python subset, run in the lab's own sandboxed interpreter. */

import { PANEL_OK, type PanelOpts, panelCode } from '../../../lib/labs/scenes/dash'
import { L, type L3, type ModuleSrc, answerIs, choice, explainCheck, lab, matchTruth, metric, numAnswer, numberQuiz, select, theory, toggle } from '../lib'

const dash = (extra: Record<string, unknown> = {}) => ({ kind: 'dash', ...extra })
const py = (o: PanelOpts) => ({ lang: 'python' as const, start: panelCode(o) })
const ok = (o: PanelOpts = {}) => ({ config: { program: panelCode(o) } })
const bad = (o: PanelOpts, why: L3, more: Record<string, unknown> = {}) => ({ config: { program: panelCode(o) }, why, ...more })

const PAUSE_SEL: [number, 'pause' | 'resume' | 'select', number?][] = [[2.6, 'pause'], [2.7, 'select', 10], [3.6, 'resume']]

const CONTRACT = L(
  '**Контракт телеметрии** — договор между роботом и панелью:\n\n| Поле | Тип | Единица | Правило |\n|---|---|---|---|\n| t_ms | целое | мс от старта | растёт; шаг 100 мс, пропуск > 250 мс — разрыв |\n| speed_mm_s | целое или None | мм/с | None — датчик выпал, строку пропускаем |\n\nПанель показывает время в секундах и скорость в м/с: 1200 мм/с → 1,2 м/с.\n\nКод панели — учебный Python. Он исполняется в ограниченной среде лаборатории: видит только модуль `panel` (events, chart, ui), без сети, хранилища и аккаунта, с пределами времени и вывода.',
  '**Телеметрия келісімі** — робот пен панель арасындағы шарт:\n\n| Өріс | Түрі | Бірлік | Ереже |\n|---|---|---|---|\n| t_ms | бүтін | бастаудан мс | өседі; қадам 100 мс, > 250 мс өткізу — үзіліс |\n| speed_mm_s | бүтін немесе None | мм/с | None — датчик түсіп қалды, жолды өткіземіз |\n\nПанель уақытты секундпен, жылдамдықты м/с-пен көрсетеді: 1200 мм/с → 1,2 м/с.\n\nПанель коды — оқу Python-ы. Ол зертхананың шектеулі ортасында орындалады: тек `panel` модулін (events, chart, ui) көреді, желісіз, қоймасыз және аккаунтсыз, уақыт пен шығыс шектеулерімен.',
  '**Telemetry contract** — the agreement between the robot and the panel:\n\n| Field | Type | Unit | Rule |\n|---|---|---|---|\n| t_ms | integer | ms from start | grows; step 100 ms, a skip > 250 ms is a break |\n| speed_mm_s | integer or None | mm/s | None — the sensor dropped out, skip the row |\n\nThe panel shows time in seconds and speed in m/s: 1200 mm/s → 1.2 m/s.\n\nThe panel code is teaching Python. It runs in the lab’s restricted environment: it sees only the `panel` module (events, chart, ui), no network, storage or account, with limits on time and output.',
)

const STUDY = L(
  '**Учебные ответы.** Предложения «ИИ» в этом модуле берутся из локальной библиотеки: одинаковый запрос всегда даёт одинаковое предложение, ключи и сеть не нужны. Качество запроса оценивается не по тексту, а по тому, определены ли в нём входы, ограничения и проверяемый результат; выбранное предложение затем запускается на журнале.',
  '**Оқу жауаптары.** Бұл модульдегі «ЖИ» ұсыныстары жергілікті кітапханадан алынады: бірдей сұрау әрқашан бірдей ұсыныс береді, кілттер мен желі керек емес. Сұрау сапасы мәтін бойынша емес, онда кірістер, шектеулер және тексерілетін нәтиже анықталғанына қарай бағаланады; таңдалған ұсыныс кейін журналда іске қосылады.',
  '**Study answers.** The “AI” suggestions in this module come from a local library: the same request always gives the same suggestion, no keys or network are needed. A request is judged not by its text but by whether it defines the inputs, the limits and a checkable result; the chosen suggestion is then run on the log.',
)

const crit = (key: string, ru: string, kk: string, en: string) => toggle(`crit_${key}`, L(ru, kk, en))

export const G07: ModuleSrc = {
  code: 'G07',
  family: 'general',
  track: 'ai-lab-g07',
  icon: 'LayoutDashboard',
  color: 'var(--blk-sound)',
  title: L('Вайбкодинг от идеи до прототипа', 'Идеядан прототипке дейін вайбкодинг', 'Vibe coding from idea to prototype'),
  description: L(
    'Панель робота из журнала телеметрии: пользователь и проблема, критерий готовности, эскиз, контракт данных, малый запрос к ИИ, чтение и частичное принятие патча, запуск на примере, пустая запись, единицы на шкале, доступное управление и пауза, которая не сдвигает выбранную точку.',
    'Телеметрия журналынан робот панелі: пайдаланушы және мәселе, дайындық критерийі, эскиз, деректер келісімі, ЖИ-ге шағын сұрау, патчты оқу және ішінара қабылдау, мысалда іске қосу, бос жазба, шкаладағы бірліктер, қолжетімді басқару және таңдалған нүктені жылжытпайтын үзіліс.',
    'A robot dashboard from a telemetry log: the user and the problem, a done criterion, a sketch, a data contract, a small request to AI, reading and partly accepting a patch, running on an example, an empty record, units on the scale, accessible controls and a pause that does not move the selected point.',
  ),
  prerequisites: [],
  after: ['ai-lab-g06'],
  route: L('Создание программ с ИИ', 'ЖИ-мен бағдарлама жасау', 'Building programs with AI'),
  units: [L('Наблюдаем и строим модель', 'Бақылаймыз және модель құрамыз', 'Observe and model'), L('Собираем и программируем', 'Жинаймыз және бағдарламалаймыз', 'Build and program'), L('Испытываем и защищаем проект', 'Сынаймыз және жобаны қорғаймыз', 'Test and defend the project')],
  sim: 'dash: панель на учебном Python в ограниченной среде (только модуль panel: events.wait, chart.add/gap/units/select/count, ui.button/message/value); журнал t_ms, speed_mm_s (шаг 100 мс, 1200 мм/с в строке 8, провал скорости, разрывы, None, пустой журнал); действия пользователя пауза/выбор точки/продолжить; окно графика 20 точек; режимы «критерии», «эскиз», «запрос к ИИ» и «части патча» исполняют код из локальной библиотеки «Учебные ответы»',
  project: { pass: 'Панель на трёх журналах: все строки по контракту, 1200 мм/с = 1,2 м/с, разрывы отмечены, пустой журнал → «No data», пауза не сдвигает выбранную точку и не теряет строки, кнопки с подписью и клавишей', catch: 'Стартовая панель сдвигает выбранную точку на паузе, падает на пустом журнале и на None, соединяет разрыв линией' },
  lessons: [
    // 1
    {
      title: L('Пользователь и проблема', 'Пайдаланушы және мәселе', 'The user and the problem'),
      goal: L('Понять, что нужно наставнику, и заменить текстовый журнал графиком скорости.', 'Тәлімгерге не керек екенін түсіну және мәтіндік журналды жылдамдық графигімен ауыстыру.', 'Understand what the mentor needs and replace the text log with a speed chart.'),
      summary: L('Наставник смотрит заезд и хочет быстро увидеть, где робот замедлился. Сорок строк чисел этого не показывают. Прототип начинают с пользователя и его вопроса, а не с выбора библиотеки.', 'Тәлімгер жарысты бақылап, робот қай жерде баяулағанын тез көргісі келеді. Қырық жол сан мұны көрсетпейді. Прототипті кітапхана таңдаудан емес, пайдаланушы мен оның сұрағынан бастайды.', 'The mentor watches a run and wants to see quickly where the robot slowed down. Forty lines of numbers do not show it. A prototype starts with the user and their question, not with picking a library.'),
      minutes: 10,
      practice: 15,
      skills: ['vibe-coding'],
      steps: [
        theory('contract', L('Журнал и среда', 'Журнал және орта', 'The log and the environment'), CONTRACT),
        lab({
          id: 'chart',
          title: L('Числа или график', 'Сандар немесе график', 'Numbers or a chart'),
          task: L('Стартовая панель печатает строки текстом. Сделай, чтобы функция add рисовала точку на графике, и найди время, когда робот ехал медленнее всего.', 'Бастапқы панель жолдарды мәтінмен басып шығарады. add функциясы графикте нүкте салатындай жаса және робот ең баяу жүрген уақытты тап.', 'The starting panel prints rows as text. Make the add function draw a point on the chart and find the time when the robot was slowest.'),
          scene: dash({ log: { n: 40 } }),
          program: py({ draw: 'print' }),
          answers: [numAnswer('tMin', L('Время самой низкой скорости', 'Ең төмен жылдамдық уақыты', 'Time of the lowest speed'), 's')],
          predict: { label: L('Сколько точек будет на графике после исправления?', 'Түзеткеннен кейін графикте неше нүкте болады?', 'How many points will the chart have after the fix?'), unit: '', compare: 'points' },
          checks: [matchTruth('points', 'validRows', { fail: L('На графике нет всех строк.', 'Графикте барлық жол жоқ.', 'The chart lacks some rows.') }), answerIs('tMin', 'tMin', { tol: 0.05 })],
          hints: [
            L('ui.message показывает только последнюю строку.', 'ui.message тек соңғы жолды көрсетеді.', 'ui.message shows only the last row.'),
            L('В add вместо ui.message вызови chart.add(x, y).', 'add ішінде ui.message орнына chart.add(x, y) шақыр.', 'In add call chart.add(x, y) instead of ui.message.'),
            L('chart.add(r["t_ms"] / 1000, r["speed_mm_s"] / 1000) — провал виден около 2,4 с.', 'chart.add(r["t_ms"] / 1000, r["speed_mm_s"] / 1000) — құлдырау шамамен 2,4 с-та көрінеді.', 'chart.add(r["t_ms"] / 1000, r["speed_mm_s"] / 1000) — the dip shows near 2.4 s.'),
          ],
          reference: { ...ok({ gap: false }), answers: { tMin: 2.4 } },
          wrong: { ...bad({ draw: 'print' }, L('Строки только печатаются.', 'Жолдар тек басылады.', 'Rows are only printed.')), answers: { tMin: 2.4 } },
          wrongs: [{ ...ok({ gap: false }), answers: { tMin: 0.7 }, why: L('0,7 с — это максимум 1,2 м/с, а не минимум.', '0,7 с — бұл ең жоғары 1,2 м/с, ең төмені емес.', '0.7 s is the maximum 1.2 m/s, not the minimum.') }],
          skill: 'vibe-coding',
        }),
        choice('user', L('С чего начинать прототип панели?', 'Панель прототипін неден бастау керек?', 'Where to start a dashboard prototype?'), [
          L('С пользователя и вопроса, на который панель отвечает', 'Пайдаланушыдан және панель жауап беретін сұрақтан', 'With the user and the question the panel answers'),
          L('С самой красивой библиотеки графиков', 'Ең әдемі графиктер кітапханасынан', 'With the prettiest chart library'),
          L('Со всех возможных кнопок', 'Барлық мүмкін батырмалардан', 'With every possible button'),
        ], 0, L('Вопрос «где робот замедлился?» определяет, что рисовать.', '«Робот қай жерде баяулады?» сұрағы не салу керегін анықтайды.', 'The question “where did the robot slow down?” decides what to draw.'), 'vibe-coding'),
      ],
    },
    // 2
    {
      title: L('Критерий готовности', 'Дайындық критерийі', 'The done criterion'),
      goal: L('Записать проверяемые критерии готовности и найти ими дефекты прототипа, который «выглядит готовым».', 'Тексерілетін дайындық критерийлерін жазу және солармен «дайын көрінетін» прототиптің ақауларын табу.', 'Write checkable done criteria and use them to find defects in a prototype that “looks done”.'),
      summary: L('«Панель работает» — не критерий. Критерий — проверка с ответом да или нет: 1200 мм/с показаны как 1,2 м/с; разрыв в данных отмечен; пустой журнал не роняет панель; пауза не сдвигает выбранную точку. Каждый критерий запускается на своём журнале.', '«Панель жұмыс істейді» — критерий емес. Критерий — иә немесе жоқ жауабы бар тексеріс: 1200 мм/с 1,2 м/с ретінде көрсетілген; деректердегі үзіліс белгіленген; бос журнал панельді құлатпайды; үзіліс таңдалған нүктені жылжытпайды. Әр критерий өз журналында іске қосылады.', '“The panel works” is not a criterion. A criterion is a check with a yes or no answer: 1200 mm/s shown as 1.2 m/s; a break in the data is marked; an empty log does not crash the panel; pause does not move the selected point. Each criterion runs on its own log.'),
      minutes: 10,
      practice: 15,
      skills: ['vibe-coding'],
      steps: [
        lab({
          id: 'criteria',
          title: L('Прототип «готов»', 'Прототип «дайын»', 'The prototype is “done”'),
          task: L('ИИ собрал прототип, и на первом журнале он выглядит хорошо. Включи критерии готовности и найди все дефекты.', 'ЖИ прототипті жинады, бірінші журналда ол жақсы көрінеді. Дайындық критерийлерін қосып, барлық ақауды тап.', 'AI built a prototype, and on the first log it looks good. Turn on the done criteria and find all the defects.'),
          scene: dash({ mode: 'criteria' }),
          controls: [
            crit('units', '1200 мм/с показаны как 1,2 м/с', '1200 мм/с 1,2 м/с ретінде көрсетілген', '1200 mm/s shown as 1.2 m/s'),
            crit('gap', 'Пропуск в данных отмечен разрывом', 'Деректердегі өткізу үзіліспен белгіленген', 'A skip in the data is marked as a break'),
            crit('empty', 'Пустой журнал → сообщение, без падения', 'Бос журнал → хабарлама, құлаусыз', 'Empty log → a message, no crash'),
            crit('pause', 'Пауза не сдвигает выбранную точку', 'Үзіліс таңдалған нүктені жылжытпайды', 'Pause does not move the selected point'),
          ],
          start: { crit_units: true, crit_gap: false, crit_empty: false, crit_pause: false },
          predict: { label: L('Сколько дефектов найдёт один критерий единиц?', 'Бір бірліктер критерийі неше ақау табады?', 'How many defects will the units criterion alone find?'), unit: '', compare: 'found' },
          checks: [matchTruth('found', 'defects', { fail: L('Найдены не все дефекты.', 'Барлық ақау табылмады.', 'Not all defects were found.') })],
          hints: [
            L('Один критерий проверяет одно свойство.', 'Бір критерий бір қасиетті тексереді.', 'One criterion checks one property.'),
            L('Проверь крайние случаи: пустой журнал, разрыв, паузу.', 'Шеткі жағдайларды тексер: бос журнал, үзіліс, пауза.', 'Check the edge cases: an empty log, a break, a pause.'),
            L('Включи все четыре критерия.', 'Төрт критерийдің бәрін қос.', 'Turn on all four criteria.'),
          ],
          reference: { config: { crit_units: true, crit_gap: true, crit_empty: true, crit_pause: true } },
          wrong: { config: { crit_units: true, crit_gap: false, crit_empty: false, crit_pause: false }, why: L('Один критерий пропускает три дефекта.', 'Бір критерий үш ақауды өткізіп жібереді.', 'One criterion misses three defects.') },
          skill: 'vibe-coding',
        }),
        choice('good-crit', L('Какой критерий проверяемый?', 'Қай критерий тексерілетін?', 'Which criterion is checkable?'), [
          L('При пустом журнале панель показывает «No data» и не падает', 'Бос журналда панель «No data» көрсетеді және құламайды', 'With an empty log the panel shows “No data” and does not crash'),
          L('Панель удобная', 'Панель ыңғайлы', 'The panel is convenient'),
          L('Код красивый', 'Код әдемі', 'The code is beautiful'),
        ], 0, L('Проверяемый критерий даёт ответ «да/нет» на конкретном журнале.', 'Тексерілетін критерий нақты журналда «иә/жоқ» жауабын береді.', 'A checkable criterion gives a yes/no answer on a specific log.'), 'vibe-coding'),
        numberQuiz('crit-n', L('Критериев 4, прототип прошёл 1. Какая доля критериев выполнена, %?', 'Критерий 4, прототип 1-ден өтті. Критерийлердің қандай үлесі орындалды, %?', '4 criteria, the prototype passed 1. What share is met, %?'), 25, 0.5, L('%', '%', '%'), L('1 / 4 = 25 % — «выглядит готовым» не значит готов.', '1 / 4 = 25 % — «дайын көрінеді» дайын дегенді білдірмейді.', '1 / 4 = 25 % — “looks done” does not mean done.'), 'data'),
      ],
    },
    // 3
    {
      title: L('Эскиз панели', 'Панель эскизі', 'A panel sketch'),
      goal: L('Собрать эскиз, в котором каждый элемент отвечает на задачу наставника, и ничего лишнего.', 'Әр элемент тәлімгер тапсырмасына жауап беретін және артығы жоқ эскизді жинау.', 'Build a sketch in which every element serves a mentor task, and nothing extra.'),
      summary: L('Задачи наставника: увидеть, где робот замедлился (нужен график по времени), прочитать точное значение с единицей (подпись выбранной точки и единица), остановить поток, чтобы рассмотреть точку (пауза). Элемент без задачи — шум.', 'Тәлімгер тапсырмалары: робот қай жерде баяулағанын көру (уақыт бойынша график керек), нақты мәнді бірлігімен оқу (таңдалған нүкте жазуы және бірлік), нүктені қарау үшін ағынды тоқтату (пауза). Тапсырмасыз элемент — шу.', 'Mentor tasks: see where the robot slowed (a chart over time), read an exact value with its unit (a readout of the selected point and the unit), stop the flow to look at a point (pause). An element without a task is noise.'),
      minutes: 10,
      practice: 15,
      skills: ['vibe-coding'],
      steps: [
        lab({
          id: 'sketch',
          title: L('Эскиз на одном экране', 'Бір экрандағы эскиз', 'A one-screen sketch'),
          task: L('Собери эскиз панели для трёх задач наставника: где замедлился, точное значение, остановить поток. Лишних элементов быть не должно.', 'Тәлімгердің үш тапсырмасына панель эскизін жина: қай жерде баяулады, нақты мән, ағынды тоқтату. Артық элемент болмауы керек.', 'Build a panel sketch for the mentor’s three tasks: where it slowed, the exact value, stopping the flow. No extra elements.'),
          scene: dash({ mode: 'sketch' }),
          controls: [
            select('chartType', L('Главный элемент', 'Басты элемент', 'The main element'), [
              { value: 'table', label: L('таблица строк', 'жолдар кестесі', 'a table of rows') },
              { value: 'line', label: L('линия скорости по времени', 'уақыт бойынша жылдамдық сызығы', 'a speed-over-time line') },
              { value: 'gauge', label: L('стрелочный прибор', 'тілді аспап', 'a dial gauge') },
            ]),
            toggle('sUnits', L('Единицы на осях', 'Осьтердегі бірліктер', 'Units on the axes')),
            toggle('sPause', L('Кнопка паузы', 'Үзіліс батырмасы', 'A pause button')),
            toggle('sReadout', L('Подпись выбранной точки', 'Таңдалған нүкте жазуы', 'A readout of the selected point')),
            toggle('sRaw', L('Сырой журнал под графиком', 'График астындағы шикі журнал', 'The raw log under the chart')),
          ],
          start: { chartType: 'table', sUnits: false, sPause: false, sReadout: false, sRaw: true },
          predict: { label: L('Сколько задач закрывает стартовый эскиз?', 'Бастапқы эскиз неше тапсырманы жабады?', 'How many tasks does the starting sketch cover?'), unit: '', compare: 'covered' },
          checks: [matchTruth('covered', 'tasks', { fail: L('Не все задачи наставника закрыты.', 'Тәлімгердің барлық тапсырмасы жабылмаған.', 'Not all mentor tasks are covered.') }), metric('extra', { eq: 0, fail: L('В эскизе есть элемент без задачи.', 'Эскизде тапсырмасыз элемент бар.', 'The sketch has an element without a task.') })],
          hints: [
            L('Где замедлился — видно на линии по времени.', 'Қай жерде баяулағаны — уақыт бойынша сызықта көрінеді.', 'Where it slowed shows on a line over time.'),
            L('Точное значение — подпись точки и единица.', 'Нақты мән — нүкте жазуы және бірлік.', 'The exact value — the point readout and the unit.'),
            L('Сырой журнал не нужен ни для одной задачи.', 'Шикі журнал ешбір тапсырмаға керек емес.', 'The raw log serves no task.'),
          ],
          reference: { config: { chartType: 'line', sUnits: true, sPause: true, sReadout: true, sRaw: false } },
          wrong: { config: { chartType: 'table', sUnits: false, sPause: false, sReadout: false, sRaw: true }, why: L('Таблица не показывает, где робот замедлился.', 'Кесте робот қай жерде баяулағанын көрсетпейді.', 'A table does not show where the robot slowed.') },
          wrongs: [{ config: { chartType: 'line', sUnits: true, sPause: true, sReadout: true, sRaw: true }, why: L('Сырой журнал — лишний элемент.', 'Шикі журнал — артық элемент.', 'The raw log is an extra element.') }],
          skill: 'vibe-coding',
        }),
        choice('gauge', L('Почему стрелочный прибор не подходит для вопроса «где замедлился»?', 'Неге тілді аспап «қай жерде баяулады» сұрағына сәйкес келмейді?', 'Why does a dial gauge not suit the question “where did it slow”?'), [
          L('Он показывает только текущее значение, без истории', 'Ол тарихсыз тек ағымдағы мәнді көрсетеді', 'It shows only the current value, with no history'),
          L('Он слишком красивый', 'Ол тым әдемі', 'It is too pretty'),
          L('Он не умеет показывать м/с', 'Ол м/с көрсете алмайды', 'It cannot show m/s'),
        ], 0, L('Для «где» нужна история по времени.', '«Қай жерде» үшін уақыт бойынша тарих керек.', '“Where” needs history over time.'), 'vibe-coding'),
        numberQuiz('el-n', L('В эскизе 5 элементов, задачам служат 4. Сколько лишних?', 'Эскизде 5 элемент, тапсырмаларға 4-еуі қызмет етеді. Нешеуі артық?', 'The sketch has 5 elements, 4 serve tasks. How many are extra?'), 1, 0, undefined, L('5 − 4 = 1: его убирают.', '5 − 4 = 1: оны алып тастайды.', '5 − 4 = 1: remove it.'), 'vibe-coding'),
      ],
    },
    // 4
    {
      title: L('Контракт телеметрии', 'Телеметрия келісімі', 'The telemetry contract'),
      goal: L('Читать поля журнала строго по контракту и пропускать строки, где датчик выпал.', 'Журнал өрістерін келісім бойынша қатаң оқу және датчик түсіп қалған жолдарды өткізу.', 'Read the log fields strictly by the contract and skip rows where the sensor dropped out.'),
      summary: L('Контракт задаёт имена полей, типы и единицы. Код, написанный «по догадке» (e["speed"]), падает на первой строке. Поле speed_mm_s может быть None — такую строку пропускают, а не делят на 1000.', 'Келісім өріс атауларын, түрлерін және бірліктерін береді. «Болжам бойынша» жазылған код (e["speed"]) бірінші жолда құлайды. speed_mm_s өрісі None болуы мүмкін — мұндай жолды 1000-ға бөлмей, өткізеді.', 'The contract sets field names, types and units. Code written “by guess” (e["speed"]) crashes on the first row. The speed_mm_s field may be None — such a row is skipped, not divided by 1000.'),
      minutes: 11,
      practice: 15,
      skills: ['vibe-coding', 'data'],
      steps: [
        theory('rules', L('Контракт', 'Келісім', 'The contract'), CONTRACT),
        lab({
          id: 'contract',
          title: L('Поле по догадке', 'Болжам бойынша өріс', 'A field by guess'),
          task: L('Панель падает на первой строке. Исправь имена полей по контракту и проверь второй журнал, где датчик дважды выпал.', 'Панель бірінші жолда құлайды. Өріс атауларын келісім бойынша түзет және датчик екі рет түсіп қалған екінші журналды тексер.', 'The panel crashes on the first row. Fix the field names per the contract and check the second log, where the sensor dropped out twice.'),
          scene: dash({ log: { n: 30 } }),
          variants: [{ log: { n: 30 } }, { log: { n: 30, nullAt: [5, 18] } }],
          variantLabels: [L('Журнал 1', '1-журнал', 'Log 1'), L('Журнал с выпадением', 'Түсіп қалуы бар журнал', 'Log with dropouts')],
          program: py({ keys: 'wrong', skipNull: false, gap: false }),
          predict: { label: L('Сколько строк во втором журнале годятся для графика?', 'Екінші журналда графикке неше жол жарайды?', 'How many rows of the second log are fit for the chart?'), unit: '', compare: 'points' },
          checks: [metric('crashed', { eq: false, fail: L('Панель упала.', 'Панель құлады.', 'The panel crashed.') }), matchTruth('points', 'validRows')],
          hints: [
            L('Ошибка key: в строке нет поля "speed".', 'key қатесі: жолда "speed" өрісі жоқ.', 'A key error: the row has no "speed" field.'),
            L('По контракту поле называется speed_mm_s.', 'Келісім бойынша өріс speed_mm_s деп аталады.', 'Per the contract the field is speed_mm_s.'),
            L('Перед add(e): if e["speed_mm_s"] == None: continue', 'add(e) алдында: if e["speed_mm_s"] == None: continue', 'Before add(e): if e["speed_mm_s"] == None: continue'),
          ],
          reference: ok({ gap: false }),
          wrong: bad({ keys: 'wrong', skipNull: false, gap: false }, L('Поле не из контракта.', 'Өріс келісімнен емес.', 'The field is not from the contract.')),
          wrongs: [bad({ skipNull: false, gap: false }, L('None делится на 1000 — падение.', 'None 1000-ға бөлінеді — құлау.', 'None is divided by 1000 — a crash.'))],
          skill: 'data',
        }),
        numberQuiz('valid', L('В журнале 30 строк, у двух speed_mm_s = None. Сколько точек должно быть на графике?', 'Журналда 30 жол, екеуінде speed_mm_s = None. Графикте неше нүкте болуы керек?', 'The log has 30 rows, two have speed_mm_s = None. How many points should the chart have?'), 28, 0, undefined, L('30 − 2 = 28.', '30 − 2 = 28.', '30 − 2 = 28.'), 'data'),
      ],
    },
    // 5
    {
      title: L('Малый запрос к ИИ', 'ЖИ-ге шағын сұрау', 'A small request to AI'),
      goal: L('Составить запрос, в котором определены входы, ограничения и проверяемый результат, и получить малое верное изменение.', 'Кірістер, шектеулер және тексерілетін нәтиже анықталған сұрау құрып, шағын дұрыс өзгеріс алу.', 'Compose a request that defines the inputs, the limits and a checkable result, and get a small correct change.'),
      summary: L('Хороший запрос к ИИ — маленький: одна функция. В нём три части: входы (поля t_ms и speed_mm_s), ограничения (меняй только функцию add, не трогай паузу и разрывы) и проверяемый результат (1200 мм/с → 1,2 м/с). Без любой части предложение ошибается по-своему.', 'ЖИ-ге жақсы сұрау — шағын: бір функция. Онда үш бөлік бар: кірістер (t_ms және speed_mm_s өрістері), шектеулер (тек add функциясын өзгерт, үзіліс пен паузаға тиіспе) және тексерілетін нәтиже (1200 мм/с → 1,2 м/с). Кез келген бөлігі болмаса, ұсыныс өзінше қателеседі.', 'A good request to AI is small: one function. It has three parts: inputs (the t_ms and speed_mm_s fields), limits (change only the add function, leave pause and breaks alone) and a checkable result (1200 mm/s → 1.2 m/s). Without any part the suggestion goes wrong in its own way.'),
      minutes: 11,
      practice: 15,
      skills: ['vibe-coding'],
      steps: [
        theory('study', L('Учебные ответы', 'Оқу жауаптары', 'Study answers'), STUDY),
        lab({
          id: 'prompt',
          title: L('Запрос «переведи в м/с»', '«м/с-қа аудар» сұрауы', 'The request “convert to m/s”'),
          task: L('Попроси ИИ перевести скорость в м/с. Отметь, что есть в запросе, и выбери объём. Предложение сразу запускается на журнале с паузой и разрывом.', 'ЖИ-ден жылдамдықты м/с-қа аударуды сұра. Сұрауда не бар екенін белгіле және көлемін таңда. Ұсыныс бірден паузасы мен үзілісі бар журналда іске қосылады.', 'Ask AI to convert the speed to m/s. Mark what the request contains and choose its scope. The suggestion runs at once on a log with a pause and a break.'),
          scene: dash({ mode: 'prompt', log: { n: 30, gapAfter: [12] }, actions: [[1.6, 'pause'], [1.7, 'select', 8], [2.4, 'resume']] }),
          controls: [
            toggle('pInputs', L('Входы: поля t_ms и speed_mm_s', 'Кірістер: t_ms және speed_mm_s өрістері', 'Inputs: the t_ms and speed_mm_s fields')),
            toggle('pLimits', L('Ограничения: меняй только add', 'Шектеулер: тек add-ты өзгерт', 'Limits: change only add')),
            toggle('pCheck', L('Проверка: 1200 мм/с → 1,2 м/с', 'Тексеріс: 1200 мм/с → 1,2 м/с', 'Check: 1200 mm/s → 1.2 m/s')),
            select('pScope', L('Объём запроса', 'Сұрау көлемі', 'Request scope'), [
              { value: 'one', label: L('одна функция', 'бір функция', 'one function') },
              { value: 'whole', label: L('перепиши всю панель', 'бүкіл панельді қайта жаз', 'rewrite the whole panel') },
            ]),
          ],
          start: { pInputs: false, pLimits: false, pCheck: false, pScope: 'whole' },
          predict: { label: L('Сколько строк изменит предложение на «перепиши всю панель»?', '«Бүкіл панельді қайта жаз» ұсынысы неше жолды өзгертеді?', 'How many lines will the “rewrite the whole panel” suggestion change?'), unit: '', compare: 'changedLines' },
          checks: [metric('unitOk', { eq: true, fail: L('Единицы на графике неверны.', 'Графиктегі бірліктер қате.', 'The chart units are wrong.') }), metric('gapsOk', { eq: true }), metric('crashed', { eq: false }), metric('changedLines', { max: 6, fail: L('Изменение слишком большое для проверки.', 'Өзгеріс тексеру үшін тым үлкен.', 'The change is too big to review.') })],
          hints: [
            L('«Перепиши всё» меняет 42 строки и теряет паузу и разрывы.', '«Бәрін қайта жаз» 42 жолды өзгертіп, паузаны және үзілістерді жоғалтады.', '“Rewrite everything” changes 42 lines and loses pause and breaks.'),
            L('Без входов ИИ угадывает имя поля, без проверки — единицу.', 'Кірістерсіз ЖИ өріс атауын, тексерусіз — бірлікті болжайды.', 'Without inputs AI guesses the field name; without a check, the unit.'),
            L('Включи три части и выбери «одна функция».', 'Үш бөлікті қосып, «бір функция»-ны таңда.', 'Turn on the three parts and choose “one function”.'),
          ],
          reference: { config: { pInputs: true, pLimits: true, pCheck: true, pScope: 'one' } },
          wrong: { config: { pInputs: false, pLimits: false, pCheck: false, pScope: 'whole' }, why: L('Большой запрос без условий — большой непроверяемый патч.', 'Шартсыз үлкен сұрау — тексерілмейтін үлкен патч.', 'A big request with no conditions is a big unreviewable patch.') },
          wrongs: [
            { config: { pInputs: true, pLimits: true, pCheck: false, pScope: 'one' }, why: L('Без проверки предложение выбрало км/ч.', 'Тексерусіз ұсыныс км/сағ таңдады.', 'Without a check the suggestion chose km/h.') },
            { config: { pInputs: true, pLimits: false, pCheck: true, pScope: 'one' }, why: L('Без ограничений предложение задело разрывы.', 'Шектеусіз ұсыныс үзілістерге тиді.', 'Without limits the suggestion touched the breaks.') },
          ],
          skill: 'vibe-coding',
        }),
        choice('not-text', L('Как оценивается запрос в этой лаборатории?', 'Бұл зертханада сұрау қалай бағаланады?', 'How is a request judged in this lab?'), [
          L('По наличию входов, ограничений и проверки и по тому, проходит ли результат тесты', 'Кірістердің, шектеулердің және тексерістің болуы мен нәтиженің тесттерден өтуі бойынша', 'By having inputs, limits and a check, and by whether the result passes the tests'),
          L('По совпадению с эталонным текстом', 'Эталон мәтінмен сәйкестік бойынша', 'By matching a reference text'),
          L('По длине', 'Ұзындығы бойынша', 'By length'),
        ], 0, L('Разные формулировки одного смысла одинаково хороши.', 'Бір мағынаның әртүрлі тұжырымдары бірдей жақсы.', 'Different wordings of one meaning are equally good.'), 'vibe-coding'),
      ],
    },
    // 6
    {
      title: L('Чтение первого изменения', 'Алғашқы өзгерісті оқу', 'Reading the first change'),
      goal: L('Прочитать патч по частям, принять полезные части и отклонить вредную, проверив результат запуском.', 'Патчты бөліктеп оқу, пайдалы бөліктерін қабылдап, зияндысын қабылдамау және нәтижені іске қосу арқылы тексеру.', 'Read a patch part by part, accept the useful parts and reject the harmful one, checking the result by running.'),
      summary: L('ИИ предложил патч из трёх частей. Части читают по одной: что было, что станет, зачем. Часть 3 «упрощает» паузу — строки, пришедшие на паузе, теряются. Принимают части 1 и 2, часть 3 отклоняют; отклонённую часть можно вернуть в любой момент.', 'ЖИ үш бөліктен тұратын патч ұсынды. Бөліктерді бір-бірлеп оқиды: не болды, не болады, не үшін. 3-бөлік паузаны «жеңілдетеді» — паузада келген жолдар жоғалады. 1 және 2-бөлікті қабылдап, 3-бөлікті қабылдамайды; қабылданбаған бөлікті кез келген уақытта қайтаруға болады.', 'AI proposed a three-part patch. Parts are read one by one: what was, what will be, why. Part 3 “simplifies” pause — rows arriving during the pause are lost. Accept parts 1 and 2, reject part 3; a rejected part can be brought back at any time.'),
      minutes: 11,
      practice: 15,
      skills: ['vibe-coding'],
      steps: [
        theory('diff', L('Патч из трёх частей', 'Үш бөліктен тұратын патч', 'A three-part patch'), L(
          '```\n# часть 1 — единицы\n-    chart.add(r["t_ms"], r["speed_mm_s"])\n+    chart.add(r["t_ms"] / 1000, r["speed_mm_s"] / 1000)\n# часть 2 — разрывы\n+    if last_t != None and r["t_ms"] - last_t > 250:\n+        chart.gap()\n# часть 3 — «упрощение» паузы\n-        if paused:\n-            queue.append(e)\n-            continue\n+        if paused:\n+            continue\n```',
          '```\n# 1-бөлік — бірліктер\n-    chart.add(r["t_ms"], r["speed_mm_s"])\n+    chart.add(r["t_ms"] / 1000, r["speed_mm_s"] / 1000)\n# 2-бөлік — үзілістер\n+    if last_t != None and r["t_ms"] - last_t > 250:\n+        chart.gap()\n# 3-бөлік — паузаны «жеңілдету»\n-        if paused:\n-            queue.append(e)\n-            continue\n+        if paused:\n+            continue\n```',
          '```\n# part 1 — units\n-    chart.add(r["t_ms"], r["speed_mm_s"])\n+    chart.add(r["t_ms"] / 1000, r["speed_mm_s"] / 1000)\n# part 2 — breaks\n+    if last_t != None and r["t_ms"] - last_t > 250:\n+        chart.gap()\n# part 3 — “simpler” pause\n-        if paused:\n-            queue.append(e)\n-            continue\n+        if paused:\n+            continue\n```',
        )),
        lab({
          id: 'patch',
          title: L('Принять часть патча', 'Патчтың бөлігін қабылдау', 'Accepting part of a patch'),
          task: L('Все три части приняты, и на графике не хватает десяти строк. Реши по каждой части, принять её или отклонить, и запусти тест.', 'Үш бөлік те қабылданды, графикте он жол жетіспейді. Әр бөлік бойынша оны қабылдау немесе қабылдамауды шешіп, тестті іске қос.', 'All three parts are accepted, and the chart lacks ten rows. Decide on each part whether to accept or reject it, and run the test.'),
          scene: dash({ mode: 'patch', log: { n: 40, gapAfter: [12] }, actions: [[2.6, 'pause'], [3.6, 'resume']] }),
          controls: [toggle('h1', L('Часть 1: единицы', '1-бөлік: бірліктер', 'Part 1: units')), toggle('h2', L('Часть 2: разрывы', '2-бөлік: үзілістер', 'Part 2: breaks')), toggle('h3', L('Часть 3: «упрощение» паузы', '3-бөлік: паузаны «жеңілдету»', 'Part 3: “simpler” pause'))],
          start: { h1: true, h2: true, h3: true },
          predict: { label: L('Сколько строк потеряется, если принять все части?', 'Барлық бөлікті қабылдаса, неше жол жоғалады?', 'How many rows are lost if all parts are accepted?'), unit: '', compare: 'lost' },
          checks: [metric('lost', { eq: 0, fail: L('Строки, пришедшие на паузе, потеряны.', 'Паузада келген жолдар жоғалды.', 'Rows that came during the pause are lost.') }), metric('unitOk', { eq: true }), metric('gapsOk', { eq: true })],
          hints: [
            L('Потерянные строки пришли между 2,6 и 3,6 с — во время паузы.', 'Жоғалған жолдар 2,6 мен 3,6 с аралығында — паузада келді.', 'The lost rows came between 2.6 and 3.6 s — during the pause.'),
            L('Какая часть меняет поведение на паузе?', 'Қай бөлік паузадағы мінезді өзгертеді?', 'Which part changes the pause behaviour?'),
            L('Отклони часть 3, оставь 1 и 2.', '3-бөлікті қабылдама, 1 мен 2-ні қалдыр.', 'Reject part 3, keep 1 and 2.'),
          ],
          reference: { config: { h1: true, h2: true, h3: false } },
          wrong: { config: { h1: true, h2: true, h3: true }, why: L('Часть 3 выбрасывает строки на паузе.', '3-бөлік паузадағы жолдарды лақтырады.', 'Part 3 throws away rows during the pause.') },
          wrongs: [{ config: { h1: false, h2: true, h3: false }, why: L('Без части 1 скорость в мм/с под подписью м/с.', '1-бөліксіз жылдамдық м/с жазуымен мм/с-та.', 'Without part 1 the speed is in mm/s under an m/s label.') }],
          skill: 'vibe-coding',
        }),
        choice('read', L('Что делать с частью патча, смысл которой непонятен?', 'Мағынасы түсініксіз патч бөлігімен не істеу керек?', 'What to do with a patch part whose meaning is unclear?'), [
          L('Не принимать, пока не понятно, что она меняет и зачем', 'Не өзгертетіні және не үшін екені түсінікті болғанша қабылдамау', 'Not accept it until it is clear what it changes and why'),
          L('Принять: ИИ знает лучше', 'Қабылдау: ЖИ жақсырақ біледі', 'Accept it: AI knows better'),
          L('Удалить весь файл', 'Бүкіл файлды жою', 'Delete the whole file'),
        ], 0, L('Каждую принятую строку можно объяснить.', 'Әр қабылданған жолды түсіндіруге болады.', 'Every accepted line can be explained.'), 'vibe-coding'),
      ],
    },
    // 7
    {
      title: L('Запуск на примере', 'Мысалда іске қосу', 'Running on an example'),
      goal: L('Запустить код на журнале с известным ответом и найти расхождение со строкой первого отсчёта.', 'Кодты жауабы белгілі журналда іске қосып, бірінші есеп жолымен сәйкессіздікті табу.', 'Run the code on a log with a known answer and find the discrepancy with the first sample row.'),
      summary: L('Пример с известным ответом — 12 строк, значит, на графике 12 точек. ИИ добавил проверку «t_ms == 0 — пропустить», чтобы «отбросить мусор в начале». Первая настоящая строка тоже имеет t_ms = 0 и пропадает. Пример ловит это сразу.', 'Жауабы белгілі мысал — 12 жол, демек графикте 12 нүкте. ЖИ «басындағы қоқысты лақтыру» үшін «t_ms == 0 — өткізу» тексерісін қосты. Бірінші нақты жолда да t_ms = 0 және ол жоғалады. Мысал мұны бірден ұстайды.', 'An example with a known answer — 12 rows, so 12 points on the chart. AI added a check “t_ms == 0 — skip” to “drop garbage at the start”. The first real row also has t_ms = 0 and vanishes. The example catches this at once.'),
      minutes: 10,
      practice: 15,
      skills: ['vibe-coding', 'data'],
      steps: [
        lab({
          id: 'example',
          title: L('12 строк — 12 точек', '12 жол — 12 нүкте', '12 rows — 12 points'),
          task: L('Запусти панель на примере из 12 строк. Сравни число точек с ожидаемым и найди строку кода, которая теряет отсчёт.', 'Панельді 12 жолдық мысалда іске қос. Нүктелер санын күтілгенмен салыстырып, есепті жоғалтатын код жолын тап.', 'Run the panel on a 12-row example. Compare the number of points with the expected one and find the code line that loses a sample.'),
          scene: dash({ log: { n: 12 } }),
          program: py({ firstBug: true }),
          predict: { label: L('Сколько точек нарисует панель?', 'Панель неше нүкте салады?', 'How many points will the panel draw?'), unit: '', compare: 'points' },
          checks: [matchTruth('points', 'validRows', { fail: L('Точек меньше, чем строк в примере.', 'Нүктелер мысалдағы жолдардан аз.', 'There are fewer points than example rows.') }), metric('lost', { eq: 0 })],
          hints: [
            L('Не хватает одной точки — самой первой.', 'Бір нүкте жетіспейді — ең біріншісі.', 'One point is missing — the very first.'),
            L('У первой строки t_ms = 0.', 'Бірінші жолдың t_ms = 0.', 'The first row has t_ms = 0.'),
            L('Удали проверку if e["t_ms"] == 0: continue.', 'if e["t_ms"] == 0: continue тексерісін жой.', 'Delete the check if e["t_ms"] == 0: continue.'),
          ],
          reference: ok(),
          wrong: bad({ firstBug: true }, L('Первая строка пропускается.', 'Бірінші жол өткізіледі.', 'The first row is skipped.')),
          skill: 'vibe-coding',
        }),
        numberQuiz('expected', L('Шаг журнала 100 мс, последняя строка t_ms = 1100. Сколько строк в журнале?', 'Журнал қадамы 100 мс, соңғы жол t_ms = 1100. Журналда неше жол?', 'The log step is 100 ms, the last row has t_ms = 1100. How many rows are in the log?'), 12, 0, undefined, L('1100 / 100 + 1 = 12: не забудь строку с t_ms = 0.', '1100 / 100 + 1 = 12: t_ms = 0 жолын ұмытпа.', '1100 / 100 + 1 = 12: do not forget the row with t_ms = 0.'), 'data'),
        choice('why-example', L('Почему пример с известным ответом полезнее, чем «вроде работает»?', 'Неге жауабы белгілі мысал «жұмыс істейтін сияқты»-дан пайдалырақ?', 'Why is an example with a known answer more useful than “seems to work”?'), [
          L('Расхождение видно числом, и его можно воспроизвести', 'Сәйкессіздік санмен көрінеді және оны қайталауға болады', 'The discrepancy shows as a number and can be reproduced'),
          L('Он короче', 'Ол қысқарақ', 'It is shorter'),
          L('ИИ его любит', 'ЖИ оны жақсы көреді', 'AI likes it'),
        ], 0, L('Ожидаемое число — готовый тест.', 'Күтілетін сан — дайын тест.', 'The expected number is a ready test.'), 'vibe-coding'),
      ],
    },
    // 8
    {
      title: L('Пустой набор данных', 'Бос деректер жиыны', 'An empty data set'),
      goal: L('Сделать так, чтобы пустой журнал давал сообщение «No data», а не падение на делении на ноль.', 'Бос журнал нөлге бөлуде құламай, «No data» хабарламасын беретіндей жасау.', 'Make an empty log give the message “No data” instead of crashing on division by zero.'),
      summary: L('Средняя скорость = сумма / число строк. Когда строк нет, число равно нулю и деление роняет панель. Пустой журнал — обычный случай: робот не стартовал или запись не сохранилась. Перед делением проверяют число строк.', 'Орташа жылдамдық = қосынды / жолдар саны. Жолдар болмаса, сан нөлге тең және бөлу панельді құлатады. Бос журнал — қалыпты жағдай: робот бастамады немесе жазба сақталмады. Бөлер алдында жолдар санын тексереді.', 'Average speed = sum / number of rows. With no rows the number is zero and the division crashes the panel. An empty log is a normal case: the robot did not start or the record was not saved. Check the row count before dividing.'),
      minutes: 10,
      practice: 15,
      skills: ['vibe-coding', 'conditions'],
      steps: [
        lab({
          id: 'empty',
          title: L('Журнал без строк', 'Жолсыз журнал', 'A log without rows'),
          task: L('На обычном журнале панель работает, на пустом — падает. Исправь вывод средней скорости и проверь оба журнала.', 'Қалыпты журналда панель жұмыс істейді, бос журналда құлайды. Орташа жылдамдық шығысын түзетіп, екі журналды да тексер.', 'On a normal log the panel works; on an empty one it crashes. Fix the average-speed output and check both logs.'),
          scene: dash({}),
          variants: [{ log: { n: 20 } }, { log: { empty: true } }],
          variantLabels: [L('Обычный журнал', 'Қалыпты журнал', 'Normal log'), L('Пустой журнал', 'Бос журнал', 'Empty log')],
          program: py({ avg: 'unsafe' }),
          predict: { label: L('Сколько точек будет на пустом журнале?', 'Бос журналда неше нүкте болады?', 'How many points will the empty log give?'), unit: '', compare: 'points' },
          checks: [metric('crashed', { eq: false, fail: L('Панель упала.', 'Панель құлады.', 'The panel crashed.') }), metric('emptyHandled', { eq: true }), matchTruth('points', 'validRows')],
          hints: [
            L('Ошибка «деление на ноль» в последней строке.', 'Соңғы жолда «нөлге бөлу» қатесі.', 'The “division by zero” error is on the last line.'),
            L('Когда n == 0, делить нельзя.', 'n == 0 болғанда бөлуге болмайды.', 'When n == 0 you must not divide.'),
            L('if n == 0: ui.message("No data") else: ui.value(...)', 'if n == 0: ui.message("No data") else: ui.value(...)', 'if n == 0: ui.message("No data") else: ui.value(...)'),
          ],
          reference: ok(),
          wrong: bad({ avg: 'unsafe' }, L('Деление на ноль на пустом журнале.', 'Бос журналда нөлге бөлу.', 'Division by zero on the empty log.')),
          skill: 'conditions',
        }),
        choice('empty-why', L('Почему пустой журнал — не «редкий случай, который можно не проверять»?', 'Неге бос журнал — «тексермеуге болатын сирек жағдай» емес?', 'Why is an empty log not “a rare case you can skip”?'), [
          L('Он возникает при каждом незапущенном заезде и роняет всю панель', 'Ол әр іске қосылмаған жарыста пайда болып, бүкіл панельді құлатады', 'It appears on every run that did not start and crashes the whole panel'),
          L('Он невозможен', 'Ол мүмкін емес', 'It is impossible'),
          L('Python сам его обработает', 'Python оны өзі өңдейді', 'Python handles it itself'),
        ], 0, L('Крайние случаи проверяют в первую очередь.', 'Шеткі жағдайларды бірінші кезекте тексереді.', 'Edge cases are checked first.'), 'vibe-coding'),
        numberQuiz('avg', L('Сумма скоростей 17,2 м/с по 20 строкам. Какова средняя, м/с?', '20 жол бойынша жылдамдықтар қосындысы 17,2 м/с. Орташасы қандай, м/с?', 'The speeds sum to 17.2 m/s over 20 rows. What is the average, m/s?'), 0.86, 0.005, L('м/с', 'м/с', 'm/s'), L('17,2 / 20 = 0,86 м/с.', '17,2 / 20 = 0,86 м/с.', '17.2 / 20 = 0.86 m/s.'), 'data'),
      ],
    },
    // 9
    {
      title: L('Единицы на шкале', 'Шкаладағы бірліктер', 'Units on the scale'),
      goal: L('Показать 1200 мм/с как 1,2 м/с и отметить разрыв в данных — контрольный опыт модуля.', '1200 мм/с-ты 1,2 м/с ретінде көрсету және деректердегі үзілісті белгілеу — модульдің бақылау тәжірибесі.', 'Show 1200 mm/s as 1.2 m/s and mark a break in the data — the module’s control experiment.'),
      summary: L('Подпись «м/с» обещает читателю единицу. Если значения остались в мм/с, на шкале 1200 «м/с» — в тысячу раз больше правды. Время тоже переводят: мс → с. Пропуск больше 250 мс при шаге 100 мс — разрыв; линия через него рисует данные, которых не было.', '«м/с» жазуы оқырманға бірлікті уәде етеді. Мәндер мм/с-та қалса, шкалада 1200 «м/с» — шындықтан мың есе көп. Уақытты да аударады: мс → с. 100 мс қадамында 250 мс-тан көп өткізу — үзіліс; ол арқылы сызылған сызық болмаған деректерді салады.', 'The “m/s” label promises the reader a unit. If the values stayed in mm/s, the scale shows 1200 “m/s” — a thousand times the truth. Time is converted too: ms → s. A skip over 250 ms at a 100 ms step is a break; a line across it draws data that never existed.'),
      minutes: 11,
      practice: 15,
      skills: ['vibe-coding', 'data'],
      steps: [
        lab({
          id: 'units',
          title: L('1200 мм/с на шкале', 'Шкаладағы 1200 мм/с', '1200 mm/s on the scale'),
          task: L('В журнале есть 1200 мм/с и пропуск после 1,2 с. Сделай, чтобы точка показала 1,2 м/с, а пропуск был отмечен разрывом.', 'Журналда 1200 мм/с және 1,2 с-тан кейін өткізу бар. Нүкте 1,2 м/с көрсететіндей, ал өткізу үзіліспен белгіленетіндей жаса.', 'The log has 1200 mm/s and a skip after 1.2 s. Make the point show 1.2 m/s and the skip be marked as a break.'),
          scene: dash({ log: { n: 30, gapAfter: [12] } }),
          program: py({ scale: false, gap: false }),
          predict: { label: L('Какое значение покажет точка 1200 мм/с без перевода?', 'Аударусыз 1200 мм/с нүктесі қандай мән көрсетеді?', 'What value will the 1200 mm/s point show without conversion?'), unit: '', compare: 'y1200' },
          checks: [matchTruth('y1200', 'y1200', { tol: 0.001, fail: L('1200 мм/с показаны не как 1,2 м/с.', '1200 мм/с 1,2 м/с ретінде көрсетілмеген.', '1200 mm/s is not shown as 1.2 m/s.') }), metric('unitOk', { eq: true }), matchTruth('gapsMarked', 'gaps'), metric('wrongGaps', { eq: 0 })],
          hints: [
            L('Подпись «m/s» есть, а значения — в мм/с.', '«m/s» жазуы бар, ал мәндер — мм/с-та.', 'The “m/s” label is there, but the values are in mm/s.'),
            L('Раздели скорость на 1000, время — тоже на 1000.', 'Жылдамдықты 1000-ға, уақытты да 1000-ға бөл.', 'Divide the speed by 1000 and the time by 1000 too.'),
            L('Перед chart.add: if last_t != None and r["t_ms"] - last_t > 250: chart.gap()', 'chart.add алдында: if last_t != None and r["t_ms"] - last_t > 250: chart.gap()', 'Before chart.add: if last_t != None and r["t_ms"] - last_t > 250: chart.gap()'),
          ],
          reference: ok(),
          wrong: bad({ scale: false, gap: false }, L('Нет перевода и разрыва.', 'Аудару мен үзіліс жоқ.', 'No conversion and no break.')),
          wrongs: [bad({ gap: false }, L('Разрыв соединён линией.', 'Үзіліс сызықпен қосылған.', 'The break is joined by a line.')), bad({ scale: false }, L('Значения в мм/с под подписью м/с.', 'м/с жазуымен мм/с-тағы мәндер.', 'Values in mm/s under an m/s label.'))],
          skill: 'data',
        }),
        numberQuiz('conv', L('Сколько м/с в 350 мм/с?', '350 мм/с-та неше м/с?', 'How many m/s is 350 mm/s?'), 0.35, 0.001, L('м/с', 'м/с', 'm/s'), L('350 / 1000 = 0,35.', '350 / 1000 = 0,35.', '350 / 1000 = 0.35.'), 'data'),
        numberQuiz('gap-n', L('Шаг 100 мм, порог разрыва 250 мс. Отсчёты в 1200 и 2000 мс. Сколько строк пропущено между ними?', 'Қадам 100 мс, үзіліс шегі 250 мс. Есептер 1200 және 2000 мс-та. Олардың арасында неше жол өткізілді?', 'Step 100 ms, break threshold 250 ms. Samples at 1200 and 2000 ms. How many rows are missing between them?'), 7, 0, undefined, L('(2000 − 1200) / 100 − 1 = 7.', '(2000 − 1200) / 100 − 1 = 7.', '(2000 − 1200) / 100 − 1 = 7.'), 'data'),
      ],
    },
    // 10
    {
      title: L('Доступное управление', 'Қолжетімді басқару', 'Accessible controls'),
      goal: L('Дать каждой кнопке текстовую подпись и клавишу, чтобы панелью можно было управлять без мыши и с экранным диктором.', 'Панельді тінтуірсіз және экран дикторымен басқаруға болатындай әр батырмаға мәтіндік жазу мен перне беру.', 'Give every button a text label and a key so the panel can be used without a mouse and with a screen reader.'),
      summary: L('Кнопка-значок без подписи немая для экранного диктора, а без клавиши ею не воспользуется тот, кто работает с клавиатуры. ui.button(id, подпись, клавиша): подпись — что делает кнопка, клавиша — как нажать её без мыши.', 'Жазусыз белгіше-батырма экран дикторы үшін мылқау, ал пернесіз оны пернетақтамен жұмыс істейтін адам пайдалана алмайды. ui.button(id, жазу, перне): жазу — батырма не істейді, перне — оны тінтуірсіз қалай басу.', 'An icon button without a label is mute for a screen reader, and without a key someone working from the keyboard cannot use it. ui.button(id, label, key): the label says what the button does, the key how to press it without a mouse.'),
      minutes: 10,
      practice: 15,
      skills: ['vibe-coding'],
      steps: [
        lab({
          id: 'access',
          title: L('Немые кнопки', 'Мылқау батырмалар', 'Mute buttons'),
          task: L('ИИ сделал кнопки паузы и продолжения значками без подписей и клавиш. Сделай их доступными.', 'ЖИ үзіліс пен жалғастыру батырмаларын жазусыз және пернесіз белгішелер етіп жасады. Оларды қолжетімді ет.', 'AI made the pause and resume buttons icons without labels or keys. Make them accessible.'),
          scene: dash({ log: { n: 20 } }),
          program: py({ buttons: 'icon' }),
          predict: { label: L('Сколько кнопок сейчас доступны?', 'Қазір неше батырма қолжетімді?', 'How many buttons are accessible now?'), unit: '', compare: 'accessible' },
          checks: [metric('buttonsOk', { eq: true, fail: L('Есть кнопка без подписи или клавиши.', 'Жазусыз немесе пернесіз батырма бар.', 'There is a button without a label or key.') }), metric('buttons', { min: 2 })],
          hints: [
            L('Второй аргумент — подпись, третий — клавиша.', 'Екінші аргумент — жазу, үшінші — перне.', 'The second argument is the label, the third the key.'),
            L('Подпись говорит, что делает кнопка.', 'Жазу батырма не істейтінін айтады.', 'The label says what the button does.'),
            L('ui.button("pause", "Pause", "Space")', 'ui.button("pause", "Pause", "Space")', 'ui.button("pause", "Pause", "Space")'),
          ],
          reference: ok(),
          wrong: bad({ buttons: 'icon' }, L('Кнопки без подписей и клавиш.', 'Жазусыз және пернесіз батырмалар.', 'Buttons without labels and keys.')),
          wrongs: [bad({ buttons: 'nokey' }, L('Подписи есть, клавиш нет.', 'Жазулар бар, пернелер жоқ.', 'Labels exist, keys do not.'))],
          skill: 'vibe-coding',
        }),
        choice('chart-a11y', L('Как сделать выбранную точку графика доступной без мыши?', 'Графиктің таңдалған нүктесін тінтуірсіз қалай қолжетімді етуге болады?', 'How to make a selected chart point accessible without a mouse?'), [
          L('Выбор стрелками и текстовая подпись значения с единицей', 'Нұсқамалармен таңдау және бірлігімен мәннің мәтіндік жазуы', 'Selection with arrow keys and a text readout of the value with its unit'),
          L('Только цветом', 'Тек түспен', 'Only by colour'),
          L('Только наведением мыши', 'Тек тінтуірді апару арқылы', 'Only by mouse hover'),
        ], 0, L('Цвет и наведение доступны не всем; текст и клавиши — всем.', 'Түс пен апару бәріне қолжетімді емес; мәтін мен пернелер — бәріне.', 'Colour and hover are not for everyone; text and keys are.'), 'vibe-coding'),
        numberQuiz('btns', L('На панели 5 кнопок, у 3 есть подпись и клавиша. Сколько нужно исправить?', 'Панельде 5 батырма, 3-еуінде жазу мен перне бар. Нешеуін түзету керек?', 'The panel has 5 buttons, 3 have a label and key. How many need fixing?'), 2, 0, undefined, L('5 − 3 = 2.', '5 − 3 = 2.', '5 − 3 = 2.'), 'vibe-coding'),
      ],
    },
    // 11
    {
      title: L('Сравнение двух версий', 'Екі нұсқаны салыстыру', 'Comparing two versions'),
      goal: L('Воспроизвести ошибку «при паузе входящие данные сдвигают выбранную точку», сравнить две версии паузы и проверить исправление на новом варианте.', '«Паузада келетін деректер таңдалған нүктені жылжытады» қатесін қайталау, үзілістің екі нұсқасын салыстыру және түзетуді жаңа нұсқада тексеру.', 'Reproduce the mistake “during pause incoming data moves the selected point”, compare two versions of pause and check the fix on a new variant.'),
      summary: L('График показывает последние 20 точек, выбор — номер точки в окне. Версия 1 добавляет строки и на паузе: окно сдвигается, и под тем же номером оказывается другая точка. Версия 2 складывает строки паузы в очередь и добавляет их после продолжения — точка стоит, строки не теряются.', 'График соңғы 20 нүктені көрсетеді, таңдау — терезедегі нүкте нөмірі. 1-нұсқа паузада да жолдар қосады: терезе жылжиды және сол нөмірдің астында басқа нүкте тұрады. 2-нұсқа пауза жолдарын кезекке жинап, жалғастырғаннан кейін қосады — нүкте тұрады, жолдар жоғалмайды.', 'The chart shows the last 20 points; the selection is a point number in the window. Version 1 adds rows even during the pause: the window shifts and another point sits under the same number. Version 2 puts pause rows into a queue and adds them after resuming — the point stays, no rows are lost.'),
      minutes: 13,
      practice: 16,
      skills: ['vibe-coding'],
      steps: [
        theory('versions', L('Две версии', 'Екі нұсқа', 'Two versions'), L(
          '```\n# версия 1\n    if kind == "row":\n        add(e)\n\n# версия 2\n    elif kind == "resume":\n        paused = False\n        for r in queue:\n            add(r)\n        queue = []\n    ...\n    if kind == "row":\n        if paused:\n            queue.append(e)\n            continue\n        add(e)\n```',
          '```\n# 1-нұсқа\n    if kind == "row":\n        add(e)\n\n# 2-нұсқа\n    elif kind == "resume":\n        paused = False\n        for r in queue:\n            add(r)\n        queue = []\n    ...\n    if kind == "row":\n        if paused:\n            queue.append(e)\n            continue\n        add(e)\n```',
          '```\n# version 1\n    if kind == "row":\n        add(e)\n\n# version 2\n    elif kind == "resume":\n        paused = False\n        for r in queue:\n            add(r)\n        queue = []\n    ...\n    if kind == "row":\n        if paused:\n            queue.append(e)\n            continue\n        add(e)\n```',
        )),
        lab({
          id: 'pause',
          mode: 'experiment',
          title: L('Точка уплывает', 'Нүкте жылжиды', 'The point drifts'),
          task: L('Наставник поставил паузу, выбрал точку — и она поползла по графику. Найди момент расхождения, перейди на версию 2 и проверь второй сценарий с другим моментом паузы.', 'Тәлімгер пауза қойып, нүктені таңдады — ол графикте жылжи бастады. Ауытқу сәтін тап, 2-нұсқаға өт және паузаның басқа сәті бар екінші сценарийді тексер.', 'The mentor paused and selected a point — and it crept along the chart. Find the divergence, switch to version 2 and check the second scenario with a different pause moment.'),
          scene: dash({ log: { n: 40 } }),
          variants: [{ actions: PAUSE_SEL }, { actions: [[3.0, 'pause'], [3.05, 'select', 15], [3.7, 'resume']] }],
          variantLabels: [L('Пауза в 2,6 с', '2,6 с-тағы пауза', 'Pause at 2.6 s'), L('Пауза в 3,0 с', '3,0 с-тағы пауза', 'Pause at 3.0 s')],
          program: py({ pause: 'shift' }),
          predict: { label: L('На сколько разных точек успеет указать выбор за паузу в сценарии 1?', '1-сценарийдегі пауза кезінде таңдау неше түрлі нүктені көрсетіп үлгереді?', 'How many different points will the selection point to during the pause in scenario 1?'), unit: '', compare: 'selShift' },
          checks: [metric('selStable', { eq: true, fail: L('Выбранная точка сдвинулась на паузе.', 'Таңдалған нүкте паузада жылжыды.', 'The selected point moved during the pause.') }), metric('lost', { eq: 0, fail: L('Строки паузы потеряны.', 'Пауза жолдары жоғалды.', 'Pause rows are lost.') }), matchTruth('points', 'validRows')],
          hints: [
            L('Жёлтые точки добавлены во время паузы — они и сдвигают окно.', 'Сары нүктелер паузада қосылған — олар терезені жылжытады.', 'The yellow points were added during the pause — they shift the window.'),
            L('Не добавляй строки, пока paused — но и не выбрасывай их.', 'paused кезінде жолдарды қоспа — бірақ лақтырма да.', 'Do not add rows while paused — but do not throw them away either.'),
            L('Версия 2: queue.append(e) на паузе, add(r) для каждой строки очереди после resume.', '2-нұсқа: паузада queue.append(e), resume-нан кейін кезектің әр жолы үшін add(r).', 'Version 2: queue.append(e) during the pause, add(r) for each queued row after resume.'),
          ],
          reference: ok(),
          wrong: bad({ pause: 'shift' }, L('Версия 1: окно сдвигается под выбором.', '1-нұсқа: терезе таңдау астында жылжиды.', 'Version 1: the window shifts under the selection.')),
          wrongs: [bad({ pause: 'drop' }, L('Точка стоит, но строки паузы выброшены.', 'Нүкте тұр, бірақ пауза жолдары лақтырылды.', 'The point stays, but the pause rows are thrown away.'))],
          skill: 'vibe-coding',
        }),
        choice('compare', L('Как честно сравнить две версии?', 'Екі нұсқаны қалай әділ салыстыруға болады?', 'How to compare two versions fairly?'), [
          L('Запустить обе на одних и тех же журналах и действиях и сравнить числа', 'Екеуін бірдей журналдар мен әрекеттерде іске қосып, сандарды салыстыру', 'Run both on the same logs and actions and compare the numbers'),
          L('Выбрать ту, что короче', 'Қысқасын таңдау', 'Pick the shorter one'),
          L('Спросить, какая нравится', 'Қайсысы ұнайтынын сұрау', 'Ask which one is liked'),
        ], 0, L('Одинаковые входы — иначе разница может быть в данных, а не в коде.', 'Бірдей кірістер — әйтпесе айырмашылық кодта емес, деректерде болуы мүмкін.', 'The same inputs — otherwise the difference may be in the data, not the code.'), 'vibe-coding'),
      ],
    },
    // 12
    {
      title: L('Проект «Панель робота из журнала»', '«Журналдан робот панелі» жобасы', 'Project “Robot panel from a log”'),
      goal: L('Довести панель до критериев готовности на трёх журналах и показать проверенный фрагмент изменения.', 'Панельді үш журналда дайындық критерийлеріне жеткізу және тексерілген өзгеріс фрагментін көрсету.', 'Bring the panel to the done criteria on three logs and show a checked fragment of the change.'),
      summary: L('Панель готова, когда выполнены все критерии: строки по контракту, единицы, разрывы, пустой журнал, пауза без сдвига и потерь, доступные кнопки. Каждое изменение проверяют запуском на журнале, а в защите показывают изменённые строки и числа до и после.', 'Барлық критерий орындалғанда панель дайын: келісім бойынша жолдар, бірліктер, үзілістер, бос журнал, жылжусыз және жоғалтусыз пауза, қолжетімді батырмалар. Әр өзгерісті журналда іске қосу арқылы тексереді, ал қорғауда өзгертілген жолдар мен дейінгі және кейінгі сандарды көрсетеді.', 'The panel is done when all criteria hold: rows per the contract, units, breaks, an empty log, a pause without shifting or losses, accessible buttons. Each change is checked by running on a log, and the defence shows the changed lines and the numbers before and after.'),
      minutes: 15,
      practice: 35,
      skills: ['vibe-coding', 'data'],
      steps: [
        theory('brief', L('Журналы проекта', 'Жоба журналдары', 'Project logs'), L(
          `${CONTRACT.ru}\n\n**Журналы:** A — 40 строк, 1200 мм/с, пропуск после 1,2 с, пауза с выбором точки; B — пустой журнал; C — 40 строк, два выпадения датчика, два пропуска, пауза с выбором.`,
          `${CONTRACT.kk}\n\n**Журналдар:** A — 40 жол, 1200 мм/с, 1,2 с-тан кейін өткізу, нүкте таңдауы бар пауза; B — бос журнал; C — 40 жол, датчиктің екі рет түсуі, екі өткізу, таңдауы бар пауза.`,
          `${CONTRACT.en}\n\n**Logs:** A — 40 rows, 1200 mm/s, a skip after 1.2 s, a pause with a point selection; B — an empty log; C — 40 rows, two sensor dropouts, two skips, a pause with a selection.`,
        )),
        choice('order', L('В каком порядке вносить исправления?', 'Түзетулерді қандай ретпен енгізу керек?', 'In what order to make the fixes?'), [
          L('По одному, с запуском после каждого', 'Бір-бірлеп, әрқайсысынан кейін іске қосып', 'One at a time, running after each'),
          L('Все сразу, потом один запуск', 'Бәрін бірден, кейін бір іске қосу', 'All at once, then one run'),
          L('Без запусков', 'Іске қосусыз', 'Without runs'),
        ], 0, L('Так видно, какое изменение что починило или сломало.', 'Сонда қай өзгеріс нені жөндегені немесе бұзғаны көрінеді.', 'That way you see which change fixed or broke what.'), 'vibe-coding'),
        lab({
          id: 'project',
          mode: 'project',
          title: L('Панель робота', 'Робот панелі', 'Robot panel'),
          task: L('Стартовая панель от ИИ проходит только первый взгляд. Прогони журналы A, B, C, найди расхождения, исправь по одному и защити решение данными.', 'ЖИ-дің бастапқы панелі тек бірінші көзқарастан өтеді. A, B, C журналдарын өткізіп, ауытқуларды тап, бір-бірлеп түзет және шешімді деректермен қорға.', 'The starting AI panel passes only at first glance. Run logs A, B and C, find the divergences, fix them one by one and defend the solution with data.'),
          scene: dash({}),
          variants: [
            { log: { n: 40, gapAfter: [12] }, actions: PAUSE_SEL },
            { log: { empty: true } },
            { log: { n: 40, gapAfter: [8, 30], nullAt: [5, 20] }, actions: [[3.0, 'pause'], [3.05, 'select', 12], [3.8, 'resume']] },
          ],
          variantLabels: [L('Журнал A', 'A журналы', 'Log A'), L('Журнал B', 'B журналы', 'Log B'), L('Журнал C', 'C журналы', 'Log C')],
          program: py({ skipNull: false, scale: false, gap: false, avg: 'unsafe', pause: 'shift', buttons: 'icon' }),
          checks: [metric('crashed', { eq: false }), matchTruth('points', 'validRows'), metric('emptyHandled', { eq: true }), metric('gapsOk', { eq: true }), metric('selStable', { eq: true }), metric('buttonsOk', { eq: true }), explainCheck(25)],
          explain: {
            prompt: L('Защита: покажите одно изменённое место (было → стало), скажите, какой журнал и какое число его проверили, и перечислите, что ещё исправлено.', 'Қорғау: бір өзгертілген орынды көрсетіңіз (болды → болды), оны қай журнал және қай сан тексергенін айтыңыз, тағы не түзетілгенін тізіп шығыңыз.', 'Defence: show one changed place (was → is), say which log and which number checked it, and list what else was fixed.'),
            rubric: [
              L('Показан фрагмент «было → стало»', '«Болды → болды» фрагменті көрсетілді', 'A “was → is” fragment is shown'),
              L('Названо число, которое подтвердило исправление', 'Түзетуді растаған сан аталды', 'The number confirming the fix is named'),
              L('Объяснена пауза с очередью', 'Кезекпен пауза түсіндірілді', 'The queued pause is explained'),
              L('Упомянуты пустой журнал и выпадения', 'Бос журнал мен түсіп қалулар айтылды', 'The empty log and dropouts are mentioned'),
            ],
          },
          hints: [
            L('C: ошибка типа на строке с None — пропусти её по контракту.', 'C: None бар жолда түр қатесі — келісім бойынша оны өткіз.', 'C: a type error on a row with None — skip it per the contract.'),
            L('B: деление на ноль в средней скорости.', 'B: орташа жылдамдықта нөлге бөлу.', 'B: division by zero in the average speed.'),
            L('A: точка сдвигается на паузе — версия с очередью из урока 11.', 'A: нүкте паузада жылжиды — 11-сабақтағы кезекті нұсқа.', 'A: the point shifts during the pause — the queued version from lesson 11.'),
          ],
          reference: { ...ok(), explain: 'Было: if kind == "row": add(e). Стало: на паузе queue.append(e), после resume add(r) для очереди. На журнале A сдвиг выбора был 9 точек, стал 0, потерь нет. Ещё добавил пропуск строк с None, деление на 1000, разрывы, сообщение No data на пустом журнале и подписи с клавишами.' },
          wrong: bad({ skipNull: false, scale: false, gap: false, avg: 'unsafe', pause: 'shift', buttons: 'icon' }, L('Стартовая панель от ИИ без проверок.', 'ЖИ-дің тексерусіз бастапқы панелі.', 'The starting AI panel without checks.'), { explain: 'Панель написал ИИ, на первом журнале график выглядит правильно, поэтому её можно сдавать без дополнительных проверок и запусков.' }),
          wrongs: [bad({ ...PANEL_OK, pause: 'drop' }, L('Пауза теряет строки.', 'Пауза жолдарды жоғалтады.', 'The pause loses rows.'), { explain: 'Исправил единицы, разрывы, пустой журнал, строки с None и кнопки, а на паузе просто пропускаю новые строки, чтобы точка не двигалась.' })],
          skill: 'vibe-coding',
        }),
      ],
    },
  ],
}
