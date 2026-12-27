"use client"

import { useState } from "react"
import Link from "next/link"
import { useTranslations } from "next-intl"
import { UserAvatar } from "@/components/UserAvatar"
import { pairKey, type PairChances } from "@/lib/pair-key"
import { duelColors, type ColorId } from "@/lib/player-colors"
import { ChanceChart } from "./ChanceChart"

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


// Each pairing is a tappable row that unfolds the chart of its chances, with a link to the
// matchup page (form, meetings, how each pick is doing).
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
  const [openKey, setOpenKey] = useState<string | null>(null)
  if (pairings.length === 0) return null

  return (
    <div className="space-y-1.5">
      {pairings.map((p) => {
        const isViewer = p.contestantAId === viewerId || p.contestantBId === viewerId
        const key = pairKey(p.contestantAId, p.contestantBId)
        const isOpen = openKey === key
        const c = chances?.[key]
        const ca = colors[p.contestantAId]
        const cb = colors[p.contestantBId]
        const [colA, colB] = ca && cb ? duelColors(ca, cb) : ["var(--home)", "var(--away)"]
        const ring = (col: string) => (c ? { boxShadow: `0 0 0 2px ${col}` } : undefined)
        return (
          <div
            key={key}
            className={`rounded-xl border text-sm transition-colors ${
              isViewer ? "border-accent-3/70 bg-surface" : "border-line bg-surface/60 hover:border-line-3"
            }`}
          >
          <button
            type="button"
            onClick={() => setOpenKey(isOpen ? null : key)}
            aria-expanded={isOpen}
            aria-controls={`duel-${key}`}
            className="group block w-full cursor-pointer px-3.5 py-2.5 text-left"
          >
            <span className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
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
            </span>
            {c && (
              <span className="mt-2.5 block">
                <span className="flex h-1.5 rounded-full overflow-hidden bg-surface-2">
                  <span style={{ width: `${c.win}%`, backgroundColor: colA }} />
                  <span className="bg-surface-4" style={{ width: `${c.draw}%` }} />
                  <span style={{ width: `${c.loss}%`, backgroundColor: colB }} />
                </span>
                <span className="mt-1 grid grid-cols-3 text-[10px] font-mono text-subtle">
                  <span className="font-bold" style={{ color: colA }}>{c.win}%</span>
                  <span className="text-center">{t("draw")} {c.draw}%</span>
                  <span className="text-right">
                    <span className="font-bold" style={{ color: colB }}>{c.loss}%</span> <Chevron open={isOpen} />
                  </span>
                </span>
              </span>
            )}
            {!c && <span className="mt-1.5 block text-center text-base leading-none"><Chevron open={isOpen} /></span>}
          </button>
          {isOpen && (
            <div id={`duel-${key}`} className="border-t border-line px-3.5 pb-3 pt-3">
              <ChanceChart
                roundId={roundId}
                a={{ id: p.contestantAId, name: p.contestantAName, color: colA }}
                b={{ id: p.contestantBId, name: p.contestantBName, color: colB }}
              />
              <Link
                href={`/rounds/${roundId}/vs/${p.contestantAId}/${p.contestantBId}`}
                className="mt-3 block rounded-lg border border-line px-3 py-2 text-center text-xs text-fg-2 transition-colors hover:border-line-3 hover:text-accent"
              >
                {t("openDuel")} ›
              </Link>
            </div>
          )}
          </div>
        )
      })}
    </div>
  )
}

function Chevron({ open }: { open: boolean }) {
  return (
    <span
      aria-hidden
      className={`inline-block text-subtle transition group-hover:text-accent ${open ? "-rotate-90" : "rotate-90"}`}
    >
      ›
    </span>
  )
}
