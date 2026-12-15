/** Program generator for S10: one cell controller assembled from switchable parts. */

export interface CellOpts {
  speed?: number
  /** belt on A and feeder on B (true) or the two swapped (false) */
  ports?: boolean
  /** degrees per feed command */
  feedDeg?: number
  /** sync: next part after the previous left the station; gap: by belt degrees; timer: every N ms */
  feed?: { kind: 'sync' } | { kind: 'gap'; deg: number } | { kind: 'timer'; ms: number }
  /** entry: count when a part enters (state machine); level: every loop while a part is there; none */
  count?: 'entry' | 'level' | 'none'
  /** reject defects: by belt degrees after the part left the station, by clock, at once, or not at all */
  reject?: { kind: 'deg'; deg: number } | { kind: 'time'; ms: number } | { kind: 'now' } | null
  /** count flipped parts: yellow only, or any non-white */
  flips?: 'yellow' | 'nonwhite' | null
  /** jam detection threshold, ms (null: none) */
  jam?: number | null
  /** after the reset button: back to MEASURE (keeps the part counted) or WAIT (counts it again); null: never resume */
  resume?: 'measure' | 'wait' | null
  parts?: number
}

export function cellProgram(o: CellOpts = {}): string {
  const speed = o.speed ?? 500
  const belt = o.ports === false ? 'port.B' : 'port.A'
  const feeder = o.ports === false ? 'port.A' : 'port.B'
  const feedDeg = o.feedDeg ?? 360
  const feed = o.feed ?? { kind: 'sync' }
  const count = o.count ?? 'entry'
  const reject = o.reject === undefined ? null : o.reject
  const parts = o.parts ?? 5
  const L: string[] = []
  L.push('from hub import port, light_matrix', 'import motor', 'import color_sensor', 'import distance_sensor', 'import force_sensor', 'import color', 'import runloop', 'import time', '')
  L.push(`BELT = ${belt}`, `FEEDER = ${feeder}`, `SPEED = ${speed}`, `PARTS = ${parts}`, '', 'count = 0', 'rejected = 0', 'flips = 0', '')
  L.push('async def main():', '    global count, rejected, flips', '    motor.run(BELT, SPEED)', '    fed = 0', '    state = "FEED"', '    bad = False', '    t_in = 0', '    red_at = -1', '    marked = False', '    last_feed = -100000', '    while True:', '        now = time.ticks_ms()', '        here = distance_sensor.distance(port.D) < 100', '        c = color_sensor.color(port.C)')
  // feeding
  if (feed.kind === 'sync') {
    L.push('        # подача: следующая деталь, когда станция свободна', '        if state == "FEED" and fed < PARTS:', `            await motor.run_for_degrees(FEEDER, ${feedDeg}, 600)`, '            fed = fed + 1', '            state = "WAIT"')
  } else if (feed.kind === 'gap') {
    L.push(`        # подача: через ${feed.deg}° ленты после предыдущей`, `        if fed < PARTS and motor.relative_position(BELT) - last_feed >= ${feed.deg}:`, '            last_feed = motor.relative_position(BELT)', `            motor.run_for_degrees(FEEDER, ${feedDeg}, 900)`, '            fed = fed + 1')
  } else {
    L.push(`        # подача: по таймеру каждые ${feed.ms} мс`, `        if fed < PARTS and time.ticks_diff(now, last_feed) >= ${feed.ms}:`, '            last_feed = now', `            motor.run_for_degrees(FEEDER, ${feedDeg}, 900)`, '            fed = fed + 1')
  }
  const waitState = feed.kind === 'sync' ? 'state == "WAIT"' : '(state == "WAIT" or state == "FEED")'
  L.push('        # деталь пришла на станцию', `        if ${waitState} and here:`, '            state = "MEASURE"', '            t_in = now')
  if (count === 'entry') L.push('            count = count + 1')
  L.push('        if state == "MEASURE":')
  if (count === 'level') L.push('            count = count + 1')
  L.push('            if c == color.RED:', '                bad = True')
  if (o.flips === 'yellow') L.push('            if c == color.YELLOW and not marked:', '                flips = flips + 1', '                marked = True')
  if (o.flips === 'nonwhite') L.push('            if c != color.WHITE and c != color.BLACK and not marked:', '                flips = flips + 1', '                marked = True')
  L.push('            if not here:', '                # деталь ушла со станции')
  if (reject) L.push('                if bad:', reject.kind === 'time' ? '                    red_at = now' : '                    red_at = motor.relative_position(BELT)')
  L.push('                bad = False', '                marked = False', `                state = ${feed.kind === 'sync' ? '"FEED"' : '"WAIT"'}`)
  if (o.jam) {
    L.push(`            elif time.ticks_diff(now, t_in) > ${o.jam}:`, '                # деталь стоит слишком долго: затор', '                motor.stop(BELT)', '                state = "JAM"', '                light_matrix.write("JAM")')
  }
  if (o.jam) {
    L.push('        if state == "JAM" and force_sensor.pressed(port.F):')
    if (o.resume) L.push('            motor.run(BELT, SPEED)', `            state = "${o.resume === 'measure' ? 'MEASURE' : 'WAIT'}"`, '            t_in = now')
    else L.push('            light_matrix.write("JAM")')
  }
  if (reject) {
    if (reject.kind === 'now') L.push('        if bad:', '            motor.run_for_degrees(port.E, 360, 1000)', '            rejected = rejected + 1', '            bad = False')
    else {
      const cond = reject.kind === 'deg' ? `motor.relative_position(BELT) - red_at >= ${reject.deg}` : `time.ticks_diff(now, red_at) >= ${reject.ms}`
      L.push('        # отбраковка: толкатель, когда деталь дошла до него', `        if red_at >= 0 and ${cond}:`, '            motor.run_for_degrees(port.E, 360, 1000)', '            rejected = rejected + 1', '            red_at = -1')
    }
  }
  L.push('        if state != "JAM":', '            light_matrix.write(str(count))', '        await runloop.sleep_ms(20)', '', 'runloop.run(main())', '')
  return L.join('\n')
}
