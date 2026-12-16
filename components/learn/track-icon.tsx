import { Blocks, Bot, Brain, Building2, Car, ChartLine, Code2, Cog, Compass, Cpu, Drama, Factory, Flower2, Gauge, HandGrab, Hammer, Hash, LayoutDashboard, Lightbulb, MessageSquare, Mountain, Palette, Puzzle, Radar, Rocket, Rotate3d, Route, Scale, ScanEye, Smile, Timer, Trophy, Wifi, Workflow, Zap } from 'lucide-react'

import { cn } from '@/lib/utils'

// WeDo 2.0 tracks use Smile, Cog, ScanEye and Puzzle; the electronics tracks Zap, Cpu, Gauge, Car and Wifi;
// the SPIKE and WeDo lab modules ChartLine … Lightbulb.
const ICONS = { Rocket, Hammer, Blocks, Radar, Compass, Code2, Cog, Trophy, Brain, Bot, Smile, ScanEye, Puzzle, Zap, Cpu, Gauge, Car, Wifi, ChartLine, Rotate3d, Mountain, Palette, HandGrab, Route, Workflow, Factory, Drama, Hash, Scale, Flower2, Building2, Lightbulb, Timer, MessageSquare, LayoutDashboard }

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
