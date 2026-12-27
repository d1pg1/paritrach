import { describe, expect, it, vi } from "vitest"

vi.mock("@/lib/db", () => ({ db: {} }))

import { buildChanceHistory, elapsedAt } from "./chance-history"
import type { MatchTimeline } from "./apis/espn"
import { DEFAULT_LAMBDAS } from "./live-odds"
import type { OutlookMatch } from "./matchup"

const T0 = new Date("2026-12-26T14:30:00Z").getTime()
const MIN = 60_000

// Player a backs the home side, player b the away side.
function match(id: string, startMin: number, result: { home: number; away: number } | null, started = true): OutlookMatch {
  const bet = (userId: string, selection: string, won: boolean) =>
    ({ userId, coefficient: 2.2, isWinner: result ? won : null, marketType: "h2h", selection, line: null })
  return {
    id, homeTeam: `${id} home`, awayTeam: `${id} away`, startTime: new Date(T0 + startMin * MIN), status: result ? "FINAL" : "SCHEDULED",
    bets: [bet("a", "1", !!result && result.home > result.away), bet("b", "2", !!result && result.home < result.away)],
    live: started
      ? { state: { homeTeam: `${id} home`, awayTeam: `${id} away`, homeScore: result?.home ?? 0, awayScore: result?.away ?? 0, minute: 90, finished: !!result }, lambdas: DEFAULT_LAMBDAS }
      : null,
  }
}
const goal = (side: "home" | "away", minute: number, added = 0) => ({ kind: "goal" as const, side, minute, added })
const build = (matches: OutlookMatch[], timelines: [string, MatchTimeline][], nowMin: number) =>
  buildChanceHistory({ aId: "a", bId: "b", matches, timelines: new Map(timelines), allBets: [], allMeetings: [], seasonId: null, now: new Date(T0 + nowMin * MIN) })

describe("buildChanceHistory", () => {
  it("jumps for the player whose team scores and ends on the result", () => {
    const h = build([match("m", 0, { home: 1, away: 0 })], [["m", { events: [goal("home", 60)], stoppage: 5 }]], 500)
    const t = T0 + elapsedAt({ minute: 60, added: 0 }) * MIN
    const before = h.points.find((p) => p.t === t - 1)!
    const after = h.points.find((p) => p.t === t)!
    expect(after.win).toBeGreaterThan(before.win + 20)
    expect(h.points.at(-1)).toMatchObject({ win: 100, draw: 0, loss: 0 })
    expect(h.live).toBe(false)
    expect(h.markers).toMatchObject([{ minute: "60'", homeScore: 1, awayScore: 0 }])
  })

  it("does not know the result before the final whistle", () => {
    const h = build([match("m", 0, { home: 1, away: 0 })], [["m", { events: [goal("home", 90, 3)], stoppage: 5 }]], 500)
    const first = h.points.find((p) => p.t === T0)!
    const mirrored = build([match("m", 0, { home: 0, away: 1 })], [["m", { events: [goal("away", 90, 3)], stoppage: 5 }]], 500)
    expect(first).toEqual(mirrored.points.find((p) => p.t === T0))
  })

  it("gives nothing away about matches that have not started", () => {
    const later = match("n", 300, null, false)
    const swapped = { ...later, bets: later.bets.map((b) => ({ ...b, selection: "1" })) }
    const m = match("m", 0, { home: 1, away: 0 })
    const tl: [string, MatchTimeline][] = [["m", { events: [goal("home", 10)], stoppage: 4 }]]
    expect(build([m, later], tl, 200)).toEqual(build([m, swapped], tl, 200))
    expect(build([later], [], 200).points).toEqual([])
  })

  it("splits matches far apart into separate windows and joins overlapping ones", () => {
    const ms = [match("m", 0, { home: 0, away: 0 }), match("n", 60, { home: 0, away: 0 }), match("o", 400, { home: 0, away: 0 })]
    expect(build(ms, [], 1000).windows).toHaveLength(2)
  })
})
