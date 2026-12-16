/** A07 "Speed control" — the speedctl scene: a DC motor with a flywheel, load steps, readRpm() from an encoder and PWM on ENA (pin 5). */

import { L, type L3, type ModuleSrc, answerIs, choice, explainCheck, lab, metric, numAnswer, numberQuiz, range, select, theory } from '../lib'

interface C {
  open?: boolean
  kp?: number
  ki?: number
  u0?: number
  set?: number
  flip?: boolean
  byte?: boolean
  imax?: number
  ms?: number
  /** Sum the error only while |err| is below this, rpm. */
  near?: number
  /** Sum the error only while the command is inside 0…255. */
  sat?: boolean
}
const f1 = (v: number) => (Number.isInteger(v) ? `${v}.0` : `${v}`)
const ctl = (o: C = {}): string => {
  const ms = o.ms ?? 20
  const head = `const int SET = ${o.set ?? 100};       // wanted speed, rpm
const int U0 = ${o.u0 ?? 168};        // PWM that gives SET with the usual load
`
  if (o.open) {
    return `${head}
void setup() {
  Serial.begin(9600);
  analogWrite(ENA, U0);    // open loop: the same command whatever happens
}

void loop() {
  Serial.println(readRpm());
  delay(${ms});
}
`
  }
  const ki = o.ki ?? 0
  return `${head}const float KP = ${f1(o.kp ?? 2)};    // PWM per rpm of error
${ki ? `const float KI = ${f1(ki)};   // PWM per (rpm · s) of summed error
${o.imax !== undefined ? `const float IMAX = ${f1(o.imax)};  // limit of the summed error, rpm · s
` : ''}float integ = 0;
` : ''}
void setup() {
  Serial.begin(9600);
}

void loop() {
  int rpm = readRpm();
  int err = ${o.flip ? 'rpm - SET' : 'SET - rpm'};
${ki ? (o.sat ? `  int u = U0 + KP * err + KI * integ;
  if (u > 0 && u < 255) {      // the command is not at a limit: keep summing
    integ += err * ${ms / 1000};
  }
  u = constrain(u, 0, 255);
` : o.near !== undefined ? `  if (abs(err) < ${o.near}) {     // sum the error only near the setpoint
    integ += err * ${ms / 1000};
  }
` : `  integ += err * ${ms / 1000};
`) + `${o.imax !== undefined ? `  integ = constrain(integ, -IMAX, IMAX);
` : ''}` : ''}${o.sat ? '' : o.byte ? `  byte u = U0 + KP * err${ki ? ' + KI * integ' : ''};
` : `  int u = U0 + KP * err${ki ? ' + KI * integ' : ''};
  u = constrain(u, 0, 255);
`}  analogWrite(ENA, u);
  Serial.println(rpm);
  delay(${ms});
}
`
}

const spd = (extra: Record<string, unknown> = {}) => ({ kind: 'speedctl', ...extra })
const prog = (o: C) => ({ lang: 'arduino' as const, start: ctl(o) })
const ok = (o: C, more: Record<string, unknown> = {}) => ({ config: { program: ctl(o) }, ...more })
const bad = (o: C, why: L3, more: Record<string, unknown> = {}) => ({ config: { program: ctl(o) }, why, ...more })
const STEP = [[0, 0.01], [3, 0.04]]
const STEP2 = [[0, 0.01], [2, 0.05], [3.5, 0.02]]
const band = (fail?: L3) => metric('inBand', { eq: true, fail: fail ?? L('Последние 0,5 с скорость выходит из полосы 95–105.', 'Соңғы 0,5 с жылдамдық 95–105 жолағынан шығады.', 'In the last 0.5 s the speed leaves the 95–105 band.') })
const pwm = range('pwm', L('ШИМ', 'ШИМ', 'PWM'), 0, 255, 1)
const opts = (vals: number[]) => vals.map((v) => ({ value: v, label: L(`${v}`, `${v}`, `${v}`) }))

const BENCH = L(
  '**Стенд.** Мотор постоянного тока с маховиком; энкодер даёт `readRpm()` — скорость в об/мин, усреднённую за 50 мс. ШИМ подаётся на пин 5 (`ENA`). Без нагрузки при ШИМ 255 мотор крутится 200 об/мин; маховик разгоняется с постоянной времени 0,25 с. Нагрузка — тормозной момент на валу: обычная 0,01 Н·м, на третьей секунде она может вырасти до 0,04 Н·м.\n\nКонтрольный опыт модуля: уставка **100 об/мин**, на **3-й секунде** нагрузка растёт; критерий — последние **0,5 с** скорость внутри полосы **95–105**.',
  '**Стенд.** Маховигі бар тұрақты ток моторы; энкодер `readRpm()` береді — 50 мс ішінде орташаланған айн/мин жылдамдық. ШИМ 5-пинге (`ENA`) беріледі. Жүктемесіз ШИМ 255-те мотор 200 айн/мин айналады; маховик 0,25 с уақыт тұрақтысымен үдейді. Жүктеме — біліктегі тежеу моменті: әдеттегі 0,01 Н·м, үшінші секундта ол 0,04 Н·м-ге дейін өсуі мүмкін.\n\nМодульдің бақылау тәжірибесі: орнатым **100 айн/мин**, **3-секундта** жүктеме өседі; өлшем — соңғы **0,5 с** жылдамдық **95–105** жолағында.',
  '**The bench.** A DC motor with a flywheel; the encoder gives `readRpm()` — the speed in rpm averaged over 50 ms. PWM goes to pin 5 (`ENA`). With no load at PWM 255 the motor turns at 200 rpm; the flywheel speeds up with a time constant of 0.25 s. The load is a braking torque on the shaft: usually 0.01 N·m, at the third second it may grow to 0.04 N·m.\n\nThe module’s control experiment: a setpoint of **100 rpm**, the load grows at **second 3**; the criterion — over the last **0.5 s** the speed stays inside the **95–105** band.',
)

