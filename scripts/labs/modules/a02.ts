/** A02 "Time and state machines" — the conveyor scene (Arduino Uno sketch, buttons with bounce, millis near overflow). */

import { L, type L3, type ModuleSrc, choice, explainCheck, lab, matchTruth, metric, numberQuiz, order } from '../lib'

const P = (t: number, dur: number, bounce = 0, pin = 2) => ({ pin, t, dur, ...(bounce ? { bounce } : {}) })
const conv = (extra: Record<string, unknown> = {}) => ({ kind: 'conveyor', ...extra })
const prog = (start: string) => ({ lang: 'arduino' as const, start })
const cfg = (program: string) => ({ config: { program } })
const bad = (program: string, why: L3) => ({ config: { program }, why })

const PRESSES_1 = [P(0.3, 0.15), P(1.95, 0.15), P(3.4, 0.15), P(4.97, 0.15)]
const PRESSES_5 = [P(0.4, 0.2), P(1.3, 0.35), P(2.5, 0.15), P(3.6, 0.6), P(4.9, 0.25)]
const PRESSES_6 = PRESSES_5.map((p) => ({ ...p, bounce: 10 }))
const PRESSES_7 = [P(0.4, 0.3, 6), P(1.2, 1.5, 6), P(3.2, 0.25, 6), P(4.0, 0.8, 6), P(5.2, 0.2, 6)]
const PRESSES_9 = [P(0.4, 0.3, 6), P(1.2, 0.2, 6), P(2.0, 0.25, 6), P(2.8, 1.4, 6), P(4.8, 0.2, 6), P(5.6, 0.3, 6)]
const project = (b: number) => [P(0.5, 0.3, b), P(1.2, 1.3, b), P(3.0, 0.25, b), P(4.0, 0.2, b), P(5.03, 0.3, b, 3), P(6.0, 0.2, b)]

// ── Sketches ───────────────────────────────────────────────────────────────

const HEAD_BTN = `const int BTN = 2;
const int BELT = 9;
const int LED = 13;
int prev = HIGH;
bool belt = false;
`
const BUTTON_TOGGLE = `
  int b = digitalRead(BTN);
  if (b == LOW && prev == HIGH) {
    belt = !belt;
    digitalWrite(BELT, belt);
  }
  prev = b;
}
`
const SETUP_BTN = `
void setup() {
  pinMode(BTN, INPUT_PULLUP);
  pinMode(BELT, OUTPUT);
  pinMode(LED, OUTPUT);
}
`
const DELAY_BLINK = `${HEAD_BTN}${SETUP_BTN}
void loop() {
  digitalWrite(LED, HIGH);
  delay(500);
  digitalWrite(LED, LOW);
  delay(500);
${BUTTON_TOGGLE}`
const millisBlink = (half: number, step: 'last = millis();' | 'last += HALF;' = 'last = millis();', work = '') => `${HEAD_BTN}const unsigned long HALF = ${half};
bool led = false;
unsigned long last = 0;
${SETUP_BTN}
void loop() {
  if (millis() - last >= HALF) {
    ${step}
    led = !led;
    digitalWrite(LED, led);
  }
${work}${BUTTON_TOGGLE}`
const WORK = `  delay(7);  // reading the weight sensor takes 7 ms
`
const DELAY_BLINK_250 = DELAY_BLINK.replace(/delay\(500\)/g, 'delay(250)')

const OVERFLOW = (cond: string) => `const int LED = 13;
unsigned long last = 0;
bool led = false;

void setup() {
  pinMode(LED, OUTPUT);
}

void loop() {
  if (${cond}) {
    last = millis();
    led = !led;
    digitalWrite(LED, led);
  }
}
`

const COUNT_HEAD = `const int BTN = 2;
int count = 0;
`
const COUNT_SETUP = `
void setup() {
  Serial.begin(9600);
  pinMode(BTN, INPUT_PULLUP);
}
`
const COUNT_LEVEL = `${COUNT_HEAD}${COUNT_SETUP}
void loop() {
  if (digitalRead(BTN) == LOW) {
    count++;
    Serial.println(count);
  }
}
`
const countEdge = (cond: string) => `${COUNT_HEAD}int prev = HIGH;
${COUNT_SETUP}
void loop() {
  int b = digitalRead(BTN);
  if (${cond}) {
    count++;
    Serial.println(count);
  }
  prev = b;
}
`
const COUNT_EDGE = countEdge('b == LOW && prev == HIGH')
const countDebounced = (ms: number) => `${COUNT_HEAD}const unsigned long DEBOUNCE = ${ms};
int stable = HIGH;
int lastRaw = HIGH;
unsigned long changedAt = 0;
${COUNT_SETUP}
void loop() {
  int raw = digitalRead(BTN);
  if (raw != lastRaw) {
    lastRaw = raw;
    changedAt = millis();
  }
  if (millis() - changedAt >= DEBOUNCE && raw != stable) {
    stable = raw;
    if (stable == LOW) {
      count++;
      Serial.println(count);
    }
  }
}
`
const COUNT_DELAY = `${COUNT_HEAD}int prev = HIGH;
${COUNT_SETUP}
void loop() {
  int b = digitalRead(BTN);
  if (b == LOW && prev == HIGH) {
    count++;
    Serial.println(count);
    delay(30);
  }
  if (b == HIGH && prev == LOW) {
    delay(30);
  }
  prev = digitalRead(BTN);
}
`

const DEB_HEAD = `const int BTN = 2;
const int REV = 8;
const int BELT = 9;
const unsigned long DEBOUNCE = 20;
const unsigned long SHORT_MAX = SHORTMS;
const unsigned long HOLD = 1000;
int stable = HIGH;
int lastRaw = HIGH;
unsigned long changedAt = 0;
unsigned long pressedAt = 0;
bool holdDone = false;
bool belt = false;
bool reverse = false;

void setup() {
  pinMode(BTN, INPUT_PULLUP);
  pinMode(REV, OUTPUT);
  pinMode(BELT, OUTPUT);
}

void loop() {
  unsigned long now = millis();
  int raw = digitalRead(BTN);
  if (raw != lastRaw) {
    lastRaw = raw;
    changedAt = now;
  }
  if (now - changedAt >= DEBOUNCE && raw != stable) {
    stable = raw;
`
const TOGGLE_ON_PRESS = `${DEB_HEAD.replace('SHORTMS', '600')}    if (stable == LOW) {
      belt = !belt;
      digitalWrite(BELT, belt);
    }
  }
}
`
const shortRelease = (ms = 600, guard = 'now - pressedAt < SHORT_MAX') => `${DEB_HEAD.replace('SHORTMS', String(ms))}    if (stable == LOW) {
      pressedAt = now;
      holdDone = false;
    } else if (${guard}) {
      belt = !belt;
      digitalWrite(BELT, belt);
    }
  }
}
`
const withHold = (cond: string, guard = 'now - pressedAt < SHORT_MAX') =>
  shortRelease(600, guard).replace(
    /\n {2}}\n}\n$/,
    `
  }
  if (${cond}) {
    holdDone = true;
    reverse = !reverse;
    digitalWrite(REV, reverse);
  }
}
`,
  )
const HOLD_OK = withHold('stable == LOW && !holdDone && now - pressedAt >= HOLD')
const HOLD_REPEAT = withHold('stable == LOW && now - pressedAt >= HOLD')
const HOLD_BELT_TOO = withHold('stable == LOW && !holdDone && now - pressedAt >= HOLD', 'true')

const machine = (onShort: string, onHold = 'setState(STOP);') => `const int BTN = 2;
const int BELT = 9;
const unsigned long DEBOUNCE = 20;
const unsigned long SHORT_MAX = 600;
const unsigned long HOLD = 1000;

const int STOP = 0;
const int RUN = 1;
const int PAUSE = 2;
int state = STOP;

int stable = HIGH;
int lastRaw = HIGH;
unsigned long changedAt = 0;
unsigned long pressedAt = 0;
bool holdDone = false;

void setState(int next) {
  if (next == state) return;
  state = next;
  digitalWrite(BELT, state == RUN);
  Serial.println(state);
}

void setup() {
  Serial.begin(9600);
  pinMode(BTN, INPUT_PULLUP);
  pinMode(BELT, OUTPUT);
}

void loop() {
  unsigned long now = millis();
  int raw = digitalRead(BTN);
  if (raw != lastRaw) {
    lastRaw = raw;
    changedAt = now;
  }
  if (now - changedAt >= DEBOUNCE && raw != stable) {
    stable = raw;
    if (stable == LOW) {
      pressedAt = now;
      holdDone = false;
    } else if (!holdDone && now - pressedAt < SHORT_MAX) {
${onShort}
    }
  }
  if (stable == LOW && !holdDone && now - pressedAt >= HOLD) {
    holdDone = true;
    ${onHold}
  }
}
`
const MACHINE_OK = machine(`      if (state == RUN) {
        setState(PAUSE);
      } else {
        setState(RUN);
      }`)
const MACHINE_CYCLE = machine('      setState((state + 1) % 3);')
const MACHINE_NO_HOLD = machine(
  `      if (state == RUN) {
        setState(PAUSE);
      } else {
        setState(RUN);
      }`,
  '// hold: nothing yet',
)

const TIMERS_DELAY = `const int BELT = 9;
const int LED = 13;
const unsigned long BLINK = 250;
unsigned long blinkAt = 0;
bool led = false;

void setup() {
  pinMode(BELT, OUTPUT);
  pinMode(LED, OUTPUT);
}

void loop() {
  unsigned long now = millis();
  if (now - blinkAt >= BLINK) {
    blinkAt += BLINK;
    led = !led;
    digitalWrite(LED, led);
  }
  digitalWrite(BELT, HIGH);
  delay(2000);
  digitalWrite(BELT, LOW);
  delay(1000);
}
`
const timers = (offTime = 'OFF_TIME') => `const int BELT = 9;
const int LED = 13;
const unsigned long BLINK = 250;
const unsigned long ON_TIME = 2000;
const unsigned long OFF_TIME = 1000;
unsigned long blinkAt = 0;
unsigned long beltAt = 0;
bool led = false;
bool belt = true;

void setup() {
  pinMode(BELT, OUTPUT);
  pinMode(LED, OUTPUT);
  digitalWrite(BELT, belt);
}

void loop() {
  unsigned long now = millis();
  if (now - blinkAt >= BLINK) {
    blinkAt += BLINK;
    led = !led;
    digitalWrite(LED, led);
  }
  unsigned long wait = ${offTime};
  if (belt) {
    wait = ON_TIME;
  }
  if (now - beltAt >= wait) {
    beltAt += wait;
    belt = !belt;
    digitalWrite(BELT, belt);
  }
}
`

const ESTOP_DELAY = `const int STOP_BTN = 3;
const int BELT = 9;
const int LED = 13;
bool emergency = false;

void setup() {
  pinMode(STOP_BTN, INPUT_PULLUP);
  pinMode(BELT, OUTPUT);
  pinMode(LED, OUTPUT);
  digitalWrite(BELT, HIGH);
}

void loop() {
  digitalWrite(LED, HIGH);
  delay(400);
  digitalWrite(LED, LOW);
  delay(400);

  if (digitalRead(STOP_BTN) == LOW) {
    emergency = true;
  }
  if (emergency) {
    digitalWrite(BELT, LOW);
  }
}
`
const ESTOP_OK = `const int STOP_BTN = 3;
const int BELT = 9;
const int LED = 13;
const unsigned long BLINK = 400;
bool emergency = false;
bool led = false;
unsigned long blinkAt = 0;

void setup() {
  pinMode(STOP_BTN, INPUT_PULLUP);
  pinMode(BELT, OUTPUT);
  pinMode(LED, OUTPUT);
  digitalWrite(BELT, HIGH);
}

void loop() {
  if (millis() - blinkAt >= BLINK) {
    blinkAt += BLINK;
    led = !led;
    digitalWrite(LED, led);
  }

  if (digitalRead(STOP_BTN) == LOW) {
    emergency = true;
  }
  if (emergency) {
    digitalWrite(BELT, LOW);
  }
}
`
const ESTOP_UNLATCHED = ESTOP_OK.replace(
  `  if (digitalRead(STOP_BTN) == LOW) {
    emergency = true;
  }
  if (emergency) {
    digitalWrite(BELT, LOW);
  }`,
  `  if (digitalRead(STOP_BTN) == LOW) {
    digitalWrite(BELT, LOW);
  } else {
    digitalWrite(BELT, HIGH);
  }`,
)

