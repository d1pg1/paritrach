import { auth } from "@/lib/auth"
import { db } from "@/lib/db"
import { getTranslations } from "next-intl/server"
import { notFound } from "next/navigation"
import { after } from "next/server"
import { LiveScorePoller } from "./LiveScorePoller"
import { settleRound } from "@/lib/settle-round"
import { getTeamLogoMap } from "@/lib/team-logo-resolver"
import { buildRoundH2HPairings, computeH2HStandings } from "@/lib/h2h-scoring"
import { isKnockoutRound } from "@/lib/cup"
import { loadCup, toCupView } from "@/lib/cup-data"
import { CompetitionBadge } from "@/components/cup/CompetitionBadge"
import { KnockoutTieBlock } from "./KnockoutTieBlock"
import { getAllMeetings, getAllSettledBets } from "@/lib/matchup-data"
import { computeRoundChances } from "@/lib/round-chances"
import { getPlayerColors } from "@/lib/player-colors-server"
import { buildRoundFacts } from "@/lib/round-facts"
import { pairKey, type PairChances } from "@/lib/pair-key"

interface MatchRow {
  id: string
  homeTeam: string
  awayTeam: string
  startTime: Date
  homeScore: number | null
  awayScore: number | null
  status: string
  isEligible: boolean
  competition: string | null
  oddsSnapshot: { oddsData: unknown } | null
  bets: {
    id: string
    userId: string
    marketType: string
    selection: string
    line: number | null
    coefficient: number
    isWinner: boolean | null
    user: { username: string; nickname: string | null; logoUrl: string | null }
  }[]
}

interface RedactedBet {
  id: string
  userId: string
  revealed: boolean
  marketType: string
  selection: string
  line: number | null
  coefficient: number
  isWinner: boolean | null
  user: { username: string; nickname: string | null; logoUrl: string | null }
}

function toRedactedBet(bet: MatchRow["bets"][number], revealed: boolean): RedactedBet {
  if (revealed) return { ...bet, revealed: true }
  return {
    id: bet.id,
    userId: bet.userId,
    revealed: false,
    marketType: "",
    selection: "",
    line: null,
    coefficient: 0,
    isWinner: null,
    user: bet.user,
  }
}

export default async function RoundPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const session = await auth()
  if (!session?.user) return null

  const t = await getTranslations("round")

  const round = await db.round.findUnique({
    where: { id },
    include: {
      season: {
        select: {
          format: true,
          contestants: {
            orderBy: { drawPosition: "asc" },
            select: { userId: true, user: { select: { username: true, nickname: true, logoUrl: true } } },
          },
        },
      },
      matches: {
        where: { isEligible: true },
        include: {
          oddsSnapshot: true,
          bets: {
            include: { user: { select: { username: true, nickname: true, logoUrl: true } } },
            orderBy: { createdAt: "asc" },
          },
        },
        orderBy: { startTime: "asc" },
      },
    },
  })

  if (!round) notFound()

  const teamNames = round.matches.flatMap((m) => [m.homeTeam, m.awayTeam])
  const knockout = isKnockoutRound(round)
  const [teamLogoMap, contestants, cup] = await Promise.all([
    getTeamLogoMap(teamNames),
    // Not round.season.contestants: current-season rounds and contestants both have seasonId null.
    db.seasonContestant.findMany({
      where: { seasonId: round.seasonId },
      orderBy: { drawPosition: "asc" },
      select: { userId: true, user: { select: { username: true, nickname: true, logoUrl: true } } },
    }),
    knockout ? loadCup(round.seasonId) : Promise.resolve(null),
  ])
  const h2h = buildRoundH2HPairings(round, round.matches.flatMap((m) => m.bets))

  // Win chances per pairing + storyline facts (H2H rounds only).
  const chances: PairChances = {}
  const colors = await getPlayerColors()
  let facts: { icon: string; text: string }[] = []
  if (h2h.length > 0) {
    const [allBets, allMeetings, users] = await Promise.all([
      getAllSettledBets(),
      getAllMeetings(),
      db.user.findMany({ select: { id: true, username: true, nickname: true } }),
    ])
    // Chances only make sense while the round can still change.
    if (round.status !== "RESULTS") {
      Object.assign(
        chances,
        await computeRoundChances(round.id, round.seasonId, h2h.map((p) => [p.contestantAId, p.contestantBId]))
      )
    }
    const names = new Map(users.map((u) => [u.id, u.nickname ?? u.username]))
    const tf = await getTranslations("facts")
    // Storyline facts are a preview of the round, so only for rounds still in play.
    const standings = round.status !== "RESULTS" && round.seasonId ? await computeH2HStandings(round.seasonId) : null
    const ranks = new Map(
      [...(standings ?? new Map()).entries()]
        .sort((x, y) => y[1].points - x[1].points || y[1].coefSum - x[1].coefSum)
        .map(([uid], i) => [uid, i + 1] as [string, number])
    )
    facts = round.status === "RESULTS" ? [] : buildRoundFacts({
      contestantIds: h2h.flatMap((p) => [p.contestantAId, p.contestantBId]),
      pairings: h2h.map((p) => [p.contestantAId, p.contestantBId]),
      nameOf: (id) => names.get(id) ?? "?",
      allBets,
      allMeetings,
      roundId: round.id,
      rankOf: (uid) => ranks.get(uid) ?? null,
    }).map((f) => ({ icon: f.icon, text: tf(f.key, f.values) }))
  }

  const participants = contestants.map((c) => ({
    userId: c.userId,
    username: c.user.username,
    nickname: c.user.nickname,
    logoUrl: c.user.logoUrl,
  }))

  const isBettingOpen = round.status === "BETTING"
  const isResults = round.status === "RESULTS"

  if (round.status === "BETTING") {
    const cutoff = new Date(Date.now() - 100 * 60 * 1000)
    const hasUnsettledPastMatch = round.matches.some(
      (m) => m.status !== "FINAL" && m.startTime <= cutoff
    )
    if (hasUnsettledPastMatch) {
      after(() => settleRound(id).catch(console.error))
    }
  }

  return (
    <div>
      <div className="mb-6">
        <div className="flex items-center gap-3">
          <h1 className="text-2xl font-bold">{round.name}</h1>
          <CompetitionBadge competition={round.competition} cupStage={round.cupStage} />
        </div>
        <p className="text-sm text-muted mt-1">
          {isBettingOpen && t("bettingOpen")}
          {isResults && t("resultsIn")}
          {round.status === "CLOSED" && t("closed")}
        </p>
      </div>

      {cup && round.cupStage && (
        <KnockoutTieBlock view={toCupView(cup)} stage={round.cupStage} currentUserId={session.user.id} />
      )}

      {round.matches.length === 0 ? (
        <p className="text-muted">{t("noMatches")}</p>
      ) : (
        <LiveScorePoller
          roundId={id}
          entries={(round.matches as MatchRow[]).map((match) => {
            const matchBettingClosed = !isBettingOpen || new Date() >= new Date(match.startTime)
            return {
              match,
              existingBet: match.bets.find((b) => b.userId === session.user.id) ?? null,
              allBets: match.bets.map((b) =>
                toRedactedBet(b, matchBettingClosed || b.userId === session.user.id)
              ),
            }
          })}
          initialH2H={h2h}
          chances={chances}
          colors={colors}
          facts={facts}
          shared={{
            currentUserId: session.user.id,
            currentUsername: session.user.name ?? "",
            isBettingOpen,
            isResults,
            teamLogoMap,
            participants,
            pairings: h2h,
          }}
        />
      )}
    </div>
  )
}
