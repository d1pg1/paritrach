"use client"

import { useEffect, useRef, useState } from "react"
import { useLocale, useTranslations } from "next-intl"
import type { BetResult, ChanceHistory, ChanceMarker, ChancePoint } from "@/lib/chance-history"
import { toPercentages } from "@/lib/matchup-model"
import { shortSelection } from "./MarketOutcomes"

interface Player {
  id: string
  name: string
  color: string
}

const REFRESH_INTERVAL = 30_000
const HEIGHT = 232
/** Below the plot: one row of won / lost bets per player, then the kick-off times. */
const ROW = 18
const AXIS = 22
const PAD = { top: 16, right: 10, bottom: AXIS + 2 * ROW + 2, left: 28 }
/** Width of the break between two groups of matches, in px. */
const GAP = 14
/** Events closer than this share one mark, in px. */
const MARK_WIDTH = 18

// Win / draw / loss through the round: three lines, with goals and red cards on the line of
// whoever gained from them, and a row per player with the bets won and lost. Loaded only when a duel is unfolded.
export function ChanceChart({ roundId, a, b }: { roundId: string; a: Player; b: Player }) {
  const t = useTranslations("matchup")
  const [history, setHistory] = useState<ChanceHistory | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let cancelled = false
    let timer: ReturnType<typeof setTimeout> | undefined
    async function load() {
      let again = true
      try {
        const res = await fetch(`/api/rounds/${roundId}/chance-history?a=${a.id}&b=${b.id}`)
        if (!res.ok) throw new Error(String(res.status))
        const data: ChanceHistory = await res.json()
        if (cancelled) return
        setHistory(data)
        setFailed(false)
        again = data.live
      } catch {
        if (!cancelled) setFailed(true)
      }
      if (!cancelled && again) timer = setTimeout(load, REFRESH_INTERVAL)
    }
    load()
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [roundId, a.id, b.id])

  return (
    <section>
      <h3 className="mb-2 text-xs font-semibold text-fg-2">{t("historyTitle")}</h3>
      {history && history.points.length > 0 ? (
        <Plot history={history} a={a} b={b} />
      ) : history ? (
        <p className="py-4 text-center text-xs text-subtle">{t("historyEmpty")}</p>
      ) : failed ? (
        <p className="py-4 text-center text-xs text-subtle">{t("historyError")}</p>
      ) : (
        <div className="animate-pulse rounded-lg bg-surface-2/60" style={{ height: HEIGHT + 40 }} />
      )}
    </section>
  )
}

