// Pure maths for the head-to-head win-probability model. No DB access here so it can be
// unit-tested. The model in one paragraph:
//
// A H2H round is decided by who gets more of the round's N picks right. For every pick we
// estimate each player's chance of getting it right, and from those the chance that only one
// of the two does. Adding the matches up gives the distribution of the gap between the
// players, i.e. P(win) / P(draw) / P(loss). Matches are independent of each other; two
// visible bets on the same match are not, and are settled on the same possible final scores.
//
// A player's chance on one match blends, with Bayesian shrinkage so small samples can't
// produce silly numbers:
//   1. league baseline (everyone's hit rate)            – the prior
//   2. the player's long-run hit rate                   – shrunk to the baseline
//   3. this season's hit rate                           – shrunk to (2)
//   4. recent form (last FORM_WINDOW bets)              – shrunk to (3), 25% weight
//   5. their record on bets involving each of the two clubs playing – shrunk to (4)
// Once a match kicks off and the pick is visible, the bookmaker's implied probability of
// the chosen selection (1 / coefficient) takes over most of the weight, and a settled pick
// is simply 1 or 0. Before the round starts, past meetings between the two players nudge
// the final numbers a little (more meetings → more weight, capped).

export const FORM_WINDOW = 15

/** (successes + k·prior) / (n + k): pulls small samples toward the prior. */
export function shrink(successes: number, n: number, prior: number, k: number): number {
  return (successes + k * prior) / (n + k)
}

export interface Record2 {
  wins: number
  settled: number
}

export interface SkillInputs {
  leagueRate: number
  allTime: Record2
  season: Record2
  recent: Record2
}

export function skillRate({ leagueRate, allTime, season, recent }: SkillInputs): number {
  const longRun = shrink(allTime.wins, allTime.settled, leagueRate, 30)
  const seasonal = shrink(season.wins, season.settled, longRun, 20)
  // Form matters, but a hot streak of 15 shouldn't turn a 60% bettor into a 90% one.
  const form = shrink(recent.wins, recent.settled, seasonal, 12)
  return 0.75 * seasonal + 0.25 * form
}

/** Hit rate for a pick on a match between two clubs, given the player's record on each club. */
export function teamAdjustedRate(skill: number, home: Record2, away: Record2): number {
  const h = shrink(home.wins, home.settled, skill, 8)
  const a = shrink(away.wins, away.settled, skill, 8)
  return clamp((h + a) / 2, 0.05, 0.95)
}

/** Probability the chosen selection lands, from decimal odds, with a typical ~6% margin removed. */
export function impliedProbability(coefficient: number): number | null {
  if (!Number.isFinite(coefficient) || coefficient <= 1) return null
  return clamp((1 / coefficient) * 1.06, 0.02, 0.98)
}

export type PickState =
  | { kind: "settled"; won: boolean }
  | { kind: "missed" } // match started, no bet → counts as wrong
  | { kind: "visible"; coefficient: number; liveP?: number | null } // match started, bet visible, not settled
  | { kind: "unknown" } // match not started (bet hidden or not placed yet)

export function pickProbability(state: PickState, modelRate: number): number {
  switch (state.kind) {
    case "settled":
      return state.won ? 1 : 0
    case "missed":
      return 0
    case "visible": {
      // Live score known: the in-play model already answers "will this bet land?".
      if (state.liveP != null) return state.liveP
      const implied = impliedProbability(state.coefficient)
      return implied === null ? modelRate : 0.7 * implied + 0.3 * modelRate
    }
    case "unknown":
      return modelRate
  }
}

export interface Outcome {
  win: number
  draw: number
  loss: number
}

/** Chances that a match moves the gap: only A's pick lands, or only B's. */
export interface MatchSwing {
  onlyA: number
  onlyB: number
}

