import { auth } from "@/lib/auth"
import { db } from "@/lib/db"
import { getTranslations } from "next-intl/server"
import { notFound } from "next/navigation"
import Link from "next/link"
import { Suspense } from "react"
import { UserAvatar } from "@/components/UserAvatar"
import { SeasonSelector } from "@/components/SeasonSelector"
import { getPlayerStats } from "@/lib/player-stats"
import { computeHeadToHeadRecords } from "@/lib/h2h-scoring"
import { ShowMore } from "@/components/ShowMore"
import { getPlayerColors } from "@/lib/player-colors-server"
import { hexOf } from "@/lib/player-colors"
import { getCurrentSeasonId } from "@/lib/current-season"
import { getAllMeetings, meetingsFor } from "@/lib/matchup-data"
import { FormBadge, FormStrip } from "@/components/Form"
import { getLocale } from "next-intl/server"

function StatCard({ label, value, sub }: { label: string; value: React.ReactNode; sub?: React.ReactNode }) {
  return (
    <div className="bg-surface border border-line rounded-xl px-4 py-3.5">
      <p className="text-xs text-subtle uppercase tracking-wide">{label}</p>
      <p className="text-xl font-bold text-fg mt-1">{value}</p>
      {sub && <p className="text-xs text-subtle mt-0.5">{sub}</p>}
    </div>
  )
}

