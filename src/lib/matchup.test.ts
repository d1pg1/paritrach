import { describe, expect, it, vi } from "vitest"

vi.mock("@/lib/db", () => ({ db: {} }))

import { DEFAULT_LAMBDAS } from "./live-odds"
import { computePairOutlook, type OutlookMatch } from "./matchup"

const kickOff = new Date("2026-12-26T14:30:00Z")
const before = new Date("2026-12-26T14:00:00Z")
const during = new Date("2026-12-26T15:00:00Z")

type Bet = OutlookMatch["bets"][number]
const over25 = { coefficient: 1.8, isWinner: null, marketType: "totals", selection: "Over", line: 2.5 }

function match(id: string, a: Partial<Bet>, b: Partial<Bet>, startTime = kickOff): OutlookMatch {
  return {
    id,
    homeTeam: "Aston Villa",
    awayTeam: "Leeds United",
    startTime,
    status: "SCHEDULED",
    bets: [
      { userId: "a", ...over25, ...a },
      { userId: "b", ...over25, ...b },
    ],
  }
}

const outlook = (matches: OutlookMatch[], now: Date) =>
  computePairOutlook({
    aId: "a",
    bId: "b",
    matches,
    allBets: [],
    allMeetings: [],
    seasonId: null,
    roundMatchIds: new Set(matches.map((m) => m.id)),
    now,
  }).percent

describe("computePairOutlook with identical bets", () => {
  const level = match("m1", { isWinner: true }, { isWinner: true })

  it("is a certain draw when the score is level and the last bet is shared", () => {
    expect(outlook([level, match("m2", {}, {})], during)).toEqual({ win: 0, draw: 100, loss: 0 })
  })

  it("is a certain win when the leader shares the last bet", () => {
    const ahead = match("m1", { isWinner: true }, { isWinner: false, selection: "Under" })
    expect(outlook([ahead, match("m2", {}, {})], during)).toEqual({ win: 100, draw: 0, loss: 0 })
  })

  it("ignores a different price for the same bet", () => {
    expect(outlook([match("m1", {}, { coefficient: 1.95 })], during).draw).toBe(100)
  })

  it("does not treat a different line or selection as shared", () => {
    expect(outlook([match("m1", {}, { line: 3.5 })], during).draw).toBeLessThan(100)
    expect(outlook([match("m1", {}, { selection: "Under" })], during).draw).toBeLessThan(100)
  })

  it("does not reveal hidden picks before kick-off", () => {
    const same = outlook([match("m1", {}, {})], before)
    expect(same.draw).toBeLessThan(100)
    expect(same).toEqual(outlook([match("m1", {}, { selection: "Under" })], before))
  })

  it("still counts matches that have not started", () => {
    const later = match("m2", {}, {}, new Date("2026-12-26T20:00:00Z"))
    expect(outlook([match("m1", {}, {}), later], during).draw).toBeLessThan(100)
  })
})

describe("computePairOutlook with different bets on one match", () => {
  const live = {
    state: { homeTeam: "Aston Villa", awayTeam: "Leeds United", homeScore: 1, awayScore: 0, minute: 30, firstGoal: "home" as const },
    lambdas: DEFAULT_LAMBDAS,
  }
  const level = match("m1", { isWinner: true }, { isWinner: true })

  it("rules out a draw when the last bets are opposites", () => {
    const o = outlook([level, { ...match("m2", {}, { selection: "Under", coefficient: 2 }), live }], during)
    expect(o.draw).toBe(0)
    expect(o.win).toBeGreaterThan(0)
    expect(o.loss).toBeGreaterThan(0)
  })

  it("gives no chance to the player whose bet can't land alone", () => {
    const o = outlook([level, { ...match("m2", { line: 1.5, coefficient: 1.4 }, { coefficient: 1.9 }), live }], during)
    expect(o.loss).toBe(0)
    expect(o.win).toBeGreaterThan(0)
  })

  it("keeps opposite picks hidden before kick-off", () => {
    expect(outlook([match("m1", {}, { selection: "Under" })], before).draw).toBeGreaterThan(0)
  })
})

describe("past meetings", () => {
  const past = [1, 2, 3, 4, 5].map((i) => ({
    roundId: `r${i}`, roundName: "", seasonId: "s", seasonName: "", date: before, a: "a", b: "b", correctA: 2, correctB: 0,
  }))
  const nudge = (now: Date, minute: number) => {
    const live = now < kickOff ? null : {
      state: { homeTeam: "Aston Villa", awayTeam: "Leeds United", homeScore: 0, awayScore: 0, minute },
      lambdas: DEFAULT_LAMBDAS,
    }
    const matches = [{ ...match("m1", {}, { selection: "Under", coefficient: 1.8 }), live }]
    const run = (allMeetings: typeof past) =>
      computePairOutlook({ aId: "a", bId: "b", matches, allBets: [], allMeetings, seasonId: null, roundMatchIds: new Set(["m1"]), now }).raw
    const [w, wo] = [run(past), run([])]
    // Strength of the nudge, whatever the underlying chances are.
    return Math.log(w.win / w.loss) - Math.log(wo.win / wo.loss)
  }

  it("keep their weight through kick-off and then fade", () => {
    expect(nudge(kickOff, 0)).toBeCloseTo(nudge(before, 0))
    expect(nudge(during, 45)).toBeCloseTo(nudge(before, 0) / 2)
  })
})