const projectSketch = (debounce = 30, blinkCond = 'now - blinkAt >= BLINK', blinkStep = 'blinkAt += BLINK;') => `const int BTN = 2;
const int STOP_BTN = 3;
const int REV = 8;
const int BELT = 9;
const int LED = 13;

const unsigned long DEBOUNCE = ${debounce};
const unsigned long SHORT_MAX = 600;
const unsigned long HOLD = 1000;
const unsigned long BLINK = 250;

int stable = HIGH;
int lastRaw = HIGH;
unsigned long changedAt = 0;
unsigned long pressedAt = 0;
unsigned long blinkAt = 0;
bool holdDone = false;
bool running = false;
bool reverse = false;
bool emergency = false;
bool led = false;

void setup() {
  pinMode(BTN, INPUT_PULLUP);
  pinMode(STOP_BTN, INPUT_PULLUP);
  pinMode(REV, OUTPUT);
  pinMode(BELT, OUTPUT);
  pinMode(LED, OUTPUT);
  changedAt = millis();
  blinkAt = millis();
}

void loop() {
  unsigned long now = millis();

  if (digitalRead(STOP_BTN) == LOW) {
    emergency = true;
    running = false;
    digitalWrite(BELT, LOW);
  }

  int raw = digitalRead(BTN);
  if (raw != lastRaw) {
    lastRaw = raw;
    changedAt = now;
  }
  if (now - changedAt >= DEBOUNCE && raw != stable) {
    stable = raw;
    if (stable == LOW) {
      pressedAt = now;
      holdDone = false;
    } else if (!holdDone && now - pressedAt < SHORT_MAX && !emergency) {
      running = !running;
      digitalWrite(BELT, running);
    }
  }
  if (stable == LOW && !holdDone && now - pressedAt >= HOLD) {
    holdDone = true;
    reverse = !reverse;
    digitalWrite(REV, reverse);
  }

  if (${blinkCond}) {
    ${blinkStep}
    led = !led;
    digitalWrite(LED, led);
  }
}
`
const PROJECT_START = `const int BTN = 2;
const int STOP_BTN = 3;
const int REV = 8;
const int BELT = 9;
const int LED = 13;

int prev = HIGH;
unsigned long pressedAt = 0;
unsigned long blinkAt = 0;
bool running = false;
bool reverse = false;
bool led = false;

void setup() {
  pinMode(BTN, INPUT_PULLUP);
  pinMode(STOP_BTN, INPUT_PULLUP);
  pinMode(REV, OUTPUT);
  pinMode(BELT, OUTPUT);
  pinMode(LED, OUTPUT);
}

void loop() {
  unsigned long now = millis();

  if (digitalRead(STOP_BTN) == LOW) {
    running = false;
    digitalWrite(BELT, LOW);
  }

  int b = digitalRead(BTN);
  if (b == LOW && prev == HIGH) {
    pressedAt = now;
  }
  if (b == HIGH && prev == LOW) {
    if (now - pressedAt < 600) {
      running = !running;
      digitalWrite(BELT, running);
    } else {
      reverse = !reverse;
      digitalWrite(REV, reverse);
    }
  }
  prev = b;

  if (now >= blinkAt + 250) {
    blinkAt = now;
    led = !led;
    digitalWrite(LED, led);
  }
}
`

const WIRING = L(
  'Схема стенда: кнопка ПУСК на D2 и АВАРИЙНАЯ на D3 замыкают вывод на GND, поэтому включён `INPUT_PULLUP` и нажатая кнопка читается как `LOW`. Драйвер ленты — D9 (`HIGH` — лента едет), направление — D8 (`HIGH` — назад), индикатор — D13. Плата в модели делает около 1000 проходов `loop()` в секунду.',
  'Стенд сұлбасы: D2-дегі ІСКЕ ҚОСУ және D3-тегі АПАТТЫҚ түйме шықпаны GND-ге тұйықтайды, сондықтан `INPUT_PULLUP` қосулы және басылған түйме `LOW` болып оқылады. Таспа драйвері — D9 (`HIGH` — таспа жүреді), бағыт — D8 (`HIGH` — артқа), индикатор — D13. Модельдегі плата секундына шамамен 1000 рет `loop()` өтеді.',
  'Bench wiring: the START button on D2 and the EMERGENCY button on D3 connect the pin to GND, so `INPUT_PULLUP` is on and a pressed button reads `LOW`. The belt driver is D9 (`HIGH` — the belt runs), direction is D8 (`HIGH` — backwards), the indicator is D13. The board in the model makes about 1000 `loop()` passes a second.',
)

