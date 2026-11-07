import assert from "node:assert/strict"
import { describe, it } from "vitest"
import {
  bracketSize,
  buildBracket,
  compareStats,
  computeStats,
  cupStatus,
  drawBracket,
  stagesFor,
  type BetInput,
  type Stats,
} from "./cup"

// Deterministic PRNG (mulberry32)
function seededRng(seed: number) {
  let s = seed >>> 0
  return (max: number) => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    const r = ((t ^ (t >>> 14)) >>> 0) / 4294967296
    return Math.floor(r * max)
  }
}

const st = (userId: string, points: number, coefScore: number, username = userId): Stats => ({
  userId,
  username,
  points,
  coefScore,
})

it("bracketSize", () => {
  const cases: [number, number][] = [[1, 0], [2, 2], [3, 2], [7, 4], [8, 8], [10, 8], [16, 16], [40, 16]]
  for (const [input, expected] of cases) assert.equal(bracketSize(input), expected, `bracketSize(${input})`)
})

it("stagesFor", () => {
  assert.deepEqual(stagesFor(2), ["FINAL"])
  assert.deepEqual(stagesFor(4), ["SEMI_FINAL", "FINAL"])
  assert.deepEqual(stagesFor(8), ["QUARTER_FINAL", "SEMI_FINAL", "FINAL"])
  assert.deepEqual(stagesFor(16), ["ROUND_OF_16", "QUARTER_FINAL", "SEMI_FINAL", "FINAL"])
  assert.deepEqual(stagesFor(6), [])
})

it("compareStats", () => {
  // points beat coef score
  assert.ok(compareStats(st("a", 3, 1), st("b", 2, 100)) < 0)
  // coef score beats username
  assert.ok(compareStats(st("a", 2, 1), st("b", 2, 5)) > 0)
  // usernames break exact ties (code-point order)
  assert.ok(compareStats(st("x", 2, 5, "alice"), st("y", 2, 5, "bob")) < 0)
  assert.ok(compareStats(st("x", 2, 5, "bob"), st("y", 2, 5, "alice")) > 0)
  assert.ok(compareStats(st("x", 2, 5, "Zed"), st("y", 2, 5, "abe")) < 0) // 'Z' < 'a'
})

it("computeStats: per-round product, summed over rounds", () => {
  const bets: BetInput[] = [
    { userId: "u", roundId: "r1", coefficient: 2, isWinner: true },
    { userId: "u", roundId: "r1", coefficient: 1.5, isWinner: true },
    { userId: "u", roundId: "r1", coefficient: 9, isWinner: false },
    { userId: "u", roundId: "r2", coefficient: 1.8, isWinner: true },
    { userId: "u", roundId: "r2", coefficient: 3, isWinner: null },
  ]
  const s = computeStats(bets).get("u")!
  assert.equal(s.points, 3)
  assert.ok(Math.abs(s.coefScore - (3 + 1.8)) < 1e-9)
})

it("drawBracket: pots respected, 9–10 absent", () => {
  const ranked = Array.from({ length: 10 }, (_, i) => st(`p${i + 1}`, 10 - i, 0))
  for (let seed = 1; seed <= 50; seed++) {
    const slots = drawBracket(ranked, 8, seededRng(seed))
    assert.equal(slots.length, 8)
    assert.deepEqual(slots.map((s) => s.position).sort((a, b) => a - b), [0, 1, 2, 3, 4, 5, 6, 7])
    assert.equal(new Set(slots.map((s) => s.userId)).size, 8)
    for (let t = 0; t < 4; t++) {
      const pair = slots.filter((s) => s.position >> 1 === t).map((s) => s.seed)
      assert.equal(pair.filter((p) => p <= 4).length, 1, `tie ${t} has one seeded`)
      assert.equal(pair.filter((p) => p >= 5 && p <= 8).length, 1, `tie ${t} has one unseeded`)
    }
    assert.ok(!slots.some((s) => s.userId === "p9" || s.userId === "p10"))
  }
  // n = 2: places 1 and 2 straight to the final
  assert.deepEqual(drawBracket(ranked, 2, seededRng(1)), [
    { position: 0, userId: "p1", seed: 1 },
    { position: 1, userId: "p2", seed: 2 },
  ])
})

