import { describe, expect, it } from "vitest"
import { buildRoundFacts } from "@/lib/round-facts"
import type { Meeting } from "@/lib/matchup-data"

const meeting = (n: number, correctA: number, correctB: number): Meeting => ({
  roundId: `r${n}`,
  roundName: `Тур ${n}`,
  seasonId: "s",
  seasonName: "2026/2027",
  date: new Date(2026, 9, n),
  a: "danya",
  b: "german",
  correctA,
  correctB,
})

function pairFacts(meetings: Meeting[]) {
  return buildRoundFacts({
    contestantIds: ["danya", "german"],
    pairings: [["danya", "german"]],
    nameOf: (id) => id,
    allBets: [],
    allMeetings: meetings,
    roundId: "current",
  }).filter((f) => f.key === "pairNeverWon" || f.key === "pairNeverWonDraws")
}

describe("head-to-head 'never won' fact", () => {
  it("is not shown for one win and one draw", () => {
    expect(pairFacts([meeting(18, 1, 1), meeting(9, 1, 2)])).toEqual([])
  })

  it("names the draws when there were any", () => {
    const [f] = pairFacts([meeting(18, 1, 1), meeting(9, 1, 2), meeting(3, 0, 2)])
    expect(f.key).toBe("pairNeverWonDraws")
    expect(f.values).toMatchObject({ winner: "german", loser: "danya", count: 3, wins: 2, draws: 1 })
  })

  it("says 'all wins' only when every meeting was won", () => {
    const [f] = pairFacts([meeting(18, 0, 2), meeting(9, 1, 2)])
    expect(f.key).toBe("pairNeverWon")
    expect(f.values).toMatchObject({ winner: "german", count: 2 })
  })
})
