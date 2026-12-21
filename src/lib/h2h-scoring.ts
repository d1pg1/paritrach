import { db } from "@/lib/db"
import { getPairingsForRound } from "@/lib/h2h-schedule"
import { excludeTestRoundsWhere } from "@/lib/test-round-filter"

// Scoring rule for a pairing (A vs B) over a round's eligible matches: whoever has
// more correct picks gets 3 points and the loser gets 0; a tie (including 0-0) gives
// both sides 1 point. A missing bet counts as incorrect, same as a wrong guess.
export function scorePairing(correctA: number, correctB: number): [number, number] {
  if (correctA > correctB) return [3, 0]
  if (correctA < correctB) return [0, 3]
  return [1, 1]
}

export function countCorrectByUser(bets: { userId: string; isWinner: boolean | null }[]): Map<string, number> {
  const counts = new Map<string, number>()
  for (const bet of bets) {
    if (bet.isWinner !== true) continue
    counts.set(bet.userId, (counts.get(bet.userId) ?? 0) + 1)
  }
  return counts
}

export interface RoundPairingScore {
  opponentId: string
  yourCorrect: number
  theirCorrect: number
  points: number
}

export function scoreRoundPairings(
  pairings: [string, string][],
  correctByUser: Map<string, number>
): Map<string, RoundPairingScore> {
  const result = new Map<string, RoundPairingScore>()
  for (const [a, b] of pairings) {
    const correctA = correctByUser.get(a) ?? 0
    const correctB = correctByUser.get(b) ?? 0
    const [pointsA, pointsB] = scorePairing(correctA, correctB)
    result.set(a, { opponentId: b, yourCorrect: correctA, theirCorrect: correctB, points: pointsA })
    result.set(b, { opponentId: a, yourCorrect: correctB, theirCorrect: correctA, points: pointsB })
  }
  return result
}

export async function computeH2HStandings(
  seasonId: string,
  /** Leave out the most recent finished round — the table "before last round", for movement arrows. */
  options: { excludeLatest?: boolean } = {}
): Promise<Map<string, { points: number; coefSum: number }>> {
  const season = await db.season.findUnique({
    where: { id: seasonId },
    select: { contestants: { orderBy: { drawPosition: "asc" }, select: { userId: true } } },
  })
  const standings = new Map<string, { points: number; coefSum: number }>()
  if (!season) return standings

  const drawOrder = season.contestants.map((c) => c.userId)
  for (const userId of drawOrder) standings.set(userId, { points: 0, coefSum: 0 })
  if (drawOrder.length < 2) return standings

  const rounds = await db.round.findMany({
    where: { seasonId, sequenceNumber: { not: null }, status: "RESULTS" },
    select: {
      sequenceNumber: true,
      bets: {
        select: { userId: true, isWinner: true, coefficient: true, match: { select: { isEligible: true } } },
      },
    },
    orderBy: { sequenceNumber: "asc" },
  })

  if (options.excludeLatest) rounds.pop()

  for (const round of rounds) {
    const eligibleBets = round.bets.filter((b) => b.match.isEligible)
    const correctByUser = countCorrectByUser(eligibleBets)
    const pairings = getPairingsForRound(drawOrder, round.sequenceNumber!)
    const scored = scoreRoundPairings(pairings, correctByUser)
    for (const [userId, { points }] of scored) {
      const entry = standings.get(userId) ?? { points: 0, coefSum: 0 }
      entry.points += points
      standings.set(userId, entry)
    }

    // coefSum: sum of per-round products of winning bet coefficients — same rule as
    // the SOLO scoreboard, independent of head-to-head result.
    const coefsByUser = new Map<string, number[]>()
    for (const bet of round.bets) {
      if (bet.isWinner !== true) continue
      const coefs = coefsByUser.get(bet.userId) ?? []
      coefs.push(bet.coefficient)
      coefsByUser.set(bet.userId, coefs)
    }
    for (const [userId, coefs] of coefsByUser) {
      const entry = standings.get(userId) ?? { points: 0, coefSum: 0 }
      entry.coefSum += coefs.reduce((acc, c) => acc * c, 1)
      standings.set(userId, entry)
    }
  }

  return standings
}

export interface RoundH2HPairing {
  contestantAId: string
  contestantAName: string
  contestantALogoUrl: string | null
  contestantBId: string
  contestantBName: string
  contestantBLogoUrl: string | null
  correctA: number
  correctB: number
}

export interface RoundH2HSource {
  sequenceNumber: number | null
  season: {
    format: string
    contestants: { userId: string; user: { nickname: string | null; username: string; logoUrl: string | null } }[]
  } | null
}