// Bracket of 4: SF0 = alice vs bob, SF1 = carol vs dave
const usernames = new Map([
  ["alice", "alice"],
  ["bob", "bob"],
  ["carol", "carol"],
  ["dave", "dave"],
])
const slots4 = ["alice", "bob", "carol", "dave"].map((userId, position) => ({ position, userId }))
const win = (userId: string, roundId: string, coefficient = 2): BetInput => ({ userId, roundId, coefficient, isWinner: true })

it("buildBracket: winners advance to slot s>>1", () => {
  const b = buildBracket({
    slots: slots4,
    rounds: [
      { id: "sf", cupStage: "SEMI_FINAL", status: "RESULTS" },
      { id: "f", cupStage: "FINAL", status: "RESULTS" },
    ],
    bets: [win("bob", "sf"), win("carol", "sf"), win("carol", "f"), win("bob", "f"), win("bob", "f")],
    overrides: [],
    usernames,
  })
  assert.equal(b.stages.length, 2)
  assert.equal(b.stages[0].ties[0].winnerId, "bob")
  assert.equal(b.stages[0].ties[1].winnerId, "carol")
  assert.equal(b.stages[1].ties[0].a, "bob")
  assert.equal(b.stages[1].ties[0].b, "carol")
  assert.equal(b.winnerId, "bob")
  assert.equal(cupStatus("bob", new Set(usernames.keys()), b), "WINNER")
  assert.equal(cupStatus("carol", new Set(usernames.keys()), b), "OUT")
  assert.equal(cupStatus("alice", new Set(usernames.keys()), b), "OUT")
})

it("buildBracket: unsettled round gives winner null", () => {
  const b = buildBracket({
    slots: slots4,
    rounds: [{ id: "sf", cupStage: "SEMI_FINAL", status: "BETTING" }],
    bets: [win("bob", "sf")],
    overrides: [],
    usernames,
  })
  assert.equal(b.stages[0].ties[0].winnerId, null)
  assert.equal(b.stages[0].ties[0].bStats?.points, 1)
  assert.equal(b.stages[1].ties[0].a, null)
  assert.equal(b.winnerId, null)
  assert.equal(cupStatus("alice", new Set(usernames.keys()), b), "ACTIVE")
})

it("buildBracket: override beats computed result", () => {
  const b = buildBracket({
    slots: slots4,
    rounds: [{ id: "sf", cupStage: "SEMI_FINAL", status: "RESULTS" }],
    bets: [win("bob", "sf")],
    overrides: [{ stage: "SEMI_FINAL", slot: 0, winnerId: "alice" }],
    usernames,
  })
  assert.equal(b.stages[0].ties[0].winnerId, "alice")
  assert.equal(b.stages[0].ties[0].overridden, true)
  assert.equal(b.stages[1].ties[0].a, "alice")
})

it("buildBracket: missing bet counts as lost", () => {
  // carol has one win at a low coefficient; dave has no Bet rows at all → 0 points.
  const b = buildBracket({
    slots: slots4,
    rounds: [{ id: "sf", cupStage: "SEMI_FINAL", status: "RESULTS" }],
    bets: [win("carol", "sf", 1.4)],
    overrides: [],
    usernames,
  })
  assert.equal(b.stages[0].ties[1].bStats?.points, 0)
  assert.equal(b.stages[0].ties[1].winnerId, "carol")
})

it("buildBracket: 0–0 tie goes to alphabetically first username", () => {
  const b = buildBracket({
    slots: [
      { position: 0, userId: "u2" },
      { position: 1, userId: "u1" },
    ],
    rounds: [{ id: "f", cupStage: "FINAL", status: "RESULTS" }],
    bets: [{ userId: "u1", roundId: "f", coefficient: 3, isWinner: false }],
    overrides: [],
    usernames: new Map([
      ["u2", "anna"],
      ["u1", "zoe"],
    ]),
  })
  assert.equal(b.winnerId, "u2")
})
