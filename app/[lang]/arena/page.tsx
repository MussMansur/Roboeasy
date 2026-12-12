import type { Metadata } from 'next'
import { notFound } from 'next/navigation'

import { AppShell } from '@/components/app-shell'
import { Arena } from '@/components/arena/arena'
import { isLocale } from '@/lib/i18n'
import { getArenaText } from '@/lib/i18n/arena'

type Params = { params: Promise<{ lang: string }> }

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { lang } = await params
  if (!isLocale(lang)) return {}
  const t = getArenaText(lang)
  return { title: `${t.title} — RoboEasy`, description: t.intro, alternates: { canonical: `/${lang}/arena` } }
}

export default async function ArenaPage({ params }: Params) {
  const { lang } = await params
  if (!isLocale(lang)) notFound()
  return (
    <AppShell lang={lang} practice="arena">
      <Arena lang={lang} t={getArenaText(lang)} />
    </AppShell>
  )
}
