import type { Locale } from './config'

/** Texts of the lab's projects: ready devices, «My projects», sharing and the .ino download. */

type ProjectText = { title: string; text: string; try: string }

const ru = {
  open: 'Проекты',
  title: 'Проекты',
  lead: 'Готовые устройства из деталей лаборатории: открой, запусти, разбери и переделай по-своему. Свой проект можно сохранить и отправить другу ссылкой.',
  tabReady: 'Готовые',
  tabMine: 'Мои проекты',
  openProject: 'Открыть',
  tryIt: 'Попробуй',
  confirmOpen: 'Схема и код на верстаке будут заменены проектом. Продолжить?',
  opened: 'Проект открыт: нажми «Запустить»',
  saveTitle: 'Сохранить то, что на верстаке',
  namePlaceholder: 'Название проекта',
  defaultName: 'Мой проект',
  save: 'Сохранить',
  saved: 'Проект сохранён',
  empty: 'Пока пусто. Собери что-нибудь на верстаке и сохрани — проект появится здесь.',
  remove: 'Удалить',
  confirmRemove: 'Удалить проект «{name}»?',
  parts: 'деталей: {n}',
  share: 'Поделиться',
  shareDone: 'Ссылка на проект скопирована',
  shareFail: 'Не получилось скопировать. Ссылка в адресной строке.',
  sharedOpened: 'Открыт проект по ссылке',
  sharedBroken: 'Ссылка на проект повреждена',
  download: 'Скачать .ino',
  downloadHint: 'Скетч для Arduino IDE: залей его в настоящую плату.',
  close: 'Закрыть',
  projects: {
    rainbow: {
      title: 'Радуга',
      text: 'Лента NeoPixel переливается всеми цветами. ColorHSV, циклы и массив светодиодов.',
      try: 'Поменяй hue += 768 на 3000 — радуга побежит быстрее.',
    },
    parking: {
      title: 'Парктроник',
      text: 'Дальномер меряет расстояние, индикатор показывает сантиметры, пищалка пищит тем чаще, чем ближе стена.',
      try: 'Подвинь ползунок «Расстояние» у дальномера.',
    },
    plant: {
      title: 'Умная теплица',
      text: 'Датчик влажности почвы и реле с насосом: сухо — полив включается, мокро — выключается. На дисплее проценты.',
      try: 'Сделай почву влажнее ползунком и посмотри на реле.',
    },
    fire: {
      title: 'Пожарная тревога',
      text: 'Датчик газа MQ-2 чует дым: лента мигает красным, сирена воет. В чистом воздухе горит спокойный зелёный.',
      try: 'Подними ползунок «Газ» выше середины.',
    },
    fan: {
      title: 'Вентилятор по жаре',
      text: 'DHT11 меряет температуру, мотор крутится тем быстрее, чем жарче. Индикатор показывает градусы.',
      try: 'Поставь температуру 40 °C, потом 20 °C.',
    },
    counter: {
      title: 'Счётчик посетителей',
      text: 'ИК-датчик замечает, кто прошёл мимо, индикатор считает, пищалка коротко пикает.',
      try: 'Включи и выключи галочку «Препятствие» у ИК-датчика несколько раз.',
    },
    nightlight: {
      title: 'Умный ночник',
      text: 'Фоторезистор чувствует свет: в темноте лента горит тёплым светом, днём гаснет.',
      try: 'Убавь «Свет» у фоторезистора до нуля.',
    },
    joycar: {
      title: 'Мотор на джойстике',
      text: 'Ручка джойстика вперёд — колесо крутится вперёд, назад — назад. Скорость плавная, через ШИМ.',
      try: 'Двигай «Ручку по Y» у джойстика.',
    },
    stopwatch: {
      title: 'Секундомер',
      text: 'Кнопка запускает и останавливает время, индикатор показывает минуты и секунды с двоеточием.',
      try: 'Во время запуска нажми кнопку на макетке.',
    },
    security: {
      title: 'Охрана',
      text: 'Датчик движения PIR видит человека: реле включает прожектор, пищалка играет сирену 3 секунды.',
      try: 'Поставь галочку «Движение перед датчиком».',
    },
  } as Record<string, ProjectText>,
}

