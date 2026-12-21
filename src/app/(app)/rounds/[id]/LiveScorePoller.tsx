"use client"

import { useCallback, useEffect, useState } from "react"
import { useTranslations } from "next-intl"
import { BettingCard } from "./BettingCard"
import type { ColorId } from "@/lib/player-colors"
import { H2HScoreline, type H2HPairingData, type PairChances } from "./H2HScoreline"

interface GoalEvent {
  minute: number
  team: string
  scorerName: string | null
  eventType: string
}

interface LiveScore {
  matchId: string
  homeScore: number
  awayScore: number
  statusName: string
  events: GoalEvent[]
}

type BettingCardProps = React.ComponentProps<typeof BettingCard>

interface MatchEntry {
  match: BettingCardProps["match"]
  existingBet: BettingCardProps["existingBet"]
  allBets: BettingCardProps["allBets"]
}

interface SharedProps {
  currentUserId: string
  currentUsername: string
  isBettingOpen: boolean
  isResults: boolean
  teamLogoMap: Record<string, string>
  participants: { userId: string; username: string; nickname: string | null; logoUrl: string | null }[]
  pairings: H2HPairingData[]
}

export interface RoundFact {
  icon: string
  text: string
}

interface Props {
  roundId: string
  entries: MatchEntry[]
  shared: SharedProps
  initialH2H: H2HPairingData[]
  chances?: PairChances
  colors?: Record<string, ColorId>
  facts?: RoundFact[]
}

const POLL_INTERVAL = 30_000

export function LiveScorePoller({ roundId, entries, shared, initialH2H, chances, facts, colors }: Props) {
  const t = useTranslations("round")
  const [liveScores, setLiveScores] = useState<Record<string, LiveScore>>({})
  const [h2h, setH2h] = useState<H2HPairingData[]>(initialH2H)
  const [liveChances, setLiveChances] = useState<PairChances | undefined>(chances)
  const [bettedMatchIds, setBettedMatchIds] = useState<Set<string>>(
    () => new Set(entries.filter((e) => e.existingBet).map((e) => e.match.id))
  )

  const handleBetPlaced = useCallback((matchId: string) => {
    setBettedMatchIds((prev) => new Set(prev).add(matchId))
  }, [])

  const now = Date.now()
  const bettableMatchIds = entries
    .filter((e) => new Date(e.match.startTime).getTime() > now)
    .map((e) => e.match.id)
  const totalBettable = bettableMatchIds.length
  const bettedCount = bettableMatchIds.filter((id) => bettedMatchIds.has(id)).length
  const allBetted = bettedCount === totalBettable
  const showProgress = shared.isBettingOpen && totalBettable > 0

  useEffect(() => {
    if (!showProgress || allBetted) return
    function handleBeforeUnload(e: BeforeUnloadEvent) {
      e.preventDefault()
      e.returnValue = ""
    }
    window.addEventListener("beforeunload", handleBeforeUnload)
    return () => window.removeEventListener("beforeunload", handleBeforeUnload)
  }, [showProgress, allBetted])

  useEffect(() => {
    if (!showProgress || allBetted) return
    function handleClick(e: MouseEvent) {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
      const anchor = (e.target as HTMLElement)?.closest?.("a")
      if (!anchor) return
      const href = anchor.getAttribute("href")
      if (!href || href.startsWith("#") || anchor.target === "_blank") return
      const url = new URL(href, window.location.href)
      if (url.origin !== window.location.origin || url.pathname === window.location.pathname) return
      if (!window.confirm(t("leaveWarning", { count: bettedCount, total: totalBettable }))) {
        e.preventDefault()
      }
    }
    document.addEventListener("click", handleClick, true)
    return () => document.removeEventListener("click", handleClick, true)
  }, [showProgress, allBetted, bettedCount, totalBettable, t])

  useEffect(() => {
    let cancelled = false

    async function poll() {
      try {
        const res = await fetch(`/api/rounds/${roundId}/live-scores`)
        if (!res.ok || cancelled) return
        const data: { scores: LiveScore[]; h2h: H2HPairingData[]; chances?: PairChances } = await res.json()
        setLiveScores(Object.fromEntries(data.scores.map((s) => [s.matchId, s])))
        setH2h(data.h2h)
        if (data.chances && Object.keys(data.chances).length > 0) setLiveChances(data.chances)
      } catch {
        // silent — stale scores are fine
      }
    }

    poll()
    const timer = setInterval(poll, POLL_INTERVAL)
    return () => {
      cancelled = true
      clearInterval(timer)
    }
  }, [roundId])

  return (
    <div className="space-y-4">
      <H2HScoreline pairings={h2h} viewerId={shared.currentUserId} roundId={roundId} chances={liveChances} colors={colors} />
      {showProgress && (
        <div
          className={`flex items-center justify-between rounded-lg border px-4 py-2.5 text-sm ${
            allBetted
              ? "border-success-line bg-success-tint/20 text-success"
              : "border-yellow-800 bg-accent-tint/10 text-accent"
          }`}
        >
          <span>
            {allBetted
              ? t("allBetted")
              : t("betsProgress", { count: bettedCount, total: totalBettable })}
          </span>
          <div className="flex items-center gap-1.5" aria-hidden="true">
            {bettableMatchIds.map((id) => (
              <span
                key={id}
                className={`h-1.5 w-4 rounded-full ${
                  bettedMatchIds.has(id) ? "bg-green-400" : "bg-surface-3"
                }`}
              />
            ))}
          </div>
        </div>
      )}
      {entries.map(({ match, existingBet, allBets }) => (
        <BettingCard
          key={match.id}
          match={match}
          existingBet={existingBet}
          allBets={allBets}
          liveScore={liveScores[match.id] ?? null}
          onBetPlaced={handleBetPlaced}
          {...shared}
        />
      ))}
      {facts && facts.length > 0 && (
        <div className="space-y-1.5 pt-2">
          {facts.map((f, i) => (
            <div key={i} className="flex gap-2.5 rounded-xl border border-accent-3/40 bg-accent-tint/15 px-3.5 py-2.5 text-sm text-fg-2">
              <span aria-hidden>{f.icon}</span>
              <span>{f.text}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
