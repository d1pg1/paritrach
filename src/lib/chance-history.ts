// How a duel's chances moved through the round. Nothing is recorded while matches are
// played: the curve is rebuilt from kick-off times plus the goal and red-card minutes, by
// asking the regular chance model what it would have said at each moment. Pure module.

import { estimateClock, type LiveState } from "@/lib/live-odds"
import { computePairOutlook, type OutlookMatch } from "@/lib/matchup"
import type { HistoryBet, Meeting } from "@/lib/matchup-data"
import { settleBet } from "@/lib/settlement"
import type { MatchTimeline, TimelineEvent } from "@/lib/apis/espn"

const MINUTE = 60_000
const STEP_MINUTES = 3
/** Kick-off to final whistle when the real length is unknown: 90' + break + stoppage. */
const TYPICAL_LENGTH = 112
const SECOND_HALF_OFFSET = 17
/** Smallest change, in percentage points, that counts as an event moving the chances. */
const NOTICEABLE = 0.5

export interface ChancePoint {
  /** Milliseconds since the epoch. */
  t: number
  win: number
  draw: number
  loss: number
}

export interface ChanceMarker {
  t: number
  kind: "goal" | "red"
  /** "67'" or "90+3'" */
  minute: string
  side: "home" | "away"
  homeTeam: string
  awayTeam: string
  /** Score after the event. */
  homeScore: number
  awayScore: number
  /** Whether it moved this duel's chances; false when neither bet cared or all was decided. */
  matters: boolean
}

/** The moment a bet was won or lost for good, which can be well before the final whistle. */
export interface BetResult {
  t: number
  player: "a" | "b"
  won: boolean
  marketType: string
  selection: string
  line: number | null
  homeTeam: string
  awayTeam: string
  /** Score at that moment. */
  homeScore: number
  awayScore: number
}

export interface ChanceHistory {
  points: ChancePoint[]
  markers: ChanceMarker[]
  results: BetResult[]
  /** Stretches of time with at least one match on; the chart leaves out the gaps between them. */
  windows: { start: number; end: number }[]
  kickoffs: { t: number; homeTeam: string; awayTeam: string }[]
  live: boolean
}

/** Minutes between kick-off and a moment on the match clock, half-time break included. */
export function elapsedAt(e: { minute: number; added: number }): number {
  return e.minute <= 45 ? e.minute + e.added : e.minute + SECOND_HALF_OFFSET + e.added
}

interface Playback {
  match: OutlookMatch
  start: number
  end: number
  finished: boolean
  events: (TimelineEvent & { t: number })[] | null
}

function playbackOf(match: OutlookMatch, timeline: MatchTimeline | undefined, now: number): Playback {
  const start = match.startTime.getTime()
  const finished = match.live?.state.finished === true
  const length = finished ? TYPICAL_LENGTH + (timeline?.stoppage ?? 5) - 5 : 150
  const end = Math.min(now, start + length * MINUTE)
  // Extra time is left out: bets are settled on 90 minutes.
  const events = timeline?.events
    .filter((e) => e.minute <= 90)
    .map((e) => ({ ...e, t: Math.min(end, start + elapsedAt(e) * MINUTE) }))
    .sort((a, b) => a.t - b.t)
  return { match, start, end, finished, events: events ?? null }
}

/** The match as it stood at `t`, without anything that was only known later. */
function matchAt({ match, start, end, finished, events }: Playback, t: number): OutlookMatch {
  const over = finished && t >= end
  if (over) return match
  const bets = match.bets.map((b) => ({ ...b, isWinner: null }))
  if (t < start || !match.live || !events) return { ...match, bets, live: null }
  const seen = events.filter((e) => e.t <= t)
  const count = (kind: TimelineEvent["kind"], side: TimelineEvent["side"], from = seen) =>
    from.filter((e) => e.kind === kind && e.side === side).length
  const firstHalf = seen.filter((e) => e.minute <= 45)
  const state: LiveState = {
    homeTeam: match.homeTeam,
    awayTeam: match.awayTeam,
    homeScore: count("goal", "home"),
    awayScore: count("goal", "away"),
    ...estimateClock(match.startTime, new Date(t)),
    htHome: count("goal", "home", firstHalf),
    htAway: count("goal", "away", firstHalf),
    firstGoal: seen.find((e) => e.kind === "goal")?.side ?? null,
    homeReds: count("red", "home"),
    awayReds: count("red", "away"),
  }
  return { ...match, bets, live: { state, lambdas: match.live.lambdas } }
}

