"use client"

import Link from "next/link"
import { useTranslations } from "next-intl"
import { UserAvatar } from "@/components/UserAvatar"
import { pairKey, type PairChances } from "@/lib/pair-key"
import { duelColors, type ColorId } from "@/lib/player-colors"

export type { PairChances }

export interface H2HPairingData {
  contestantAId: string
  contestantAName: string
  contestantALogoUrl: string | null
  contestantBId: string
  contestantBName: string
  contestantBLogoUrl: string | null
  correctA: number
  correctB: number
}


// Each pairing is a tappable row that opens the matchup page (form, meetings, chances).
export function H2HScoreline({
  pairings,
  viewerId,
  roundId,
  chances,
  colors = {},
}: {
  pairings: H2HPairingData[]
  viewerId: string
  roundId: string
  chances?: PairChances
  colors?: Record<string, ColorId>
}) {
  const t = useTranslations("matchup")
  if (pairings.length === 0) return null

  return (
    <div className="space-y-1.5">
      {pairings.map((p) => {
        const isViewer = p.contestantAId === viewerId || p.contestantBId === viewerId
        const c = chances?.[pairKey(p.contestantAId, p.contestantBId)]
        const ca = colors[p.contestantAId]
        const cb = colors[p.contestantBId]
        const [colA, colB] = ca && cb ? duelColors(ca, cb) : ["var(--home)", "var(--away)"]
        const ring = (col: string) => (c ? { boxShadow: `0 0 0 2px ${col}` } : undefined)
        return (
          <Link
            key={`${p.contestantAId}-${p.contestantBId}`}
            href={`/rounds/${roundId}/vs/${p.contestantAId}/${p.contestantBId}`}
            className={`group block rounded-xl border px-3.5 py-2.5 text-sm transition-colors ${
              isViewer ? "border-accent-3/70 bg-surface" : "border-line bg-surface/60 hover:border-line-3"
            }`}
          >
            <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
              <span className="flex items-center justify-end gap-2 min-w-0">
                <span className={`text-right leading-tight line-clamp-2 break-words ${p.contestantAId === viewerId ? "text-accent font-semibold" : "text-fg-2"}`}>
                  {p.contestantAName}
                </span>
                <span className="inline-flex rounded-md" style={ring(colA)}>
                  <UserAvatar logoUrl={p.contestantALogoUrl} displayName={p.contestantAName} size={28} />
                </span>
              </span>
              <span className={`font-mono font-bold text-base px-2 tabular ${isViewer ? "text-accent" : "text-fg"}`}>
                {p.correctA}<span className="text-subtle">:</span>{p.correctB}
              </span>
              <span className="flex items-center gap-2 min-w-0">
                <span className="inline-flex rounded-md" style={ring(colB)}>
                  <UserAvatar logoUrl={p.contestantBLogoUrl} displayName={p.contestantBName} size={28} />
                </span>
                <span className={`leading-tight line-clamp-2 break-words ${p.contestantBId === viewerId ? "text-accent font-semibold" : "text-fg-2"}`}>
                  {p.contestantBName}
                </span>
              </span>
            </div>
            {c && (
              <div className="mt-2.5">
                <span className="flex h-1.5 rounded-full overflow-hidden bg-surface-2">
                  <span style={{ width: `${c.win}%`, backgroundColor: colA }} />
                  <span className="bg-surface-4" style={{ width: `${c.draw}%` }} />
                  <span style={{ width: `${c.loss}%`, backgroundColor: colB }} />
                </span>
                <span className="mt-1 grid grid-cols-3 text-[10px] font-mono text-subtle">
                  <span className="font-bold" style={{ color: colA }}>{c.win}%</span>
                  <span className="text-center">{t("draw")} {c.draw}%</span>
                  <span className="text-right">
                    <span className="font-bold" style={{ color: colB }}>{c.loss}%</span> <span className="text-subtle group-hover:text-accent transition-colors" aria-hidden>›</span>
                  </span>
                </span>
              </div>
            )}
          </Link>
        )
      })}
    </div>
  )
}
