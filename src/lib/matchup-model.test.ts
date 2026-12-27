import { describe, expect, it } from "vitest"
import {
  blendWithMeetings,
  compareSwings,
  computeStreaks,
  independentSwing,
  pickProbability,
  shrink,
  skillRate,
  sortChronologically,
  toPercentages,
  usualOddsRate,
} from "./matchup-model"

describe("compareSwings", () => {
  const swings = (a: number[], b: number[]) => a.map((p, i) => independentSwing(p, b[i]))

  it("matches the binomial result for independent picks", () => {
    // Two fair picks each: P(level) = (1/4)² + (1/2)² + (1/4)² = 0.375
    const o = compareSwings(swings([0.5, 0.5], [0.5, 0.5]))
    expect(o.draw).toBeCloseTo(0.375)
    expect(o.win).toBeCloseTo(0.3125)
    expect(o.loss).toBeCloseTo(0.3125)
  })
  it("favours the stronger player", () => {
    const o = compareSwings(swings([0.7, 0.7, 0.7], [0.4, 0.4, 0.4]))
    expect(o.win).toBeGreaterThan(o.loss)
    expect(o.win + o.draw + o.loss).toBeCloseTo(1)
  })
  it("is certain once all picks are settled", () => {
    expect(compareSwings(swings([1, 1, 0], [0, 1, 0])).win).toBe(1)
  })
  it("is a draw with no matches", () => {
    expect(compareSwings([])).toEqual({ win: 0, draw: 1, loss: 0 })
  })
})

describe("shrinkage", () => {
  it("keeps tiny samples near the prior", () => {
    expect(shrink(1, 1, 0.5, 8)).toBeCloseTo(0.556, 2)
  })
  it("skillRate stays within sensible bounds", () => {
    const r = skillRate({
      leagueRate: 0.55,
      allTime: { wins: 181, settled: 295 },
      season: { wins: 30, settled: 40 },
      recent: { wins: 15, settled: 15 },
    })
    expect(r).toBeGreaterThan(0.6)
    expect(r).toBeLessThan(0.85)
  })
})

describe("usualOddsRate", () => {
  const league = { count: 1000, impliedSum: 540, wins: 540 }
  it("rates a player who takes short odds higher", () => {
    const safe = usualOddsRate({ count: 60, impliedSum: 60 / 1.45, wins: 40 }, league)!
    const bold = usualOddsRate({ count: 60, impliedSum: 60 / 2.2, wins: 27 }, league)!
    expect(safe).toBeGreaterThan(bold)
  })
  it("falls back to the league for a new player and needs enough data", () => {
    const nobody = { count: 0, impliedSum: 0, wins: 0 }
    expect(usualOddsRate(nobody, league)).toBeCloseTo(0.54)
    expect(usualOddsRate(nobody, nobody)).toBeNull()
  })
})

describe("pickProbability", () => {
  it("uses implied odds once the pick is visible", () => {
    expect(pickProbability({ kind: "visible", coefficient: 1.5 }, 0.5)).toBeGreaterThan(0.6)
    expect(pickProbability({ kind: "missed" }, 0.6)).toBe(0)
  })
})

describe("blendWithMeetings", () => {
  it("moves toward a one-sided history but not all the way", () => {
    const o = blendWithMeetings({ win: 0.4, draw: 0.2, loss: 0.4 }, { wins: 5, draws: 0, losses: 0 })
    expect(o.win).toBeGreaterThan(0.4)
    expect(o.win).toBeLessThan(0.7)
    expect(o.win + o.draw + o.loss).toBeCloseTo(1)
  })
  it("fades with the round and never revives an impossible outcome", () => {
    const m = { wins: 0, draws: 0, losses: 5 }
    const model = { win: 0.4, draw: 0.2, loss: 0.4 }
    expect(blendWithMeetings(model, m, 0.5).loss).toBeLessThan(blendWithMeetings(model, m, 1).loss)
    expect(blendWithMeetings(model, m, 0).loss).toBeCloseTo(0.4)
    expect(blendWithMeetings({ win: 1, draw: 0, loss: 0 }, m)).toEqual({ win: 1, draw: 0, loss: 0 })
  })
})

describe("toPercentages", () => {
  it("adds up to 100", () => {
    const p = toPercentages({ win: 1 / 3, draw: 1 / 3, loss: 1 / 3 })
    expect(p.win + p.draw + p.loss).toBe(100)
  })
})

describe("streaks", () => {
  it("orders simultaneous kick-offs deterministically", () => {
    const t = new Date("2026-12-01T15:00:00Z")
    const bets = [
      { matchId: "a", startTime: t, isWinner: true },
      { matchId: "b", startTime: t, isWinner: false },
    ]
    const sorted = sortChronologically(bets)
    expect(sorted.map((b) => b.matchId)).toEqual(["b", "a"])
    expect(computeStreaks(sorted)).toEqual({ current: 1, best: 1 })
  })
})