function Plot({ history, a, b }: { history: ChanceHistory; a: Player; b: Player }) {
  const t = useTranslations("matchup")
  const ts = useTranslations("betting.short")
  const locale = useLocale()
  const box = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  const [active, setActive] = useState<number | null>(null)

  useEffect(() => {
    const el = box.current
    if (!el) return
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width))
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  const { points, markers, results, windows, kickoffs } = history
  const day = (ms: number) => new Date(ms).toDateString()
  const severalDays = day(windows[0].start) !== day(windows[windows.length - 1].end)
  const time = (ms: number) =>
    new Date(ms).toLocaleTimeString(locale, { ...(severalDays && { weekday: "short" }), hour: "2-digit", minute: "2-digit" })

  // Time runs only while matches are on; the hours between them collapse into a small gap.
  const played = windows.reduce((s, w) => s + w.end - w.start, 0) || 1
  const plotWidth = Math.max(0, width - PAD.left - PAD.right - GAP * (windows.length - 1))
  const x = (ms: number) => {
    let before = 0
    for (let i = 0; i < windows.length; i++) {
      const w = windows[i]
      if (ms <= w.end || i === windows.length - 1) {
        const inside = Math.min(w.end, Math.max(w.start, ms)) - w.start
        return PAD.left + ((before + inside) / played) * plotWidth + i * GAP
      }
      before += w.end - w.start
    }
    return PAD.left
  }
  const y = (v: number) => PAD.top + (1 - v / 100) * (HEIGHT - PAD.top - PAD.bottom)

  const series = [
    { key: "draw", color: "var(--subtle)", name: t("draw") },
    { key: "loss", color: b.color, name: b.name },
    { key: "win", color: a.color, name: a.name },
  ] as const
  const path = (key: "win" | "draw" | "loss") =>
    points.map((p, i) => `${i === 0 ? "M" : "L"}${x(p.t).toFixed(1)},${y(p[key]).toFixed(1)}`).join("")

  const shown = points[active ?? points.length - 1]
  const groups = groupMarkers(markers, x)
  const rows = (["a", "b"] as const).map((player) =>
    groupResults(results.filter((r) => r.player === player), x, width)
  )
  const rowY = (i: number) => HEIGHT - AXIS - 2 * ROW + ROW * (i + 0.5)

  // What the caption lists for a spot on the chart: everything whose mark covers it.
  const linesAt = (at: number) =>
    captionLines(
      groups.filter((g) => at >= g.from - MARK_WIDTH / 2 && at <= g.to + MARK_WIDTH / 2).flatMap((g) => g.events),
      rows.flat().filter((g) => at >= Math.min(g.from, g.left) - 2 && at <= Math.max(g.to, g.left + g.width) + 2).flatMap((g) => g.results)
    )
  const latest = Math.max(markers.at(-1)?.t ?? 0, results.at(-1)?.t ?? 0)
  const lines =
    active === null
      ? captionLines(markers.filter((m) => m.t === latest), results.filter((r) => r.t === latest))
      : linesAt(x(shown.t))
  // Room for the time plus the longest list, so the page below doesn't jump around.
  const captionRows = 1 + Math.max(1, ...points.map((p) => linesAt(x(p.t)).length))

  const pick = (clientX: number) => {
    const left = box.current?.getBoundingClientRect().left ?? 0
    const target = clientX - left
    let best = 0
    points.forEach((p, i) => {
      if (Math.abs(x(p.t) - target) < Math.abs(x(points[best].t) - target)) best = i
    })
    // A jump is two points on the same spot; show the chances after it, not before.
    while (best + 1 < points.length && x(points[best + 1].t) - x(points[best].t) < 0.5) best++
    setActive(best)
  }
  const step = (by: number) => setActive((i) => Math.min(points.length - 1, Math.max(0, (i ?? points.length - 1) + by)))

  // One label per kick-off time, skipping any that would run into the previous one.
  let lastLabel = -Infinity
  const starts = [...new Set(kickoffs.map((k) => k.t))].map((ms) => {
    const at = x(ms)
    const label = at - lastLabel > (severalDays ? 62 : 40)
    if (label) lastLabel = at
    return { ms, at, label }
  })

  return (
    <div>
      <Readout shown={shown} a={a} b={b} draw={t("draw")} />
      <div
        ref={box}
        className="relative mt-1 touch-pan-y select-none rounded outline-none focus-visible:ring-1 focus-visible:ring-accent"
        style={{ height: HEIGHT }}
        role="img"
        tabIndex={0}
        aria-label={`${t("historyTitle")}. ${a.name} ${shown.win}%, ${t("draw")} ${shown.draw}%, ${b.name} ${shown.loss}%`}
        onPointerMove={(e) => pick(e.clientX)}
        onPointerDown={(e) => pick(e.clientX)}
        onPointerLeave={(e) => e.pointerType === "mouse" && setActive(null)}
        onBlur={() => setActive(null)}
        onKeyDown={(e) => {
          if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return
          e.preventDefault()
          step(e.key === "ArrowLeft" ? -1 : 1)
        }}
      >
        {width > 0 && (
          <svg width={width} height={HEIGHT} aria-hidden className="block">
            {[0, 25, 50, 75, 100].map((v) => (
              <g key={v}>
                <line x1={PAD.left} x2={width - PAD.right} y1={y(v)} y2={y(v)} stroke="var(--line)" />
                <text x={PAD.left - 6} y={y(v) + 3} textAnchor="end" fontSize={10} fill="var(--subtle)">{v}</text>
              </g>
            ))}
            {starts.map(({ ms, at, label }) => (
              <g key={ms}>
                <line x1={at} x2={at} y1={PAD.top} y2={HEIGHT - AXIS} stroke="var(--line-3)" strokeDasharray="2 3" />
                {label && (
                  <text x={Math.min(at, width - PAD.right - (severalDays ? 52 : 28))} y={HEIGHT - 6} fontSize={10} fill="var(--subtle)">{time(ms)}</text>
                )}
              </g>
            ))}
            {series.map((s) => (
              <path key={s.key} d={path(s.key)} fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
            ))}
            {/* Marks that changed nothing go first, underneath the ones that did. */}
            {[...groups]
              .sort((p, q) => Number(p.main.matters) - Number(q.main.matters))
              .map((g) => (
                <EventMark key={g.events[0].t} group={g} x={x(g.main.t)} y={y(markHeight(points, g.main))} />
              ))}
            {rows.map((row, i) => (
              <circle key={i} cx={PAD.left - 10} cy={rowY(i)} r={3} fill={i === 0 ? a.color : b.color} />
            ))}
            {active !== null && (
              <g>
                <line x1={x(shown.t)} x2={x(shown.t)} y1={PAD.top} y2={HEIGHT - AXIS} stroke="var(--muted)" />
                {series.map((s) => (
                  <circle key={s.key} cx={x(shown.t)} cy={y(shown[s.key])} r={4} fill={s.color} stroke="var(--surface)" strokeWidth={2} />
                ))}
              </g>
            )}
            {rows.map((row, i) => row.map((g) => <ResultMark key={`${i}-${g.from}`} group={g} y={rowY(i)} />))}
          </svg>
        )}
      </div>
      <p className="mt-1 text-center text-[11px] leading-4 text-muted" style={{ minHeight: captionRows * 16 }} aria-live="polite">
        {active !== null && <span className="font-mono">{time(shown.t)}</span>}
        {lines.map((l, i) => (
          <span key={i} className={`block ${l.matters ? "text-fg-2" : "text-subtle"}`}>
            {l.minute} {l.homeTeam} {l.homeScore}:{l.awayScore} {l.awayTeam}
            {l.red && ` · ${t("redCard")}, ${l.red}`}
            {l.results.map((r) => (
              <span key={r.player} className="ml-1.5 whitespace-nowrap">
                <span className="mr-1 inline-block h-1.5 w-1.5 rounded-full align-middle" style={{ backgroundColor: r.player === "a" ? a.color : b.color }} />
                <span className="sr-only">{r.player === "a" ? a.name : b.name}</span>
                {shortSelection(r.marketType, { name: r.selection, point: r.line }, ts)}{" "}
                <span className={`font-bold ${r.won ? "text-win" : "text-loss"}`}>{r.won ? "✓" : "✗"}</span>
              </span>
            ))}
          </span>
        ))}
      </p>
    </div>
  )
}

