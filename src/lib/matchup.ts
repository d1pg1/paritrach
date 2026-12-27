import {
  FORM_WINDOW,
  blendWithMeetings,
  compareSwings,
  independentSwing,
  pickProbability,
  skillRate,
  teamAdjustedRate,
  toPercentages,
  usualOddsRate,
  type MatchSwing,
  type Outcome,
  type PickState,
  type PricedRecord,
} from "@/lib/matchup-model"
import { meetingsFor, record, tally, teamRecord, type HistoryBet, type Meeting } from "@/lib/matchup-data"
import { fitJoint, liveBetProbability, rawJointProbability, type Lambdas, type LiveBet, type LiveState } from "@/lib/live-odds"

export interface OutlookMatch {
  id: string
  homeTeam: string
  awayTeam: string
  startTime: Date
  status: string
  bets: { userId: string; coefficient: number; isWinner: boolean | null; marketType?: string; selection?: string; line?: number | null }[]
  /** In-play state; when present, visible bets are priced from the live score. */
  live?: { state: LiveState; lambdas: Lambdas } | null
}

export interface PlayerProfile {
  allTime: { wins: number; settled: number }
  season: { wins: number; settled: number }
  recent: { wins: number; settled: number }
  skill: number
}

export interface MatchOutlook {
  matchId: string
  homeTeam: string
  awayTeam: string
  a: { p: number; state: PickState["kind"]; home: { wins: number; settled: number }; away: { wins: number; settled: number } }
  b: { p: number; state: PickState["kind"]; home: { wins: number; settled: number }; away: { wins: number; settled: number } }
}

export interface PairOutlook {
  percent: Outcome
  raw: Outcome
  /** Some of the round's picks are already known (started/finished) — chances no longer pre-round. */
  live: boolean
  /** A match of the round is being played right now. */
  inPlay: boolean
  expectedA: number
  expectedB: number
  matches: MatchOutlook[]
  profileA: PlayerProfile
  profileB: PlayerProfile
  meetings: { wins: number; draws: number; losses: number }
}

function profileFor(userId: string, allBets: HistoryBet[], seasonId: string | null, leagueRate: number): PlayerProfile {
  const mine = allBets.filter((b) => b.userId === userId)
  const allTime = record(mine)
  const season = record(seasonId ? mine.filter((b) => b.seasonId === seasonId) : [])
  const recent = record(mine.slice(-FORM_WINDOW))
  return { allTime, season, recent, skill: skillRate({ leagueRate, allTime, season, recent }) }
}

function pricedRecord(bets: HistoryBet[]): PricedRecord {
  const priced = bets.filter((b) => b.coefficient > 1 && b.isWinner !== null)
  return {
    count: priced.length,
    impliedSum: priced.reduce((s, b) => s + 1 / b.coefficient, 0),
    wins: priced.filter((b) => b.isWinner).length,
  }
}

function liveBetOf(match: OutlookMatch, userId: string): LiveBet | null {
  const bet = match.bets.find((x) => x.userId === userId)
  if (!bet?.marketType || bet.selection === undefined) return null
  return { marketType: bet.marketType, selection: bet.selection, line: bet.line ?? null, coefficient: bet.coefficient }
}

function stateFor(match: OutlookMatch, userId: string, now: Date): PickState {
  const bet = match.bets.find((x) => x.userId === userId)
  const started = now >= match.startTime
  if (bet && bet.isWinner !== null) return { kind: "settled", won: bet.isWinner }
  if (!started) return { kind: "unknown" }
  if (!bet) return { kind: "missed" }
  const liveBet = liveBetOf(match, userId)
  const liveP = match.live && liveBet ? liveBetProbability(liveBet, match.live.state, match.live.lambdas) : null
  return { kind: "visible", coefficient: bet.coefficient, liveP }
}

/**
 * How a match can move the gap between the players. Once it has started and both bets are
 * visible they are priced together, since they hang on the same result. Before kick-off the
 * picks are always treated as unrelated: anything else would reveal them through the chances.
 */