type OutlookBet = OutlookMatch["bets"][number]

/** Result of a bet that no further goal can change, or null while it is still open. */
function decidedResult(bet: OutlookBet, s: LiveState): boolean | null {
  if (!bet.marketType || bet.selection === undefined) return null
  const firstHalfOn = s.minute < 45 || (s.minute === 45 && s.stoppage != null)
  if (bet.marketType === "h2h_h1" && firstHalfOn) return null
  if (bet.marketType === "first_goal" && s.homeScore + s.awayScore === 0) return null
  let result: boolean | null = null
  for (let home = 0; home <= 8; home++)
    for (let away = 0; away <= 8; away++) {
      const r = settleBet({
        marketType: bet.marketType,
        selection: bet.selection,
        line: bet.line ?? null,
        homeScore: s.homeScore + home,
        awayScore: s.awayScore + away,
        htHomeScore: s.htHome,
        htAwayScore: s.htAway,
        homeTeam: s.homeTeam,
        awayTeam: s.awayTeam,
        firstGoalTeam: s.firstGoal,
      })
      if (r === null || (result !== null && r !== result)) return null
      result = r
    }
  return result
}

function resultOf(p: Playback, player: "a" | "b", userId: string): BetResult | null {
  const bet = p.match.bets.find((b) => b.userId === userId)
  if (!bet?.marketType || bet.selection === undefined) return null
  const make = (t: number, won: boolean, s: LiveState): BetResult => ({
    t,
    player,
    won,
    marketType: bet.marketType!,
    selection: bet.selection!,
    line: bet.line ?? null,
    homeTeam: s.homeTeam,
    awayTeam: s.awayTeam,
    homeScore: s.homeScore,
    awayScore: s.awayScore,
  })

  // Only a goal or the break can decide a bet early.
  const goals = (p.events ?? []).filter((e) => e.kind === "goal")
  const halfTime = Math.max(p.start + 48 * MINUTE, ...goals.filter((e) => e.minute <= 45).map((e) => e.t))
  const moments = [...goals.map((e) => e.t), halfTime].sort((x, y) => x - y)
  for (const t of moments) {
    if (t > p.end) break
    const state = matchAt({ ...p, end: Infinity }, t).live?.state
    const won = state ? decidedResult(bet, state) : null
    // The official settlement wins over the goal list, should the two ever disagree.
    if (won !== null && (bet.isWinner === null || bet.isWinner === won)) return make(t, won, state!)
  }

  const final = p.match.live?.state
  if (!p.finished || !final) return null
  const won =
    bet.isWinner ??
    settleBet({
      ...final,
      marketType: bet.marketType,
      selection: bet.selection,
      line: bet.line ?? null,
      htHomeScore: final.htHome,
      htAwayScore: final.htAway,
      firstGoalTeam: final.firstGoal,
    })
  return won === null ? null : make(p.end, won, final)
}