const kk: typeof ru = {
  open: 'Жобалар',
  title: 'Жобалар',
  lead: 'Зертхана бөлшектерінен жасалған дайын құрылғылар: аш, іске қос, бөлшекте және өзіңше өзгерт. Өз жобаңды сақтап, досыңа сілтемемен жібере аласың.',
  tabReady: 'Дайын',
  tabMine: 'Менің жобаларым',
  openProject: 'Ашу',
  tryIt: 'Байқап көр',
  confirmOpen: 'Үстелдегі сызба мен код жобамен ауыстырылады. Жалғастырасың ба?',
  opened: 'Жоба ашылды: «Іске қосу» батырмасын бас',
  saveTitle: 'Үстелдегіні сақтау',
  namePlaceholder: 'Жоба атауы',
  defaultName: 'Менің жобам',
  save: 'Сақтау',
  saved: 'Жоба сақталды',
  empty: 'Әзірге бос. Үстелде бірдеңе құрастырып сақта — жоба осында пайда болады.',
  remove: 'Жою',
  confirmRemove: '«{name}» жобасын жою керек пе?',
  parts: 'бөлшек: {n}',
  share: 'Бөлісу',
  shareDone: 'Жоба сілтемесі көшірілді',
  shareFail: 'Көшіру сәтсіз аяқталды. Сілтеме мекенжай жолағында.',
  sharedOpened: 'Сілтеме бойынша жоба ашылды',
  sharedBroken: 'Жоба сілтемесі бүлінген',
  download: '.ino жүктеу',
  downloadHint: 'Arduino IDE-ге арналған скетч: оны нағыз платаға жүкте.',
  close: 'Жабу',
  projects: {
    rainbow: {
      title: 'Кемпірқосақ',
      text: 'NeoPixel лентасы барлық түспен құбылады. ColorHSV, циклдар және жарықдиодтар массиві.',
      try: 'hue += 768-ді 3000-ға ауыстыр — кемпірқосақ жылдамырақ жүгіреді.',
    },
    parking: {
      title: 'Парктроник',
      text: 'Қашықтық өлшегіш қашықтықты өлшейді, индикатор сантиметрді көрсетеді, қабырға жақындаған сайын дыбыс жиілейді.',
      try: 'Өлшегіштің «Қашықтық» жүгірткісін жылжыт.',
    },
    plant: {
      title: 'Ақылды жылыжай',
      text: 'Топырақ ылғалдылығы датчигі мен сорғысы бар реле: құрғақ болса суару қосылады, дымқыл болса өшеді. Дисплейде пайыз.',
      try: 'Жүгірткімен топырақты дымқылдау қылып, релеге қара.',
    },
    fire: {
      title: 'Өрт дабылы',
      text: 'MQ-2 газ датчигі түтінді сезеді: лента қызыл жыпылықтайды, сирена шулайды. Таза ауада жасыл түс жанады.',
      try: '«Газ» жүгірткісін ортасынан жоғары көтер.',
    },
    fan: {
      title: 'Ыстықта желдеткіш',
      text: 'DHT11 температураны өлшейді, ыстық болған сайын мотор жылдамырақ айналады. Индикатор градусты көрсетеді.',
      try: 'Температураны 40 °C, кейін 20 °C қой.',
    },
    counter: {
      title: 'Келушілер санағышы',
      text: 'ИҚ датчигі жанынан кім өткенін байқайды, индикатор санайды, дыбыстағыш қысқа шырылдайды.',
      try: 'ИҚ датчигіндегі «Кедергі» белгісін бірнеше рет қосып-өшір.',
    },
    nightlight: {
      title: 'Ақылды түнгі шам',
      text: 'Фоторезистор жарықты сезеді: қараңғыда лента жылы жарықпен жанады, күндіз сөнеді.',
      try: 'Фоторезистордың «Жарық» мәнін нөлге дейін азайт.',
    },
    joycar: {
      title: 'Джойстикпен мотор',
      text: 'Джойстик тұтқасы алға — дөңгелек алға айналады, артқа — артқа. Жылдамдық ШИМ арқылы бірқалыпты өзгереді.',
      try: 'Джойстиктің «Y бойынша тұтқа» мәнін жылжыт.',
    },
    stopwatch: {
      title: 'Секундөлшер',
      text: 'Түйме уақытты қосады және тоқтатады, индикатор минут пен секундты қос нүктемен көрсетеді.',
      try: 'Іске қосылған кезде макет тақтасындағы түймені бас.',
    },
    security: {
      title: 'Күзет',
      text: 'PIR қозғалыс датчигі адамды көреді: реле прожекторды қосады, дыбыстағыш 3 секунд сирена ойнатады.',
      try: '«Датчик алдында қозғалыс» белгісін қой.',
    },
  },
}

