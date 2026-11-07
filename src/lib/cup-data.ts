import { db } from "@/lib/db"
import {
  bracketSize,
  buildBracket,
  compareStats,
  computeStats,
  cupStatus,
  type Bracket,
  type CupStatus,
  type Stats,
} from "@/lib/cup"

export type CupUser = { id: string; username: string; displayName: string; logoUrl: string | null }

export type CupData = {
  qualification: { rows: Stats[]; cutAt: number; complete: boolean; roundCount: number }
  drawn: boolean
  bracket: Bracket | null
  status: Map<string, CupStatus>
  seeds: Map<string, number>
  users: Map<string, CupUser>
  knockoutRounds: { id: string; cupStage: string | null; status: string }[]
}

export async function loadCup(seasonId: string | null): Promise<CupData> {
  const [contestants, qualRounds, knockoutRounds, slots, overrides] = await Promise.all([
    db.seasonContestant.findMany({
      where: { seasonId },
      select: { user: { select: { id: true, username: true, nickname: true, logoUrl: true } } },
    }),
    db.round.findMany({
      where: { seasonId, competition: "CUP", cupStage: "QUALIFICATION" },
      select: { id: true, status: true },
    }),
    db.round.findMany({
      where: { seasonId, competition: "CUP", cupStage: { not: "QUALIFICATION" } },
      select: { id: true, cupStage: true, status: true },
      orderBy: { createdAt: "asc" },
    }),
    db.cupBracketSlot.findMany({
      where: { seasonId },
      orderBy: { position: "asc" },
      include: { user: { select: { id: true, username: true, nickname: true, logoUrl: true } } },
    }),
    db.cupTieOverride.findMany({ where: { seasonId } }),
  ])

  const users = new Map<string, CupUser>()
  for (const u of [...contestants.map((c) => c.user), ...slots.map((s) => s.user)]) {
    users.set(u.id, { id: u.id, username: u.username, displayName: u.nickname ?? u.username, logoUrl: u.logoUrl })
  }
  const usernames = new Map([...users.values()].map((u) => [u.id, u.username]))

  const [qualBets, knockoutBets] = await Promise.all([
    qualRounds.length
      ? db.bet.findMany({
          where: { roundId: { in: qualRounds.map((r) => r.id) } },
          select: { userId: true, roundId: true, coefficient: true, isWinner: true },
        })
      : Promise.resolve([]),
    knockoutRounds.length && slots.length
      ? db.bet.findMany({
          where: { roundId: { in: knockoutRounds.map((r) => r.id) } },
          select: { userId: true, roundId: true, coefficient: true, isWinner: true },
        })
      : Promise.resolve([]),
  ])

  const qualStats = computeStats(qualBets)
  const rows: Stats[] = contestants
    .map(({ user }) => ({
      userId: user.id,
      username: user.username,
      ...(qualStats.get(user.id) ?? { points: 0, coefScore: 0 }),
    }))
    .sort(compareStats)

  const drawn = slots.length > 0
  const bracket = drawn
    ? buildBracket({ slots, rounds: knockoutRounds, bets: knockoutBets, overrides, usernames })
    : null

  const qualifiedIds = drawn ? new Set(slots.map((s) => s.userId)) : null
  const status = new Map<string, CupStatus>()
  for (const id of users.keys()) status.set(id, cupStatus(id, qualifiedIds, bracket))

  return {
    qualification: {
      rows,
      cutAt: bracketSize(contestants.length),
      complete: qualRounds.length > 0 && qualRounds.every((r) => r.status === "RESULTS"),
      roundCount: qualRounds.length,
    },
    drawn,
    bracket,
    status,
    seeds: new Map(slots.map((s) => [s.userId, s.seed])),
    users,
    knockoutRounds,
  }
}

/** Serializable view of the Cup for UI components. */
export type CupView = {
  qualification: CupData["qualification"]
  drawn: boolean
  bracket: Bracket | null
  status: Record<string, CupStatus>
  seeds: Record<string, number>
  users: Record<string, CupUser>
}

export function toCupView(data: CupData): CupView {
  return {
    qualification: data.qualification,
    drawn: data.drawn,
    bracket: data.bracket,
    status: Object.fromEntries(data.status),
    seeds: Object.fromEntries(data.seeds),
    users: Object.fromEntries(data.users),
  }
}
