// In-play probability that a bet lands, given the live score and minute.
//
// Goals are modelled as two scoring processes (home / away) whose full-match rates are
// fitted to the bookmaker's pre-match prices (1X2 + total 2.5). The rates then react to the
// match: a trailing team scores more, a leading one less, and red cards shift both. From the current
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

// How the scoring rates react to the match. Set between arXiv:2312.04338 (Brazilian Série A)
// and our own fit on 3,500 matches of the top five leagues, 2024–26.
const TRAILING = 1.12
const LEADING = 0.88
const RED_CARD_OWN = 0.65
const RED_CARD_OPPONENT = 1.55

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
  /** Players sent off so far. */
  homeReds?: number
  awayReds?: number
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

/** Scoring rates for the rest of the match given the players sent off so far. */
function ratesNow(s: LiveState, l: Lambdas): Lambdas {
  const home = Math.min(3, s.homeReds ?? 0)
  const away = Math.min(3, s.awayReds ?? 0)
  return {
    home: l.home * RED_CARD_OWN ** home * RED_CARD_OPPONENT ** away,
    away: l.away * RED_CARD_OWN ** away * RED_CARD_OPPONENT ** home,
  }
}

/** Probabilities of `home` × `away` further goals, stored as p[home * size + away]. */
interface GoalGrid {
  size: number
  p: Float64Array
}

/**
 * Plays part of the match forward. `lead` is the home side's lead when the grid is at 0:0 and
 * `rates` are the goals each side would score in that part at a level score. Because the rates
 * depend on the score there is no closed form, so the change is integrated numerically (RK4).
 */
function playOn(grid: GoalGrid, lead: number, rates: Lambdas): GoalGrid {
  const { size } = grid
  if (rates.home + rates.away <= 0) return grid
  const pace = (ahead: number) => (ahead > 0 ? LEADING : ahead < 0 ? TRAILING : 1)
  const change = (p: Float64Array) => {
    const d = new Float64Array(p.length)
    for (let h = 0; h < size; h++)
      for (let a = 0; a < size; a++) {
        const from = p[h * size + a]
        if (from === 0) continue
        const ahead = lead + h - a
        const home = from * rates.home * pace(ahead)
        const away = from * rates.away * pace(-ahead)
        d[h * size + a] -= home + away
        if (h + 1 < size) d[(h + 1) * size + a] += home
        if (a + 1 < size) d[h * size + a + 1] += away
      }
    return d
  }
  const steps = Math.ceil((rates.home + rates.away) * 5)
  const dt = 1 / steps
  let p = grid.p
  for (let n = 0; n < steps; n++) {
    const shifted = (d: Float64Array, by: number) => p.map((v, i) => v + d[i] * by)
    const k1 = change(p)
    const k2 = change(shifted(k1, dt / 2))
    const k3 = change(shifted(k2, dt / 2))
    const k4 = change(shifted(k3, dt))
    p = p.map((v, i) => v + ((k1[i] + 2 * k2[i] + 2 * k3[i] + k4[i]) * dt) / 6)
  }
  return { size, p }
}

function noGoals(size: number): GoalGrid {
  const p = new Float64Array(size * size)
  p[0] = 1
  return { size, p }
}

function forEachCell({ size, p }: GoalGrid, visit: (p: number, home: number, away: number) => void) {
  for (let h = 0; h < size; h++) for (let a = 0; a < size; a++) if (p[h * size + a] > 1e-9) visit(p[h * size + a], h, a)
}

