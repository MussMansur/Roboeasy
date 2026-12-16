/** A08 "Manipulators and kinematics" — the arm scene: a two-link arm (80 + 60 mm) on servos 9, 10 and a gripper on 11, cubes on a platform, a touch switch on pin 4. */

import { L, type L3, type ModuleSrc, answerIs, choice, explainCheck, lab, metric, numAnswer, numberQuiz, range, theory } from '../lib'

interface A {
  /** forward kinematics print (lesson 5) */
  fk?: { s1: number; s2: number; deg?: boolean }
  /** one target point */
  to?: [number, number] | 'scene'
  /** IK mistakes */
  noSecond?: boolean
  elbowDown?: boolean
  check?: boolean
  /** pick and place: cube x, goal x, transit height */
  pick?: { from: number; to: number; safe: number; steps?: number; grip?: number; touch?: boolean; downTo?: number; reject?: [number, number]; nocheck?: boolean }
}
const f1 = (v: number) => (Number.isInteger(v) ? `${v}.0` : `${v}`)
const arm = (o: A = {}): string => {
  if (o.fk) {
    const d = o.fk.deg
    return `#include <Servo.h>

Servo shoulder;
Servo elbow;
const float L1 = 80.0;   // mm
const float L2 = 60.0;   // mm

void setup() {
  Serial.begin(9600);
  shoulder.attach(9);
  elbow.attach(10);
  int s1 = ${o.fk.s1};
  int s2 = ${o.fk.s2};
  shoulder.write(s1);
  elbow.write(s2);
  float q1 = ${d ? 's1' : 'radians(s1)'};          // upper arm from the +x axis
  float q2 = ${d ? 's2 - 180' : 'radians(s2 - 180)'};    // elbow, relative to the upper arm
  float x = L1 * cos(q1) + L2 * cos(q1 + q2);
  float y = L1 * sin(q1) + L2 * sin(q1 + q2);
  Serial.print(x);
  Serial.print(" ");
  Serial.println(y);
}

void loop() {
}
`
  }
  const ikFn = `// elbow-up inverse kinematics: returns false if the point cannot be reached
bool moveTo(float x, float y) {
  float c = (x * x + y * y - L1 * L1 - L2 * L2) / (2 * L1 * L2);
${o.check ? `  if (c > 1 || c < -1) {
    return false;          // outside the ring 20…140 mm
  }
` : ''}  float q2 = ${o.elbowDown ? '' : '-'}atan2(sqrt(1 - c * c), c);
  float q1 = atan2(y, x)${o.noSecond ? '' : ' - atan2(L2 * sin(q2), L1 + L2 * cos(q2))'};
  shoulder.write(round(degrees(q1)));
  elbow.write(round(degrees(q2)) + 180);
  return true;
}
`
  const head = `#include <Servo.h>

Servo shoulder;
Servo elbow;
Servo grip;
const float L1 = 80.0;   // mm
const float L2 = 60.0;   // mm
`
  if (o.to) {
    return `${head}
${ikFn}
void setup() {
  Serial.begin(9600);
  shoulder.attach(9);
  elbow.attach(10);
  if (!moveTo(${o.to === 'scene' ? 'TX, TY' : `${f1(o.to[0])}, ${f1(o.to[1])}`})) {   // ${o.to === 'scene' ? 'the target from the lesson' : 'the target'}
    Serial.println("unreachable");
  }
}

void loop() {
}
`
  }
  const p = o.pick ?? { from: 120, to: 60, safe: -30 }
  const steps = p.steps ?? 50
  return `${head}const float FROM = CUBE;     // cube x from the lesson, mm
const float TO = GOAL;       // goal x from the lesson, mm
const float TOP = -30.0;    // cube top height, mm
const float SAFE = ${f1(p.safe)};    // transit height, mm
const int STEPS = ${steps};       // steps per move (20 ms each)
const int GRIP = ${p.grip ?? 80};       // gripper angle when closed
float a1 = 90;               // current servo angles
float a2 = 90;

// elbow-up inverse kinematics into servo angles; false if out of reach
bool solve(float x, float y, float &s1, float &s2) {
  float c = (x * x + y * y - L1 * L1 - L2 * L2) / (2 * L1 * L2);
${p.nocheck ? '' : `  if (c > 1 || c < -1) {
    return false;          // outside the ring of reach
  }
`}  float q2 = -atan2(sqrt(1 - c * c), c);
  float q1 = atan2(y, x) - atan2(L2 * sin(q2), L1 + L2 * cos(q2));
  s1 = degrees(q1);
  s2 = degrees(q2) + 180;
  return true;
}

// turn both servos together, in small steps, to the pose for (x, y)
bool jointTo(float x, float y) {
  float s1;
  float s2;
  if (!solve(x, y, s1, s2)) {
    Serial.println("unreachable");
    return false;
  }
  for (int i = 1; i <= STEPS; i++) {
    shoulder.write(round(a1 + (s1 - a1) * i / STEPS));
    elbow.write(round(a2 + (s2 - a2) * i / STEPS));
    delay(20);
  }
  a1 = s1;
  a2 = s2;
  return true;
}
${p.touch ? `
// go down 1 mm at a time until the touch switch closes
void lower(float x) {
  float y = SAFE;
  float s1;
  float s2;
  while (digitalRead(TOUCH) == LOW && y > -60) {
    y = y - 1;
    if (solve(x, y, s1, s2)) {
      shoulder.write(round(s1));
      elbow.write(round(s2));
      a1 = s1;
      a2 = s2;
    }
    delay(20);
  }
}
` : ''}
void setup() {
  Serial.begin(9600);
  pinMode(TOUCH, INPUT);
  shoulder.attach(9);
  elbow.attach(10);
  grip.attach(11);
  grip.write(0);
${p.reject ? `  jointTo(${f1(p.reject[0])}, ${f1(p.reject[1])});
` : ''}  jointTo(FROM, SAFE);
${p.touch ? '  lower(FROM);\n' : `  jointTo(FROM, ${p.downTo !== undefined ? f1(p.downTo) : 'TOP'});\n`}  grip.write(GRIP);
  delay(300);
  jointTo(FROM, SAFE);
  jointTo(TO, SAFE);
${p.touch ? '  lower(TO);\n' : `  jointTo(TO, ${p.downTo !== undefined ? f1(p.downTo) : 'TOP'});\n`}  grip.write(0);
  delay(300);
  jointTo(TO, SAFE);
}

void loop() {
}
`
}

const armS = (extra: Record<string, unknown> = {}) => ({ kind: 'arm', ...extra })
const prog = (o: A) => ({ lang: 'arduino' as const, start: arm(o) })
const ok = (o: A, more: Record<string, unknown> = {}) => ({ config: { program: arm(o) }, ...more })
const bad = (o: A, why: L3, more: Record<string, unknown> = {}) => ({ config: { program: arm(o) }, why, ...more })
const placedOk = metric('placed', { eq: true, fail: L('Кубик не стоит на цели.', 'Текше мақсатта тұрған жоқ.', 'The cube is not standing on the goal.') })
const noBase = metric('throughBase', { eq: false, fail: L('Захват или кубик прошёл сквозь основание.', 'Қармауыш немесе текше негізден өтіп кетті.', 'The gripper or the cube passed through the base.') })
const PICK = { from: 120, to: 60, safe: 20 }

const BENCH = L(
  '**Стенд.** Рука из двух звеньев в вертикальной плоскости: плечо **L1 = 80 мм**, предплечье **L2 = 60 мм**. Ось плеча — точка (0, 0) на стойке; столик-основание с кубиками — на высоте −50 мм. Углы: q1 — плечо от оси x, q2 — локоть относительно плеча:\n\nx = L1·cos q1 + L2·cos(q1 + q2), y = L1·sin q1 + L2·sin(q1 + q2).\n\nСерво плеча на пине 9 (q1 = угол серво), локтя на пине 10 (q2 = угол − 180), захват на пине 11 (от 60 — закрыт). Серво принимают целые градусы 0…180 и поворачиваются со скоростью 240 °/с. Концевик касания — пин 4 (`TOUCH`).\n\nКонтрольный опыт: в идеальной модели без упоров радиус досягаемости от 20 до 140 мм — проверь 10, 100 и 150 мм, затем введи упор локтя.',
  '**Стенд.** Вертикаль жазықтықтағы екі буынды қол: иық **L1 = 80 мм**, білек **L2 = 60 мм**. Иық осі — тіректегі (0, 0) нүкте; текшелер тұрған үстел-негіз −50 мм биіктікте. Бұрыштар: q1 — иықтың x осінен бұрышы, q2 — шынтақтың иыққа қатысты бұрышы:\n\nx = L1·cos q1 + L2·cos(q1 + q2), y = L1·sin q1 + L2·sin(q1 + q2).\n\nИық сервосы 9-пинде (q1 = серво бұрышы), шынтақ 10-пинде (q2 = бұрыш − 180), қармауыш 11-пинде (60-тан — жабық). Сервolar 0…180 бүтін градустарды қабылдап, 240 °/с жылдамдықпен бұрылады. Жанасу ажыратқышы — 4-пин (`TOUCH`).\n\nБақылау тәжірибесі: тірексіз идеал модельде жету радиусы 20-дан 140 мм-ге дейін — 10, 100 және 150 мм-ді тексер, содан кейін шынтақ тірегін енгіз.',
  '**The bench.** A two-link arm in a vertical plane: the upper arm **L1 = 80 mm**, the forearm **L2 = 60 mm**. The shoulder axis is the point (0, 0) on a post; the platform with the cubes is at a height of −50 mm. Angles: q1 — the upper arm from the x axis, q2 — the elbow relative to the upper arm:\n\nx = L1·cos q1 + L2·cos(q1 + q2), y = L1·sin q1 + L2·sin(q1 + q2).\n\nThe shoulder servo is on pin 9 (q1 = servo angle), the elbow on pin 10 (q2 = angle − 180), the gripper on pin 11 (from 60 — closed). Servos take whole degrees 0…180 and turn at 240 °/s. The touch switch is pin 4 (`TOUCH`).\n\nThe control experiment: in the ideal model without stops the reach radius is 20 to 140 mm — check 10, 100 and 150 mm, then add the elbow stop.',
)