export const A02: ModuleSrc = {
  code: 'A02',
  family: 'arduino',
  track: 'ard-lab-a02',
  icon: 'Timer',
  color: 'var(--blk-control)',
  title: L('Время и конечные автоматы', 'Уақыт және соңғы автоматтар', 'Time and state machines'),
  description: L(
    'Контроллер конвейера на Arduino Uno: почему delay мешает кнопкам, интервалы по millis(), дрейф и переполнение счётчика, фронты и дребезг, короткое и долгое нажатие, таблица состояний, аварийная остановка и проект «Контроллер конвейера».',
    'Arduino Uno-дағы конвейер контроллері: неге delay түймелерге кедергі, millis() бойынша аралықтар, санауыштың ығысуы мен толуы, фронттар мен дірілдеу, қысқа және ұзақ басу, күйлер кестесі, апаттық тоқтату және «Конвейер контроллері» жобасы.',
    'A conveyor controller on Arduino Uno: why delay gets in the way of buttons, millis() intervals, drift and counter overflow, edges and bounce, short and long presses, a state table, an emergency stop and the “Conveyor controller” project.',
  ),
  prerequisites: [],
  after: ['ard-lab-a01'],
  route: L('Arduino: от кнопки до автомата', 'Arduino: түймеден автоматқа дейін', 'Arduino: from a button to a state machine'),
  units: [L('Время без блокировки', 'Бұғаттаусыз уақыт', 'Time without blocking'), L('Кнопки и события', 'Түймелер мен оқиғалар', 'Buttons and events'), L('Автомат и проект', 'Автомат және жоба', 'The state machine and the project')],
  sim: 'conveyor: скетч Arduino Uno (C++-подмножество, int 16 бит, unsigned long 32 бит) на модели платы ~1000 проходов loop()/с; кнопки D2/D3 с INPUT_PULLUP и детерминированным дребезгом (участки 1–4 мс), лента D9, реверс D8, светодиод D13; millis() может стартовать у 4294967295; измерения по моментам смены выводов с точностью мкс',
  project: { pass: 'Короткие нажатия (на отпускании, после антидребезга) включают и выключают ленту, удержание ≥ 1 с один раз меняет направление, аварийная кнопка гасит ленту ≤ 20 мс и держит её выключенной, светодиод мигает по 250 мс — в обычном режиме, у переполнения millis() и при дребезге 15 мс', catch: 'Скетч без антидребезга и с «millis() >= blinkAt + 250» даёт лишние переключения ленты при дребезге, не держит аварию и ломает мигание у переполнения' },
  lessons: [
    // 1
    {
      title: L('Почему delay мешает кнопке', 'Неге delay түймеге кедергі', 'Why delay blocks a button'),
      goal: L('Измерить, как долго скетч с delay не смотрит на кнопку, и переписать мигание так, чтобы ни одно нажатие не терялось.', 'delay бар скетч түймеге қанша уақыт қарамайтынын өлшеу және ешбір басу жоғалмайтындай жыпылықтауды қайта жазу.', 'Measure how long a sketch with delay does not look at the button and rewrite the blinking so no press is lost.'),
      summary: L('Пока идёт delay(500), loop() стоит и кнопку никто не читает. Проверка «пора ли?» по millis() оставляет loop() свободным: кнопка читается каждую миллисекунду.', 'delay(500) жүріп жатқанда loop() тұрады және түймені ешкім оқымайды. millis() бойынша «уақыты келді ме?» тексеруі loop()-ты бос қалдырады: түйме әр миллисекунд сайын оқылады.', 'While delay(500) runs, loop() stands still and nobody reads the button. A millis() check “is it time yet?” keeps loop() free: the button is read every millisecond.'),
      minutes: 13,
      practice: 15,
      skills: ['microcontrollers', 'loops'],
      steps: [
        { id: 'wiring', type: 'theory', title: L('Стенд конвейера', 'Конвейер стенді', 'The conveyor bench'), body: L(
          `${WIRING.ru}\n\nСтартовый скетч мигает индикатором через \`delay(500)\` и после мигания один раз читает кнопку. Нажатие длится 150 мс. Если оно целиком попало внутрь паузы, плата его просто не увидела.\n\nВажная величина — **самый долгий промежуток между чтениями кнопки**, в миллисекундах. Если он больше длины нажатия, нажатия теряются.`,
          `${WIRING.kk}\n\nБастапқы скетч индикаторды \`delay(500)\` арқылы жыпылықтатады және жыпылықтаудан кейін түймені бір рет оқиды. Басу 150 мс созылады. Егер ол толығымен үзілістің ішіне түссе, плата оны көрмейді.\n\nМаңызды шама — **түймені оқулар арасындағы ең ұзақ аралық**, миллисекундпен. Ол басу ұзақтығынан үлкен болса, басулар жоғалады.`,
          `${WIRING.en}\n\nThe starting sketch blinks the indicator with \`delay(500)\` and reads the button once after the blink. A press lasts 150 ms. If it falls entirely inside a pause, the board simply does not see it.\n\nThe key quantity is **the longest gap between button reads**, in milliseconds. If it is longer than a press, presses get lost.`,
        ) },
        lab({
          id: 'blocked',
          mode: 'experiment',
          title: L('Четыре нажатия', 'Төрт басу', 'Four presses'),
          task: L('Оператор нажимает ПУСК 4 раза по 150 мс. Запусти скетч и посмотри, сколько раз переключилась лента. Затем перепиши мигание на millis(), чтобы лента переключилась 4 раза.', 'Оператор ІСКЕ ҚОСУ-ды 150 мс-тан 4 рет басады. Скетчті іске қосып, таспа неше рет ауысқанын қара. Содан кейін жыпылықтауды millis()-ке қайта жаз, сонда таспа 4 рет ауысады.', 'The operator presses START 4 times for 150 ms. Run the sketch and see how many times the belt switched. Then rewrite the blinking with millis() so the belt switches 4 times.'),
          scene: conv({ presses: PRESSES_1, duration: 6 }),
          program: prog(DELAY_BLINK),
          predict: { label: L('Сколько миллисекунд подряд кнопка не читается?', 'Түйме қатарынан неше миллисекунд оқылмайды?', 'For how many milliseconds in a row is the button not read?'), unit: 'ms', compare: 'readGapMs' },
          checks: [metric('readGapMs', { max: 20, fail: L('Кнопка всё ещё долго не читается: внутри loop() осталась длинная пауза.', 'Түйме әлі ұзақ оқылмайды: loop() ішінде ұзақ үзіліс қалды.', 'The button is still unread for long: a long pause remains in loop().') }), matchTruth('beltToggles', 'presses', { fail: L('Лента переключилась не на каждое нажатие.', 'Таспа әр басуға ауыспады.', 'The belt did not switch on every press.') })],
          hints: [
            L('Посмотри на измерение «самый долгий промежуток между чтениями» — около 1000 мс.', '«Оқулар арасындағы ең ұзақ аралық» өлшеміне қара — шамамен 1000 мс.', 'Look at the measurement “longest gap between reads” — about 1000 ms.'),
            L('Убери delay: запоминай момент последнего переключения в unsigned long last и сравнивай millis() - last с 500.', 'delay-ді алып таста: соңғы ауысу сәтін unsigned long last-қа жаз және millis() - last-ты 500-мен салыстыр.', 'Remove delay: store the moment of the last switch in unsigned long last and compare millis() - last with 500.'),
            L('if (millis() - last >= 500) { last = millis(); led = !led; digitalWrite(LED, led); } — а чтение кнопки оставь как есть.', 'if (millis() - last >= 500) { last = millis(); led = !led; digitalWrite(LED, led); } — ал түймені оқуды сол күйі қалдыр.', 'if (millis() - last >= 500) { last = millis(); led = !led; digitalWrite(LED, led); } — and keep the button reading as is.'),
          ],
          reference: cfg(millisBlink(500)),
          wrong: bad(DELAY_BLINK, L('delay(500) дважды за проход: кнопка читается раз в секунду, короткие нажатия теряются.', 'Бір өтуде екі рет delay(500): түйме секундына бір рет оқылады, қысқа басулар жоғалады.', 'Two delay(500) per pass: the button is read once a second, short presses are lost.')),
          wrongs: [bad(DELAY_BLINK_250, L('Короче пауза — меньше потерь, но 500 мс без чтения всё ещё длиннее нажатия в 150 мс.', 'Үзіліс қысқа — жоғалту аз, бірақ оқусыз 500 мс әлі де 150 мс басудан ұзақ.', 'A shorter pause loses less, but 500 ms without reading is still longer than a 150 ms press.'))],
          skill: 'microcontrollers',
        }),
        numberQuiz('gap', L('Скетч делает delay(300) и delay(300) за проход и читает кнопку один раз. Каков самый долгий промежуток между чтениями, мс?', 'Скетч бір өтуде delay(300) және delay(300) жасайды және түймені бір рет оқиды. Оқулар арасындағы ең ұзақ аралық қандай, мс?', 'A sketch does delay(300) and delay(300) per pass and reads the button once. What is the longest gap between reads, ms?'), 600, 5, L('мс', 'мс', 'ms'), L('300 + 300 = 600 мс (плюс доля миллисекунды на остальные строки). Нажатие короче 600 мс может целиком пропасть.', '300 + 300 = 600 мс (қалған жолдарға миллисекундтың бір бөлігі). 600 мс-тан қысқа басу толығымен жоғалуы мүмкін.', '300 + 300 = 600 ms (plus a fraction of a millisecond for other lines). A press shorter than 600 ms may vanish entirely.'), 'microcontrollers'),
        choice('why', L('Почему вариант с millis() не теряет нажатия?', 'Неге millis() нұсқасы басуларды жоғалтпайды?', 'Why does the millis() version not lose presses?'), [
          L('loop() ничего не ждёт и проходит примерно раз в миллисекунду, кнопка читается на каждом проходе', 'loop() ештеңе күтпейді және шамамен миллисекундта бір рет өтеді, түйме әр өтуде оқылады', 'loop() waits for nothing and passes about once a millisecond, the button is read on every pass'),
          L('millis() ускоряет плату', 'millis() платаны жылдамдатады', 'millis() speeds the board up'),
          L('millis() сам ловит нажатия', 'millis() басуларды өзі ұстайды', 'millis() catches presses by itself'),
        ], 0, L('millis() только сообщает время. Выигрыш в том, что пауза превратилась в проверку «пора ли?», а не в ожидание.', 'millis() тек уақытты хабарлайды. Пайда — үзіліс күту емес, «уақыты келді ме?» тексерісіне айналды.', 'millis() only reports the time. The gain is that the pause became a check “is it time?” instead of waiting.'), 'microcontrollers'),
      ],
    },
    // 2
    {
      title: L('Время с millis()', 'millis() арқылы уақыт', 'Time with millis()'),
      goal: L('Задать мигание с полупериодом 250 мс без delay и подтвердить его измерением, сохранив работу кнопки.', 'delay-сіз жарты периоды 250 мс жыпылықтауды беру және түйменің жұмысын сақтап, өлшеммен растау.', 'Set blinking with a 250 ms half-period without delay and confirm it by measurement while keeping the button working.'),
      summary: L('Полупериод — время между двумя переключениями светодиода; период вдвое длиннее. За 6 с при полупериоде 250 мс будет 24 переключения.', 'Жарты период — жарықдиодтың екі ауысуы арасындағы уақыт; период екі есе ұзақ. Жарты период 250 мс болса, 6 с ішінде 24 ауысу болады.', 'The half-period is the time between two LED switches; the period is twice as long. In 6 s at a 250 ms half-period there are 24 switches.'),
      minutes: 12,
      practice: 15,
      skills: ['microcontrollers', 'variables'],
      steps: [
        { id: 'units', type: 'theory', title: L('Период и полупериод', 'Период және жарты период', 'Period and half-period'), body: L(
          'Светодиод мигает **2 раза в секунду** — это период 500 мс: 250 мс горит и 250 мс не горит. В скетче сравнивают время с **полупериодом**: каждые 250 мс состояние меняется.\n\n`millis()` возвращает миллисекунды с запуска платы как `unsigned long` (0…4294967295). Переменная момента тоже должна быть `unsigned long`.\n\nИзмерение «полупериод светодиода» — медиана промежутков между переключениями D13 в миллисекундах.',
          'Жарықдиод **секундына 2 рет** жыпылықтайды — бұл 500 мс период: 250 мс жанады және 250 мс сөнеді. Скетчте уақытты **жарты периодпен** салыстырады: әр 250 мс сайын күй ауысады.\n\n`millis()` плата қосылғаннан бергі миллисекундтарды `unsigned long` (0…4294967295) ретінде қайтарады. Сәт айнымалысы да `unsigned long` болуы керек.\n\n«Жарықдиодтың жарты периоды» өлшемі — D13 ауысулары арасындағы аралықтардың медианасы, миллисекундпен.',
          'The LED blinks **twice a second** — a 500 ms period: 250 ms on and 250 ms off. The sketch compares time with the **half-period**: the state changes every 250 ms.\n\n`millis()` returns milliseconds since the board started as an `unsigned long` (0…4294967295). The moment variable must be `unsigned long` too.\n\nThe “LED half-period” measurement is the median gap between D13 switches in milliseconds.',
        ) },
        lab({
          id: 'blink-250',
          title: L('Два мигания в секунду', 'Секундына екі жыпылықтау', 'Two blinks a second'),
          task: L('Сделай мигание 2 раза в секунду (полупериод 250 мс), кнопка ПУСК должна по-прежнему переключать ленту на каждое нажатие.', 'Секундына 2 рет жыпылықтау жаса (жарты период 250 мс), ІСКЕ ҚОСУ түймесі бұрынғыдай әр басуда таспаны ауыстыруы керек.', 'Make the LED blink twice a second (250 ms half-period); START must still switch the belt on every press.'),
          scene: conv({ presses: PRESSES_1, duration: 6 }),
          program: prog(millisBlink(1000)),
          predict: { label: L('Сколько переключений светодиода будет за 6 с после исправления?', 'Түзеткеннен кейін 6 с ішінде жарықдиод неше рет ауысады?', 'How many LED switches will there be in 6 s after the fix?'), compare: 'ledToggles' },
          checks: [metric('ledHalfMs', { min: 245, max: 255, fail: L('Полупериод не 250 мс.', 'Жарты период 250 мс емес.', 'The half-period is not 250 ms.') }), matchTruth('beltToggles', 'presses')],
          hints: [
            L('Сейчас HALF = 1000: светодиод меняется раз в секунду.', 'Қазір HALF = 1000: жарықдиод секундына бір рет ауысады.', 'Now HALF = 1000: the LED changes once a second.'),
            L('2 мигания в секунду — период 500 мс. В скетче сравнивают с полупериодом.', 'Секундына 2 жыпылықтау — период 500 мс. Скетчте жарты периодпен салыстырады.', 'Two blinks a second is a 500 ms period. The sketch compares with the half-period.'),
            L('const unsigned long HALF = 250;', 'const unsigned long HALF = 250;', 'const unsigned long HALF = 250;'),
          ],
          reference: cfg(millisBlink(250)),
          wrong: bad(millisBlink(500), L('500 мс — это период, а скетч сравнивает с полупериодом: мигание вдвое медленнее.', '500 мс — бұл период, ал скетч жарты периодпен салыстырады: жыпылықтау екі есе баяу.', '500 ms is the period, but the sketch compares with the half-period: blinking is twice as slow.')),
          wrongs: [bad(DELAY_BLINK_250, L('Мигание через delay(250) верное по времени, но кнопка теряет нажатия.', 'delay(250) арқылы жыпылықтау уақыт бойынша дұрыс, бірақ түйме басуларды жоғалтады.', 'Blinking with delay(250) has the right timing, but the button loses presses.'))],
          skill: 'microcontrollers',
        }),
        numberQuiz('toggles', L('Полупериод 125 мс. Сколько переключений светодиода за 3 с?', 'Жарты период 125 мс. 3 с ішінде жарықдиод неше рет ауысады?', 'The half-period is 125 ms. How many LED switches in 3 s?'), 24, 0, undefined, L('3000 мс / 125 мс = 24 переключения (12 полных миганий).', '3000 мс / 125 мс = 24 ауысу (12 толық жыпылықтау).', '3000 ms / 125 ms = 24 switches (12 full blinks).'), 'variables'),
        choice('type', L('Какой тип нужен переменной last, где хранится момент из millis()?', 'millis()-тен алынған сәт сақталатын last айнымалысына қандай тип керек?', 'Which type does last, holding a moment from millis(), need?'), [
          L('unsigned long', 'unsigned long', 'unsigned long'),
          L('int', 'int', 'int'),
          L('float', 'float', 'float'),
        ], 0, L('На Uno int — 16 бит (до 32767 мс, это 33 с). millis() — 32-битный беззнаковый, его хранят в unsigned long.', 'Uno-да int — 16 бит (32767 мс-қа дейін, бұл 33 с). millis() — 32 биттік таңбасыз, оны unsigned long-та сақтайды.', 'On Uno int is 16 bits (up to 32767 ms, that is 33 s). millis() is 32-bit unsigned and is kept in unsigned long.'), 'variables'),
      ],
    },
    // 3
    {
      title: L('Интервал через разность', 'Айырма арқылы аралық', 'An interval by subtraction'),
      goal: L('Найти, почему мигание с «last = millis()» медленнее заданного при долгом проходе loop(), и убрать накопление ошибки.', 'loop() өтуі ұзақ болғанда «last = millis()» бар жыпылықтау неге берілгеннен баяу екенін табу және қатенің жиналуын жою.', 'Find why blinking with “last = millis()” is slower than set when a loop() pass is long, and remove the accumulating error.'),
      summary: L('«last = millis()» отсчитывает новый интервал от момента, когда проверку заметили, и опоздание каждый раз добавляется. «last += интервал» держит расписание: средний интервал ровно заданный.', '«last = millis()» жаңа аралықты тексеру байқалған сәттен санайды, кешігу әр жолы қосылады. «last += аралық» кестені сақтайды: орташа аралық дәл берілген.', '“last = millis()” starts the new interval from the moment the check was noticed, and the lateness adds up every time. “last += interval” keeps the schedule: the mean interval is exactly as set.'),
      minutes: 13,
      practice: 16,
      skills: ['microcontrollers', 'variables'],
      steps: [
        { id: 'drift-why', type: 'theory', title: L('Откуда берётся опоздание', 'Кешігу қайдан шығады', 'Where the lateness comes from'), body: L(
          'Теперь в loop() есть работа: датчик веса читается **7 мс**. Значит, один проход длится около **8 мс**, и проверка «прошло 100 мс?» срабатывает с опозданием от 0 до 8 мс.\n\nС `last = millis()` следующий интервал начинается от момента опоздания: опоздания складываются, среднее ≈ 104 мс, за 6 с — 57 переключений вместо 60.\n\nС `last += HALF` моменты идут по расписанию 100, 200, 300 мс…: отдельный интервал может быть 96 или 104 мс, но **среднее — 100 мс**.',
          'Енді loop()-та жұмыс бар: салмақ датчигі **7 мс** оқылады. Демек, бір өту шамамен **8 мс** созылады, және «100 мс өтті ме?» тексерісі 0-ден 8 мс-қа дейін кешігіп іске қосылады.\n\n`last = millis()` болғанда келесі аралық кешігу сәтінен басталады: кешігулер қосылады, орташа ≈ 104 мс, 6 с ішінде 60 емес, 57 ауысу.\n\n`last += HALF` болғанда сәттер 100, 200, 300 мс… кестесімен жүреді: жеке аралық 96 немесе 104 мс болуы мүмкін, бірақ **орташасы — 100 мс**.',
          'Now loop() does work: the weight sensor takes **7 ms** to read. So one pass lasts about **8 ms**, and the check “have 100 ms passed?” fires 0 to 8 ms late.\n\nWith `last = millis()` the next interval starts from the late moment: the delays add up, the mean is ≈ 104 ms, 57 switches in 6 s instead of 60.\n\nWith `last += HALF` the moments follow the schedule 100, 200, 300 ms…: one interval may be 96 or 104 ms, but **the mean is 100 ms**.',
        ) },
        lab({
          id: 'drift',
          mode: 'experiment',
          title: L('Среднее ровно 100 мс', 'Орташасы дәл 100 мс', 'A mean of exactly 100 ms'),
          task: L('Полупериод задан 100 мс, но в loop() есть работа 7 мс. Измерь средний промежуток между переключениями и исправь скетч, чтобы среднее было 100 ± 0,5 мс.', 'Жарты период 100 мс берілген, бірақ loop()-та 7 мс жұмыс бар. Ауысулар арасындағы орташа аралықты өлше және орташа 100 ± 0,5 мс болатындай скетчті түзет.', 'The half-period is set to 100 ms, but loop() has 7 ms of work. Measure the mean gap between switches and fix the sketch so the mean is 100 ± 0.5 ms.'),
          scene: conv({ presses: PRESSES_1, duration: 6 }),
          program: prog(millisBlink(100, 'last = millis();', WORK)),
          predict: { label: L('Средний промежуток между переключениями сейчас, мс', 'Қазір ауысулар арасындағы орташа аралық, мс', 'The mean gap between switches now, ms'), unit: 'ms', compare: 'ledMeanMs' },
          checks: [metric('ledMeanMs', { min: 99.5, max: 100.5, fail: L('Среднее не 100 мс: опоздания копятся.', 'Орташа 100 мс емес: кешігулер жиналады.', 'The mean is not 100 ms: the delays accumulate.') }), metric('ledToggles', { min: 59 }), matchTruth('beltToggles', 'presses')],
          hints: [
            L('Сравни: средний промежуток ≈ 104 мс, а должен быть 100.', 'Салыстыр: орташа аралық ≈ 104 мс, ал 100 болуы керек.', 'Compare: the mean gap is ≈ 104 ms, it should be 100.'),
            L('Новый интервал должен начинаться от запланированного момента, а не от момента, когда проверку заметили.', 'Жаңа аралық тексеру байқалған сәттен емес, жоспарланған сәттен басталуы керек.', 'The new interval must start from the planned moment, not from when the check was noticed.'),
            L('Замени last = millis(); на last += HALF;', 'last = millis(); жолын last += HALF; деп ауыстыр', 'Replace last = millis(); with last += HALF;'),
          ],
          reference: cfg(millisBlink(100, 'last += HALF;', WORK)),
          wrong: bad(millisBlink(100, 'last = millis();', WORK), L('Каждый интервал начинается с опозданием до 8 мс, среднее ≈ 104 мс.', 'Әр аралық 8 мс-қа дейін кешігіп басталады, орташа ≈ 104 мс.', 'Each interval starts up to 8 ms late; the mean is ≈ 104 ms.')),
          wrongs: [bad(millisBlink(96, 'last = millis();', WORK), L('Подгонка числа под одну скорость loop(): при другой работе в loop() среднее снова уйдёт.', 'Санды бір loop() жылдамдығына икемдеу: loop()-тағы басқа жұмыста орташа қайта ығысады.', 'Tuning the number to one loop() speed: with other work in loop() the mean drifts again.'))],
          skill: 'microcontrollers',
        }),
        numberQuiz('lost', L('Полупериод 100 мс, среднее с опозданиями 104 мс. Сколько переключений «потеряется» за 52 с по сравнению с расписанием?', 'Жарты период 100 мс, кешігулермен орташа 104 мс. Кестемен салыстырғанда 52 с ішінде неше ауысу «жоғалады»?', 'Half-period 100 ms, the mean with delays is 104 ms. How many switches are “lost” in 52 s compared with the schedule?'), 20, 0, undefined, L('По расписанию 52000 / 100 = 520, на деле 52000 / 104 = 500. Разница 20 переключений — часы на таком таймере отстанут.', 'Кесте бойынша 52000 / 100 = 520, шын мәнінде 52000 / 104 = 500. Айырма 20 ауысу — мұндай таймердегі сағат қалып қояды.', 'By the schedule 52000 / 100 = 520, in fact 52000 / 104 = 500. 20 switches apart — a clock on such a timer falls behind.'), 'variables'),
      ],
    },
    // 4
    {
      title: L('Переполнение millis()', 'millis() толып кетуі', 'millis() overflow'),
      goal: L('Объяснить, что происходит с millis() через 49,7 суток, и написать сравнение интервала, которое верно и до, и после переполнения.', '49,7 тәуліктен кейін millis()-пен не болатынын түсіндіру және толуға дейін де, кейін де дұрыс аралық салыстыруын жазу.', 'Explain what happens to millis() after 49.7 days and write an interval comparison that is right both before and after overflow.'),
      summary: L('unsigned long считает до 4294967295 и начинает с нуля. Разность «millis() − last» в беззнаковой арифметике всё равно равна прошедшему времени: 24 − 4294967280 = 40 мс. А «millis() >= last + 500» ломается, потому что переполняется сумма.', 'unsigned long 4294967295-ке дейін санайды және нөлден басталады. Таңбасыз арифметикадағы «millis() − last» айырмасы бәрібір өткен уақытқа тең: 24 − 4294967280 = 40 мс. Ал «millis() >= last + 500» бұзылады, себебі қосынды толып кетеді.', 'unsigned long counts up to 4294967295 and starts from zero. The difference “millis() − last” in unsigned arithmetic still equals the elapsed time: 24 − 4294967280 = 40 ms. But “millis() >= last + 500” breaks because the sum overflows.'),
      minutes: 13,
      practice: 17,
      skills: ['microcontrollers', 'variables'],
      steps: [
        { id: 'wrap', type: 'theory', title: L('Контрольный опыт: 4294967280 → 24', 'Бақылау тәжірибесі: 4294967280 → 24', 'Control experiment: 4294967280 → 24'), body: L(
          'Счётчик `millis()` — 32-битный: после **4294967295 мс** (≈ 49,7 суток) он снова 0. В опыте плата стартует, когда до переполнения осталось 2,3 с.\n\nПусть `last = 4294967280`, а теперь `millis() = 24`. Беззнаковая разность: `24 − 4294967280 = 40` (по модулю 2³²). Прошло **40 мс** — верно.\n\nСумма `last + 500 = 4294967780` не помещается и превращается в **484**. Условие `millis() >= last + 500` вдруг истинно сразу — светодиод начинает переключаться на каждом проходе.',
          '`millis()` санауышы — 32 биттік: **4294967295 мс**-тан (≈ 49,7 тәулік) кейін қайтадан 0. Тәжірибеде плата толуға 2,3 с қалғанда іске қосылады.\n\n`last = 4294967280`, ал қазір `millis() = 24` болсын. Таңбасыз айырма: `24 − 4294967280 = 40` (2³² модулі бойынша). **40 мс** өтті — дұрыс.\n\n`last + 500 = 4294967780` қосындысы сыймайды және **484**-ке айналады. `millis() >= last + 500` шарты бірден ақиқат болады — жарықдиод әр өтуде ауыса бастайды.',
          'The `millis()` counter is 32-bit: after **4294967295 ms** (≈ 49.7 days) it is 0 again. In the experiment the board starts 2.3 s before the overflow.\n\nLet `last = 4294967280` and now `millis() = 24`. The unsigned difference: `24 − 4294967280 = 40` (modulo 2³²). **40 ms** have passed — correct.\n\nThe sum `last + 500 = 4294967780` does not fit and becomes **484**. The condition `millis() >= last + 500` is suddenly true at once — the LED starts switching on every pass.',
        ) },
        numberQuiz('wrap40', L('last = 4294967280, millis() = 24. Чему равно millis() − last в unsigned long, мс?', 'last = 4294967280, millis() = 24. unsigned long-тағы millis() − last неге тең, мс?', 'last = 4294967280, millis() = 24. What is millis() − last in unsigned long, ms?'), 40, 0, L('мс', 'мс', 'ms'), L('4294967296 − 4294967280 + 24 = 40. Беззнаковое вычитание «перешагивает» через ноль правильно.', '4294967296 − 4294967280 + 24 = 40. Таңбасыз азайту нөл арқылы дұрыс «аттап өтеді».', '4294967296 − 4294967280 + 24 = 40. Unsigned subtraction steps over zero correctly.'), 'variables'),
        lab({
          id: 'overflow',
          mode: 'experiment',
          title: L('Мигание через переполнение', 'Толу арқылы жыпылықтау', 'Blinking across the overflow'),
          task: L('Светодиод должен переключаться каждые 500 мс и в обычный день, и в момент переполнения. Найди строку, которая ломается, и перепиши условие.', 'Жарықдиод әдеттегі күні де, толу сәтінде де әр 500 мс сайын ауысуы керек. Бұзылатын жолды тауып, шартты қайта жаз.', 'The LED must switch every 500 ms both on a normal day and at the moment of overflow. Find the line that breaks and rewrite the condition.'),
          scene: conv({ duration: 5 }),
          variants: [{ startMs: 4294965000 }, { startMs: 1000 }],
          variantLabels: [L('Старт у переполнения', 'Толу маңында бастау', 'Start near overflow'), L('Обычный старт', 'Әдеттегі бастау', 'Normal start')],
          program: prog(OVERFLOW('millis() >= last + 500')),
          predict: { label: L('Самый короткий промежуток между переключениями у переполнения, мс', 'Толу маңындағы ауысулар арасындағы ең қысқа аралық, мс', 'The shortest gap between switches near overflow, ms'), unit: 'ms', compare: 'ledMinMs' },
          checks: [metric('ledMinMs', { min: 495, fail: L('Есть слишком частые переключения — условие ломается у переполнения.', 'Тым жиі ауысулар бар — шарт толу маңында бұзылады.', 'Some switches are far too frequent — the condition breaks at the overflow.') }), metric('ledMaxMs', { max: 505 })],
          hints: [
            L('Открой вкладку «Старт у переполнения»: что делает светодиод около 2,3 с?', '«Толу маңында бастау» қойындысын аш: жарықдиод 2,3 с маңында не істейді?', 'Open “Start near overflow”: what does the LED do around 2.3 s?'),
            L('last + 500 переполняется и становится маленьким числом.', 'last + 500 толып кетіп, кіші санға айналады.', 'last + 500 overflows and becomes a small number.'),
            L('Сравнивай разность: if (millis() - last >= 500)', 'Айырманы салыстыр: if (millis() - last >= 500)', 'Compare the difference: if (millis() - last >= 500)'),
          ],
          reference: cfg(OVERFLOW('millis() - last >= 500')),
          wrong: bad(OVERFLOW('millis() >= last + 500'), L('Сумма last + 500 переполняется, и условие истинно на каждом проходе почти 0,3 с.', 'last + 500 қосындысы толып кетеді, шарт шамамен 0,3 с бойы әр өтуде ақиқат.', 'The sum last + 500 overflows and the condition is true on every pass for almost 0.3 s.')),
          wrongs: [bad(OVERFLOW('last + 500 <= millis()'), L('Та же сумма, просто записанная в другом порядке.', 'Сол қосынды, тек басқа ретпен жазылған.', 'The same sum, only written in another order.'))],
          skill: 'microcontrollers',
        }),
      ],
    },
    // 5
    {
      title: L('Событие нажатия: фронт', 'Басу оқиғасы: фронт', 'A press event: the edge'),
      goal: L('Отличить состояние кнопки «нажата» от события «нажали» и посчитать нажатия по фронту HIGH → LOW.', '«басулы» түйме күйін «басты» оқиғасынан ажырату және басуларды HIGH → LOW фронты бойынша санау.', 'Tell the state “pressed” from the event “was pressed” and count presses by the HIGH → LOW edge.'),
      summary: L('Пока кнопку держат 200 мс, loop() видит LOW около 200 раз. Событие — это только переход: прошлое чтение HIGH, текущее LOW.', 'Түймені 200 мс ұстағанда loop() LOW-ды шамамен 200 рет көреді. Оқиға — тек ауысу: алдыңғы оқу HIGH, ағымдағы LOW.', 'While the button is held for 200 ms, loop() sees LOW about 200 times. The event is only the transition: the previous read is HIGH, the current one LOW.'),
      minutes: 12,
      practice: 14,
      skills: ['microcontrollers', 'conditions'],
      steps: [
        { id: 'edge', type: 'theory', title: L('Состояние и событие', 'Күй және оқиға', 'State and event'), body: L(
          '**Состояние** — что сейчас: `digitalRead(BTN) == LOW` (кнопка нажата). **Событие** — что изменилось: было `HIGH`, стало `LOW`. Это **фронт** нажатия.\n\nДля фронта храним прошлое чтение `prev` и сравниваем: `b == LOW && prev == HIGH`. В конце прохода `prev = b`.\n\nВ опыте 5 нажатий длиной 0,15–0,6 с, без дребезга. Монитор порта печатает счётчик после каждого засчитанного нажатия.',
          '**Күй** — қазір не: `digitalRead(BTN) == LOW` (түйме басулы). **Оқиға** — не өзгерді: `HIGH` болды, `LOW` болды. Бұл басудың **фронты**.\n\nФронт үшін алдыңғы оқуды `prev` сақтаймыз және салыстырамыз: `b == LOW && prev == HIGH`. Өтудің соңында `prev = b`.\n\nТәжірибеде ұзақтығы 0,15–0,6 с 5 басу бар, дірілдеусіз. Порт мониторы әр есептелген басудан кейін санауышты басады.',
          'The **state** is what is now: `digitalRead(BTN) == LOW` (the button is pressed). The **event** is what changed: it was `HIGH`, now `LOW`. That is the press **edge**.\n\nFor the edge keep the previous read `prev` and compare: `b == LOW && prev == HIGH`. At the end of the pass `prev = b`.\n\nThe experiment has 5 presses of 0.15–0.6 s, without bounce. The serial monitor prints the counter after each counted press.',
        ) },
        lab({
          id: 'edges',
          title: L('Счётчик нажатий', 'Басулар санауышы', 'A press counter'),
          task: L('Скетч считает нажатия, но монитор показывает сотни. Исправь так, чтобы на каждое из 5 нажатий печаталось ровно одно число: 1, 2, 3, 4, 5.', 'Скетч басуларды санайды, бірақ монитор жүздеген санды көрсетеді. 5 басудың әрқайсысына дәл бір сан басылатындай түзет: 1, 2, 3, 4, 5.', 'The sketch counts presses but the monitor shows hundreds. Fix it so each of the 5 presses prints exactly one number: 1, 2, 3, 4, 5.'),
          scene: conv({ presses: PRESSES_5, duration: 6 }),
          program: prog(COUNT_LEVEL),
          predict: { label: L('Какое последнее число напечатает стартовый скетч?', 'Бастапқы скетч қандай соңғы санды басады?', 'What last number will the starting sketch print?'), compare: 'lastPrinted' },
          checks: [matchTruth('lastPrinted', 'presses', { fail: L('Последнее число не равно числу нажатий.', 'Соңғы сан басулар санына тең емес.', 'The last number is not the number of presses.') }), matchTruth('printed', 'presses')],
          hints: [
            L('Условие «кнопка нажата» истинно на каждом проходе, пока её держат.', '«Түйме басулы» шарты оны ұстап тұрғанда әр өтуде ақиқат.', 'The condition “the button is pressed” is true on every pass while it is held.'),
            L('Нужно прошлое чтение: заведи int prev = HIGH; и в конце loop() — prev = b;', 'Алдыңғы оқу керек: int prev = HIGH; енгіз және loop() соңында — prev = b;', 'You need the previous read: add int prev = HIGH; and at the end of loop() — prev = b;'),
            L('int b = digitalRead(BTN); if (b == LOW && prev == HIGH) { count++; Serial.println(count); } prev = b;', 'int b = digitalRead(BTN); if (b == LOW && prev == HIGH) { count++; Serial.println(count); } prev = b;', 'int b = digitalRead(BTN); if (b == LOW && prev == HIGH) { count++; Serial.println(count); } prev = b;'),
          ],
          reference: cfg(COUNT_EDGE),
          wrong: bad(COUNT_LEVEL, L('Считается состояние, а не событие: каждая миллисекунда удержания — новое «нажатие».', 'Оқиға емес, күй саналады: ұстаудың әр миллисекунды — жаңа «басу».', 'The state is counted, not the event: each millisecond of holding is a new “press”.')),
          wrongs: [bad(countEdge('b != prev'), L('Любая смена уровня — и нажатие, и отпускание — засчитывается: вдвое больше.', 'Деңгейдің кез келген өзгерісі — басу да, жіберу де — есептеледі: екі есе көп.', 'Any level change — press and release — is counted: twice as many.'))],
          skill: 'conditions',
        }),
        choice('release', L('Какое условие ловит момент ОТПУСКАНИЯ кнопки с INPUT_PULLUP?', 'INPUT_PULLUP бар түймені ЖІБЕРУ сәтін қай шарт ұстайды?', 'Which condition catches the RELEASE of an INPUT_PULLUP button?'), [
          L('b == HIGH && prev == LOW', 'b == HIGH && prev == LOW', 'b == HIGH && prev == LOW'),
          L('b == LOW && prev == HIGH', 'b == LOW && prev == HIGH', 'b == LOW && prev == HIGH'),
          L('b == HIGH', 'b == HIGH', 'b == HIGH'),
        ], 0, L('Отпущенная кнопка с подтяжкой читается HIGH, значит отпускание — переход LOW → HIGH.', 'Тартқышы бар жіберілген түйме HIGH оқылады, демек жіберу — LOW → HIGH ауысуы.', 'A released pull-up button reads HIGH, so the release is the LOW → HIGH transition.'), 'conditions'),
      ],
    },
    // 6
    {
      title: L('Дребезг контактов', 'Түйіспелердің дірілдеуі', 'Contact bounce'),
      goal: L('Увидеть, как дребезг превращает одно нажатие в несколько, и принять новое состояние кнопки только после 20 мс стабильности.', 'Дірілдеу бір басуды бірнешеуге қалай айналдыратынын көру және түйменің жаңа күйін тек 20 мс тұрақтылықтан кейін қабылдау.', 'See how bounce turns one press into several and accept a new button state only after 20 ms of stability.'),
      summary: L('Механический контакт несколько миллисекунд «прыгает» между HIGH и LOW. Антидребезг ждёт, пока уровень не меняется дольше всего дребезга (здесь 20 мс > 10 мс), и только тогда засчитывает событие.', 'Механикалық түйіспе бірнеше миллисекунд HIGH пен LOW арасында «секіреді». Дірілге қарсы өңдеу деңгей бүкіл дірілдеуден ұзақ өзгермегенше күтеді (мұнда 20 мс > 10 мс), содан кейін ғана оқиғаны есептейді.', 'A mechanical contact “jumps” between HIGH and LOW for a few milliseconds. Debouncing waits until the level stays unchanged longer than the whole bounce (here 20 ms > 10 ms) and only then counts the event.'),
      minutes: 13,
      practice: 16,
      skills: ['microcontrollers', 'signals'],
      steps: [
        { id: 'bounce', type: 'theory', title: L('Что такое дребезг', 'Дірілдеу деген не', 'What bounce is'), body: L(
          'В этом опыте после нажатия и после отпускания контакт **10 мс** прыгает: участки по 1–4 мс то LOW, то HIGH. Фронт-детектор из прошлого урока видит много фронтов на одно нажатие.\n\nАнтидребезг по времени: запоминаем момент последнего изменения сырого уровня `changedAt`. Новое **устойчивое** состояние `stable` принимаем, только если уровень не менялся `DEBOUNCE = 20` мс.\n\nПорог должен быть больше самого длинного дребезга, но меньше самого короткого нажатия (150 мс).',
          'Бұл тәжірибеде басқаннан кейін және жібергеннен кейін түйіспе **10 мс** секіреді: 1–4 мс бөліктер бірде LOW, бірде HIGH. Алдыңғы сабақтағы фронт детекторы бір басуға көп фронт көреді.\n\nУақыт бойынша дірілге қарсы өңдеу: шикі деңгейдің соңғы өзгеру сәтін `changedAt` есте сақтаймыз. Жаңа **тұрақты** күйді `stable` деңгей `DEBOUNCE = 20` мс өзгермеген жағдайда ғана қабылдаймыз.\n\nШек ең ұзақ дірілдеуден үлкен, бірақ ең қысқа басудан (150 мс) кіші болуы керек.',
          'In this experiment, after the press and after the release the contact jumps for **10 ms**: runs of 1–4 ms of LOW, then HIGH. The edge detector from the previous lesson sees many edges per press.\n\nTime-based debouncing: remember the moment of the last raw change `changedAt`. Accept a new **stable** state `stable` only if the level has not changed for `DEBOUNCE = 20` ms.\n\nThe threshold must be longer than the longest bounce but shorter than the shortest press (150 ms).',
        ) },
        lab({
          id: 'debounce',
          mode: 'experiment',
          title: L('Одно нажатие — одно число', 'Бір басу — бір сан', 'One press, one number'),
          task: L('Те же 5 нажатий, но теперь с дребезгом 10 мс. Фронт-детектор насчитал лишнее. Добавь антидребезг, чтобы монитор показал 1…5.', 'Сол 5 басу, бірақ енді 10 мс дірілдеумен. Фронт детекторы артық санады. Монитор 1…5 көрсететіндей дірілге қарсы өңдеу қос.', 'The same 5 presses, now with 10 ms of bounce. The edge detector counted extra. Add debouncing so the monitor shows 1…5.'),
          scene: conv({ presses: PRESSES_6, duration: 6 }),
          program: prog(COUNT_EDGE),
          predict: { label: L('Сколько нажатий насчитает фронт-детектор без антидребезга?', 'Дірілге қарсы өңдеусіз фронт детекторы неше басу санайды?', 'How many presses will the edge detector count without debouncing?'), compare: 'lastPrinted' },
          checks: [matchTruth('lastPrinted', 'presses', { fail: L('Число не совпало с нажатиями: дребезг всё ещё проходит.', 'Сан басулармен сәйкес келмеді: дірілдеу әлі өтеді.', 'The number does not match the presses: bounce still gets through.') }), matchTruth('printed', 'presses')],
          hints: [
            L('Сколько фронтов видно на графике кнопки в первые 10 мс нажатия?', 'Басудың алғашқы 10 мс-інде түйме графигінде неше фронт көрінеді?', 'How many edges are visible on the button graph in the first 10 ms of a press?'),
            L('Запоминай changedAt при каждом изменении сырого уровня и принимай stable, когда millis() - changedAt >= 20.', 'Шикі деңгейдің әр өзгерісінде changedAt-ты сақта және millis() - changedAt >= 20 болғанда stable-ды қабылда.', 'Store changedAt on every raw change and accept stable when millis() - changedAt >= 20.'),
            L('Считай только когда новое stable == LOW. Шаблон: if (raw != lastRaw) { lastRaw = raw; changedAt = millis(); } if (millis() - changedAt >= 20 && raw != stable) { stable = raw; if (stable == LOW) { … } }', 'Жаңа stable == LOW болғанда ғана сана. Үлгі: if (raw != lastRaw) { lastRaw = raw; changedAt = millis(); } if (millis() - changedAt >= 20 && raw != stable) { stable = raw; if (stable == LOW) { … } }', 'Count only when the new stable == LOW. Template: if (raw != lastRaw) { lastRaw = raw; changedAt = millis(); } if (millis() - changedAt >= 20 && raw != stable) { stable = raw; if (stable == LOW) { … } }'),
          ],
          reference: cfg(countDebounced(20)),
          wrong: bad(COUNT_EDGE, L('Каждый скачок дребезга — новый фронт HIGH → LOW.', 'Дірілдеудің әр секірісі — жаңа HIGH → LOW фронты.', 'Every bounce jump is a new HIGH → LOW edge.')),
          wrongs: [bad(countDebounced(2), L('2 мс короче участков дребезга (до 4 мс): часть скачков принимается за нажатие.', '2 мс дірілдеу бөліктерінен (4 мс-қа дейін) қысқа: секірістердің бір бөлігі басу деп қабылданады.', '2 ms is shorter than bounce runs (up to 4 ms): some jumps are taken for presses.'))],
          alt: [cfg(COUNT_DELAY)],
          skill: 'signals',
        }),
        numberQuiz('window', L('Дребезг до 10 мс, самое короткое нажатие 150 мс. Какое наибольшее целое DEBOUNCE (мс) ещё не потеряет нажатие, если нажатие засчитывается после DEBOUNCE стабильности?', 'Дірілдеу 10 мс-қа дейін, ең қысқа басу 150 мс. Басу DEBOUNCE тұрақтылығынан кейін есептелсе, қай ең үлкен бүтін DEBOUNCE (мс) басуды әлі жоғалтпайды?', 'Bounce lasts up to 10 ms, the shortest press is 150 ms. What largest whole DEBOUNCE (ms) still does not lose a press, if the press counts after DEBOUNCE of stability?'), 139, 1, L('мс', 'мс', 'ms'), L('Стабильная часть нажатия: 150 − 10 = 140 мс. Порог должен успеть: DEBOUNCE < 140, то есть до 139 мс. Обычно берут 20–50 мс с запасом с обеих сторон.', 'Басудың тұрақты бөлігі: 150 − 10 = 140 мс. Шек үлгеруі керек: DEBOUNCE < 140, яғни 139 мс-қа дейін. Әдетте екі жағынан қор қалдырып 20–50 мс алады.', 'The stable part of the press: 150 − 10 = 140 ms. The threshold must fit: DEBOUNCE < 140, so up to 139 ms. People usually take 20–50 ms, leaving margin on both sides.'), 'signals'),
      ],
    },
    // 7
    {
      title: L('Короткое нажатие', 'Қысқа басу', 'A short press'),
      goal: L('Распознать короткое нажатие (< 600 мс) по моменту отпускания и переключать ленту только им.', 'Қысқа басуды (< 600 мс) жіберу сәті бойынша тану және таспаны тек сонымен ауыстыру.', 'Recognise a short press (< 600 ms) at the release and switch the belt only with it.'),
      summary: L('Длину нажатия узнают только при отпускании: момент нажатия pressedAt запоминается, а при отпускании сравнивается now − pressedAt с 600 мс.', 'Басу ұзақтығы тек жібергенде белгілі: басу сәті pressedAt есте сақталады, ал жібергенде now − pressedAt 600 мс-пен салыстырылады.', 'The length of a press is known only at release: the press moment pressedAt is stored, and at release now − pressedAt is compared with 600 ms.'),
      minutes: 12,
      practice: 15,
      skills: ['microcontrollers', 'conditions'],
      steps: [
        { id: 'short-why', type: 'theory', title: L('Нажатие с длиной', 'Ұзақтығы бар басу', 'A press with a length'), body: L(
          'Одна кнопка — две команды: **коротко** (< 600 мс) — включить или выключить ленту, **долго** (≥ 1 с) — другое действие (следующий урок). Нажатие от 600 мс до 1 с — неясное, его игнорируем.\n\nНа фронте нажатия длина ещё неизвестна, поэтому ленту переключают на **отпускании**: `now − pressedAt < SHORT_MAX`.\n\nВ опыте 5 нажатий: 0,3 с, 1,5 с, 0,25 с, 0,8 с, 0,2 с, дребезг 6 мс. Коротких — три.',
          'Бір түйме — екі команда: **қысқа** (< 600 мс) — таспаны қосу немесе сөндіру, **ұзақ** (≥ 1 с) — басқа әрекет (келесі сабақ). 600 мс-тан 1 с-қа дейінгі басу — түсініксіз, оны елемейміз.\n\nБасу фронтында ұзақтық әлі белгісіз, сондықтан таспа **жібергенде** ауыстырылады: `now − pressedAt < SHORT_MAX`.\n\nТәжірибеде 5 басу: 0,3 с, 1,5 с, 0,25 с, 0,8 с, 0,2 с, дірілдеу 6 мс. Қысқасы — үшеу.',
          'One button, two commands: **short** (< 600 ms) toggles the belt, **long** (≥ 1 s) does something else (next lesson). A press from 600 ms to 1 s is unclear and is ignored.\n\nAt the press edge the length is not known yet, so the belt switches at the **release**: `now − pressedAt < SHORT_MAX`.\n\nThe experiment has 5 presses: 0.3 s, 1.5 s, 0.25 s, 0.8 s, 0.2 s, with 6 ms bounce. Three are short.',
        ) },
        lab({
          id: 'short',
          title: L('Лента только от коротких', 'Таспа тек қысқалардан', 'The belt only from short presses'),
          task: L('Сейчас лента переключается на каждое нажатие (5 раз). Сделай так, чтобы переключали только короткие нажатия, на отпускании.', 'Қазір таспа әр басуда ауысады (5 рет). Тек қысқа басулар, жібергенде ауыстыратындай жаса.', 'Now the belt switches on every press (5 times). Make only short presses switch it, at the release.'),
          scene: conv({ presses: PRESSES_7, duration: 6.5 }),
          program: prog(TOGGLE_ON_PRESS),
          predict: { label: L('Сколько раз должна переключиться лента?', 'Таспа неше рет ауысуы керек?', 'How many times should the belt switch?'), compare: 'beltToggles' },
          checks: [matchTruth('beltToggles', 'shortPresses', { fail: L('Переключений ленты не столько, сколько коротких нажатий.', 'Таспа ауысулары қысқа басулар санына тең емес.', 'The belt switches do not match the number of short presses.') })],
          hints: [
            L('Где в скетче лента переключается — на нажатии или на отпускании?', 'Скетчте таспа қай жерде ауысады — басқанда ма, әлде жібергенде ме?', 'Where does the sketch switch the belt — on press or on release?'),
            L('На нажатии запомни pressedAt = now; на отпускании проверь длину.', 'Басқанда pressedAt = now; сақта; жібергенде ұзақтықты тексер.', 'On press store pressedAt = now; on release check the length.'),
            L('if (stable == LOW) { pressedAt = now; } else if (now - pressedAt < SHORT_MAX) { belt = !belt; digitalWrite(BELT, belt); }', 'if (stable == LOW) { pressedAt = now; } else if (now - pressedAt < SHORT_MAX) { belt = !belt; digitalWrite(BELT, belt); }', 'if (stable == LOW) { pressedAt = now; } else if (now - pressedAt < SHORT_MAX) { belt = !belt; digitalWrite(BELT, belt); }'),
          ],
          reference: cfg(shortRelease()),
          wrong: bad(TOGGLE_ON_PRESS, L('Переключение на фронте нажатия: длина ещё неизвестна, считаются все 5.', 'Басу фронтында ауысу: ұзақтық әлі белгісіз, барлық 5-еуі саналады.', 'Switching at the press edge: the length is not known yet, all 5 count.')),
          wrongs: [bad(shortRelease(1000), L('Граница 1000 мс засчитывает неясное нажатие 0,8 с как короткое.', '1000 мс шекарасы 0,8 с түсініксіз басуды қысқа деп есептейді.', 'A 1000 ms border counts the unclear 0.8 s press as short.'))],
          skill: 'conditions',
        }),
        order('flow', L('Расставь шаги обработки короткого нажатия по порядку.', 'Қысқа басуды өңдеу қадамдарын ретімен қой.', 'Put the steps of handling a short press in order.'), [
          L('Сырой уровень изменился — запомнить changedAt', 'Шикі деңгей өзгерді — changedAt сақтау', 'The raw level changed — store changedAt'),
          L('20 мс без изменений — принять stable = LOW, запомнить pressedAt', '20 мс өзгеріссіз — stable = LOW қабылдау, pressedAt сақтау', '20 ms without changes — accept stable = LOW, store pressedAt'),
          L('Отпускание стало устойчивым — stable = HIGH', 'Жіберу тұрақты болды — stable = HIGH', 'The release became stable — stable = HIGH'),
          L('now − pressedAt < 600 — переключить ленту', 'now − pressedAt < 600 — таспаны ауыстыру', 'now − pressedAt < 600 — switch the belt'),
        ], L('Сначала антидребезг, потом событие нажатия, и только на отпускании — решение по длине.', 'Алдымен дірілге қарсы өңдеу, сосын басу оқиғасы, және тек жібергенде — ұзақтық бойынша шешім.', 'First debouncing, then the press event, and only at release — the decision by length.'), 'conditions'),
      ],
    },
    // 8
    {
      title: L('Удержание кнопки', 'Түймені ұстап тұру', 'Holding the button'),
      goal: L('Через 1 с удержания один раз переключить направление ленты, не дожидаясь отпускания, и не путать удержание с коротким нажатием.', 'Ұстап тұрудың 1 с-інен кейін жіберуді күтпей таспа бағытын бір рет ауыстыру және ұстап тұруды қысқа басумен шатастырмау.', 'After 1 s of holding, switch the belt direction once without waiting for the release, and do not confuse a hold with a short press.'),
      summary: L('Удержание проверяют на каждом проходе, пока кнопка нажата. Флаг holdDone гарантирует одно срабатывание на одно удержание.', 'Ұстап тұру түйме басулы тұрғанда әр өтуде тексеріледі. holdDone жалаушасы бір ұстауға бір іске қосылуды қамтамасыз етеді.', 'The hold is checked on every pass while the button is pressed. The holdDone flag guarantees one firing per hold.'),
      minutes: 12,
      practice: 16,
      skills: ['microcontrollers', 'variables'],
      steps: [
        { id: 'hold-why', type: 'theory', title: L('Флаг «уже сработало»', '«Іске қосылып қойды» жалаушасы', 'The “already fired” flag'), body: L(
          'Условие `stable == LOW && now − pressedAt >= 1000` истинно **каждую миллисекунду** после первой секунды удержания. Без флага направление сменилось бы сотни раз.\n\nФлаг `holdDone`: сбрасываем на новом нажатии, ставим при срабатывании. Пока он `true`, удержание не повторяется.\n\nКонтрольный опыт: нажатие 1,5 с даёт **ровно одно** переключение D8 в момент 1,0 с от начала нажатия (плюс 20 мс антидребезга).',
          '`stable == LOW && now − pressedAt >= 1000` шарты ұстаудың бірінші секундынан кейін **әр миллисекунд** ақиқат. Жалаушасыз бағыт жүздеген рет ауысар еді.\n\n`holdDone` жалаушасы: жаңа басуда тастаймыз, іске қосылғанда қоямыз. Ол `true` болғанша ұстау қайталанбайды.\n\nБақылау тәжірибесі: 1,5 с басу басудың басынан 1,0 с сәтінде (плюс 20 мс дірілге қарсы) D8-дің **дәл бір** ауысуын береді.',
          'The condition `stable == LOW && now − pressedAt >= 1000` is true **every millisecond** after the first second of holding. Without a flag the direction would change hundreds of times.\n\nThe `holdDone` flag: cleared on a new press, set when firing. While it is `true`, the hold does not repeat.\n\nControl experiment: a 1.5 s press gives **exactly one** D8 switch at 1.0 s from the press start (plus 20 ms of debouncing).',
        ) },
        lab({
          id: 'hold',
          title: L('Одно удержание — один реверс', 'Бір ұстау — бір реверс', 'One hold, one reverse'),
          task: L('Удержание ≥ 1 с должно один раз переключить D8 (направление), короткие нажатия по-прежнему переключают ленту. Сейчас реверс «дребезжит».', '≥ 1 с ұстау D8-ді (бағытты) бір рет ауыстыруы керек, қысқа басулар бұрынғыдай таспаны ауыстырады. Қазір реверс «дірілдейді».', 'A hold ≥ 1 s must switch D8 (direction) once, short presses still switch the belt. Now the reverse “chatters”.'),
          scene: conv({ presses: PRESSES_7, duration: 6.5 }),
          program: prog(HOLD_REPEAT),
          predict: { label: L('Сколько раз сменится направление в стартовом скетче?', 'Бастапқы скетчте бағыт неше рет ауысады?', 'How many times will the direction change in the starting sketch?'), compare: 'revToggles' },
          checks: [matchTruth('revToggles', 'holds', { fail: L('Направление сменилось не один раз на удержание.', 'Бағыт бір ұстауға бір реттен көп ауысты.', 'The direction changed more than once per hold.') }), matchTruth('beltToggles', 'shortPresses')],
          hints: [
            L('Условие удержания истинно на каждом проходе после 1 с.', 'Ұстау шарты 1 с-тан кейін әр өтуде ақиқат.', 'The hold condition is true on every pass after 1 s.'),
            L('Добавь в условие !holdDone и ставь holdDone = true при срабатывании.', 'Шартқа !holdDone қос және іске қосылғанда holdDone = true қой.', 'Add !holdDone to the condition and set holdDone = true when firing.'),
            L('if (stable == LOW && !holdDone && now - pressedAt >= HOLD) { holdDone = true; … }', 'if (stable == LOW && !holdDone && now - pressedAt >= HOLD) { holdDone = true; … }', 'if (stable == LOW && !holdDone && now - pressedAt >= HOLD) { holdDone = true; … }'),
          ],
          reference: cfg(HOLD_OK),
          wrong: bad(HOLD_REPEAT, L('Без флага реверс срабатывает на каждом проходе после первой секунды.', 'Жалаушасыз реверс бірінші секундтан кейін әр өтуде іске қосылады.', 'Without the flag the reverse fires on every pass after the first second.')),
          wrongs: [bad(HOLD_BELT_TOO, L('Без проверки длины на отпускании удержание ещё и переключает ленту.', 'Жібергенде ұзақтықты тексермесе, ұстау таспаны да ауыстырады.', 'Without checking the length at release, the hold also switches the belt.'))],
          skill: 'variables',
        }),
        choice('flag', L('Где сбрасывать holdDone = false?', 'holdDone = false қай жерде тастау керек?', 'Where should holdDone = false be cleared?'), [
          L('На устойчивом фронте нового нажатия', 'Жаңа басудың тұрақты фронтында', 'At the stable edge of a new press'),
          L('На каждом проходе loop()', 'loop()-тың әр өтуінде', 'On every loop() pass'),
          L('Только в setup()', 'Тек setup()-та', 'Only in setup()'),
        ], 0, L('Сброс на каждом проходе вернёт повторы, а только в setup() разрешит лишь одно удержание за всю работу.', 'Әр өтуде тастау қайталауларды қайтарады, ал тек setup()-та тастау бүкіл жұмыста бір ғана ұстауға рұқсат береді.', 'Clearing on every pass brings the repeats back, clearing only in setup() allows just one hold for the whole run.'), 'variables'),
      ],
    },
    // 9
    {
      title: L('Таблица состояний', 'Күйлер кестесі', 'A state table'),
      goal: L('Описать работу конвейера таблицей «состояние + событие → новое состояние» и реализовать её с печатью каждого перехода.', 'Конвейер жұмысын «күй + оқиға → жаңа күй» кестесімен сипаттау және әр ауысуды басып шығарып жүзеге асыру.', 'Describe the conveyor with a table “state + event → new state” and implement it, printing every transition.'),
      summary: L('Конечный автомат хранит одно число — текущее состояние. Каждое событие (короткое, удержание) по таблице переводит его в следующее; выходы (лента) зависят только от состояния.', 'Соңғы автомат бір санды — ағымдағы күйді сақтайды. Әр оқиға (қысқа, ұстау) кесте бойынша оны келесіге ауыстырады; шығыстар (таспа) тек күйге тәуелді.', 'A state machine keeps one number — the current state. Each event (short, hold) moves it to the next by the table; the outputs (belt) depend only on the state.'),
      minutes: 14,
      practice: 18,
      skills: ['microcontrollers', 'conditions'],
      steps: [
        { id: 'table', type: 'theory', title: L('СТОП, РАБОТА, ПАУЗА', 'ТОҚТА, ЖҰМЫС, ҮЗІЛІС', 'STOP, RUN, PAUSE'), body: L(
          '| Состояние | короткое | удержание ≥ 1 с |\n|---|---|---|\n| СТОП (0) | → РАБОТА | остаётся |\n| РАБОТА (1) | → ПАУЗА | → СТОП |\n| ПАУЗА (2) | → РАБОТА | → СТОП |\n\nЛента едет только в РАБОТЕ. Функция `setState(next)` меняет состояние, выставляет выход и печатает номер — так монитор показывает **последовательность переходов**.\n\nВ опыте: короткое, короткое, короткое, удержание 1,4 с, короткое, короткое. Ожидаемая последовательность: 1, 2, 1, 0, 1, 2.',
          '| Күй | қысқа | ұстау ≥ 1 с |\n|---|---|---|\n| ТОҚТА (0) | → ЖҰМЫС | қалады |\n| ЖҰМЫС (1) | → ҮЗІЛІС | → ТОҚТА |\n| ҮЗІЛІС (2) | → ЖҰМЫС | → ТОҚТА |\n\nТаспа тек ЖҰМЫС күйінде жүреді. `setState(next)` функциясы күйді өзгертеді, шығысты қояды және нөмірді басады — монитор **ауысулар тізбегін** көрсетеді.\n\nТәжірибеде: қысқа, қысқа, қысқа, 1,4 с ұстау, қысқа, қысқа. Күтілетін тізбек: 1, 2, 1, 0, 1, 2.',
          '| State | short | hold ≥ 1 s |\n|---|---|---|\n| STOP (0) | → RUN | stays |\n| RUN (1) | → PAUSE | → STOP |\n| PAUSE (2) | → RUN | → STOP |\n\nThe belt runs only in RUN. The function `setState(next)` changes the state, sets the output and prints the number — so the monitor shows **the sequence of transitions**.\n\nThe experiment: short, short, short, hold 1.4 s, short, short. The expected sequence: 1, 2, 1, 0, 1, 2.',
        ) },
        lab({
          id: 'states',
          title: L('Автомат по таблице', 'Кесте бойынша автомат', 'A machine by the table'),
          task: L('Скетч перебирает состояния по кругу 0 → 1 → 2 → 0, а таблица требует другого. Исправь обработку короткого нажатия, чтобы монитор показал 1, 2, 1, 0, 1, 2.', 'Скетч күйлерді шеңбер бойымен 0 → 1 → 2 → 0 ауыстырады, ал кесте басқаны талап етеді. Монитор 1, 2, 1, 0, 1, 2 көрсететіндей қысқа басуды өңдеуді түзет.', 'The sketch cycles states 0 → 1 → 2 → 0, but the table demands otherwise. Fix the short-press handling so the monitor shows 1, 2, 1, 0, 1, 2.'),
          scene: conv({ presses: PRESSES_9, duration: 6.5 }),
          program: prog(MACHINE_CYCLE),
          predict: { label: L('Сколько строк напечатает стартовый скетч?', 'Бастапқы скетч неше жол басады?', 'How many lines will the starting sketch print?'), compare: 'printed' },
          checks: [matchTruth('seq', 'seq', { fail: L('Последовательность переходов не совпала с таблицей.', 'Ауысулар тізбегі кестемен сәйкес келмеді.', 'The transition sequence does not match the table.') }), metric('beltToggles', { eq: 6 })],
          hints: [
            L('Найди в таблице строку ПАУЗА: куда ведёт короткое нажатие?', 'Кестеден ҮЗІЛІС жолын тап: қысқа басу қайда апарады?', 'Find the PAUSE row in the table: where does a short press lead?'),
            L('Короткое: если сейчас РАБОТА — в ПАУЗУ, иначе — в РАБОТУ.', 'Қысқа: қазір ЖҰМЫС болса — ҮЗІЛІСке, әйтпесе — ЖҰМЫСқа.', 'Short: if RUN now — to PAUSE, otherwise — to RUN.'),
            L('if (state == RUN) { setState(PAUSE); } else { setState(RUN); }', 'if (state == RUN) { setState(PAUSE); } else { setState(RUN); }', 'if (state == RUN) { setState(PAUSE); } else { setState(RUN); }'),
          ],
          reference: cfg(MACHINE_OK),
          wrong: bad(MACHINE_CYCLE, L('По кругу из ПАУЗЫ попадаем в СТОП, а по таблице — в РАБОТУ.', 'Шеңбер бойымен ҮЗІЛІСтен ТОҚТАға түсеміз, ал кесте бойынша — ЖҰМЫСқа.', 'Cycling, PAUSE leads to STOP, but by the table it leads to RUN.')),
          wrongs: [bad(MACHINE_NO_HOLD, L('Удержание не обработано: СТОП из РАБОТЫ недостижим.', 'Ұстау өңделмеген: ЖҰМЫСтан ТОҚТАға жету мүмкін емес.', 'The hold is not handled: STOP is unreachable from RUN.'))],
          skill: 'conditions',
        }),
        numberQuiz('states-n', L('Нажатия: короткое, удержание, короткое, короткое, удержание. Сколько раз монитор напечатает номер состояния (начиная со СТОП)?', 'Басулар: қысқа, ұстау, қысқа, қысқа, ұстау. Монитор күй нөмірін неше рет басады (ТОҚТАдан бастап)?', 'Presses: short, hold, short, short, hold. How many times will the monitor print a state number (starting in STOP)?'), 5, 0, undefined, L('0→1 (короткое), 1→0 (удержание), 0→1, 1→2, 2→0: пять переходов, пять строк.', '0→1 (қысқа), 1→0 (ұстау), 0→1, 1→2, 2→0: бес ауысу, бес жол.', '0→1 (short), 1→0 (hold), 0→1, 1→2, 2→0: five transitions, five lines.'), 'conditions'),
      ],
    },
    // 10
    {
      title: L('Два таймера одновременно', 'Бір уақытта екі таймер', 'Two timers at once'),
      goal: L('Запустить независимые расписания — мигание 250 мс и цикл ленты 2 с работы / 1 с паузы — и подтвердить оба измерением.', 'Тәуелсіз кестелерді — 250 мс жыпылықтау және 2 с жұмыс / 1 с үзіліс таспа циклын — іске қосу және екеуін де өлшеммен растау.', 'Run independent schedules — 250 ms blinking and a belt cycle of 2 s on / 1 s off — and confirm both by measurement.'),
      summary: L('У каждого процесса свой момент «последнего раза» и свой интервал. Проверки стоят в loop() рядом и не ждут друг друга.', 'Әр процестің өз «соңғы рет» сәті және өз аралығы бар. Тексерулер loop()-та қатар тұрады және бір-бірін күтпейді.', 'Each process has its own “last time” moment and interval. The checks sit side by side in loop() and do not wait for each other.'),
      minutes: 12,
      practice: 16,
      skills: ['microcontrollers', 'variables'],
      steps: [
        lab({
          id: 'two-timers',
          mode: 'experiment',
          title: L('Мигание и цикл ленты', 'Жыпылықтау және таспа циклы', 'Blinking and the belt cycle'),
          task: L('Лента должна работать 2 с и стоять 1 с по кругу, а светодиод — мигать по 250 мс без сбоев. Сейчас цикл ленты сделан через delay и «душит» мигание.', 'Таспа шеңбер бойымен 2 с жұмыс істеп, 1 с тұруы керек, ал жарықдиод 250 мс-тан ақаусыз жыпылықтауы керек. Қазір таспа циклы delay арқылы жасалған және жыпылықтауды «тұншықтырады».', 'The belt must run 2 s and stand 1 s in a loop, and the LED must blink every 250 ms without hiccups. Now the belt cycle uses delay and “chokes” the blinking.'),
          scene: conv({ duration: 8 }),
          program: prog(TIMERS_DELAY),
          predict: { label: L('Самый длинный промежуток между переключениями светодиода в стартовом скетче, мс', 'Бастапқы скетчтегі жарықдиод ауысулары арасындағы ең ұзақ аралық, мс', 'The longest gap between LED switches in the starting sketch, ms'), unit: 'ms', compare: 'ledMaxMs' },
          checks: [metric('ledHalfMs', { min: 245, max: 255 }), metric('ledMaxMs', { max: 260, fail: L('Мигание прерывается долгими паузами.', 'Жыпылықтау ұзақ үзілістермен үзіледі.', 'The blinking is interrupted by long pauses.') }), metric('beltOnMs', { min: 1990, max: 2010 }), metric('beltOffMs', { min: 990, max: 1010 })],
          hints: [
            L('Пока идёт delay(2000), проверка мигания не выполняется.', 'delay(2000) жүріп жатқанда жыпылықтау тексерісі орындалмайды.', 'While delay(2000) runs, the blinking check is not executed.'),
            L('Заведи второй момент beltAt и выбирай интервал по состоянию ленты: 2000, если едет, 1000, если стоит.', 'Екінші beltAt сәтін енгіз және аралықты таспа күйі бойынша таңда: жүрсе 2000, тұрса 1000.', 'Add a second moment beltAt and choose the interval by the belt state: 2000 if running, 1000 if standing.'),
            L('unsigned long wait = belt ? 2000 : 1000; — или через if. Затем if (now - beltAt >= wait) { beltAt += wait; belt = !belt; digitalWrite(BELT, belt); }', 'unsigned long wait = belt ? 2000 : 1000; — немесе if арқылы. Сосын if (now - beltAt >= wait) { beltAt += wait; belt = !belt; digitalWrite(BELT, belt); }', 'unsigned long wait = belt ? 2000 : 1000; — or with if. Then if (now - beltAt >= wait) { beltAt += wait; belt = !belt; digitalWrite(BELT, belt); }'),
          ],
          reference: cfg(timers()),
          wrong: bad(TIMERS_DELAY, L('delay в цикле ленты останавливает весь loop(), мигание сбивается на 3 с.', 'Таспа циклындағы delay бүкіл loop()-ты тоқтатады, жыпылықтау 3 с-қа бұзылады.', 'delay in the belt cycle stops the whole loop(); blinking skips for 3 s.')),
          wrongs: [bad(timers('ON_TIME'), L('Один интервал на оба состояния: лента стоит 2 с вместо 1 с.', 'Екі күйге бір аралық: таспа 1 с емес, 2 с тұрады.', 'One interval for both states: the belt stands 2 s instead of 1 s.'))],
          skill: 'microcontrollers',
        }),
        numberQuiz('cycle', L('Цикл ленты 2 с работы / 1 с паузы, старт — с работы. Сколько переключений D9 будет за 8 с?', 'Таспа циклы 2 с жұмыс / 1 с үзіліс, басы — жұмыстан. 8 с ішінде D9 неше рет ауысады?', 'Belt cycle 2 s on / 1 s off, starting with on. How many D9 switches in 8 s?'), 6, 0, undefined, L('Включение в 0, затем переключения в 2, 3, 5, 6, 8 с: вместе с первым включением 6 (момент 8 с — на самой границе опыта).', '0-де қосу, содан кейін 2, 3, 5, 6, 8 с-та ауысулар: бірінші қосумен бірге 6 (8 с сәті — тәжірибенің дәл шекарасында).', 'On at 0, then switches at 2, 3, 5, 6, 8 s: with the first switch-on that is 6 (the 8 s moment is right at the edge of the run).'), 'variables'),
        choice('independent', L('Что делает два таймера независимыми?', 'Екі таймерді не тәуелсіз етеді?', 'What makes the two timers independent?'), [
          L('У каждого своя переменная момента и свой интервал, и ни один не ждёт', 'Әрқайсысының өз сәт айнымалысы мен өз аралығы бар, және ешқайсысы күтпейді', 'Each has its own moment variable and interval, and neither waits'),
          L('Они записаны в разных функциях', 'Олар әртүрлі функцияларда жазылған', 'They are written in different functions'),
          L('Один использует delay, другой millis', 'Біреуі delay, екіншісі millis қолданады', 'One uses delay, the other millis'),
        ], 0, L('Функции не мешают, если внутри нет ожидания. Мешает любой delay: он останавливает все проверки.', 'Ішінде күту болмаса, функциялар кедергі емес. Кез келген delay кедергі: ол барлық тексерісті тоқтатады.', 'Functions are fine if there is no waiting inside. Any delay hurts: it stops all checks.'), 'microcontrollers'),
      ],
    },
    // 11
    {
      title: L('Аварийная пауза', 'Апаттық үзіліс', 'Emergency pause'),
      goal: L('Остановить ленту не позже 20 мс после аварийной кнопки и не дать ей поехать снова после отпускания.', 'Апаттық түймеден кейін 20 мс-тан кешіктірмей таспаны тоқтату және жібергеннен кейін қайта жүруге жол бермеу.', 'Stop the belt within 20 ms of the emergency button and keep it from running again after the release.'),
      summary: L('Время реакции на аварию — самый долгий проход loop(). delay в loop() делает реакцию до 800 мс. Авария «защёлкивается» флагом: отпускание кнопки ничего не возвращает.', 'Апатқа реакция уақыты — loop()-тың ең ұзақ өтуі. loop()-тағы delay реакцияны 800 мс-қа дейін жасайды. Апат жалаушамен «бекітіледі»: түймені жіберу ештеңені қайтармайды.', 'The emergency reaction time is the longest loop() pass. A delay in loop() makes it up to 800 ms. The emergency is “latched” by a flag: releasing the button brings nothing back.'),
      minutes: 13,
      practice: 16,
      skills: ['microcontrollers', 'conditions'],
      steps: [
        { id: 'estop-why', type: 'theory', title: L('Время реакции', 'Реакция уақыты', 'Reaction time'), body: L(
          'Аварийная кнопка нажата в **2,37 с**. Скетч с `delay(400)` дважды за проход прочитает её только в конце прохода: лента остановится примерно в 3,2 с — через **≈ 830 мс**. За это время лента со скоростью 120 мм/с проедет ≈ 10 см.\n\nТребование: ≤ **20 мс**. Значит, в loop() не должно быть ожиданий, а авария должна **защёлкиваться**: `emergency = true` остаётся и после отпускания.\n\n_Это учебная модель: настоящая аварийная остановка делается аппаратно (размыкание питания), а не только программой._',
          'Апаттық түйме **2,37 с**-та басылды. Бір өтуде екі рет `delay(400)` бар скетч оны тек өтудің соңында оқиды: таспа шамамен 3,2 с-та тоқтайды — **≈ 830 мс**-тан кейін. Осы уақытта 120 мм/с жылдамдықтағы таспа ≈ 10 см жүреді.\n\nТалап: ≤ **20 мс**. Демек, loop()-та күту болмауы керек, ал апат **бекітілуі** керек: `emergency = true` жібергеннен кейін де қалады.\n\n_Бұл оқу моделі: нағыз апаттық тоқтату тек бағдарламамен емес, аппараттық түрде (қуатты ажырату) жасалады._',
          'The emergency button is pressed at **2.37 s**. A sketch with two `delay(400)` per pass reads it only at the end of the pass: the belt stops at about 3.2 s — after **≈ 830 ms**. In that time a belt at 120 mm/s moves ≈ 10 cm.\n\nRequirement: ≤ **20 ms**. So loop() must not wait, and the emergency must be **latched**: `emergency = true` stays after the release too.\n\n_This is a teaching model: a real emergency stop is done in hardware (cutting power), not only by the program._',
        ) },
        lab({
          id: 'estop',
          mode: 'transfer',
          title: L('Стоп за 20 мс', '20 мс-та тоқтау', 'Stop within 20 ms'),
          task: L('Лента едет с начала. Аварийная кнопка нажимается в разные моменты. Добейся остановки ≤ 20 мс и чтобы после отпускания лента не поехала.', 'Таспа басынан жүреді. Апаттық түйме әртүрлі сәттерде басылады. ≤ 20 мс тоқтауға және жібергеннен кейін таспа жүрмеуіне қол жеткіз.', 'The belt runs from the start. The emergency button is pressed at different moments. Achieve a stop ≤ 20 ms and keep the belt still after the release.'),
          scene: conv({ duration: 5 }),
          variants: [{ presses: [P(2.37, 0.3, 0, 3)] }, { presses: [P(1.13, 0.5, 4, 3)] }],
          variantLabels: [L('Авария в 2,37 с', 'Апат 2,37 с-та', 'Emergency at 2.37 s'), L('Авария в 1,13 с с дребезгом', 'Апат 1,13 с-та дірілмен', 'Emergency at 1.13 s with bounce')],
          program: prog(ESTOP_DELAY),
          predict: { label: L('Через сколько миллисекунд остановится лента в стартовом скетче?', 'Бастапқы скетчте таспа неше миллисекундтан кейін тоқтайды?', 'After how many milliseconds will the belt stop in the starting sketch?'), unit: 'ms', compare: 'stopDelayMs' },
          checks: [metric('stopDelayMs', { max: 20, fail: L('Лента останавливается слишком поздно.', 'Таспа тым кеш тоқтайды.', 'The belt stops too late.') }), metric('beltAfterStop', { eq: false, fail: L('После отпускания аварийной кнопки лента снова поехала.', 'Апаттық түймені жібергеннен кейін таспа қайта жүрді.', 'After releasing the emergency button the belt ran again.') }), metric('beltOn', { eq: false })],
          hints: [
            L('Сравни время нажатия аварийной кнопки и момент, когда D9 стал LOW.', 'Апаттық түйме басылған уақыт пен D9 LOW болған сәтті салыстыр.', 'Compare the emergency press time and the moment D9 went LOW.'),
            L('Мигание через delay держит loop(). Перепиши его на millis(), а флаг emergency оставь.', 'delay арқылы жыпылықтау loop()-ты ұстайды. Оны millis()-ке қайта жаз, ал emergency жалаушасын қалдыр.', 'Blinking with delay holds loop(). Rewrite it with millis() and keep the emergency flag.'),
            L('if (millis() - blinkAt >= 400) { blinkAt += 400; led = !led; digitalWrite(LED, led); } — а проверку STOP_BTN оставь как есть.', 'if (millis() - blinkAt >= 400) { blinkAt += 400; led = !led; digitalWrite(LED, led); } — ал STOP_BTN тексерісін сол күйі қалдыр.', 'if (millis() - blinkAt >= 400) { blinkAt += 400; led = !led; digitalWrite(LED, led); } — and keep the STOP_BTN check as is.'),
          ],
          reference: cfg(ESTOP_OK),
          wrong: bad(ESTOP_DELAY, L('Авария читается раз в 800 мс: лента едет ещё почти секунду.', 'Апат 800 мс-та бір рет оқылады: таспа тағы бір секундқа жуық жүреді.', 'The emergency is read once per 800 ms: the belt runs almost another second.')),
          wrongs: [bad(ESTOP_UNLATCHED, L('Без флага лента снова едет, как только кнопку отпустили.', 'Жалаушасыз түйме жіберілген бойда таспа қайта жүреді.', 'Without a flag the belt runs again as soon as the button is released.'))],
          skill: 'conditions',
        }),
        numberQuiz('distance', L('Лента 120 мм/с, реакция 830 мс. Сколько миллиметров проедет лента после нажатия аварийной кнопки?', 'Таспа 120 мм/с, реакция 830 мс. Апаттық түйме басылғаннан кейін таспа неше миллиметр жүреді?', 'The belt moves at 120 mm/s, the reaction is 830 ms. How many millimetres does the belt travel after the emergency press?'), 100, 2, L('мм', 'мм', 'mm'), L('120 мм/с × 0,83 с ≈ 100 мм. При реакции 20 мс — 2,4 мм.', '120 мм/с × 0,83 с ≈ 100 мм. 20 мс реакцияда — 2,4 мм.', '120 mm/s × 0.83 s ≈ 100 mm. With a 20 ms reaction — 2.4 mm.'), 'microcontrollers'),
      ],
    },
    // 12
    {
      title: L('Проект «Контроллер конвейера»', '«Конвейер контроллері» жобасы', 'Project “Conveyor controller”'),
      goal: L('Собрать полный контроллер: антидребезг, короткое и долгое нажатие, аварийная защёлка и мигание без delay — и защитить его на трёх испытаниях.', 'Толық контроллер жинау: дірілге қарсы өңдеу, қысқа және ұзақ басу, апаттық бекіту және delay-сіз жыпылықтау — және оны үш сынақта қорғау.', 'Build the full controller: debouncing, short and long presses, an emergency latch and blinking without delay — and defend it in three tests.'),
      summary: L('Контроллер проверен в обычном режиме, у переполнения millis() и при сильном дребезге; найдено и исправлено одно расхождение и названо ограничение модели.', 'Контроллер әдеттегі режимде, millis() толуы маңында және күшті дірілдеуде тексерілді; бір сәйкессіздік табылып, түзетілді және модель шектеуі аталды.', 'The controller is tested in normal mode, near millis() overflow and with heavy bounce; one divergence was found and fixed, and a model limit was named.'),
      minutes: 15,
      practice: 35,
      skills: ['microcontrollers', 'conditions', 'variables'],
      steps: [
        { id: 'brief', type: 'theory', title: L('Техническое задание', 'Техникалық тапсырма', 'The brief'), body: L(
          '**Входы:** ПУСК D2, АВАРИЯ D3 (обе `INPUT_PULLUP`). **Выходы:** лента D9, реверс D8, индикатор D13.\n\n1. Короткое нажатие (< 600 мс, на отпускании, после антидребезга) — включить или выключить ленту.\n2. Удержание ≥ 1 с — один раз сменить направление.\n3. АВАРИЯ — лента выключается ≤ 20 мс и больше не включается.\n4. Индикатор всё время мигает с полупериодом 250 мс.\n\n**Испытания:** обычный режим (дребезг 3 мс), старт за 1 с до переполнения `millis()`, дребезг 15 мс. Сценарий нажатий одинаковый: коротко, удержание 1,3 с, коротко, коротко, АВАРИЯ, коротко — лента должна переключиться **ровно 4 раза**.',
          '**Кірістер:** ІСКЕ ҚОСУ D2, АПАТ D3 (екеуі де `INPUT_PULLUP`). **Шығыстар:** таспа D9, реверс D8, индикатор D13.\n\n1. Қысқа басу (< 600 мс, жібергенде, дірілге қарсы өңдеуден кейін) — таспаны қосу немесе сөндіру.\n2. ≥ 1 с ұстау — бағытты бір рет ауыстыру.\n3. АПАТ — таспа ≤ 20 мс-та сөнеді және енді қосылмайды.\n4. Индикатор үнемі 250 мс жарты периодпен жыпылықтайды.\n\n**Сынақтар:** әдеттегі режим (дірілдеу 3 мс), `millis()` толуынан 1 с бұрын бастау, дірілдеу 15 мс. Басулар сценарийі бірдей: қысқа, 1,3 с ұстау, қысқа, қысқа, АПАТ, қысқа — таспа **дәл 4 рет** ауысуы керек.',
          '**Inputs:** START D2, EMERGENCY D3 (both `INPUT_PULLUP`). **Outputs:** belt D9, reverse D8, indicator D13.\n\n1. A short press (< 600 ms, at release, after debouncing) toggles the belt.\n2. A hold ≥ 1 s switches the direction once.\n3. EMERGENCY switches the belt off within 20 ms and it never turns on again.\n4. The indicator always blinks with a 250 ms half-period.\n\n**Tests:** normal mode (3 ms bounce), a start 1 s before `millis()` overflow, 15 ms bounce. The press script is the same: short, hold 1.3 s, short, short, EMERGENCY, short — the belt must switch **exactly 4 times**.',
        ) },
        choice('plan', L('Какая часть стартового скетча сломается первой при дребезге 15 мс?', 'Бастапқы скетчтің қай бөлігі 15 мс дірілдеуде бірінші бұзылады?', 'Which part of the starting sketch breaks first with 15 ms bounce?'), [
          L('Фронт-детектор без антидребезга: одно нажатие даёт несколько переключений', 'Дірілге қарсы өңдеусіз фронт детекторы: бір басу бірнеше ауысу береді', 'The edge detector without debouncing: one press gives several switches'),
          L('Мигание светодиода', 'Жарықдиодтың жыпылықтауы', 'The LED blinking'),
          L('Аварийная кнопка', 'Апаттық түйме', 'The emergency button'),
        ], 0, L('Дребезг бьёт по событиям кнопки. Мигание сломается в другом испытании — у переполнения, из-за «now >= blinkAt + 250».', 'Дірілдеу түйме оқиғаларына әсер етеді. Жыпылықтау басқа сынақта — толу маңында «now >= blinkAt + 250» салдарынан бұзылады.', 'Bounce hits the button events. Blinking breaks in another test — near overflow, because of “now >= blinkAt + 250”.'), 'conditions'),
        lab({
          id: 'project',
          mode: 'project',
          title: L('Контроллер конвейера', 'Конвейер контроллері', 'Conveyor controller'),
          task: L('Стартовый скетч работает «почти». Запусти три испытания, найди расхождения и исправь скетч, чтобы все требования выполнялись во всех испытаниях. Затем защити решение.', 'Бастапқы скетч «дерлік» жұмыс істейді. Үш сынақты іске қос, сәйкессіздіктерді тап және барлық сынақта барлық талап орындалатындай скетчті түзет. Содан кейін шешімді қорға.', 'The starting sketch “almost” works. Run the three tests, find the divergences and fix the sketch so every requirement holds in every test. Then defend the solution.'),
          scene: conv({ duration: 7 }),
          variants: [{ presses: project(3) }, { presses: project(3), startMs: 4294966000 }, { presses: project(15) }],
          variantLabels: [L('Испытание 1: обычный режим', '1-сынақ: әдеттегі режим', 'Test 1: normal mode'), L('Испытание 2: переполнение millis()', '2-сынақ: millis() толуы', 'Test 2: millis() overflow'), L('Испытание 3: дребезг 15 мс', '3-сынақ: 15 мс дірілдеу', 'Test 3: 15 ms bounce')],
          program: prog(PROJECT_START),
          checks: [
            metric('beltToggles', { eq: 4, fail: L('Лента переключилась не 4 раза.', 'Таспа 4 рет ауыспады.', 'The belt did not switch exactly 4 times.') }),
            matchTruth('revToggles', 'holds'),
            metric('stopDelayMs', { max: 20 }),
            metric('beltAfterStop', { eq: false, fail: L('После аварии лента снова включилась.', 'Апаттан кейін таспа қайта қосылды.', 'After the emergency the belt turned on again.') }),
            metric('ledHalfMs', { min: 245, max: 255 }),
            metric('ledMinMs', { min: 240, fail: L('Мигание сбивается: есть слишком частые переключения.', 'Жыпылықтау бұзылады: тым жиі ауысулар бар.', 'The blinking breaks: some switches are far too frequent.') }),
            explainCheck(25),
          ],
          explain: {
            prompt: L('Защита: какие расхождения показали испытания, что ты изменил (одну причину — одно изменение), какие числа это подтверждают и где модель отличается от настоящего стенда?', 'Қорғау: сынақтар қандай сәйкессіздіктерді көрсетті, не өзгерттің (бір себеп — бір өзгеріс), мұны қандай сандар растайды және модель нағыз стендтен қай жерде ерекшеленеді?', 'Defence: which divergences did the tests show, what did you change (one cause, one change), which numbers confirm it and where does the model differ from a real bench?'),
            rubric: [
              L('Названо число переключений ленты и задержка аварии в испытаниях', 'Сынақтардағы таспа ауысулар саны мен апат кідірісі аталды', 'The belt switch count and emergency delay in the tests are named'),
              L('Объяснено, почему нужен антидребезг и защёлка аварии', 'Дірілге қарсы өңдеу мен апат бекітуі неге керек екені түсіндірілді', 'It explains why debouncing and the emergency latch are needed'),
              L('Объяснено исправление мигания у переполнения', 'Толу маңындағы жыпылықтауды түзету түсіндірілді', 'The blinking fix near overflow is explained'),
              L('Названо ограничение модели (скорость loop(), настоящий дребезг, аппаратная авария)', 'Модель шектеуі аталды (loop() жылдамдығы, нағыз дірілдеу, аппараттық апат)', 'A model limit is named (loop() speed, real bounce, hardware emergency)'),
            ],
          },
          hints: [
            L('Сравни три вкладки: в испытании 3 лент переключений больше 4, в испытании 2 сбоит мигание.', 'Үш қойындыны салыстыр: 3-сынақта таспа ауысулары 4-тен көп, 2-сынақта жыпылықтау бұзылады.', 'Compare the three tabs: in test 3 there are more than 4 belt switches, in test 2 the blinking fails.'),
            L('Возьми антидребезг и удержание из уроков 6–8 и защёлку emergency из урока 11.', '6–8 сабақтардан дірілге қарсы өңдеуді және ұстауды, 11-сабақтан emergency бекітуін ал.', 'Take debouncing and hold handling from lessons 6–8 and the emergency latch from lesson 11.'),
            L('Мигание: if (now - blinkAt >= BLINK) { blinkAt += BLINK; … }; коротко на отпускании — только если !holdDone && !emergency.', 'Жыпылықтау: if (now - blinkAt >= BLINK) { blinkAt += BLINK; … }; жібергендегі қысқа — тек !holdDone && !emergency болса.', 'Blinking: if (now - blinkAt >= BLINK) { blinkAt += BLINK; … }; a short press at release — only if !holdDone && !emergency.'),
          ],
          reference: {
            config: { program: projectSketch() },
            explain: 'Во всех трёх испытаниях лента переключилась 4 раза, реверс один раз, авария гасит ленту за 0,4–0,7 мс и защёлкнута флагом emergency. При дребезге 15 мс стартовый скетч давал 35 переключений — добавил антидребезг 30 мс. У переполнения мигание сбивалось из-за now >= blinkAt + 250 — заменил на разность. Ограничение: в модели 1000 проходов loop() в секунду и учебный дребезг, настоящую аварию нужно дублировать аппаратно.',
          },
          wrong: {
            config: { program: PROJECT_START },
            explain: 'Скетч работает: лента включается и выключается кнопкой, авария останавливает, светодиод мигает. Всё как в задании, ничего менять не нужно.',
            why: L('Без антидребезга и защёлки при дребезге лента переключается десятки раз и едет после аварии; у переполнения ломается мигание.', 'Дірілге қарсы өңдеусіз және бекітусіз дірілдеуде таспа ондаған рет ауысады және апаттан кейін жүреді; толу маңында жыпылықтау бұзылады.', 'Without debouncing and the latch, bounce switches the belt dozens of times and it runs after the emergency; near overflow the blinking breaks.'),
          },
          alt: [{ config: { program: projectSketch(40) }, explain: 'Антидребезг 40 мс тоже меньше самого короткого нажатия 200 мс: лента переключилась 4 раза во всех испытаниях, реверс один раз, авария за доли миллисекунды и защёлкнута. Мигание через разность millis() − blinkAt проходит переполнение. В модели нет настоящего электрического дребезга и аппаратной аварии.' }],
          wrongs: [
            {
              config: { program: projectSketch(30, 'now >= blinkAt + BLINK', 'blinkAt = now;') },
              explain: 'Добавил антидребезг 30 мс, удержание с флагом и защёлку аварии. Лента переключается 4 раза, реверс один раз, авария быстрая. Мигание через сумму blinkAt + 250.',
              why: L('Мигание через сумму ломается у переполнения millis(): испытание 2 не пройдено.', 'Қосынды арқылы жыпылықтау millis() толуы маңында бұзылады: 2-сынақ өтпеді.', 'Blinking via the sum breaks at millis() overflow: test 2 fails.'),
            },
          ],
          skill: 'microcontrollers',
        }),
      ],
    },
  ],
}
