import { cache } from "react"
import { db } from "@/lib/db"
import { getPairingsForRound } from "@/lib/h2h-schedule"
import { countCorrectByUser } from "@/lib/h2h-scoring"
import { excludeTestRoundsWhere } from "@/lib/test-round-filter"
import { computeStreaks, sortChronologically } from "@/lib/matchup-model"

// ---- H2H meetings ----------------------------------------------------------------------

export interface Meeting {
  roundId: string
  roundName: string
  seasonId: string
  seasonName: string
  date: Date
  a: string
  b: string
  correctA: number
  correctB: number
}

export type FormResult = "W" | "D" | "L"

export interface PlayerMeeting {
  roundId: string
  roundName: string
  seasonId: string
  seasonName: string
  date: Date
  opponentId: string
  mine: number
  theirs: number
  result: FormResult
}

// Every finished head-to-head pairing across all non-test H2H seasons, newest first.
export const getAllMeetings = cache(async (): Promise<Meeting[]> => {
  const seasons = await db.season.findMany({
    where: {
      format: "H2H",
      NOT: { OR: [{ name: { contains: "test", mode: "insensitive" } }, { name: { contains: "тест", mode: "insensitive" } }] },
    },
    select: { id: true, name: true, contestants: { orderBy: { drawPosition: "asc" }, select: { userId: true } } },
  })
  if (seasons.length === 0) return []

  const rounds = await db.round.findMany({
    where: {
      seasonId: { in: seasons.map((s) => s.id) },
      sequenceNumber: { not: null },
      status: "RESULTS",
      ...excludeTestRoundsWhere,
    },
    select: {
      id: true,
      name: true,
      seasonId: true,
      sequenceNumber: true,
      createdAt: true,
      matches: {
        where: { isEligible: true },
        select: { startTime: true, bets: { select: { userId: true, isWinner: true } } },
      },
    },
  })

  const seasonById = new Map(seasons.map((s) => [s.id, s]))
  const meetings: Meeting[] = []
  for (const round of rounds) {
    const season = seasonById.get(round.seasonId!)
    const drawOrder = season?.contestants.map((c) => c.userId) ?? []
    if (!season || drawOrder.length < 2 || drawOrder.length % 2 !== 0) continue
    const correct = countCorrectByUser(round.matches.flatMap((m) => m.bets))
    const date = round.matches.reduce((d, m) => (m.startTime > d ? m.startTime : d), round.createdAt)
    for (const [a, b] of getPairingsForRound(drawOrder, round.sequenceNumber!)) {
      meetings.push({
        roundId: round.id,
        roundName: round.name,
        seasonId: season.id,
        seasonName: season.name,
        date,
        a,
        b,
        correctA: correct.get(a) ?? 0,
        correctB: correct.get(b) ?? 0,
      })
    }
  }
  return meetings.sort((x, y) => y.date.getTime() - x.date.getTime())
})

export function meetingsFor(all: Meeting[], userId: string, opts: { seasonId?: string; opponentId?: string } = {}): PlayerMeeting[] {
  const out: PlayerMeeting[] = []
  for (const m of all) {
    if (m.a !== userId && m.b !== userId) continue
    if (opts.seasonId && m.seasonId !== opts.seasonId) continue
    const isA = m.a === userId
    const opponentId = isA ? m.b : m.a
    if (opts.opponentId && opponentId !== opts.opponentId) continue
    const mine = isA ? m.correctA : m.correctB
    const theirs = isA ? m.correctB : m.correctA
    out.push({
      roundId: m.roundId,
      roundName: m.roundName,
      seasonId: m.seasonId,
      seasonName: m.seasonName,
      date: m.date,
      opponentId,
      mine,
      theirs,
      result: mine > theirs ? "W" : mine < theirs ? "L" : "D",
    })
  }
  return out
}

export function tally(ms: { result: FormResult }[]) {
  return {
    wins: ms.filter((m) => m.result === "W").length,
    draws: ms.filter((m) => m.result === "D").length,
    losses: ms.filter((m) => m.result === "L").length,
  }
}

// ---- individual bets ---------------------------------------------------------------------

export interface HistoryBet {
  userId: string
  matchId: string
  startTime: Date
  isWinner: boolean | null
  /** Decimal odds; 1 for bets imported from before odds were recorded. */
  coefficient: number
  homeTeam: string
  awayTeam: string
  seasonId: string | null
  seasonName: string | null
}

// All settled, non-test bets for everyone, in stable chronological order.
export const getAllSettledBets = cache(async (): Promise<HistoryBet[]> => {
  const rows = await db.bet.findMany({
    where: { isWinner: { not: null }, round: excludeTestRoundsWhere },
    select: {
      userId: true,
      matchId: true,
      isWinner: true,
      coefficient: true,
      match: { select: { startTime: true, homeTeam: true, awayTeam: true } },
      round: { select: { seasonId: true, season: { select: { name: true } } } },
    },
  })
  return sortChronologically(
    rows.map((r) => ({
      userId: r.userId,
      matchId: r.matchId,
      startTime: r.match.startTime,
      isWinner: r.isWinner,
      coefficient: r.coefficient,
      homeTeam: r.match.homeTeam,
      awayTeam: r.match.awayTeam,
      seasonId: r.round.seasonId,
      seasonName: r.round.season?.name ?? null,
    }))
  )
})

export function record(bets: { isWinner: boolean | null }[]) {
  const settled = bets.filter((b) => b.isWinner !== null)
  return { wins: settled.filter((b) => b.isWinner).length, settled: settled.length }
}

/** Club names vary between data sources ("Man Utd" / "Manchester United"); compare loosely. */
export function normalizeTeam(name: string): string {
  return name
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\b(fc|cf|afc|sc|ac|ssc|as|club)\b/g, "")
    .replace(/[^a-z0-9а-яё]+/g, " ")
    .trim()
}

export function teamRecord(bets: HistoryBet[], team: string) {
  const key = normalizeTeam(team)
  return record(bets.filter((b) => normalizeTeam(b.homeTeam) === key || normalizeTeam(b.awayTeam) === key))
}

// ---- streak records ----------------------------------------------------------------------

export interface StreakRecord {
  userId: string
  length: number
  seasonName: string | null
}

/** Longest winning run per user (season label = where the run ended) and each user's current run. */
export function streakSummary(all: HistoryBet[]) {
  const byUser = new Map<string, HistoryBet[]>()
  for (const b of all) {
    const list = byUser.get(b.userId) ?? []
    list.push(b)
    byUser.set(b.userId, list)
  }
  const best = new Map<string, StreakRecord>()
  const current = new Map<string, number>()
  for (const [userId, bets] of byUser) {
    let run = 0
    let top: StreakRecord = { userId, length: 0, seasonName: null }
    for (const b of bets) {
      run = b.isWinner ? run + 1 : 0
      if (run > top.length) top = { userId, length: run, seasonName: b.seasonName }
    }
    best.set(userId, top)
    current.set(userId, computeStreaks(bets).current)
  }
  return { best, current }
}