export function buildChanceHistory(params: {
  aId: string
  bId: string
  matches: OutlookMatch[]
  timelines: Map<string, MatchTimeline>
  allBets: HistoryBet[]
  allMeetings: Meeting[]
  seasonId: string | null
  now?: Date
}): ChanceHistory {
  const now = (params.now ?? new Date()).getTime()
  const played = params.matches
    .filter((m) => m.startTime.getTime() <= now)
    .map((m) => playbackOf(m, params.timelines.get(m.id), now))
    .sort((a, b) => a.start - b.start)
  if (played.length === 0) return { points: [], markers: [], results: [], windows: [], kickoffs: [], live: false }

  const windows: { start: number; end: number }[] = []
  for (const { start, end } of played) {
    const last = windows[windows.length - 1]
    if (last && start <= last.end) last.end = Math.max(last.end, end)
    else windows.push({ start, end })
  }

  const roundMatchIds = new Set(params.matches.map((m) => m.id))
  const byId = new Map(played.map((p) => [p.match.id, p]))
  const at = (t: number, matches: OutlookMatch[]): ChancePoint => {
    const { raw } = computePairOutlook({ ...params, matches, roundMatchIds, now: new Date(t) })
    const pct = (v: number) => Math.round(v * 1000) / 10
    return { t, win: pct(raw.win), draw: pct(raw.draw), loss: pct(raw.loss) }
  }
  const replay = (t: number) =>
    at(t, params.matches.map((m) => (byId.has(m.id) ? matchAt(byId.get(m.id)!, t) : m)))

  const results = played
    .flatMap((p) => [resultOf(p, "a", params.aId), resultOf(p, "b", params.bId)])
    .filter((r) => r !== null)
    .sort((x, y) => x.t - y.t)

  // Everything that makes the line jump gets a point right before it and one right at it.
  const jumps = played.flatMap((p) => [p.start, ...(p.finished ? [p.end] : []), ...(p.events ?? []).map((e) => e.t)])
  const times = new Set<number>()
  for (const { start, end } of windows) {
    for (let t = start; t < end; t += STEP_MINUTES * MINUTE) times.add(t)
    times.add(end)
  }
  for (const t of jumps) times.add(t - 1).add(t)
  for (const { t } of results) times.add(t)
  const live = played.some((p) => !p.finished)
  const points = [...times].sort((a, b) => a - b).filter((t) => t <= now).map(replay)
  // While a match is on, end on the exact figure the duel card shows.
  if (live) {
    const current = at(now, params.matches)
    if (points[points.length - 1]?.t === now) points.pop()
    points.push(current)
  }

  // An event is judged on its own: the chances at that moment against the same moment without
  // it. Comparing neighbouring points would mix up goals scored in the same minute.
  const matters = (p: Playback, event: TimelineEvent & { t: number }) => {
    const { t } = event
    // A goal in the last minute coincides with the final whistle; look just before the bets settle.
    const open = { ...p, end: t + 1 }
    const chances = (played: Playback) =>
      at(t, params.matches.map((m) => (m.id === p.match.id ? matchAt(played, t) : byId.has(m.id) ? matchAt(byId.get(m.id)!, t) : m)))
    const withIt = chances(open)
    const without = chances({ ...open, events: p.events!.filter((e) => e !== event) })
    return (["win", "draw", "loss"] as const).some((k) => Math.abs(withIt[k] - without[k]) >= NOTICEABLE)
  }

  const markers = played.flatMap((p) => {
    const { match, events } = p
    let homeScore = 0
    let awayScore = 0
    return (events ?? []).map((e): ChanceMarker => {
      if (e.kind === "goal") {
        if (e.side === "home") homeScore++
        else awayScore++
      }
      const minute = e.added > 0 ? `${e.minute}+${e.added}'` : `${e.minute}'`
      return {
        t: e.t,
        kind: e.kind,
        minute,
        side: e.side,
        homeTeam: match.homeTeam,
        awayTeam: match.awayTeam,
        homeScore,
        awayScore,
        matters: matters(p, e),
      }
    })
  })

  return {
    points,
    markers: markers.sort((a, b) => a.t - b.t),
    results,
    windows,
    kickoffs: played.map((p) => ({ t: p.start, homeTeam: p.match.homeTeam, awayTeam: p.match.awayTeam })),
    live,
  }
}