function swingFor(match: OutlookMatch, outlook: MatchOutlook, aId: string, bId: string): MatchSwing {
  const independent = independentSwing(outlook.a.p, outlook.b.p)
  if (outlook.a.state !== "visible" || outlook.b.state !== "visible") return independent
  const a = liveBetOf(match, aId)
  const b = liveBetOf(match, bId)
  if (!a || !b) return independent
  // The same bet lands for both or for neither, even in markets the live model can't price.
  if (a.marketType === b.marketType && a.selection === b.selection && a.line === b.line) return { onlyA: 0, onlyB: 0 }
  const raw = match.live ? rawJointProbability(a, b, match.live.state, match.live.lambdas) : null
  return raw ? fitJoint(raw, outlook.a.p, outlook.b.p) : independent
}

/** How much of a match is still to be played: 1 before kick-off, 0 once it is decided. */
function remainingShare(match: OutlookMatch, outlook: MatchOutlook): number {
  if (outlook.a.state === "unknown" || outlook.b.state === "unknown") return 1
  if (outlook.a.state !== "visible" && outlook.b.state !== "visible") return 0
  if (!match.live || match.live.state.finished) return 0
  return 1 - Math.min(90, match.live.state.minute) / 90
}

export function computePairOutlook(params: {
  aId: string
  bId: string
  matches: OutlookMatch[]
  allBets: HistoryBet[]
  allMeetings: Meeting[]
  seasonId: string | null
  /** Bets from the round itself are excluded from the skill estimate so a settled pick isn't counted twice. */
  roundMatchIds: Set<string>
  now?: Date
}): PairOutlook {
  const now = params.now ?? new Date()
  const history = params.allBets.filter((b) => !params.roundMatchIds.has(b.matchId))
  const league = record(history)
  const leagueRate = league.settled > 0 ? league.wins / league.settled : 0.5

  const profileA = profileFor(params.aId, history, params.seasonId, leagueRate)
  const profileB = profileFor(params.bId, history, params.seasonId, leagueRate)
  const betsA = history.filter((b) => b.userId === params.aId)
  const betsB = history.filter((b) => b.userId === params.bId)

  const leaguePriced = pricedRecord(history)
  const usualA = usualOddsRate(pricedRecord(betsA), leaguePriced)
  const usualB = usualOddsRate(pricedRecord(betsB), leaguePriced)

  const matches: MatchOutlook[] = params.matches.map((m) => {
    const side = (userId: string, bets: HistoryBet[], skill: number, usual: number | null) => {
      const home = teamRecord(bets, m.homeTeam)
      const away = teamRecord(bets, m.awayTeam)
      const state = stateFor(m, userId, now)
      const byResults = teamAdjustedRate(skill, home, away)
      const rate = usual === null ? byResults : (byResults + usual) / 2
      return { p: pickProbability(state, rate), state: state.kind, home, away }
    }
    return {
      matchId: m.id,
      homeTeam: m.homeTeam,
      awayTeam: m.awayTeam,
      a: side(params.aId, betsA, profileA.skill, usualA),
      b: side(params.bId, betsB, profileB.skill, usualB),
    }
  })

  const live = matches.some((m) => m.a.state !== "unknown" || m.b.state !== "unknown")
  const model = compareSwings(matches.map((m, i) => swingFor(params.matches[i], m, params.aId, params.bId)))
  const meetings = tally(meetingsFor(params.allMeetings, params.aId, { opponentId: params.bId }))
  const remaining = matches.map((m, i) => remainingShare(params.matches[i], m))
  const raw = blendWithMeetings(model, meetings, remaining.reduce((s, v) => s + v, 0) / Math.max(1, remaining.length))

  return {
    percent: toPercentages(raw),
    raw,
    live,
    inPlay: params.matches.some((m) => m.live && !m.live.state.finished),
    expectedA: matches.reduce((s, m) => s + m.a.p, 0),
    expectedB: matches.reduce((s, m) => s + m.b.p, 0),
    matches,
    profileA,
    profileB,
    meetings,
  }
}
