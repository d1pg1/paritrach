import { auth } from "@/lib/auth"
import { db } from "@/lib/db"
import { getLocale, getTranslations } from "next-intl/server"
import Link from "next/link"
import { ShowMore } from "@/components/ShowMore"
import { Suspense } from "react"
import { SeasonSelector } from "@/components/SeasonSelector"
import { resolveCurrentSeason } from "@/lib/current-season"
import { CompetitionBadge } from "@/components/cup/CompetitionBadge"
import { UserAvatar } from "@/components/UserAvatar"
import { FormBadge } from "@/components/Form"
import { getPairingsForRound } from "@/lib/h2h-schedule"
import { countCorrectByUser } from "@/lib/h2h-scoring"

const STATUS_STYLE: Record<string, { dot: string; text: string }> = {
  SETUP: { dot: "bg-subtle", text: "text-subtle" },
  BETTING: { dot: "bg-accent animate-pulse", text: "text-accent" },
  CLOSED: { dot: "bg-muted", text: "text-muted" },
  RESULTS: { dot: "bg-faint", text: "text-subtle" },
}

export default async function RoundsPage({
  searchParams,
}: {
  searchParams: Promise<{ seasonId?: string }>
}) {
  const session = await auth()
  if (!session?.user) return null
  const me = session.user.id

  const t = await getTranslations("rounds")
  const tc = await getTranslations("competition")
  const tcs = await getTranslations("cupStage")
  const locale = await getLocale()
  const { seasonId: rawSeasonId } = await searchParams
  const { seasonId, selectorSeasonId, seasons, currentSeasonName } = await resolveCurrentSeason(rawSeasonId)

  const [rounds, season] = await Promise.all([
    db.round.findMany({
      where: { status: { not: "SETUP" }, seasonId: seasonId ?? null },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        name: true,
        status: true,
        competition: true,
        cupStage: true,
        sequenceNumber: true,
        matches: {
          where: { isEligible: true },
          orderBy: { startTime: "asc" },
          select: { id: true, startTime: true, status: true, bets: { select: { userId: true, isWinner: true } } },
        },
      },
    }),
    seasonId
      ? db.season.findUnique({
          where: { id: seasonId },
          select: {
            format: true,
            contestants: {
              orderBy: { drawPosition: "asc" },
              select: { userId: true, user: { select: { username: true, nickname: true, logoUrl: true } } },
            },
          },
        })
      : null,
  ])

  const drawOrder = season?.format === "H2H" ? season.contestants.map((c) => c.userId) : []
  const userById = new Map(season?.contestants.map((c) => [c.userId, c.user]) ?? [])
  const fmtDay = (d: Date) => d.toLocaleDateString(locale, { day: "numeric", month: "short" })
  const fmtKickoff = (d: Date) => d.toLocaleString(locale, { weekday: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Kyiv" })
  const now = Date.now()
  const LIVE_WINDOW = 2 * 60 * 60 * 1000

  return (
    <div>
      <h1 className="text-2xl font-bold mb-4">{t("title")}</h1>
      {seasons.length > 0 && (
        <Suspense fallback={<div className="h-10 mb-6" />}>
          <SeasonSelector seasons={seasons} currentSeasonId={selectorSeasonId} currentSeasonName={currentSeasonName} />
        </Suspense>
      )}
      {rounds.length === 0 ? (
        <p className="text-muted">{t("empty")}</p>
      ) : (
        <div className="space-y-2.5">
          {(() => {
            const renderRound = (round: (typeof rounds)[number]) => {
            const bets = round.matches.flatMap((m) => m.bets)
            const myPicks = round.matches.map((m) => m.bets.find((b) => b.userId === me))
            const placed = myPicks.filter(Boolean).length
            const total = round.matches.length
            const first = round.matches[0]?.startTime
            const last = round.matches[round.matches.length - 1]?.startTime
            const dateLabel = first
              ? fmtDay(first) === fmtDay(last!) ? fmtDay(first) : `${fmtDay(first)} – ${fmtDay(last!)}`
              : null

            // H2H opponent and scoreline for this round, if I'm in the draw.
            let duel: { opponentId: string; mine: number; theirs: number } | null = null
            if (drawOrder.length >= 2 && drawOrder.length % 2 === 0 && round.sequenceNumber && drawOrder.includes(me)) {
              const pair = getPairingsForRound(drawOrder, round.sequenceNumber).find(([a, b]) => a === me || b === me)
              if (pair) {
                const correct = countCorrectByUser(bets)
                const opponentId = pair[0] === me ? pair[1] : pair[0]
                duel = { opponentId, mine: correct.get(me) ?? 0, theirs: correct.get(opponentId) ?? 0 }
              }
            }
            const opponent = duel ? userById.get(duel.opponentId) : null
            const opponentName = opponent ? opponent.nickname ?? opponent.username : ""
            const finished = round.status === "RESULTS"
            const open = round.status === "BETTING"
            const needsBets = open && placed < total
            const result = duel && finished ? (duel.mine > duel.theirs ? "W" : duel.mine < duel.theirs ? "L" : "D") : null
            const style = STATUS_STYLE[round.status]
            const live = round.matches.some(
              (m) => m.status !== "FINAL" && m.startTime.getTime() <= now && now - m.startTime.getTime() < LIVE_WINDOW
            )
            const nextKickoff = round.matches.find((m) => m.startTime.getTime() > now)?.startTime
            const picks = (
              <span className={`flex items-center gap-1 flex-shrink-0 ${finished ? "opacity-60" : ""}`} aria-label={t("myPicks")}>
                {myPicks.map((b, i) => (
                  <span
                    key={i}
                    className={`h-1.5 w-2.5 rounded-full ${
                      !b ? "bg-surface-3" : b.isWinner === true ? "bg-win" : b.isWinner === false ? "bg-loss" : "bg-fg-3"
                    }`}
                  />
                ))}
              </span>
            )

            // Finished rounds: one compact row each, grouped into a single list.
            if (finished) {
              return (
                <Link
                  key={round.id}
                  href={`/rounds/${round.id}`}
                  className="flex items-center gap-3 px-3.5 py-2.5 hover:bg-surface-2/60 transition-colors"
                >
                  <span className="w-16 flex-shrink-0">
                    <span className="block text-sm font-medium text-fg-2 leading-tight whitespace-nowrap">
                      {round.competition === "CUP" ? tc("CUP") : round.name}
                    </span>
                    {first && <span className="block text-[10px] text-subtle whitespace-nowrap">{fmtDay(first)}</span>}
                  </span>
                  {opponent ? (
                    <span className="flex items-center gap-2 min-w-0 flex-1">
                      <UserAvatar logoUrl={opponent.logoUrl} displayName={opponentName} size={22} />
                      <span className="truncate text-sm text-fg-3">{opponentName}</span>
                    </span>
                  ) : (
                    <span className="flex-1 min-w-0 truncate text-sm text-subtle">
                      {round.competition === "CUP" && round.cupStage ? tcs(round.cupStage as Parameters<typeof tcs>[0]) : ""}
                    </span>
                  )}
                  {picks}
                  {result && (
                    <span className="flex items-center gap-1.5 flex-shrink-0">
                      <span className="font-mono text-sm text-fg-2 tabular">{duel!.mine}:{duel!.theirs}</span>
                      <FormBadge result={result} size={16} />
                    </span>
                  )}
                </Link>
              )
            }

            return (
              <Link
                key={round.id}
                href={`/rounds/${round.id}`}
                className={`group block rounded-2xl border px-4 py-3.5 transition-colors ${
                  open
                    ? "border-accent-3/70 bg-gradient-to-br from-accent-tint/40 to-surface hover:border-accent"
                    : "border-line bg-surface hover:border-line-3"
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <p className="font-display font-bold text-lg text-fg leading-tight">{round.name}</p>
                      {round.competition === "CUP" && <CompetitionBadge competition={round.competition} cupStage={round.cupStage} />}
                    </div>
                    <p className="text-xs text-subtle mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 [&>span]:whitespace-nowrap">
                      <span className={`inline-block w-1.5 h-1.5 rounded-full ${live ? "bg-loss animate-pulse" : style.dot}`} />
                      {live ? (
                        <span className="text-loss font-semibold">{t("liveNow")}</span>
                      ) : (
                        <span className={style.text}>{t(`status.${round.status}` as Parameters<typeof t>[0])}</span>
                      )}
                      {!live && nextKickoff ? (
                        <span suppressHydrationWarning>· {t("nextMatch", { time: fmtKickoff(nextKickoff) })}</span>
                      ) : (
                        dateLabel && <span>· {dateLabel}</span>
                      )}
                    </p>
                  </div>
                  {result ? (
                    <span className="flex items-center gap-2 flex-shrink-0">
                      <span className="font-mono font-bold text-lg text-fg tabular">{duel!.mine}:{duel!.theirs}</span>
                      <FormBadge result={result} size={24} />
                    </span>
                  ) : needsBets ? (
                    <span className="flex-shrink-0 text-xs font-semibold bg-accent text-black rounded-full px-2.5 py-1">
                      {t("placeBets", { placed, total })}
                    </span>
                  ) : null}
                </div>

                {(opponent || total > 0) && (
                  <div className="mt-3 flex items-center justify-between gap-3">
                    {opponent ? (
                      <span className="flex items-center gap-2 min-w-0 text-sm text-muted">
                        <span className="text-subtle text-xs">{t("vs")}</span>
                        <UserAvatar logoUrl={opponent.logoUrl} displayName={opponentName} size={22} />
                        <span className="truncate text-fg-3">{opponentName}</span>
                        {duel && (duel.mine > 0 || duel.theirs > 0) && (
                          <span className="font-mono text-xs text-fg" title={t("currentScore")}>
                            {duel.mine}:{duel.theirs}
                            <span className="ml-1 text-[10px] font-sans text-subtle">{t("soFar")}</span>
                          </span>
                        )}
                      </span>
                    ) : (
                      <span />
                    )}
                    {picks}
                  </div>
                )}
              </Link>
            )
            }
            const active = rounds.filter((r) => r.status !== "RESULTS")
            const done = rounds.filter((r) => r.status === "RESULTS")
            return (
              <>
                {active.map(renderRound)}
                {done.length > 0 && (
                  <div>
                    <p className="text-[11px] uppercase tracking-wider text-subtle mt-5 mb-2">{t("finished")}</p>
                    <div className="rounded-2xl border border-line bg-surface divide-y divide-line/60 overflow-hidden">
                      <ShowMore
                        initial={5}
                        moreLabel={`${t("showAllFinished", { count: done.length })} ↓`}
                        lessLabel={`${t("collapseFinished")} ↑`}
                      >
                        {done.map(renderRound)}
                      </ShowMore>
                    </div>
                  </div>
                )}
              </>
            )
          })()}
        </div>
      )}
    </div>
  )
}