/** Where an event's mark sits: on the line it helped most, or on the top line if it helped none. */
function markHeight(points: ChancePoint[], { t, matters }: ChanceMarker): number {
  const i = Math.max(0, points.findLastIndex((p) => p.t <= t))
  const after = points[i]
  const before = points[Math.max(0, i - 1)]
  if (!matters) return Math.max(after.win, after.draw, after.loss)
  const keys = ["win", "draw", "loss"] as const
  return after[keys.reduce((best, k) => (after[k] - before[k] > after[best] - before[best] ? k : best))]
}

interface MarkerGroup {
  events: ChanceMarker[]
  /** The event the mark sits on: the last one that moved the chances, else the last one. */
  main: ChanceMarker
  from: number
  to: number
}

/** Joins events whose marks would cover each other. `markers` are in time order. */
function groupMarkers(markers: ChanceMarker[], x: (ms: number) => number): MarkerGroup[] {
  const groups: MarkerGroup[] = []
  for (const m of markers) {
    const at = x(m.t)
    const last = groups[groups.length - 1]
    if (last && at - last.from < MARK_WIDTH) {
      last.events.push(m)
      last.to = at
      if (m.matters || !last.main.matters) last.main = m
    } else {
      groups.push({ events: [m], main: m, from: at, to: at })
    }
  }
  return groups
}

function EventMark({ group, x, y }: { group: MarkerGroup; x: number; y: number }) {
  const { events, main } = group
  const goals = events.some((e) => e.kind === "goal")
  const reds = events.some((e) => e.kind === "red")
  return (
    <g transform={`translate(${x},${y})`} opacity={main.matters ? 1 : 0.35} data-events={events.length}>
      {reds && (
        <rect x={goals ? -14 : -4} y={-6} width={8} height={12} rx={1.5} fill="var(--loss)" stroke="var(--surface)" strokeWidth={2} />
      )}
      {goals && (
        <>
          <circle r={7} fill="#fff" stroke="var(--surface)" strokeWidth={2} />
          <circle r={5.5} fill="none" stroke="#111" strokeWidth={1} />
          <path d="M0,-2.6 L2.5,-0.8 L1.5,2.1 L-1.5,2.1 L-2.5,-0.8 Z" fill="#111" />
        </>
      )}
      {events.length > 1 && (
        <g transform="translate(7,-7)">
          <circle r={6.5} fill="var(--fg)" stroke="var(--surface)" strokeWidth={1.5} />
          <text y={3} textAnchor="middle" fontSize={9} fontWeight={700} fill="var(--page)">{events.length}</text>
        </g>
      )}
    </g>
  )
}