const en: typeof ru = {
  open: 'Projects',
  title: 'Projects',
  lead: 'Ready devices made from the lab’s parts: open one, run it, take it apart and make it your own. Save your own project and send it to a friend as a link.',
  tabReady: 'Ready',
  tabMine: 'My projects',
  openProject: 'Open',
  tryIt: 'Try it',
  confirmOpen: 'The circuit and code on the bench will be replaced by the project. Continue?',
  opened: 'Project opened: press Run',
  saveTitle: 'Save what is on the bench',
  namePlaceholder: 'Project name',
  defaultName: 'My project',
  save: 'Save',
  saved: 'Project saved',
  empty: 'Nothing here yet. Build something on the bench and save it — it will show up here.',
  remove: 'Delete',
  confirmRemove: 'Delete the project «{name}»?',
  parts: 'parts: {n}',
  share: 'Share',
  shareDone: 'Project link copied',
  shareFail: 'Could not copy. The link is in the address bar.',
  sharedOpened: 'Opened a shared project',
  sharedBroken: 'The project link is broken',
  download: 'Download .ino',
  downloadHint: 'A sketch for the Arduino IDE: upload it to a real board.',
  close: 'Close',
  projects: {
    rainbow: {
      title: 'Rainbow',
      text: 'A NeoPixel stick shimmers in every colour. ColorHSV, loops and an array of LEDs.',
      try: 'Change hue += 768 to 3000 and the rainbow runs faster.',
    },
    parking: {
      title: 'Parking sensor',
      text: 'The rangefinder measures the distance, the display shows centimetres, the buzzer beeps faster as the wall gets closer.',
      try: 'Move the rangefinder’s Distance slider.',
    },
    plant: {
      title: 'Smart greenhouse',
      text: 'A soil moisture sensor and a relay with a pump: dry soil turns watering on, wet soil turns it off. The display shows percent.',
      try: 'Make the soil wetter with the slider and watch the relay.',
    },
    fire: {
      title: 'Fire alarm',
      text: 'The MQ-2 gas sensor smells smoke: the stick flashes red and the siren wails. In clean air a calm green glows.',
      try: 'Raise the Gas slider above the middle.',
    },
    fan: {
      title: 'Fan for hot days',
      text: 'The DHT11 measures the temperature, the motor turns faster the hotter it is. The display shows degrees.',
      try: 'Set the temperature to 40 °C, then 20 °C.',
    },
    counter: {
      title: 'Visitor counter',
      text: 'The IR sensor notices who walks past, the display counts, the buzzer gives a short beep.',
      try: 'Tick and untick Obstacle on the IR sensor a few times.',
    },
    nightlight: {
      title: 'Smart night light',
      text: 'The photoresistor feels the light: in the dark the stick glows warm, in daylight it goes out.',
      try: 'Turn the photoresistor’s Light down to zero.',
    },
    joycar: {
      title: 'Joystick motor',
      text: 'Stick forward and the wheel turns forward, back and it turns back. The speed is smooth, with PWM.',
      try: 'Move the joystick’s Stick Y.',
    },
    stopwatch: {
      title: 'Stopwatch',
      text: 'A button starts and stops the time, the display shows minutes and seconds with a colon.',
      try: 'While it runs, press the button on the breadboard.',
    },
    security: {
      title: 'Security',
      text: 'The PIR motion sensor sees a person: the relay turns on a floodlight and the buzzer plays a siren for 3 seconds.',
      try: 'Tick Motion in front of the sensor.',
    },
  },
}

export type ProjectsText = typeof ru
export const getProjectsText = (lang: Locale): ProjectsText => ({ ru, kk, en })[lang]
