// How a duel's chances moved through the round. Nothing is recorded while matches are
// played: the curve is rebuilt from kick-off times plus the goal and red-card minutes, by
// asking the regular chance model what it would have said at each moment. Pure module.

import { estimateClock, type LiveState } from "@/lib/live-odds"
import { computePairOutlook, type OutlookMatch } from "@/lib/matchup"
import type { HistoryBet, Meeting } from "@/lib/matchup-data"
import type { MatchTimeline, TimelineEvent } from "@/lib/apis/espn"

const MINUTE = 60_000
const STEP_MINUTES = 3
/** Kick-off to final whistle when the real length is unknown: 90' + break + stoppage. */
const TYPICAL_LENGTH = 112
const SECOND_HALF_OFFSET = 17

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
}

export interface ChanceHistory {
  points: ChancePoint[]
  markers: ChanceMarker[]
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
  if (played.length === 0) return { points: [], markers: [], windows: [], kickoffs: [], live: false }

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

  // Everything that makes the line jump gets a point right before it and one right at it.
  const jumps = played.flatMap((p) => [p.start, ...(p.finished ? [p.end] : []), ...(p.events ?? []).map((e) => e.t)])
  const times = new Set<number>()
  for (const { start, end } of windows) {
    for (let t = start; t < end; t += STEP_MINUTES * MINUTE) times.add(t)
    times.add(end)
  }
  for (const t of jumps) times.add(t - 1).add(t)
  const live = played.some((p) => !p.finished)
  const points = [...times].sort((a, b) => a - b).filter((t) => t <= now).map(replay)
  // While a match is on, end on the exact figure the duel card shows.
  if (live) {
    const current = at(now, params.matches)
    if (points[points.length - 1]?.t === now) points.pop()
    points.push(current)
  }

  const markers = played.flatMap(({ match, events }) => {
    let homeScore = 0
    let awayScore = 0
    return (events ?? []).map((e): ChanceMarker => {
      if (e.kind === "goal") {
        if (e.side === "home") homeScore++
        else awayScore++
      }
      const minute = e.added > 0 ? `${e.minute}+${e.added}'` : `${e.minute}'`
      return { t: e.t, kind: e.kind, minute, side: e.side, homeTeam: match.homeTeam, awayTeam: match.awayTeam, homeScore, awayScore }
    })
  })

  return {
    points,
    markers: markers.sort((a, b) => a.t - b.t),
    windows,
    kickoffs: played.map((p) => ({ t: p.start, homeTeam: p.match.homeTeam, awayTeam: p.match.awayTeam })),
    live,
  }
}