/** Two picks that say nothing about each other. */
export function independentSwing(pA: number, pB: number): MatchSwing {
  return { onlyA: pA * (1 - pB), onlyB: pB * (1 - pA) }
}

/** Walks through the matches tracking the distribution of (A's correct picks − B's). */
export function compareSwings(swings: MatchSwing[]): Outcome {
  // dist[k] is the probability that the gap equals k − (matches so far).
  let dist = [1]
  for (const { onlyA, onlyB } of swings) {
    const next = new Array(dist.length + 2).fill(0)
    for (let k = 0; k < dist.length; k++) {
      next[k] += dist[k] * onlyB
      next[k + 1] += dist[k] * Math.max(0, 1 - onlyA - onlyB)
      next[k + 2] += dist[k] * onlyA
    }
    dist = next
  }
  const level = swings.length
  const sum = (ps: number[]) => ps.reduce((s, v) => s + v, 0)
  return { win: sum(dist.slice(level + 1)), draw: dist[level], loss: sum(dist.slice(0, level)) }
}

/** Nudge the model toward the empirical record of past meetings (Laplace-smoothed). */
export function blendWithMeetings(model: Outcome, meetings: { wins: number; draws: number; losses: number }): Outcome {
  const n = meetings.wins + meetings.draws + meetings.losses
  if (n === 0) return model
  const w = Math.min(0.3, n / (n + 12))
  const emp = {
    win: (meetings.wins + 1) / (n + 3),
    draw: (meetings.draws + 1) / (n + 3),
    loss: (meetings.losses + 1) / (n + 3),
  }
  return {
    win: model.win * (1 - w) + emp.win * w,
    draw: model.draw * (1 - w) + emp.draw * w,
    loss: model.loss * (1 - w) + emp.loss * w,
  }
}

/** Rounds to whole percentages that always add up to 100. */
export function toPercentages(o: Outcome): Outcome {
  const raw = [o.win, o.draw, o.loss].map((v) => v * 100)
  const floored = raw.map(Math.floor)
  let rest = 100 - floored.reduce((s, v) => s + v, 0)
  const order = raw.map((v, i) => [v - Math.floor(v), i] as const).sort((x, y) => y[0] - x[0])
  for (const [, i] of order) {
    if (rest <= 0) break
    floored[i]++
    rest--
  }
  return { win: floored[0], draw: floored[1], loss: floored[2] }
}

function clamp(v: number, lo: number, hi: number) {
  return Math.max(lo, Math.min(hi, v))
}

// ---- streaks -------------------------------------------------------------------------

export interface StreakBet {
  isWinner: boolean | null
  startTime: Date
  matchId: string
}

/**
 * Chronological order with a fixed tie-break. Bets on matches that kick off at the same
 * moment have no real order, so a loss and a win at 19:15 used to come back either way
 * and the same streak read 15 in one view and 16 in another. Rule: at the same kick-off
 * losses go first, so a simultaneous win still counts toward the run that follows.
 */
export function sortChronologically<T extends StreakBet>(bets: T[]): T[] {
  const rank = (b: StreakBet) => (b.isWinner === false ? 0 : b.isWinner === true ? 1 : 2)
  return [...bets].sort(
    (a, b) =>
      a.startTime.getTime() - b.startTime.getTime() ||
      rank(a) - rank(b) ||
      (a.matchId < b.matchId ? -1 : a.matchId > b.matchId ? 1 : 0)
  )
}

export function computeStreaks(chronological: { isWinner: boolean | null }[]): { current: number; best: number } {
  let run = 0
  let runIsWin: boolean | null = null
  let best = 0
  for (const bet of chronological) {
    if (bet.isWinner === null) continue
    if (bet.isWinner === runIsWin) {
      run++
    } else {
      run = 1
      runIsWin = bet.isWinner
    }
    if (runIsWin === true) best = Math.max(best, run)
  }
  const current = runIsWin === true ? run : runIsWin === false ? -run : 0
  return { current, best }
}
