import { getTranslations } from "next-intl/server"
import { loadCup, toCupView } from "@/lib/cup-data"
import { getCurrentSeasonId } from "@/lib/current-season"
import { QualificationTable } from "@/components/cup/QualificationTable"
import { Bracket, CupWinnerBanner } from "@/components/cup/Bracket"
import { CupDrawControls } from "./CupDrawControls"

export default async function AdminCupPage() {
  const t = await getTranslations("cup")
  const seasonId = await getCurrentSeasonId()
  const cup = await loadCup(seasonId)
  const view = toCupView(cup)

  let drawDisabledReason: string | null = null
  if (cup.drawn) drawDisabledReason = t("drawDone")
  else if (cup.qualification.roundCount === 0) drawDisabledReason = t("drawNoQualRounds")
  else if (!cup.qualification.complete) drawDisabledReason = t("drawQualIncomplete")
  else if (cup.qualification.cutAt < 2) drawDisabledReason = t("drawTooFew")

  const canRedo = cup.drawn && cup.knockoutRounds.length === 0

  return (
    <div>
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-2xl font-bold">{t("adminTitle")}</h1>
        <CupDrawControls drawn={cup.drawn} drawDisabledReason={drawDisabledReason} canRedo={canRedo} />
      </div>

      <CupWinnerBanner view={view} />

      <section className="mb-10">
        <h2 className="text-lg font-semibold mb-3">{t("knockout")}</h2>
        <Bracket view={view} admin />
      </section>

      <section>
        <h2 className="text-lg font-semibold mb-3">{t("qualification")}</h2>
        <QualificationTable view={view} />
      </section>
    </div>
  )
}
