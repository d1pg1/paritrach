import { useTranslations } from "next-intl"
import { UserAvatar } from "@/components/UserAvatar"
import type { Stats, Tie } from "@/lib/cup"
import type { CupView } from "@/lib/cup-data"
import { TieOverrideSelect } from "./TieOverrideSelect"

function Side({
  userId,
  stats,
  view,
  showStats,
  isWinner,
  decided,
  isMe,
}: {
  userId: string | null
  stats?: Stats
  view: CupView
  showStats: boolean
  isWinner: boolean
  decided: boolean
  isMe: boolean
}) {
  const t = useTranslations("cup")
  const user = userId ? view.users[userId] : null
  const seed = userId ? view.seeds[userId] : undefined
  return (
    <div
      className={`flex items-center justify-between gap-2 px-3 py-2 ${
        isWinner ? "bg-accent-tint/40" : decided ? "opacity-50" : ""
      }`}
    >
      <div className="flex items-center gap-2 min-w-0">
        {user ? (
          <>
            <UserAvatar logoUrl={user.logoUrl} displayName={user.displayName} size={24} />
            <span className={`truncate text-sm ${isWinner ? "font-bold text-accent" : isMe ? "text-accent" : "text-fg"}`}>
              {user.displayName}
            </span>
            {seed != null && <span className="text-xs text-subtle">({seed})</span>}
          </>
        ) : (
          <span className="text-sm text-subtle italic">{t("tbd")}</span>
        )}
      </div>
      {showStats && stats && (
        <span className="text-sm whitespace-nowrap">
          <span className="font-bold">{stats.points}</span>
          <span className="text-subtle text-xs ml-1">{stats.coefScore.toFixed(2)}</span>
        </span>
      )}
    </div>
  )
}

export function TieCard({
  tie,
  view,
  currentUserId,
  admin,
}: {
  tie: Tie
  view: CupView
  currentUserId?: string
  admin?: boolean
}) {
  const t = useTranslations("cup")
  const showStats = tie.roundStatus != null && tie.roundStatus !== "SETUP"
  const decided = tie.winnerId != null
  return (
    <div className="rounded-lg border border-line bg-surface overflow-hidden">
      <Side
        userId={tie.a}
        stats={tie.aStats}
        view={view}
        showStats={showStats}
        isWinner={decided && tie.winnerId === tie.a}
        decided={decided}
        isMe={tie.a === currentUserId}
      />
      <div className="border-t border-line" />
      <Side
        userId={tie.b}
        stats={tie.bStats}
        view={view}
        showStats={showStats}
        isWinner={decided && tie.winnerId === tie.b}
        decided={decided}
        isMe={tie.b === currentUserId}
      />
      {(tie.overridden || admin) && (
        <div className="border-t border-line px-3 py-1.5 flex items-center justify-between gap-2">
          {tie.overridden ? <span className="text-xs text-away">{t("overridden")}</span> : <span />}
          {admin && tie.a && tie.b && (
            <TieOverrideSelect
              stage={tie.stage}
              slot={tie.slot}
              a={{ id: tie.a, name: view.users[tie.a]?.displayName ?? tie.a }}
              b={{ id: tie.b, name: view.users[tie.b]?.displayName ?? tie.b }}
              value={tie.overridden ? tie.winnerId : null}
            />
          )}
        </div>
      )}
    </div>
  )
}
