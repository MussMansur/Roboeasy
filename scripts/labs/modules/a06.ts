/** A06 "Motor and gearbox" — the winch scene: a DC motor, gear stages, a drum and a load; driver pins ENA 5, IN1 7, IN2 8, limit switch on 4. */

import { L, type L3, type ModuleSrc, answerIs, choice, explainCheck, lab, metric, numAnswer, numberQuiz, range, select, theory } from '../lib'

interface W {
  speed?: number
  in1?: 'HIGH' | 'LOW'
  in2?: 'HIGH' | 'LOW'
  limit?: boolean
  /** Dead-zone mapping: a speed in % and the lowest PWM that moves the motor. */
  pct?: number
  min?: number
}
const sketch = (o: W = {}) => {
  if (o.pct !== undefined) {
    return `const int PCT = ${o.pct};        // wanted speed, % of full
const int MIN_PWM = ${o.min ?? 0};      // lowest PWM that still turns the motor

int pwmFor(int pct) {
  if (pct <= 0) return 0;
  return MIN_PWM + (long)(255 - MIN_PWM) * pct / 100;
}

void setup() {
  pinMode(IN1, OUTPUT);
  pinMode(IN2, OUTPUT);
  digitalWrite(IN1, HIGH);
  digitalWrite(IN2, LOW);
  analogWrite(ENA, pwmFor(PCT));
}

void loop() {
}
`
  }
  return `const int SPEED = ${o.speed ?? 255};      // PWM 0..255

void setup() {
  pinMode(IN1, OUTPUT);
  pinMode(IN2, OUTPUT);
  pinMode(LIMIT, INPUT);
  digitalWrite(IN1, ${o.in1 ?? 'HIGH'});
  digitalWrite(IN2, ${o.in2 ?? 'LOW'});
  analogWrite(ENA, SPEED);
}

void loop() {
${o.limit ? `  if (digitalRead(LIMIT) == HIGH) {   // the load is at the mark
    digitalWrite(IN1, LOW);           // equal levels with ENA on: brake
    digitalWrite(IN2, LOW);
    analogWrite(ENA, 255);
  }
` : ''}}
`
}

const win = (extra: Record<string, unknown> = {}) => ({ kind: 'winch', ...extra })
const prog = (o: W) => ({ lang: 'arduino' as const, start: sketch(o) })
const ok = (o: W, more: Record<string, unknown> = {}) => ({ config: { program: sketch(o) }, ...more })
const bad = (o: W, why: L3, more: Record<string, unknown> = {}) => ({ config: { program: sketch(o) }, why, ...more })
const teeth = (key: 'z1' | 'z2', label: L3, vals: number[]) => select(key, label, vals.map((v) => ({ value: v, label: L(`${v} зуб.`, `${v} тіс`, `${v} teeth`) })))
const z1Sel = teeth('z1', L('Шестерня мотора', 'Мотор тісті доңғалағы', 'Motor gear'), [12, 24, 36])
const z2Sel = teeth('z2', L('Шестерня барабана', 'Барабан тісті доңғалағы', 'Drum gear'), [12, 24, 36, 60])

const BENCH = L(
  '**Стенд.** Мотор постоянного тока через зубчатую передачу крутит барабан, на барабан наматывается трос с грузом. Учебные числа мотора: без нагрузки при ШИМ 255 — **120 об/мин**, наибольший момент — **0,12 Н·м**, трение съедает 0,018 Н·м. Драйвер: ШИМ на пине 5 (`ENA`), направление — пины 7 и 8 (`IN1`, `IN2`). Концевик на пине 4 (`LIMIT`) даёт HIGH, когда груз на отметке.\n\nКонтрольный опыт модуля: привод 120 об/мин, передача **12 к 36**, барабан радиусом **10 мм** → выход **40 об/мин**, идеальная скорость троса около **41,9 мм/с**.',
  '**Стенд.** Тұрақты ток моторы тісті беріліс арқылы барабанды айналдырады, барабанға жүгі бар трос оралады. Мотордың оқу сандары: жүктемесіз ШИМ 255-те — **120 айн/мин**, ең үлкен момент — **0,12 Н·м**, үйкеліс 0,018 Н·м жейді. Драйвер: ШИМ 5-пинде (`ENA`), бағыт — 7 және 8-пиндер (`IN1`, `IN2`). 4-пиндегі шеткі ажыратқыш (`LIMIT`) жүк белгіде болғанда HIGH береді.\n\nМодульдің бақылау тәжірибесі: жетек 120 айн/мин, беріліс **12-ден 36-ға**, радиусы **10 мм** барабан → шығыс **40 айн/мин**, тростың идеал жылдамдығы шамамен **41,9 мм/с**.',
  '**The bench.** A DC motor turns a drum through a gear train, and a rope with a load winds onto the drum. The motor’s teaching numbers: no-load at PWM 255 — **120 rpm**, the largest torque — **0.12 N·m**, friction eats 0.018 N·m. The driver: PWM on pin 5 (`ENA`), direction on pins 7 and 8 (`IN1`, `IN2`). A limit switch on pin 4 (`LIMIT`) reads HIGH when the load is at the mark.\n\nThe module’s control experiment: drive 120 rpm, gears **12 to 36**, a drum of radius **10 mm** → output **40 rpm**, an ideal rope speed of about **41.9 mm/s**.',
)