export const A08: ModuleSrc = {
  code: 'A08',
  family: 'arduino',
  track: 'ard-lab-a08',
  icon: 'HandGrab',
  color: 'var(--blk-motion)',
  title: L('Манипуляторы и кинематика', 'Манипуляторлар және кинематика', 'Manipulators and kinematics'),
  description: L(
    'Рука из двух звеньев на сервоприводах: ось и ноль серво, механические пределы, плечо рычага, координаты конца звена, обратная задача, область досягаемости, выбор положения локтя, траектория без столкновений, захват и концевой выключатель.',
    'Сервожетектердегі екі буынды қол: серво осі мен нөлі, механикалық шектер, рычаг иіні, буын ұшының координаталары, кері есеп, жету аймағы, шынтақ күйін таңдау, соқтығыссыз траектория, қармау және шеткі ажыратқыш.',
    'A two-link arm on servos: the servo axis and zero, mechanical limits, the lever arm, link-end coordinates, the inverse problem, the reachable area, choosing the elbow position, a collision-free path, gripping and a limit switch.',
  ),
  prerequisites: [],
  after: ['ard-lab-a04'],
  route: L('Arduino', 'Arduino', 'Arduino'),
  units: [L('Наблюдаем и строим модель', 'Бақылаймыз және модель құрамыз', 'Observe and model'), L('Собираем и программируем', 'Жинаймыз және бағдарламалаймыз', 'Build and program'), L('Испытываем и защищаем проект', 'Сынаймыз және жобаны қорғаймыз', 'Test and defend the project')],
  sim: 'arm: два звена 80 и 60 мм в вертикальной плоскости, x = L1·cos q1 + L2·cos(q1+q2), y = L1·sin q1 + L2·sin(q1+q2); серво 9 (q1 = угол + trim), 10 (q2 = угол − 180, упор локтя q2 ≥ −150° — дальше давит в упор), 11 — захват (≥ 60 закрыт); серво целые градусы, 240 °/с; кубики 20 мм на столике −50 мм, взятие при закрытии в 8 мм от верха, раздавлен при ≥ 110, соскальзывает при < 70 и > 250 мм/с или при > 500 мм/с; проход захвата/кубика ниже столика больше 2,5 мм или звена через стойку — «сквозь основание»; кончик, вдавленный в верх кубика, сбивает его; концевик касания на пине 4; режимы без программы: ручки серво и момент плеча m·g·x',
  project: { pass: 'Кубик перенесён на цель на обоих вариантах столика без прохода сквозь основание, недостижимая точка отклонена с сообщением; в защите — почему отклонена и как найдена высота', catch: 'Перенос без подъёма проводит кубик сквозь основание; без проверки досягаемости рука уходит в недопустимую позу; при другой высоте столика спуск на фиксированную высоту сбивает кубик' },
  lessons: [
    // 1
    {
      title: L('Ось сервопривода', 'Сервожетек осі', 'The servo axis'),
      goal: L('Повернуть вытянутую руку на угол, при котором её конец попадает в метку.', 'Ұшы белгіге тиетіндей созылған қолды бұрышқа бұру.', 'Turn the straight arm to the angle at which its end hits the mark.'),
      summary: L('Серво поворачивает звено вокруг своей оси: конец звена движется по окружности. При вытянутом локте рука — один отрезок 140 мм, и его конец в точке (140·cos q1, 140·sin q1).', 'Серво буынды өз осінің айналасында бұрады: буын ұшы шеңбер бойымен қозғалады. Шынтақ созылғанда қол — 140 мм бір кесінді, оның ұшы (140·cos q1, 140·sin q1) нүктесінде.', 'A servo turns a link around its axis: the link end moves along a circle. With the elbow straight the arm is one 140 mm segment, and its end is at (140·cos q1, 140·sin q1).'),
      minutes: 10,
      practice: 15,
      skills: ['mechanisms'],
      steps: [
        theory('bench', L('Стенд', 'Стенд', 'The bench'), BENCH),
        lab({
          id: 'axis',
          title: L('В метку', 'Белгіге', 'Into the mark'),
          task: L('Локоть выпрямлен. Поверни плечо так, чтобы конец руки попал в метку (70; 121) с точностью 3 мм.', 'Шынтақ түзу. Қол ұшы белгіге (70; 121) 3 мм дәлдікпен тиетіндей иықты бұр.', 'The elbow is straight. Turn the shoulder so the arm end hits the mark (70; 121) within 3 mm.'),
          scene: armS({ mode: 'servo', s2: 180, target: [70, 121.2] }),
          controls: [range('s1', L('Серво плеча', 'Иық сервосы', 'Shoulder servo'), 0, 180, 1, 'deg')],
          start: { s1: 30 },
          predict: { label: L('Где окажется конец руки при 30°, x?', '30°-та қол ұшы қайда болады, x?', 'Where will the arm end be at 30°, x?'), unit: 'mm', compare: 'tipX' },
          checks: [metric('tipErr', { max: 3, fail: L('Конец руки не в метке.', 'Қол ұшы белгіде емес.', 'The arm end is not in the mark.') })],
          hints: [
            L('Метка на радиусе 140 мм.', 'Белгі 140 мм радиуста.', 'The mark is at a radius of 140 mm.'),
            L('Угол метки: atan2(121, 70).', 'Белгі бұрышы: atan2(121, 70).', 'The mark’s angle: atan2(121, 70).'),
            L('60°.', '60°.', '60°.'),
          ],
          reference: { config: { s1: 60 } },
          wrong: { config: { s1: 30 }, why: L('Не тот угол.', 'Бұрыш дұрыс емес.', 'The wrong angle.') },
          skill: 'mechanisms',
        }),
        numberQuiz('x45', L('Вытянутая рука 140 мм повёрнута на 45°. Какая координата x конца?', '140 мм созылған қол 45°-қа бұрылған. Ұшының x координатасы қандай?', 'The straight 140 mm arm is turned to 45°. What is the end’s x?'), 99, 1, L('мм', 'мм', 'mm'), L('140 · cos 45° ≈ 99 мм.', '140 · cos 45° ≈ 99 мм.', '140 · cos 45° ≈ 99 mm.'), 'mechanisms'),
      ],
    },
    // 2
    {
      title: L('Нулевое положение', 'Нөлдік күй', 'The zero position'),
      goal: L('Найти ошибку установки качалки серво и скомпенсировать её поправкой.', 'Серво тербелгішін орнату қатесін тауып, оны түзетумен өтеу.', 'Find the servo horn mounting error and compensate it with a correction.'),
      summary: L('Качалку надевают на шлицы серво с шагом в несколько градусов, поэтому угол 90 почти никогда не даёт ровно «вверх». Ошибку нуля находят опытом и прибавляют поправку ко всем командам — один раз, в одном месте.', 'Тербелгішті серво шлицтеріне бірнеше градус қадаммен кигізеді, сондықтан 90 бұрышы ешқашан дерлік дәл «жоғары» бермейді. Нөл қатесін тәжірибемен тауып, барлық командаларға түзетуді қосады — бір рет, бір жерде.', 'A horn goes onto the servo splines in steps of several degrees, so the angle 90 almost never gives exactly “up”. The zero error is found by experiment and a correction is added to every command — once, in one place.'),
      minutes: 10,
      practice: 15,
      skills: ['mechanisms', 'calibration'],
      steps: [
        lab({
          id: 'zero',
          title: L('Ровно вверх', 'Дәл жоғары', 'Straight up'),
          task: L('Команда плеча 90°, локоть прямой — рука должна смотреть ровно вверх, но наклонена. Подбери поправку, чтобы конец руки был в точке (0; 140) с точностью 3 мм, и запиши ошибку установки качалки.', 'Иық командасы 90°, шынтақ түзу — қол дәл жоғары қарауы керек, бірақ еңкейген. Қол ұшы (0; 140) нүктесінде 3 мм дәлдікпен болатындай түзетуді таңда және тербелгішті орнату қатесін жаз.', 'The shoulder command is 90°, the elbow straight — the arm should point straight up but leans. Choose a correction so the end is at (0; 140) within 3 mm and write the horn mounting error.'),
          scene: armS({ mode: 'servo', s2: 180, trim: 8, target: [0, 140] }),
          controls: [range('cal', L('Поправка', 'Түзету', 'Correction'), -15, 15, 1, 'deg')],
          start: { cal: 0 },
          answers: [numAnswer('trim', L('Ошибка установки качалки', 'Тербелгішті орнату қатесі', 'Horn mounting error'), 'deg')],
          predict: { label: L('Какой x у конца руки без поправки?', 'Түзетусіз қол ұшының x-і қандай?', 'What is the end’s x without a correction?'), unit: 'mm', compare: 'tipX' },
          checks: [metric('tipErr', { max: 3 }), answerIs('trim', 'trim', { tol: 1 })],
          hints: [
            L('Конец ушёл влево — рука повернулась больше, чем на 90°.', 'Ұшы солға кетті — қол 90°-тан көп бұрылды.', 'The end went left — the arm turned more than 90°.'),
            L('x ≈ −19,5 мм: asin(19,5 / 140) ≈ 8°.', 'x ≈ −19,5 мм: asin(19,5 / 140) ≈ 8°.', 'x ≈ −19.5 mm: asin(19.5 / 140) ≈ 8°.'),
            L('Поправка −8, ошибка установки +8°.', 'Түзету −8, орнату қатесі +8°.', 'Correction −8, mounting error +8°.'),
          ],
          reference: { config: { cal: -8 }, answers: { trim: 8 } },
          wrong: { config: { cal: 0 }, answers: { trim: 0 }, why: L('Ошибка нуля не учтена.', 'Нөл қатесі ескерілмеген.', 'The zero error is not accounted for.') },
          wrongs: [{ config: { cal: 8 }, answers: { trim: 8 }, why: L('Поправка не в ту сторону.', 'Түзету басқа жаққа.', 'The correction goes the wrong way.') }],
          skill: 'calibration',
        }),
        choice('where', L('Где в скетче лучше хранить поправку нуля?', 'Нөл түзетуін скетчте қай жерде сақтаған дұрыс?', 'Where in a sketch is the zero correction best kept?'), [
          L('В одной константе, которую прибавляет функция записи угла', 'Бұрыш жазу функциясы қосатын бір константада', 'In one constant added by the function that writes the angle'),
          L('В каждой строке write() своим числом', 'Әр write() жолында өз санымен', 'In every write() line as its own number'),
          L('Нигде, переставить качалку', 'Еш жерде, тербелгішті қайта қою', 'Nowhere, re-mount the horn'),
        ], 0, L('Одна константа — одна правка при замене серво.', 'Бір константа — серво ауыстырғанда бір түзету.', 'One constant — one fix when the servo is replaced.'), 'calibration'),
        numberQuiz('asin', L('Вытянутая рука 140 мм, конец ушёл на 24 мм вбок от вертикали. На сколько градусов ошибка нуля?', '140 мм созылған қол, ұшы тігінен 24 мм бүйірге кетті. Нөл қатесі неше градус?', 'The straight 140 mm arm’s end is 24 mm off the vertical. How many degrees is the zero error?'), 9.9, 0.3, L('°', '°', '°'), L('asin(24 / 140) ≈ 9,9°.', 'asin(24 / 140) ≈ 9,9°.', 'asin(24 / 140) ≈ 9.9°.'), 'calibration'),
      ],
    },
    // 3
    {
      title: L('Механические пределы', 'Механикалық шектер', 'Mechanical limits'),
      goal: L('Сложить руку как можно сильнее, не прижимая локоть к упору, и найти наименьший радиус.', 'Шынтақты тірекке баспай, қолды барынша бүгу және ең кіші радиусты табу.', 'Fold the arm as much as possible without pressing the elbow into its stop, and find the smallest radius.'),
      summary: L('Локоть упирается в корпус на q2 = −150° (угол серво 30). Команда меньше 30 не двигает локоть, а давит в упор: серво греется и шумит. Упор задаёт наименьший радиус: √(L1² + L2² + 2·L1·L2·cos 150°) ≈ 41 мм.', 'Шынтақ корпусқа q2 = −150°-та (серво бұрышы 30) тіреледі. 30-дан кіші команда шынтақты қозғамайды, тірекке басады: серво қызады және шуылдайды. Тірек ең кіші радиусты береді: √(L1² + L2² + 2·L1·L2·cos 150°) ≈ 41 мм.', 'The elbow hits the body at q2 = −150° (servo angle 30). A command below 30 does not move the elbow but presses it into the stop: the servo heats up and buzzes. The stop sets the smallest radius: √(L1² + L2² + 2·L1·L2·cos 150°) ≈ 41 mm.'),
      minutes: 10,
      practice: 15,
      skills: ['mechanisms'],
      steps: [
        lab({
          id: 'stop',
          title: L('Упор локтя', 'Шынтақ тірегі', 'The elbow stop'),
          task: L('Плечо вертикально. Сложи локоть так, чтобы радиус был не больше 43 мм, но серво не давило в упор. Запиши наименьший радиус.', 'Иық тік. Радиус 43 мм-ден аспайтындай, бірақ серво тірекке баспайтындай шынтақты бүк. Ең кіші радиусты жаз.', 'The shoulder is vertical. Fold the elbow so the radius is at most 43 mm but the servo does not press into the stop. Write the smallest radius.'),
          scene: armS({ mode: 'servo' }),
          controls: [range('s2', L('Серво локтя', 'Шынтақ сервосы', 'Elbow servo'), 0, 180, 1, 'deg')],
          start: { s2: 10 },
          answers: [numAnswer('rmin', L('Наименьший радиус', 'Ең кіші радиус', 'Smallest radius'), 'mm')],
          predict: { label: L('На сколько градусов серво давит в упор при команде 10?', '10 командасында серво тірекке неше градусқа басады?', 'By how many degrees does the servo press into the stop at a command of 10?'), unit: 'deg', compare: 'strain' },
          checks: [metric('strain', { eq: 0, fail: L('Серво давит в упор.', 'Серво тірекке басады.', 'The servo presses into the stop.') }), metric('tipR', { max: 43 }), answerIs('rmin', 'rMin', { tol: 1.5 })],
          hints: [
            L('Упор — угол серво 30.', 'Тірек — серво бұрышы 30.', 'The stop is servo angle 30.'),
            L('Радиус смотри в измерениях.', 'Радиусты өлшемдерден қара.', 'Look up the radius in the measurements.'),
            L('Около 41 мм.', 'Шамамен 41 мм.', 'About 41 mm.'),
          ],
          reference: { config: { s2: 30 }, answers: { rmin: 41.1 } },
          wrong: { config: { s2: 10 }, answers: { rmin: 41.1 }, why: L('Серво давит в упор.', 'Серво тірекке басады.', 'The servo presses into the stop.') },
          wrongs: [{ config: { s2: 30 }, answers: { rmin: 20 }, why: L('20 мм — радиус без упора.', '20 мм — тірексіз радиус.', '20 mm is the radius without the stop.') }],
          skill: 'mechanisms',
        }),
        numberQuiz('rmax', L('Каков наибольший радиус досягаемости руки 80 + 60 мм?', '80 + 60 мм қолдың ең үлкен жету радиусы қандай?', 'What is the largest reach of an 80 + 60 mm arm?'), 140, 0, L('мм', 'мм', 'mm'), L('Рука вытянута: 80 + 60 = 140.', 'Қол созылған: 80 + 60 = 140.', 'The arm is straight: 80 + 60 = 140.'), 'mechanisms'),
        choice('strain-why', L('Почему нельзя оставлять серво прижатым к упору?', 'Неге сервоны тірекке басылған күйде қалдыруға болмайды?', 'Why must a servo not be left pressed into a stop?'), [
          L('Мотор серво тянет ток остановки и перегревается', 'Серво моторы тоқтау тогын тартып, қызып кетеді', 'The servo motor draws stall current and overheats'),
          L('Серво забывает угол', 'Серво бұрышты ұмытады', 'The servo forgets the angle'),
          L('Ничего страшного', 'Ештеңе болмайды', 'Nothing bad happens'),
        ], 0, L('Ограничивай команды в программе, а не упором.', 'Командаларды тірекпен емес, бағдарламада шекте.', 'Limit commands in the program, not with the stop.'), 'electricity'),
      ],
    },
    // 4
    {
      title: L('Плечо рычага', 'Рычаг иіні', 'The lever arm'),
      goal: L('Найти, на каком наибольшем вылете плечевое серво ещё держит кубик 0,2 кг.', 'Иық сервосы 0,2 кг текшені әлі ұстайтын ең үлкен шығуды табу.', 'Find the largest reach at which the shoulder servo still holds a 0.2 kg cube.'),
      summary: L('Груз тянет вниз с силой m·g, а поворачивает плечо момент m·g·x, где x — горизонтальное расстояние от оси до груза. Серво даёт не больше 0,25 Н·м: чем дальше вынесен кубик, тем ближе предел.', 'Жүк m·g күшімен төмен тартады, ал иықты m·g·x моменті бұрады, мұнда x — осьтен жүкке дейінгі көлденең қашықтық. Серво 0,25 Н·м-ден аспайды: текше неғұрлым алыс шығарылса, шек соғұрлым жақын.', 'A load pulls down with force m·g, and the shoulder is turned by the torque m·g·x, where x is the horizontal distance from the axis to the load. The servo gives at most 0.25 N·m: the further the cube is held out, the closer the limit.'),
      minutes: 10,
      practice: 15,
      skills: ['mechanisms'],
      steps: [
        lab({
          id: 'lever',
          title: L('Вылет с грузом', 'Жүкпен шығу', 'Reach with a load'),
          task: L('Рука держит кубик 0,2 кг на высоте оси. Вынеси его как можно дальше (не ближе 120 мм), чтобы серво ещё держало, и запиши предельный вылет.', 'Қол 0,2 кг текшені ось биіктігінде ұстайды. Серво әлі ұстайтындай оны барынша алысқа шығар (120 мм-ден жақын емес) және шекті шығуды жаз.', 'The arm holds a 0.2 kg cube at the axis height. Hold it out as far as possible (no closer than 120 mm) so the servo still holds, and write the limit reach.'),
          scene: armS({ mode: 'torque', mass: 0.2, torque: 0.25 }),
          controls: [range('x', L('Вылет', 'Шығу', 'Reach'), 40, 140, 1, 'mm')],
          start: { x: 60 },
          answers: [numAnswer('xmax', L('Предельный вылет', 'Шекті шығу', 'Limit reach'), 'mm')],
          predict: { label: L('Какой момент нужен при вылете 60 мм?', '60 мм шығуда қандай момент керек?', 'What torque is needed at a 60 mm reach?'), unit: 'Nm', compare: 'need' },
          checks: [metric('holds', { eq: true, fail: L('Серво не держит груз.', 'Серво жүкті ұстамайды.', 'The servo does not hold the load.') }), metric('tipX', { min: 118 }), answerIs('xmax', 'xMax', { tol: 2 })],
          hints: [
            L('m·g = 0,2 · 9,81 ≈ 1,96 Н.', 'm·g = 0,2 · 9,81 ≈ 1,96 Н.', 'm·g = 0.2 · 9.81 ≈ 1.96 N.'),
            L('x = 0,25 / 1,96 м.', 'x = 0,25 / 1,96 м.', 'x = 0.25 / 1.96 m.'),
            L('Около 127 мм; поставь 125.', 'Шамамен 127 мм; 125 қой.', 'About 127 mm; set 125.'),
          ],
          reference: { config: { x: 125 }, answers: { xmax: 127.4 } },
          wrong: { config: { x: 135 }, answers: { xmax: 135 }, why: L('На 135 мм серво не держит.', '135 мм-де серво ұстамайды.', 'At 135 mm the servo does not hold.') },
          skill: 'mechanisms',
        }),
        numberQuiz('tq', L('Кубик 0,1 кг на вылете 100 мм. Какой нужен момент, Н·м?', '0,1 кг текше 100 мм шығуда. Қандай момент керек, Н·м?', 'A 0.1 kg cube at a 100 mm reach. What torque is needed, N·m?'), 0.098, 0.002, L('Н·м', 'Н·м', 'N·m'), L('0,1 · 9,81 · 0,1 ≈ 0,098.', '0,1 · 9,81 · 0,1 ≈ 0,098.', '0.1 · 9.81 · 0.1 ≈ 0.098.'), 'mechanisms'),
        choice('up', L('Где груз нагружает плечо сильнее всего?', 'Жүк иықты қай жерде ең көп жүктейді?', 'Where does the load stress the shoulder most?'), [
          L('На горизонтали, на полном вылете', 'Көлденеңде, толық шығуда', 'Horizontally, at full reach'),
          L('Прямо над осью', 'Тура осьтің үстінде', 'Straight above the axis'),
          L('Везде одинаково', 'Барлық жерде бірдей', 'The same everywhere'),
        ], 0, L('Над осью плечо рычага равно нулю.', 'Ось үстінде рычаг иіні нөлге тең.', 'Above the axis the lever arm is zero.'), 'mechanisms'),
      ],
    },
    // 5
    {
      title: L('Координаты конца звена', 'Буын ұшының координаталары', 'Link-end coordinates'),
      goal: L('Посчитать в скетче координаты конца руки по углам серво и вывести их.', 'Скетчте серво бұрыштары бойынша қол ұшының координаталарын есептеп, шығару.', 'Compute the arm end coordinates from the servo angles in a sketch and print them.'),
      summary: L('Прямая задача кинематики: по углам найти точку. cos и sin в Arduino принимают радианы: radians(40) ≈ 0,698. Если подать градусы, cos(40) считает 40 радиан — получится случайная точка.', 'Кинематиканың тура есебі: бұрыштар бойынша нүктені табу. Arduino-дағы cos және sin радиан қабылдайды: radians(40) ≈ 0,698. Градус берсе, cos(40) 40 радианды есептейді — кездейсоқ нүкте шығады.', 'The forward kinematics problem: find the point from the angles. cos and sin in Arduino take radians: radians(40) ≈ 0.698. Give them degrees and cos(40) computes 40 radians — a random point comes out.'),
      minutes: 11,
      practice: 15,
      skills: ['mechanisms', 'microcontrollers'],
      steps: [
        lab({
          id: 'fk',
          title: L('Где конец руки', 'Қол ұшы қайда', 'Where the arm end is'),
          task: L('Скетч ставит серво на 40° и 130° и печатает x y конца руки, но числа не совпадают с картинкой. Исправь расчёт, чтобы ошибка была не больше 1,5 мм.', 'Скетч сервоны 40° және 130°-қа қойып, қол ұшының x y-ін басады, бірақ сандар суретпен сәйкес келмейді. Қате 1,5 мм-ден аспайтындай есептеуді түзет.', 'The sketch sets the servos to 40° and 130° and prints the arm end’s x y, but the numbers do not match the picture. Fix the computation so the error is within 1.5 mm.'),
          scene: armS({ duration: 2 }),
          program: prog({ fk: { s1: 40, s2: 130, deg: true } }),
          predict: { label: L('Какой x на самом деле у конца руки?', 'Қол ұшының нақты x-і қандай?', 'What is the arm end’s actual x?'), unit: 'mm', compare: 'tipX' },
          checks: [metric('printErr', { max: 1.5, fail: L('Напечатанная точка не совпадает с концом руки.', 'Басылған нүкте қол ұшымен сәйкес емес.', 'The printed point does not match the arm end.') })],
          hints: [
            L('cos() ждёт радианы.', 'cos() радиан күтеді.', 'cos() expects radians.'),
            L('Переведи углы функцией radians().', 'Бұрыштарды radians() функциясымен аудар.', 'Convert the angles with radians().'),
            L('float q1 = radians(s1); float q2 = radians(s2 - 180);', 'float q1 = radians(s1); float q2 = radians(s2 - 180);', 'float q1 = radians(s1); float q2 = radians(s2 - 180);'),
          ],
          reference: ok({ fk: { s1: 40, s2: 130 } }),
          wrong: bad({ fk: { s1: 40, s2: 130, deg: true } }, L('Градусы вместо радиан.', 'Радиан орнына градус.', 'Degrees instead of radians.')),
          skill: 'mechanisms',
        }),
        numberQuiz('fk-q', L('q1 = 90°, q2 = −90°. Где конец руки 80 + 60 мм: x?', 'q1 = 90°, q2 = −90°. 80 + 60 мм қолдың ұшы қайда: x?', 'q1 = 90°, q2 = −90°. Where is the end of an 80 + 60 mm arm: x?'), 60, 0.5, L('мм', 'мм', 'mm'), L('Плечо вверх (0; 80), предплечье вправо: x = 60, y = 80.', 'Иық жоғары (0; 80), білек оңға: x = 60, y = 80.', 'The upper arm up (0; 80), the forearm right: x = 60, y = 80.'), 'mechanisms'),
        choice('sum', L('Почему у второго звена угол q1 + q2, а не q2?', 'Неге екінші буында бұрыш q2 емес, q1 + q2?', 'Why is the second link’s angle q1 + q2 and not q2?'), [
          L('q2 отсчитывается от плеча, а не от оси x', 'q2 иықтан саналады, x осінен емес', 'q2 is measured from the upper arm, not from the x axis'),
          L('Так короче', 'Солай қысқа', 'It is shorter'),
          L('Это ошибка в формуле', 'Бұл формуладағы қате', 'It is a mistake in the formula'),
        ], 0, L('Относительный угол локтя складывается с углом плеча.', 'Шынтақтың салыстырмалы бұрышы иық бұрышына қосылады.', 'The elbow’s relative angle adds to the shoulder angle.'), 'mechanisms'),
      ],
    },
    // 6
    {
      title: L('Два звена', 'Екі буын', 'Two links'),
      goal: L('Решить обратную задачу: найти углы серво для точки (100; −30).', 'Кері есепті шешу: (100; −30) нүктесі үшін серво бұрыштарын табу.', 'Solve the inverse problem: find the servo angles for the point (100; −30).'),
      summary: L('Обратная задача: по точке найти углы. Сначала локоть: cos q2 = (x² + y² − L1² − L2²) / (2·L1·L2). Потом плечо: q1 = atan2(y, x) − atan2(L2·sin q2, L1 + L2·cos q2). Вторая часть q1 учитывает, что предплечье отклоняет конец от направления плеча.', 'Кері есеп: нүкте бойынша бұрыштарды табу. Алдымен шынтақ: cos q2 = (x² + y² − L1² − L2²) / (2·L1·L2). Содан кейін иық: q1 = atan2(y, x) − atan2(L2·sin q2, L1 + L2·cos q2). q1-дің екінші бөлігі білек ұшты иық бағытынан ауытқытатынын ескереді.', 'The inverse problem: find the angles from a point. First the elbow: cos q2 = (x² + y² − L1² − L2²) / (2·L1·L2). Then the shoulder: q1 = atan2(y, x) − atan2(L2·sin q2, L1 + L2·cos q2). The second part of q1 accounts for the forearm turning the end away from the upper arm’s direction.'),
      minutes: 12,
      practice: 16,
      skills: ['mechanisms', 'microcontrollers'],
      steps: [
        lab({
          id: 'ik',
          title: L('В точку', 'Нүктеге', 'To the point'),
          task: L('Функция moveTo() должна привести конец руки в (100; −30), но промахивается на 20 мм. Исправь формулу плеча, чтобы ошибка была не больше 3 мм.', 'moveTo() функциясы қол ұшын (100; −30)-ға жеткізуі керек, бірақ 20 мм-ге қателеседі. Қате 3 мм-ден аспайтындай иық формуласын түзет.', 'moveTo() should bring the arm end to (100; −30) but misses by 20 mm. Fix the shoulder formula so the error is within 3 mm.'),
          scene: armS({ duration: 2, target: [100, -30] }),
          program: prog({ to: [100, -30], noSecond: true }),
          predict: { label: L('На сколько мм промахнётся рука?', 'Қол неше мм-ге қателеседі?', 'By how many mm will the arm miss?'), unit: 'mm', compare: 'tipErr' },
          checks: [metric('tipErr', { max: 3, fail: L('Конец руки не в точке.', 'Қол ұшы нүктеде емес.', 'The arm end is not at the point.') })],
          hints: [
            L('q1 = atan2(y, x) направляет в точку плечо, а не конец руки.', 'q1 = atan2(y, x) нүктеге қол ұшын емес, иықты бағыттайды.', 'q1 = atan2(y, x) points the upper arm at the point, not the arm end.'),
            L('Вычти угол, на который предплечье отклоняет конец.', 'Білек ұшты ауытқытатын бұрышты шегер.', 'Subtract the angle by which the forearm turns the end away.'),
            L('float q1 = atan2(y, x) - atan2(L2 * sin(q2), L1 + L2 * cos(q2));', 'float q1 = atan2(y, x) - atan2(L2 * sin(q2), L1 + L2 * cos(q2));', 'float q1 = atan2(y, x) - atan2(L2 * sin(q2), L1 + L2 * cos(q2));'),
          ],
          reference: ok({ to: [100, -30] }),
          wrong: bad({ to: [100, -30], noSecond: true }, L('Не учтён изгиб локтя.', 'Шынтақ иілісі ескерілмеген.', 'The elbow bend is not accounted for.')),
          skill: 'mechanisms',
        }),
        numberQuiz('c', L('Точка на расстоянии 100 мм от оси. Чему равен cos q2 для звеньев 80 и 60?', 'Нүкте осьтен 100 мм қашықтықта. 80 және 60 буындары үшін cos q2 неге тең?', 'The point is 100 mm from the axis. What is cos q2 for 80 and 60 mm links?'), 0, 0.01, undefined, L('(10000 − 6400 − 3600) / 9600 = 0: локоть под прямым углом.', '(10000 − 6400 − 3600) / 9600 = 0: шынтақ тік бұрышта.', '(10000 − 6400 − 3600) / 9600 = 0: the elbow is at a right angle.'), 'mechanisms'),
        choice('round', L('Почему рука промахивается на 1–2 мм даже с верной формулой?', 'Неге дұрыс формуламен де қол 1–2 мм-ге қателеседі?', 'Why does the arm miss by 1–2 mm even with the right formula?'), [
          L('Серво принимает только целые градусы', 'Серво тек бүтін градустарды қабылдайды', 'The servo takes only whole degrees'),
          L('Формула приближённая', 'Формула жуық', 'The formula is approximate'),
          L('Звенья гнутся', 'Буындар иіледі', 'The links bend'),
        ], 0, L('1° на 140 мм — около 2,4 мм.', '140 мм-де 1° — шамамен 2,4 мм.', '1° at 140 mm is about 2.4 mm.'), 'mechanisms'),
      ],
    },
    // 7
    {
      title: L('Область досягаемости', 'Жету аймағы', 'The reachable area'),
      goal: L('Отклонять цели вне кольца досягаемости, проверив 10, 100 и 150 мм в идеальной модели.', 'Идеал модельде 10, 100 және 150 мм-ді тексеріп, жету сақинасынан тыс мақсаттарды қабылдамау.', 'Reject targets outside the ring of reach, checking 10, 100 and 150 mm in the ideal model.'),
      summary: L('Рука достаёт только точки кольца от |L1 − L2| = 20 до L1 + L2 = 140 мм. Вне кольца |cos q2| > 1, sqrt(1 − c²) даёт NaN, и серво получает мусор. Перед движением проверяют c и честно отвечают «unreachable».', 'Қол тек |L1 − L2| = 20-дан L1 + L2 = 140 мм-ге дейінгі сақина нүктелеріне жетеді. Сақинадан тыс |cos q2| > 1, sqrt(1 − c²) NaN береді, және серво қоқыс алады. Қозғалыс алдында c-ны тексеріп, адал «unreachable» деп жауап береді.', 'The arm reaches only points of the ring from |L1 − L2| = 20 to L1 + L2 = 140 mm. Outside it |cos q2| > 1, sqrt(1 − c²) gives NaN and the servo gets garbage. Before moving, c is checked and the answer is an honest “unreachable”.'),
      minutes: 12,
      practice: 16,
      skills: ['mechanisms', 'conditions'],
      steps: [
        lab({
          id: 'reach',
          mode: 'experiment',
          title: L('Контрольный опыт', 'Бақылау тәжірибесі', 'The control experiment'),
          task: L('Идеальная модель без упоров. Пройди три цели — 10, 100 и 150 мм. Недостижимую цель скетч должен отклонить (напечатать unreachable и не двигаться), достижимую — взять с точностью 3 мм.', 'Тірексіз идеал модель. Үш мақсаттан өт — 10, 100 және 150 мм. Жетпейтін мақсатты скетч қабылдамауы керек (unreachable басып, қозғалмау), жететінін — 3 мм дәлдікпен алу.', 'The ideal model without stops. Go through three targets — 10, 100 and 150 mm. The sketch must reject an unreachable one (print unreachable and not move) and reach a reachable one within 3 mm.'),
          scene: armS({ duration: 2, stops: false }),
          variants: [{ target: [10, 0] }, { target: [100, 0] }, { target: [150, 0] }],
          variantLabels: [L('10 мм', '10 мм', '10 mm'), L('100 мм', '100 мм', '100 mm'), L('150 мм', '150 мм', '150 mm')],
          program: prog({ to: 'scene' }),
          predict: { label: L('Куда уйдёт конец руки для цели 10 мм?', '10 мм мақсат үшін қол ұшы қайда кетеді?', 'Where will the arm end go for the 10 mm target?'), unit: 'mm', compare: 'tipErr' },
          checks: [metric('rejectOk', { eq: true, fail: L('Цель обработана неверно.', 'Мақсат дұрыс өңделмеді.', 'The target is handled wrongly.') })],
          hints: [
            L('Для 10 мм c = −1,03, для 150 мм c = 1,30.', '10 мм үшін c = −1,03, 150 мм үшін c = 1,30.', 'For 10 mm c = −1.03, for 150 mm c = 1.30.'),
            L('Если c > 1 или c < −1 — вернуть false до записи в серво.', 'c > 1 немесе c < −1 болса — сервоға жазбай тұрып false қайтару.', 'If c > 1 or c < −1, return false before writing to the servos.'),
            L('if (c > 1 || c < -1) { return false; }', 'if (c > 1 || c < -1) { return false; }', 'if (c > 1 || c < -1) { return false; }'),
          ],
          reference: ok({ to: 'scene', check: true }),
          wrong: bad({ to: 'scene' }, L('Нет проверки досягаемости.', 'Жету тексерісі жоқ.', 'No reachability check.')),
          skill: 'conditions',
        }),
        numberQuiz('rmin2', L('Звенья 80 и 60 мм, упора нет. Каков наименьший радиус досягаемости?', 'Буындар 80 және 60 мм, тірек жоқ. Ең кіші жету радиусы қандай?', 'Links of 80 and 60 mm, no stop. What is the smallest reach?'), 20, 0, L('мм', 'мм', 'mm'), L('|80 − 60| = 20: локоть сложен полностью.', '|80 − 60| = 20: шынтақ толық бүгілген.', '|80 − 60| = 20: the elbow is fully folded.'), 'mechanisms'),
        numberQuiz('rmin3', L('Теперь введи упор локтя на 150°. Каким станет наименьший радиус, мм?', 'Енді шынтақ тірегін 150°-қа енгіз. Ең кіші радиус қандай болады, мм?', 'Now add the elbow stop at 150°. What does the smallest radius become, mm?'), 41.1, 0.5, L('мм', 'мм', 'mm'), L('√(6400 + 3600 + 9600·cos 150°) ≈ 41,1.', '√(6400 + 3600 + 9600·cos 150°) ≈ 41,1.', '√(6400 + 3600 + 9600·cos 150°) ≈ 41.1.'), 'mechanisms'),
      ],
    },
    // 8
    {
      title: L('Выбор положения локтя', 'Шынтақ күйін таңдау', 'Choosing the elbow position'),
      goal: L('Выбрать знак q2, при котором рука достаёт точку (100; −30), не выходя за ход серво и не задевая столик.', 'Қол серво жүрісінен шықпай және үстелге тимей (100; −30) нүктесіне жететін q2 таңбасын таңдау.', 'Choose the sign of q2 with which the arm reaches (100; −30) without leaving the servo range or touching the platform.'),
      summary: L('У обратной задачи два решения: локоть сверху (q2 < 0) и локоть снизу (q2 > 0). На этой руке серво локтя даёт только q2 от −180 до 0, а плечо — q1 от 0 до 180. Решение «локоть снизу» требует q1 ≈ −58° — серво упирается в 0, и рука попадает не туда.', 'Кері есептің екі шешімі бар: шынтақ жоғарыда (q2 < 0) және шынтақ төменде (q2 > 0). Бұл қолда шынтақ сервосы тек −180-нен 0-ге дейін q2, ал иық 0-ден 180-ге дейін q1 береді. «Шынтақ төменде» шешімі q1 ≈ −58° талап етеді — серво 0-ге тіреліп, қол басқа жерге тиеді.', 'The inverse problem has two solutions: elbow up (q2 < 0) and elbow down (q2 > 0). On this arm the elbow servo gives only q2 from −180 to 0 and the shoulder q1 from 0 to 180. The elbow-down solution needs q1 ≈ −58° — the servo stops at 0 and the arm lands elsewhere.'),
      minutes: 11,
      practice: 15,
      skills: ['mechanisms'],
      steps: [
        lab({
          id: 'elbow',
          title: L('Локоть не туда', 'Шынтақ басқа жаққа', 'The elbow goes the wrong way'),
          task: L('moveTo() выбирает решение «локоть снизу», и рука промахивается мимо (100; −30). Выбери другое решение, чтобы ошибка была не больше 3 мм.', 'moveTo() «шынтақ төменде» шешімін таңдайды, және қол (100; −30)-дан қателеседі. Қате 3 мм-ден аспайтындай басқа шешімді таңда.', 'moveTo() picks the elbow-down solution and the arm misses (100; −30). Choose the other solution so the error is within 3 mm.'),
          scene: armS({ duration: 2, target: [100, -30] }),
          program: prog({ to: [100, -30], elbowDown: true }),
          predict: { label: L('На сколько мм промахнётся рука?', 'Қол неше мм-ге қателеседі?', 'By how many mm will the arm miss?'), unit: 'mm', compare: 'tipErr' },
          checks: [metric('tipErr', { max: 3 }), metric('tableHit', { eq: false })],
          hints: [
            L('Посмотри на q1 в измерениях: серво не уходит ниже 0.', 'Өлшемдердегі q1-ге қара: серво 0-ден төмен түспейді.', 'Look at q1 in the measurements: the servo does not go below 0.'),
            L('Нужен q2 < 0.', 'q2 < 0 керек.', 'You need q2 < 0.'),
            L('float q2 = -atan2(sqrt(1 - c * c), c);', 'float q2 = -atan2(sqrt(1 - c * c), c);', 'float q2 = -atan2(sqrt(1 - c * c), c);'),
          ],
          reference: ok({ to: [100, -30] }),
          wrong: bad({ to: [100, -30], elbowDown: true }, L('Решение вне хода серво.', 'Шешім серво жүрісінен тыс.', 'The solution is outside the servo range.')),
          skill: 'mechanisms',
        }),
        choice('two', L('Сколько решений у обратной задачи для точки внутри кольца?', 'Сақина ішіндегі нүкте үшін кері есептің неше шешімі бар?', 'How many solutions does the inverse problem have for a point inside the ring?'), [
          L('Два: локоть сверху и снизу', 'Екеу: шынтақ жоғарыда және төменде', 'Two: elbow up and elbow down'),
          L('Одно', 'Біреу', 'One'),
          L('Бесконечно много', 'Шексіз көп', 'Infinitely many'),
        ], 0, L('На границе кольца два решения сливаются в одно.', 'Сақина шекарасында екі шешім бірге қосылады.', 'On the ring’s edge the two solutions merge into one.'), 'mechanisms'),
        choice('pick', L('Как выбирать решение в общем случае?', 'Жалпы жағдайда шешімді қалай таңдау керек?', 'How to choose a solution in general?'), [
          L('Взять то, что укладывается в ход серво и не задевает препятствий', 'Серво жүрісіне сыйып, кедергілерге тимейтінін алу', 'Take the one that fits the servo range and avoids obstacles'),
          L('Всегда первое', 'Әрқашан біріншісін', 'Always the first'),
          L('Случайно', 'Кездейсоқ', 'At random'),
        ], 0, L('Математика даёт оба, механика оставляет одно.', 'Математика екеуін де береді, механика біреуін қалдырады.', 'Maths gives both, mechanics keeps one.'), 'mechanisms'),
      ],
    },
    // 9
    {
      title: L('Плавная траектория', 'Бірқалыпты траектория', 'A smooth path'),
      goal: L('Воспроизвести ошибку «захват проходит сквозь основание», найти момент расхождения, изменить один параметр и проверить на новом варианте.', '«Қармауыш негізден өтіп кетеді» қатесін қайталау, ауытқу сәтін табу, бір параметрді өзгерту және жаңа нұсқада тексеру.', 'Reproduce the mistake “the gripper passes through the base”, find the divergence, change one parameter and check on a new variant.'),
      summary: L('jointTo() поворачивает оба серво одновременно маленькими шагами. Конец руки при этом идёт не по прямой, а по дуге — и между двумя точками на высоте кубика дуга проваливается ниже столика: кубик проходит сквозь основание. Если сначала поднять его на безопасную высоту SAFE, дуга идёт над столиком.', 'jointTo() екі сервоны бір уақытта кішкене қадамдармен бұрады. Бұл кезде қол ұшы түзу емес, доға бойымен жүреді — және текше биіктігіндегі екі нүкте арасында доға үстелден төмен түседі: текше негізден өтеді. Алдымен оны SAFE қауіпсіз биіктікке көтерсе, доға үстелдің үстінен өтеді.', 'jointTo() turns both servos together in small steps. The arm end then goes not along a straight line but along an arc — and between two points at cube height the arc dips below the platform: the cube passes through the base. Lift it first to the safe height SAFE and the arc runs above the platform.'),
      minutes: 12,
      practice: 16,
      skills: ['mechanisms'],
      steps: [
        lab({
          id: 'path',
          mode: 'experiment',
          title: L('Сквозь основание', 'Негізден өту', 'Through the base'),
          task: L('Рука переносит кубик с 120 на 60 мм, но по пути он проходит сквозь столик. Найди момент расхождения, измени один параметр и проверь на новом варианте (кубик со 110 на 50 мм).', 'Қол текшені 120-дан 60 мм-ге апарады, бірақ жолда ол үстелден өтеді. Ауытқу сәтін тауып, бір параметрді өзгерт және жаңа нұсқада тексер (текше 110-нан 50 мм-ге).', 'The arm carries a cube from 120 to 60 mm, but on the way it passes through the platform. Find the divergence, change one parameter and check on a new variant (a cube from 110 to 50 mm).'),
          scene: armS({ duration: 9 }),
          variants: [{ cubes: [[120]], goal: 60 }, { cubes: [[110]], goal: 50 }],
          variantLabels: [L('120 → 60', '120 → 60', '120 → 60'), L('Новый вариант', 'Жаңа нұсқа', 'New variant')],
          program: prog({ pick: { ...PICK, safe: -30 } }),
          predict: { label: L('Как низко опустится низ кубика при переносе?', 'Тасымал кезінде текше асты қаншалық төмен түседі?', 'How low will the cube bottom go during the transfer?'), unit: 'mm', compare: 'minY' },
          checks: [noBase, placedOk],
          hints: [
            L('Расхождение — в переносе после взятия кубика.', 'Ауытқу — текшені алғаннан кейінгі тасымалда.', 'The divergence is in the transfer after the cube is taken.'),
            L('SAFE = TOP: перенос идёт на высоте кубика.', 'SAFE = TOP: тасымал текше биіктігінде жүреді.', 'SAFE = TOP: the transfer runs at cube height.'),
            L('SAFE = 20.', 'SAFE = 20.', 'SAFE = 20.'),
          ],
          reference: ok({ pick: { from: 120, to: 60, safe: 20 } }),
          wrong: bad({ pick: { from: 120, to: 60, safe: -30 } }, L('Перенос без подъёма.', 'Көтерусіз тасымал.', 'A transfer without lifting.')),
          skill: 'mechanisms',
        }),
        choice('arc', L('Почему при повороте суставов конец руки идёт по дуге?', 'Неге буындар бұрылғанда қол ұшы доғамен жүреді?', 'Why does the arm end follow an arc when the joints turn?'), [
          L('Координаты связаны с углами через sin и cos, а не линейно', 'Координаталар бұрыштармен сызықты емес, sin және cos арқылы байланысқан', 'The coordinates depend on the angles through sin and cos, not linearly'),
          L('Серво неточные', 'Серво дәлсіз', 'The servos are imprecise'),
          L('Так задумано в jointTo()', 'jointTo()-да солай ойластырылған', 'jointTo() is designed so'),
        ], 0, L('Прямая в углах — дуга в пространстве.', 'Бұрыштардағы түзу — кеңістіктегі доға.', 'A line in angles is an arc in space.'), 'mechanisms'),
        numberQuiz('safe-min', L('Низ кубика висит на 20 мм ниже захвата, а дуга переноса проседает на 7 мм ниже концов. Какая наименьшая SAFE, чтобы низ кубика остался над столиком −50 мм?', 'Текше асы қармауыштан 20 мм төмен ілініп тұр, ал тасымал доғасы ұштарынан 7 мм төмен түседі. Текше асы −50 мм үстелдің үстінде қалуы үшін ең кіші SAFE қандай?', 'The cube bottom hangs 20 mm below the gripper, and the transfer arc sags 7 mm below its ends. What is the smallest SAFE that keeps the cube bottom above the −50 mm platform?'), -23, 0.5, L('мм', 'мм', 'mm'), L('−50 + 20 + 7 = −23 мм; берут с запасом, например 20.', '−50 + 20 + 7 = −23 мм; қормен алады, мысалы 20.', '−50 + 20 + 7 = −23 mm; take a margin, say 20.'), 'mechanisms'),
      ],
    },
    // 10
    {
      title: L('Захват и контакт', 'Қармау және жанасу', 'Grip and contact'),
      goal: L('Подобрать угол захвата, при котором кубик не раздавлен и не выскальзывает на быстром переносе.', 'Текше езілмейтін және жылдам тасымалда сырғымайтын қармау бұрышын таңдау.', 'Choose the grip angle at which the cube is neither crushed nor slips during a fast transfer.'),
      summary: L('Захват касается кубика около угла 70. Меньше — держит слабо, и на быстром движении кубик выскальзывает. От 110 захват давит так, что ломает кубик. Рабочий угол — между ними, с запасом.', 'Қармауыш текшеге шамамен 70 бұрышында тиеді. Аз болса — әлсіз ұстайды, және жылдам қозғалыста текше сырғып шығады. 110-нан бастап қармауыш текшені сындыратындай қысады. Жұмыс бұрышы — олардың арасында, қормен.', 'The gripper touches the cube at about angle 70. Less — it holds weakly and the cube slips out on a fast move. From 110 the gripper squeezes so hard it breaks the cube. The working angle is in between, with a margin.'),
      minutes: 10,
      practice: 15,
      skills: ['mechanisms'],
      steps: [
        lab({
          id: 'grip',
          title: L('Раздавленный кубик', 'Езілген текше', 'A crushed cube'),
          task: L('Быстрый перенос (STEPS = 20). Захват закрывается на 120, и кубик ломается. Подбери GRIP так, чтобы кубик дошёл целым.', 'Жылдам тасымал (STEPS = 20). Қармауыш 120-ға жабылады, және текше сынады. Текше бүтін жететіндей GRIP-ті таңда.', 'A fast transfer (STEPS = 20). The gripper closes to 120 and the cube breaks. Choose GRIP so the cube arrives whole.'),
          scene: armS({ duration: 7, cubes: [[120]], goal: 60 }),
          program: prog({ pick: { ...PICK, steps: 20, grip: 120 } }),
          predict: { label: L('Какая наибольшая скорость конца руки?', 'Қол ұшының ең үлкен жылдамдығы қандай?', 'What is the arm end’s top speed?'), unit: 'mm/s', compare: 'maxSpeed' },
          checks: [metric('crushed', { eq: false, fail: L('Кубик раздавлен.', 'Текше езілді.', 'The cube is crushed.') }), metric('dropped', { eq: false, fail: L('Кубик выскользнул.', 'Текше сырғып түсті.', 'The cube slipped out.') }), placedOk],
          hints: [
            L('От 110 — раздавлен.', '110-нан — езіледі.', 'From 110 — crushed.'),
            L('Ниже 70 на быстром переносе — выскользнет.', '70-тен төмен жылдам тасымалда — сырғып түседі.', 'Below 70 on a fast transfer — it slips.'),
            L('GRIP = 80.', 'GRIP = 80.', 'GRIP = 80.'),
          ],
          reference: ok({ pick: { ...PICK, steps: 20, grip: 80 } }),
          wrong: bad({ pick: { ...PICK, steps: 20, grip: 120 } }, L('Слишком сильно.', 'Тым қатты.', 'Too hard.')),
          wrongs: [bad({ pick: { ...PICK, steps: 20, grip: 62 } }, L('Слишком слабо для быстрого переноса.', 'Жылдам тасымал үшін тым әлсіз.', 'Too weak for a fast transfer.'))],
          skill: 'mechanisms',
        }),
        numberQuiz('time', L('STEPS = 20, шаг 20 мс. Сколько длится один перенос, с?', 'STEPS = 20, қадам 20 мс. Бір тасымал қанша созылады, с?', 'STEPS = 20, a 20 ms step. How long does one move take, s?'), 0.4, 0.01, L('с', 'с', 's'), L('20 · 0,02 = 0,4 с.', '20 · 0,02 = 0,4 с.', '20 · 0.02 = 0.4 s.'), 'microcontrollers'),
        choice('slow', L('Что ещё, кроме угла захвата, спасёт кубик от выскальзывания?', 'Қармау бұрышынан басқа текшені сырғудан не құтқарады?', 'What else besides the grip angle saves the cube from slipping?'), [
          L('Более медленный перенос — больше шагов', 'Баяуырақ тасымал — көбірек қадам', 'A slower transfer — more steps'),
          L('Меньше шагов', 'Азырақ қадам', 'Fewer steps'),
          L('Открыть захват', 'Қармауышты ашу', 'Opening the gripper'),
        ], 0, L('Скорость — тоже нагрузка на захват.', 'Жылдамдық — қармауышқа да жүктеме.', 'Speed is a load on the grip too.'), 'mechanisms'),
      ],
    },
    // 11
    {
      title: L('Концевой выключатель', 'Шеткі ажыратқыш', 'A limit switch'),
      goal: L('Опускать захват до касания по концевику, чтобы брать кубик при любой высоте столика.', 'Үстелдің кез келген биіктігінде текшені алу үшін қармауышты шеткі ажыратқыш бойынша жанасқанша түсіру.', 'Lower the gripper until the switch touches so the cube is taken at any platform height.'),
      summary: L('Скетч опускает захват на заданную высоту TOP = −30. Но столик могут поставить на 6 мм выше — тогда захват врезается в кубик и сбивает его. Концевик касания на конце руки говорит, когда поверхность достигнута: опускаться по 1 мм, пока он не замкнётся.', 'Скетч қармауышты берілген TOP = −30 биіктікке түсіреді. Бірақ үстелді 6 мм жоғары қоюы мүмкін — сонда қармауыш текшеге кіріп, оны құлатады. Қол ұшындағы жанасу ажыратқышы бетке жеткенін айтады: ол тұйықталғанша 1 мм-ден түсу.', 'The sketch lowers the gripper to a set height TOP = −30. But the platform may stand 6 mm higher — then the gripper rams the cube and knocks it. A touch switch at the arm end tells when the surface is reached: go down 1 mm at a time until it closes.'),
      minutes: 11,
      practice: 15,
      skills: ['mechanisms', 'conditions'],
      steps: [
        lab({
          id: 'touch',
          mode: 'experiment',
          title: L('Другой столик', 'Басқа үстел', 'Another platform'),
          task: L('Пройди оба варианта столика. На высоком столике захват сбивает кубик. Перепиши спуск так, чтобы он шёл до касания концевика.', 'Үстелдің екі нұсқасынан өт. Биік үстелде қармауыш текшені құлатады. Түсуді шеткі ажыратқыш жанасқанша жүретіндей қайта жаз.', 'Go through both platform variants. On the high platform the gripper knocks the cube. Rewrite the descent so it goes until the switch touches.'),
          scene: armS({ duration: 12, cubes: [[120]], goal: 60 }),
          variants: [{ table: -50 }, { table: -44 }],
          variantLabels: [L('Столик −50 мм', 'Үстел −50 мм', 'Platform −50 mm'), L('Столик −44 мм', 'Үстел −44 мм', 'Platform −44 mm')],
          program: prog({ pick: PICK }),
          predict: { label: L('Где окажется кубик (x)?', 'Текше қайда болады (x)?', 'Where will the cube end up (x)?'), unit: 'mm', compare: 'cubeX' },
          checks: [metric('knocked', { eq: false, fail: L('Захват врезался в кубик.', 'Қармауыш текшеге кірді.', 'The gripper rammed the cube.') }), placedOk],
          hints: [
            L('digitalRead(TOUCH) == HIGH — конец руки касается поверхности.', 'digitalRead(TOUCH) == HIGH — қол ұшы бетке тиеді.', 'digitalRead(TOUCH) == HIGH — the arm end touches a surface.'),
            L('Опускайся в цикле while по 1 мм.', 'while циклінде 1 мм-ден түс.', 'Go down 1 mm at a time in a while loop.'),
            L('while (digitalRead(TOUCH) == LOW) { y = y - 1; ... }', 'while (digitalRead(TOUCH) == LOW) { y = y - 1; ... }', 'while (digitalRead(TOUCH) == LOW) { y = y - 1; ... }'),
          ],
          reference: ok({ pick: { ...PICK, touch: true } }),
          wrong: bad({ pick: PICK }, L('Спуск на фиксированную высоту.', 'Бекітілген биіктікке түсу.', 'Descent to a fixed height.')),
          skill: 'conditions',
        }),
        choice('limit', L('Зачем в цикле спуска условие y > −60?', 'Түсу цикліндегі y > −60 шарты не үшін?', 'Why the condition y > −60 in the descent loop?'), [
          L('Если концевик сломан, рука не будет опускаться бесконечно', 'Шеткі ажыратқыш бұзылса, қол шексіз түспейді', 'If the switch is broken, the arm will not go down forever'),
          L('Так быстрее', 'Солай жылдамырақ', 'It is faster'),
          L('Без него не компилируется', 'Онсыз компиляцияланбайды', 'It does not compile without it'),
        ], 0, L('Каждый цикл ожидания нуждается в пределе.', 'Әр күту циклі шекті қажет етеді.', 'Every waiting loop needs a limit.'), 'conditions'),
        numberQuiz('steps-down', L('Захват начинает спуск с высоты 20 мм, верх кубика на −24 мм. Сколько шагов по 1 мм до касания?', 'Қармауыш түсуді 20 мм биіктіктен бастайды, текше үсті −24 мм-де. Жанасуға дейін 1 мм-ден неше қадам?', 'The gripper starts down from 20 mm, the cube top is at −24 mm. How many 1 mm steps until it touches?'), 42, 2, undefined, L('20 − (−24) = 44 мм; концевик срабатывает за 2 мм до поверхности — около 42 шагов.', '20 − (−24) = 44 мм; ажыратқыш бетке 2 мм қалғанда іске қосылады — шамамен 42 қадам.', '20 − (−24) = 44 mm; the switch fires 2 mm before the surface — about 42 steps.'), 'mechanisms'),
      ],
    },
    // 12
    {
      title: L('Проект «Перекладчик кубиков»', '«Текше ауыстырғыш» жобасы', 'Project “A cube mover”'),
      goal: L('Перенести кубик между двумя точками и отклонить недостижимую цель.', 'Текшені екі нүкте арасында тасымалдау және жетпейтін мақсатты қабылдамау.', 'Move a cube between two points and reject an unreachable target.'),
      summary: L('Перекладчик собирает весь модуль: обратную задачу с проверкой досягаемости, перенос через безопасную высоту, спуск до касания и верный угол захвата. Защита — почему цель отклонена, как найдена высота и чем ограничена рука.', 'Ауыстырғыш бүкіл модульді жинайды: жету тексерісі бар кері есеп, қауіпсіз биіктік арқылы тасымал, жанасқанша түсу және дұрыс қармау бұрышы. Қорғау — мақсат неге қабылданбады, биіктік қалай табылды және қол немен шектелген.', 'The mover brings the whole module together: the inverse problem with a reach check, transfer via the safe height, descent until touch and the right grip angle. The defence is why the target was rejected, how the height was found and what limits the arm.'),
      minutes: 15,
      practice: 35,
      skills: ['mechanisms', 'microcontrollers'],
      steps: [
        theory('brief', L('Задача', 'Тапсырма', 'The task'), L(
          `${BENCH.ru}\n\n**Задание:** сначала проверить цель (150; 0) — она вне досягаемости, рука должна напечатать unreachable и не двигаться туда. Затем перенести кубик на цель. Вариант 1: кубик на 120 мм, цель 60 мм, столик −50. Вариант 2: кубик на 110 мм, цель 50 мм, столик −44.`,
          `${BENCH.kk}\n\n**Тапсырма:** алдымен (150; 0) мақсатын тексеру — ол жетуден тыс, қол unreachable басып, оған қозғалмауы керек. Содан кейін текшені мақсатқа апару. 1-нұсқа: текше 120 мм-де, мақсат 60 мм, үстел −50. 2-нұсқа: текше 110 мм-де, мақсат 50 мм, үстел −44.`,
          `${BENCH.en}\n\n**The job:** first check the target (150; 0) — it is out of reach, the arm must print unreachable and not move there. Then move the cube to the goal. Variant 1: the cube at 120 mm, the goal at 60 mm, the platform at −50. Variant 2: the cube at 110 mm, the goal at 50 mm, the platform at −44.`,
        )),
        choice('order', L('Что проверять первым при новой цели?', 'Жаңа мақсатта алдымен нені тексеру керек?', 'What to check first for a new target?'), [
          L('Достижима ли она: |cos q2| ≤ 1', 'Оған жетуге бола ма: |cos q2| ≤ 1', 'Whether it is reachable: |cos q2| ≤ 1'),
          L('Угол захвата', 'Қармау бұрышы', 'The grip angle'),
          L('Скорость переноса', 'Тасымал жылдамдығы', 'The transfer speed'),
        ], 0, L('Сначала «можно ли», потом «как».', 'Алдымен «бола ма», содан кейін «қалай».', 'First “can it”, then “how”.'), 'mechanisms'),
        lab({
          id: 'project',
          mode: 'project',
          title: L('Перекладчик', 'Ауыстырғыш', 'The mover'),
          task: L('Стартовый скетч не проверяет досягаемость, переносит без подъёма и опускается на фиксированную высоту. Пройди оба варианта и защити решение числами.', 'Бастапқы скетч жетуді тексермейді, көтерусіз тасымалдайды және бекітілген биіктікке түседі. Екі нұсқадан өтіп, шешімді сандармен қорға.', 'The starting sketch does not check reach, transfers without lifting and descends to a fixed height. Go through both variants and defend the solution with numbers.'),
          scene: armS({ duration: 12, target: [150, 0] }),
          variants: [{ cubes: [[120]], goal: 60, table: -50 }, { cubes: [[110]], goal: 50, table: -44 }],
          variantLabels: [L('Вариант 1', '1-нұсқа', 'Variant 1'), L('Вариант 2', '2-нұсқа', 'Variant 2')],
          program: prog({ pick: { from: 120, to: 60, safe: -30, reject: [150, 0], nocheck: true } }),
          checks: [metric('said', { eq: true, fail: L('Недостижимая цель не отклонена.', 'Жетпейтін мақсат қабылданбады деп айтылмады.', 'The unreachable target was not rejected.') }), noBase, placedOk, explainCheck(25)],
          explain: {
            prompt: L('Защита: почему цель (150; 0) отклонена, на какой высоте шёл перенос, как найдена высота кубика и чем ограничена рука?', 'Қорғау: (150; 0) мақсаты неге қабылданбады, тасымал қай биіктікте жүрді, текше биіктігі қалай табылды және қол немен шектелген?', 'Defence: why was the target (150; 0) rejected, at what height did the transfer run, how was the cube height found and what limits the arm?'),
            rubric: [
              L('Объяснено отклонение цели числом', 'Мақсатты қабылдамау санмен түсіндірілді', 'The rejection is explained with a number'),
              L('Названа высота переноса', 'Тасымал биіктігі аталды', 'The transfer height is named'),
              L('Объяснён спуск до касания', 'Жанасқанша түсу түсіндірілді', 'The descent until touch is explained'),
              L('Названы ограничения руки', 'Қол шектеулері аталды', 'The arm limits are named'),
            ],
          },
          hints: [
            L('Добавь в solve() проверку c и не двигайся, если цель вне кольца.', 'solve()-ге c тексерісін қос және мақсат сақинадан тыс болса, қозғалма.', 'Add a check of c to solve() and do not move if the target is outside the ring.'),
            L('Переноси через SAFE = 20.', 'SAFE = 20 арқылы тасымалда.', 'Transfer via SAFE = 20.'),
            L('Опускайся до касания концевика.', 'Шеткі ажыратқыш жанасқанша түс.', 'Go down until the switch touches.'),
          ],
          reference: { ...ok({ pick: { from: 120, to: 60, safe: 20, reject: [150, 0], touch: true } }), explain: 'Цель (150; 0) дальше 140 мм, это сумма звеньев 80 и 60, поэтому cos q2 больше 1 и скетч печатает unreachable и не двигается. Перенос идёт через высоту 20 мм, иначе дуга суставов уводит кубик сквозь основание. Высоту кубика я не задаю, а опускаюсь по 1 мм до касания концевика, поэтому на столике −44 кубик не сбивается. Рука ограничена кольцом от 41 до 140 мм и упором локтя.' },
          wrong: bad({ pick: { from: 120, to: 60, safe: -30, reject: [150, 0], nocheck: true } }, L('Нет проверки досягаемости и подъёма.', 'Жету тексерісі мен көтеру жоқ.', 'No reach check and no lift.'), { explain: 'Рука берёт кубик и переносит его на цель по самому короткому пути, а цель 150 мм тоже пробуем достать, вдруг получится дотянуться до неё.' }),
          wrongs: [bad({ pick: { from: 120, to: 60, safe: 20, reject: [150, 0] } }, L('Спуск на фиксированную высоту сбивает кубик на высоком столике.', 'Бекітілген биіктікке түсу биік үстелде текшені құлатады.', 'A fixed-height descent knocks the cube on the high platform.'), { explain: 'Цель 150 мм отклонена, потому что она дальше 140 мм. Перенос идёт на высоте 20 мм над столиком, а кубик берётся на высоте минус 30 мм, как в уроке.' })],
          skill: 'mechanisms',
        }),
      ],
    },
  ],
}
