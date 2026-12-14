import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import type { Locale } from '@/lib/i18n/config'

const ports = ['M1','M2','M3','M4','RC1','RC2','RC3','RC4','A1','A2','A3','D1','D2','D3','D4','I2C1','I2C2','I2C3','I2C4','UART']
const key = 'roboeasy:matrix:ma321:v1'

export function MatrixCourse({lang}: {lang: Locale}) {
  const t = (ru: string, kk: string, en: string) => ({ru, kk, en})[lang]
  const groups = [
    t('Контроллер и шасси','Контроллер және шасси','Controller and chassis'),
    t('Приводы и механика','Жетектер мен механика','Actuators and mechanics'),
    t('Линия и ориентация','Сызық пен бағыт','Line and heading'),
    t('Камера и соревнования','Камера мен жарыс','Vision and competition'),
  ]
  const lessons = [
    {
      title: t('Карта Mini R4','Mini R4 порттары','Mini R4 ports'),
      body: t('На Mini R4 четыре выхода M для моторов, четыре RC для сервоприводов, три аналоговых разъёма A и четыре цифровых D. Для I²C есть четыре канала. На учебной панели выбери любой аналоговый вход для потенциометра из дополнительного набора.',
        'Mini R4 тақтасында моторға 4 M, сервожетекке 4 RC, аналогтық сигналға 3 A, цифрлық сигналға 4 D және 4 I²C арнасы бар. Қосымша потенциометр үшін аналогтық кірісті таңда.',
        'Mini R4 has four M motor outputs, four RC servo outputs, three analog A and four digital D connectors, plus four I²C channels. Pick an analog input for an optional potentiometer.'),
      device: t('Потенциометр','Потенциометр','Potentiometer'), port: 'A',
    },
    {
      title: t('Два ведущих колеса','Екі жетекші дөңгелек','Two driven wheels'),
      body: t('Закрепи моторы симметрично. Поставь одинаковые колёса и проверь, что оси параллельны. Подключи левый мотор к M1, правый к M2. В MATRIXblock выбери MA321 / MA300 и проверь каждый мотор отдельно на малой мощности. Если робот крутится на месте, поменяй направление одного мотора в программе.',
      'Моторларды симметриялы бекіт. Бірдей дөңгелектердің осьтері параллель болсын. Сол моторды M1, оң моторды M2 портына қос. MATRIXblock ішінде MA321 / MA300 таңда. Әр моторды аз қуатта тексер. Робот орнында айналса, бір мотор бағытын бағдарламада өзгерт.',
      'Mount matching wheels on parallel axles. Map left to M1 and right to M2. In MATRIXblock select MA321 / MA300. Test each motor separately at low power. If the robot spins in place, reverse one motor in software.'),
      device: t('Левый мотор','Сол мотор','Left motor'), port:'M1',
    },
    {
      title: t('Путь по энкодеру','Энкодермен жол өлшеу','Encoder distance'),
      body: t('Подключи правый мотор по схеме прошлого урока. Обнули счётчики, прокрути колесо на один оборот и запиши число отсчётов N. Путь равен π × диаметр × отсчёты / N. При диаметре 6 см два оборота дают около 37,7 см. Сравни с линейкой и оцени проскальзывание.',
      'Оң моторды алдыңғы сызбаға сай қос. Санауышты нөлде. Бір айналымдағы N импульсті өлше. Жол = π × диаметр × импульс саны / N. Диаметр 6 см болса, екі айналым шамамен 37,7 см. Сызғышпен тексер.',
      'Connect the right motor as before. Zero its encoder, turn the wheel once and record N counts. Distance = π × diameter × counts / N. Two turns of a 6 cm wheel give about 37.7 cm. Measure actual travel to estimate slip.'),
      device:t('Правый мотор','Оң мотор','Right motor'), port:'M2',
    },
    {
      title:t('Захват с сервоприводом','Сервожетекті қысқыш','Servo gripper'),
      body:t('Закрепи одну губку на раме, вторую на рычаге сервопривода. Выбери свободный RC. Начни со среднего положения и меняй угол по 5°. Запиши положения, в которых губки отпускают и удерживают кубик. Ограничь ход до упора.',
      'Бір жақты рамаға, екіншісін сервожетек иініне бекіт. Бос RC таңда. Ортадан бастап бұрышты 5° қадаммен өзгерт. Текшені ұстайтын және босататын бұрыштарды жаз. Механикалық шекке жетпей тоқта.',
      'Fix one jaw to the frame and the other to the servo horn. Choose a free RC output. Start at mid travel and step by 5°. Record release and grip angles. Stop short of the mechanical limit.'),
      device:t('Сервопривод','Сервожетек','Servo'), port:'RC',
    },
    {
      title:t('Десять каналов линии','Сызықтың он арнасы','Ten line channels'),
      body:t('Установи Line Tracer поперёк линии перед колёсами. Все десять каналов передают данные через один I²C. Измерь ошибку по центру, слева и справа. Если линия справа, ускорь левое колесо и замедли правое. При потере линии остановись.',
      'Line Tracer датчигін дөңгелек алдына сызыққа көлденең орнат. Он арна бір I²C арқылы дерек береді. Ортаны, оң және сол жақты өлше. Сызық оңда болса, сол дөңгелекті жылдамдат, оңын баяулат. Сызық жоғалса тоқта.',
      'Mount the array across the line ahead of the wheels. All ten channels share one I²C connection. Check the error at center, left and right. For a line on the right, speed up the left wheel and slow the right. Stop if the line disappears.'),
      device:'Line Tracer 10CH', port:'I2C',
    },
    {
      title:t('Поворот по гироскопу','Гироскоппен бұрылу','Gyro turn'),
      body:t('Встроенная шестиосевая IMU измеряет ускорение и угловую скорость. На неподвижном роботе измерь смещение гироскопа. Вычитай его из скорости и суммируй скорость × время в секундах. При 45°/с за 2 с какой угол накопится?',
      'Кіріктірілген IMU үдеу мен бұрыштық жылдамдықты өлшейді. Тыныштықтағы ығысуды өлшеп, жылдамдықтан шегер. Жылдамдық пен секунд көбейтінділерін қос. 45°/с жылдамдықпен 2 секундта қанша градус?',
      'The onboard IMU measures acceleration and angular rate. Measure gyro bias at rest, subtract it and accumulate rate times elapsed seconds. What angle results from 45°/s for 2 s?'),
      choices:['45°','90°','180°'], answer:1,
    },
    {
      title:t('Дополнение M-Vision V2','Қосымша M-Vision V2','Optional M-Vision V2'),
      body:t('Закрепи камеру над захватом и выбери UART. Для режима, который выдаёт центр объекта, сравни X объекта с серединой кадра. Например, при ширине 320 и X = 210 цель правее центра на 50 пикселей. Поверни вправо, проверь новый кадр. Если данные устарели, остановись.',
      'Камераны қысқыш үстіне орнатып, UART таңда. Нысан ортасын беретін режимде X мәнін кадр ортасымен салыстыр. Ені 320, X = 210 болса, нысан оңға 50 пиксель ығысқан. Оңға бұрылып, қайта тексер. Дерек ескірсе тоқта.',
      'Mount the camera above the gripper and choose UART. In a mode reporting object centers, compare X with half the frame width. For width 320 and X = 210 the target is 50 pixels right. Turn right and sample again. Stop on stale data.'),
      device:'M-Vision V2', port:'UART',
    },
    {
      title:t('Автономная миссия','Автономды миссия','Autonomous mission'),
      body:t('Учебное поле по мотивам WRO RoboMission. Пройди по линии до перекрёстка, остановись, закрой захват, поверни на 90° и доставь кубик. Для каждого шага задай тайм-аут. Запиши результат пяти попыток. Где из двух вариантов производитель проводит программу Apex для Mini R4? В V5RC действуют свои требования к контроллеру V5 и деталям.',
      'Сызықпен қиылысқа жет, тоқта, қысқышты жап, 90° бұрылып текшені жеткіз. Әр қадамға уақыт шегін қой. Бес нәтижені жаз. Mini R4 үшін Apex қай жарысқа арналған? V5RC өз V5 контроллерін талап етеді.',
      'Follow a line to a junction, stop, grip, turn 90° and deliver a cube. Set a timeout per step. Record five trials. Which event does MATRIX target with its Mini R4 Apex program? V5RC has its own V5 controller and parts rules.'),
      choices:['WRO RoboMission','VEX V5RC'], answer:0,
    },
  ]
  const [index, setIndex] = useState(0)
  const [done, setDone] = useState<number[]>([])
  const [answer, setAnswer] = useState('')
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(key) ?? '[]')
      if (Array.isArray(saved)) setDone(lessons.map((_, i) => i).filter(i => saved.includes(i)))
    } catch { /* Private browsing may disable storage. */ }
  }, [])
  const lesson = lessons[index]
  const options = lesson.choices ?? ports
  const correct = (value: string) => lesson.port ? value.startsWith(lesson.port) : value === lesson.choices?.[lesson.answer!]
  function select(i: number) {
    setIndex(i)
    setAnswer('')
  }
  function check(value: string) {
    setAnswer(value)
    if (correct(value) && !done.includes(index)) {
      const next = [...done,index]
      setDone(next)
      try { localStorage.setItem(key,JSON.stringify(next)) } catch { /* Session only. */ }
    }
  }
  return <section className="grid gap-4">
    <header className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="m-0 text-2xl">MATRIX R4 MissionGo · MA321</h2>
      <strong>{done.length} / {lessons.length}</strong>
    </header>
    <div className="grid items-start gap-4 md:grid-cols-[17rem_minmax(0,1fr)]">
      <nav className="grid gap-2" aria-label="MATRIX">
        {groups.map((group,i) => <details key={group} open={Math.floor(index/2) === i} className="rounded-xl border-2 border-outline bg-card p-3">
          <summary className="cursor-pointer font-bold">{group}</summary>
          {lessons.slice(i*2,i*2+2).map((item,j) => {
            const n = i*2+j
            return <button key={n} className={'mt-2 block w-full cursor-pointer rounded-lg p-2 text-left text-sm ' + (index === n ? 'bg-primary text-primary-foreground' : 'bg-surface-2')}
              onClick={() => select(n)} aria-current={index === n ? 'step' : undefined}>{done.includes(n) && '✓ '}{item.title}</button>
          })}
        </details>)}
      </nav>
      <Card className="min-w-0 gap-4">
        <h3 className="m-0 text-2xl">{lesson.title}</h3>
        <p className="m-0 leading-relaxed">{lesson.body}</p>
        {lesson.device && <strong>{t('Выбери порт','Портты таңда','Choose a port')} · {lesson.device}</strong>}
        <div className={lesson.device ? 'grid grid-cols-4 gap-2 rounded-2xl bg-[#123c40] p-3' : 'flex flex-wrap gap-2'}>
          {options.map(value => <button key={value} aria-pressed={answer === value} onClick={() => check(value)}
            className={'min-h-11 cursor-pointer rounded-lg border-2 border-outline px-1 text-sm font-bold text-black sm:px-3 ' +
              (answer === value ? correct(value) ? 'bg-green-300' : 'bg-red-200' : 'bg-white hover:bg-yellow-100')}>{value}</button>)}
        </div>
        <div role="status">{answer && (correct(answer) ? t('Верно!','Дұрыс!','Correct!') :
          t('Попробуй ещё раз. Сверь назначение и обозначение.','Қайта таңда. Белгісін тексер.','Try again. Check the function and label.'))}</div>
        {index < lessons.length-1 && <Button onClick={() => select(index+1)}>{t('Следующий урок','Келесі сабақ','Next lesson')} →</Button>}
        <footer className="flex flex-wrap gap-4 text-sm underline">
          <a href="https://www.matrixrobotics.com/product/set/competition-set/matrix-r4-missiongo-set">MA321</a>
          <a href="https://github.com/Matrix-Robotics/MatrixMiniR4">Mini R4 · Arduino IDE</a>
          <a href="https://www.matrixrobotics.com/matrixblock-software">MATRIXblock</a>
        </footer>
      </Card>
    </div>
  </section>
}
