/**
 * Predictions before the first run (step 2 of the method: “observation or
 * prediction”) for lessons whose first lab has no question before it.
 * The learner types a number before the first run; after it the lab shows
 * the guess next to what the run measured (`compare` is a metric or a
 * hidden fact of that scene). Not graded: the point is to compare.
 *
 * Keyed by module code and lesson number. The builder attaches each one to
 * the lesson's first lab step and fails if the metric does not exist.
 */
import { L, type L3 } from '../lib'

export type Prediction = { label: L3; unit?: string; compare: string }

const p = (ru: string, kk: string, en: string, compare: string, unit = ''): Prediction => ({ label: L(ru, kk, en), compare, ...(unit ? { unit } : {}) })

export const PREDICTIONS: Record<string, Prediction> = {
  // ── SPIKE ─────────────────────────────────────────────────────────────
  'S1-9': p('Какой интервал между отсчётами в записях?', 'Жазбалардағы өлшемдердің аралығы қандай?', 'What is the interval between samples in the records?', 'interval', 'ms'),
  'S1-11': p('Средняя ошибка стартовой программы', 'Бастапқы бағдарламаның орташа қатесі', 'Mean error of the starting program', 'rmsError', 'cm/s'),
  'S2-9': p('Сколько ложных вспышек красного даст покачивание?', 'Тербелу қызылды неше рет жалған жағады?', 'How many false red flashes will the rocking cause?', 'flashes'),
  'S2-10': p('Сколько ложных вспышек дадут два толчка?', 'Екі соққы неше жалған жарқыл береді?', 'How many false flashes will the two bumps cause?', 'flashes'),
  'S2-12': p('Через сколько секунд после события появится код?', 'Оқиғадан кейін код неше секундта шығады?', 'How many seconds after the event will the code appear?', 'codeLag', 's'),
  'S3-4': p('Ускорение с текущей массой', 'Қазіргі массамен үдеу', 'Acceleration with the current mass', 'accel', 'm/s2'),
  'S3-6': p('Ускорение на текущем уклоне (знак важен)', 'Қазіргі еңістегі үдеу (таңбасы маңызды)', 'Acceleration on the current slope (the sign matters)', 'accel', 'm/s2'),
  'S3-7': p('На какую высоту поднимется груз сейчас?', 'Жүк қазір қандай биіктікке көтеріледі?', 'How high will the load rise now?', 'liftH', 'm'),
  'S3-11': p('Наибольший рывок стартовой программы', 'Бастапқы бағдарламаның ең үлкен үдеуі', 'Peak acceleration of the starting program', 'aMax', 'm/s2'),
  'S4-3': p('Что покажет экран после поворота на 500°?', '500° бұрылыстан кейін экран не көрсетеді?', 'What will the screen show after a 500° turn?', 'shownNum', 'deg'),
  'S4-4': p('Где на шкале остановится стрелка?', 'Тіл шкаланың қай жерінде тоқтайды?', 'Where on the dial will the pointer stop?', 'dialEnd', 'deg'),
  'S4-6': p('Фактическая скорость без нагрузки', 'Жүктемесіз нақты жылдамдық', 'Actual speed without load', 'speedAct', 'deg/s'),
  'S4-7': p('На сколько уйдёт стрела после остановки?', 'Тоқтағаннан кейін жебе қаншаға ауытқиды?', 'How far will the arm drift after the stop?', 'drift', 'deg'),
  'S4-9': p('Сколько градусов пройдёт вал сейчас?', 'Білік қазір неше градус жүреді?', 'How many degrees will the shaft travel now?', 'travel', 'deg'),
  'S4-10': p('Насколько разойдутся валы без коррекции?', 'Түзетусіз біліктер қаншаға алшақтайды?', 'How far apart will the shafts get without correction?', 'syncErr', 'deg'),
  'S4-11': p('Сколько градусов насчитает энкодер за весь опыт, если вал упрётся на 900°?', 'Білік 900°-та тірелсе, энкодер бүкіл тәжірибеде неше градус санайды?', 'How many degrees will the encoder count in the whole run if the shaft stalls at 900°?', 'travel', 'deg'),
  'S5-2': p('Какое отражение покажет датчик над чёрным?', 'Қара беттің үстінде датчик қандай шағылысу көрсетеді?', 'What reflection will the sensor show over black?', 'refl', 'pct'),
  'S5-3': p('Контраст на текущей высоте', 'Қазіргі биіктіктегі контраст', 'Contrast at the current height', 'contrast', 'pct'),
  'S5-4': p('На сколько будут скакать показания на сером?', 'Сұр бетте көрсеткіштер қаншаға секіреді?', 'How much will the readings over grey jump?', 'swing', 'pct'),
  'S5-5': p('Какое отражение будет над глянцевой меткой?', 'Жылтыр белгінің үстінде шағылысу қандай болады?', 'What reflection will the glossy mark give?', 'refl', 'pct'),
  'S5-7': p('Сколько меток проедет датчик?', 'Датчик неше белгінің үстінен өтеді?', 'How many marks will the sensor pass?', 'count'),
  'S5-8': p('Сколько меток проедет датчик?', 'Датчик неше белгінің үстінен өтеді?', 'How many marks will the sensor pass?', 'count'),
  'S5-9': p('В скольких отсчётах пятно будет целиком над меткой на 220 мм/с?', '220 мм/с жылдамдықта дақ неше өлшемде белгінің үстінде толық болады?', 'In how many samples will the spot be fully over the mark at 220 mm/s?', 'fullSamples'),
  'S5-10': p('Какое число покажет программа сейчас?', 'Бағдарлама қазір қандай сан көрсетеді?', 'What number will the program show now?', 'shownNum'),
  'S5-11': p('Сколько меток проедет датчик вместе с мусором?', 'Қоқысты қоса, датчик неше белгіден өтеді?', 'How many marks will the sensor pass, junk included?', 'count'),
  'S5-12': p('Сколько меток на маршруте?', 'Бағытта неше белгі бар?', 'How many marks are on the route?', 'count'),
  'S6-4': p('Что вернёт датчик, если впереди пусто?', 'Алдыңғы жақ бос болса, датчик не қайтарады?', 'What will the sensor return when nothing is ahead?', 'distCm', 'cm'),
  'S6-5': p('На сколько повернётся стойка сейчас?', 'Тірек қазір қаншаға бұрылады?', 'How far will the turret turn now?', 'turretSweep', 'deg'),
  'S6-6': p('Средняя ошибка угла при плавном обзоре', 'Біркелкі шолудағы бұрыштың орташа қатесі', 'Mean angle error with a smooth sweep', 'angleLag', 'deg'),
  'S6-7': p('Сколько пар будет снято на стоящей стойке?', 'Тұрған тіректе неше жұп алынады?', 'How many pairs will be taken with the turret standing still?', 'pairs'),
  'S6-9': p('Какое расстояние покажет экран?', 'Экран қандай қашықтық көрсетеді?', 'What distance will the screen show?', 'shownNum', 'cm'),
  'S6-12': p('Какой угол выберет стартовая программа?', 'Бастапқы бағдарлама қандай бұрышты таңдайды?', 'Which angle will the starting program choose?', 'shownNum', 'deg'),
  'S7-8': p('Пик силы с жёсткой накладкой', 'Қатты төсеммен күштің ең үлкен мәні', 'Peak force with the hard pad', 'peakN', 'N'),
  'S7-12': p('Пик силы при дожиме рывком', 'Серпіліп қысқандағы күштің ең үлкен мәні', 'Peak force with the jerky squeeze', 'peakN', 'N'),
  'S8-4': p('Ошибка оценки положения сейчас', 'Қазіргі орын бағасының қатесі', 'Position estimate error now', 'estErr', 'mm'),
  'S8-8': p('Ошибка оценки после буксования без поправки', 'Түзетусіз тайғанаудан кейінгі баға қатесі', 'Estimate error after slipping, without a fix', 'estErr', 'mm'),
  'S8-12': p('Ошибка возврата на базу без поправки', 'Түзетусіз базаға оралу қатесі', 'Homing error without a fix', 'baseErr', 'mm'),
  'S9-4': p('Сколько проедет робот, если задачи идут по очереди?', 'Тапсырмалар кезекпен жүрсе, робот қанша жүреді?', 'How far will the robot go if the tasks run one after another?', 'xEnd', 'mm'),
  'S9-8': p('Через сколько робот остановится после флага?', 'Жалаушадан кейін робот қашан тоқтайды?', 'How long after the flag will the robot stop?', 'stopDelay', 'ms'),
  'S9-10': p('Сколько ложных STOP даст запись со сбоем?', 'Ақауы бар жазба неше жалған STOP береді?', 'How many false STOPs will the glitchy record give?', 'falseStops'),
  'S10-8': p('Что покажет счётчик после трёх деталей?', 'Үш бөлшектен кейін санауыш не көрсетеді?', 'What will the counter show after three parts?', 'shownNum'),

  // ── WeDo: short questions about one thing the child will see ─────────
  'W1-2': p('Сколько оборотов сделает колесо за 1 секунду?', 'Дөңгелек 1 секундта неше айналады?', 'How many turns will the wheel make in 1 second?', 'turns1'),
  'W1-6': p('Какой ход сейчас?', 'Қазір жүріс қанша?', 'How long is the stroke now?', 'strokeCm', 'cm'),
  'W1-7': p('Сколько раз поднимется флажок?', 'Жалауша неше рет көтеріледі?', 'How many times will the flag go up?', 'raises1'),
  'W1-8': p('Сколько подъёмов даст один выступ?', 'Бір шығыңқы неше рет көтереді?', 'How many lifts will one bump give?', 'raises1'),
  'W1-9': p('Сколько секунд между подъёмами сейчас?', 'Қазір көтерілулердің арасы неше секунд?', 'How many seconds between lifts now?', 'upGap', 's'),
  'W1-10': p('Сколько раз поднимется второй рычаг?', 'Екінші иінтірек неше рет көтеріледі?', 'How many times will the second lever go up?', 'raises2'),
  'W1-11': p('Какой ход сейчас?', 'Қазір жүріс қанша?', 'How long is the stroke now?', 'strokeCm', 'cm'),
  'W2-2': p('Что покажет счётчик после одного прохода?', 'Бір өтуден кейін санауыш не көрсетеді?', 'What will the counter show after one pass?', 'count'),
  'W2-5': p('Сколько раз прозвучит звук?', 'Дыбыс неше рет шығады?', 'How many beeps will there be?', 'beeps'),
  'W2-6': p('Сколько раз игрушка подойдёт к датчику?', 'Ойыншық датчикке неше рет жақындайды?', 'How many times will the toy come close to the sensor?', 'nearEvents'),
  'W2-8': p('Что покажет экран для улитки?', 'Ұлу үшін экран не көрсетеді?', 'What will the screen show for the snail?', 'count'),
  'W2-9': p('Игрушки едут близко. Что покажет экран?', 'Ойыншықтар жақын жүреді. Экран не көрсетеді?', 'The toys ride close together. What will the screen show?', 'count'),
  'W2-11': p('Что покажет счётчик сейчас?', 'Санауыш қазір не көрсетеді?', 'What will the counter show now?', 'count'),
  'W2-12': p('Сколько гостей придёт за день?', 'Бір күнде неше қонақ келеді?', 'How many visitors will come in a day?', 'passes'),
  'W3-2': p('Сколько раз рука наклонит модель?', 'Қол модельді неше рет еңкейтеді?', 'How many times will the hand tilt the model?', 'steady'),
  'W3-3': p('Сколько раз датчик скажет «влево»?', 'Датчик неше рет «солға» дейді?', 'How many times will the sensor say “left”?', 'countLeft'),
  'W3-5': p('Сколько раз упадёт поднос?', 'Науа неше рет құлайды?', 'How many times will the tray fall?', 'falls'),
  'W3-6': p('Сколько раз упадёт поднос?', 'Науа неше рет құлайды?', 'How many times will the tray fall?', 'falls'),
  'W3-8': p('Сколько раз упадёт поднос на узкой опоре?', 'Тар тіректегі науа неше рет құлайды?', 'How many times will the tray on the narrow base fall?', 'falls'),
  'W3-9': p('Сколько раз прозвучит сигнал?', 'Дабыл неше рет шығады?', 'How many times will the alarm sound?', 'beeps'),
  'W3-10': p('Сколько раз упадёт поднос?', 'Науа неше рет құлайды?', 'How many times will the tray fall?', 'falls'),
  'W3-11': p('Сколько раз упадёт поднос?', 'Науа неше рет құлайды?', 'How many times will the tray fall?', 'falls'),
  'W4-2': p('Какой будет размах крыла?', 'Қанат қаншалықты кең сермейді?', 'How wide will the wing swing?', 'swing', 'deg'),
  'W4-3': p('Сколько взмахов сделают крылья?', 'Қанаттар неше рет сермейді?', 'How many flaps will the wings make?', 'flaps'),
  'W4-4': p('Сколько взмахов сделает бабочка?', 'Көбелек неше рет сермейді?', 'How many flaps will the butterfly make?', 'flaps'),
  'W4-5': p('Насколько раскроются лепестки?', 'Күлтелер қаншаға ашылады?', 'How far will the petals open?', 'petalsEnd', 'deg'),
  'W4-7': p('Насколько раскроется цветок до прилёта насекомого?', 'Жәндік келгенге дейін гүл қаншаға ашылады?', 'How far will the flower open before the insect comes?', 'openEarly', 'deg'),
  'W4-8': p('Сколько раз перенесётся пыльца?', 'Тозаң неше рет тасымалданады?', 'How many times will pollen be carried?', 'pollenCount'),
  'W4-9': p('Как сомкнётся клюв в конце?', 'Соңында тұмсық қалай жабылады?', 'How far will the beak close at the end?', 'jawEnd', 'deg'),
  'W4-11': p('Как сомкнётся клюв в конце?', 'Соңында тұмсық қалай жабылады?', 'How far will the beak close at the end?', 'jawEnd', 'deg'),
  'W4-12': p('Сколько раз пыльца попадёт с A на B?', 'Тозаң A-дан B-ға неше рет жетеді?', 'How many times will pollen get from A to B?', 'transfers'),
  'W5-2': p('Сколько качаний сделает стол?', 'Үстел неше рет тербеледі?', 'How many shakes will the table make?', 'shakes'),
  'W5-4': p('Сколько раз упадёт дом?', 'Үй неше рет құлайды?', 'How many times will the house fall?', 'falls'),
  'W5-8': p('Через сколько секунд включится сигнал?', 'Дабыл неше секундтан кейін қосылады?', 'After how many seconds will the alarm go on?', 'alarmT', 's'),
  'W5-9': p('Как высоко поднимется вода?', 'Су қаншалықты биік көтеріледі?', 'How high will the water rise?', 'peak', 'cm'),
  'W5-10': p('Как высоко поднимется вода?', 'Су қаншалықты биік көтеріледі?', 'How high will the water rise?', 'peak', 'cm'),
  'W5-11': p('Сколько раз двинется заслонка?', 'Қақпақ неше рет қозғалады?', 'How many times will the flap move?', 'flapMoves'),
  'W5-12': p('Сколько раз упадёт первый дом?', 'Бірінші үй неше рет құлайды?', 'How many times will the first house fall?', 'falls'),
  'W6-2': p('Сколько жетонов выпадет?', 'Неше жетон түседі?', 'How many tokens will drop?', 'tokens'),
  'W6-3': p('Сколько жетонов выпадет?', 'Неше жетон түседі?', 'How many tokens will drop?', 'tokens'),
  'W6-4': p('Сколько раз жетон застрянет?', 'Жетон неше рет кептеледі?', 'How many times will a token get stuck?', 'jams'),
  'W6-5': p('Сколько жетонов выпадет?', 'Неше жетон түседі?', 'How many tokens will drop?', 'tokens'),
  'W6-6': p('Сколько рук останется без жетона?', 'Неше қол жетонсыз қалады?', 'How many hands will get no token?', 'missed'),
  'W6-8': p('Сколько раз огонёк ошибётся?', 'Шам неше рет қателеседі?', 'How many times will the light be wrong?', 'lightErrors'),
  'W6-9': p('Сколько рук получат жетон?', 'Неше қол жетон алады?', 'How many hands will get a token?', 'tokens'),
  'W6-10': p('Сколько секунд длится самое долгое ожидание?', 'Ең ұзақ күту неше секунд?', 'How many seconds is the longest wait?', 'waitMax', 's'),
  'W6-11': p('Сколько секунд длится самое долгое ожидание?', 'Ең ұзақ күту неше секунд?', 'How many seconds is the longest wait?', 'waitMax', 's'),
}
