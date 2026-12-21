"use client"

import { useState } from "react"
import { useTranslations } from "next-intl"

export interface Outcome {
  name: string
  price: number
  point?: number
}

export const MIN_COEF = 1.4

// Order of the market tabs: the everyday markets first, exotic combos last.
export const MARKET_ORDER = [
  "to_qualify",
  "h2h",
  "double_chance",
  "totals",
  "btts",
  "h2h_h1",
  "spreads",
  "team_totals",
  "first_goal",
  "goals_interval",
  "result_and_total",
  "combo_dc_total",
  "combo_dc_interval",
  "combo_h2h_interval",
]

// Markets we don't offer: correct score had 4 bets in the league's whole history, none won.
export const HIDDEN_MARKETS = new Set(["correct_score"])

const same = (a: Outcome | null, b: Outcome) => !!a && a.name === b.name && a.point === b.point
const fmtSigned = (n: number) => (n > 0 ? `+${n}` : `${n}`)

function OddButton({
  label,
  sub,
  outcome,
  selected,
  onSelect,
}: {
  label: React.ReactNode
  sub?: React.ReactNode
  outcome: Outcome | undefined
  selected: Outcome | null
  onSelect: (o: Outcome | null) => void
}) {
  if (!outcome) return <div className="rounded-lg border border-dashed border-line h-full min-h-[52px]" />
  const disabled = outcome.price < MIN_COEF
  const isSel = same(selected, outcome)
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={() => onSelect(isSel ? null : outcome)}
      className={`w-full min-h-[52px] rounded-lg border px-2 py-1.5 flex flex-col items-center justify-center text-center transition-all ${
        isSel
          ? "bg-accent border-accent text-black shadow-[0_0_0_3px] shadow-accent/25"
          : disabled
            ? "border-line text-faint cursor-not-allowed opacity-50"
            : "border-line-2 bg-surface-2/40 hover:border-accent-3 hover:bg-surface-2 active:scale-[0.98]"
      }`}
    >
      <span className={`text-[11px] leading-tight line-clamp-2 ${isSel ? "text-black/75" : "text-muted"}`}>{label}</span>
      {sub && <span className={`text-[10px] leading-tight ${isSel ? "text-black/60" : "text-subtle"}`}>{sub}</span>}
      <span className={`font-mono font-bold text-[15px] leading-tight mt-0.5 ${isSel ? "text-black" : disabled ? "" : "text-fg"}`}>
        {outcome.price.toFixed(2)}
      </span>
    </button>
  )
}

function SectionTitle({ children }: { children: React.ReactNode }) {
  return <p className="text-[10px] uppercase tracking-wider text-subtle mb-1.5 mt-1">{children}</p>
}

