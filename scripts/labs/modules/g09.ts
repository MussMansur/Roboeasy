/** G09 "AI in the control loop" — the clone scene (a line-following robot steered by a policy cloned from operator demonstrations). */

import { L, type L3, type ModuleSrc, answerIs, choice, explainCheck, lab, metric, numAnswer, numberQuiz, range, select, theory } from '../lib'

const sc = (extra: Record<string, unknown> = {}) => ({ kind: 'clone', ...extra })
const done = metric('completed', { eq: true, fail: L('Робот не доехал до конца трассы.', 'Робот трассаның соңына жетпеді.', 'The robot did not reach the end of the track.') })

const dataSel = (opts: string[]) =>
  select('data', L('Демонстрации для обучения', 'Оқытуға арналған көрсетілімдер', 'Demonstrations to learn from'), opts.map((v) => ({ value: v, label: DATA[v] })))
const DATA: Record<string, L3> = {
  straight: L('только прямая', 'тек түзу', 'only a straight'),
  soft: L('прямая и мягкие повороты', 'түзу және жұмсақ бұрылыстар', 'a straight and soft turns'),
  'soft+rec': L('+ примеры восстановления', '+ қалпына келтіру мысалдары', '+ recovery examples'),
  'soft+rec+sharp': L('+ примеры на крутых изгибах', '+ тік иілімдердегі мысалдар', '+ examples on sharp bends'),
}
const policySel = select('policy', L('Кто ведёт робота', 'Роботты кім жүргізеді', 'Who steers the robot'), [
  { value: 'timer', label: L('запись оператора по таймеру', 'оператор жазбасы таймер бойынша', 'the operator’s recording by the clock') },
  { value: 'clone', label: L('клон по наблюдениям', 'бақылаулар бойынша клон', 'the clone by observations') },
])
const lostSel = select('onLost', L('Линия пропала', 'Сызық жоғалды', 'The line is lost'), [
  { value: 'none', label: L('руль прямо', 'руль тура', 'wheel straight') },
  { value: 'hold', label: L('держать последний поворот и сбавить ход', 'соңғы бұрылысты ұстап, жүрісті бәсеңдету', 'hold the last turn and slow down') },
])
const confRange = range('confMin', L('Порог уверенности для резервного алгоритма', 'Резервтік алгоритмге арналған сенімділік шегі', 'Confidence threshold for the backup'), 0, 0.6, 0.1, '')

const BENCH: L3 = L(
  'Робот едет по линии шириной 50 мм со скоростью 150 мм/с. Датчик видит смещение от линии e (мм), угол к линии ψ и кривизну линии впереди κ — в пределах ±45 мм. Колёса чуть разные, и робот сам слегка уводит влево. Оператор показал, как он рулит; клон повторяет его действие из самых похожих примеров (три ближайших соседа). Демонстрации и трассы — учебные синтетические данные. Оранжевое кольцо — простой П-регулятор на той же трассе для сравнения.',
  'Робот ені 50 мм сызық бойымен 150 мм/с жылдамдықпен жүреді. Датчик ±45 мм шегінде сызықтан ығысуды e (мм), сызыққа бұрышты ψ және алдағы сызықтың қисықтығын κ көреді. Дөңгелектер сәл әртүрлі, және робот өзі сәл солға бұрылады. Оператор қалай басқаратынын көрсетті; клон оның әрекетін ең ұқсас мысалдардан қайталайды (үш жақын көрші). Көрсетілімдер мен трассалар — оқу синтетикалық деректері. Сарғылт сақина — салыстыруға арналған сол трассадағы қарапайым П-реттегіш.',
  'The robot drives along a 50 mm line at 150 mm/s. The sensor sees the offset from the line e (mm), the angle to the line ψ and the line’s curvature ahead κ — within ±45 mm. The wheels differ a little and the robot drifts slightly left by itself. The operator showed how they steer; the clone repeats their action from the most similar examples (three nearest neighbours). Demonstrations and tracks are synthetic teaching data. The orange ring is a plain P controller on the same track, for comparison.',
)

