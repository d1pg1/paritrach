import { auth } from "@/lib/auth"
import { db } from "@/lib/db"
import { getTranslations } from "next-intl/server"
import { Suspense } from "react"
import { after } from "next/server"
import Link from "next/link"
import { SeasonSelector } from "@/components/SeasonSelector"
import { UserAvatar } from "@/components/UserAvatar"
import { settleRound } from "@/lib/settle-round"
import { resolveCurrentSeason } from "@/lib/current-season"
import { computeH2HStandings } from "@/lib/h2h-scoring"
import { compareStats, computeStats } from "@/lib/cup"

export default async function ScoreboardPage({
  searchParams,
}: {
  searchParams: Promise<{ seasonId?: string }>
}) {
  const session = await auth()
  if (!session?.user) return null

  const t = await getTranslations("scoreboard")
  const { seasonId: rawSeasonId } = await searchParams
  const { seasonId, selectorSeasonId, seasons, currentSeasonName } = await resolveCurrentSeason(rawSeasonId)

  const season = seasonId ? await db.season.findUnique({ where: { id: seasonId }, select: { format: true } }) : null
  const isH2H = season?.format === "H2H"

  // League only: Cup rounds never count toward the League (FR-1.4).
  const [users, allBets, contestants] = await Promise.all([
    db.user.findMany({ select: { id: true, username: true, nickname: true, logoUrl: true } }),
    db.bet.findMany({
      where: { round: { seasonId: seasonId ?? null, competition: "LEAGUE" } },
      select: { userId: true, roundId: true, coefficient: true, isWinner: true },
    }),
    db.seasonContestant.findMany({
      where: { seasonId: seasonId ?? null },
      select: { userId: true },
    }),
  ])

  const contestantIds = new Set(contestants.map((c) => c.userId))
  const filteredUsers = contestantIds.size > 0
    ? users.filter((u) => contestantIds.has(u.id))
    : users

  const roundsMap = new Map<string, Set<string>>()
  for (const bet of allBets) {
    const rounds = roundsMap.get(bet.userId) ?? new Set<string>()
    rounds.add(bet.roundId)
    roundsMap.set(bet.userId, rounds)
  }

  // H2H standings only use rounds with a sequenceNumber, which Cup rounds never get.
  const statsMap: Map<string, { points: number; coefScore: number }> =
    isH2H && seasonId
      ? new Map(
          [...(await computeH2HStandings(seasonId))].map(([id, v]) => [id, { points: v.points, coefScore: v.coefSum }])
        )
      : computeStats(allBets)

  const rows = filteredUsers
    .map((u) => {
      const stats = statsMap.get(u.id) ?? { points: 0, coefScore: 0 }
      const rounds = roundsMap.get(u.id)?.size ?? 0
      return {
        id: u.id,
        userId: u.id,
        username: u.username,
        displayName: u.nickname ?? u.username,
        logoUrl: u.logoUrl,
        rounds,
        ...stats,
      }
    })
    .sort(compareStats)

  after(async () => {
    const cutoff = new Date(Date.now() - 100 * 60 * 1000)
    const settling = await db.round.findMany({
      where: { status: "BETTING", matches: { some: { isEligible: true, startTime: { lte: cutoff } } } },
      select: { id: true },
    })
    await Promise.allSettled(settling.map((r) => settleRound(r.id)))
  })

  return (
    <div>
      <h1 className="text-2xl font-bold mb-4">{t("title")}</h1>
      {seasons.length > 0 && (
        <Suspense fallback={<div className="h-10 mb-6" />}>
          <SeasonSelector seasons={seasons} currentSeasonId={selectorSeasonId} currentSeasonName={currentSeasonName} />
        </Suspense>
      )}
      {selectorSeasonId && rows.length > 0 && (
        <div className="mb-6 flex items-center gap-3 rounded-xl border border-accent-3 bg-accent-tint/30 px-5 py-4">
          <span className="text-2xl">🏆</span>
          <UserAvatar logoUrl={rows[0].logoUrl} displayName={rows[0].displayName} size={36} />
          <div>
            <p className="text-xs uppercase tracking-wide text-accent-2">{t("champion")}</p>
            <p className="font-bold text-fg">{rows[0].displayName}</p>
          </div>
        </div>
      )}
      {rows.length === 0 ? (
        <p className="text-muted">{t("empty")}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-muted border-b border-line">
                <th className="pb-3 pr-3 w-10">{t("rank")}</th>
                <th className="pb-3 pr-4">{t("player")}</th>
                <th className="pb-3 pr-4 text-right">{t("rounds")}</th>
                <th className="pb-3 pr-4 text-right">{t("points")}</th>
                <th className="pb-3 text-right">{t("coefSum")}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row, i) => (
                <tr
                  key={row.id}
                  className={`border-b border-line/50 ${
                    row.id === session.user.id ? "text-accent" : ""
                  }`}
                >
                  <td className="py-3 pr-3 font-mono text-subtle">{i + 1}</td>
                  <td className="py-3 pr-4">
                    <Link href={`/players/${row.id}`} className="flex items-center gap-2.5 group w-fit">
                      <UserAvatar logoUrl={row.logoUrl} displayName={row.displayName} size={40} />
                      <span className="font-medium group-hover:text-accent transition-colors">{row.displayName}</span>
                    </Link>
                  </td>
                  <td className="py-3 pr-4 text-right text-muted">{row.rounds}</td>
                  <td className="py-3 pr-4 text-right font-bold">{row.points}</td>
                  <td className="py-3 text-right text-muted">{row.coefScore.toFixed(2)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