export function MarketOutcomes({
  marketKey,
  outcomes,
  homeTeam,
  awayTeam,
  selected,
  onSelect,
}: {
  marketKey: string
  outcomes: Outcome[]
  homeTeam: string
  awayTeam: string
  selected: Outcome | null
  onSelect: (o: Outcome | null) => void
}) {
  const t = useTranslations("betting.ui")
  const [showAll, setShowAll] = useState(false)
  const by = (name: string, point?: number) => outcomes.find((o) => o.name === name && (point === undefined || o.point === point))
  const btn = (label: React.ReactNode, o: Outcome | undefined, sub?: React.ReactNode) => (
    <OddButton key={`${o?.name}-${o?.point}-${String(label)}`} label={label} sub={sub} outcome={o} selected={selected} onSelect={onSelect} />
  )
  const sideName = (code: string) => (code === "1" ? homeTeam : code === "2" ? awayTeam : t("draw"))

  switch (marketKey) {
    case "h2h":
    case "h2h_h1":
      return (
        <div className="grid grid-cols-3 gap-2">
          {btn(homeTeam, by("1"), "1")}
          {btn(t("draw"), by("X"), "X")}
          {btn(awayTeam, by("2"), "2")}
        </div>
      )
    case "to_qualify":
      return (
        <div className="grid grid-cols-2 gap-2">
          {btn(homeTeam, by("1"))}
          {btn(awayTeam, by("2"))}
        </div>
      )
    case "first_goal":
      return (
        <div className="grid grid-cols-3 gap-2">
          {btn(homeTeam, by("1"))}
          {btn(t("noGoal"), by("No Goal"))}
          {btn(awayTeam, by("2"))}
        </div>
      )
    case "double_chance":
      return (
        <div className="grid grid-cols-3 gap-2">
          {btn("1X", by("1X"), t("orDraw", { team: homeTeam }))}
          {btn("12", by("12"), t("noDraw"))}
          {btn("X2", by("X2"), t("orDraw", { team: awayTeam }))}
        </div>
      )
    case "btts":
      return (
        <div className="grid grid-cols-2 gap-2">
          {btn(t("yes"), by("Yes"))}
          {btn(t("no"), by("No"))}
        </div>
      )
    case "totals":
      return <OverUnderTable outcomes={outcomes} overName="Over" underName="Under" selected={selected} onSelect={onSelect} t={t} />
    case "team_totals":
      return (
        <div className="space-y-4">
          {[homeTeam, awayTeam].map((team, i) => (
            <div key={team}>
              <p className={`text-xs font-semibold mb-2 flex items-center gap-1.5 ${i === 0 ? "text-home" : "text-away"}`}>
                <span className={`w-1.5 h-1.5 rounded-full ${i === 0 ? "bg-home" : "bg-away"}`} />
                {t("teamGoals", { team })}
              </p>
              <OverUnderTable outcomes={outcomes} overName={`${team} Over`} underName={`${team} Under`} selected={selected} onSelect={onSelect} t={t} />
            </div>
          ))}
        </div>
      )
    case "spreads": {
      // Line is stored relative to the home side; the away price for the same line is the mirror.
      const points = [...new Set(outcomes.map((o) => o.point!).filter((p) => p !== undefined))].sort((a, b) => a - b)
      // Main lines have prices for both sides; one-sided lines are usually feed noise.
      const main = points.filter((p) => by("1", p) && by("2", p))
      const shown = showAll || main.length === 0 ? points : main
      return (
        <div className="space-y-1.5">
          <div className="grid grid-cols-2 gap-2 text-[10px] uppercase tracking-wider text-subtle text-center">
            <span className="truncate">{homeTeam}</span>
            <span className="truncate">{awayTeam}</span>
          </div>
          {shown.map((p) => (
            <div key={p} className="grid grid-cols-2 gap-2">
              {btn(`${t("handicap")} ${fmtSigned(p)}`, by("1", p))}
              {btn(`${t("handicap")} ${fmtSigned(-p)}`, by("2", p))}
            </div>
          ))}
          {main.length > 0 && main.length < points.length && (
            <button type="button" onClick={() => setShowAll((v) => !v)} className="w-full pt-1 text-xs text-subtle hover:text-fg-3">
              {showAll ? t("fewerLines") : t("allLines", { count: points.length - main.length })}
            </button>
          )}
        </div>
      )
    }
    case "goals_interval": {
      const sorted = [...outcomes].sort((a, b) => {
        const [al, ah] = a.name.split("-").map(Number)
        const [bl, bh] = b.name.split("-").map(Number)
        return al - bl || ah - bh
      })
      return (
        <div className="grid grid-cols-3 gap-2">
          {sorted.map((o) => btn(t("goalsRange", { range: o.name.replace("-", "–") }), o))}
        </div>
      )
    }
    case "correct_score": {
      const max = 4
      return (
        <div>
          <div className="grid grid-cols-[auto_repeat(5,minmax(0,1fr))] gap-1 text-center">
            <span />
            {Array.from({ length: max + 1 }, (_, j) => (
              <span key={j} className="text-[10px] text-away font-semibold">{j}</span>
            ))}
            {Array.from({ length: max + 1 }, (_, i) => (
              <Row key={i} i={i} max={max} by={by} selected={selected} onSelect={onSelect} />
            ))}
          </div>
          <p className="mt-1.5 text-[10px] text-subtle">
            <span className="text-home">{homeTeam}</span> ↓ · <span className="text-away">{awayTeam}</span> →
          </p>
        </div>
      )
    }
    case "combo_dc_total":
    case "result_and_total":
    case "combo_dc_interval":
    case "combo_h2h_interval": {
      // "1X+Over 2.5" → group "1X", option "Over 2.5"
      const groups = new Map<string, Outcome[]>()
      for (const o of outcomes) {
        const [left] = o.name.split("+")
        const list = groups.get(left) ?? []
        list.push(o)
        groups.set(left, list)
      }
      const leftLabel = (code: string) =>
        code === "1X" ? t("orDraw", { team: homeTeam }) : code === "X2" ? t("orDraw", { team: awayTeam }) : code === "12" ? t("noDraw") : sideName(code)
      const rightLabel = (right: string) => {
        const m = right.match(/^(Over|Under) ([\d.]+)$/)
        if (m) return `${m[1] === "Over" ? t("over") : t("under")} ${m[2]}`
        return t("goalsRange", { range: right.replace("-", "–") })
      }
      const order = ["1", "1X", "X", "12", "X2", "2"]
      return (
        <div className="space-y-3">
          {[...groups.entries()]
            .sort((a, b) => order.indexOf(a[0]) - order.indexOf(b[0]))
            .map(([left, list]) => (
              <div key={left}>
                <SectionTitle>
                  <span className="font-mono font-bold text-fg-3 mr-1">{left}</span> {leftLabel(left)}
                </SectionTitle>
                <div className="grid grid-cols-2 gap-2">
                  {list.map((o) => btn(rightLabel(o.name.split("+")[1] ?? ""), o))}
                </div>
              </div>
            ))}
        </div>
      )
    }
    default:
      return (
        <div className="grid grid-cols-3 gap-2">
          {outcomes.map((o) => btn(o.point !== undefined ? `${o.name} ${o.point}` : o.name, o))}
        </div>
      )
  }

  function Row({ i, max, by, selected, onSelect }: { i: number; max: number; by: (n: string) => Outcome | undefined; selected: Outcome | null; onSelect: (o: Outcome | null) => void }) {
    return (
      <>
        <span className="text-[10px] text-home font-semibold self-center pr-1">{i}</span>
        {Array.from({ length: max + 1 }, (_, j) => {
          const o = by(`${i}:${j}`)
          if (!o) return <span key={j} />
          const isSel = same(selected, o)
          const disabled = o.price < MIN_COEF
          return (
            <button
              key={j}
              type="button"
              disabled={disabled}
              onClick={() => onSelect(isSel ? null : o)}
              className={`rounded-md border py-1 flex flex-col items-center transition-colors ${
                isSel ? "bg-accent border-accent text-black" : "border-line-2 bg-surface-2/40 hover:border-accent-3"
              }`}
            >
              <span className={`text-[10px] ${isSel ? "text-black/70" : "text-subtle"}`}>{i}:{j}</span>
              <span className="font-mono text-[11px] font-bold">{o.price < 100 ? o.price.toFixed(1) : Math.round(o.price)}</span>
            </button>
          )
        })}
      </>
    )
  }
}

