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
import { FormStrip } from "@/components/Form"
import { getAllMeetings, meetingsFor } from "@/lib/matchup-data"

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

  // Movement since the last finished round and recent form (H2H seasons only).
  const [previousMap, allMeetings] = isH2H && seasonId
    ? await Promise.all([computeH2HStandings(seasonId, { excludeLatest: true }), getAllMeetings()])
    : [null, null]
  const previousRank = new Map<string, number>()
  if (previousMap) {
    filteredUsers
      .map((u) => ({ userId: u.id, username: u.username, points: previousMap.get(u.id)?.points ?? 0, coefScore: previousMap.get(u.id)?.coefSum ?? 0 }))
      .sort(compareStats)
      .forEach((r, i) => previousRank.set(r.userId, i + 1))
  }
  const formOf = (userId: string) =>
    allMeetings && seasonId ? meetingsFor(allMeetings, userId, { seasonId }).slice(0, 5).map((m) => m.result).reverse() : []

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
                <th className="pb-3 pr-2 w-10 font-normal text-xs">{t("rank")}</th>
                <th className="pb-3 pr-2 font-normal text-xs">{t("player")}</th>
                {isH2H && <th className="pb-3 pr-3 font-normal text-xs text-center">{t("form")}</th>}
                <th className="pb-3 pr-3 text-right font-normal text-xs">{t("points")}</th>
                <th className="pb-3 text-right font-normal text-xs">{t("coefShort")}</th>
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
                  <td className="py-2.5 pr-2">
                    <span className="flex flex-col items-start leading-none">
                      <span className="font-mono text-subtle">{i + 1}</span>
                      <Movement before={previousRank.get(row.id)} now={i + 1} />
                    </span>
                  </td>
                  <td className="py-2.5 pr-2 max-w-0 w-full">
                    <Link href={`/players/${row.id}`} className="flex items-center gap-2.5 group min-w-0">
                      <UserAvatar logoUrl={row.logoUrl} displayName={row.displayName} size={32} />
                      <span className="font-medium truncate group-hover:text-accent transition-colors">
                        {/* Phones: surname only, so the row stays one line next to the form column. */}
                        <span className="sm:hidden">{row.displayName.trim().split(/\s+/).at(-1)}</span>
                        <span className="hidden sm:inline">{row.displayName}</span>
                      </span>
                    </Link>
                  </td>
                  {isH2H && (
                    <td className="py-2.5 pr-3">
                      <span className="flex justify-center"><FormStrip results={formOf(row.id)} size={14} /></span>
                    </td>
                  )}
                  <td className="py-2.5 pr-3 text-right font-bold font-mono">{row.points}</td>
                  <td className="py-2.5 text-right text-muted font-mono text-xs">{row.coefScore.toFixed(1)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

// ▲2 / ▼1 next to the place: change since before the last finished round.
function Movement({ before, now }: { before: number | undefined; now: number }) {
  if (!before || before === now) return <span className="text-[9px] text-faint mt-1">–</span>
  const up = before > now
  return (
    <span className={`text-[10px] font-mono mt-1 ${up ? "text-win" : "text-loss"}`}>
      {up ? "▲" : "▼"}
      {Math.abs(before - now)}
    </span>
  )
}
