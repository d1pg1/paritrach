// In-play probability that a bet lands, given the live score and minute.
//
// Goals are modelled as two independent Poisson processes (home / away) whose full-match
// rates are fitted to the bookmaker's pre-match prices (1X2 + total 2.5). From the current
// score and minute we enumerate every possible final score (and half-time score, for
// half-time markets), settle the bet on each with the real settlement code, and add up the
// probability of the outcomes where it wins. At kick-off this reproduces the pre-match odds;
// a goal for the side you backed pushes the number up straight away.

import { settleBet } from "@/lib/settlement"

export interface Lambdas {
  home: number
  away: number
}

export const DEFAULT_LAMBDAS: Lambdas = { home: 1.45, away: 1.15 }

function poisson(k: number, l: number): number {
  let p = Math.exp(-l)
  for (let i = 1; i <= k; i++) p *= l / i
  return p
}

function poissonRow(l: number, eps = 1e-5, max = 12): number[] {
  const row: number[] = []
  let cum = 0
  for (let k = 0; k <= max; k++) {
    const p = poisson(k, l)
    row.push(p)
    cum += p
    if (1 - cum < eps && k >= 1) break
  }
  return row
}

interface Outcome {
  name: string
  price: number
  point?: number
}

function implied(outcomes: Outcome[]): Map<string, number> {
  const inv = outcomes.filter((o) => o.price > 1).map((o) => [o.name, 1 / o.price] as const)
  const sum = inv.reduce((s, [, v]) => s + v, 0)
  return new Map(inv.map(([n, v]) => [n, v / sum]))
}

/** Fit full-match goal rates to the stored pre-match odds; falls back to league-average rates. */
export function fitLambdas(oddsData: unknown): Lambdas {
  const data = (oddsData ?? {}) as Record<string, { outcomes?: Outcome[] }>
  const h2h = data.h2h?.outcomes ? implied(data.h2h.outcomes) : null
  const totals = data.totals?.outcomes?.filter((o) => o.point === 2.5) ?? []
  const over = totals.length === 2 ? implied(totals).get("Over") ?? null : null
  if (!h2h || h2h.size !== 3) return DEFAULT_LAMBDAS
  const target = { home: h2h.get("1")!, draw: h2h.get("X")!, away: h2h.get("2")! }

  let best = DEFAULT_LAMBDAS
  let bestErr = Infinity
  for (let h = 0.2; h <= 4.01; h += 0.05) {
    for (let a = 0.2; a <= 4.01; a += 0.05) {
      const rh = poissonRow(h)
      const ra = poissonRow(a)
      let ph = 0, pd = 0, pa = 0, pOver = 0
      rh.forEach((x, i) =>
        ra.forEach((y, j) => {
          const p = x * y
          if (i > j) ph += p
          else if (i === j) pd += p
          else pa += p
          if (i + j > 2.5) pOver += p
        })
      )
      let err = (ph - target.home) ** 2 + (pd - target.draw) ** 2 + (pa - target.away) ** 2
      if (over !== null) err += (pOver - over) ** 2
      if (err < bestErr) {
        bestErr = err
        best = { home: h, away: a }
      }
    }
  }
  return best
}

export interface LiveBet {
  marketType: string
  selection: string
  line: number | null
  coefficient: number
}

export interface LiveState {
  homeTeam: string
  awayTeam: string
  homeScore: number
  awayScore: number
  /** Regulation minute, 0–90 (stoppage time clamps to 45 / 90). */
  minute: number
  /** Half-time score once the first half is over (if known). */
  htHome?: number | null
  htAway?: number | null
  /** Which side scored first, when a goal has already been scored. */
  firstGoal?: "home" | "away" | null
  finished?: boolean
}

