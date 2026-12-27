import { describe, expect, it } from "vitest"
import { DEFAULT_LAMBDAS, estimateClock, fitJoint, fitLambdas, liveBetProbability, rawJointProbability, rawLiveProbability, type LiveState } from "./live-odds"

const game = (o: Partial<LiveState> = {}): LiveState => ({
  homeTeam: "Chelsea",
  awayTeam: "Aston Villa",
  homeScore: 0,
  awayScore: 0,
  minute: 0,
  ...o,
})
const chelsea = { marketType: "h2h", selection: "1", line: null, coefficient: 1.8 }
const villa = { marketType: "h2h", selection: "2", line: null, coefficient: 4.2 }

describe("live bet probability", () => {
  it("matches the bookmaker at kick-off", () => {
    expect(liveBetProbability(chelsea, game(), DEFAULT_LAMBDAS)!).toBeCloseTo(1 / 1.8, 2)
  })

  it("a Villa goal swings it from the Chelsea backer to the Villa backer", () => {
    const s = game({ awayScore: 1, minute: 30, firstGoal: "away" })
    const before = { c: liveBetProbability(chelsea, game({ minute: 30 }), DEFAULT_LAMBDAS)!, v: liveBetProbability(villa, game({ minute: 30 }), DEFAULT_LAMBDAS)! }
    const after = { c: liveBetProbability(chelsea, s, DEFAULT_LAMBDAS)!, v: liveBetProbability(villa, s, DEFAULT_LAMBDAS)! }
    expect(after.c).toBeLessThan(before.c)
    expect(after.v).toBeGreaterThan(before.v)
    expect(after.v).toBeGreaterThan(after.c)
  })

  it("gets more certain as time runs out", () => {
    const early = liveBetProbability(villa, game({ awayScore: 1, minute: 20 }), DEFAULT_LAMBDAS)!
    const late = liveBetProbability(villa, game({ awayScore: 1, minute: 88 }), DEFAULT_LAMBDAS)!
    expect(late).toBeGreaterThan(early)
    expect(late).toBeGreaterThan(0.85)
  })

  it("is decided once a total is already over", () => {
    const over = { marketType: "totals", selection: "Over 2.5", line: 2.5, coefficient: 1.9 }
    expect(rawLiveProbability(over, game({ homeScore: 2, awayScore: 1, minute: 60 }), DEFAULT_LAMBDAS)).toBe(1)
  })

  it("handles combo markets through the real settlement code", () => {
    const combo = { marketType: "combo_dc_total", selection: "1X+Under 2.5", line: 2.5, coefficient: 2.5 }
    const p = rawLiveProbability(combo, game({ homeScore: 1, minute: 80 }), DEFAULT_LAMBDAS)!
    expect(p).toBeGreaterThan(0.7)
  })

  it("returns null for markets it can't model", () => {
    const scorer = { marketType: "player_first_goalscorer", selection: "Palmer", line: null, coefficient: 5 }
    expect(rawLiveProbability(scorer, game({ minute: 10 }), DEFAULT_LAMBDAS)).toBeNull()
  })
})

describe("two bets on the same match", () => {
  const total = (selection: string, line: number) => ({ marketType: "totals", selection, line, coefficient: 1.9 })
  const s = game({ homeScore: 1, minute: 40, firstGoal: "home" })

  it("agrees with the single-bet probabilities", () => {
    const j = rawJointProbability(chelsea, total("Over", 2.5), s, DEFAULT_LAMBDAS)!
    expect(j.both + j.onlyA).toBeCloseTo(rawLiveProbability(chelsea, s, DEFAULT_LAMBDAS)!)
    expect(j.both + j.onlyB).toBeCloseTo(rawLiveProbability(total("Over", 2.5), s, DEFAULT_LAMBDAS)!)
  })

  it("knows which combinations are impossible", () => {
    const opposite = rawJointProbability(total("Over", 2.5), total("Under", 2.5), s, DEFAULT_LAMBDAS)!
    expect(opposite.both).toBe(0)
    expect(opposite.neither).toBe(0)
    expect(rawJointProbability(total("Over", 1.5), total("Over", 2.5), s, DEFAULT_LAMBDAS)!.onlyB).toBe(0)
  })

  it("sends exactly one team through a level knockout tie", () => {
    const q = (selection: string) => ({ marketType: "to_qualify", selection, line: null, coefficient: 1.9 })
    const j = rawJointProbability(q("1"), q("2"), game({ minute: 90, regulationOver: true }), DEFAULT_LAMBDAS)!
    expect(j).toEqual({ both: 0, onlyA: 0.5, onlyB: 0.5, neither: 0 })
  })

  it("fitJoint hits both target chances", () => {
    const j = fitJoint({ both: 0.3, onlyA: 0.2, onlyB: 0.1, neither: 0.4 }, 0.6, 0.35)
    expect(j.both + j.onlyA).toBeCloseTo(0.6)
    expect(j.both + j.onlyB).toBeCloseTo(0.35)
  })

  it("fitJoint meets halfway when opposite bets are priced above 100%", () => {
    const j = fitJoint({ both: 0, onlyA: 0.5, onlyB: 0.5, neither: 0 }, 0.6, 0.5)
    expect(j.both + j.neither).toBe(0)
    expect(j.onlyA).toBeCloseTo(0.55)
  })
})