export default async function PlayerPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<{ seasonId?: string }>
}) {
  const { id } = await params
  const { seasonId: rawSeasonId } = await searchParams
  const session = await auth()
  if (!session?.user) return null

  // Default view is the current season; "all" = all-time.
  const currentSeasonId = await getCurrentSeasonId()
  const isAll = rawSeasonId === "all"
  const isCurrent = !rawSeasonId || rawSeasonId === "current" || rawSeasonId === currentSeasonId
  const seasonId: string | null | undefined = isAll ? undefined : isCurrent ? currentSeasonId : rawSeasonId
  const locale = await getLocale()

  const t = await getTranslations("players")
  const tMarkets = await getTranslations("betting.markets")

  const [user, seasons] = await Promise.all([
    db.user.findUnique({
      where: { id },
      select: { id: true, username: true, nickname: true, logoUrl: true },
    }),
    db.season.findMany({
      where: {
        NOT: { OR: [{ name: { contains: "test", mode: "insensitive" } }, { name: { contains: "тест", mode: "insensitive" } }] },
      },
      orderBy: { archivedAt: "desc" },
      select: { id: true, name: true, format: true },
    }),
  ])
  if (!user) notFound()

  const currentSeason = seasons.find((s) => s.id === currentSeasonId)
  const otherSeasons = seasons.filter((s) => s.id !== currentSeasonId)
  const selectorOptions = [...otherSeasons.map((s) => ({ id: s.id, name: s.name })), { id: "all", name: t("overall") }]
  const selectorValue = isAll ? "all" : isCurrent ? null : seasonId ?? null

  const [stats, rivalries, allMeetings, colors] = await Promise.all([
    getPlayerStats(id, seasonId),
    computeHeadToHeadRecords(id, seasonId ?? undefined),
    getAllMeetings(),
    getPlayerColors(),
  ])
  const myColor = colors[id]

  const meetings = meetingsFor(allMeetings, id, seasonId ? { seasonId } : {})
  const formResults = meetings.slice(0, 10).map((m) => m.result)
  const rivalryForm = new Map<string, ("W" | "D" | "L")[]>()
  for (const m of meetings) {
    const list = rivalryForm.get(m.opponentId) ?? []
    if (list.length < 5) list.push(m.result)
    rivalryForm.set(m.opponentId, list)
  }

  const rivalIds = [...new Set([...rivalries.map((r) => r.opponentId), ...meetings.map((m) => m.opponentId)])]
  const rivals = rivalIds.length
    ? await db.user.findMany({
        where: { id: { in: rivalIds } },
        select: { id: true, username: true, nickname: true, logoUrl: true },
      })
    : []
  const rivalById = new Map(rivals.map((r) => [r.id, r]))

  const displayName = user.nickname ?? user.username
  const marketLabel = (marketType: string) => {
    try {
      return tMarkets(marketType as Parameters<typeof tMarkets>[0])
    } catch {
      return marketType
    }
  }

  const winRatePct = stats.winRate !== null ? `${Math.round(stats.winRate * 100)}%` : "—"
  const streakLabel =
    stats.currentStreak > 0
      ? t("stats.streakWins", { count: stats.currentStreak })
      : stats.currentStreak < 0
        ? t("stats.streakLosses", { count: Math.abs(stats.currentStreak) })
        : t("stats.noStreak")

  return (
    <div>
      <Link href="/scoreboard" className="text-sm text-subtle hover:text-accent transition-colors">
        {t("backLink")}
      </Link>

      {seasons.length > 0 && (
        <Suspense fallback={<div className="h-9 mt-4" />}>
          <SeasonSelector seasons={selectorOptions} currentSeasonId={selectorValue} currentSeasonName={currentSeason?.name ?? t("overall")} />
        </Suspense>
      )}

      <div className="mt-4 grid md:grid-cols-2 gap-6 items-start">
        <div className="bg-surface border border-line rounded-2xl p-8 flex flex-col items-center justify-center text-center md:sticky md:top-6">
          <span className="inline-flex rounded-xl ring-4" style={{ ["--tw-ring-color" as string]: hexOf(myColor) }}>
            <UserAvatar logoUrl={user.logoUrl} displayName={displayName} size={160} />
          </span>
          <h1 className="text-2xl font-bold text-fg mt-5">{displayName}</h1>
          {stats.memberSince && (
            <p className="text-sm text-subtle mt-1" suppressHydrationWarning>
              {t("memberSince", { date: stats.memberSince.toLocaleDateString(locale, { year: "numeric", month: "long" }) })}
            </p>
          )}
          {formResults.length > 0 && (
            <div className="mt-4 flex flex-col items-center gap-1.5">
              <span className="text-[10px] uppercase tracking-wider text-subtle">{t("form")}</span>
              <FormStrip results={formResults} size={22} />
            </div>
          )}
        </div>

        <div className="space-y-5">
          <div className="grid grid-cols-2 gap-3">
            <StatCard
              label={t("stats.winRate")}
              value={winRatePct}
              sub={t("stats.record", { wins: stats.wins, losses: stats.losses })}
            />
            <StatCard
              label={t("stats.biggestOdds")}
              value={stats.biggestWin ? `@${stats.biggestWin.coefficient.toFixed(2)}` : "—"}
              sub={t("stats.roundsPlayed", { count: stats.roundsPlayed })}
            />
            <StatCard
              label={t("stats.currentStreak")}
              value={streakLabel}
              sub={t("stats.bestStreak", { count: stats.bestWinStreak })}
            />
            <StatCard
              label={t("stats.avgCoef")}
              value={stats.avgCoefficient !== null ? stats.avgCoefficient.toFixed(2) : "—"}
              sub={t("stats.avgCoefSub")}
            />
            <StatCard
              label={t("stats.favoriteMarket")}
              value={stats.favoriteMarket ? marketLabel(stats.favoriteMarket.marketType) : "—"}
              sub={stats.favoriteMarket ? t("stats.betCount", { count: stats.favoriteMarket.count }) : undefined}
            />
            <StatCard
              label={t("stats.bestMarket")}
              value={stats.bestMarket ? marketLabel(stats.bestMarket.marketType) : "—"}
              sub={stats.bestMarket ? `${Math.round(stats.bestMarket.winRate * 100)}% (${stats.bestMarket.wins}/${stats.bestMarket.settled})` : t("stats.noData")}
            />
          </div>

          {stats.biggestWin && (
            <div className="bg-surface border border-yellow-700/40 rounded-xl px-4 py-3.5">
              <p className="text-xs text-accent-2 uppercase tracking-wide">{t("stats.biggestWin")}</p>
              <p className="text-fg font-semibold mt-1">
                {stats.biggestWin.homeTeam} <span className="text-subtle">vs</span> {stats.biggestWin.awayTeam}
              </p>
              <p className="text-sm text-muted mt-0.5">
                {marketLabel(stats.biggestWin.marketType)}: {stats.biggestWin.selection}
                <span className="text-accent font-mono font-semibold ml-2">@{stats.biggestWin.coefficient.toFixed(2)}</span>
              </p>
            </div>
          )}

          <div>
            <h2 className="text-sm font-bold text-accent mb-2">{t("headToHead.title")}</h2>
            {rivalries.length === 0 ? (
              <p className="text-sm text-subtle">{t("headToHead.empty")}</p>
            ) : (
              <div className="space-y-1.5">
                {rivalries.map((r) => {
                  const opponent = rivalById.get(r.opponentId)
                  if (!opponent) return null
                  const oppName = opponent.nickname ?? opponent.username
                  return (
                    <Link
                      key={r.opponentId}
                      href={`/players/${r.opponentId}`}
                      className="flex items-center justify-between gap-3 bg-surface border border-line hover:border-line-2 rounded-lg px-3.5 py-2.5 transition-colors"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <UserAvatar logoUrl={opponent.logoUrl} displayName={oppName} size={28} />
                        <span className="text-sm font-medium text-fg-2 truncate">{oppName}</span>
                      </div>
                      <span className="flex items-center gap-3 flex-shrink-0">
                        <span className="hidden sm:inline-flex">
                          <FormStrip results={rivalryForm.get(r.opponentId) ?? []} size={16} />
                        </span>
                        <span className="text-sm font-mono font-semibold tabular">
                          <span className="text-win">{r.wins}</span>
                          <span className="text-subtle">-</span>
                          <span className="text-draw">{r.draws}</span>
                          <span className="text-subtle">-</span>
                          <span className="text-loss">{r.losses}</span>
                        </span>
                      </span>
                    </Link>
                  )
                })}
              </div>
            )}
          </div>

          {meetings.length > 0 && (
            <div>
              <h2 className="text-sm font-bold text-accent mb-2">{t("results")}</h2>
              <div className="rounded-xl border border-line bg-surface divide-y divide-line overflow-hidden">
                <ShowMore initial={5} moreLabel={t("allRounds", { count: meetings.length })} lessLabel={t("collapse")}>
                {meetings.map((m) => {
                  const opp = rivalById.get(m.opponentId)
                  const oppName = opp ? opp.nickname ?? opp.username : "?"
                  return (
                    <Link
                      key={m.roundId}
                      href={`/rounds/${m.roundId}/vs/${id}/${m.opponentId}`}
                      className="flex items-center gap-3 px-3.5 py-2.5 hover:bg-surface-2/50 transition-colors"
                    >
                      <span className="text-[11px] text-subtle font-mono w-11 flex-shrink-0">
                        {m.date.toLocaleDateString(locale, { day: "2-digit", month: "2-digit" })}
                      </span>
                      <UserAvatar logoUrl={opp?.logoUrl} displayName={oppName} size={24} />
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm text-fg-2 truncate">{oppName}</span>
                        <span className="block text-[11px] text-subtle truncate">{m.roundName}</span>
                      </span>
                      <span className="font-mono font-bold text-fg tabular">{m.mine}:{m.theirs}</span>
                      <FormBadge result={m.result} />
                    </Link>
                  )
                })}
                </ShowMore>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
