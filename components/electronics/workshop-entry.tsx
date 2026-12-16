import dynamic from 'next/dynamic'
import type { Locale } from '@/lib/i18n/config'
export const Workshop = dynamic(() => import('./workshop'), { ssr: false })
export function WorkshopLinks({
  lang,
  board = 'uno',
  list = false,
}: {
  lang: Locale
  board?: string
  list?: boolean
}) {
  const labels = {
    ru: ['Собрать по шагам', 'Открыть готовый пример', 'Свободная сборка', 'Мои роботы', 'Погрузчик с захватом'],
    en: ['Guided build', 'Open example', 'Free build', 'My robots', 'Gripper example'],
    kk: ['Қадаммен жинау', 'Үлгіні ашу', 'Еркін құрастыру', 'Менің роботтарым', 'Қысқышы бар робот'],
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      {['guided', 'example', 'free', 'list', 'picker'].map((v, i) =>
        list && i !== 3 ? null : (
          <a
            key={v}
            className="inline-flex min-h-11 items-center rounded-lg border-2 border-outline bg-card px-3 text-sm font-bold hover:bg-surface-2"
            href={'/' + lang + '/electronics/lab?workshop=' + v + '&board=' + board}
          >
            {labels[lang][i]}
          </a>
        ),
      )}
    </div>
  )
}