export const A06: ModuleSrc = {
  code: 'A06',
  family: 'arduino',
  track: 'ard-lab-a06',
  icon: 'Cog',
  color: 'var(--blk-motion)',
  title: L('Мотор и редуктор', 'Мотор және редуктор', 'Motor and gearbox'),
  description: L(
    'Мотор постоянного тока и лебёдка: линия момент–скорость, холостой ход, пуск под нагрузкой, направление драйвера, среднее действие ШИМ, мёртвая зона, зубья и отношение, момент на выходе, потери передачи, радиус барабана и ограничение хода.',
    'Тұрақты ток моторы және шығыр: момент–жылдамдық сызығы, бос жүріс, жүктемемен іске қосу, драйвер бағыты, ШИМ-нің орташа әрекеті, өлі аймақ, тістер және қатынас, шығыстағы момент, берілістегі шығындар, барабан радиусы және жүрісті шектеу.',
    'A DC motor and a winch: the torque–speed line, no-load running, starting under load, driver direction, the average effect of PWM, the dead zone, teeth and ratio, output torque, transmission losses, drum radius and travel limits.',
  ),
  prerequisites: [],
  after: ['ard-lab-a05'],
  route: L('Arduino', 'Arduino', 'Arduino'),
  units: [L('Наблюдаем и строим модель', 'Бақылаймыз және модель құрамыз', 'Observe and model'), L('Собираем и программируем', 'Жинаймыз және бағдарламалаймыз', 'Build and program'), L('Испытываем и защищаем проект', 'Сынаймыз және жобаны қорғаймыз', 'Test and defend the project')],
  sim: 'winch: мотор с линией момент–скорость (0,12 Н·м, 120 об/мин без нагрузки при ШИМ 255, сухое трение 0,018 Н·м — мёртвая зона около ШИМ 38, постоянная времени 80 мс), ступени передачи с отношением z2/z1 и КПД каждая, барабан радиуса r, груз m·g (не удержанный груз съезжает), пол и верхний упор, концевик на отметке; управление скетчем через драйвер (ENA 5, IN1 7, IN2 8) или ручками ШИМ и направления; тормоз на валу для стенда мотора',
  project: { pass: 'Груз 0,8 кг поднят и остановлен на отметке (±5 мм) с обоими редукторами; названы время подъёма и доступная сила каждого', catch: 'Без концевика груз бьётся в верхний упор; передача «и быстрее, и сильнее» не существует — ускоряющая передача не поднимает груз' },
  lessons: [
    // 1
    {
      title: L('Модель двигателя', 'Қозғалтқыш моделі', 'The motor model'),
      goal: L('Снять две точки линии момент–скорость: скорость без нагрузки и момент, при котором мотор останавливается.', 'Момент–жылдамдық сызығының екі нүктесін алу: жүктемесіз жылдамдық және мотор тоқтайтын момент.', 'Take two points of the torque–speed line: the no-load speed and the torque at which the motor stops.'),
      summary: L('У мотора постоянного тока скорость падает почти линейно с ростом момента нагрузки. Две точки задают всю линию: скорость без нагрузки и момент остановки. Часть момента всегда уходит на трение.', 'Тұрақты ток моторында жүктеме моменті өскен сайын жылдамдық сызықты дерлік төмендейді. Екі нүкте бүкіл сызықты береді: жүктемесіз жылдамдық және тоқтау моменті. Моменттің бір бөлігі әрқашан үйкеліске кетеді.', 'In a DC motor the speed falls almost linearly as the load torque grows. Two points set the whole line: the no-load speed and the stopping torque. Part of the torque always goes to friction.'),
      minutes: 10,
      practice: 15,
      skills: ['electricity'],
      steps: [
        theory('bench', L('Стенд', 'Стенд', 'The bench'), BENCH),
        lab({
          id: 'line',
          title: L('Тормоз на валу', 'Біліктегі тежегіш', 'A brake on the shaft'),
          task: L('Мотор без передачи, ШИМ 255. Измерь скорость без тормоза, затем найди тормозной момент, при котором вал встаёт. Запиши обе точки.', 'Беріліссіз мотор, ШИМ 255. Тежегішсіз жылдамдықты өлше, содан кейін білік тоқтайтын тежеу моментін тап. Екі нүктені де жаз.', 'The motor without gears, PWM 255. Measure the speed without a brake, then find the brake torque at which the shaft stops. Write both points.'),
          scene: win({ bench: true, duration: 2, set: { z1: 12, z2: 12, eta: 1 } }),
          controls: [range('brake', L('Тормозной момент', 'Тежеу моменті', 'Brake torque'), 0, 0.12, 0.002, 'Nm')],
          start: { brake: 0 },
          answers: [numAnswer('n0', L('Скорость без нагрузки', 'Жүктемесіз жылдамдық', 'No-load speed'), 'rpm'), numAnswer('ts', L('Тормоз, при котором вал встаёт', 'Білік тоқтайтын тежегіш', 'Brake that stops the shaft'), 'Nm')],
          predict: { label: L('Какая скорость мотора без тормоза?', 'Тежегішсіз мотор жылдамдығы қандай?', 'What is the motor speed without a brake?'), unit: 'rpm', compare: 'motorRpm' },
          checks: [answerIs('n0', 'outIdeal', { tol: 3 }), answerIs('ts', 'stallBench', { tol: 0.006 })],
          hints: [
            L('Без тормоза мотор крутится 120 об/мин.', 'Тежегішсіз мотор 120 айн/мин айналады.', 'Without a brake the motor turns at 120 rpm.'),
            L('Поднимай тормоз, пока скорость не станет 0.', 'Жылдамдық 0 болғанша тежегішті көтер.', 'Raise the brake until the speed becomes 0.'),
            L('Вал встаёт около 0,102 Н·м: 0,12 минус трение 0,018.', 'Білік шамамен 0,102 Н·м-де тоқтайды: 0,12 минус үйкеліс 0,018.', 'The shaft stops at about 0.102 N·m: 0.12 minus friction 0.018.'),
          ],
          reference: { config: { brake: 0.104 }, answers: { n0: 120, ts: 0.102 } },
          wrong: { config: { brake: 0.104 }, answers: { n0: 120, ts: 0.12 }, why: L('Часть момента съедает трение.', 'Моменттің бір бөлігін үйкеліс жейді.', 'Friction eats part of the torque.') },
          skill: 'electricity',
        }),
        numberQuiz('half', L('Скорость без нагрузки 120 об/мин, вал встаёт при 0,1 Н·м. Какая скорость при нагрузке 0,05 Н·м?', 'Жүктемесіз жылдамдық 120 айн/мин, білік 0,1 Н·м-де тоқтайды. 0,05 Н·м жүктемеде жылдамдық қандай?', 'No-load speed 120 rpm, the shaft stops at 0.1 N·m. What is the speed at a 0.05 N·m load?'), 60, 1, L('об/мин', 'айн/мин', 'rpm'), L('Линия: на полпути к остановке — половина скорости.', 'Сызық: тоқтауға дейінгі жолдың жартысында — жылдамдықтың жартысы.', 'A line: halfway to the stop — half the speed.'), 'electricity'),
      ],
    },
    // 2
    {
      title: L('Холостой ход', 'Бос жүріс', 'No-load running'),
      goal: L('Подобрать ШИМ, при котором мотор без нагрузки крутится 60 об/мин.', 'Жүктемесіз мотор 60 айн/мин айналатын ШИМ-ді таңдау.', 'Choose the PWM at which the motor turns at 60 rpm without a load.'),
      summary: L('Скорость не пропорциональна ШИМ: часть напряжения уходит на преодоление трения. Половина ШИМ (128) даёт не 60, а около 50 об/мин. Нужную точку находят по графику или опытом.', 'Жылдамдық ШИМ-ге пропорционал емес: кернеудің бір бөлігі үйкелісті жеңуге кетеді. ШИМ-нің жартысы (128) 60 емес, шамамен 50 айн/мин береді. Керек нүктені график немесе тәжірибе арқылы табады.', 'The speed is not proportional to PWM: part of the voltage goes to overcoming friction. Half the PWM (128) gives not 60 but about 50 rpm. The needed point is found from a graph or by experiment.'),
      minutes: 10,
      practice: 15,
      skills: ['electricity'],
      steps: [
        lab({
          id: 'idle',
          title: L('Половина скорости', 'Жылдамдықтың жартысы', 'Half the speed'),
          task: L('Без нагрузки. Подбери ШИМ, при котором мотор крутится 60 ± 3 об/мин.', 'Жүктемесіз. Мотор 60 ± 3 айн/мин айналатын ШИМ-ді таңда.', 'No load. Choose the PWM at which the motor turns at 60 ± 3 rpm.'),
          scene: win({ bench: true, duration: 2, set: { z1: 12, z2: 12, eta: 1 } }),
          controls: [range('pwm', L('ШИМ', 'ШИМ', 'PWM'), 0, 255, 1)],
          start: { pwm: 128 },
          predict: { label: L('Какая скорость при ШИМ 128?', 'ШИМ 128-де жылдамдық қандай?', 'What speed at PWM 128?'), unit: 'rpm', compare: 'motorRpm' },
          checks: [metric('motorRpm', { min: 57, max: 63, fail: L('Скорость не 60 ± 3 об/мин.', 'Жылдамдық 60 ± 3 айн/мин емес.', 'The speed is not 60 ± 3 rpm.') })],
          hints: [
            L('ШИМ 128 даёт около 50 об/мин.', 'ШИМ 128 шамамен 50 айн/мин береді.', 'PWM 128 gives about 50 rpm.'),
            L('Добавь ШИМ на трение.', 'Үйкеліске ШИМ қос.', 'Add PWM for friction.'),
            L('ШИМ около 147.', 'ШИМ шамамен 147.', 'PWM about 147.'),
          ],
          reference: { config: { pwm: 147 } },
          wrong: { config: { pwm: 128 }, why: L('Половина ШИМ — не половина скорости.', 'ШИМ-нің жартысы — жылдамдықтың жартысы емес.', 'Half the PWM is not half the speed.') },
          skill: 'electricity',
        }),
        numberQuiz('volts', L('Питание 12 В, ШИМ 147 из 255. Какое среднее напряжение на моторе?', 'Қоректену 12 В, ШИМ 255-тен 147. Мотордағы орташа кернеу қандай?', 'A 12 V supply, PWM 147 of 255. What is the average motor voltage?'), 6.92, 0.05, L('В', 'В', 'V'), L('12 · 147 / 255 ≈ 6,92 В.', '12 · 147 / 255 ≈ 6,92 В.', '12 · 147 / 255 ≈ 6.92 V.'), 'electricity'),
        choice('nonlin', L('Почему ШИМ 128 не даёт половину скорости?', 'Неге ШИМ 128 жылдамдықтың жартысын бермейді?', 'Why does PWM 128 not give half the speed?'), [
          L('Часть напряжения уходит на преодоление трения', 'Кернеудің бір бөлігі үйкелісті жеңуге кетеді', 'Part of the voltage goes to overcoming friction'),
          L('ШИМ работает только на 255', 'ШИМ тек 255-те жұмыс істейді', 'PWM works only at 255'),
          L('Мотор сломан', 'Мотор бұзылған', 'The motor is broken'),
        ], 0, L('Линия скорости начинается не из нуля ШИМ.', 'Жылдамдық сызығы ШИМ нөлінен басталмайды.', 'The speed line does not start at zero PWM.'), 'electricity'),
      ],
    },
    // 3
    {
      title: L('Пуск под нагрузкой', 'Жүктемемен іске қосу', 'Starting under load'),
      goal: L('Найти наибольший груз, который мотор поднимает без передачи.', 'Мотор беріліссіз көтеретін ең үлкен жүкті табу.', 'Find the heaviest load the motor lifts without gears.'),
      summary: L('Груз на барабане создаёт момент m·g·r. Мотор трогается, только если его момент больше нагрузки плюс трение. Без передачи и с барабаном 10 мм предел около 1 кг: груз тяжелее мотор не сдвинет, хотя ток идёт.', 'Барабандағы жүк m·g·r момент жасайды. Мотор оның моменті жүктеме мен үйкелістен үлкен болғанда ғана қозғалады. Беріліссіз және 10 мм барабанмен шек шамамен 1 кг: одан ауыр жүкті мотор қозғай алмайды, ток жүрсе де.', 'A load on the drum creates a torque m·g·r. The motor starts only if its torque exceeds the load plus friction. Without gears and with a 10 mm drum the limit is about 1 kg: a heavier load will not budge, though current flows.'),
      minutes: 10,
      practice: 15,
      skills: ['electricity'],
      steps: [
        lab({
          id: 'start',
          title: L('Предел груза', 'Жүк шегі', 'The load limit'),
          task: L('Мотор прямо на барабане 10 мм, ШИМ 255. Найди наибольшую массу, которую он ещё поднимает, поставь её и запиши предел.', 'Мотор 10 мм барабанда тікелей, ШИМ 255. Ол әлі көтеретін ең үлкен массаны тауып, оны қой және шекті жаз.', 'The motor directly on a 10 mm drum, PWM 255. Find the largest mass it still lifts, set it and write the limit.'),
          scene: win({ duration: 6, set: { z1: 12, z2: 12, eta: 1, r: 10 } }),
          controls: [range('mass', L('Масса груза', 'Жүк массасы', 'Load mass'), 0, 1.5, 0.05, 'kg')],
          start: { mass: 0.2 },
          answers: [numAnswer('mmax', L('Наибольшая масса', 'Ең үлкен масса', 'Largest mass'), 'kg')],
          predict: { label: L('Какую скорость покажет мотор с грузом 0,2 кг?', 'Мотор 0,2 кг жүкпен қандай жылдамдық көрсетеді?', 'What speed will the motor show with a 0.2 kg load?'), unit: 'rpm', compare: 'motorRpm' },
          checks: [metric('stalled', { eq: false, fail: L('Мотор не сдвинул груз.', 'Мотор жүкті қозғай алмады.', 'The motor did not move the load.') }), metric('loadForce', { min: 9, fail: L('Груз ещё далеко от предела.', 'Жүк әлі шектен алыс.', 'The load is still far from the limit.') }), answerIs('mmax', 'massMax', { tol: 0.06 })],
          hints: [
            L('Момент груза = m · 9,81 · 0,01.', 'Жүк моменті = m · 9,81 · 0,01.', 'Load torque = m · 9.81 · 0.01.'),
            L('Свободного момента у мотора 0,102 Н·м.', 'Мотордың бос моменті 0,102 Н·м.', 'The motor has 0.102 N·m to spare.'),
            L('0,102 / 0,0981 ≈ 1,04 кг; поставь 1,0 кг.', '0,102 / 0,0981 ≈ 1,04 кг; 1,0 кг қой.', '0.102 / 0.0981 ≈ 1.04 kg; set 1.0 kg.'),
          ],
          reference: { config: { mass: 1 }, answers: { mmax: 1.04 } },
          wrong: { config: { mass: 1.1 }, answers: { mmax: 1.1 }, why: L('1,1 кг мотор не трогает.', 'Мотор 1,1 кг-ды қозғамайды.', 'The motor cannot start 1.1 kg.') },
          wrongs: [{ config: { mass: 1 }, answers: { mmax: 1.22 }, why: L('Трение забыто.', 'Үйкеліс ұмытылды.', 'Friction is forgotten.') }],
          skill: 'electricity',
        }),
        numberQuiz('tq', L('Груз 0,5 кг на барабане радиусом 20 мм. Какой момент нагрузки, Н·м?', 'Радиусы 20 мм барабандағы 0,5 кг жүк. Жүктеме моменті қандай, Н·м?', 'A 0.5 kg load on a 20 mm drum. What is the load torque, N·m?'), 0.098, 0.002, L('Н·м', 'Н·м', 'N·m'), L('0,5 · 9,81 · 0,02 ≈ 0,098.', '0,5 · 9,81 · 0,02 ≈ 0,098.', '0.5 · 9.81 · 0.02 ≈ 0.098.'), 'electricity'),
        choice('stall-cur', L('Мотор не сдвинул груз, но ШИМ 255. Что с ним происходит?', 'Мотор жүкті қозғамады, бірақ ШИМ 255. Онымен не болады?', 'The motor did not move the load, but PWM is 255. What happens to it?'), [
          L('Течёт наибольший ток, мотор греется', 'Ең үлкен ток жүреді, мотор қызады', 'The largest current flows, the motor heats up'),
          L('Ток не течёт', 'Ток жүрмейді', 'No current flows'),
          L('Мотор отдыхает', 'Мотор демалады', 'The motor rests'),
        ], 0, L('Застопоренный мотор — самый нагруженный.', 'Тоқтап қалған мотор — ең жүктелген.', 'A stalled motor is the most loaded one.'), 'electricity'),
      ],
    },
    // 4
    {
      title: L('Направление драйвера', 'Драйвер бағыты', 'Driver direction'),
      goal: L('Задать драйверу такие уровни IN1 и IN2, чтобы лебёдка поднимала груз.', 'Шығыр жүкті көтеретіндей драйверге IN1 және IN2 деңгейлерін беру.', 'Set IN1 and IN2 levels on the driver so the winch lifts the load.'),
      summary: L('Драйвер-мост меняет полярность мотора: IN1 = HIGH, IN2 = LOW — одно направление, наоборот — другое, одинаковые уровни — мотор не тянет. Скорость задаёт ШИМ на ENA.', 'Көпір-драйвер мотор полярлығын ауыстырады: IN1 = HIGH, IN2 = LOW — бір бағыт, керісінше — басқа, бірдей деңгейлер — мотор тартпайды. Жылдамдықты ENA-дағы ШИМ береді.', 'A bridge driver flips the motor polarity: IN1 = HIGH, IN2 = LOW — one direction, the opposite — the other, equal levels — the motor does not pull. PWM on ENA sets the speed.'),
      minutes: 10,
      practice: 15,
      skills: ['microcontrollers'],
      steps: [
        lab({
          id: 'dir',
          title: L('Груз не поднимается', 'Жүк көтерілмейді', 'The load does not rise'),
          task: L('Груз 0,3 кг лежит на полу, мотор гудит, но груз не поднимается. Исправь уровни IN1 и IN2, чтобы груз дошёл до отметки.', '0,3 кг жүк еденде жатыр, мотор гуілдейді, бірақ жүк көтерілмейді. Жүк белгіге жететіндей IN1 және IN2 деңгейлерін түзет.', 'A 0.3 kg load lies on the floor, the motor hums, but the load does not rise. Fix the IN1 and IN2 levels so the load reaches the mark.'),
          scene: win({ duration: 8, set: { mass: 0.3 } }),
          program: prog({ in1: 'LOW', in2: 'HIGH' }),
          predict: { label: L('На какую высоту поднимется груз?', 'Жүк қандай биіктікке көтеріледі?', 'How high will the load rise?'), unit: 'mm', compare: 'maxHeight' },
          checks: [metric('reached', { eq: true, fail: L('Груз не дошёл до отметки.', 'Жүк белгіге жетпеді.', 'The load did not reach the mark.') })],
          hints: [
            L('Сейчас мотор крутит на опускание.', 'Қазір мотор түсіруге айналады.', 'Now the motor turns to lower.'),
            L('Поменяй уровни местами.', 'Деңгейлерді ауыстыр.', 'Swap the levels.'),
            L('IN1 = HIGH, IN2 = LOW.', 'IN1 = HIGH, IN2 = LOW.', 'IN1 = HIGH, IN2 = LOW.'),
          ],
          reference: ok({}),
          wrong: bad({ in1: 'LOW', in2: 'HIGH' }, L('Мотор опускает.', 'Мотор түсіреді.', 'The motor lowers.')),
          wrongs: [bad({ in1: 'HIGH', in2: 'HIGH' }, L('Одинаковые уровни — мотор не тянет.', 'Бірдей деңгейлер — мотор тартпайды.', 'Equal levels — the motor does not pull.'))],
          skill: 'microcontrollers',
        }),
        choice('same', L('Что делает драйвер при IN1 = IN2?', 'IN1 = IN2 болғанда драйвер не істейді?', 'What does the driver do when IN1 = IN2?'), [
          L('Мотор не получает тянущего напряжения', 'Мотор тартатын кернеу алмайды', 'The motor gets no driving voltage'),
          L('Крутит вдвое быстрее', 'Екі есе жылдам айналдырады', 'Turns twice as fast'),
          L('Меняет направление каждую секунду', 'Бағытты әр секунд сайын ауыстырады', 'Flips direction every second'),
        ], 0, L('Направление задаёт разность уровней.', 'Бағытты деңгейлер айырмасы береді.', 'The difference of levels sets the direction.'), 'microcontrollers'),
        choice('swap', L('Как ещё можно поменять направление, не трогая скетч?', 'Скетчке тимей бағытты тағы қалай ауыстыруға болады?', 'How else can the direction be changed without touching the sketch?'), [
          L('Поменять местами провода мотора на драйвере', 'Драйвердегі мотор сымдарын ауыстыру', 'Swap the motor wires on the driver'),
          L('Поменять ШИМ', 'ШИМ-ді ауыстыру', 'Change the PWM'),
          L('Поменять барабан', 'Барабанды ауыстыру', 'Change the drum'),
        ], 0, L('Полярность мотора — это и есть направление.', 'Мотор полярлығы — бағыттың өзі.', 'Motor polarity is the direction.'), 'electricity'),
      ],
    },
    // 5
    {
      title: L('Среднее действие ШИМ', 'ШИМ-нің орташа әрекеті', 'The average effect of PWM'),
      goal: L('Подобрать ШИМ, при котором груз 0,3 кг поднимается со скоростью 20 ± 2 мм/с.', '0,3 кг жүк 20 ± 2 мм/с жылдамдықпен көтерілетін ШИМ-ді таңдау.', 'Choose the PWM at which a 0.3 kg load rises at 20 ± 2 mm/s.'),
      summary: L('ШИМ быстро включает и выключает напряжение; мотор из-за своей инерции чувствует среднее значение. Под нагрузкой часть среднего напряжения уходит на удержание груза, поэтому нужный ШИМ выше, чем без груза.', 'ШИМ кернеуді жылдам қосып-өшіреді; мотор инерциясы салдарынан орташа мәнді сезеді. Жүктемеде орташа кернеудің бір бөлігі жүкті ұстауға кетеді, сондықтан керек ШИМ жүксізге қарағанда жоғары.', 'PWM switches the voltage on and off quickly; through its inertia the motor feels the average. Under load part of the average voltage goes to holding the load, so the PWM needed is higher than without it.'),
      minutes: 11,
      practice: 15,
      skills: ['microcontrollers', 'electricity'],
      steps: [
        lab({
          id: 'pwm',
          title: L('Медленный подъём', 'Баяу көтеру', 'A slow lift'),
          task: L('Груз 0,3 кг, передача 12:36. Подбери SPEED так, чтобы груз поднимался со скоростью 20 ± 2 мм/с.', '0,3 кг жүк, беріліс 12:36. Жүк 20 ± 2 мм/с жылдамдықпен көтерілетіндей SPEED-ті таңда.', 'A 0.3 kg load, gears 12:36. Choose SPEED so the load rises at 20 ± 2 mm/s.'),
          scene: win({ duration: 5, top: 400, mark: 380, set: { mass: 0.3 } }),
          program: prog({ speed: 255 }),
          predict: { label: L('С какой скоростью поднимается груз при SPEED 255?', 'SPEED 255-те жүк қандай жылдамдықпен көтеріледі?', 'How fast does the load rise at SPEED 255?'), unit: 'mm/s', compare: 'v' },
          checks: [metric('v', { min: 18, max: 22, fail: L('Скорость подъёма не 20 ± 2 мм/с.', 'Көтеру жылдамдығы 20 ± 2 мм/с емес.', 'The lift speed is not 20 ± 2 mm/s.') })],
          hints: [
            L('SPEED 255 даёт около 38 мм/с.', 'SPEED 255 шамамен 38 мм/с береді.', 'SPEED 255 gives about 38 mm/s.'),
            L('Скорость не пропорциональна ШИМ — пробуй.', 'Жылдамдық ШИМ-ге пропорционал емес — сына.', 'Speed is not proportional to PWM — try.'),
            L('SPEED около 165.', 'SPEED шамамен 165.', 'SPEED about 165.'),
          ],
          reference: ok({ speed: 165 }),
          wrong: bad({ speed: 255 }, L('Слишком быстро.', 'Тым жылдам.', 'Too fast.')),
          wrongs: [bad({ speed: 128 }, L('Половина ШИМ под нагрузкой — меньше половины скорости.', 'Жүктемеде ШИМ-нің жартысы — жылдамдықтың жартысынан аз.', 'Half the PWM under load is less than half the speed.'))],
          skill: 'microcontrollers',
        }),
        numberQuiz('duty', L('ШИМ 165 из 255. Какую долю времени включено напряжение, %?', 'ШИМ 255-тен 165. Кернеу уақыттың қандай үлесінде қосулы, %?', 'PWM 165 of 255. What share of the time is the voltage on, %?'), 64.7, 0.3, L('%', '%', '%'), L('165 / 255 ≈ 64,7 %.', '165 / 255 ≈ 64,7 %.', '165 / 255 ≈ 64.7 %.'), 'electricity'),
        choice('avg', L('Почему мотор не дёргается при ШИМ, а крутится плавно?', 'Неге мотор ШИМ-де жұлқынбай, бірқалыпты айналады?', 'Why does the motor turn smoothly under PWM instead of jerking?'), [
          L('Инерция ротора и индуктивность сглаживают импульсы', 'Ротор инерциясы мен индуктивтілік импульстерді тегістейді', 'Rotor inertia and inductance smooth the pulses'),
          L('ШИМ выдаёт ровное напряжение', 'ШИМ тегіс кернеу береді', 'PWM outputs a steady voltage'),
          L('Так совпало', 'Кездейсоқ', 'By chance'),
        ], 0, L('Мотор чувствует среднее.', 'Мотор орташаны сезеді.', 'The motor feels the average.'), 'electricity'),
      ],
    },
    // 6
    {
      title: L('Мёртвая зона', 'Өлі аймақ', 'The dead zone'),
      goal: L('Найти наименьший ШИМ, при котором мотор трогается, и учесть его в пересчёте процентов скорости.', 'Мотор қозғалатын ең кіші ШИМ-ді тауып, оны жылдамдық пайызын қайта есептеуде ескеру.', 'Find the lowest PWM at which the motor starts and account for it when converting speed percent.'),
      summary: L('Ниже определённого ШИМ мотор только гудит: момента не хватает на трение. Если перевести 20 % скорости прямо в 20 % ШИМ, мотор едва ползёт. Пересчёт начинают с MIN_PWM: 0 % — стоп, 1 % — сразу MIN_PWM.', 'Белгілі бір ШИМ-нен төмен мотор тек гуілдейді: момент үйкеліске жетпейді. Жылдамдықтың 20 %-ын тікелей ШИМ-нің 20 %-ына аударса, мотор әрең жылжиды. Қайта есептеу MIN_PWM-нен басталады: 0 % — тоқтау, 1 % — бірден MIN_PWM.', 'Below a certain PWM the motor only hums: there is not enough torque for friction. If 20 % of speed is turned straight into 20 % of PWM, the motor barely crawls. The conversion starts at MIN_PWM: 0 % is stop, 1 % is MIN_PWM at once.'),
      minutes: 11,
      practice: 15,
      skills: ['microcontrollers', 'electricity'],
      steps: [
        lab({
          id: 'dead',
          title: L('20 % скорости', 'Жылдамдықтың 20 %-ы', '20 % of speed'),
          task: L('Скетч переводит PCT = 20 % в ШИМ. Мотор без груза должен крутиться около 20 % от 120 об/мин (20–28). Найди мёртвую зону, задай MIN_PWM и запиши её.', 'Скетч PCT = 20 %-ды ШИМ-ге аударады. Жүксіз мотор 120 айн/мин-ның шамамен 20 %-ымен (20–28) айналуы керек. Өлі аймақты тауып, MIN_PWM-ді бер және оны жаз.', 'The sketch converts PCT = 20 % to PWM. Without a load the motor must turn at about 20 % of 120 rpm (20–28). Find the dead zone, set MIN_PWM and write it down.'),
          scene: win({ bench: true, duration: 3, set: { z1: 12, z2: 12, eta: 1 } }),
          program: prog({ pct: 20, min: 0 }),
          answers: [numAnswer('dead', L('Наименьший ШИМ, при котором мотор трогается', 'Мотор қозғалатын ең кіші ШИМ', 'Lowest PWM that starts the motor'))],
          predict: { label: L('Какая скорость при MIN_PWM = 0?', 'MIN_PWM = 0 кезінде жылдамдық қандай?', 'What speed with MIN_PWM = 0?'), unit: 'rpm', compare: 'motorRpm' },
          checks: [metric('motorRpm', { min: 20, max: 28, fail: L('Скорость не похожа на 20 %.', 'Жылдамдық 20 %-ға ұқсамайды.', 'The speed does not look like 20 %.') }), answerIs('dead', 'deadPwm', { tol: 4 })],
          hints: [
            L('Мотор трогается, когда 0,12 · ШИМ / 255 больше трения 0,018.', 'Мотор 0,12 · ШИМ / 255 үйкеліс 0,018-ден үлкен болғанда қозғалады.', 'The motor starts when 0.12 · PWM / 255 exceeds friction 0.018.'),
            L('255 · 0,018 / 0,12 ≈ 38.', '255 · 0,018 / 0,12 ≈ 38.', '255 · 0.018 / 0.12 ≈ 38.'),
            L('MIN_PWM = 38.', 'MIN_PWM = 38.', 'MIN_PWM = 38.'),
          ],
          reference: { ...ok({ pct: 20, min: 38 }), answers: { dead: 39 } },
          wrong: bad({ pct: 20, min: 0 }, L('Мёртвая зона не учтена.', 'Өлі аймақ ескерілмеген.', 'The dead zone is not accounted for.'), { answers: { dead: 39 } }),
          wrongs: [bad({ pct: 20, min: 38 }, L('Мёртвая зона записана неверно.', 'Өлі аймақ қате жазылған.', 'The dead zone is written wrong.'), { answers: { dead: 0 } })],
          skill: 'microcontrollers',
        }),
        numberQuiz('map', L('MIN_PWM = 38. Какой ШИМ даст пересчёт для 50 %?', 'MIN_PWM = 38. 50 % үшін қайта есептеу қандай ШИМ береді?', 'MIN_PWM = 38. What PWM will the conversion give for 50 %?'), 146, 1, undefined, L('38 + 217 · 50 / 100 = 146.', '38 + 217 · 50 / 100 = 146.', '38 + 217 · 50 / 100 = 146.'), 'microcontrollers'),
        choice('zero', L('Почему 0 % обрабатывают отдельно?', 'Неге 0 % бөлек өңделеді?', 'Why is 0 % handled separately?'), [
          L('Иначе при «стоп» на мотор шёл бы MIN_PWM и он гудел бы', 'Әйтпесе «тоқта» кезінде моторға MIN_PWM беріліп, ол гуілдер еді', 'Otherwise “stop” would send MIN_PWM and the motor would hum'),
          L('Так короче', 'Солай қысқа', 'It is shorter'),
          L('Нельзя делить на 0', '0-ге бөлуге болмайды', 'You cannot divide by 0'),
        ], 0, L('Стоп должен быть настоящим нулём.', 'Тоқтау нақты нөл болуы керек.', 'Stop must be a real zero.'), 'microcontrollers'),
      ],
    },
    // 7
    {
      title: L('Зубья и отношение', 'Тістер және қатынас', 'Teeth and ratio'),
      goal: L('Собрать передачу, дающую на выходе 40 об/мин, и посчитать скорость троса.', 'Шығыста 40 айн/мин беретін берілісті жинау және трос жылдамдығын есептеу.', 'Build gears giving 40 rpm at the output and compute the rope speed.'),
      summary: L('Передаточное отношение — зубья ведомой шестерни, делённые на зубья ведущей: 36 / 12 = 3. Выход крутится в 3 раза медленнее мотора. Скорость троса = 2π · r · обороты в секунду: 40 об/мин и r = 10 мм дают 41,9 мм/с.', 'Беріліс қатынасы — жетектелетін тісті доңғалақ тістері жетекші тістеріне бөлінген: 36 / 12 = 3. Шығыс мотордан 3 есе баяу айналады. Трос жылдамдығы = 2π · r · секундтағы айналым: 40 айн/мин және r = 10 мм 41,9 мм/с береді.', 'The gear ratio is the driven gear’s teeth divided by the driving gear’s: 36 / 12 = 3. The output turns 3 times slower than the motor. Rope speed = 2π · r · turns per second: 40 rpm and r = 10 mm give 41.9 mm/s.'),
      minutes: 11,
      practice: 15,
      skills: ['electricity', 'data'],
      steps: [
        lab({
          id: 'ratio',
          title: L('Контрольный опыт', 'Бақылау тәжірибесі', 'The control experiment'),
          task: L('Мотор 120 об/мин без груза, барабан 10 мм. Подбери шестерни так, чтобы выход крутился 40 об/мин, и запиши скорость троса.', 'Мотор жүксіз 120 айн/мин, барабан 10 мм. Шығыс 40 айн/мин айналатындай тісті доңғалақтарды таңда және трос жылдамдығын жаз.', 'The motor at 120 rpm with no load, a 10 mm drum. Choose gears so the output turns at 40 rpm and write the rope speed.'),
          scene: win({ duration: 4, top: 400, mark: 380 }),
          controls: [z1Sel, z2Sel],
          start: { z1: 12, z2: 24 },
          answers: [numAnswer('v', L('Скорость троса', 'Трос жылдамдығы', 'Rope speed'), 'mm/s')],
          predict: { label: L('Сколько об/мин на выходе при 12:24?', '12:24-те шығыста неше айн/мин?', 'How many rpm at the output with 12:24?'), unit: 'rpm', compare: 'outRpm' },
          checks: [metric('outRpm', { min: 39, max: 41, fail: L('На выходе не 40 об/мин.', 'Шығыста 40 айн/мин емес.', 'The output is not 40 rpm.') }), answerIs('v', 'vIdeal', { tol: 0.6 })],
          hints: [
            L('Нужно отношение 120 / 40 = 3.', '120 / 40 = 3 қатынасы керек.', 'You need a ratio of 120 / 40 = 3.'),
            L('12 зубьев на моторе, 36 на барабане.', 'Моторда 12 тіс, барабанда 36.', '12 teeth on the motor, 36 on the drum.'),
            L('2π · 10 · 40 / 60 ≈ 41,9 мм/с.', '2π · 10 · 40 / 60 ≈ 41,9 мм/с.', '2π · 10 · 40 / 60 ≈ 41.9 mm/s.'),
          ],
          reference: { config: { z1: 12, z2: 36 }, answers: { v: 41.9 } },
          wrong: { config: { z1: 12, z2: 24 }, answers: { v: 62.8 }, why: L('Отношение 2, а нужно 3.', 'Қатынас 2, ал 3 керек.', 'The ratio is 2, 3 is needed.') },
          wrongs: [{ config: { z1: 12, z2: 36 }, answers: { v: 40 }, why: L('Обороты не переведены в скорость троса.', 'Айналымдар трос жылдамдығына аударылмаған.', 'Turns are not converted to rope speed.') }],
          skill: 'data',
        }),
        numberQuiz('ratio-n', L('Ведущая шестерня 12 зубьев, ведомая 60. Каково передаточное отношение?', 'Жетекші тісті доңғалақ 12 тіс, жетектелетін 60. Беріліс қатынасы қандай?', 'The driving gear has 12 teeth, the driven one 60. What is the gear ratio?'), 5, 0, undefined, L('60 / 12 = 5.', '60 / 12 = 5.', '60 / 12 = 5.'), 'data'),
        choice('out-dir', L('В какую сторону крутится ведомая шестерня одноступенчатой передачи?', 'Бір сатылы берілістің жетектелетін тісті доңғалағы қай жаққа айналады?', 'Which way does the driven gear of a single-stage pair turn?'), [
          L('В обратную ведущей', 'Жетекшіге қарсы', 'Opposite to the driver'),
          L('В ту же', 'Сол жаққа', 'The same way'),
          L('Как повезёт', 'Қалай болса солай', 'Either way'),
        ], 0, L('Каждая пара зацеплений меняет направление.', 'Әр ілініс жұбы бағытты ауыстырады.', 'Each meshing pair flips the direction.'), 'electricity'),
      ],
    },
    // 8
    {
      title: L('Момент на выходе', 'Шығыстағы момент', 'Output torque'),
      goal: L('Воспроизвести ошибку «увеличение момента одновременно ускоряет выход», изменить один параметр и проверить на новом варианте.', '«Моментті арттыру бір мезгілде шығысты жылдамдатады» қатесін қайталау, бір параметрді өзгерту және жаңа нұсқада тексеру.', 'Reproduce the mistake “raising the torque also speeds up the output”, change one parameter and check on a new variant.'),
      summary: L('Передача не добавляет энергии: во сколько раз растёт момент, во столько же раз падает скорость (и ещё немного теряется на трении). Совет «36:12 — будет и быстрее, и сильнее» неверен: выход быстрее втрое, но момент втрое меньше — груз 0,5 кг не сдвинуть.', 'Беріліс энергия қоспайды: момент неше есе өссе, жылдамдық сонша есе төмендейді (тағы аз бөлігі үйкеліске кетеді). «36:12 — әрі жылдам, әрі күшті болады» деген кеңес қате: шығыс үш есе жылдам, бірақ момент үш есе аз — 0,5 кг жүкті қозғау мүмкін емес.', 'Gears add no energy: as many times as the torque grows, the speed falls (and a bit more is lost to friction). The advice “36:12 — both faster and stronger” is wrong: the output is three times faster, but the torque three times smaller — a 0.5 kg load will not move.'),
      minutes: 12,
      practice: 16,
      skills: ['electricity', 'data'],
      steps: [
        lab({
          id: 'myth',
          mode: 'experiment',
          title: L('И быстрее, и сильнее?', 'Әрі жылдам, әрі күшті ме?', 'Both faster and stronger?'),
          task: L('ИИ предложил передачу 36:12. Запусти: найди момент, где груз должен был тронуться, сравни доступную силу с весом, измени одну пару шестерён и проверь на новом варианте (0,8 кг, барабан 8 мм).', 'ЖИ 36:12 берілісін ұсынды. Іске қос: жүк қозғалуы тиіс сәтті тап, қолжетімді күшті салмақпен салыстыр, бір жұп тісті доңғалақты өзгерт және жаңа нұсқада тексер (0,8 кг, барабан 8 мм).', 'AI suggested 36:12 gears. Run it: find the moment the load should have started, compare the available force with the weight, change one gear pair and check on a new variant (0.8 kg, an 8 mm drum).'),
          scene: win({ duration: 9 }),
          variants: [{ set: { mass: 0.5, r: 10 } }, { set: { mass: 0.8, r: 8 } }],
          variantLabels: [L('0,5 кг, 10 мм', '0,5 кг, 10 мм', '0.5 kg, 10 mm'), L('Новый вариант', 'Жаңа нұсқа', 'New variant')],
          controls: [z1Sel, z2Sel],
          start: { z1: 36, z2: 12 },
          predict: { label: L('Какую силу даст трос при 36:12, Н?', '36:12-де трос қандай күш береді, Н?', 'What force will the rope give with 36:12, N?'), unit: 'N', compare: 'forceAvail' },
          checks: [metric('reached', { eq: true, fail: L('Груз не поднят: момента не хватает.', 'Жүк көтерілмеді: момент жетпейді.', 'The load is not lifted: not enough torque.') })],
          hints: [
            L('При 36:12 сила около 3 Н, а вес 0,5 кг — 4,9 Н.', '36:12-де күш шамамен 3 Н, ал 0,5 кг салмақ — 4,9 Н.', 'With 36:12 the force is about 3 N, while 0.5 kg weighs 4.9 N.'),
            L('Нужна понижающая передача: больше зубьев на барабане.', 'Төмендеткіш беріліс керек: барабанда тіс көбірек.', 'A reduction is needed: more teeth on the drum.'),
            L('12 на моторе, 36 на барабане.', 'Моторда 12, барабанда 36.', '12 on the motor, 36 on the drum.'),
          ],
          reference: { config: { z1: 12, z2: 36 } },
          wrong: { config: { z1: 36, z2: 12 }, why: L('Ускоряющая передача уменьшает момент.', 'Жылдамдатқыш беріліс моментті азайтады.', 'A step-up gear reduces the torque.') },
          skill: 'electricity',
        }),
        numberQuiz('power', L('Без потерь передача 1:3 получает 0,1 Н·м при 120 об/мин. Какой момент на выходе, Н·м?', 'Шығынсыз 1:3 беріліс 120 айн/мин-да 0,1 Н·м алады. Шығыстағы момент қандай, Н·м?', 'A lossless 1:3 gear gets 0.1 N·m at 120 rpm. What is the output torque, N·m?'), 0.3, 0.005, L('Н·м', 'Н·м', 'N·m'), L('Момент ×3, скорость ÷3 (40 об/мин), мощность та же.', 'Момент ×3, жылдамдық ÷3 (40 айн/мин), қуат сол.', 'Torque ×3, speed ÷3 (40 rpm), the same power.'), 'electricity'),
        choice('energy', L('Почему передача не может дать «и быстрее, и сильнее»?', 'Неге беріліс «әрі жылдам, әрі күшті» бере алмайды?', 'Why can gears not give “both faster and stronger”?'), [
          L('Мощность = момент · скорость, а передача энергии не добавляет', 'Қуат = момент · жылдамдық, ал беріліс энергия қоспайды', 'Power = torque · speed, and gears add no energy'),
          L('Шестерни слишком маленькие', 'Тісті доңғалақтар тым кішкентай', 'The gears are too small'),
          L('Может, если смазать', 'Майласа, болады', 'It can, if greased'),
        ], 0, L('Выигрыш в силе — проигрыш в скорости.', 'Күштегі ұтыс — жылдамдықтағы ұтылыс.', 'A gain in force is a loss in speed.'), 'electricity'),
      ],
    },
    // 9
    {
      title: L('Потери передачи', 'Берілістегі шығындар', 'Transmission losses'),
      goal: L('Выбрать число ступеней передачи, при котором груз 1,5 кг быстрее всего доходит до отметки.', '1,5 кг жүк белгіге ең тез жететін беріліс сатыларының санын таңдау.', 'Choose the number of gear stages at which a 1.5 kg load reaches the mark fastest.'),
      summary: L('Каждая ступень 12:24 удваивает момент, но теряет 15 %: КПД ступеней перемножается. Одна ступень не тянет тяжёлый груз, три — тянут, но медленно. Лучшее решение — посередине.', 'Әр 12:24 сатысы моментті екі еселейді, бірақ 15 % жоғалтады: сатылардың ПӘК көбейтіледі. Бір саты ауыр жүкті тартпайды, үшеуі — тартады, бірақ баяу. Ең жақсы шешім — ортасында.', 'Each 12:24 stage doubles the torque but loses 15 %: the stage efficiencies multiply. One stage cannot pull a heavy load, three can but slowly. The best choice is in the middle.'),
      minutes: 11,
      practice: 15,
      skills: ['electricity', 'data'],
      steps: [
        lab({
          id: 'stages',
          title: L('Сколько ступеней', 'Неше саты', 'How many stages'),
          task: L('Груз 1,5 кг, ступени 12:24 с КПД 85 % каждая. Подбери число ступеней, чтобы груз дошёл до отметки не дольше чем за 14 с.', '1,5 кг жүк, әрқайсысы 85 % ПӘК 12:24 сатылары. Жүк белгіге 14 с-тан аспай жететіндей сатылар санын таңда.', 'A 1.5 kg load, 12:24 stages with 85 % efficiency each. Choose the number of stages so the load reaches the mark within 14 s.'),
          scene: win({ duration: 16, set: { mass: 1.5, z1: 12, z2: 24, eta: 0.85 } }),
          controls: [select('stages', L('Ступеней', 'Сатылар', 'Stages'), [1, 2, 3].map((v) => ({ value: v, label: L(`${v}`, `${v}`, `${v}`) })))],
          start: { stages: 1 },
          predict: { label: L('За сколько секунд дойдёт груз с одной ступенью?', 'Бір сатымен жүк неше секундта жетеді?', 'In how many seconds will the load arrive with one stage?'), unit: 's', compare: 'tReach' },
          checks: [metric('tReach', { max: 14, fail: L('Груз доходит слишком долго.', 'Жүк тым ұзақ жетеді.', 'The load takes too long.') })],
          hints: [
            L('Одна ступень: груз едва ползёт.', 'Бір саты: жүк әрең жылжиды.', 'One stage: the load barely crawls.'),
            L('Три ступени: момента много, но выход медленный.', 'Үш саты: момент көп, бірақ шығыс баяу.', 'Three stages: plenty of torque, but a slow output.'),
            L('Две ступени.', 'Екі саты.', 'Two stages.'),
          ],
          reference: { config: { stages: 2 } },
          wrong: { config: { stages: 1 }, why: L('Мотор почти встал под грузом.', 'Мотор жүктің астында тоқтай жаздады.', 'The motor nearly stalls under the load.') },
          wrongs: [{ config: { stages: 3 }, why: L('Слишком медленно.', 'Тым баяу.', 'Too slow.') }],
          skill: 'electricity',
        }),
        numberQuiz('eta2', L('Две ступени по 85 %. Каков общий КПД, %?', 'Әрқайсысы 85 % екі саты. Жалпы ПӘК қандай, %?', 'Two stages of 85 % each. What is the total efficiency, %?'), 72.25, 0.3, L('%', '%', '%'), L('0,85 · 0,85 = 0,7225.', '0,85 · 0,85 = 0,7225.', '0.85 · 0.85 = 0.7225.'), 'data'),
        choice('more-st', L('Почему не ставить сразу пять ступеней «для запаса»?', 'Неге «қор үшін» бірден бес саты қоймасқа?', 'Why not put five stages right away “for margin”?'), [
          L('Каждая ступень теряет КПД и замедляет выход', 'Әр саты ПӘК жоғалтып, шығысты баяулатады', 'Each stage loses efficiency and slows the output'),
          L('Пять ступеней не собрать', 'Бес сатыны жинау мүмкін емес', 'Five stages cannot be built'),
          L('Будет быстрее', 'Жылдамырақ болады', 'It would be faster'),
        ], 0, L('Запас силы оплачивается скоростью и потерями.', 'Күш қоры жылдамдық пен шығындар есебінен төленеді.', 'Force margin is paid for with speed and losses.'), 'electricity'),
      ],
    },
    // 10
    {
      title: L('Радиус барабана', 'Барабан радиусы', 'Drum radius'),
      goal: L('Подобрать радиус барабана, при котором груз 1 кг быстрее всего доходит до отметки.', '1 кг жүк белгіге ең тез жететін барабан радиусын таңдау.', 'Choose the drum radius at which a 1 kg load reaches the mark fastest.'),
      summary: L('Больший барабан наматывает больше троса за оборот, но требует большего момента: m·g·r. Мотор под тяжёлой нагрузкой замедляется. Скорость подъёма = обороты · 2πr — у неё есть наибольшее значение посередине.', 'Үлкен барабан айналымға көбірек трос орайды, бірақ үлкенірек момент талап етеді: m·g·r. Ауыр жүктемеде мотор баяулайды. Көтеру жылдамдығы = айналым · 2πr — оның ең үлкен мәні ортасында.', 'A larger drum winds more rope per turn but needs more torque: m·g·r. Under a heavy load the motor slows down. Lift speed = turns · 2πr — it has a maximum in the middle.'),
      minutes: 11,
      practice: 15,
      skills: ['electricity', 'data'],
      steps: [
        lab({
          id: 'drum',
          title: L('Барабан побольше', 'Үлкенірек барабан', 'A bigger drum'),
          task: L('Груз 1 кг, передача 12:36. Подбери радиус барабана, чтобы груз дошёл до отметки не дольше чем за 7,1 с.', '1 кг жүк, беріліс 12:36. Жүк белгіге 7,1 с-тан аспай жететіндей барабан радиусын таңда.', 'A 1 kg load, gears 12:36. Choose the drum radius so the load reaches the mark within 7.1 s.'),
          scene: win({ duration: 10, set: { mass: 1 } }),
          controls: [range('r', L('Радиус барабана', 'Барабан радиусы', 'Drum radius'), 4, 30, 1, 'mm')],
          start: { r: 25 },
          predict: { label: L('За сколько секунд дойдёт груз при r = 25 мм?', 'r = 25 мм-де жүк неше секундта жетеді?', 'In how many seconds will the load arrive with r = 25 mm?'), unit: 's', compare: 'tReach' },
          checks: [metric('tReach', { max: 7.1, fail: L('Груз доходит слишком долго.', 'Жүк тым ұзақ жетеді.', 'The load takes too long.') })],
          hints: [
            L('При 25 мм мотор почти встаёт.', '25 мм-де мотор тоқтай жаздайды.', 'At 25 mm the motor nearly stalls.'),
            L('При 5 мм мотор быстрый, но трос наматывается медленно.', '5 мм-де мотор жылдам, бірақ трос баяу оралады.', 'At 5 mm the motor is fast, but the rope winds slowly.'),
            L('Около 14 мм.', 'Шамамен 14 мм.', 'About 14 mm.'),
          ],
          reference: { config: { r: 14 } },
          wrong: { config: { r: 25 }, why: L('Мотор перегружен.', 'Мотор шамадан тыс жүктелген.', 'The motor is overloaded.') },
          wrongs: [{ config: { r: 5 }, why: L('Барабан слишком мал.', 'Барабан тым кішкентай.', 'The drum is too small.') }],
          skill: 'data',
        }),
        numberQuiz('circ', L('Барабан радиусом 14 мм, выход 20 об/мин. Скорость троса, мм/с?', 'Радиусы 14 мм барабан, шығыс 20 айн/мин. Трос жылдамдығы, мм/с?', 'A 14 mm drum, output 20 rpm. Rope speed, mm/s?'), 29.3, 0.3, L('мм/с', 'мм/с', 'mm/s'), L('2π · 14 · 20 / 60 ≈ 29,3.', '2π · 14 · 20 / 60 ≈ 29,3.', '2π · 14 · 20 / 60 ≈ 29.3.'), 'data'),
        numberQuiz('r-force', L('Свободный момент на барабане 0,27 Н·м, радиус 14 мм. Какая сила на тросе, Н?', 'Барабандағы бос момент 0,27 Н·м, радиус 14 мм. Тростағы күш қандай, Н?', 'Free torque at the drum 0.27 N·m, radius 14 mm. What is the rope force, N?'), 19.3, 0.2, L('Н', 'Н', 'N'), L('0,27 / 0,014 ≈ 19,3 Н.', '0,27 / 0,014 ≈ 19,3 Н.', '0.27 / 0.014 ≈ 19.3 N.'), 'data'),
      ],
    },
    // 11
    {
      title: L('Ограничение хода', 'Жүрісті шектеу', 'Travel limits'),
      goal: L('Останавливать подъём по концевику на отметке, не доводя груз до верхнего упора.', 'Жүкті жоғарғы тірекке жеткізбей, белгідегі шеткі ажыратқыш бойынша көтеруді тоқтату.', 'Stop the lift by the limit switch at the mark without driving the load into the top stop.'),
      summary: L('Мотор не знает, где груз. Без концевика он тянет, пока груз не упрётся в верхний упор, — мотор перегружен, трос и редуктор страдают. Концевик даёт HIGH на отметке: в loop() его проверяют и снимают тягу.', 'Мотор жүктің қайда екенін білмейді. Шеткі ажыратқышсыз ол жүк жоғарғы тірекке тірелгенше тартады — мотор шамадан тыс жүктеледі, трос пен редуктор зақымданады. Шеткі ажыратқыш белгіде HIGH береді: loop()-та оны тексеріп, тартуды алады.', 'The motor does not know where the load is. Without a limit switch it pulls until the load hits the top stop — the motor overloads, the rope and gears suffer. The limit switch reads HIGH at the mark: loop() checks it and removes the drive.'),
      minutes: 11,
      practice: 15,
      skills: ['microcontrollers', 'conditions'],
      steps: [
        lab({
          id: 'limit',
          title: L('Удар в упор', 'Тірекке соғылу', 'Hitting the stop'),
          task: L('Скетч тянет груз 0,3 кг без остановки, и он бьётся в верхний упор. Останови подъём по концевику так, чтобы груз встал на отметке ± 5 мм.', 'Скетч 0,3 кг жүкті тоқтаусыз тартады, ол жоғарғы тірекке соғылады. Жүк белгіде ± 5 мм тұратындай көтеруді шеткі ажыратқыш бойынша тоқтат.', 'The sketch pulls a 0.3 kg load without stopping, and it hits the top stop. Stop the lift by the limit switch so the load halts at the mark ± 5 mm.'),
          scene: win({ duration: 9, set: { mass: 0.3 } }),
          program: prog({}),
          predict: { label: L('На какой высоте окажется груз?', 'Жүк қандай биіктікте болады?', 'At what height will the load end up?'), unit: 'mm', compare: 'height' },
          checks: [metric('overtravel', { eq: false, fail: L('Груз ударился в упор.', 'Жүк тірекке соғылды.', 'The load hit the stop.') }), metric('stopErr', { max: 5, fail: L('Груз остановлен не на отметке.', 'Жүк белгіде тоқтатылмады.', 'The load did not stop at the mark.') })],
          hints: [
            L('Концевик на пине LIMIT даёт HIGH на отметке.', 'LIMIT пиніндегі шеткі ажыратқыш белгіде HIGH береді.', 'The limit switch on pin LIMIT reads HIGH at the mark.'),
            L('Проверяй его в loop().', 'Оны loop()-та тексер.', 'Check it in loop().'),
            L('if (digitalRead(LIMIT) == HIGH) { digitalWrite(IN1, LOW); digitalWrite(IN2, LOW); analogWrite(ENA, 255); }', 'if (digitalRead(LIMIT) == HIGH) { digitalWrite(IN1, LOW); digitalWrite(IN2, LOW); analogWrite(ENA, 255); }', 'if (digitalRead(LIMIT) == HIGH) { digitalWrite(IN1, LOW); digitalWrite(IN2, LOW); analogWrite(ENA, 255); }'),
          ],
          reference: ok({ limit: true }),
          wrong: bad({}, L('Нет остановки по концевику.', 'Шеткі ажыратқыш бойынша тоқтау жоқ.', 'No stop by the limit switch.')),
          skill: 'conditions',
        }),
        choice('hold', L('Зачем при остановке IN1 = IN2 и ENA = 255, а не просто ENA = 0?', 'Тоқтағанда неге жай ENA = 0 емес, IN1 = IN2 және ENA = 255?', 'Why IN1 = IN2 and ENA = 255 at the stop rather than just ENA = 0?'), [
          L('Драйвер замыкает мотор и тормозит: тяжёлый груз не съедет', 'Драйвер моторды тұйықтап тежейді: ауыр жүк сырғымайды', 'The driver shorts the motor and brakes: a heavy load will not slide'),
          L('Так мотор быстрее остывает', 'Солай мотор тез суиды', 'The motor cools faster'),
          L('Иначе концевик не сработает', 'Әйтпесе шеткі ажыратқыш іске қоспайды', 'Otherwise the limit switch will not work'),
        ], 0, L('При ENA = 0 груз тяжелее примерно 0,7 кг (передача 12:36) съезжает вниз.', 'ENA = 0 кезінде шамамен 0,7 кг-нан ауыр жүк (беріліс 12:36) төмен сырғиды.', 'With ENA = 0 a load above about 0.7 kg (12:36 gears) slides down.'), 'electricity'),
        numberQuiz('coast', L('Груз поднимается со скоростью 35 мм/с, мотор замирает примерно за 0,08 с. На сколько мм груз проскочит отметку?', 'Жүк 35 мм/с жылдамдықпен көтеріледі, мотор шамамен 0,08 с-та тоқтайды. Жүк белгіден неше мм асып кетеді?', 'The load rises at 35 mm/s, the motor stops in about 0.08 s. By how many mm does the load overshoot the mark?'), 2.8, 0.3, L('мм', 'мм', 'mm'), L('35 · 0,08 ≈ 2,8 мм — поэтому допуск ± 5 мм.', '35 · 0,08 ≈ 2,8 мм — сондықтан рұқсат ± 5 мм.', '35 · 0.08 ≈ 2.8 mm — hence the ± 5 mm tolerance.'), 'data'),
      ],
    },
    // 12
    {
      title: L('Проект «Миниатюрная лебёдка»', '«Шағын шығыр» жобасы', 'Project “A miniature winch”'),
      goal: L('Поднять груз 0,8 кг на отметку двумя редукторами и сравнить время подъёма и доступную силу.', '0,8 кг жүкті екі редуктормен белгіге көтеру және көтеру уақыты мен қолжетімді күшті салыстыру.', 'Lift a 0.8 kg load to the mark with two gearboxes and compare the lift time and the available force.'),
      summary: L('Один скетч управляет лебёдкой с разными редукторами. Редуктор 12:36 быстрее, 12:60 сильнее — это видно по времени подъёма и по запасу силы. Защита — числа обоих опытов и вывод, какой редуктор для какого груза.', 'Бір скетч әртүрлі редукторлы шығырды басқарады. 12:36 редукторы жылдамырақ, 12:60 күштірек — бұл көтеру уақыты мен күш қорынан көрінеді. Қорғау — екі тәжірибенің сандары және қай редуктор қай жүкке арналғаны туралы қорытынды.', 'One sketch drives the winch with different gearboxes. The 12:36 gearbox is faster, 12:60 stronger — it shows in the lift time and the force margin. The defence is the numbers of both runs and a conclusion on which gearbox suits which load.'),
      minutes: 15,
      practice: 35,
      skills: ['microcontrollers', 'electricity'],
      steps: [
        theory('brief', L('Задача', 'Тапсырма', 'The task'), L(
          `${BENCH.ru}\n\n**Редукторы:** A — 12:36 (КПД 90 %), B — 12:60 (КПД 90 %). Груз 0,8 кг, барабан 10 мм, отметка 200 мм, верхний упор 260 мм.`,
          `${BENCH.kk}\n\n**Редукторлар:** A — 12:36 (ПӘК 90 %), B — 12:60 (ПӘК 90 %). Жүк 0,8 кг, барабан 10 мм, белгі 200 мм, жоғарғы тірек 260 мм.`,
          `${BENCH.en}\n\n**Gearboxes:** A — 12:36 (90 % efficiency), B — 12:60 (90 % efficiency). A 0.8 kg load, a 10 mm drum, the mark at 200 mm, the top stop at 260 mm.`,
        )),
        choice('which', L('Какой редуктор поднимет груз быстрее?', 'Қай редуктор жүкті жылдамырақ көтереді?', 'Which gearbox lifts the load faster?'), [
          L('12:36, если его силы хватает', '12:36, егер оның күші жетсе', '12:36, if its force is enough'),
          L('12:60 всегда', '12:60 әрқашан', '12:60 always'),
          L('Одинаково', 'Бірдей', 'The same'),
        ], 0, L('Меньше отношение — быстрее выход, но меньше сила.', 'Қатынас кіші — шығыс жылдам, бірақ күш аз.', 'A smaller ratio — a faster output, but less force.'), 'electricity'),
        lab({
          id: 'project',
          mode: 'project',
          title: L('Лебёдка', 'Шығыр', 'The winch'),
          task: L('Стартовый скетч тянет без остановки. Сделай так, чтобы с обоими редукторами груз вставал на отметке, и защити решение числами.', 'Бастапқы скетч тоқтаусыз тартады. Екі редуктормен де жүк белгіде тоқтайтындай ет және шешімді сандармен қорға.', 'The starting sketch pulls without stopping. Make the load halt at the mark with both gearboxes and defend the solution with numbers.'),
          scene: win({ duration: 14 }),
          variants: [{ set: { mass: 0.8, z1: 12, z2: 36 } }, { set: { mass: 0.8, z1: 12, z2: 60 } }],
          variantLabels: [L('Редуктор A 12:36', 'A редукторы 12:36', 'Gearbox A 12:36'), L('Редуктор B 12:60', 'B редукторы 12:60', 'Gearbox B 12:60')],
          program: prog({}),
          checks: [metric('reached', { eq: true }), metric('overtravel', { eq: false }), metric('stopErr', { max: 5 }), explainCheck(25)],
          explain: {
            prompt: L('Защита: за сколько секунд каждый редуктор поднял груз, какую силу каждый даёт и какой вы выберете для груза 2 кг?', 'Қорғау: әр редуктор жүкті неше секундта көтерді, әрқайсысы қандай күш береді және 2 кг жүк үшін қайсысын таңдайсыз?', 'Defence: in how many seconds did each gearbox lift the load, what force does each give, and which would you choose for a 2 kg load?'),
            rubric: [
              L('Названо время подъёма обоих', 'Екеуінің көтеру уақыты аталды', 'The lift time of both is named'),
              L('Названа доступная сила обоих', 'Екеуінің қолжетімді күші аталды', 'The available force of both is named'),
              L('Объяснён обмен силы на скорость', 'Күш пен жылдамдықтың айырбасы түсіндірілді', 'The trade of force for speed is explained'),
              L('Сделан выбор для тяжёлого груза', 'Ауыр жүк үшін таңдау жасалды', 'A choice for the heavy load is made'),
            ],
          },
          hints: [
            L('Без концевика груз бьётся в упор.', 'Шеткі ажыратқышсыз жүк тірекке соғылады.', 'Without the limit switch the load hits the stop.'),
            L('Останови тягу, когда LIMIT == HIGH.', 'LIMIT == HIGH болғанда тартуды тоқтат.', 'Stop the drive when LIMIT == HIGH.'),
            L('Время и силу смотри в измерениях обоих вариантов.', 'Уақыт пен күшті екі нұсқаның өлшемдерінен қара.', 'Look up the time and force in both variants’ measurements.'),
          ],
          reference: { ...ok({ limit: true }), explain: 'Скетч останавливает тягу по концевику, и груз встаёт на отметке с обоими редукторами. Редуктор A 12:36 поднял груз примерно за 6,7 с и даёт около 27,5 Н. Редуктор B 12:60 поднял его примерно за 9,6 с, зато даёт около 45,9 Н. Передача меняет силу на скорость. Для груза 2 кг, это 19,6 Н, я выберу B: у A мало запаса силы.' },
          wrong: bad({}, L('Нет остановки на отметке.', 'Белгіде тоқтау жоқ.', 'No stop at the mark.'), { explain: 'Скетч просто включает мотор на полную мощность, и лебёдка тянет груз вверх, пока он не дойдёт до самого верха, так получается быстрее всего.' }),
          skill: 'microcontrollers',
        }),
      ],
    },
  ],
}
