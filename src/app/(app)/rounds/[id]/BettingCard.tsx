"use client"

import { useState } from "react"
import { useTranslations } from "next-intl"
import { UserAvatar } from "@/components/UserAvatar"
import { TeamLogo } from "@/components/TeamLogo"
import { TeamHistoryPanel, type HistoryType } from "@/components/TeamHistoryPanel"
import { MarketOutcomes, MARKET_ORDER, HIDDEN_MARKETS, MIN_COEF, describeSelection, shortSelection, type Outcome } from "./MarketOutcomes"

interface Market {
  key: string
  outcomes: Outcome[]
}

interface OddsData {
  [marketKey: string]: Market
}

interface Match {
  id: string
  homeTeam: string
  awayTeam: string
  startTime: Date | string
  homeScore: number | null
  awayScore: number | null
  status: string
  competition: string | null
  oddsSnapshot: { oddsData: unknown } | null
}

interface Bet {
  id: string
  marketType: string
  selection: string
  line: number | null
  coefficient: number
  isWinner: boolean | null
}

interface BetWithUser extends Bet {
  userId: string
  revealed?: boolean
  user: { username: string; nickname: string | null; logoUrl: string | null }
}


interface Participant {
  userId: string
  username: string
  nickname: string | null
  logoUrl: string | null
}

interface Pairing {
  contestantAId: string
  contestantAName: string
  contestantALogoUrl: string | null
  contestantBId: string
  contestantBName: string
  contestantBLogoUrl: string | null
}

// Keeps the selected market tab visible inside the horizontal tab strip (no page scroll).
function centerInScroller(el: HTMLButtonElement | null) {
  const scroller = el?.closest(".overflow-x-auto") as HTMLElement | null
  if (!el || !scroller) return
  const delta = el.getBoundingClientRect().left - scroller.getBoundingClientRect().left
  scroller.scrollLeft += delta - (scroller.clientWidth - el.clientWidth) / 2
}

