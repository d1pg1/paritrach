import { useTranslations } from "next-intl"
import type { FormResult } from "@/lib/matchup-data"

const COLORS: Record<FormResult, string> = {
  W: "bg-win text-white",
  D: "bg-draw text-black",
  L: "bg-loss text-white",
}

// Flashscore-style result square: green win, amber draw, red loss.
export function FormBadge({ result, size = 22 }: { result: FormResult; size?: number }) {
  const t = useTranslations("form")
  return (
    <span
      style={{ width: size, height: size, fontSize: Math.round(size * 0.55) }}
      className={`inline-grid place-items-center rounded-[5px] font-bold leading-none flex-shrink-0 ${COLORS[result]}`}
      title={t(`long.${result}`)}
    >
      {t(`short.${result}`)}
    </span>
  )
}

/** Oldest → newest left to right, newest last like Flashscore; pass newest-first. */
export function FormStrip({ results, size, emptyLabel }: { results: FormResult[]; size?: number; emptyLabel?: string }) {
  if (results.length === 0) return <span className="text-xs text-subtle">{emptyLabel ?? "—"}</span>
  return (
    <span className="inline-flex gap-1">
      {[...results].reverse().map((r, i) => (
        <FormBadge key={i} result={r} size={size} />
      ))}
    </span>
  )
}

/** Win/loss dots for individual picks (no draws there). */
export function PickDots({ picks }: { picks: boolean[] }) {
  return (
    <span className="inline-flex gap-[3px]">
      {picks.map((w, i) => (
        <span key={i} className={`w-2 h-2 rounded-full ${w ? "bg-win" : "bg-loss"}`} />
      ))}
    </span>
  )
}
