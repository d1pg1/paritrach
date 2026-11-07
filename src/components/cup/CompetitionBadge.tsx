import { useTranslations } from "next-intl"

export function CompetitionBadge({ competition, cupStage }: { competition: string; cupStage: string | null }) {
  const tc = useTranslations("competition")
  const ts = useTranslations("cupStage")
  const isCup = competition === "CUP"
  return (
    <span
      className={`inline-block text-xs font-medium rounded-full px-2 py-0.5 border ${
        isCup ? "border-accent-3 text-accent bg-accent-tint/30" : "border-line-2 text-muted"
      }`}
    >
      {isCup ? `${tc("CUP")}${cupStage ? ` · ${ts(cupStage as Parameters<typeof ts>[0])}` : ""}` : tc("LEAGUE")}
    </span>
  )
}