export const G09: ModuleSrc = {
  code: 'G09',
  family: 'general',
  track: 'ai-lab-g09',
  icon: 'Route',
  color: 'var(--blk-motor)',
  title: L('ИИ в контуре управления', 'Басқару контуріндегі ЖИ', 'AI in the control loop'),
  description: L(
    'Робот учится ехать по линии по демонстрациям оператора: наблюдение и действие, демонстрации, признаки линии, обучение повороту, новые изгибы, накопление ошибки, примеры восстановления, уверенность, граница скорости, резервный алгоритм и сравнение траекторий.',
    'Робот оператор көрсетілімдері бойынша сызықпен жүруді үйренеді: бақылау мен әрекет, көрсетілімдер, сызық белгілері, бұрылуға үйрету, жаңа иілімдер, қатенің жиналуы, қалпына келтіру мысалдары, сенімділік, жылдамдық шегі, резервтік алгоритм және траекторияларды салыстыру.',
    'A robot learns to follow a line from operator demonstrations: observation and action, demonstrations, line features, learning a turn, new bends, accumulating error, recovery examples, confidence, the speed limit, a backup algorithm and comparing trajectories.',
  ),
  prerequisites: [],
  after: ['ai-lab-g04', 'ai-lab-g05'],
  route: L('Данные и робототехника', 'Деректер және робототехника', 'Data and robotics'),
  units: [L('Наблюдаем и строим модель', 'Бақылаймыз және модель құрамыз', 'Observe and model'), L('Собираем и программируем', 'Жинаймыз және бағдарламалаймыз', 'Build and program'), L('Испытываем и защищаем проект', 'Сынаймыз және жобаны қорғаймыз', 'Test and defend the project')],
  sim: 'clone: робот на линии (кинематика двухколёсной тележки, небольшой увод), датчик e/ψ/κ в пределах ±45 мм, сход при |e| > 60 мм; политики — правило оператора, П-регулятор, воспроизведение по таймеру, клон (3 ближайших соседа по синтетическим демонстрациям: прямая, мягкие повороты, восстановление, крутые изгибы, нервный оператор); уверенность по расстоянию до примера, резервный алгоритм, удержание поворота при пропаже линии; теневой П-регулятор для сравнения',
  project: { pass: 'Клон на демонстрациях с прямой и мягкими поворотами доезжает до конца при сдвиге старта на половину ширины дорожки и пропаже линии на 300 мс, возвращается на линию быстрее 2 с — П-регулятор в тех же условиях сходит', catch: 'Поездка воспроизводится по таймеру и не исправляет сдвиг старта' },
  lessons: [
    // 1
    {
      title: L('Наблюдение и действие', 'Бақылау және әрекет', 'Observation and action'),
      goal: L('Выбрать, что робот наблюдает, чтобы его действие исправляло ошибку.', 'Роботтың әрекеті қатені түзететіндей ол нені бақылайтынын таңдау.', 'Choose what the robot observes so its action corrects the error.'),
      summary: L('Управление — это цикл: наблюдение → действие → новое наблюдение. Без наблюдения робот рулит вслепую, и небольшой увод уносит его с линии. Смещение e уже позволяет возвращаться, но робот раскачивается; смещение и угол ψ вместе дают спокойное движение.', 'Басқару — бұл цикл: бақылау → әрекет → жаңа бақылау. Бақылаусыз робот соқыр басқарады, және кішкене бұрылу оны сызықтан шығарады. e ығысуы қайтуға мүмкіндік береді, бірақ робот тербеледі; ығысу мен ψ бұрышы бірге тыныш қозғалыс береді.', 'Control is a loop: observation → action → a new observation. Without observation the robot steers blind and a small drift carries it off the line. The offset e already lets it come back, but the robot sways; offset and angle ψ together give a calm motion.'),
      minutes: 10,
      practice: 16,
      skills: ['control', 'machine-learning'],
      steps: [
        theory('bench', L('Трасса', 'Трасса', 'The track'), BENCH),
        lab({
          id: 'obs',
          title: L('Рулить вслепую', 'Соқыр басқару', 'Steering blind'),
          task: L('Оператор рулит по правилу, но ничего не видит. Дай ему наблюдения, чтобы робот доехал до конца ровно.', 'Оператор ереже бойынша басқарады, бірақ ештеңе көрмейді. Робот соңына дейін тегіс жететіндей оған бақылаулар бер.', 'The operator steers by a rule but sees nothing. Give them observations so the robot reaches the end smoothly.'),
          scene: sc({ policy: 'expert' }),
          controls: [select('obs', L('Что видит оператор', 'Оператор нені көреді', 'What the operator sees'), [
            { value: 'none', label: L('ничего', 'ештеңе', 'nothing') },
            { value: 'e', label: L('смещение e', 'e ығысуы', 'offset e') },
            { value: 'e+psi', label: L('смещение e и угол ψ', 'e ығысуы және ψ бұрышы', 'offset e and angle ψ') },
          ])],
          start: { obs: 'none' },
          predict: { label: L('Какую долю трассы пройдёт робот, %?', 'Робот трассаның қанша үлесін өтеді, %?', 'What share of the track will the robot cover, %?'), unit: 'pct', compare: 'progress' },
          checks: [done, metric('maxErr', { max: 15 })],
          hints: [
            L('Без наблюдения увод не исправить.', 'Бақылаусыз бұрылуды түзету мүмкін емес.', 'Without observation the drift cannot be corrected.'),
            L('Одного смещения мало для спокойной езды.', 'Тыныш жүру үшін бір ығысу аз.', 'Offset alone is not enough for a calm ride.'),
            L('Смещение и угол.', 'Ығысу және бұрыш.', 'Offset and angle.'),
          ],
          reference: { config: { obs: 'e+psi' } },
          wrong: { config: { obs: 'none' }, why: L('Вслепую.', 'Соқыр.', 'Blind.') },
          wrongs: [{ config: { obs: 'e' }, why: L('Раскачивается.', 'Тербеледі.', 'It sways.') }],
          skill: 'control',
        }),
        choice('loop', L('Почему запись действий без наблюдения не спасает от увода?', 'Неге бақылаусыз әрекеттер жазбасы бұрылудан құтқармайды?', 'Why does a recording of actions without observation not save from drift?'), [
          L('Действие не зависит от того, где робот сейчас', 'Әрекет роботтың қазір қайда екеніне тәуелді емес', 'The action does not depend on where the robot is now'),
          L('Запись слишком короткая', 'Жазба тым қысқа', 'The recording is too short'),
          L('Робот едет слишком медленно', 'Робот тым баяу жүреді', 'The robot is too slow'),
        ], 0, L('Замкнутый контур видит ошибку и отвечает на неё.', 'Тұйық контур қатені көріп, оған жауап береді.', 'A closed loop sees the error and answers it.'), 'control'),
      ],
    },
    // 2
    {
      title: L('Демонстрации оператора', 'Оператор көрсетілімдері', 'Operator demonstrations'),
      goal: L('Обучить клона на спокойных демонстрациях, а не на дёрганых.', 'Клонды дірілді емес, тыныш көрсетілімдерде үйрету.', 'Train the clone on calm demonstrations, not jerky ones.'),
      summary: L('Клон повторяет оператора — со всеми его ошибками. Нервный оператор дёргает руль, и в примерах рядом оказываются противоположные действия для одной и той же ситуации. Клон наследует этот шум и раскачивается. Качество демонстраций — первое условие обучения.', 'Клон операторды қайталайды — оның барлық қателерімен. Жүйкелі оператор рульді жұлқиды, және мысалдарда бір жағдай үшін қарама-қарсы әрекеттер қатар тұрады. Клон бұл шуды мұра етіп, тербеледі. Көрсетілімдер сапасы — оқытудың бірінші шарты.', 'The clone repeats the operator — with all their mistakes. A nervous operator jerks the wheel, and the examples hold opposite actions for the same situation. The clone inherits that noise and sways. The quality of demonstrations is the first condition of learning.'),
      minutes: 10,
      practice: 16,
      skills: ['machine-learning', 'data'],
      steps: [
        lab({
          id: 'demo',
          title: L('Нервный учитель', 'Жүйкелі мұғалім', 'A nervous teacher'),
          task: L('Клон обучен на демонстрациях нервного оператора и сходит с линии. Выбери другие демонстрации.', 'Клон жүйкелі оператордың көрсетілімдерінде оқытылған және сызықтан шығады. Басқа көрсетілімдерді таңда.', 'The clone learned from a nervous operator and leaves the line. Choose other demonstrations.'),
          scene: sc(),
          controls: [select('operator', L('Чьи демонстрации', 'Кімнің көрсетілімдері', 'Whose demonstrations'), [
            { value: 'nervous', label: L('нервный оператор', 'жүйкелі оператор', 'a nervous operator') },
            { value: 'calm', label: L('спокойный оператор', 'тыныш оператор', 'a calm operator') },
          ])],
          start: { operator: 'nervous' },
          predict: { label: L('Наибольшее смещение от линии, мм', 'Сызықтан ең үлкен ығысу, мм', 'Largest offset from the line, mm'), unit: 'mm', compare: 'maxErr' },
          checks: [done, metric('maxErr', { max: 20 })],
          hints: [
            L('Сравни, насколько спокойно едет клон.', 'Клонның қаншалық тыныш жүретінін салыстыр.', 'Compare how calmly the clone drives.'),
            L('Шум в примерах — шум в руле.', 'Мысалдардағы шу — рульдегі шу.', 'Noise in the examples is noise in the wheel.'),
            L('Спокойный оператор.', 'Тыныш оператор.', 'The calm operator.'),
          ],
          reference: { config: { operator: 'calm' } },
          wrong: { config: { operator: 'nervous' }, why: L('Шумные демонстрации.', 'Шулы көрсетілімдер.', 'Noisy demonstrations.') },
          skill: 'machine-learning',
        }),
        choice('copy', L('Чему учится клон?', 'Клон неге үйренеді?', 'What does the clone learn?'), [
          L('Повторять то, что делал оператор в похожей ситуации', 'Ұқсас жағдайда оператор не істегенін қайталау', 'To repeat what the operator did in a similar situation'),
          L('Находить лучший путь', 'Ең жақсы жолды табу', 'To find the best path'),
          L('Понимать правила дорожного движения', 'Жол қозғалысы ережелерін түсіну', 'To understand traffic rules'),
        ], 0, L('Клон не лучше своего учителя.', 'Клон өз мұғалімінен жақсы емес.', 'The clone is no better than its teacher.'), 'machine-learning'),
        numberQuiz('k', L('Клон усредняет 3 ближайших примера: 0,4, 0,5 и 0,6 рад/с. Какое действие он выберет?', 'Клон 3 жақын мысалды орташалайды: 0,4, 0,5 және 0,6 рад/с. Ол қандай әрекетті таңдайды?', 'The clone averages the 3 nearest examples: 0.4, 0.5 and 0.6 rad/s. What action will it choose?'), 0.5, 0.01, undefined, L('(0,4 + 0,5 + 0,6) / 3 = 0,5 рад/с.', '(0,4 + 0,5 + 0,6) / 3 = 0,5 рад/с.', '(0.4 + 0.5 + 0.6) / 3 = 0.5 rad/s.'), 'data'),
      ],
    },
    // 3
    {
      title: L('Признаки линии', 'Сызық белгілері', 'Line features'),
      goal: L('Выбрать признаки, по которым клон отличает ситуации.', 'Клон жағдайларды ажырататын белгілерді таңдау.', 'Choose the features by which the clone tells situations apart.'),
      summary: L('Клон ищет похожие примеры по признакам. Если признак один — смещение, ситуации «отъехал влево и уже возвращаюсь» и «отъехал влево и ухожу дальше» для него одинаковы. Угол ψ различает их, а кривизна κ подсказывает поворот заранее.', 'Клон ұқсас мысалдарды белгілер бойынша іздейді. Белгі біреу — ығысу болса, «солға кетіп, қайтып келемін» және «солға кетіп, әрі қарай кетемін» жағдайлары ол үшін бірдей. ψ бұрышы оларды ажыратады, ал κ қисықтығы бұрылысты алдын ала айтады.', 'The clone looks for similar examples by features. With one feature — offset — the situations “drifted left and coming back” and “drifted left and going further” are the same to it. The angle ψ tells them apart, and the curvature κ hints at a turn in advance.'),
      minutes: 10,
      practice: 16,
      skills: ['machine-learning', 'data'],
      steps: [
        lab({
          id: 'feat',
          title: L('Одинаковые ситуации', 'Бірдей жағдайлар', 'The same situations'),
          task: L('Робот стартует со сдвигом 25 мм. Выбери признаки, с которыми клон возвращается и едет точно.', 'Робот 25 мм ығысумен басталады. Клон қайтып, дәл жүретін белгілерді таңда.', 'The robot starts 25 mm off. Choose the features with which the clone returns and drives precisely.'),
          scene: sc({ offset: 25 }),
          controls: [select('features', L('Признаки', 'Белгілер', 'Features'), [
            { value: 'e', label: L('смещение e', 'e ығысуы', 'offset e') },
            { value: 'e,psi', label: L('e и угол ψ', 'e және ψ бұрышы', 'e and angle ψ') },
            { value: 'e,psi,k', label: L('e, ψ и кривизна κ', 'e, ψ және κ қисықтығы', 'e, ψ and curvature κ') },
          ])],
          start: { features: 'e' },
          predict: { label: L('Среднее смещение от линии, мм', 'Сызықтан орташа ығысу, мм', 'Mean offset from the line, mm'), unit: 'mm', compare: 'meanErr' },
          checks: [done, metric('meanErr', { max: 5 })],
          hints: [
            L('С одним признаком клон путает «возвращаюсь» и «ухожу».', 'Бір белгімен клон «қайтамын» мен «кетемін» шатастырады.', 'With one feature the clone mixes up “coming back” and “going away”.'),
            L('Угол помогает, но повороты всё ещё запаздывают.', 'Бұрыш көмектеседі, бірақ бұрылыстар әлі кешігеді.', 'The angle helps, but turns still lag.'),
            L('Все три признака.', 'Барлық үш белгі.', 'All three features.'),
          ],
          reference: { config: { features: 'e,psi,k' } },
          wrong: { config: { features: 'e' }, why: L('Мало признаков.', 'Белгілер аз.', 'Too few features.') },
          wrongs: [{ config: { features: 'e,psi' }, why: L('Повороты без подсказки.', 'Кеңессіз бұрылыстар.', 'Turns without a hint.') }],
          skill: 'machine-learning',
        }),
        choice('scale', L('Зачем признаки делят на масштаб (e/20, ψ/0,3)?', 'Неге белгілерді масштабқа бөледі (e/20, ψ/0,3)?', 'Why are features divided by a scale (e/20, ψ/0.3)?'), [
          L('Чтобы миллиметры не перевесили радианы при поиске похожих', 'Ұқсастарды іздегенде миллиметрлер радиандардан басым болмауы үшін', 'So millimetres do not outweigh radians when finding similar ones'),
          L('Чтобы числа были меньше', 'Сандар кіші болуы үшін', 'To make numbers smaller'),
          L('Так быстрее', 'Солай жылдамырақ', 'It is faster'),
        ], 0, L('Расстояние честно только в сравнимых единицах.', 'Қашықтық тек салыстырмалы бірліктерде әділ.', 'Distance is fair only in comparable units.'), 'data'),
        numberQuiz('dist', L('Пример отличается от ситуации на 10 мм по e и на 0,15 рад по ψ. Какое расстояние после масштаба (e/20, ψ/0,3)?', 'Мысал жағдайдан e бойынша 10 мм-ге және ψ бойынша 0,15 рад-қа ерекшеленеді. Масштабтан кейінгі қашықтық қандай (e/20, ψ/0,3)?', 'An example differs from the situation by 10 mm in e and 0.15 rad in ψ. What is the distance after scaling (e/20, ψ/0.3)?'), 0.71, 0.02, undefined, L('√(0,5² + 0,5²) ≈ 0,71.', '√(0,5² + 0,5²) ≈ 0,71.', '√(0.5² + 0.5²) ≈ 0.71.'), 'data'),
      ],
    },
    // 4
    {
      title: L('Обучение повороту', 'Бұрылуға үйрету', 'Learning a turn'),
      goal: L('Подобрать демонстрации, в которых есть повороты трассы.', 'Трасса бұрылыстары бар көрсетілімдерді таңдау.', 'Pick demonstrations that contain the track’s turns.'),
      summary: L('Клон, видевший только прямую, на первом повороте ищет похожий пример — а похожих нет: ближайший пример говорит «рули прямо». Чтобы клон умел поворачивать, повороты должны быть в демонстрациях.', 'Тек түзуді көрген клон бірінші бұрылыста ұқсас мысалды іздейді — ал ұқсастар жоқ: ең жақын мысал «тура жүр» дейді. Клон бұрыла алуы үшін бұрылыстар көрсетілімдерде болуы керек.', 'A clone that saw only a straight looks for a similar example at the first turn — and there are none: the nearest example says “steer straight”. For the clone to turn, turns must be in the demonstrations.'),
      minutes: 10,
      practice: 16,
      skills: ['machine-learning'],
      steps: [
        lab({
          id: 'turn',
          title: L('Только прямая', 'Тек түзу', 'Only a straight'),
          task: L('Клон учился только на прямой и не вписывается в поворот. Выбери демонстрации, с которыми он проходит трассу.', 'Клон тек түзуде оқыды және бұрылысқа сыймайды. Ол трассадан өтетін көрсетілімдерді таңда.', 'The clone learned only on a straight and misses the turn. Choose demonstrations with which it passes the track.'),
          scene: sc({ bias: 0 }),
          controls: [dataSel(['straight', 'soft'])],
          start: { data: 'straight' },
          predict: { label: L('Какую долю трассы пройдёт робот, %?', 'Робот трассаның қанша үлесін өтеді, %?', 'What share of the track will the robot cover, %?'), unit: 'pct', compare: 'progress' },
          checks: [done],
          hints: [
            L('Где робот сходит?', 'Робот қай жерде шығады?', 'Where does the robot leave?'),
            L('На повороте у клона нет похожих примеров.', 'Бұрылыста клонда ұқсас мысалдар жоқ.', 'At the turn the clone has no similar examples.'),
            L('Прямая и мягкие повороты.', 'Түзу және жұмсақ бұрылыстар.', 'A straight and soft turns.'),
          ],
          reference: { config: { data: 'soft' } },
          wrong: { config: { data: 'straight' }, why: L('Поворотов не было в примерах.', 'Мысалдарда бұрылыстар болмады.', 'There were no turns in the examples.') },
          skill: 'machine-learning',
        }),
        choice('cover', L('Какое правило о данных показывает этот урок?', 'Бұл сабақ деректер туралы қандай ережені көрсетеді?', 'What rule about data does this lesson show?'), [
          L('Модель уверенно работает только там, где были примеры', 'Модель тек мысалдар болған жерде сенімді жұмыс істейді', 'A model works reliably only where there were examples'),
          L('Больше прямых — лучше', 'Түзулер көп — жақсы', 'More straights is better'),
          L('Повороты не нужны', 'Бұрылыстар керек емес', 'Turns are not needed'),
        ], 0, L('Данные должны покрывать условия работы.', 'Деректер жұмыс жағдайларын қамтуы керек.', 'Data must cover the working conditions.'), 'machine-learning'),
        numberQuiz('w', L('Поворот радиусом 400 мм на скорости 150 мм/с. Какая угловая скорость, рад/с, нужна?', '150 мм/с жылдамдықта 400 мм радиусты бұрылыс. Қандай бұрыштық жылдамдық, рад/с, керек?', 'A 400 mm radius turn at 150 mm/s. What angular speed, rad/s, is needed?'), 0.375, 0.01, undefined, L('ω = v / R = 150 / 400 = 0,375 рад/с.', 'ω = v / R = 150 / 400 = 0,375 рад/с.', 'ω = v / R = 150 / 400 = 0.375 rad/s.'), 'control'),
      ],
    },
    // 5
    {
      title: L('Новые изгибы', 'Жаңа иілімдер', 'New bends'),
      goal: L('Научить клона крутым изгибам, которых не было в демонстрациях.', 'Клонды көрсетілімдерде болмаған тік иілімдерге үйрету.', 'Teach the clone the sharp bends that were not in the demonstrations.'),
      summary: L('На новой трассе есть изгибы радиусом 150 мм — круче всех, что видел клон. Ему нужна угловая скорость 1 рад/с, а самые сильные действия в примерах — около 0,4. Клон не придумывает новое: он выбирает из того, что видел. Нужны примеры на крутых изгибах.', 'Жаңа трассада 150 мм радиусты иілімдер бар — клон көргендердің бәрінен тік. Оған 1 рад/с бұрыштық жылдамдық керек, ал мысалдардағы ең күшті әрекеттер — шамамен 0,4. Клон жаңаны ойлап таппайды: көргенінен таңдайды. Тік иілімдердегі мысалдар керек.', 'The new track has bends of radius 150 mm — sharper than any the clone saw. It needs an angular speed of 1 rad/s, while the strongest actions in the examples are about 0.4. The clone invents nothing new: it chooses from what it saw. Examples on sharp bends are needed.'),
      minutes: 10,
      practice: 16,
      skills: ['machine-learning'],
      steps: [
        lab({
          id: 'sharp',
          title: L('Крутой изгиб', 'Тік иілім', 'A sharp bend'),
          task: L('На новой трассе клон вылетает на крутом изгибе. Добавь подходящие демонстрации.', 'Жаңа трассада клон тік иілімде ұшып шығады. Сәйкес көрсетілімдерді қос.', 'On the new track the clone flies off at a sharp bend. Add suitable demonstrations.'),
          scene: sc({ track: 'sharp' }),
          controls: [dataSel(['soft+rec', 'soft+rec+sharp'])],
          start: { data: 'soft+rec' },
          predict: { label: L('Какую долю трассы пройдёт робот, %?', 'Робот трассаның қанша үлесін өтеді, %?', 'What share of the track will the robot cover, %?'), unit: 'pct', compare: 'progress' },
          checks: [done],
          hints: [
            L('Посмотри, на каком изгибе робот сходит.', 'Робот қай иілімде шығатынына қара.', 'See at which bend the robot leaves.'),
            L('Такого изгиба не было в примерах.', 'Мұндай иілім мысалдарда болмаған.', 'There was no such bend in the examples.'),
            L('Добавь примеры на крутых изгибах.', 'Тік иілімдердегі мысалдарды қос.', 'Add examples on sharp bends.'),
          ],
          reference: { config: { data: 'soft+rec+sharp' } },
          wrong: { config: { data: 'soft+rec' }, why: L('Нет крутых изгибов в примерах.', 'Мысалдарда тік иілімдер жоқ.', 'No sharp bends in the examples.') },
          skill: 'machine-learning',
        }),
        numberQuiz('need', L('Изгиб R = 150 мм на 150 мм/с. Какая угловая скорость, рад/с?', '150 мм/с жылдамдықта R = 150 мм иілім. Қандай бұрыштық жылдамдық, рад/с?', 'A bend R = 150 mm at 150 mm/s. What angular speed, rad/s?'), 1, 0.01, undefined, L('150 / 150 = 1 рад/с.', '150 / 150 = 1 рад/с.', '150 / 150 = 1 rad/s.'), 'control'),
        choice('extra', L('Почему клон не может «догадаться» сильнее повернуть?', 'Неге клон күштірек бұрылуды «болжай» алмайды?', 'Why can’t the clone “guess” to turn harder?'), [
          L('Ближайшие соседи дают только действия из примеров', 'Жақын көршілер тек мысалдардағы әрекеттерді береді', 'Nearest neighbours give only actions from the examples'),
          L('Ему запрещено', 'Оған тыйым салынған', 'It is forbidden'),
          L('Мотор слабый', 'Мотор әлсіз', 'The motor is weak'),
        ], 0, L('За пределами примеров клон не экстраполирует.', 'Мысалдардан тыс клон экстраполяцияламайды.', 'Outside the examples the clone does not extrapolate.'), 'machine-learning'),
      ],
    },
    // 6
    {
      title: L('Ошибка накапливается', 'Қате жиналады', 'The error accumulates'),
      goal: L('Добавить в демонстрации возвраты на линию, чтобы клон исправлял сдвиг.', 'Клон ығысуды түзететіндей көрсетілімдерге сызыққа қайтуларды қосу.', 'Add returns to the line to the demonstrations so the clone corrects an offset.'),
      summary: L('Хороший оператор всегда едет по центру — поэтому в его демонстрациях нет ни одного примера «я в 25 мм от линии». Стоит клону чуть сойти, он попадает в незнакомую ситуацию, действует плохо, сходит ещё дальше — ошибка накапливается. Помогают примеры, где оператор специально стартует со сдвигом и возвращается.', 'Жақсы оператор әрқашан ортамен жүреді — сондықтан оның көрсетілімдерінде «мен сызықтан 25 мм-демін» деген бір де мысал жоқ. Клон сәл шықса, бейтаныс жағдайға түседі, нашар әрекет етеді, одан әрі шығады — қате жиналады. Оператор әдейі ығысумен бастап, қайтатын мысалдар көмектеседі.', 'A good operator always drives in the centre — so their demonstrations have not one example of “I am 25 mm off the line”. Once the clone drifts a little, it lands in an unknown situation, acts badly and drifts further — the error accumulates. Examples where the operator starts off-line on purpose and returns help.'),
      minutes: 11,
      practice: 16,
      skills: ['machine-learning', 'control'],
      steps: [
        lab({
          id: 'drift',
          title: L('Шаг в сторону', 'Бір қадам жанға', 'A step aside'),
          task: L('Старт на 25 мм левее линии. Клон не возвращается. Выбери демонстрации.', 'Старт сызықтан 25 мм солға. Клон қайтпайды. Көрсетілімдерді таңда.', 'The start is 25 mm left of the line. The clone does not return. Choose demonstrations.'),
          scene: sc({ offset: 25 }),
          controls: [dataSel(['soft', 'soft+rec'])],
          start: { data: 'soft' },
          predict: { label: L('Наибольшее смещение, мм', 'Ең үлкен ығысу, мм', 'Largest offset, mm'), unit: 'mm', compare: 'maxErr' },
          checks: [done, metric('recoverT', { max: 2 })],
          hints: [
            L('Есть ли в примерах ситуации «далеко от линии»?', 'Мысалдарда «сызықтан алыс» жағдайлар бар ма?', 'Are there “far from the line” situations in the examples?'),
            L('Нужны примеры возврата.', 'Қайту мысалдары керек.', 'Return examples are needed.'),
            L('+ примеры восстановления.', '+ қалпына келтіру мысалдары.', '+ recovery examples.'),
          ],
          reference: { config: { data: 'soft+rec' } },
          wrong: { config: { data: 'soft' }, why: L('Нет примеров возврата.', 'Қайту мысалдары жоқ.', 'No return examples.') },
          skill: 'machine-learning',
        }),
        choice('shift', L('Как называется расхождение между ситуациями в обучении и в работе?', 'Оқытудағы және жұмыстағы жағдайлар арасындағы алшақтық қалай аталады?', 'What is the mismatch between situations in training and in use called?'), [
          L('Сдвиг распределения', 'Таралудың ығысуы', 'Distribution shift'),
          L('Переобучение', 'Қайта оқыту', 'Overfitting'),
          L('Шум датчика', 'Датчик шуы', 'Sensor noise'),
        ], 0, L('Клон сам уводит себя туда, где не учился.', 'Клон өзін оқымаған жерге өзі апарады.', 'The clone itself drives into where it did not learn.'), 'machine-learning'),
        numberQuiz('grow', L('Каждую секунду клон отходит от линии в 1,5 раза дальше. Сейчас 4 мм. Сколько мм через 3 с?', 'Клон әр секунд сайын сызықтан 1,5 есе алысырақ кетеді. Қазір 4 мм. 3 с-тан кейін неше мм?', 'Every second the clone drifts 1.5 times further from the line. It is 4 mm now. How many mm after 3 s?'), 13.5, 0.1, L('мм', 'мм', 'mm'), L('4 · 1,5³ = 13,5 мм — ошибка растёт сама.', '4 · 1,5³ = 13,5 мм — қате өзі өседі.', '4 · 1.5³ = 13.5 mm — the error grows by itself.'), 'data'),
      ],
    },
    // 7
    {
      title: L('Сбор примеров восстановления', 'Қалпына келтіру мысалдарын жинау', 'Collecting recovery examples'),
      goal: L('Подобрать, с какого сдвига оператор показывает возврат, чтобы клон возвращался быстрее 1,3 с.', 'Клон 1,3 с-тан жылдам қайтуы үшін оператор қайтуды қай ығысудан көрсететінін таңдау.', 'Choose from which offset the operator shows the return so the clone comes back faster than 1.3 s.'),
      summary: L('Если оператор показывал возврат только с 5–10 мм, а робот оказался в 25 мм, ближайшие примеры описывают маленький сдвиг — и клон возвращается вяло. Примеры восстановления собирают в диапазоне, который реально встречается.', 'Оператор қайтуды тек 5–10 мм-ден көрсетсе, ал робот 25 мм-де болса, ең жақын мысалдар кішкене ығысуды сипаттайды — және клон баяу қайтады. Қалпына келтіру мысалдарын шын кездесетін ауқымда жинайды.', 'If the operator showed returns only from 5–10 mm and the robot is 25 mm off, the nearest examples describe a small offset — and the clone returns sluggishly. Recovery examples are collected over the range that really occurs.'),
      minutes: 10,
      practice: 16,
      skills: ['machine-learning', 'data'],
      steps: [
        lab({
          id: 'rec',
          title: L('Вялый возврат', 'Баяу қайту', 'A sluggish return'),
          task: L('Старт со сдвигом 25 мм. Подбери наибольший сдвиг в примерах восстановления, чтобы робот возвращался быстрее 1,3 с.', '25 мм ығысумен старт. Робот 1,3 с-тан жылдам қайтуы үшін қалпына келтіру мысалдарындағы ең үлкен ығысуды таңда.', 'A start 25 mm off. Choose the largest offset in the recovery examples so the robot returns faster than 1.3 s.'),
          scene: sc({ offset: 25 }),
          controls: [range('recRange', L('Наибольший сдвиг в примерах', 'Мысалдардағы ең үлкен ығысу', 'Largest offset in the examples'), 10, 40, 10, 'mm')],
          start: { recRange: 10 },
          predict: { label: L('Время возврата на линию, с', 'Сызыққа қайту уақыты, с', 'Time to return to the line, s'), unit: 's', compare: 'recoverT' },
          checks: [done, metric('recoverT', { max: 1.3 })],
          hints: [
            L('Робот в 25 мм, примеры — до 10 мм.', 'Робот 25 мм-де, мысалдар — 10 мм-ге дейін.', 'The robot is at 25 mm, the examples go up to 10 mm.'),
            L('Примеры должны покрыть 25 мм.', 'Мысалдар 25 мм-ді қамтуы керек.', 'The examples must cover 25 mm.'),
            L('40 мм.', '40 мм.', '40 mm.'),
          ],
          reference: { config: { recRange: 40 } },
          wrong: { config: { recRange: 10 }, why: L('Примеры не покрывают сдвиг.', 'Мысалдар ығысуды қамтымайды.', 'The examples do not cover the offset.') },
          alt: [{ config: { recRange: 20 } }],
          skill: 'data',
        }),
        choice('safe', L('Как безопасно собрать примеры восстановления на настоящем роботе?', 'Нақты роботта қалпына келтіру мысалдарын қалай қауіпсіз жинауға болады?', 'How to collect recovery examples safely on a real robot?'), [
          L('Ставить робота со сдвигом на медленной скорости и записывать возврат оператора', 'Роботты баяу жылдамдықта ығысумен қойып, оператордың қайтуын жазу', 'Place the robot off-line at low speed and record the operator’s return'),
          L('Ждать, пока клон сам съедет', 'Клон өзі шыққанша күту', 'Wait for the clone to drift off by itself'),
          L('Не собирать', 'Жинамау', 'Do not collect them'),
        ], 0, L('Сдвиг задают намеренно и под контролем.', 'Ығысуды әдейі және бақылаумен береді.', 'The offset is set on purpose and under control.'), 'machine-learning'),
        numberQuiz('half', L('Ширина дорожки 50 мм. Какой сдвиг, мм, — половина ширины?', 'Жол ені 50 мм. Қандай ығысу, мм, — еннің жартысы?', 'The track is 50 mm wide. What offset, mm, is half the width?'), 25, 0, L('мм', 'мм', 'mm'), L('50 / 2 = 25 мм — так проверяют в проекте.', '50 / 2 = 25 мм — жобада осылай тексереді.', '50 / 2 = 25 mm — that is the project’s test.'), 'data'),
      ],
    },
    // 8
    {
      title: L('Оценка уверенности', 'Сенімділікті бағалау', 'Estimating confidence'),
      goal: L('Включать резервный алгоритм, когда клон не уверен.', 'Клон сенімсіз болғанда резервтік алгоритмді қосу.', 'Switch on the backup algorithm when the clone is not sure.'),
      summary: L('Клон может сказать, насколько ситуация похожа на примеры: чем дальше ближайший пример, тем ниже уверенность. Без примеров восстановления уверенность на сдвиге падает до 0,3. Если ниже порога — рулит простое правило по e и ψ на половине скорости, пока клон снова не узнает ситуацию.', 'Клон жағдайдың мысалдарға қаншалық ұқсас екенін айта алады: ең жақын мысал неғұрлым алыс болса, сенімділік соғұрлым төмен. Қалпына келтіру мысалдарынсыз ығысуда сенімділік 0,3-ке дейін түседі. Шектен төмен болса — клон жағдайды қайта танығанша, жарты жылдамдықта e мен ψ бойынша қарапайым ереже басқарады.', 'The clone can tell how similar a situation is to the examples: the further the nearest example, the lower the confidence. Without recovery examples confidence on an offset falls to 0.3. Below the threshold a simple rule on e and ψ steers at half speed until the clone recognises the situation again.'),
      minutes: 11,
      practice: 16,
      skills: ['machine-learning', 'control'],
      steps: [
        lab({
          id: 'conf',
          title: L('Не уверен — не рули', 'Сенімсіз — басқарма', 'Unsure — hand over'),
          task: L('Клон без примеров восстановления, старт со сдвигом 25 мм. Подбери порог уверенности, ниже которого рулит резервное правило.', 'Қалпына келтіру мысалдарынсыз клон, 25 мм ығысумен старт. Одан төменде резервтік ереже басқаратын сенімділік шегін таңда.', 'A clone without recovery examples, a start 25 mm off. Choose the confidence threshold below which the backup rule steers.'),
          scene: sc({ offset: 25, data: 'soft' }),
          controls: [confRange],
          start: { confMin: 0 },
          predict: { label: L('Наименьшая уверенность клона', 'Клонның ең төмен сенімділігі', 'The clone’s lowest confidence'), unit: '', compare: 'minConf' },
          checks: [done, metric('recoverT', { max: 2 })],
          hints: [
            L('Порог 0 — резерв никогда не включается.', '0 шегі — резерв ешқашан қосылмайды.', 'Threshold 0 — the backup never switches on.'),
            L('Уверенность на сдвиге около 0,3.', 'Ығысуда сенімділік шамамен 0,3.', 'Confidence on the offset is about 0.3.'),
            L('Порог 0,5.', '0,5 шегі.', 'Threshold 0.5.'),
          ],
          reference: { config: { confMin: 0.5 } },
          wrong: { config: { confMin: 0 }, why: L('Резерв не включается.', 'Резерв қосылмайды.', 'The backup never switches on.') },
          wrongs: [{ config: { confMin: 0.3 }, why: L('Порог слишком низкий.', 'Шек тым төмен.', 'The threshold is too low.') }],
          skill: 'machine-learning',
        }),
        numberQuiz('c', L('Уверенность = 1 / (1 + d / 0,5). До ближайшего примера d = 1. Какая уверенность?', 'Сенімділік = 1 / (1 + d / 0,5). Ең жақын мысалға дейін d = 1. Сенімділік қандай?', 'Confidence = 1 / (1 + d / 0.5). The nearest example is at d = 1. What is the confidence?'), 0.33, 0.01, undefined, L('1 / (1 + 2) ≈ 0,33.', '1 / (1 + 2) ≈ 0,33.', '1 / (1 + 2) ≈ 0.33.'), 'data'),
        choice('high', L('Чем плох слишком высокий порог, например 0,9?', 'Тым жоғары шектің, мысалы 0,9, несі жаман?', 'What is bad about too high a threshold, say 0.9?'), [
          L('Клон почти всегда передаёт руль резерву, и обучение теряет смысл', 'Клон рульді әрдайым дерлік резервке береді, және оқытудың мәні жоғалады', 'The clone almost always hands over to the backup, and learning loses its point'),
          L('Робот поедет быстрее', 'Робот жылдамырақ жүреді', 'The robot goes faster'),
          L('Ничем', 'Ештеңе', 'Nothing'),
        ], 0, L('Порог — компромисс между осторожностью и пользой.', 'Шек — сақтық пен пайда арасындағы ымыра.', 'The threshold is a compromise between caution and use.'), 'machine-learning'),
      ],
    },
    // 9
    {
      title: L('Граница скорости', 'Жылдамдық шегі', 'The speed limit'),
      goal: L('Найти скорость, на которой клон без примеров крутых изгибов проходит новую трассу.', 'Тік иілім мысалдары жоқ клон жаңа трассадан өтетін жылдамдықты табу.', 'Find the speed at which a clone without sharp-bend examples passes the new track.'),
      summary: L('Клон выдаёт угловую скорость, которую оператор показывал на 150 мм/с. Если ехать медленнее, та же угловая скорость поворачивает робот круче на каждом миллиметре пути — и он вписывается в изгиб, которого не знал. У любого обученного регулятора есть граница скорости, проверенная опытом.', 'Клон оператор 150 мм/с-та көрсеткен бұрыштық жылдамдықты береді. Баяуырақ жүрсе, сол бұрыштық жылдамдық роботты жолдың әр миллиметрінде тігірек бұрады — және ол білмеген иілімге сыяды. Кез келген оқытылған реттегіштің тәжірибемен тексерілген жылдамдық шегі бар.', 'The clone outputs the angular speed the operator showed at 150 mm/s. Driving slower, the same angular speed turns the robot sharper per millimetre of path — and it fits a bend it did not know. Every learned controller has a speed limit checked by experiment.'),
      minutes: 11,
      practice: 16,
      skills: ['control', 'machine-learning'],
      steps: [
        lab({
          id: 'speed',
          title: L('Медленнее — значит круче', 'Баяу — демек тік', 'Slower means sharper'),
          task: L('Клон без примеров крутых изгибов сходит на новой трассе. Подбери наибольшую скорость, на которой он доезжает до конца.', 'Тік иілім мысалдары жоқ клон жаңа трассада шығады. Ол соңына жететін ең үлкен жылдамдықты таңда.', 'A clone without sharp-bend examples leaves the new track. Choose the highest speed at which it reaches the end.'),
          scene: sc({ track: 'sharp', data: 'soft+rec' }),
          controls: [range('speed', L('Скорость', 'Жылдамдық', 'Speed'), 60, 200, 10, 'mm/s')],
          start: { speed: 150 },
          predict: { label: L('Какую долю трассы пройдёт робот, %?', 'Робот трассаның қанша үлесін өтеді, %?', 'What share of the track will the robot cover, %?'), unit: 'pct', compare: 'progress' },
          checks: [done],
          hints: [
            L('Попробуй 100 мм/с, потом ищи выше.', '100 мм/с байқап көр, содан кейін жоғарырақ ізде.', 'Try 100 mm/s, then search higher.'),
            L('130 мм/с уже много.', '130 мм/с енді көп.', '130 mm/s is already too much.'),
            L('120 мм/с.', '120 мм/с.', '120 mm/s.'),
          ],
          reference: { config: { speed: 120 } },
          wrong: { config: { speed: 150 }, why: L('Слишком быстро для изгиба.', 'Иілім үшін тым жылдам.', 'Too fast for the bend.') },
          wrongs: [{ config: { speed: 130 }, why: L('Всё ещё слишком быстро.', 'Әлі де тым жылдам.', 'Still too fast.') }],
          alt: [{ config: { speed: 100 } }],
          skill: 'control',
        }),
        numberQuiz('r', L('Клон выдаёт 0,4 рад/с на скорости 60 мм/с. По какому радиусу, мм, поедет робот?', 'Клон 60 мм/с жылдамдықта 0,4 рад/с береді. Робот қай радиуспен, мм, жүреді?', 'The clone outputs 0.4 rad/s at 60 mm/s. What radius, mm, will the robot follow?'), 150, 1, L('мм', 'мм', 'mm'), L('R = v / ω = 60 / 0,4 = 150 мм.', 'R = v / ω = 60 / 0,4 = 150 мм.', 'R = v / ω = 60 / 0.4 = 150 mm.'), 'control'),
        choice('limit', L('Что записать в паспорт обученного регулятора?', 'Оқытылған реттегіш паспортына не жазу керек?', 'What to write in the learned controller’s datasheet?'), [
          L('На каких трассах и скоростях он проверен', 'Қандай трассалар мен жылдамдықтарда тексерілген', 'On which tracks and speeds it was tested'),
          L('Только точность на обучении', 'Тек оқытудағы дәлдік', 'Only the training accuracy'),
          L('Имя оператора', 'Оператордың аты', 'The operator’s name'),
        ], 0, L('Границы применения — часть результата.', 'Қолдану шекаралары — нәтиженің бөлігі.', 'The limits of use are part of the result.'), 'machine-learning'),
      ],
    },
    // 10
    {
      title: L('Резервный алгоритм', 'Резервтік алгоритм', 'A backup algorithm'),
      goal: L('Пережить пропажу линии на 300 мс посреди крутого изгиба.', 'Тік иілімнің ортасында сызықтың 300 мс жоғалуын өткеру.', 'Survive the line vanishing for 300 ms in the middle of a sharp bend.'),
      summary: L('На изгибе блик закрывает линию на 300 мс. Если в это время держать руль прямо, робот уходит по касательной и потом долго возвращается. Резервное правило: пока линии нет — держать последний поворот и сбавить ход. Изгиб продолжается, и робот остаётся на нём.', 'Иілімде жарқыл сызықты 300 мс жабады. Осы уақытта рульді тура ұстаса, робот жанама бойымен кетіп, содан кейін ұзақ қайтады. Резервтік ереже: сызық жоқ кезде — соңғы бұрылысты ұстап, жүрісті бәсеңдету. Иілім жалғасады, және робот онда қалады.', 'At a bend a glare hides the line for 300 ms. Holding the wheel straight then, the robot leaves along the tangent and returns for a long time. The backup rule: while the line is gone — hold the last turn and slow down. The bend continues and the robot stays on it.'),
      minutes: 10,
      practice: 16,
      skills: ['control'],
      steps: [
        lab({
          id: 'lost',
          title: L('Линия пропала', 'Сызық жоғалды', 'The line is gone'),
          task: L('На 6-й секунде, на крутом изгибе, линия пропадает на 300 мс. Выбери, что делать без линии.', '6-секундта, тік иілімде, сызық 300 мс жоғалады. Сызықсыз не істеу керектігін таңда.', 'At second 6, on a sharp bend, the line vanishes for 300 ms. Choose what to do without the line.'),
          scene: sc({ track: 'sharp', data: 'soft+rec+sharp', dropout: [6.0, 0.3] }),
          controls: [lostSel],
          start: { onLost: 'none' },
          predict: { label: L('Наибольшее смещение, мм', 'Ең үлкен ығысу, мм', 'Largest offset, mm'), unit: 'mm', compare: 'maxErr' },
          checks: [done, metric('maxErr', { max: 15 })],
          hints: [
            L('Без линии клон видит «всё ровно».', 'Сызықсыз клон «бәрі тегіс» көреді.', 'Without the line the clone sees “all straight”.'),
            L('Изгиб никуда не делся.', 'Иілім ешқайда кеткен жоқ.', 'The bend has not gone anywhere.'),
            L('Держать последний поворот.', 'Соңғы бұрылысты ұстау.', 'Hold the last turn.'),
          ],
          reference: { config: { onLost: 'hold' } },
          wrong: { config: { onLost: 'none' }, why: L('Руль прямо на изгибе.', 'Иілімде руль тура.', 'The wheel straight on a bend.') },
          skill: 'control',
        }),
        numberQuiz('dist', L('Линии нет 300 мс, скорость 150 мм/с. Сколько мм робот проедет вслепую?', 'Сызық 300 мс жоқ, жылдамдық 150 мм/с. Робот соқыр неше мм жүреді?', 'The line is gone for 300 ms at 150 mm/s. How many mm does the robot drive blind?'), 45, 1, L('мм', 'мм', 'mm'), L('150 · 0,3 = 45 мм.', '150 · 0,3 = 45 мм.', '150 · 0.3 = 45 mm.'), 'data'),
        choice('long', L('Линии нет уже 2 секунды. Что разумно?', 'Сызық 2 секунд бойы жоқ. Не істеген жөн?', 'The line has been gone for 2 seconds. What is sensible?'), [
          L('Остановиться: удержание поворота годится только на короткое время', 'Тоқтау: бұрылысты ұстау тек қысқа уақытқа жарайды', 'Stop: holding the turn is good only for a short time'),
          L('Ехать дальше', 'Әрі қарай жүру', 'Keep going'),
          L('Разогнаться', 'Үдеу', 'Speed up'),
        ], 0, L('У резервного алгоритма тоже есть срок.', 'Резервтік алгоритмнің де мерзімі бар.', 'A backup algorithm has a time limit too.'), 'control'),
      ],
    },
    // 11
    {
      title: L('Сравнение траекторий', 'Траекторияларды салыстыру', 'Comparing trajectories'),
      goal: L('Воспроизвести ошибку «поездка воспроизводится по таймеру», найти момент расхождения, изменить один параметр и проверить на новом варианте.', '«Сапар таймер бойынша қайталанады» қатесін қайталау, ауытқу сәтін табу, бір параметрді өзгерту және жаңа нұсқада тексеру.', 'Reproduce the mistake “the ride is replayed by the clock”, find the divergence, change one parameter and check on a new variant.'),
      summary: L('Проще всего «обучить» робота — записать, как оператор крутил руль, и проиграть запись по часам. На идеальной трассе это даже похоже на езду. Но запись не знает, где робот: небольшой увод колёс или сдвиг старта копятся, и траектория уходит от линии. Клон смотрит на линию на каждом шаге.', 'Роботты «оқытудың» ең оңай жолы — оператордың рульді қалай бұрағанын жазып, жазбаны сағат бойынша ойнату. Мінсіз трассада бұл тіпті жүруге ұқсайды. Бірақ жазба роботтың қайда екенін білмейді: дөңгелектердің кішкене бұрылуы немесе старттың ығысуы жиналып, траектория сызықтан кетеді. Клон әр қадамда сызыққа қарайды.', 'The easiest way to “teach” a robot is to record how the operator turned the wheel and play it back by the clock. On a perfect track it even looks like driving. But the recording does not know where the robot is: a small wheel drift or a start offset accumulates and the path leaves the line. The clone looks at the line at every step.'),
      minutes: 12,
      practice: 18,
      skills: ['control', 'machine-learning'],
      steps: [
        lab({
          id: 'timer',
          mode: 'experiment',
          title: L('Езда по часам', 'Сағат бойынша жүру', 'Driving by the clock'),
          task: L('Робот повторяет запись оператора по таймеру и сходит с линии. Найди момент расхождения, измени один параметр и проверь на новом варианте со сдвигом старта и пропажей линии.', 'Робот оператор жазбасын таймер бойынша қайталап, сызықтан шығады. Ауытқу сәтін тап, бір параметрді өзгерт және старт ығысуы мен сызық жоғалуы бар жаңа нұсқада тексер.', 'The robot replays the operator’s recording by the clock and leaves the line. Find the divergence, change one parameter and check on a new variant with a start offset and the line vanishing.'),
          scene: sc(),
          variants: [{ offset: 0 }, { offset: 25, dropout: [3, 0.3] }],
          variantLabels: [L('Ровный старт', 'Тегіс старт', 'A clean start'), L('Сдвиг и пропажа линии', 'Ығысу және сызық жоғалуы', 'Offset and lost line')],
          controls: [policySel],
          start: { policy: 'timer' },
          predict: { label: L('Какую долю трассы пройдёт робот, %?', 'Робот трассаның қанша үлесін өтеді, %?', 'What share of the track will the robot cover, %?'), unit: 'pct', compare: 'progress' },
          checks: [done, metric('maxErr', { max: 40 })],
          hints: [
            L('Сравни траекторию с линией: где они расходятся?', 'Траекторияны сызықпен салыстыр: олар қай жерде алшақтайды?', 'Compare the path with the line: where do they part?'),
            L('Запись не видит, где робот.', 'Жазба роботтың қайда екенін көрмейді.', 'The recording does not see where the robot is.'),
            L('Клон по наблюдениям.', 'Бақылаулар бойынша клон.', 'The clone by observations.'),
          ],
          reference: { config: { policy: 'clone' } },
          wrong: { config: { policy: 'timer' }, why: L('Запись без наблюдения.', 'Бақылаусыз жазба.', 'A recording without observation.') },
          skill: 'control',
        }),
        choice('when', L('Когда запись по таймеру всё же годится?', 'Таймер бойынша жазба қашан жарайды?', 'When is a timed recording acceptable?'), [
          L('Когда всё точно повторяется: станок, упоры, без увода', 'Бәрі дәл қайталанғанда: станок, тіректер, бұрылыссыз', 'When everything repeats exactly: a machine, end stops, no drift'),
          L('Всегда', 'Әрқашан', 'Always'),
          L('На крутых поворотах', 'Тік бұрылыстарда', 'On sharp turns'),
        ], 0, L('Без наблюдения ошибка не исправляется.', 'Бақылаусыз қате түзетілмейді.', 'Without observation an error is not corrected.'), 'control'),
        numberQuiz('drift', L('Увод 0,03 рад/с. На сколько радиан уйдёт курс за 10 с без исправления?', 'Бұрылу 0,03 рад/с. Түзетусіз 10 с-та бағыт неше радианға кетеді?', 'A drift of 0.03 rad/s. By how many radians does the heading go off in 10 s without correction?'), 0.3, 0.01, undefined, L('0,03 · 10 = 0,3 рад ≈ 17°.', '0,03 · 10 = 0,3 рад ≈ 17°.', '0.03 · 10 = 0.3 rad ≈ 17°.'), 'control'),
      ],
    },
    // 12
    {
      title: L('Проект «Робот возвращается на маршрут»', '«Робот маршрутқа қайтады» жобасы', 'Project “The robot returns to the route”'),
      goal: L('Довести клона до конца трассы при сдвиге старта и пропаже линии и сравнить его с П-регулятором.', 'Старт ығысуы мен сызық жоғалуында клонды трасса соңына жеткізу және оны П-реттегішпен салыстыру.', 'Bring the clone to the end of the track with a start offset and a lost line and compare it with a P controller.'),
      summary: L('Проект собирает модуль: наблюдения e, ψ, κ, демонстрации с примерами восстановления, порог уверенности с резервным правилом и удержание поворота при пропаже линии. Защита — числами: доля пройденного пути и время возврата у клона и у П-регулятора.', 'Жоба модульді жинайды: e, ψ, κ бақылаулары, қалпына келтіру мысалдары бар көрсетілімдер, резервтік ережесі бар сенімділік шегі және сызық жоғалғанда бұрылысты ұстау. Қорғау — сандармен: клон мен П-реттегіштің өткен жол үлесі және қайту уақыты.', 'The project brings the module together: observations e, ψ, κ, demonstrations with recovery examples, a confidence threshold with a backup rule and holding the turn on a lost line. The defence is numbers: the share of the path covered and the return time for the clone and the P controller.'),
      minutes: 15,
      practice: 35,
      skills: ['control', 'machine-learning'],
      steps: [
        theory('brief', L('Задача', 'Тапсырма', 'The task'), L(
          `${BENCH.ru}\n\n**Контрольный опыт:** демонстрации записаны на прямой и мягких поворотах. Испытай сдвиг старта на половину ширины дорожки (25 мм) и пропажу линии на 300 мс. Сравни с простым пропорциональным контроллером: какая доля пути пройдена и за сколько секунд робот возвращается на линию.`,
          `${BENCH.kk}\n\n**Бақылау тәжірибесі:** көрсетілімдер түзу мен жұмсақ бұрылыстарда жазылған. Старттың жол енінің жартысына (25 мм) ығысуын және сызықтың 300 мс жоғалуын сына. Қарапайым пропорционал контроллермен салыстыр: жолдың қанша үлесі өтілді және робот сызыққа неше секундта қайтады.`,
          `${BENCH.en}\n\n**Control experiment:** the demonstrations were recorded on a straight and soft turns. Test a start offset of half the track width (25 mm) and the line vanishing for 300 ms. Compare with a plain proportional controller: what share of the path is covered and in how many seconds the robot returns to the line.`,
        )),
        choice('plan', L('Что из этого НЕ поможет клону при сдвиге старта?', 'Старт ығысуында мыналардың қайсысы клонға КӨМЕКТЕСПЕЙДІ?', 'Which of these will NOT help the clone with a start offset?'), [
          L('Больше демонстраций идеальной езды по центру', 'Ортамен мінсіз жүрудің көбірек көрсетілімдері', 'More demonstrations of perfect driving in the centre'),
          L('Примеры восстановления', 'Қалпына келтіру мысалдары', 'Recovery examples'),
          L('Резервное правило при низкой уверенности', 'Төмен сенімділікте резервтік ереже', 'A backup rule at low confidence'),
        ], 0, L('Ещё больше примеров «в центре» не учат возвращаться.', '«Ортадағы» тағы көп мысалдар қайтуды үйретпейді.', 'Even more “in the centre” examples do not teach returning.'), 'machine-learning'),
        lab({
          id: 'project',
          mode: 'project',
          title: L('Возврат на маршрут', 'Маршрутқа қайту', 'Back to the route'),
          task: L('Стартовая версия воспроизводит запись по таймеру. Собери клона, который проходит оба варианта, и сравни его с П-регулятором.', 'Бастапқы нұсқа жазбаны таймер бойынша ойнатады. Екі нұсқадан өтетін клон жина және оны П-реттегішпен салыстыр.', 'The starting version replays a recording by the clock. Build a clone that passes both variants and compare it with the P controller.'),
          scene: sc(),
          variants: [{ offset: 25, dropout: [3, 0.3] }, { offset: -25, dropout: [5, 0.3] }],
          variantLabels: [L('Сдвиг влево', 'Солға ығысу', 'Offset left'), L('Сдвиг вправо', 'Оңға ығысу', 'Offset right')],
          controls: [policySel, dataSel(['soft', 'soft+rec']), lostSel, confRange],
          start: { policy: 'timer', data: 'soft', onLost: 'none', confMin: 0 },
          answers: [numAnswer('pprog', L('Доля пути П-регулятора, % (вариант 1)', 'П-реттегіштің жол үлесі, % (1-нұсқа)', 'P controller’s share of the path, % (variant 1)'), 'pct')],
          predict: { label: L('Время возврата клона на линию, с', 'Клонның сызыққа қайту уақыты, с', 'The clone’s time to return to the line, s'), unit: 's', compare: 'recoverT' },
          checks: [done, metric('recoverT', { max: 2 }), metric('maxErr', { max: 40 }), answerIs('pprog', 'pProgress', { tol: 2, variant: 0 }), explainCheck(25)],
          explain: {
            prompt: L('Защита: какую долю пути прошёл клон и П-регулятор, за сколько вернулся клон, что дали примеры восстановления и удержание поворота?', 'Қорғау: клон мен П-реттегіш жолдың қанша үлесін өтті, клон неше уақытта қайтты, қалпына келтіру мысалдары мен бұрылысты ұстау не берді?', 'Defence: what share of the path did the clone and the P controller cover, how fast did the clone return, what did recovery examples and holding the turn give?'),
            rubric: [
              L('Названы доли пути обоих', 'Екеуінің жол үлестері аталды', 'Both shares of the path are named'),
              L('Названо время возврата', 'Қайту уақыты аталды', 'The return time is named'),
              L('Объяснены примеры восстановления', 'Қалпына келтіру мысалдары түсіндірілді', 'Recovery examples are explained'),
              L('Объяснено поведение без линии', 'Сызықсыз мінез-құлық түсіндірілді', 'The behaviour without a line is explained'),
            ],
          },
          hints: [
            L('Клон по наблюдениям вместо таймера.', 'Таймер орнына бақылаулар бойынша клон.', 'The clone by observations instead of the timer.'),
            L('Примеры восстановления и удержание поворота.', 'Қалпына келтіру мысалдары және бұрылысты ұстау.', 'Recovery examples and holding the turn.'),
            L('Порог уверенности 0,3 подстрахует.', '0,3 сенімділік шегі сақтандырады.', 'A confidence threshold of 0.3 is a safety net.'),
          ],
          reference: { config: { policy: 'clone', data: 'soft+rec', onLost: 'hold', confMin: 0.3 }, answers: { pprog: 50.1 }, explain: 'Клон прошёл весь путь в обоих вариантах и вернулся на линию примерно за 1 секунду. П-регулятор в первом варианте прошёл только половину пути и сошёл, потому что раскачивается. Примеры восстановления научили клона возвращаться со сдвига 25 мм, а удержание поворота спасло при пропаже линии на 300 мс.' },
          wrong: { config: { policy: 'timer', data: 'soft', onLost: 'none', confMin: 0 }, answers: { pprog: 50.1 }, why: L('Езда по таймеру.', 'Таймер бойынша жүру.', 'Driving by the clock.'), explain: 'Робот повторяет запись хорошего оператора, поэтому должен ехать так же хорошо, как оператор, а П-регулятор прошёл половину пути.' },
          wrongs: [{ config: { policy: 'clone', data: 'soft', onLost: 'none', confMin: 0 }, answers: { pprog: 50.1 }, why: L('Клон без примеров восстановления и резерва.', 'Қалпына келтіру мысалдары мен резервсіз клон.', 'A clone without recovery examples and backup.'), explain: 'Клон обучен на прямой и мягких поворотах и смотрит на линию, поэтому он лучше П-регулятора, который прошёл половину пути.' }],
          skill: 'machine-learning',
        }),
      ],
    },
  ],
}