export const A07: ModuleSrc = {
  code: 'A07',
  family: 'arduino',
  track: 'ard-lab-a07',
  icon: 'Gauge',
  color: 'var(--blk-motion)',
  title: L('Регулирование скорости', 'Жылдамдықты реттеу', 'Speed control'),
  description: L(
    'Обратная связь по скорости: уставка и измерение, открытый контур, ошибка и пропорциональная поправка, предел команды, ступень нагрузки, интеграл и его ограничение, время установления, перерегулирование и выбор настроек.',
    'Жылдамдық бойынша кері байланыс: орнатым және өлшеу, ашық контур, қате және пропорционал түзету, команда шегі, жүктеме сатысы, интеграл және оны шектеу, орнығу уақыты, асыра реттеу және баптауларды таңдау.',
    'Speed feedback: setpoint and measurement, open loop, error and proportional correction, command limits, a load step, the integral and its limit, settling time, overshoot and choosing a tuning.',
  ),
  prerequisites: [],
  after: ['ard-lab-a06'],
  route: L('Arduino', 'Arduino', 'Arduino'),
  units: [L('Наблюдаем и строим модель', 'Бақылаймыз және модель құрамыз', 'Observe and model'), L('Собираем и программируем', 'Жинаймыз және бағдарламалаймыз', 'Build and program'), L('Испытываем и защищаем проект', 'Сынаймыз және жобаны қорғаймыз', 'Test and defend the project')],
  sim: 'speedctl: мотор с маховиком — установившаяся скорость n = 235,3 · (u/255 − (0,018 + TL)/0,12), не ниже 0, к ней скорость идёт с постоянной времени tau (0,25 с); нагрузка по расписанию [t, Н·м]; readRpm() — средняя скорость за 50 мс плюс шум σ 0,7 об/мин, целое; ШИМ на ENA (analogWrite держит 0…255, переменная byte переполняется сама); без программы — встроенный ПИ-регулятор с ограничением интеграла; метрики: среднее за последние 0,5 с, полоса, время установления после последнего возмущения, перерегулирование, пересечения уставки за 2 с',
  project: { pass: 'На обоих вариантах нагрузки последние 0,5 с внутри 95–105 и перерегулирование не больше 10 %; в защите — время установления и почему интеграл ограничен', catch: 'Открытый контур теряет скорость под нагрузкой; П-регулятор оставляет ошибку; интеграл без ограничения даёт большой выброс; слишком большой KI с медленным циклом раскачивает скорость вокруг уставки' },
  lessons: [
    // 1
    {
      title: L('Уставка и измерение', 'Орнатым және өлшеу', 'Setpoint and measurement'),
      goal: L('Подобрать ШИМ, при котором измеренная скорость равна уставке 100 об/мин.', 'Өлшенген жылдамдық 100 айн/мин орнатымына тең болатын ШИМ-ді таңдау.', 'Choose the PWM at which the measured speed equals the 100 rpm setpoint.'),
      summary: L('Уставка — скорость, которую мы хотим. Измерение — то, что даёт энкодер. Ошибка = уставка − измерение. Пока команда не зависит от измерения, совпадение держится только при тех условиях, при которых команду подобрали.', 'Орнатым — біз қалайтын жылдамдық. Өлшеу — энкодер беретін мән. Қате = орнатым − өлшеу. Команда өлшеуге тәуелді болмағанша, сәйкестік команда таңдалған жағдайларда ғана сақталады.', 'The setpoint is the speed we want. The measurement is what the encoder gives. Error = setpoint − measurement. While the command does not depend on the measurement, the match holds only under the conditions the command was chosen for.'),
      minutes: 10,
      practice: 15,
      skills: ['control'],
      steps: [
        theory('bench', L('Стенд', 'Стенд', 'The bench'), BENCH),
        lab({
          id: 'set',
          title: L('Ровно 100', 'Дәл 100', 'Exactly 100'),
          task: L('Обычная нагрузка. Подбери ШИМ, при котором скорость в конце 100 ± 3 об/мин, и запиши его.', 'Әдеттегі жүктеме. Соңында жылдамдық 100 ± 3 айн/мин болатын ШИМ-ді таңдап, жаз.', 'The usual load. Choose the PWM at which the final speed is 100 ± 3 rpm and write it down.'),
          scene: spd({ load: [[0, 0.01]], duration: 3 }),
          controls: [pwm],
          start: { pwm: 128 },
          answers: [numAnswer('u', L('ШИМ для 100 об/мин', '100 айн/мин үшін ШИМ', 'PWM for 100 rpm'))],
          predict: { label: L('Какая скорость при ШИМ 128?', 'ШИМ 128-де жылдамдық қандай?', 'What speed at PWM 128?'), unit: 'rpm', compare: 'last' },
          checks: [metric('last', { min: 97, max: 103, fail: L('Скорость не 100 ± 3.', 'Жылдамдық 100 ± 3 емес.', 'The speed is not 100 ± 3.') }), answerIs('u', 'pwmSet', { tol: 4 })],
          hints: [
            L('ШИМ 128 даёт около 64 об/мин.', 'ШИМ 128 шамамен 64 айн/мин береді.', 'PWM 128 gives about 64 rpm.'),
            L('Каждая единица ШИМ добавляет около 0,92 об/мин.', 'ШИМ-нің әр бірлігі шамамен 0,92 айн/мин қосады.', 'Each PWM unit adds about 0.92 rpm.'),
            L('ШИМ около 168.', 'ШИМ шамамен 168.', 'PWM about 168.'),
          ],
          reference: { config: { pwm: 168 }, answers: { u: 168 } },
          wrong: { config: { pwm: 128 }, answers: { u: 128 }, why: L('Половина ШИМ — не половина скорости.', 'ШИМ-нің жартысы — жылдамдықтың жартысы емес.', 'Half the PWM is not half the speed.') },
          skill: 'control',
        }),
        numberQuiz('err', L('Уставка 100 об/мин, энкодер показал 92. Какова ошибка?', 'Орнатым 100 айн/мин, энкодер 92 көрсетті. Қате қандай?', 'The setpoint is 100 rpm, the encoder showed 92. What is the error?'), 8, 0, L('об/мин', 'айн/мин', 'rpm'), L('100 − 92 = 8: скорость ниже нужной.', '100 − 92 = 8: жылдамдық қажеттен төмен.', '100 − 92 = 8: the speed is below the wanted one.'), 'control'),
      ],
    },
    // 2
    {
      title: L('Открытый контур', 'Ашық контур', 'Open loop'),
      goal: L('Измерить, как скорость в открытом контуре падает после роста нагрузки.', 'Жүктеме өскеннен кейін ашық контурда жылдамдық қалай төмендейтінін өлшеу.', 'Measure how the speed in open loop falls after the load grows.'),
      summary: L('В открытом контуре команда задана заранее и не смотрит на скорость. Нагрузка выросла — скорость упала, и команда этого не заметила. Подобрать один ШИМ сразу для двух нагрузок нельзя.', 'Ашық контурда команда алдын ала беріледі және жылдамдыққа қарамайды. Жүктеме өсті — жылдамдық төмендеді, ал команда мұны байқамады. Екі жүктемеге бірден бір ШИМ таңдау мүмкін емес.', 'In open loop the command is set in advance and does not look at the speed. The load grew — the speed fell, and the command did not notice. One PWM cannot suit two loads at once.'),
      minutes: 10,
      practice: 15,
      skills: ['control'],
      steps: [
        lab({
          id: 'open',
          mode: 'experiment',
          title: L('Нагрузка на третьей секунде', 'Үшінші секундтағы жүктеме', 'A load at second three'),
          task: L('ШИМ 168, на 3-й секунде нагрузка растёт. Запиши скорость до роста нагрузки и в конце опыта.', 'ШИМ 168, 3-секундта жүктеме өседі. Жүктеме өскенге дейінгі және тәжірибе соңындағы жылдамдықты жаз.', 'PWM 168, the load grows at second 3. Write the speed before the load grows and at the end of the run.'),
          scene: spd({ load: STEP }),
          controls: [pwm],
          start: { pwm: 168 },
          answers: [numAnswer('before', L('Скорость до нагрузки', 'Жүктемеге дейінгі жылдамдық', 'Speed before the load'), 'rpm'), numAnswer('after', L('Скорость в конце', 'Соңындағы жылдамдық', 'Final speed'), 'rpm')],
          predict: { label: L('Какой станет скорость после роста нагрузки?', 'Жүктеме өскеннен кейін жылдамдық қандай болады?', 'What will the speed be after the load grows?'), unit: 'rpm', compare: 'last' },
          checks: [answerIs('before', 'before', { tol: 2 }), answerIs('after', 'last', { tol: 2 })],
          hints: [
            L('До 3-й секунды около 100.', '3-секундқа дейін шамамен 100.', 'About 100 before second 3.'),
            L('После — смотри график в конце.', 'Кейін — соңындағы графикке қара.', 'After — look at the graph at the end.'),
            L('В конце около 41 об/мин.', 'Соңында шамамен 41 айн/мин.', 'About 41 rpm at the end.'),
          ],
          reference: { config: { pwm: 168 }, answers: { before: 100, after: 41.4 } },
          wrong: { config: { pwm: 168 }, answers: { before: 100, after: 100 }, why: L('Открытый контур не держит скорость.', 'Ашық контур жылдамдықты ұстамайды.', 'Open loop does not hold the speed.') },
          skill: 'control',
        }),
        numberQuiz('need', L('Какой ШИМ дал бы 100 об/мин при большой нагрузке 0,04 Н·м? (каждая единица ШИМ ≈ 0,92 об/мин; при 0,01 Н·м нужен 168, рост нагрузки на 0,03 Н·м требует +64)', '0,04 Н·м үлкен жүктемеде қай ШИМ 100 айн/мин берер еді? (ШИМ-нің әр бірлігі ≈ 0,92 айн/мин; 0,01 Н·м-де 168 керек, жүктеменің 0,03 Н·м-ге өсуі +64 талап етеді)', 'Which PWM would give 100 rpm with the heavy 0.04 N·m load? (each PWM unit ≈ 0.92 rpm; 168 is needed at 0.01 N·m, a 0.03 N·m rise needs +64)'), 232, 2, undefined, L('168 + 64 = 232 — но с ним при обычной нагрузке будет около 159 об/мин.', '168 + 64 = 232 — бірақ онымен әдеттегі жүктемеде шамамен 159 айн/мин болады.', '168 + 64 = 232 — but with it the usual load gives about 159 rpm.'), 'control'),
        choice('why-open', L('Почему открытый контур не удержал скорость?', 'Неге ашық контур жылдамдықты ұстамады?', 'Why did open loop not hold the speed?'), [
          L('Команда не зависит от измеренной скорости', 'Команда өлшенген жылдамдыққа тәуелді емес', 'The command does not depend on the measured speed'),
          L('Энкодер сломался', 'Энкодер бұзылды', 'The encoder broke'),
          L('ШИМ слишком мал всегда', 'ШИМ әрқашан тым аз', 'The PWM is always too small'),
        ], 0, L('Нужна обратная связь: измерить и поправить.', 'Кері байланыс керек: өлшеу және түзету.', 'Feedback is needed: measure and correct.'), 'control'),
      ],
    },
    // 3
    {
      title: L('Ошибка скорости', 'Жылдамдық қатесі', 'Speed error'),
      goal: L('Найти неверный знак ошибки, из-за которого регулятор не даёт мотору разогнаться.', 'Реттегіш моторды үдетпейтін қате таңбасын табу.', 'Find the wrong sign of the error that keeps the controller from letting the motor speed up.'),
      summary: L('Регулятор прибавляет команду, когда скорость ниже уставки, и убавляет, когда выше. Если перепутать знак (rpm − SET), всё наоборот: на старте ошибка −100, команда падает до 0, и мотор так и стоит.', 'Реттегіш жылдамдық орнатымнан төмен болса команданы қосады, жоғары болса азайтады. Таңбаны шатастырса (rpm − SET), бәрі керісінше: басында қате −100, команда 0-ге түседі, мотор тұра береді.', 'The controller adds to the command when the speed is below the setpoint and subtracts when above. If the sign is mixed up (rpm − SET), it is all backwards: at the start the error is −100, the command drops to 0 and the motor just stands.'),
      minutes: 10,
      practice: 15,
      skills: ['control', 'microcontrollers'],
      steps: [
        lab({
          id: 'sign',
          title: L('Мотор не трогается', 'Мотор қозғалмайды', 'The motor does not start'),
          task: L('Скетч с регулятором, а мотор стоит. Найди ошибку и добейся скорости 100 ± 3 об/мин.', 'Реттегіші бар скетч, ал мотор тұр. Қатені тауып, 100 ± 3 айн/мин жылдамдыққа жет.', 'A sketch with a controller, yet the motor stands. Find the mistake and reach 100 ± 3 rpm.'),
          scene: spd({ load: [[0, 0.01]], duration: 3 }),
          program: prog({ flip: true }),
          predict: { label: L('Какая будет скорость?', 'Жылдамдық қандай болады?', 'What will the speed be?'), unit: 'rpm', compare: 'last' },
          checks: [metric('errLast', { max: 3, fail: L('Скорость далека от 100.', 'Жылдамдық 100-ден алыс.', 'The speed is far from 100.') })],
          hints: [
            L('На старте rpm = 0. Посчитай err.', 'Басында rpm = 0. err-ді есепте.', 'At the start rpm = 0. Compute err.'),
            L('err получается −100, u = 168 − 200 < 0.', 'err −100 болады, u = 168 − 200 < 0.', 'err comes out −100, u = 168 − 200 < 0.'),
            L('int err = SET - rpm;', 'int err = SET - rpm;', 'int err = SET - rpm;'),
          ],
          reference: ok({}),
          wrong: bad({ flip: true }, L('Знак ошибки перепутан.', 'Қате таңбасы шатастырылған.', 'The sign of the error is mixed up.')),
          skill: 'control',
        }),
        choice('pos', L('Скорость 110 при уставке 100. Что должен сделать регулятор?', 'Орнатым 100 кезінде жылдамдық 110. Реттегіш не істеуі керек?', 'The speed is 110 with a setpoint of 100. What should the controller do?'), [
          L('Уменьшить команду: ошибка −10', 'Команданы азайту: қате −10', 'Lower the command: the error is −10'),
          L('Увеличить команду', 'Команданы көбейту', 'Raise the command'),
          L('Ничего', 'Ештеңе', 'Nothing'),
        ], 0, L('Знак ошибки говорит, в какую сторону поправлять.', 'Қате таңбасы қай жаққа түзету керегін айтады.', 'The sign of the error tells which way to correct.'), 'control'),
        numberQuiz('u-calc', L('U0 = 168, KP = 2, скорость 90 при уставке 100. Какая команда u?', 'U0 = 168, KP = 2, орнатым 100 кезінде жылдамдық 90. u командасы қандай?', 'U0 = 168, KP = 2, the speed is 90 with a setpoint of 100. What is the command u?'), 188, 0, undefined, L('168 + 2 · 10 = 188.', '168 + 2 · 10 = 188.', '168 + 2 · 10 = 188.'), 'control'),
      ],
    },
    // 4
    {
      title: L('Пропорциональная поправка', 'Пропорционал түзету', 'Proportional correction'),
      goal: L('Подобрать KP, при котором после роста нагрузки скорость остаётся не ниже 92 об/мин без раскачки.', 'Жүктеме өскеннен кейін жылдамдық тербеліссіз 92 айн/мин-нан төмен түспейтін KP-ні таңдау.', 'Choose KP so that after the load grows the speed stays at 92 rpm or above without swinging.'),
      summary: L('П-регулятор: u = U0 + KP · ошибка. Чем больше KP, тем сильнее поправка и меньше остаточная ошибка. Но П-регулятор всегда оставляет ошибку: без неё не было бы и поправки. Слишком большой KP раскачивает систему.', 'П-реттегіш: u = U0 + KP · қате. KP неғұрлым үлкен болса, түзету соғұрлым күшті және қалдық қате аз. Бірақ П-реттегіш әрқашан қате қалдырады: онсыз түзету де болмас еді. Тым үлкен KP жүйені тербелтеді.', 'A P controller: u = U0 + KP · error. The bigger KP, the stronger the correction and the smaller the residual error. But a P controller always leaves an error: without it there would be no correction. Too large a KP makes the system swing.'),
      minutes: 11,
      practice: 15,
      skills: ['control'],
      steps: [
        lab({
          id: 'kp',
          title: L('Сила поправки', 'Түзету күші', 'Correction strength'),
          task: L('KP = 1: после нагрузки скорость падает до 69. Подбери KP так, чтобы в конце скорость была не ниже 92 об/мин и не дрожала (разброс не больше 1 об/мин).', 'KP = 1: жүктемеден кейін жылдамдық 69-ға дейін түседі. Соңында жылдамдық 92 айн/мин-нан төмен болмайтындай және дірілдемейтіндей (шашырау 1 айн/мин-нан аспайтын) KP-ні таңда.', 'KP = 1: after the load the speed falls to 69. Choose KP so that the final speed is at least 92 rpm and does not shake (spread within 1 rpm).'),
          scene: spd({ load: STEP }),
          program: prog({ kp: 1 }),
          predict: { label: L('Какая скорость будет в конце при KP = 1?', 'KP = 1 кезінде соңында жылдамдық қандай болады?', 'What will the final speed be with KP = 1?'), unit: 'rpm', compare: 'last' },
          checks: [metric('last', { min: 92, fail: L('Остаточная ошибка слишком большая.', 'Қалдық қате тым үлкен.', 'The residual error is too large.') }), metric('ripple', { max: 1, fail: L('Скорость дрожит.', 'Жылдамдық дірілдейді.', 'The speed shakes.') })],
          hints: [
            L('KP = 3 даёт около 84.', 'KP = 3 шамамен 84 береді.', 'KP = 3 gives about 84.'),
            L('KP = 6 даёт около 91.', 'KP = 6 шамамен 91 береді.', 'KP = 6 gives about 91.'),
            L('KP = 8.', 'KP = 8.', 'KP = 8.'),
          ],
          reference: ok({ kp: 8 }),
          wrong: bad({ kp: 1 }, L('Поправка слабая.', 'Түзету әлсіз.', 'The correction is weak.')),
          skill: 'control',
        }),
        choice('resid', L('Почему П-регулятор не доводит скорость точно до 100 под нагрузкой?', 'Неге П-реттегіш жүктемеде жылдамдықты дәл 100-ге жеткізбейді?', 'Why does a P controller not bring the speed exactly to 100 under load?'), [
          L('Добавка к команде есть только пока есть ошибка', 'Командаға қосымша қате болғанда ғана бар', 'The extra command exists only while there is an error'),
          L('Мотор слишком слабый', 'Мотор тым әлсіз', 'The motor is too weak'),
          L('Энкодер врёт', 'Энкодер өтірік айтады', 'The encoder lies'),
        ], 0, L('Нужно +64 ШИМ: при KP 8 это ошибка около 8.', '+64 ШИМ керек: KP 8 кезінде бұл шамамен 8 қате.', '+64 PWM is needed: with KP 8 that is an error of about 8.'), 'control'),
        numberQuiz('kp-err', L('Нужна добавка 64 ШИМ, KP = 16. Какая ошибка останется (без учёта падения скорости)?', '64 ШИМ қосымша керек, KP = 16. Қандай қате қалады (жылдамдық төмендеуін есептемегенде)?', 'An extra 64 PWM is needed, KP = 16. What error remains (ignoring the speed drop)?'), 4, 0, L('об/мин', 'айн/мин', 'rpm'), L('64 / 16 = 4.', '64 / 16 = 4.', '64 / 16 = 4.'), 'control'),
      ],
    },
    // 5
    {
      title: L('Предел команды', 'Команда шегі', 'Command limits'),
      goal: L('Найти, почему мотор не разгоняется при большой ошибке, и ограничить команду диапазоном 0…255.', 'Үлкен қатеде мотор неге үдемейтінін тауып, команданы 0…255 ауқымымен шектеу.', 'Find why the motor does not speed up with a large error and limit the command to 0…255.'),
      summary: L('ШИМ принимает 0…255. Переменная типа byte хранит тоже 0…255, но лишнее не обрезает, а переполняется: 168 + 6 · 100 = 768 превращается в 0. Чем больше ошибка, тем хуже. Команду считают в int и ограничивают constrain(u, 0, 255).', 'ШИМ 0…255 қабылдайды. byte типті айнымалы да 0…255 сақтайды, бірақ артығын кеспейді, толып кетеді: 168 + 6 · 100 = 768 0-ге айналады. Қате неғұрлым үлкен болса, соғұрлым нашар. Команданы int-те есептеп, constrain(u, 0, 255) арқылы шектейді.', 'PWM takes 0…255. A byte variable also holds 0…255, but it does not cut off the extra — it overflows: 168 + 6 · 100 = 768 turns into 0. The bigger the error, the worse. The command is computed in int and limited with constrain(u, 0, 255).'),
      minutes: 10,
      practice: 15,
      skills: ['control', 'variables'],
      steps: [
        lab({
          id: 'limit',
          title: L('Мотор еле ползёт', 'Мотор әрең жылжиды', 'The motor barely crawls'),
          task: L('KP = 6, но мотор едва разгоняется. Найди переполнение и добейся скорости 100 ± 3 об/мин.', 'KP = 6, бірақ мотор әрең үдейді. Толып кетуді тауып, 100 ± 3 айн/мин жылдамдыққа жет.', 'KP = 6, but the motor barely speeds up. Find the overflow and reach 100 ± 3 rpm.'),
          scene: spd({ load: [[0, 0.01]], duration: 3 }),
          program: prog({ kp: 6, byte: true }),
          predict: { label: L('Какая будет скорость?', 'Жылдамдық қандай болады?', 'What will the speed be?'), unit: 'rpm', compare: 'last' },
          checks: [metric('errLast', { max: 3, fail: L('Скорость далека от 100.', 'Жылдамдық 100-ден алыс.', 'The speed is far from 100.') })],
          hints: [
            L('На старте u = 168 + 6 · 100 = 768.', 'Басында u = 168 + 6 · 100 = 768.', 'At the start u = 168 + 6 · 100 = 768.'),
            L('byte хранит только остаток от деления на 256.', 'byte тек 256-ға бөлгендегі қалдықты сақтайды.', 'A byte keeps only the remainder of division by 256.'),
            L('int u = ...; u = constrain(u, 0, 255);', 'int u = ...; u = constrain(u, 0, 255);', 'int u = ...; u = constrain(u, 0, 255);'),
          ],
          reference: ok({ kp: 6 }),
          wrong: bad({ kp: 6, byte: true }, L('Команда переполняется.', 'Команда толып кетеді.', 'The command overflows.')),
          skill: 'variables',
        }),
        numberQuiz('wrap', L('byte u = 300. Что окажется в u?', 'byte u = 300. u-да не болады?', 'byte u = 300. What ends up in u?'), 44, 0, undefined, L('300 − 256 = 44.', '300 − 256 = 44.', '300 − 256 = 44.'), 'variables'),
        choice('sat', L('Команда упёрлась в 255, а скорость всё ещё ниже уставки. Что это значит?', 'Команда 255-ке тірелді, ал жылдамдық әлі орнатымнан төмен. Бұл нені білдіреді?', 'The command hit 255, but the speed is still below the setpoint. What does it mean?'), [
          L('Мотору не хватает сил: регулятор больше ничего не может', 'Моторға күш жетпейді: реттегіш бұдан артық ештеңе істей алмайды', 'The motor lacks power: the controller can do nothing more'),
          L('Нужно увеличить KP', 'KP-ні көбейту керек', 'KP must be increased'),
          L('Энкодер сломан', 'Энкодер бұзылған', 'The encoder is broken'),
        ], 0, L('Насыщение — граница возможностей привода.', 'Қанығу — жетек мүмкіндіктерінің шекарасы.', 'Saturation is the limit of the drive.'), 'control'),
      ],
    },
    // 6
    {
      title: L('Ступень нагрузки', 'Жүктеме сатысы', 'A load step'),
      goal: L('Измерить, какая ошибка остаётся у П-регулятора после ступени нагрузки.', 'Жүктеме сатысынан кейін П-реттегіште қандай қате қалатынын өлшеу.', 'Measure what error a P controller leaves after a load step.'),
      summary: L('Ступень нагрузки — резкий рост тормозного момента. П-регулятор частично возвращает скорость, но остаётся ошибка, и она тем больше, чем больше нагрузка. Это повод добавить в регулятор память об ошибке.', 'Жүктеме сатысы — тежеу моментінің кенет өсуі. П-реттегіш жылдамдықты ішінара қайтарады, бірақ қате қалады, және жүктеме неғұрлым үлкен болса, ол соғұрлым үлкен. Бұл реттегішке қате туралы жад қосуға себеп.', 'A load step is a sudden rise of the braking torque. A P controller partly brings the speed back, but an error remains, and the larger the load, the larger it is. That is a reason to give the controller a memory of the error.'),
      minutes: 10,
      practice: 15,
      skills: ['control', 'data'],
      steps: [
        lab({
          id: 'step',
          mode: 'experiment',
          title: L('Ступень 0,04', '0,04 сатысы', 'A 0.04 step'),
          task: L('П-регулятор KP = 6, на 3-й секунде нагрузка растёт до 0,04 Н·м. Запиши скорость в конце опыта.', 'П-реттегіш KP = 6, 3-секундта жүктеме 0,04 Н·м-ге дейін өседі. Тәжірибе соңындағы жылдамдықты жаз.', 'A P controller with KP = 6, the load grows to 0.04 N·m at second 3. Write the speed at the end of the run.'),
          scene: spd({ load: STEP }),
          program: prog({ kp: 6 }),
          answers: [numAnswer('after', L('Скорость в конце', 'Соңындағы жылдамдық', 'Final speed'), 'rpm')],
          predict: { label: L('Какая скорость будет в конце?', 'Соңында жылдамдық қандай болады?', 'What will the final speed be?'), unit: 'rpm', compare: 'last' },
          checks: [answerIs('after', 'last', { tol: 1.5 })],
          hints: [
            L('Смотри среднюю скорость в конце.', 'Соңындағы орташа жылдамдыққа қара.', 'Look at the mean speed at the end.'),
            L('С нагрузкой 0,04 около 91.', '0,04 жүктемемен шамамен 91.', 'About 91 with the 0.04 load.'),
            L('С большей нагрузкой ошибка больше.', 'Үлкен жүктемеде қате үлкен.', 'With a larger load the error is larger.'),
          ],
          reference: { config: { program: ctl({ kp: 6 }) }, answers: { after: 91 } },
          wrong: { config: { program: ctl({ kp: 6 }) }, answers: { after: 100 }, why: L('П-регулятор оставляет ошибку.', 'П-реттегіш қате қалдырады.', 'A P controller leaves an error.') },
          skill: 'control',
        }),
        choice('fix', L('Что уберёт остаточную ошибку?', 'Қалдық қатені не жояды?', 'What removes the residual error?'), [
          L('Сумма ошибки за время: она растёт, пока ошибка не исчезнет', 'Уақыт бойынша қате қосындысы: ол қате жойылғанша өседі', 'The sum of the error over time: it grows until the error is gone'),
          L('Ещё больший KP', 'Одан да үлкен KP', 'An even larger KP'),
          L('Задержка delay()', 'delay() кідірісі', 'A delay()'),
        ], 0, L('Это интегральная часть регулятора.', 'Бұл реттегіштің интегралдық бөлігі.', 'That is the integral part of the controller.'), 'control'),
        numberQuiz('drop', L('До нагрузки 100, в конце 91. Какая остаточная ошибка, %?', 'Жүктемеге дейін 100, соңында 91. Қалдық қате қандай, %?', 'Before the load 100, at the end 91. What is the residual error, %?'), 9, 0.5, L('%', '%', '%'), L('(100 − 91) / 100 = 9 %.', '(100 − 91) / 100 = 9 %.', '(100 − 91) / 100 = 9 %.'), 'data'),
      ],
    },
    // 7
    {
      title: L('Накопление ошибки', 'Қатенің жинақталуы', 'Accumulating the error'),
      goal: L('Добавить интегральную часть и пройти контрольный опыт: последние 0,5 с внутри 95–105.', 'Интегралдық бөлікті қосып, бақылау тәжірибесінен өту: соңғы 0,5 с 95–105 ішінде.', 'Add the integral part and pass the control experiment: the last 0.5 s inside 95–105.'),
      summary: L('Интеграл — сумма ошибки за время: integ += err · dt. Пока скорость ниже уставки, сумма растёт и добавляет команде всё больше, пока ошибка не исчезнет. ПИ-регулятор: u = U0 + KP · err + KI · integ.', 'Интеграл — уақыт бойынша қате қосындысы: integ += err · dt. Жылдамдық орнатымнан төмен болғанда қосынды өседі және қате жойылғанша командаға көбірек қосады. ПИ-реттегіш: u = U0 + KP · err + KI · integ.', 'The integral is the sum of the error over time: integ += err · dt. While the speed is below the setpoint the sum grows and adds more and more to the command until the error is gone. A PI controller: u = U0 + KP · err + KI · integ.'),
      minutes: 12,
      practice: 16,
      skills: ['control'],
      steps: [
        theory('pi', L('ПИ-регулятор в скетче', 'Скетчтегі ПИ-реттегіш', 'A PI controller in a sketch'), L(
          '```cpp\nconst float KI = 20.0;\nfloat integ = 0;\n...\nint err = SET - rpm;\ninteg += err * 0.02;        // цикл 20 мс\nint u = U0 + KP * err + KI * integ;\nu = constrain(u, 0, 255);\n```\n\nKI — сколько ШИМ добавляет каждая единица суммы (об/мин · с).',
          '```cpp\nconst float KI = 20.0;\nfloat integ = 0;\n...\nint err = SET - rpm;\ninteg += err * 0.02;        // цикл 20 мс\nint u = U0 + KP * err + KI * integ;\nu = constrain(u, 0, 255);\n```\n\nKI — қосындының әр бірлігі (айн/мин · с) қанша ШИМ қосатыны.',
          '```cpp\nconst float KI = 20.0;\nfloat integ = 0;\n...\nint err = SET - rpm;\ninteg += err * 0.02;        // a 20 ms loop\nint u = U0 + KP * err + KI * integ;\nu = constrain(u, 0, 255);\n```\n\nKI is how much PWM each unit of the sum (rpm · s) adds.',
        )),
        lab({
          id: 'integral',
          title: L('Контрольный опыт', 'Бақылау тәжірибесі', 'The control experiment'),
          task: L('П-регулятор KP = 3 оставляет скорость около 84. Добавь интеграл с KI = 20, чтобы последние 0,5 с скорость была внутри 95–105.', 'KP = 3 П-реттегіш жылдамдықты шамамен 84-те қалдырады. Соңғы 0,5 с жылдамдық 95–105 ішінде болатындай KI = 20 интегралын қос.', 'A P controller with KP = 3 leaves the speed at about 84. Add an integral with KI = 20 so that over the last 0.5 s the speed is inside 95–105.'),
          scene: spd({ load: STEP }),
          program: prog({ kp: 3 }),
          predict: { label: L('Какой будет скорость в конце без интеграла?', 'Интегралсыз соңында жылдамдық қандай болады?', 'What will the final speed be without the integral?'), unit: 'rpm', compare: 'last' },
          checks: [band()],
          hints: [
            L('Объяви const float KI = 20.0; и float integ = 0;', 'const float KI = 20.0; және float integ = 0; жарияла', 'Declare const float KI = 20.0; and float integ = 0;'),
            L('В loop(): integ += err * 0.02;', 'loop()-та: integ += err * 0.02;', 'In loop(): integ += err * 0.02;'),
            L('int u = U0 + KP * err + KI * integ;', 'int u = U0 + KP * err + KI * integ;', 'int u = U0 + KP * err + KI * integ;'),
          ],
          reference: ok({ kp: 3, ki: 20 }),
          wrong: bad({ kp: 3 }, L('Без интеграла ошибка остаётся.', 'Интегралсыз қате қалады.', 'Without the integral the error remains.')),
          alt: [ok({ kp: 3, ki: 10 })],
          skill: 'control',
        }),
        numberQuiz('sum', L('Ошибка держится 10 об/мин в течение 0,5 с. На сколько вырастет integ?', 'Қате 0,5 с бойы 10 айн/мин болып тұрады. integ қаншаға өседі?', 'The error stays at 10 rpm for 0.5 s. By how much does integ grow?'), 5, 0.05, undefined, L('10 · 0,5 = 5 (об/мин · с); при KI = 20 это +100 ШИМ.', '10 · 0,5 = 5 (айн/мин · с); KI = 20 кезінде бұл +100 ШИМ.', '10 · 0.5 = 5 (rpm · s); with KI = 20 that is +100 PWM.'), 'control'),
      ],
    },
    // 8
    {
      title: L('Ограничение интеграла', 'Интегралды шектеу', 'Limiting the integral'),
      goal: L('Убрать большой выброс на старте, ограничив накопление интеграла.', 'Интегралдың жинақталуын шектеп, басындағы үлкен шығуды жою.', 'Remove the big overshoot at the start by limiting how the integral accumulates.'),
      summary: L('На разгоне ошибка большая, команда и так упёрлась в 255, а интеграл всё копит. Когда скорость дошла до уставки, накопленная сумма гонит мотор дальше — выброс почти 40 %. Решение: не копить ошибку, пока команда стоит на пределе 0 или 255.', 'Үдеу кезінде қате үлкен, команда онсыз да 255-ке тірелген, ал интеграл жинай береді. Жылдамдық орнатымға жеткенде жинақталған қосынды моторды әрі айдайды — шамамен 40 % шығу. Шешім: команда 0 немесе 255 шегінде тұрғанда қатені жинамау.', 'During spin-up the error is large, the command is already stuck at 255, yet the integral keeps summing. When the speed reaches the setpoint, the stored sum drives the motor further — an overshoot of almost 40 %. The fix: do not sum the error while the command sits at the 0 or 255 limit.'),
      minutes: 12,
      practice: 16,
      skills: ['control', 'conditions'],
      steps: [
        lab({
          id: 'windup',
          title: L('Выброс на разгоне', 'Үдеудегі шығу', 'Overshoot on spin-up'),
          task: L('ПИ-регулятор проходит контрольный опыт, но на старте скорость взлетает до 140. Ограничь накопление интеграла так, чтобы выброс был не больше 10 %, а полоса 95–105 в конце сохранилась.', 'ПИ-реттегіш бақылау тәжірибесінен өтеді, бірақ басында жылдамдық 140-қа дейін ұшады. Шығу 10 %-дан аспайтындай және соңындағы 95–105 жолағы сақталатындай интегралдың жинақталуын шекте.', 'The PI controller passes the control experiment, but at the start the speed shoots up to 140. Limit how the integral accumulates so the overshoot is within 10 % and the 95–105 band at the end is kept.'),
          scene: spd({ load: STEP }),
          program: prog({ kp: 3, ki: 20 }),
          predict: { label: L('Какой будет выброс на старте, %?', 'Басындағы шығу қандай болады, %?', 'What will the overshoot at the start be, %?'), unit: 'pct', compare: 'overshootPct' },
          checks: [metric('overshootPct', { max: 10, fail: L('Выброс больше 10 %.', 'Шығу 10 %-дан көп.', 'The overshoot is above 10 %.') }), band()],
          hints: [
            L('Пока err = 100, копить сумму бессмысленно: команда уже 255.', 'err = 100 болғанда қосындыны жинаудың мәні жоқ: команда онсыз да 255.', 'While err = 100, summing is pointless: the command is already 255.'),
            L('Сначала посчитай u, потом решай, копить ли.', 'Алдымен u-ды есепте, содан кейін жинау керек пе, шеш.', 'Compute u first, then decide whether to sum.'),
            L('if (u > 0 && u < 255) { integ += err * 0.02; } — затем constrain.', 'if (u > 0 && u < 255) { integ += err * 0.02; } — содан кейін constrain.', 'if (u > 0 && u < 255) { integ += err * 0.02; } — then constrain.'),
          ],
          reference: ok({ kp: 3, ki: 20, sat: true }),
          wrong: bad({ kp: 3, ki: 20 }, L('Интеграл копится на разгоне.', 'Интеграл үдеуде жинақталады.', 'The integral piles up during spin-up.')),
          skill: 'control',
        }),
        choice('sat-why', L('Почему при команде 255 копить ошибку бесполезно?', 'Неге 255 командасында қатені жинау пайдасыз?', 'Why is summing the error useless while the command is 255?'), [
          L('Мотор уже получает всё, что может; сумма только запасает выброс на потом', 'Мотор қолынан келгеннің бәрін алып тұр; қосынды тек кейінгі шығуды жинайды', 'The motor already gets all it can; the sum only stores an overshoot for later'),
          L('При 255 энкодер не работает', '255-те энкодер жұмыс істемейді', 'The encoder does not work at 255'),
          L('Сумма при 255 всегда равна нулю', '255-те қосынды әрқашан нөлге тең', 'At 255 the sum is always zero'),
        ], 0, L('Это и есть ограничение накопления при насыщении.', 'Бұл қанығудағы жинақтауды шектеу.', 'That is limiting accumulation at saturation.'), 'control'),
        numberQuiz('wind', L('Разгон длится 0,3 с при ошибке около 70. Сколько накопит integ без ограничения?', 'Үдеу шамамен 70 қатемен 0,3 с созылады. Шектеусіз integ қанша жинайды?', 'Spin-up lasts 0.3 s with an error of about 70. How much does integ store without a limit?'), 21, 0.5, undefined, L('70 · 0,3 = 21; при KI 20 это 420 ШИМ лишнего.', '70 · 0,3 = 21; KI 20 кезінде бұл 420 артық ШИМ.', '70 · 0.3 = 21; with KI 20 that is 420 PWM too much.'), 'control'),
      ],
    },
    // 9
    {
      title: L('Время установления', 'Орнығу уақыты', 'Settling time'),
      goal: L('Подобрать KI, при котором скорость после роста нагрузки возвращается в полосу не дольше чем за 0,6 с.', 'Жүктеме өскеннен кейін жылдамдық жолаққа 0,6 с-тан аспай қайтатын KI-ді таңдау.', 'Choose KI so that after the load grows the speed returns to the band within 0.6 s.'),
      summary: L('Время установления — от возмущения до момента, после которого скорость больше не выходит из полосы. Слабый интеграл возвращает скорость медленно. Сильный — быстро, но может дать выброс.', 'Орнығу уақыты — ауытқудан бастап жылдамдық жолақтан бұдан былай шықпайтын сәтке дейін. Әлсіз интеграл жылдамдықты баяу қайтарады. Күшті — жылдам, бірақ шығу беруі мүмкін.', 'Settling time runs from a disturbance to the moment after which the speed no longer leaves the band. A weak integral brings the speed back slowly. A strong one does it fast but may overshoot.'),
      minutes: 11,
      practice: 15,
      skills: ['control'],
      steps: [
        lab({
          id: 'settle',
          title: L('Медленное возвращение', 'Баяу қайту', 'A slow return'),
          task: L('С KI = 5 скорость после нагрузки возвращается в полосу около 1 с. Подбери KI, чтобы время установления было не больше 0,6 с, а выброс — не больше 10 %.', 'KI = 5 кезінде жылдамдық жүктемеден кейін жолаққа шамамен 1 с-та қайтады. Орнығу уақыты 0,6 с-тан, ал шығу 10 %-дан аспайтындай KI-ді таңда.', 'With KI = 5 the speed returns to the band about 1 s after the load. Choose KI so that the settling time is within 0.6 s and the overshoot within 10 %.'),
          scene: spd({ load: STEP }),
          program: prog({ kp: 3, ki: 5, sat: true }),
          predict: { label: L('Какое время установления при KI = 5?', 'KI = 5 кезінде орнығу уақыты қандай?', 'What is the settling time with KI = 5?'), unit: 's', compare: 'settle' },
          checks: [metric('settle', { max: 0.6, fail: L('Скорость возвращается слишком медленно.', 'Жылдамдық тым баяу қайтады.', 'The speed returns too slowly.') }), metric('overshootPct', { max: 10 })],
          hints: [
            L('Время установления смотри в измерениях.', 'Орнығу уақытын өлшемдерден қара.', 'Look up the settling time in the measurements.'),
            L('KI = 10 — на границе.', 'KI = 10 — шекарада.', 'KI = 10 is on the edge.'),
            L('KI = 20.', 'KI = 20.', 'KI = 20.'),
          ],
          reference: ok({ kp: 3, ki: 20, sat: true }),
          wrong: bad({ kp: 3, ki: 5, sat: true }, L('Интеграл слишком слабый.', 'Интеграл тым әлсіз.', 'The integral is too weak.')),
          skill: 'control',
        }),
        choice('def', L('Когда заканчивается время установления?', 'Орнығу уақыты қашан аяқталады?', 'When does the settling time end?'), [
          L('Когда скорость вошла в полосу и больше из неё не выходит', 'Жылдамдық жолаққа кіріп, одан бұдан былай шықпағанда', 'When the speed has entered the band and never leaves it again'),
          L('Когда скорость впервые коснулась уставки', 'Жылдамдық орнатымға алғаш жеткенде', 'When the speed first touches the setpoint'),
          L('Через 1 секунду всегда', 'Әрқашан 1 секундтан кейін', 'Always after 1 second'),
        ], 0, L('Первое касание — ещё не установление.', 'Алғашқы жанасу — әлі орнығу емес.', 'The first touch is not settling yet.'), 'control'),
        numberQuiz('t-set', L('Нагрузка выросла на 3,00 с, последний выход из полосы был на 3,42 с. Какое время установления, с?', 'Жүктеме 3,00 с-та өсті, жолақтан соңғы шығу 3,42 с-та болды. Орнығу уақыты қандай, с?', 'The load grew at 3.00 s, the last exit from the band was at 3.42 s. What is the settling time, s?'), 0.42, 0.01, L('с', 'с', 's'), L('3,42 − 3,00 = 0,42 с.', '3,42 − 3,00 = 0,42 с.', '3.42 − 3.00 = 0.42 s.'), 'data'),
      ],
    },
    // 10
    {
      title: L('Перерегулирование', 'Асыра реттеу', 'Overshoot'),
      goal: L('Воспроизвести ошибку «скорость лишь пересекает целевое значение», найти момент расхождения, изменить один параметр и проверить на новом варианте.', '«Жылдамдық тек мақсатты мәнді қиып өтеді» қатесін қайталау, ауытқу сәтін табу, бір параметрді өзгерту және жаңа нұсқада тексеру.', 'Reproduce the mistake “the speed only crosses the target”, find the divergence, change one parameter and check on a new variant.'),
      summary: L('Скетч теперь выводит на дисплей и работает медленнее: цикл 100 мс. С KI = 60 интеграл за один шаг добавляет слишком много, скорость проскакивает уставку, затем проваливается — и так по кругу. Уставку она только пересекает. Один параметр — KI — возвращает устойчивость.', 'Скетч енді дисплейге шығарады және баяу жұмыс істейді: цикл 100 мс. KI = 60 кезінде интеграл бір қадамда тым көп қосады, жылдамдық орнатымнан асып кетеді, содан кейін құлайды — және осылай айнала береді. Ол орнатымды тек қиып өтеді. Бір параметр — KI — тұрақтылықты қайтарады.', 'The sketch now drives a display and runs slower: a 100 ms loop. With KI = 60 the integral adds too much in one step, the speed overshoots the setpoint, then dips — and round it goes. It only crosses the setpoint. One parameter — KI — brings stability back.'),
      minutes: 12,
      practice: 16,
      skills: ['control'],
      steps: [
        lab({
          id: 'swing',
          mode: 'experiment',
          title: L('Качели вокруг 100', '100 айналасындағы әткеншек', 'A swing around 100'),
          task: L('Запусти скетч: найди момент, где скорость перестаёт успокаиваться и начинает качаться вокруг 100. Измени один параметр и проверь на новом варианте (тяжёлый маховик, нагрузка растёт и падает).', 'Скетчті іске қос: жылдамдық тынышталуды тоқтатып, 100 айналасында тербеле бастайтын сәтті тап. Бір параметрді өзгертіп, жаңа нұсқада тексер (ауыр маховик, жүктеме өседі және төмендейді).', 'Run the sketch: find the moment the speed stops calming down and starts swinging around 100. Change one parameter and check on a new variant (a heavy flywheel, the load rises and falls).'),
          scene: spd({}),
          variants: [{ load: STEP }, { load: STEP2, tau: 0.4 }],
          variantLabels: [L('Нагрузка растёт', 'Жүктеме өседі', 'The load grows'), L('Новый вариант', 'Жаңа нұсқа', 'New variant')],
          program: prog({ kp: 3, ki: 60, sat: true, ms: 100 }),
          predict: { label: L('Сколько раз скорость пересечёт уставку за последние 2 с?', 'Соңғы 2 с-та жылдамдық орнатымды неше рет қиып өтеді?', 'How many times will the speed cross the setpoint in the last 2 s?'), unit: '', compare: 'crossings' },
          checks: [band(), metric('crossings', { max: 2, fail: L('Скорость качается вокруг уставки.', 'Жылдамдық орнатым айналасында тербеледі.', 'The speed swings around the setpoint.') })],
          hints: [
            L('Качели начинаются сразу после разгона.', 'Әткеншек үдеуден кейін бірден басталады.', 'The swing starts right after spin-up.'),
            L('За шаг 100 мс интеграл добавляет KI · err · 0,1 — при KI 60 это 6 ШИМ на каждый об/мин.', '100 мс қадамда интеграл KI · err · 0,1 қосады — KI 60 кезінде бұл әр айн/мин-ға 6 ШИМ.', 'In a 100 ms step the integral adds KI · err · 0.1 — with KI 60 that is 6 PWM per rpm.'),
            L('KI = 10.', 'KI = 10.', 'KI = 10.'),
          ],
          reference: ok({ kp: 3, ki: 10, sat: true, ms: 100 }),
          wrong: bad({ kp: 3, ki: 60, sat: true, ms: 100 }, L('Интеграл слишком сильный для медленного цикла.', 'Баяу цикл үшін интеграл тым күшті.', 'The integral is too strong for a slow loop.')),
          wrongs: [bad({ kp: 3, ki: 40, sat: true, ms: 100 }, L('Всё ещё качается.', 'Әлі тербеледі.', 'Still swinging.'))],
          skill: 'control',
        }),
        choice('one', L('Почему менять нужно один параметр за раз?', 'Неге бір уақытта бір параметрді өзгерту керек?', 'Why change one parameter at a time?'), [
          L('Иначе не понять, какое изменение помогло', 'Әйтпесе қай өзгеріс көмектескенін түсіну мүмкін емес', 'Otherwise you cannot tell which change helped'),
          L('Так быстрее', 'Солай жылдамырақ', 'It is faster'),
          L('Arduino не даёт менять два', 'Arduino екеуін өзгертуге мүмкіндік бермейді', 'Arduino does not allow changing two'),
        ], 0, L('Один параметр — одна причина.', 'Бір параметр — бір себеп.', 'One parameter — one cause.'), 'control'),
        numberQuiz('step-add', L('Цикл 100 мс, KI = 60, ошибка 5 об/мин. Сколько ШИМ добавит интеграл за один шаг?', 'Цикл 100 мс, KI = 60, қате 5 айн/мин. Интеграл бір қадамда қанша ШИМ қосады?', 'A 100 ms loop, KI = 60, an error of 5 rpm. How much PWM does the integral add in one step?'), 30, 0.5, undefined, L('60 · 5 · 0,1 = 30 ШИМ за один шаг — скорость не успевает ответить.', '60 · 5 · 0,1 = 30 ШИМ бір қадамда — жылдамдық жауап беріп үлгермейді.', '60 · 5 · 0.1 = 30 PWM in one step — the speed has no time to respond.'), 'control'),
      ],
    },
    // 11
    {
      title: L('Сравнение настроек', 'Баптауларды салыстыру', 'Comparing tunings'),
      goal: L('Сравнить пары KP и KI и выбрать ту, что даёт установление не дольше 0,35 с и выброс не больше 5 %.', 'KP және KI жұптарын салыстырып, орнығуы 0,35 с-тан, шығуы 5 %-дан аспайтынын таңдау.', 'Compare KP and KI pairs and pick one that settles within 0.35 s with an overshoot within 5 %.'),
      summary: L('Настройки сравнивают по числам одного и того же опыта: время установления, выброс, остаточная ошибка. У каждой пары свой компромисс: быстрее — значит обычно с большим выбросом.', 'Баптауларды бір тәжірибенің сандары бойынша салыстырады: орнығу уақыты, шығу, қалдық қате. Әр жұптың өз ымырасы бар: жылдамырақ — әдетте үлкен шығумен.', 'Tunings are compared by the numbers of one and the same run: settling time, overshoot, residual error. Each pair has its trade-off: faster usually means more overshoot.'),
      minutes: 11,
      practice: 15,
      skills: ['control', 'data'],
      steps: [
        lab({
          id: 'compare',
          title: L('Таблица настроек', 'Баптаулар кестесі', 'A table of tunings'),
          task: L('Встроенный ПИ-регулятор (цикл 20 мс). Перебери KP и KI, выбери пару с установлением не дольше 0,35 с и выбросом не больше 5 % и запиши её время установления.', 'Кірістірілген ПИ-реттегіш (цикл 20 мс). KP және KI-ді сұрыптап, орнығуы 0,35 с-тан, шығуы 5 %-дан аспайтын жұпты таңда және оның орнығу уақытын жаз.', 'The built-in PI controller (a 20 ms loop). Try KP and KI, pick a pair that settles within 0.35 s with an overshoot within 5 % and write its settling time.'),
          scene: spd({ load: STEP, ctl: { u0: 168 } }),
          controls: [select('kp', L('KP', 'KP', 'KP'), opts([0, 1, 3, 6])), select('ki', L('KI', 'KI', 'KI'), opts([0, 5, 20, 80]))],
          start: { kp: 1, ki: 20 },
          answers: [numAnswer('settle', L('Время установления', 'Орнығу уақыты', 'Settling time'), 's')],
          predict: { label: L('Какой выброс у пары KP 1, KI 20, %?', 'KP 1, KI 20 жұбының шығуы қандай, %?', 'What is the overshoot of KP 1, KI 20, %?'), unit: 'pct', compare: 'overshootPct' },
          checks: [metric('settle', { max: 0.35, fail: L('Установление дольше 0,35 с.', 'Орнығу 0,35 с-тан ұзақ.', 'Settling takes longer than 0.35 s.') }), metric('overshootPct', { max: 5, fail: L('Выброс больше 5 %.', 'Шығу 5 %-дан көп.', 'The overshoot is above 5 %.') }), answerIs('settle', 'settle', { tol: 0.03 })],
          hints: [
            L('KI = 0 вообще не возвращает в полосу.', 'KI = 0 жолаққа мүлде қайтармайды.', 'KI = 0 never returns to the band.'),
            L('KI = 80 быстрый, но с выбросом.', 'KI = 80 жылдам, бірақ шығумен.', 'KI = 80 is fast but overshoots.'),
            L('KP 6, KI 20 — около 0,29 с.', 'KP 6, KI 20 — шамамен 0,29 с.', 'KP 6, KI 20 — about 0.29 s.'),
          ],
          reference: { config: { kp: 6, ki: 20 }, answers: { settle: 0.29 } },
          wrong: { config: { kp: 1, ki: 20 }, answers: { settle: 0.33 }, why: L('Выброс около 21 %.', 'Шығу шамамен 21 %.', 'An overshoot of about 21 %.') },
          wrongs: [{ config: { kp: 3, ki: 5 }, answers: { settle: 1.01 }, why: L('Слишком медленно.', 'Тым баяу.', 'Too slow.') }, { config: { kp: 1, ki: 80 }, answers: { settle: 0.16 }, why: L('Выброс около 17 %.', 'Шығу шамамен 17 %.', 'An overshoot of about 17 %.') }],
          alt: [{ config: { kp: 3, ki: 20 }, answers: { settle: 0.31 } }],
          skill: 'control',
        }),
        choice('kp-role', L('Что в паре делает KP?', 'Жұпта KP не істейді?', 'What does KP do in the pair?'), [
          L('Даёт быструю поправку сразу по ошибке и гасит выброс интеграла', 'Қате бойынша бірден жылдам түзету береді және интеграл шығуын басады', 'Gives a quick correction straight from the error and damps the integral’s overshoot'),
          L('Убирает остаточную ошибку', 'Қалдық қатені жояды', 'Removes the residual error'),
          L('Ничего, если есть KI', 'KI болса, ештеңе', 'Nothing if there is KI'),
        ], 0, L('П — реакция сейчас, И — память о прошлом.', 'П — қазіргі реакция, И — өткен туралы жад.', 'P is the reaction now, I is the memory of the past.'), 'control'),
        numberQuiz('pct', L('Уставка 100, наибольшая скорость 106. Каков выброс, %?', 'Орнатым 100, ең үлкен жылдамдық 106. Шығу қандай, %?', 'Setpoint 100, the highest speed 106. What is the overshoot, %?'), 6, 0.1, L('%', '%', '%'), L('(106 − 100) / 100 = 6 %.', '(106 − 100) / 100 = 6 %.', '(106 − 100) / 100 = 6 %.'), 'data'),
      ],
    },
    // 12
    {
      title: L('Проект «Привод с постоянной скоростью»', '«Тұрақты жылдамдықты жетек» жобасы', 'Project “A constant-speed drive”'),
      goal: L('После изменения нагрузки вернуть скорость в полосу 95–105 и удержать её на двух вариантах.', 'Жүктеме өзгергеннен кейін жылдамдықты 95–105 жолағына қайтарып, екі нұсқада ұстау.', 'After a load change bring the speed back into the 95–105 band and hold it on two variants.'),
      summary: L('Привод собирает всё: обратную связь, верный знак, ограничение команды, интеграл с ограничением и настройку KP, KI. Защита — время установления, выброс и объяснение, зачем ограничен интеграл.', 'Жетек бәрін жинайды: кері байланыс, дұрыс таңба, команданы шектеу, шектелген интеграл және KP, KI баптауы. Қорғау — орнығу уақыты, шығу және интеграл неге шектелгенін түсіндіру.', 'The drive brings it all together: feedback, the right sign, a command limit, a limited integral and tuning KP, KI. The defence is the settling time, the overshoot and why the integral is limited.'),
      minutes: 15,
      practice: 35,
      skills: ['control', 'microcontrollers'],
      steps: [
        theory('brief', L('Задача', 'Тапсырма', 'The task'), L(
          `${BENCH.ru}\n\n**Варианты:** 1 — нагрузка растёт на 3-й секунде до 0,04 Н·м; 2 — тяжёлый маховик (0,4 с), нагрузка растёт на 2-й секунде до 0,05 и падает на 3,5-й до 0,02 Н·м. Критерий для обоих: последние 0,5 с внутри 95–105, выброс не больше 10 %.`,
          `${BENCH.kk}\n\n**Нұсқалар:** 1 — жүктеме 3-секундта 0,04 Н·м-ге дейін өседі; 2 — ауыр маховик (0,4 с), жүктеме 2-секундта 0,05-ке дейін өседі және 3,5-секундта 0,02 Н·м-ге дейін төмендейді. Екеуіне де өлшем: соңғы 0,5 с 95–105 ішінде, шығу 10 %-дан аспайды.`,
          `${BENCH.en}\n\n**Variants:** 1 — the load grows to 0.04 N·m at second 3; 2 — a heavy flywheel (0.4 s), the load grows to 0.05 at second 2 and falls to 0.02 N·m at second 3.5. The criterion for both: the last 0.5 s inside 95–105, overshoot within 10 %.`,
        )),
        choice('plan', L('С чего начать, если стартовый скетч — открытый контур?', 'Бастапқы скетч ашық контур болса, неден бастау керек?', 'Where to start if the starting sketch is open loop?'), [
          L('Читать readRpm(), считать ошибку и поправлять команду', 'readRpm()-ді оқып, қатені есептеп, команданы түзету', 'Read readRpm(), compute the error and correct the command'),
          L('Подобрать другой U0', 'Басқа U0 таңдау', 'Choose another U0'),
          L('Убрать delay()', 'delay()-ді алып тастау', 'Remove delay()'),
        ], 0, L('Без измерения в команде нагрузку не победить.', 'Командада өлшеусіз жүктемені жеңу мүмкін емес.', 'Without the measurement in the command the load cannot be beaten.'), 'control'),
        lab({
          id: 'project',
          mode: 'project',
          title: L('Постоянная скорость', 'Тұрақты жылдамдық', 'Constant speed'),
          task: L('Стартовый скетч — открытый контур. Сделай регулятор, пройди оба варианта и защити решение числами.', 'Бастапқы скетч — ашық контур. Реттегіш жаса, екі нұсқадан өт және шешімді сандармен қорға.', 'The starting sketch is open loop. Build a controller, go through both variants and defend the solution with numbers.'),
          scene: spd({}),
          variants: [{ load: STEP }, { load: STEP2, tau: 0.4 }],
          variantLabels: [L('Вариант 1', '1-нұсқа', 'Variant 1'), L('Вариант 2', '2-нұсқа', 'Variant 2')],
          program: prog({ open: true }),
          checks: [band(), metric('overshootPct', { max: 10 }), explainCheck(25)],
          explain: {
            prompt: L('Защита: какие KP и KI вы выбрали, каково время установления и выброс на каждом варианте и зачем ограничен интеграл?', 'Қорғау: қандай KP және KI таңдадыңыз, әр нұсқада орнығу уақыты мен шығу қандай және интеграл неге шектелген?', 'Defence: which KP and KI did you choose, what are the settling time and overshoot on each variant, and why is the integral limited?'),
            rubric: [
              L('Названы KP и KI', 'KP және KI аталды', 'KP and KI are named'),
              L('Приведены время установления и выброс обоих вариантов', 'Екі нұсқаның орнығу уақыты мен шығуы келтірілді', 'The settling time and overshoot of both variants are given'),
              L('Объяснено ограничение интеграла', 'Интегралды шектеу түсіндірілді', 'Limiting the integral is explained'),
              L('Названа граница: что регулятор не исправит', 'Шекара аталды: реттегіш нені түзетпейді', 'A limit is named: what the controller cannot fix'),
            ],
          },
          hints: [
            L('Возьми ПИ из урока 7: KP = 3, KI = 20.', '7-сабақтағы ПИ-ді ал: KP = 3, KI = 20.', 'Take the PI from lesson 7: KP = 3, KI = 20.'),
            L('Без ограничения интеграла выброс около 20–40 %.', 'Интегралды шектеусіз шығу шамамен 20–40 %.', 'Without limiting the integral the overshoot is about 20–40 %.'),
            L('Не копи ошибку, пока команда на пределе.', 'Команда шекте тұрғанда қатені жинама.', 'Do not sum the error while the command is at a limit.'),
          ],
          reference: { ...ok({ kp: 3, ki: 20, sat: true }), explain: 'Регулятор ПИ: KP равно 3, KI равно 20, цикл 20 мс. На первом варианте скорость вернулась в полосу примерно за 0,3 с, выброс около 4 %. На втором около 0,4 с и выброс около 7 %. Интеграл не копится, пока команда упёрлась в 0 или 255, иначе на разгоне он набирает лишнее и даёт выброс до 40 %. Если нагрузке нужен ШИМ больше 255, регулятор скорость уже не удержит.' },
          wrong: bad({ open: true }, L('Открытый контур.', 'Ашық контур.', 'Open loop.'), { explain: 'Я подобрал ШИМ 168, при котором скорость ровно 100 об/мин, поэтому привод держит скорость и регулятор не нужен, всё и так работает.' }),
          wrongs: [
            bad({ kp: 6 }, L('П-регулятор оставляет ошибку.', 'П-реттегіш қате қалдырады.', 'A P controller leaves an error.'), { explain: 'Пропорциональный регулятор с KP 6 поправляет команду по ошибке скорости, он быстрый и не даёт выброса, этого достаточно для нашего привода с маховиком.' }),
            bad({ kp: 3, ki: 20 }, L('Интеграл без ограничения даёт большой выброс.', 'Шектеусіз интеграл үлкен шығу береді.', 'An unlimited integral gives a big overshoot.'), { explain: 'ПИ-регулятор с KP 3 и KI 20 убирает остаточную ошибку, в конце скорость внутри полосы на обоих вариантах, время установления около 0,3 секунды.' }),
          ],
          alt: [{ ...ok({ kp: 3, ki: 10, sat: true }), explain: 'Регулятор ПИ: KP 3 и KI 10, цикл 20 мс. Установление около 0,5 с, выброс около 2 % на первом варианте и немного больше на втором. Интеграл не копится, пока команда на пределе, чтобы на разгоне не набрать лишнего. Если нужен ШИМ выше 255, регулятор не поможет.' }],
          skill: 'control',
        }),
      ],
    },
  ],
}
