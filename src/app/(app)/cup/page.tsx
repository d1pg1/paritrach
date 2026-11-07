import { auth } from "@/lib/auth"
import { resolveCurrentSeason } from "@/lib/current-season"
import { getTranslations } from "next-intl/server"
import { Suspense } from "react"
import { SeasonSelector } from "@/components/SeasonSelector"
import { loadCup, toCupView } from "@/lib/cup-data"
import { QualificationTable } from "@/components/cup/QualificationTable"
import { Bracket, CupWinnerBanner } from "@/components/cup/Bracket"

export default async function CupPage({
  searchParams,
}: {
  searchParams: Promise<{ seasonId?: string }>
}) {
  const session = await auth()
  if (!session?.user) return null

  const t = await getTranslations("cup")
  const { seasonId: rawSeasonId } = await searchParams
  const { seasonId, selectorSeasonId, seasons, currentSeasonName } = await resolveCurrentSeason(rawSeasonId)
  const cup = await loadCup(seasonId)
  const view = toCupView(cup)

  return (
    <div>
      <h1 className="text-2xl font-bold mb-4">{t("title")}</h1>
      {seasons.length > 0 && (
        <Suspense fallback={<div className="h-10 mb-6" />}>
          <SeasonSelector seasons={seasons} currentSeasonId={selectorSeasonId} currentSeasonName={currentSeasonName} />
        </Suspense>
      )}

      <CupWinnerBanner view={view} />

      <section className="mb-10">
        <h2 className="text-lg font-semibold mb-3">{t("knockout")}</h2>
        <Bracket view={view} currentUserId={session.user.id} />
      </section>

      <section>
        <h2 className="text-lg font-semibold mb-3">{t("qualification")}</h2>
        <QualificationTable view={view} currentUserId={session.user.id} />
      </section>
    </div>
  )
}
