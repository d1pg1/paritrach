import { db } from "@/lib/db"
import { getAllMeetings, getAllSettledBets } from "@/lib/matchup-data"
import { computePairOutlook, type OutlookMatch } from "@/lib/matchup"
import { estimateClock, fitLambdas } from "@/lib/live-odds"
import { competitionToEspnSlugs, fetchResultsByDate, findEspnEventForMatch, parseRedCards, parseScores, type EspnEvent } from "@/lib/apis/espn"
import { pairKey, type PairChances } from "@/lib/pair-key"

export interface LiveOverride {
  homeScore: number
  awayScore: number
  statusName?: string | null
  displayClock?: string | null
  completed?: boolean
  homeReds?: number
  awayReds?: number
}

/** Score, clock and red cards of the given matches as ESPN reports them. */
export function overridesFromEvents(
  matches: { id: string; homeTeam: string; awayTeam: string }[],
  events: EspnEvent[]
): Map<string, LiveOverride> {
  const overrides = new Map<string, LiveOverride>()
  for (const match of matches) {
    const event = findEspnEventForMatch(events, match.homeTeam, match.awayTeam)
    if (!event) continue
    overrides.set(match.id, {
      ...parseScores(event),
      ...parseRedCards(event),
      statusName: event.status.type.name,
      displayClock: event.status.displayClock ?? null,
    })
  }
  return overrides
}

/**
 * Live state for a page render, so it opens with the same numbers the live polling shows.
 * Shared between visitors for 30 seconds; without ESPN the page falls back to the stored score.
 */
async function fetchOverrides(
  matches: { id: string; homeTeam: string; awayTeam: string; startTime: Date; competition: string | null }[]
): Promise<Map<string, LiveOverride> | undefined> {
  if (matches.length === 0) return undefined
  const days = new Map(
    matches.flatMap((m) => {
      const date = m.startTime.toISOString().slice(0, 10)
      return competitionToEspnSlugs(m.competition).map((slug) => [`${date}|${slug}`, { date, slug }] as const)
    })
  )
  const results = await Promise.allSettled(
    [...days.values()].map(({ date, slug }) =>
      fetchResultsByDate(new Date(date), slug, { next: { revalidate: 30 }, signal: AbortSignal.timeout(3000) })
    )
  )
  return overridesFromEvents(matches, results.flatMap((r) => (r.status === "fulfilled" ? r.value : [])))
}

/** Round matches with everything the outlook needs, including the in-play state of started matches. */
export async function loadOutlookMatches(
  roundId: string,
  userIds: string[] | null,
  knownOverrides?: Map<string, LiveOverride>,
  now = new Date()
): Promise<OutlookMatch[]> {
  const matches = await db.match.findMany({
    where: { roundId, isEligible: true },
    orderBy: { startTime: "asc" },
    select: {
      id: true,
      homeTeam: true,
      awayTeam: true,
      startTime: true,
      competition: true,
      status: true,
      homeScore: true,
      awayScore: true,
      liveHomeScore: true,
      liveAwayScore: true,
      htHomeScore: true,
      htAwayScore: true,
      oddsSnapshot: { select: { oddsData: true } },
      events: { orderBy: { minute: "asc" }, take: 1, select: { team: true } },
      bets: {
        where: userIds ? { userId: { in: userIds } } : undefined,
        select: { userId: true, coefficient: true, isWinner: true, marketType: true, selection: true, line: true },
      },
    },
  })

  const overrides =
    knownOverrides ?? (await fetchOverrides(matches.filter((m) => now >= m.startTime && m.status !== "FINAL")))

  return matches.map((m) => {
    const started = now >= m.startTime
    const o = overrides?.get(m.id)
    const finished = m.status === "FINAL" || o?.completed === true
    const homeScore = o?.homeScore ?? (finished ? m.homeScore : m.liveHomeScore) ?? 0
    const awayScore = o?.awayScore ?? (finished ? m.awayScore : m.liveAwayScore) ?? 0
    const firstTeam = m.events[0]?.team
    const first: "home" | "away" | null = firstTeam === "home" || firstTeam === "away" ? firstTeam : null
    const live = started
      ? {
          state: {
            homeTeam: m.homeTeam,
            awayTeam: m.awayTeam,
            homeScore,
            awayScore,
            ...(finished ? { minute: 90 } : estimateClock(m.startTime, now, o?.statusName, o?.displayClock)),
            htHome: m.htHomeScore,
            htAway: m.htAwayScore,
            firstGoal: first,
            finished,
            homeReds: o?.homeReds,
            awayReds: o?.awayReds,
          },
          lambdas: fitLambdas(m.oddsSnapshot?.oddsData),
        }
      : null
    return {
      id: m.id,
      homeTeam: m.homeTeam,
      awayTeam: m.awayTeam,
      startTime: m.startTime,
      status: m.status,
      bets: m.bets,
      live,
    }
  })
}

/** Win / draw / loss percentages for every pairing of a round. */
export async function computeRoundChances(
  roundId: string,
  seasonId: string | null,
  pairings: [string, string][],
  overrides?: Map<string, LiveOverride>
): Promise<PairChances> {
  if (pairings.length === 0) return {}
  const [matches, allBets, allMeetings] = await Promise.all([
    loadOutlookMatches(roundId, null, overrides),
    getAllSettledBets(),
    getAllMeetings(),
  ])
  const roundMatchIds = new Set(matches.map((m) => m.id))
  const chances: PairChances = {}
  for (const [a, b] of pairings) {
    chances[pairKey(a, b)] = computePairOutlook({ aId: a, bId: b, matches, allBets, allMeetings, seasonId, roundMatchIds }).percent
  }
  return chances
}
