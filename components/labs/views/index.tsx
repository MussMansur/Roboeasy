'use client'

/** Scene views by kind; each loads only when a lesson uses it (3D ones are heavy). */

import dynamic from 'next/dynamic'
import type { ComponentType } from 'react'

import { Skeleton } from '@/components/ui/skeleton'
import { SCENES } from '@/lib/labs/scenes'
import type { SceneViewProps } from './types'

const loading = () => <Skeleton className="h-56 w-full" />

export const VIEWS: Record<string, ComponentType<SceneViewProps>> = {
  trace: dynamic(() => import('./trace-view'), { ssr: false, loading }),
  counter: dynamic(() => import('./counter-view'), { ssr: false, loading }),
  imu: dynamic(() => import('./imu-view'), { ssr: false, loading }),
  mech: dynamic(() => import('./mech-view'), { ssr: false, loading }),
  cart: dynamic(() => import('./cart-view'), { ssr: false, loading }),
  stand: dynamic(() => import('./stand-view'), { ssr: false, loading }),
  optics: dynamic(() => import('./optics-view'), { ssr: false, loading }),
  sonar: dynamic(() => import('./sonar-view'), { ssr: false, loading }),
  balance: dynamic(() => import('./balance-view'), { ssr: false, loading }),
  garden: dynamic(() => import('./garden-view'), { ssr: false, loading }),
  grip: dynamic(() => import('./grip-view'), { ssr: false, loading }),
  odo: dynamic(() => import('./odo-view'), { ssr: false, loading }),
  tasks: dynamic(() => import('./tasks-view'), { ssr: false, loading }),
  cell: dynamic(() => import('./cell-view'), { ssr: false, loading }),
  city: dynamic(() => import('./city-view'), { ssr: false, loading }),
  workshop: dynamic(() => import('./workshop-view'), { ssr: false, loading }),
}

const SketchView = dynamic(() => import('./sketch-view'), { ssr: false, loading })

/** The view of a scene kind: its own picture, or the generic sketch view of the AI / Arduino / ESP32 scenes. */
export function viewOf(kind: string): ComponentType<SceneViewProps> | undefined {
  return VIEWS[kind] ?? (SCENES[kind]?.sketch ? SketchView : undefined)
}