describe("match events", () => {
  const p = (bet: typeof chelsea, o: Partial<LiveState>) => liveBetProbability(bet, game({ minute: 50, ...o }), DEFAULT_LAMBDAS)!
  it("a red card hurts the side that got it and helps the other", () => {
    expect(p(chelsea, { homeReds: 1 })).toBeLessThan(p(chelsea, {}))
    expect(p(villa, { homeReds: 1 })).toBeGreaterThan(p(villa, {}))
    expect(p(chelsea, { awayReds: 1 })).toBeGreaterThan(p(chelsea, {}))
  })
  it("a trailing team scores more than a leading one", () => {
    const even = { home: 1.3, away: 1.3 }
    const next = (selection: string) =>
      rawLiveProbability({ marketType: "team_totals", selection, line: selection.includes("Chelsea") ? 1.5 : 0.5, coefficient: 2 }, game({ homeScore: 1, minute: 60, firstGoal: "home" }), even)!
    expect(next("Aston Villa Over")).toBeGreaterThan(next("Chelsea Over"))
  })
  it("gives half-time and full-time bets one consistent set of scores", () => {
    const ht = { marketType: "h2h_h1", selection: "1", line: null, coefficient: 2.4 }
    const s = game({ minute: 20 })
    const j = rawJointProbability(ht, chelsea, s, DEFAULT_LAMBDAS)!
    expect(j.both + j.onlyB).toBeCloseTo(rawLiveProbability(chelsea, s, DEFAULT_LAMBDAS)!, 3)
    expect(j.both + j.onlyA + j.onlyB + j.neither).toBeCloseTo(1)
  })
})

describe("fitLambdas", () => {
  it("makes the favourite score more", () => {
    const l = fitLambdas({
      h2h: { outcomes: [{ name: "1", price: 1.9 }, { name: "X", price: 3.6 }, { name: "2", price: 3.9 }] },
      totals: { outcomes: [{ name: "Over", point: 2.5, price: 1.7 }, { name: "Under", point: 2.5, price: 2.1 }] },
    })
    expect(l.home).toBeGreaterThan(l.away)
    expect(l.home + l.away).toBeGreaterThan(2.3)
  })
  it("falls back without odds", () => {
    expect(fitLambdas(null)).toEqual(DEFAULT_LAMBDAS)
  })
})

describe("stoppage time", () => {
  const over = { marketType: "totals", selection: "Over", line: 0.5, coefficient: 1.9 }
  const at = (o: Partial<LiveState>) => liveBetProbability(over, game({ minute: 90, ...o }), DEFAULT_LAMBDAS)!
  it("a goal can still come until the match is over", () => {
    expect(at({ stoppage: 1 })).toBeGreaterThan(0.05)
    expect(at({ stoppage: 1 })).toBeGreaterThan(at({ stoppage: 4 }))
    expect(at({ stoppage: 12 })).toBeGreaterThan(0)
    expect(at({ regulationOver: true })).toBe(0)
    expect(at({ finished: true })).toBe(0)
  })
  it("keeps half-time bets open in first-half stoppage time", () => {
    const draw = { marketType: "h2h_h1", selection: "X", line: null, coefficient: 2.1 }
    expect(rawLiveProbability(draw, game({ minute: 45, stoppage: 1 }), DEFAULT_LAMBDAS)).toBeLessThan(1)
    expect(rawLiveProbability(draw, game({ minute: 45 }), DEFAULT_LAMBDAS)).toBe(1)
  })
})

describe("estimateClock", () => {
  const start = new Date("2026-12-20T18:45:00Z")
  const after = (min: number) => estimateClock(start, new Date(start.getTime() + min * 60000))
  const espn = (status: string, clock: string | null) => estimateClock(start, start, status, clock)
  it("uses the ESPN clock when present", () => {
    expect(espn("STATUS_SECOND_HALF", "67'").minute).toBe(67)
    expect(espn("STATUS_HALFTIME", null)).toMatchObject({ minute: 45, stoppage: null })
  })
  it("reads stoppage time in both halves", () => {
    expect(espn("STATUS_FIRST_HALF", "45'+2'")).toMatchObject({ minute: 45, stoppage: 2, regulationOver: false })
    expect(espn("STATUS_SECOND_HALF", "90'+4'")).toMatchObject({ minute: 90, stoppage: 4, regulationOver: false })
  })
  it("treats extra time as the end of regulation", () => {
    expect(espn("STATUS_OVERTIME", "105'").regulationOver).toBe(true)
    expect(espn("STATUS_IN_PROGRESS", "105'").regulationOver).toBe(true)
  })
  it("estimates from kick-off otherwise", () => {
    expect(after(30).minute).toBe(30)
    expect(after(80).minute).toBe(63)
    expect(after(110)).toMatchObject({ minute: 90, stoppage: 3, regulationOver: false })
  })
})
