import { describe, expect, it } from "vitest"
import {
  blendWithMeetings,
  compareDistributions,
  computeStreaks,
  pickProbability,
  poissonBinomial,
  shrink,
  skillRate,
  sortChronologically,
  toPercentages,
} from "./matchup-model"

describe("poissonBinomial", () => {
  it("sums to 1 and matches the binomial for equal p", () => {
    const d = poissonBinomial([0.5, 0.5, 0.5])
    expect(d.reduce((s, v) => s + v, 0)).toBeCloseTo(1)
    expect(d[0]).toBeCloseTo(0.125)
    expect(d[1]).toBeCloseTo(0.375)
  })
})

describe("compareDistributions", () => {
  it("is symmetric for identical players", () => {
    const d = poissonBinomial([0.55, 0.55, 0.55])
    const o = compareDistributions(d, d)
    expect(o.win).toBeCloseTo(o.loss)
    expect(o.win + o.draw + o.loss).toBeCloseTo(1)
  })
  it("favours the stronger player", () => {
    const o = compareDistributions(poissonBinomial([0.7, 0.7, 0.7]), poissonBinomial([0.4, 0.4, 0.4]))
    expect(o.win).toBeGreaterThan(o.loss)
  })
  it("is certain once all picks are settled", () => {
    const a = [1, 1, 0].map((p) => p)
    const b = [0, 1, 0]
    expect(compareDistributions(poissonBinomial(a), poissonBinomial(b)).win).toBe(1)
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