interface ResultGroup {
  results: BetResult[]
  won: number
  lost: number
  from: number
  to: number
  left: number
  width: number
}

const BADGE = 13
const BADGE_WITH_COUNT = 21
const badgeWidth = (count: number) => (count === 0 ? 0 : count === 1 ? BADGE : BADGE_WITH_COUNT)

/** Lays out one player's results, joining those whose badges would overlap. In time order. */
function groupResults(results: BetResult[], x: (ms: number) => number, chartWidth: number): ResultGroup[] {
  const layout = (list: BetResult[]): ResultGroup => {
    const won = list.filter((r) => r.won).length
    const lost = list.length - won
    const from = x(list[0].t)
    const to = x(list[list.length - 1].t)
    const width = badgeWidth(won) + badgeWidth(lost) + (won && lost ? 1 : 0)
    const left = Math.max(PAD.left, Math.min(chartWidth - width - 1, (from + to - width) / 2))
    return { results: list, won, lost, from, to, left, width }
  }
  const groups: ResultGroup[] = []
  for (const r of results) {
    let group = layout([r])
    while (groups.length > 0 && groups[groups.length - 1].left + groups[groups.length - 1].width + 1 > group.left)
      group = layout([...groups.pop()!.results, ...group.results])
    groups.push(group)
  }
  return groups
}

function ResultMark({ group, y }: { group: ResultGroup; y: number }) {
  const badge = (won: boolean, count: number, left: number) =>
    count > 0 && (
      <g transform={`translate(${left},${y})`} data-result={`${won ? "won" : "lost"}-${count}`}>
        <rect y={-6.5} width={badgeWidth(count)} height={13} rx={6.5} fill={won ? "var(--win)" : "var(--loss)"} />
        <path
          d={won ? "M3.8,0.2 L5.7,2.2 L9.3,-2.2" : "M4.3,-2.2 L8.7,2.2 M8.7,-2.2 L4.3,2.2"}
          fill="none"
          stroke="#fff"
          strokeWidth={1.6}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {count > 1 && <text x={14.5} y={3.2} textAnchor="middle" fontSize={9} fontWeight={700} fill="#fff">{count}</text>}
      </g>
    )
  return (
    <>
      {badge(true, group.won, group.left)}
      {badge(false, group.lost, group.left + badgeWidth(group.won) + (group.won ? 1 : 0))}
    </>
  )
}

interface CaptionLine {
  minute: string
  homeTeam: string
  awayTeam: string
  homeScore: number
  awayScore: number
  /** Team that had a player sent off. */
  red: string | null
  matters: boolean
  results: BetResult[]
}

/** One line per event, plus one per match whose bets were decided without one (the whistle). */
function captionLines(events: ChanceMarker[], results: BetResult[]): CaptionLine[] {
  const lines: (CaptionLine & { t: number })[] = events.map((e) => ({
    ...e,
    red: e.kind === "red" ? (e.side === "home" ? e.homeTeam : e.awayTeam) : null,
    results: [],
  }))
  for (const r of results) {
    let line = lines.find((l) => l.t === r.t && l.homeTeam === r.homeTeam && l.homeScore === r.homeScore && l.awayScore === r.awayScore)
    if (!line) {
      line = { ...r, minute: "", red: null, matters: true, results: [] }
      lines.push(line)
    }
    line.results.push(r)
  }
  return lines.sort((p, q) => p.t - q.t)
}

function Readout({ shown, a, b, draw }: { shown: ChancePoint; a: Player; b: Player; draw: string }) {
  const item = (name: string, value: number, color: string, align: string) => (
    <div className={`min-w-0 ${align}`}>
      <p className="truncate text-[11px] text-muted">
        <span className="mr-1 inline-block h-0.5 w-3 rounded align-middle" style={{ backgroundColor: color }} />
        {name}
      </p>
      <p className="font-mono text-sm font-bold tabular text-fg">{value}%</p>
    </div>
  )
  // Same rounding as the duel card, so the two never differ by a percent.
  const { win, draw: level, loss } = toPercentages({ win: shown.win / 100, draw: shown.draw / 100, loss: shown.loss / 100 })
  return (
    <div className="grid grid-cols-3 gap-2">
      {item(a.name, win, a.color, "text-left")}
      {item(draw, level, "var(--subtle)", "text-center")}
      {item(b.name, loss, b.color, "text-right")}
    </div>
  )
}