/** Calls `visit` with every way the match can still end and that ending's probability. */
function forEachScenario(bets: LiveBet[], s: LiveState, l: Lambdas, visit: (p: number, scenario: Scenario) => void) {
  const now = ratesNow(s, l)
  const [half1, half2] = halvesLeft(s)
  const part = (share: number): Lambdas => ({ home: now.home * share, away: now.away * share })
  const first = part(half1 * FIRST_HALF_SHARE)
  const second = part(half2 * (1 - FIRST_HALF_SHARE))
  const size = poissonRow(Math.max(first.home + second.home, first.away + second.away) * TRAILING).length
  const lead = s.homeScore - s.awayScore
  const shareHome = now.home / (now.home + now.away)
  const noGoalsYet = s.homeScore + s.awayScore === 0
  const splitAdvancing = bets.some((b) => b.marketType === "to_qualify")

  const end = (p: number, home: number, away: number, htHomeScore: number, htAwayScore: number) => {
    const base = { homeScore: home, awayScore: away, htHomeScore, htAwayScore, homeTeam: s.homeTeam, awayTeam: s.awayTeam }
    const firstGoals: [number, "home" | "away" | null][] =
      !noGoalsYet ? [[1, s.firstGoal ?? null]] : home + away === 0 ? [[1, null]] : [[shareHome, "home"], [1 - shareHome, "away"]]
    // A knockout tie level after 90' goes to extra time / penalties: call it a coin flip.
    const advancing: [number, "home" | "away" | null][] =
      splitAdvancing && home === away ? [[0.5, "home"], [0.5, "away"]] : [[1, null]]
    for (const [wg, firstGoalTeam] of firstGoals)
      for (const [wa, advancingTeam] of advancing) visit(p * wg * wa, { ...base, firstGoalTeam, advancingTeam })
  }

  const atBreak = playOn(noGoals(size), lead, first)
  // Only half-time bets care how the goals split between the halves while the first is on.
  if (half1 === 0 || !bets.some((b) => b.marketType === "h2h_h1")) {
    forEachCell(playOn(atBreak, lead, second), (p, h, a) =>
      end(p, s.homeScore + h, s.awayScore + a, s.htHome ?? s.homeScore, s.htAway ?? s.awayScore)
    )
    return
  }
  // First-half bets alone are settled at the break; what follows doesn't matter to them.
  if (bets.every((b) => b.marketType === "h2h_h1")) {
    forEachCell(atBreak, (p, h, a) => end(p, s.homeScore + h, s.awayScore + a, s.homeScore + h, s.awayScore + a))
    return
  }
  const afterBreak = new Map<number, GoalGrid>()
  forEachCell(atBreak, (p1, h1, a1) => {
    const ahead = lead + h1 - a1
    if (!afterBreak.has(ahead)) afterBreak.set(ahead, playOn(noGoals(size), ahead, second))
    const htHome = s.homeScore + h1
    const htAway = s.awayScore + a1
    forEachCell(afterBreak.get(ahead)!, (p2, h2, a2) => end(p1 * p2, htHome + h2, htAway + a2, htHome, htAway))
  })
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
  forEachScenario([bet], s, l, (p, scenario) => {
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
  forEachScenario([a, b], s, l, (p, scenario) => {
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

// The kick-off price never changes during a match, but is needed at every step of it.
const kickoffCache = new WeakMap<Lambdas, Map<string, number | null>>()

/** Raw model probability of the bet before a ball was kicked. */
function kickoffProbability(bet: LiveBet, s: LiveState, l: Lambdas): number | null {
  let known = kickoffCache.get(l)
  if (!known) kickoffCache.set(l, (known = new Map()))
  const key = JSON.stringify([bet.marketType, bet.selection, bet.line, s.homeTeam, s.awayTeam])
  let p = known.get(key)
  if (p === undefined) {
    p = rawLiveProbability(bet, { homeTeam: s.homeTeam, awayTeam: s.awayTeam, homeScore: 0, awayScore: 0, minute: 0 }, l)
    known.set(key, p)
  }
  return p
}

/**
 * Live probability, calibrated so that at kick-off it equals the bookmaker's price for this
 * exact selection; the calibration fades out as the match runs down.
 */
export function liveBetProbability(bet: LiveBet, s: LiveState, l: Lambdas): number | null {
  const now = rawLiveProbability(bet, s, l)
  if (now === null) return null
  if (s.finished || s.regulationOver || now <= 0.0005 || now >= 0.9995) return now
  const atKickoff = kickoffProbability(bet, s, l)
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