function PriceCell({ outcome, selected, onSelect }: { outcome: Outcome | undefined; selected: Outcome | null; onSelect: (o: Outcome | null) => void }) {
  if (!outcome) return <span className="flex-1 min-w-0 h-11 rounded-lg border border-dashed border-line" />
  const disabled = outcome.price < MIN_COEF
  const isSel = same(selected, outcome)
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={() => onSelect(isSel ? null : outcome)}
      className={`flex-1 min-w-0 h-11 rounded-lg border font-mono font-bold text-[15px] transition-all ${
        isSel
          ? "bg-accent border-accent text-black shadow-[0_0_0_3px] shadow-accent/25"
          : disabled
            ? "border-line text-faint opacity-40 cursor-not-allowed"
            : "border-line-2 bg-surface-2/40 text-fg hover:border-accent-3 hover:bg-surface-2 active:scale-[0.98]"
      }`}
    >
      {outcome.price.toFixed(2)}
    </button>
  )
}

/** Over | line | Under rows. Shows the three lines around the most balanced one; the rest on demand. */
function OverUnderTable({
  outcomes,
  overName,
  underName,
  selected,
  onSelect,
  t,
}: {
  outcomes: Outcome[]
  overName: string
  underName: string
  selected: Outcome | null
  onSelect: (o: Outcome | null) => void
  t: ReturnType<typeof useTranslations<"betting.ui">>
}) {
  const [showAll, setShowAll] = useState(false)
  const find = (name: string, p: number) => outcomes.find((o) => o.name === name && o.point === p)
  const points = [...new Set(outcomes.filter((o) => o.name === overName || o.name === underName).map((o) => o.point!))].sort((a, b) => a - b)

  // Main line = both prices closest to each other (the bookmaker's "even" line).
  let mainIdx = 0
  let best = Infinity
  points.forEach((p, i) => {
    const o = find(overName, p)
    const u = find(underName, p)
    if (!o || !u) return
    const gap = Math.abs(Math.log(o.price) - Math.log(u.price))
    if (gap < best) {
      best = gap
      mainIdx = i
    }
  })
  const from = Math.max(0, Math.min(mainIdx - 1, points.length - 3))
  const core = points.slice(from, from + 3)
  const shown = showAll ? points : core
  const selectedHidden = !showAll && selected && (selected.name === overName || selected.name === underName) && !core.includes(selected.point!)

  return (
    <div>
      <div className="flex gap-2 pb-1.5 text-[10px] uppercase tracking-wider text-subtle text-center">
        <span className="flex-1">{t("over")}</span>
        <span className="w-14 flex-none">{t("goals")}</span>
        <span className="flex-1">{t("under")}</span>
      </div>
      <div className="space-y-1.5">
        {shown.map((p) => {
          return (
            <div key={p} className="flex gap-2 items-center">
              <PriceCell outcome={find(overName, p)} selected={selected} onSelect={onSelect} />
              <span className="w-14 flex-none h-11 flex items-center justify-center rounded-lg font-mono text-sm font-bold bg-surface-2/60 text-fg-2">
                {p}
              </span>
              <PriceCell outcome={find(underName, p)} selected={selected} onSelect={onSelect} />
            </div>
          )
        })}
      </div>
      {points.length > core.length && (
        <button
          type="button"
          onClick={() => setShowAll((v) => !v)}
          className={`w-full pt-2 text-xs hover:text-fg-3 ${selectedHidden ? "text-accent" : "text-subtle"}`}
        >
          {showAll ? t("fewerLines") : t("allLines", { count: points.length - core.length })}
        </button>
      )}
    </div>
  )
}

