// Cup tournament — pure functions (no DB access).
// See specs/cup-tournament-implementation.md.
//
// NOTE: client components must only `import type` from this file
// (it pulls in node:crypto for the draw).

import { randomInt } from "crypto"

export type CupStage = "QUALIFICATION" | "ROUND_OF_16" | "QUARTER_FINAL" | "SEMI_FINAL" | "FINAL"
export type KnockoutStage = Exclude<CupStage, "QUALIFICATION">
export type Competition = "LEAGUE" | "CUP"
export type CupStatus = "ACTIVE" | "OUT" | "WINNER"

export const KNOCKOUT_STAGES: KnockoutStage[] = ["ROUND_OF_16", "QUARTER_FINAL", "SEMI_FINAL", "FINAL"]
export const CUP_STAGES: CupStage[] = ["QUALIFICATION", ...KNOCKOUT_STAGES]
export const MAX_BRACKET = 16

export type Stats = { userId: string; username: string; points: number; coefScore: number }

export type BetInput = {
  userId: string
  roundId: string
  coefficient: number
  isWinner: boolean | null
}

// ─── Scoring ────────────────────────────────────────────────────────────────

/**
 * points = number of winning bets.
 * coefScore = Σ over rounds of (Π of that round's winning coefficients).
 * Only users with at least one winning bet appear in the result.
 */
export function computeStats(bets: BetInput[]): Map<string, { points: number; coefScore: number }> {
  // userId → roundId → product of winning coefficients
  const byUser = new Map<string, Map<string, number>>()
  const points = new Map<string, number>()
  for (const b of bets) {
    if (b.isWinner !== true) continue
    const byRound = byUser.get(b.userId) ?? new Map<string, number>()
    byRound.set(b.roundId, (byRound.get(b.roundId) ?? 1) * b.coefficient)
    byUser.set(b.userId, byRound)
    points.set(b.userId, (points.get(b.userId) ?? 0) + 1)
  }
  const result = new Map<string, { points: number; coefScore: number }>()
  for (const [userId, byRound] of byUser) {
    let coefScore = 0
    for (const p of byRound.values()) coefScore += p
    result.set(userId, { points: points.get(userId) ?? 0, coefScore })
  }
  return result
}

/** FR-2.4: points desc → coefScore desc → username asc (code-point order). */
export function compareStats(a: Stats, b: Stats): number {
  if (a.points !== b.points) return b.points - a.points
  if (a.coefScore !== b.coefScore) return b.coefScore - a.coefScore
  return a.username < b.username ? -1 : a.username > b.username ? 1 : 0
}

// ─── Bracket shape ──────────────────────────────────────────────────────────

/** Largest power of 2 ≤ count, capped at 16; 0 if < 2. */
export function bracketSize(contestantCount: number): number {
  if (contestantCount < 2) return 0
  let n = 2
  while (n * 2 <= contestantCount && n * 2 <= MAX_BRACKET) n *= 2
  return n
}

/** Knockout stages for a bracket of size n, e.g. 8 → [QUARTER_FINAL, SEMI_FINAL, FINAL]. */
export function stagesFor(n: number): KnockoutStage[] {
  const count = n >= 2 ? Math.round(Math.log2(n)) : 0
  if (count < 1 || count > KNOCKOUT_STAGES.length || 2 ** count !== n) return []
  return KNOCKOUT_STAGES.slice(KNOCKOUT_STAGES.length - count)
}

export function firstStage(n: number): KnockoutStage | null {
  return stagesFor(n)[0] ?? null
}

// ─── Draw (FR-4) ────────────────────────────────────────────────────────────

export type Rng = (max: number) => number // integer in [0, max)

export const cryptoRandomInt: Rng = (max) => randomInt(max)