export function BettingCard({
  match,
  existingBet,
  allBets,
  currentUserId,
  currentUsername,
  isBettingOpen,
  isResults,
  liveScore,
  teamLogoMap = {},
  participants = [],
  pairings = [],
  onBetPlaced,
}: {
  match: Match
  existingBet: Bet | null
  allBets: BetWithUser[]
  currentUserId: string
  currentUsername: string
  isBettingOpen: boolean
  isResults: boolean
  liveScore?: {
    homeScore: number
    awayScore: number
    statusName: string
    events: { minute: number; team: string; scorerName: string | null; eventType: string }[]
  } | null
  teamLogoMap?: Record<string, string>
  participants?: Participant[]
  pairings?: Pairing[]
  onBetPlaced?: (matchId: string) => void
}) {
  const t = useTranslations("betting")
  const tu = useTranslations("betting.ui")
  const ts = useTranslations("betting.short")

  const [selectedMarket, setSelectedMarket] = useState<string>(
    existingBet?.marketType ?? "h2h"
  )
  const [selectedOutcome, setSelectedOutcome] = useState<Outcome | null>(null)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(!!existingBet)
  const [currentBet, setCurrentBet] = useState<Bet | null>(existingBet)
  const [localAllBets, setLocalAllBets] = useState<BetWithUser[]>(allBets)
  const [error, setError] = useState("")
  const [historyView, setHistoryView] = useState<HistoryType | null>(null)

  function marketLabel(key: string): string {
    const knownKeys = ["h2h", "double_chance", "btts", "totals", "team_totals", "h2h_h1", "spreads", "player_first_goalscorer", "goals_interval", "combo_dc_total", "result_and_total", "combo_dc_interval", "combo_h2h_interval", "to_qualify", "legacy", "first_goal", "correct_score"] as const
    if ((knownKeys as readonly string[]).includes(key)) {
      return t(`markets.${key}` as `markets.${typeof knownKeys[number]}`)
    }
    return key
  }

  const odds = match.oddsSnapshot?.oddsData as OddsData | null
  const markets = odds
    ? [...Object.values(odds)]
        .filter((m) => m.outcomes?.length && !HIDDEN_MARKETS.has(m.key))
        .sort((a, b) => {
          const ia = MARKET_ORDER.indexOf(a.key)
          const ib = MARKET_ORDER.indexOf(b.key)
          return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib)
        })
    : []
  const activeMarket = markets.find((m) => m.key === selectedMarket) ?? markets[0]

  const matchStarted = new Date() >= new Date(match.startTime)
  const canBet = isBettingOpen && !matchStarted

  async function placeBet() {
    if (!selectedOutcome) return
    if (selectedOutcome.price < MIN_COEF) {
      setError(t("minCoefError"))
      return
    }
    setSaving(true)
    setError("")

    const payload = {
      matchId: match.id,
      marketType: activeMarket?.key ?? selectedMarket,
      selection: selectedOutcome.name,
      line: selectedOutcome.point ?? null,
      coefficient: selectedOutcome.price,
    }

    const method = currentBet ? "PATCH" : "POST"
    const body = currentBet ? { betId: currentBet.id, ...payload } : payload

    const res = await fetch("/api/bets", {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    })

    setSaving(false)
    if (!res.ok) {
      const text = await res.text()
      setError(text)
      return
    }
    const bet = await res.json()
    setCurrentBet(bet)
    setSaved(true)
    setSelectedOutcome(null)
    const betWithUser: BetWithUser = {
      ...bet,
      userId: currentUserId,
      user: { username: currentUsername, nickname: null },
    }
    setLocalAllBets((prev) => {
      const idx = prev.findIndex((b) => b.userId === currentUserId)
      if (idx >= 0) {
        return prev.map((b, i) => i === idx ? { ...b, ...bet } : b)
      }
      return [...prev, betWithUser]
    })
    onBetPlaced?.(match.id)
  }

  const winIndicator = currentBet?.isWinner === true
    ? "border-yellow-400 bg-accent-tint/20"
    : currentBet?.isWinner === false
    ? "border-danger-line bg-danger-tint/20"
    : "border-line"

  const betsByUserId = new Map(localAllBets.map((b) => [b.userId, b]))
  const rosterRows = participants.length > 0
    ? participants.map((p) => ({
        userId: p.userId,
        displayName: p.nickname ?? p.username,
        logoUrl: p.logoUrl,
        bet: betsByUserId.get(p.userId) ?? null,
      }))
    : localAllBets.map((b) => ({
        userId: b.userId,
        displayName: b.user.nickname ?? b.user.username,
        logoUrl: b.user.logoUrl,
        bet: b,
      }))

  // One compact cell per player: avatar · "П1" · 1.90 · result dot. Full wording on hover.
  function BetCell({ bet, logoUrl, name, isYou, align }: { bet: BetWithUser | null; logoUrl: string | null; name: string; isYou: boolean; align: "left" | "right" }) {
    const pick = bet && bet.revealed !== false
      ? shortSelection(bet.marketType, { name: bet.selection, point: bet.line }, ts)
      : null
    const full = bet && bet.revealed !== false
      ? `${name}: ${marketLabel(bet.marketType)} — ${describeSelection(bet.marketType, { name: bet.selection, point: bet.line }, match.homeTeam, match.awayTeam, tu)} @ ${bet.coefficient.toFixed(2)}`
      : name
    const dot = bet?.isWinner === true ? "bg-win" : bet?.isWinner === false ? "bg-loss" : null
    return (
      <div title={full} className={`flex items-center gap-1.5 min-w-0 ${align === "right" ? "flex-row-reverse text-right" : ""}`}>
        <span className={`inline-flex flex-shrink-0 rounded-md ${isYou ? "ring-2 ring-accent" : ""}`}>
          <UserAvatar logoUrl={logoUrl} displayName={name} size={22} />
        </span>
        {!bet ? (
          <span className="text-faint text-[11px] italic whitespace-nowrap">{t("noBetShort")}</span>
        ) : pick === null ? (
          <span className="text-success text-[11px] whitespace-nowrap">✓ {t("betPlaced")}</span>
        ) : (
          <>
            <span className={`text-xs font-medium leading-tight break-words min-w-0 ${bet.isWinner === false ? "text-subtle line-through decoration-loss/60" : "text-fg-2"}`}>{pick}</span>
            <span className="font-mono text-xs text-muted flex-shrink-0">{bet.coefficient.toFixed(2)}</span>
            {dot && <span className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${dot}`} />}
          </>
        )}
      </div>
    )
  }

  return (
    <div className={`bg-surface border rounded-xl p-5 ${winIndicator}`}>
      {/* Match header */}
      <div className="flex items-center justify-between mb-4">
        <div>
          <p className="font-semibold text-base text-fg flex items-center gap-2 flex-wrap">
            <span className="flex items-center gap-1.5">
              <TeamLogo name={match.homeTeam} size={20} logoUrl={teamLogoMap[match.homeTeam.toLowerCase()]} />
              {match.homeTeam}
            </span>
            <span className="text-subtle">vs</span>
            <span className="flex items-center gap-1.5">
              <TeamLogo name={match.awayTeam} size={20} logoUrl={teamLogoMap[match.awayTeam.toLowerCase()]} />
              {match.awayTeam}
            </span>
          </p>
          <p className="text-xs text-muted mt-0.5" suppressHydrationWarning>
            {new Date(match.startTime).toLocaleString("uk-UA", {
              weekday: "short",
              day: "numeric",
              month: "short",
              hour: "2-digit",
              minute: "2-digit",
            })}
          </p>
        </div>
        {match.status === "FINAL" && match.homeScore !== null && (
          <div className="text-right">
            <p className="text-2xl font-bold">
              {match.homeScore} : {match.awayScore}
            </p>
            {currentBet && (
              <p
                className={`text-sm font-semibold mt-0.5 ${
                  currentBet.isWinner === true
                    ? "text-accent"
                    : currentBet.isWinner === false
                    ? "text-danger"
                    : "text-muted"
                }`}
              >
                {currentBet.isWinner === true
                  ? t("won", { coef: currentBet.coefficient.toFixed(2) })
                  : currentBet.isWinner === false
                  ? t("lost")
                  : t("pending")}
              </p>
            )}
          </div>
        )}
        {!isResults && liveScore && (
          <div className="text-right">
            <p className="text-2xl font-bold tabular-nums">
              {liveScore.homeScore} : {liveScore.awayScore}
            </p>
            <p className="text-xs text-success mt-0.5 animate-pulse">
              {liveScore.statusName}
            </p>
            {liveScore.events.length > 0 && (
              <div className="mt-1.5 space-y-0.5">
                {liveScore.events.map((ev, i) => (
                  <p key={i} className="text-xs text-muted text-right flex items-center justify-end gap-1">
                    <span className="text-subtle">{ev.minute}&apos;</span>
                    <TeamLogo
                      name={ev.team === "home" ? match.homeTeam : match.awayTeam}
                      size={14}
                      logoUrl={teamLogoMap[(ev.team === "home" ? match.homeTeam : match.awayTeam).toLowerCase()]}
                    />
                    <span className={ev.team === "home" ? "text-home" : "text-away"}>
                      {ev.team === "home" ? match.homeTeam : match.awayTeam}
                    </span>
                    {ev.scorerName ?? "—"}
                    {ev.eventType === "Own Goal" && <span className="text-subtle"> (OG)</span>}
                    {ev.eventType === "Penalty" && <span className="text-subtle"> (P)</span>}
                  </p>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* History buttons */}
      <div className="flex items-center gap-1.5 mb-3 flex-wrap">
        {[
          { type: "home" as HistoryType, label: match.homeTeam },
          { type: "away" as HistoryType, label: match.awayTeam },
          { type: "h2h" as HistoryType, label: "H2H" },
        ].map(({ type, label }) => (
          <button
            key={type}
            onClick={() => setHistoryView(historyView === type ? null : type)}
            className={`text-xs px-2 py-0.5 rounded border transition-colors ${
              historyView === type
                ? "border-line-4 text-fg-2 bg-surface-2"
                : "border-line-2 text-subtle hover:border-line-3 hover:text-fg-3"
            }`}
          >
            {label}
          </button>
        ))}
      </div>
      {historyView && (
        <TeamHistoryPanel
          home={match.homeTeam}
          away={match.awayTeam}
          type={historyView}
          competition={match.competition}
          teamLogoMap={teamLogoMap}
        />
      )}

      {/* Current bet info (read-only) */}
      {currentBet && (
        <div className="mb-3 flex items-center gap-2 text-sm">
          <span className="bg-surface-2 rounded px-2 py-0.5 text-fg-3">
            {marketLabel(currentBet.marketType)}
          </span>
          <span className="font-medium">
            {describeSelection(currentBet.marketType, { name: currentBet.selection, point: currentBet.line }, match.homeTeam, match.awayTeam, tu)}
          </span>
          <span className="ml-auto text-accent font-semibold">
            {currentBet.coefficient.toFixed(2)}
          </span>
        </div>
      )}

      {/* Betting UI */}
      {canBet && (
        <div className="space-y-3">
          {/* Market tabs: horizontal scroller, like a bookmaker's market bar */}
          <div className="-mx-5 px-5 overflow-x-auto no-scrollbar">
            <div className="flex gap-1.5 w-max">
              {markets.map((m) => {
                const active = activeMarket?.key === m.key
                return (
                  <button
                    key={m.key}
                    type="button"
                    ref={active ? centerInScroller : undefined}
                    onClick={() => {
                      setSelectedMarket(m.key)
                      setSelectedOutcome(null)
                    }}
                    className={`text-xs font-medium whitespace-nowrap px-3 py-1.5 rounded-full border transition-colors ${
                      active
                        ? "bg-fg text-page border-fg"
                        : "border-line-2 text-muted hover:text-fg-2 hover:border-line-4"
                    }`}
                  >
                    {marketLabel(m.key)}
                  </button>
                )
              })}
            </div>
          </div>

          {activeMarket && (
            <div className="rounded-xl bg-surface-2/30 border border-line p-3">
              <MarketOutcomes
                key={activeMarket.key}
                marketKey={activeMarket.key}
                outcomes={activeMarket.outcomes}
                homeTeam={match.homeTeam}
                awayTeam={match.awayTeam}
                selected={selectedOutcome}
                onSelect={setSelectedOutcome}
              />
            </div>
          )}

          {error && <p className="text-danger text-sm">{error}</p>}

          {selectedOutcome && (
            <button
              onClick={placeBet}
              disabled={saving}
              className="w-full bg-yellow-400 hover:bg-yellow-300 disabled:opacity-50 text-black font-bold rounded-lg py-2 text-sm transition-colors"
            >
              {saving
                ? t("saving")
                : currentBet
                ? t("updateBet", { name: describeSelection(activeMarket?.key ?? selectedMarket, selectedOutcome, match.homeTeam, match.awayTeam, tu), price: selectedOutcome.price.toFixed(2) })
                : t("placeBet", { name: describeSelection(activeMarket?.key ?? selectedMarket, selectedOutcome, match.homeTeam, match.awayTeam, tu), price: selectedOutcome.price.toFixed(2) })}
            </button>
          )}
        </div>
      )}

      {matchStarted && !isResults && !currentBet && (
        <p className="text-sm text-subtle mt-2">{t("matchStarted")}</p>
      )}
      {!canBet && match.status !== "FINAL" && currentBet && matchStarted && (
        <p className="text-sm text-subtle mt-2">{t("waitingResult")}</p>
      )}

      {pairings.length > 0 ? (
        <div className="mt-4 border-t border-line pt-3 divide-y divide-line/60">
          {pairings.map((p) => {
            const isYourRow = p.contestantAId === currentUserId || p.contestantBId === currentUserId
            return (
              <div
                key={`${p.contestantAId}-${p.contestantBId}`}
                className={`flex items-center gap-2.5 py-2 px-2 rounded-lg ${isYourRow ? "bg-accent-tint/10" : ""}`}
              >
                <div className="flex-1 min-w-0">
                  <BetCell bet={betsByUserId.get(p.contestantAId) ?? null} logoUrl={p.contestantALogoUrl} name={p.contestantAName} isYou={p.contestantAId === currentUserId} align="left" />
                </div>
                <span className="w-px h-4 bg-line-2 flex-none" aria-hidden />
                <div className="flex-1 min-w-0">
                  <BetCell bet={betsByUserId.get(p.contestantBId) ?? null} logoUrl={p.contestantBLogoUrl} name={p.contestantBName} isYou={p.contestantBId === currentUserId} align="right" />
                </div>
              </div>
            )
          })}
        </div>
      ) : rosterRows.length > 0 ? (
        <div className="mt-4 border-t border-line pt-3 divide-y divide-line/60">
          {rosterRows.map((row) => (
            <div key={row.userId} className="py-2 flex items-center gap-3">
              <span className={`text-xs w-24 truncate ${row.userId === currentUserId ? "text-accent font-semibold" : "text-fg-3"}`}>{row.displayName}</span>
              <div className="flex-1 min-w-0">
                <BetCell bet={row.bet} logoUrl={row.logoUrl} name={row.displayName} isYou={row.userId === currentUserId} align="left" />
              </div>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  )
}
