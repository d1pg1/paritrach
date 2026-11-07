import { useTranslations } from "next-intl"
import { UserAvatar } from "@/components/UserAvatar"
import type { CupView } from "@/lib/cup-data"
import { TieCard } from "@/components/cup/TieCard"

export function KnockoutTieBlock({
  view,
  stage,
  currentUserId,
}: {
  view: CupView
  stage: string
  currentUserId: string
}) {
  const t = useTranslations("cup")
  const stageData = view.bracket?.stages.find((s) => s.stage === stage)
  if (!stageData) return null

  const myTie = stageData.ties.find((tie) => tie.a === currentUserId || tie.b === currentUserId)
  const isOut = view.status[currentUserId] === "OUT"
  const meIsA = myTie?.a === currentUserId
  const opponentId = myTie ? (meIsA ? myTie.b : myTie.a) : null
  const opponent = opponentId ? view.users[opponentId] : null
  const myStats = myTie ? (meIsA ? myTie.aStats : myTie.bStats) : undefined
  const oppStats = myTie ? (meIsA ? myTie.bStats : myTie.aStats) : undefined

  return (
    <div className="mb-6 rounded-xl border border-accent-3/60 bg-accent-tint/10 p-4">
      {isOut && <p className="mb-4 text-sm text-muted">{t("youAreOut")}</p>}
      {myTie && (
        <div className="flex items-center justify-between gap-4 mb-4">
          <div className="flex items-center gap-3 min-w-0">
            <span className="text-sm text-muted">{t("yourOpponent")}</span>
            {opponent ? (
              <>
                <UserAvatar logoUrl={opponent.logoUrl} displayName={opponent.displayName} size={32} />
                <span className="font-semibold truncate">{opponent.displayName}</span>
              </>
            ) : (
              <span className="italic text-subtle">{t("tbd")}</span>
            )}
          </div>
          {myStats && oppStats && (
            <div className="text-right whitespace-nowrap">
              <p className="text-xl font-bold">
                <span className="text-accent">{myStats.points}</span>
                <span className="text-subtle mx-1">:</span>
                <span>{oppStats.points}</span>
              </p>
              <p className="text-xs text-subtle">
                {myStats.coefScore.toFixed(2)} : {oppStats.coefScore.toFixed(2)}
              </p>
            </div>
          )}
        </div>
      )}
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        {stageData.ties.map((tie) => (
          <TieCard key={tie.slot} tie={tie} view={view} currentUserId={currentUserId} />
        ))}
      </div>
    </div>
  )
}
