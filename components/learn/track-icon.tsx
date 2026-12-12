import { Blocks, Bot, Brain, Car, Code2, Cog, Compass, Cpu, Gauge, Hammer, Puzzle, Radar, Rocket, ScanEye, Smile, Trophy, Wifi, Zap } from 'lucide-react'

import { cn } from '@/lib/utils'

// WeDo 2.0 tracks use Smile, Cog, ScanEye and Puzzle; the electronics tracks Zap, Cpu, Gauge, Car and Wifi.
const ICONS = { Rocket, Hammer, Blocks, Radar, Compass, Code2, Cog, Trophy, Brain, Bot, Smile, ScanEye, Puzzle, Zap, Cpu, Gauge, Car, Wifi }

/** The track's icon on its colour (course.json: icon, color). */
export function TrackIcon({ icon, color, className }: { icon: string; color: string; className?: string }) {
  const Icon = ICONS[icon as keyof typeof ICONS] ?? Rocket
  return (
    <span
      className={cn('grid size-12 shrink-0 place-items-center rounded-(--radius-sm) border-(length:--stroke) border-outline text-[#14110a] shadow-(--shadow-press)', className)}
      style={{ background: color }}
      aria-hidden="true"
    >
      <Icon className="size-6" />
    </span>
  )
}
