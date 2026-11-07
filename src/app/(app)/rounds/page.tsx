import { auth } from "@/lib/auth"
import { db } from "@/lib/db"
import { getTranslations } from "next-intl/server"
import Link from "next/link"
import { Suspense } from "react"
import { SeasonSelector } from "@/components/SeasonSelector"
import { resolveCurrentSeason } from "@/lib/current-season"
import { CompetitionBadge } from "@/components/cup/CompetitionBadge"

const STATUS_COLOR: Record<string, string> = {
  SETUP: "text-subtle",
  BETTING: "text-accent",
  CLOSED: "text-muted",
  RESULTS: "text-fg",
}

interface RoundRow {
  id: string
  name: string
  status: string
  competition: string
  cupStage: string | null
  _count: { matches: number }
}

export default async function RoundsPage({
  searchParams,
}: {
  searchParams: Promise<{ seasonId?: string }>
}) {
  const session = await auth()
  if (!session?.user) return null

  const t = await getTranslations("rounds")
  const { seasonId: rawSeasonId } = await searchParams
  const { seasonId, selectorSeasonId, seasons, currentSeasonName } = await resolveCurrentSeason(rawSeasonId)

  const rounds = await db.round.findMany({
    where: { status: { not: "SETUP" }, seasonId: seasonId ?? null },
    orderBy: { createdAt: "desc" },
    include: {
      _count: { select: { matches: { where: { isEligible: true } } } },
    },
  })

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
        <div className="space-y-3">
          {rounds.map((round: RoundRow) => (
            <Link
              key={round.id}
              href={`/rounds/${round.id}`}
              className="block bg-surface border border-line rounded-xl px-5 py-4 hover:border-yellow-500 transition-colors"
            >
              <div className="flex items-center justify-between">
                <div>
                  <div className="flex items-center gap-2">
                    <p className="font-semibold text-lg text-fg">{round.name}</p>
                    <CompetitionBadge competition={round.competition} cupStage={round.cupStage} />
                  </div>
                  <p className="text-sm text-muted mt-0.5">
                    {t("matchCount", { count: round._count.matches })}
                  </p>
                </div>
                <span className={`text-sm font-medium ${STATUS_COLOR[round.status]}`}>
                  {t(`status.${round.status}` as Parameters<typeof t>[0])}
                </span>
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  )
}
