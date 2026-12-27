// In-play probability that a bet lands, given the live score and minute.
//
// Goals are modelled as two independent Poisson processes (home / away) whose full-match
// rates are fitted to the bookmaker's pre-match prices (1X2 + total 2.5). From the current
// score and minute we enumerate every possible final score (and half-time score, for
// half-time markets), settle the bet on each with the real settlement code, and add up the
// probability of the outcomes where it wins. At kick-off this reproduces the pre-match odds;
// a goal for the side you backed pushes the number up straight away.

import { settleBet, type BetContext } from "@/lib/settlement"

export interface Lambdas {
  home: number
  away: number
}

/** Share of goals scored before the break (42% in our own rounds, about 45% in general). */
const FIRST_HALF_SHARE = 0.45
/** Half lengths including typical stoppage time. */
const FIRST_HALF_MINUTES = 47
const SECOND_HALF_MINUTES = 51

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
  /** Minutes of stoppage time already played in the current half; null outside stoppage time. */
  stoppage?: number | null
  /** 90 minutes plus stoppage are over (extra time, penalties), so basic markets are decided. */
  regulationOver?: boolean
  /** Half-time score once the first half is over (if known). */
  htHome?: number | null
  htAway?: number | null
  /** Which side scored first, when a goal has already been scored. */
  firstGoal?: "home" | "away" | null
  finished?: boolean
}

/** Share of each half's goals still to come. An unfinished half always has at least a minute left. */
function halvesLeft(s: LiveState): [number, number] {
  if (s.finished || s.regulationOver) return [0, 0]
  const minute = Math.max(0, Math.min(90, s.minute))
  const stoppage = s.stoppage ?? 0
  const left = (played: number, length: number) => Math.max(1, length - played) / length
  if (minute < 45 || (minute === 45 && s.stoppage != null)) return [left(minute + stoppage, FIRST_HALF_MINUTES), 1]
  return [0, left(minute - 45 + stoppage, SECOND_HALF_MINUTES)]
}

type Scenario = Omit<BetContext, "marketType" | "selection" | "line">

/** Calls `visit` with every way the match can still end and that ending's probability. */
function forEachScenario(s: LiveState, l: Lambdas, splitAdvancing: boolean, visit: (p: number, scenario: Scenario) => void) {
  const [half1, half2] = halvesLeft(s)
  const left1 = half1 * FIRST_HALF_SHARE
  const left2 = half2 * (1 - FIRST_HALF_SHARE)
  const h1 = poissonRow(l.home * left1)
  const a1 = poissonRow(l.away * left1)
  const h2 = poissonRow(l.home * left2)
  const a2 = poissonRow(l.away * left2)
  const firstHalfOver = half1 === 0
  const shareHome = l.home / (l.home + l.away)
  const noGoalsYet = s.homeScore + s.awayScore === 0

  for (let i = 0; i < h1.length; i++)
    for (let j = 0; j < a1.length; j++)
      for (let k = 0; k < h2.length; k++)
        for (let m = 0; m < a2.length; m++) {
          const p = h1[i] * a1[j] * h2[k] * a2[m]
          if (p < 1e-9) continue
          const home = s.homeScore + i + k
          const away = s.awayScore + j + m
          const base = {
            homeScore: home,
            awayScore: away,
            htHomeScore: firstHalfOver ? s.htHome ?? s.homeScore : s.homeScore + i,
            htAwayScore: firstHalfOver ? s.htAway ?? s.awayScore : s.awayScore + j,
            homeTeam: s.homeTeam,
            awayTeam: s.awayTeam,
          }
          const firstGoals: [number, "home" | "away" | null][] =
            !noGoalsYet ? [[1, s.firstGoal ?? null]] : home + away === 0 ? [[1, null]] : [[shareHome, "home"], [1 - shareHome, "away"]]
          // A knockout tie level after 90' goes to extra time / penalties: call it a coin flip.
          const advancing: [number, "home" | "away" | null][] =
            splitAdvancing && home === away ? [[0.5, "home"], [0.5, "away"]] : [[1, null]]
          for (const [wg, firstGoalTeam] of firstGoals)
            for (const [wa, advancingTeam] of advancing) visit(p * wg * wa, { ...base, firstGoalTeam, advancingTeam })
        }
}

function settleIn(bet: LiveBet, scenario: Scenario): boolean | null {
  const r = settleBet({ ...scenario, marketType: bet.marketType, selection: bet.selection, line: bet.line })
  if (r === null && bet.marketType === "first_goal" && scenario.homeScore + scenario.awayScore === 0) return bet.selection === "No Goal"
  return r
}

/** Raw model probability (no bookmaker calibration). Null when the market can't be modelled. */
export function rawLiveProbability(bet: LiveBet, s: LiveState, l: Lambdas): number | null {
  let pWin = 0
  let pKnown = 0
  forEachScenario(s, l, bet.marketType === "to_qualify", (p, scenario) => {
    const r = settleIn(bet, scenario)
    if (r === null) return
    pKnown += p
    if (r) pWin += p
  })
  if (pKnown < 0.5) return null
  return pWin / pKnown
}