// Every pairing (with live scorelines) for one round, from data the caller already loaded.
// `contestants` must be in draw order and `bets` limited to the round's eligible matches.
export function buildRoundH2HPairings(
  round: RoundH2HSource,
  bets: { userId: string; isWinner: boolean | null }[]
): RoundH2HPairing[] {
  if (!round.season || round.season.format !== "H2H" || round.sequenceNumber == null) return []

  const contestants = round.season.contestants
  const drawOrder = contestants.map((c) => c.userId)
  if (drawOrder.length < 2) return []

  const pairings = getPairingsForRound(drawOrder, round.sequenceNumber)
  const correctByUser = countCorrectByUser(bets)
  const nameById = new Map(contestants.map((c) => [c.userId, c.user.nickname ?? c.user.username ?? "?"]))
  const logoById = new Map(contestants.map((c) => [c.userId, c.user.logoUrl]))

  return pairings.map(([a, b]) => ({
    contestantAId: a,
    contestantAName: nameById.get(a) ?? "?",
    contestantALogoUrl: logoById.get(a) ?? null,
    contestantBId: b,
    contestantBName: nameById.get(b) ?? "?",
    contestantBLogoUrl: logoById.get(b) ?? null,
    correctA: correctByUser.get(a) ?? 0,
    correctB: correctByUser.get(b) ?? 0,
  }))
}

// Same as buildRoundH2HPairings but loads the round itself — used by the live-scores
// route, which re-polls it so scorelines update the same way match scores do.
export async function getRoundH2HPairings(roundId: string): Promise<RoundH2HPairing[]> {
  const round = await db.round.findUnique({
    where: { id: roundId },
    select: {
      sequenceNumber: true,
      season: {
        select: {
          format: true,
          contestants: {
            orderBy: { drawPosition: "asc" },
            select: { userId: true, user: { select: { nickname: true, username: true, logoUrl: true } } },
          },
        },
      },
      matches: {
        where: { isEligible: true },
        select: { bets: { select: { userId: true, isWinner: true } } },
      },
    },
  })
  if (!round) return []
  return buildRoundH2HPairings(round, round.matches.flatMap((m) => m.bets))
}

export interface RivalRecord {
  opponentId: string
  wins: number
  draws: number
  losses: number
}

// Head-to-head record against every opponent this user has been drawn against, across
// every H2H-format season they've been a contestant in — or, if seasonId is given,
// scoped to just that one season.
export async function computeHeadToHeadRecords(userId: string, seasonId?: string | null): Promise<RivalRecord[]> {
  const memberships = await db.seasonContestant.findMany({
    where: { userId, seasonId: seasonId ? seasonId : { not: null } },
    select: { seasonId: true, season: { select: { format: true } } },
  })
  const h2hSeasonIds = memberships
    .filter((m) => m.season?.format === "H2H")
    .map((m) => m.seasonId!)
  if (h2hSeasonIds.length === 0) return []

  const records = new Map<string, RivalRecord>()

  for (const seasonId of h2hSeasonIds) {
    const season = await db.season.findUnique({
      where: { id: seasonId },
      select: { contestants: { orderBy: { drawPosition: "asc" }, select: { userId: true } } },
    })
    const drawOrder = season?.contestants.map((c) => c.userId) ?? []
    if (drawOrder.length < 2 || !drawOrder.includes(userId)) continue

    const rounds = await db.round.findMany({
      where: { seasonId, sequenceNumber: { not: null }, status: "RESULTS", ...excludeTestRoundsWhere },
      select: {
        sequenceNumber: true,
        bets: { select: { userId: true, isWinner: true, match: { select: { isEligible: true } } } },
      },
      orderBy: { sequenceNumber: "asc" },
    })

    for (const round of rounds) {
      const eligibleBets = round.bets.filter((b) => b.match.isEligible)
      const correctByUser = countCorrectByUser(eligibleBets)
      const pairings = getPairingsForRound(drawOrder, round.sequenceNumber!)
      const mine = pairings.find(([a, b]) => a === userId || b === userId)
      if (!mine) continue
      const opponentId = mine[0] === userId ? mine[1] : mine[0]

      const myCorrect = correctByUser.get(userId) ?? 0
      const oppCorrect = correctByUser.get(opponentId) ?? 0
      const rec = records.get(opponentId) ?? { opponentId, wins: 0, draws: 0, losses: 0 }
      if (myCorrect > oppCorrect) rec.wins++
      else if (myCorrect < oppCorrect) rec.losses++
      else rec.draws++
      records.set(opponentId, rec)
    }
  }

  return [...records.values()].sort(
    (a, b) => b.wins + b.draws + b.losses - (a.wins + a.draws + a.losses)
  )
}
