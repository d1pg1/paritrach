import { useTranslations } from "next-intl"
import { UserAvatar } from "@/components/UserAvatar"
import type { CupView } from "@/lib/cup-data"
import { CupStatusBadge } from "./CupStatusBadge"

export function QualificationTable({ view, currentUserId }: { view: CupView; currentUserId?: string }) {
  const t = useTranslations("cup")
  const { rows, cutAt } = view.qualification

  if (rows.length === 0) return <p className="text-muted">{t("noContestants")}</p>

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-muted border-b border-line">
            <th className="pb-3 pr-3 w-10">{t("rank")}</th>
            <th className="pb-3 pr-4">{t("player")}</th>
            <th className="pb-3 pr-4 text-right">{t("points")}</th>
            <th className="pb-3 pr-4 text-right">{t("coefScore")}</th>
            <th className="pb-3 text-right">{t("statusHeader")}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => {
            const user = view.users[row.userId]
            const below = cutAt > 0 && i >= cutAt
            const isCut = cutAt > 0 && i === cutAt - 1 && i < rows.length - 1
            return (
              <tr
                key={row.userId}
                className={`${isCut ? "border-b-2 border-dashed border-accent-3" : "border-b border-line/50"} ${
                  below ? "opacity-40" : ""
                } ${row.userId === currentUserId ? "text-accent" : ""}`}
              >
                <td className="py-3 pr-3 font-mono text-subtle">{i + 1}</td>
                <td className="py-3 pr-4">
                  <div className="flex items-center gap-2.5">
                    <UserAvatar logoUrl={user?.logoUrl} displayName={user?.displayName ?? row.username} size={32} />
                    <span className="font-medium">{user?.displayName ?? row.username}</span>
                  </div>
                </td>
                <td className="py-3 pr-4 text-right font-bold">{row.points}</td>
                <td className="py-3 pr-4 text-right text-muted">{row.coefScore.toFixed(2)}</td>
                <td className="py-3 text-right">
                  <CupStatusBadge status={view.status[row.userId] ?? "ACTIVE"} />
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
      {cutAt > 0 && <p className="mt-2 text-xs text-subtle">{t("cutNote", { count: cutAt })}</p>}
    </div>
  )
}
