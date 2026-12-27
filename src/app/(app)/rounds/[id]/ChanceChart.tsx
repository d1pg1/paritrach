"use client"

import { useEffect, useRef, useState } from "react"
import { useLocale, useTranslations } from "next-intl"
import type { ChanceHistory, ChanceMarker, ChancePoint } from "@/lib/chance-history"
import { toPercentages } from "@/lib/matchup-model"

interface Player {
  id: string
  name: string
  color: string
}

const REFRESH_INTERVAL = 30_000
const HEIGHT = 190
const PAD = { top: 12, right: 10, bottom: 22, left: 28 }
/** Width of the break between two groups of matches, in px. */
const GAP = 14

// Win / draw / loss through the round: three lines, with goals and red cards on the line of
// whoever gained from them. Loaded only when a duel is unfolded.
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

  const { points, markers, windows, kickoffs } = history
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
  // Events under the crosshair; without one, the latest event.
  const described = active === null ? markers.slice(-1) : markers.filter((m) => Math.abs(x(m.t) - x(shown.t)) < 7)

  const pick = (clientX: number) => {
    const left = box.current?.getBoundingClientRect().left ?? 0
    const target = clientX - left
    let best = 0
    points.forEach((p, i) => {
      // On a tie take the later point: the chances after a goal, not before it.
      if (Math.abs(x(p.t) - target) <= Math.abs(x(points[best].t) - target)) best = i
    })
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
                <line x1={at} x2={at} y1={PAD.top} y2={HEIGHT - PAD.bottom} stroke="var(--line-3)" strokeDasharray="2 3" />
                {label && (
                  <text x={Math.min(at, width - PAD.right - (severalDays ? 52 : 28))} y={HEIGHT - 6} fontSize={10} fill="var(--subtle)">{time(ms)}</text>
                )}
              </g>
            ))}
            {series.map((s) => (
              <path key={s.key} d={path(s.key)} fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
            ))}
            {markers.map((m, i) => (
              <EventMark key={i} marker={m} x={x(m.t)} y={y(gainer(points, m.t).value)} />
            ))}
            {active !== null && (
              <g>
                <line x1={x(shown.t)} x2={x(shown.t)} y1={PAD.top} y2={HEIGHT - PAD.bottom} stroke="var(--muted)" />
                {series.map((s) => (
                  <circle key={s.key} cx={x(shown.t)} cy={y(shown[s.key])} r={4} fill={s.color} stroke="var(--surface)" strokeWidth={2} />
                ))}
              </g>
            )}
          </svg>
        )}
      </div>
      <p className="mt-1 min-h-8 text-center text-[11px] leading-4 text-muted" aria-live="polite">
        {active !== null && <span className="font-mono">{time(shown.t)}</span>}
        {described.map((m, i) => (
          <span key={i} className="block text-fg-2">
            {m.minute} {m.homeTeam} {m.homeScore}:{m.awayScore} {m.awayTeam}
            {m.kind === "red" && ` · ${t("redCard")}, ${m.side === "home" ? m.homeTeam : m.awayTeam}`}
          </span>
        ))}
      </p>
    </div>
  )
}

/** The outcome an event helped most, and its chance right after: that is where the mark sits. */
function gainer(points: ChancePoint[], t: number): { key: "win" | "draw" | "loss"; value: number } {
  const i = Math.max(0, points.findLastIndex((p) => p.t <= t))
  const after = points[i]
  const before = points[Math.max(0, i - 1)]
  const keys = ["win", "draw", "loss"] as const
  const key = keys.reduce((best, k) => (after[k] - before[k] > after[best] - before[best] ? k : best))
  return { key, value: after[key] }
}

function EventMark({ marker, x, y }: { marker: ChanceMarker; x: number; y: number }) {
  if (marker.kind === "red")
    return <rect x={x - 4} y={y - 6} width={8} height={12} rx={1.5} fill="var(--loss)" stroke="var(--surface)" strokeWidth={2} />
  return (
    <g transform={`translate(${x},${y})`}>
      <circle r={7} fill="#fff" stroke="var(--surface)" strokeWidth={2} />
      <circle r={5.5} fill="none" stroke="#111" strokeWidth={1} />
      <path d="M0,-2.6 L2.5,-0.8 L1.5,2.1 L-1.5,2.1 L-2.5,-0.8 Z" fill="#111" />
    </g>
  )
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