/** Human-readable description of a selection, e.g. for the "Place bet" button and bet summaries. */
export function describeSelection(
  marketKey: string,
  o: { name: string; point?: number | null },
  homeTeam: string,
  awayTeam: string,
  t: ReturnType<typeof useTranslations<"betting.ui">>
): string {
  const side = (c: string) => (c === "1" ? homeTeam : c === "2" ? awayTeam : c === "X" ? t("draw") : c)
  switch (marketKey) {
    case "h2h":
    case "h2h_h1":
    case "to_qualify":
      return side(o.name)
    case "first_goal":
      return o.name === "No Goal" ? t("noGoal") : side(o.name)
    case "btts":
      return o.name === "Yes" ? t("yes") : t("no")
    case "double_chance":
      return o.name === "1X" ? t("orDraw", { team: homeTeam }) : o.name === "X2" ? t("orDraw", { team: awayTeam }) : t("noDraw")
    case "totals":
      return `${o.name === "Over" ? t("over") : t("under")} ${o.point}`
    case "team_totals": {
      const isOver = o.name.endsWith("Over")
      const team = o.name.replace(/ (Over|Under)$/, "")
      return `${team}: ${isOver ? t("over") : t("under")} ${o.point}`
    }
    case "spreads":
      if (o.point == null) return side(o.name)
      return `${side(o.name)} ${fmtSigned(o.name === "2" ? -o.point : o.point)}`
    case "goals_interval":
      return t("goalsRange", { range: o.name.replace("-", "–") })
    case "combo_dc_total":
    case "result_and_total":
    case "combo_dc_interval":
    case "combo_h2h_interval": {
      const [left, right = ""] = o.name.split("+")
      const l =
        left === "1X" ? t("orDraw", { team: homeTeam }) : left === "X2" ? t("orDraw", { team: awayTeam }) : left === "12" ? t("noDraw") : side(left)
      const m = right.match(/^(Over|Under) ([\d.]+)$/)
      const r = m ? `${m[1] === "Over" ? t("over") : t("under")} ${m[2]}` : t("goalsRange", { range: right.replace("-", "–") })
      return `${l} + ${r.toLowerCase()}`
    }
    default:
      return o.point != null && !o.name.includes(String(o.point)) ? `${o.name} ${o.point}` : o.name
  }
}

