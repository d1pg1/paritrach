import { useTranslations } from "next-intl"
import type { CupStatus } from "@/lib/cup"

const STYLE: Record<CupStatus, string> = {
  ACTIVE: "border-success-line text-success",
  OUT: "border-line-2 text-subtle",
  WINNER: "border-accent-2 text-accent bg-accent-tint/40",
}

export function CupStatusBadge({ status }: { status: CupStatus }) {
  const t = useTranslations("cup.status")
  return (
    <span className={`inline-block text-xs font-medium rounded-full px-2 py-0.5 border whitespace-nowrap ${STYLE[status]}`}>
      {status === "WINNER" ? "🏆 " : ""}
      {t(status)}
    </span>
  )
}
