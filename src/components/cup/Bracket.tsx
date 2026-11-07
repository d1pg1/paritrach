import { useTranslations } from "next-intl"
import { UserAvatar } from "@/components/UserAvatar"
import type { CupView } from "@/lib/cup-data"
import { TieCard } from "./TieCard"

export function CupWinnerBanner({ view }: { view: CupView }) {
  const t = useTranslations("cup")
  const winnerId = view.bracket?.winnerId
  if (!winnerId) return null
  const user = view.users[winnerId]
  return (
    <div className="mb-6 flex items-center gap-3 rounded-xl border border-accent-2 bg-accent-tint/40 px-5 py-4">
      <span className="text-3xl">🏆</span>
      <UserAvatar logoUrl={user?.logoUrl} displayName={user?.displayName ?? winnerId} size={40} />
      <div>
        <p className="text-xs uppercase tracking-wide text-accent-2">{t("winner")}</p>
        <p className="text-lg font-bold text-fg">{user?.displayName ?? winnerId}</p>
      </div>
    </div>
  )
}

export function Bracket({ view, currentUserId, admin }: { view: CupView; currentUserId?: string; admin?: boolean }) {
  const t = useTranslations("cup")
  const ts = useTranslations("cupStage")
  if (!view.bracket) {
    return (
      <div className="rounded-xl border border-dashed border-line-2 px-5 py-8 text-center text-muted">
        {t("drawPending")}
      </div>
    )
  }
  return (
    <div className="overflow-x-auto">
      <div className="flex gap-4 min-w-max">
        {view.bracket.stages.map(({ stage, ties }) => (
          <div key={stage} className="w-60 flex flex-col">
            <h3 className="text-sm font-semibold text-muted mb-2">{ts(stage)}</h3>
            <div className="flex flex-col justify-around flex-1 gap-3">
              {ties.map((tie) => (
                <TieCard key={tie.slot} tie={tie} view={view} currentUserId={currentUserId} admin={admin} />
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