function shuffle<T>(arr: T[], rng: Rng): T[] {
  const a = [...arr]
  for (let i = a.length - 1; i > 0; i--) {
    const j = rng(i + 1)
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

/**
 * Pot 1 = places 1..n/2, pot 2 = places n/2+1..n. Both pots are shuffled
 * (Fisher–Yates), so pairing and tie order are random.
 * Tie i = (pot1[i], pot2[i]) → positions 2i, 2i+1.
 */
export function drawBracket(
  ranked: Stats[],
  n: number,
  rng: Rng = cryptoRandomInt
): { position: number; userId: string; seed: number }[] {
  if (n < 2 || ranked.length < n) throw new Error(`Cannot draw bracket of ${n} from ${ranked.length} contestants`)
  const seeded = ranked.slice(0, n).map((s, i) => ({ userId: s.userId, seed: i + 1 }))
  if (n === 2) return seeded.map((s, i) => ({ position: i, ...s }))
  const pot1 = shuffle(seeded.slice(0, n / 2), rng)
  const pot2 = shuffle(seeded.slice(n / 2), rng)
  const result: { position: number; userId: string; seed: number }[] = []
  for (let i = 0; i < n / 2; i++) {
    result.push({ position: 2 * i, ...pot1[i] })
    result.push({ position: 2 * i + 1, ...pot2[i] })
  }
  return result
}

// ─── Bracket computation ────────────────────────────────────────────────────

export type Tie = {
  stage: KnockoutStage
  slot: number
  a: string | null
  b: string | null
  aStats?: Stats
  bStats?: Stats
  winnerId: string | null
  overridden: boolean
  roundId: string | null
  roundStatus: string | null
}

export type Bracket = {
  stages: { stage: KnockoutStage; ties: Tie[] }[]
  winnerId: string | null
}

export type BracketInput = {
  slots: { position: number; userId: string }[]
  rounds: { id: string; cupStage: string | null; status: string }[]
  bets: BetInput[]
  overrides: { stage: string; slot: number; winnerId: string }[]
  usernames: Map<string, string>
}

export function buildBracket(input: BracketInput): Bracket {
  const { slots, rounds, bets, overrides, usernames } = input
  const n = slots.length
  const stageList = stagesFor(n)
  if (stageList.length === 0) return { stages: [], winnerId: null }

  const byPosition = new Map(slots.map((s) => [s.position, s.userId]))
  const overrideMap = new Map(overrides.map((o) => [`${o.stage}:${o.slot}`, o.winnerId]))

  const stages: Bracket["stages"] = []
  let prevWinners: (string | null)[] = []

  stageList.forEach((stage, k) => {
    const round = rounds.find((r) => r.cupStage === stage) ?? null
    const stats = round ? computeStats(bets.filter((b) => b.roundId === round.id)) : null
    const statsFor = (userId: string | null): Stats | undefined => {
      if (!userId || !stats) return undefined
      const s = stats.get(userId) ?? { points: 0, coefScore: 0 }
      return { userId, username: usernames.get(userId) ?? userId, ...s }
    }

    const tieCount = n / 2 ** (k + 1)
    const ties: Tie[] = []
    for (let s = 0; s < tieCount; s++) {
      const a = k === 0 ? byPosition.get(2 * s) ?? null : prevWinners[2 * s] ?? null
      const b = k === 0 ? byPosition.get(2 * s + 1) ?? null : prevWinners[2 * s + 1] ?? null
      const aStats = statsFor(a)
      const bStats = statsFor(b)

      const override = overrideMap.get(`${stage}:${s}`)
      const overrideValid = override != null && (override === a || override === b)

      let winnerId: string | null = null
      if (overrideValid) {
        winnerId = override
      } else if (round?.status === "RESULTS" && aStats && bStats) {
        winnerId = compareStats(aStats, bStats) <= 0 ? aStats.userId : bStats.userId
      }

      ties.push({
        stage,
        slot: s,
        a,
        b,
        aStats,
        bStats,
        winnerId,
        overridden: overrideValid,
        roundId: round?.id ?? null,
        roundStatus: round?.status ?? null,
      })
    }
    stages.push({ stage, ties })
    prevWinners = ties.map((t) => t.winnerId)
  })

  const final = stages[stages.length - 1].ties[0]
  return { stages, winnerId: final.winnerId }
}

/**
 * Before the draw (qualifiedIds = null) nobody is OUT.
 * After the draw: not in bracket → OUT; lost a decided tie → OUT; won the final → WINNER.
 */
export function cupStatus(userId: string, qualifiedIds: Set<string> | null, bracket: Bracket | null): CupStatus {
  if (!qualifiedIds || !bracket) return "ACTIVE"
  if (bracket.winnerId === userId) return "WINNER"
  if (!qualifiedIds.has(userId)) return "OUT"
  for (const { ties } of bracket.stages) {
    for (const t of ties) {
      if ((t.a === userId || t.b === userId) && t.winnerId && t.winnerId !== userId) return "OUT"
    }
  }
  return "ACTIVE"
}

// ─── Labels (English, for Telegram) ─────────────────────────────────────────

export const STAGE_LABEL_EN: Record<CupStage, string> = {
  QUALIFICATION: "Qualification",
  ROUND_OF_16: "Round of 16",
  QUARTER_FINAL: "Quarter-final",
  SEMI_FINAL: "Semi-final",
  FINAL: "Final",
}

export function isKnockoutRound(round: { competition: string; cupStage: string | null }): boolean {
  return round.competition === "CUP" && round.cupStage != null && round.cupStage !== "QUALIFICATION"
}