/** Bookmaker shorthand for a pick ("П1", "ТБ 2.5", "1X + ТБ 1.5") — for compact rows. */
export function shortSelection(
  marketKey: string,
  o: { name: string; point?: number | null },
  t: ReturnType<typeof useTranslations<"betting.short">>
): string {
  const res = (c: string) => (c === "1" ? t("w1") : c === "2" ? t("w2") : c === "X" ? t("x") : c)
  const ou = (s: string) => {
    const m = s.match(/^(Over|Under) ([\d.]+)$/)
    return m ? `${m[1] === "Over" ? t("over") : t("under")} ${m[2]}` : s.replace("-", "–")
  }
  switch (marketKey) {
    case "h2h":
      return res(o.name)
    case "h2h_h1":
      return `${t("h1")} ${res(o.name)}`
    case "to_qualify":
      return `${t("qualify")} ${res(o.name)}`
    case "first_goal":
      return o.name === "No Goal" ? t("noGoal") : `${t("firstGoal")} ${res(o.name)}`
    case "double_chance":
      return o.name
    case "btts":
      return `${t("btts")} ${o.name === "Yes" ? t("yes") : t("no")}`
    case "totals":
      return `${o.name === "Over" ? t("over") : t("under")} ${o.point}`
    case "team_totals": {
      // "<Team> Over" → "Atalanta ТБ 1.5": the team's own goals, named so it can't be read as 1X
      const isOver = o.name.endsWith("Over")
      const team = o.name.replace(/ (Over|Under)$/, "").replace(/\s+(FC|BC|CF|AFC|SC)$/i, "")
      return `${team} ${isOver ? t("over") : t("under")} ${o.point}`
    }
    case "spreads": {
      if (o.point == null) return o.name
      const p = o.name === "2" ? -o.point : o.point
      return `${t("hcp", { n: o.name })} ${p > 0 ? "+" : ""}${p}`
    }
    case "goals_interval":
      return `${t("goals")} ${o.name.replace("-", "–")}`
    case "combo_dc_total":
    case "result_and_total":
    case "combo_dc_interval":
    case "combo_h2h_interval": {
      const [left, right = ""] = o.name.split("+")
      return `${res(left)} + ${ou(right)}`
    }
    default:
      return o.point != null && !o.name.includes(String(o.point)) ? `${o.name} ${o.point}` : o.name
  }
}