/** How two bets on the same match can land together. The four values add up to 1. */
export interface JointOutcome {
  both: number
  onlyA: number
  onlyB: number
  neither: number
}

/** Raw model probabilities of two bets settled on the same final scores. Null when either can't be modelled. */
export function rawJointProbability(a: LiveBet, b: LiveBet, s: LiveState, l: Lambdas): JointOutcome | null {
  const sum = { both: 0, onlyA: 0, onlyB: 0, neither: 0 }
  let pKnown = 0
  forEachScenario(s, l, a.marketType === "to_qualify" || b.marketType === "to_qualify", (p, scenario) => {
    const ra = settleIn(a, scenario)
    const rb = settleIn(b, scenario)
    if (ra === null || rb === null) return
    pKnown += p
    sum[ra ? (rb ? "both" : "onlyA") : rb ? "onlyB" : "neither"] += p
  })
  if (pKnown < 0.5) return null
  return { both: sum.both / pKnown, onlyA: sum.onlyA / pKnown, onlyB: sum.onlyB / pKnown, neither: sum.neither / pKnown }
}

/**
 * Rescales a joint table so each bet's own chance becomes `pA` / `pB` (iterative proportional
 * fitting). Combinations that can't happen stay at zero: Over 2.5 and Under 2.5 never land
 * together. When the two prices contradict each other (opposite bets whose chances don't add
 * up to 1), the result settles halfway between them.
 */
export function fitJoint(raw: JointOutcome, pA: number, pB: number): JointOutcome {
  const ratio = (target: number, sum: number) => (sum > 0 ? target / sum : 0)
  let t = raw
  let previous = raw
  for (let i = 0; i < 100; i++) {
    const winA = ratio(pA, t.both + t.onlyA)
    const loseA = ratio(1 - pA, t.onlyB + t.neither)
    previous = { both: t.both * winA, onlyA: t.onlyA * winA, onlyB: t.onlyB * loseA, neither: t.neither * loseA }
    const winB = ratio(pB, previous.both + previous.onlyB)
    const loseB = ratio(1 - pB, previous.onlyA + previous.neither)
    t = { both: previous.both * winB, onlyA: previous.onlyA * loseB, onlyB: previous.onlyB * winB, neither: previous.neither * loseB }
  }
  const mean = (k: keyof JointOutcome) => (t[k] + previous[k]) / 2
  const total = mean("both") + mean("onlyA") + mean("onlyB") + mean("neither")
  if (!(total > 0)) return raw
  return { both: mean("both") / total, onlyA: mean("onlyA") / total, onlyB: mean("onlyB") / total, neither: mean("neither") / total }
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
  if (s.finished || s.regulationOver || now <= 0.0005 || now >= 0.9995) return now
  const atKickoff = rawLiveProbability(bet, { ...s, homeScore: 0, awayScore: 0, minute: 0, stoppage: null, regulationOver: false, htHome: null, htAway: null, firstGoal: null, finished: false }, l)
  if (atKickoff === null || !(bet.coefficient > 1)) return now
  const bookmaker = clampP(1 / bet.coefficient)
  const remaining = 1 - Math.max(0, Math.min(90, s.minute)) / 90
  return sigmoid(logit(clampP(now)) + (logit(bookmaker) - logit(clampP(atKickoff))) * remaining)
}

export type MatchClock = Pick<LiveState, "minute" | "stoppage" | "regulationOver">

/** Match clock from ESPN when available, otherwise estimated from kick-off time. */
export function estimateClock(startTime: Date, now: Date, statusName?: string | null, displayClock?: string | null): MatchClock {
  const clock = (minute: number, stoppage: number | null = null, regulationOver = false): MatchClock => ({ minute, stoppage, regulationOver })
  if (statusName === "STATUS_HALFTIME") return clock(45)
  if (statusName && /FULL_TIME|FINAL|END_OF_REGULATION|EXTRA|OVERTIME|SHOOTOUT/.test(statusName)) return clock(90, null, true)

  // "67'", or "45'+2'" / "90'+4'" in stoppage time. Past 90 without a plus is extra time.
  const parsed = displayClock?.match(/^(\d+)'?(?:\s*\+\s*(\d+))?/)
  const base = parsed ? Number(parsed[1]) : 0
  if (base > 0) {
    const added = Number(parsed![2] ?? 0)
    if (statusName === "STATUS_FIRST_HALF" && base >= 45) return clock(45, base - 45 + added)
    if (statusName === "STATUS_SECOND_HALF" && base >= 90) return clock(90, base - 90 + added)
    if (base > 90) return clock(90, null, true)
    return clock(base, base === 45 || base === 90 ? added : null)
  }

  const elapsed = (now.getTime() - startTime.getTime()) / 60000
  if (elapsed <= 0) return clock(0)
  if (elapsed < 45) return clock(elapsed)
  if (elapsed <= 47) return clock(45, elapsed - 45)
  if (elapsed <= 62) return clock(45) // half-time break
  if (elapsed < 107) return clock(elapsed - 17)
  return clock(90, elapsed - 107)
}