/** Raw model probability (no bookmaker calibration). Null when the market can't be modelled. */
export function rawLiveProbability(bet: LiveBet, s: LiveState, l: Lambdas): number | null {
  const minute = Math.max(0, Math.min(90, s.minute))
  const left1 = s.finished ? 0 : Math.max(0, 45 - minute) / 90
  const left2 = s.finished ? 0 : (90 - Math.max(45, minute)) / 90
  const h1 = poissonRow(l.home * left1)
  const a1 = poissonRow(l.away * left1)
  const h2 = poissonRow(l.home * left2)
  const a2 = poissonRow(l.away * left2)
  const firstHalfOver = minute >= 45 || s.finished
  const shareHome = l.home / (l.home + l.away)

  let pWin = 0
  let pKnown = 0
  for (let i = 0; i < h1.length; i++)
    for (let j = 0; j < a1.length; j++)
      for (let k = 0; k < h2.length; k++)
        for (let m = 0; m < a2.length; m++) {
          const p = h1[i] * a1[j] * h2[k] * a2[m]
          if (p < 1e-9) continue
          const home = s.homeScore + i + k
          const away = s.awayScore + j + m
          const htHome = firstHalfOver ? s.htHome ?? s.homeScore : s.homeScore + i
          const htAway = firstHalfOver ? s.htAway ?? s.awayScore : s.awayScore + j
          const base = {
            marketType: bet.marketType,
            selection: bet.selection,
            line: bet.line,
            homeScore: home,
            awayScore: away,
            htHomeScore: htHome,
            htAwayScore: htAway,
            homeTeam: s.homeTeam,
            awayTeam: s.awayTeam,
          }
          const noGoalsYet = s.homeScore + s.awayScore === 0
          const variants: [number, "home" | "away" | null][] =
            !noGoalsYet ? [[1, s.firstGoal ?? null]] : home + away === 0 ? [[1, null]] : [[shareHome, "home"], [1 - shareHome, "away"]]
          for (const [w, firstGoalTeam] of variants) {
            let r = settleBet({ ...base, firstGoalTeam })
            // A knockout tie level after 90' goes to extra time / penalties: call it a coin flip.
            if (r === null && bet.marketType === "to_qualify" && home === away) {
              pWin += p * w * 0.5
              pKnown += p * w
              continue
            }
            if (r === null && bet.marketType === "first_goal" && home + away === 0) r = bet.selection === "No Goal"
            if (r === null) continue
            pKnown += p * w
            if (r) pWin += p * w
          }
        }
  if (pKnown < 0.5) return null
  return pWin / pKnown
}

const logit = (p: number) => Math.log(p / (1 - p))
const sigmoid = (x: number) => 1 / (1 + Math.exp(-x))
const clampP = (p: number) => Math.min(0.999, Math.max(0.001, p))

/**
 * Live probability, calibrated so that at kick-off it equals the bookmaker's price for this
 * exact selection; the calibration fades out as the match runs down.
 */
export function liveBetProbability(bet: LiveBet, s: LiveState, l: Lambdas): number | null {
  const now = rawLiveProbability(bet, s, l)
  if (now === null) return null
  if (s.finished || now <= 0.0005 || now >= 0.9995) return now
  const atKickoff = rawLiveProbability(bet, { ...s, homeScore: 0, awayScore: 0, minute: 0, htHome: null, htAway: null, firstGoal: null, finished: false }, l)
  if (atKickoff === null || !(bet.coefficient > 1)) return now
  const bookmaker = clampP((1 / bet.coefficient) * 1.06)
  const remaining = 1 - Math.max(0, Math.min(90, s.minute)) / 90
  return sigmoid(logit(clampP(now)) + (logit(bookmaker) - logit(clampP(atKickoff))) * remaining)
}

/** Regulation minute from ESPN's clock when available, otherwise estimated from kick-off time. */
export function estimateMinute(startTime: Date, now: Date, statusName?: string | null, displayClock?: string | null): number {
  if (statusName === "STATUS_HALFTIME") return 45
  if (statusName === "STATUS_FULL_TIME" || statusName === "STATUS_FINAL") return 90
  const fromClock = displayClock ? parseInt(displayClock, 10) : NaN
  if (Number.isFinite(fromClock) && fromClock > 0) return Math.min(90, fromClock)
  const elapsed = (now.getTime() - startTime.getTime()) / 60000
  if (elapsed <= 0) return 0
  if (elapsed <= 47) return Math.min(45, elapsed)
  if (elapsed <= 62) return 45 // half-time break
  return Math.min(90, elapsed - 17)
}
