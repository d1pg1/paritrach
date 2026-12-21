import { auth } from "@/lib/auth"
import { db } from "@/lib/db"
import { getLocale, getTranslations } from "next-intl/server"
import { notFound } from "next/navigation"
import Link from "next/link"
import { UserAvatar } from "@/components/UserAvatar"
import { TeamLogo } from "@/components/TeamLogo"
import { FormBadge, PickDots } from "@/components/Form"
import { getAllMeetings, getAllSettledBets, meetingsFor, record, type PlayerMeeting } from "@/lib/matchup-data"
import { computePairOutlook } from "@/lib/matchup"
import { FORM_WINDOW } from "@/lib/matchup-model"
import { getTeamLogoMap } from "@/lib/team-logo-resolver"
import { loadOutlookMatches } from "@/lib/round-chances"
import { getPlayerColors } from "@/lib/player-colors-server"
import { duelColors } from "@/lib/player-colors"

function pct(r: { wins: number; settled: number }) {
  return r.settled > 0 ? `${Math.round((r.wins / r.settled) * 100)}%` : "—"
}

// Player A is the left column, player B the right; the page re-points the home/away colour
// tokens at each player's own colour, so every "home"/"away" class below shows their colour.
const SIDE = {
  a: { text: "text-home", bg: "bg-home", ring: "ring-home" },
  b: { text: "text-away", bg: "bg-away", ring: "ring-away" },
} as const

export default async function MatchupPage({ params }: { params: Promise<{ id: string; a: string; b: string }> }) {
  const { id, a, b } = await params
  const session = await auth()
  if (!session?.user) return null

  const t = await getTranslations("matchup")
  const locale = await getLocale()

  const [round, users, allBets, allMeetings, outlookMatches, colors] = await Promise.all([
    db.round.findUnique({
      where: { id },
      select: {
        id: true,
        name: true,
        status: true,
        seasonId: true,
        matches: {
          where: { isEligible: true },
          orderBy: { startTime: "asc" },
          select: {
            id: true,
            homeTeam: true,
            awayTeam: true,
            homeScore: true,
            awayScore: true,
            bets: { where: { userId: { in: [a, b] } }, select: { userId: true, isWinner: true } },
          },
        },
      },
    }),
    db.user.findMany({ where: { id: { in: [a, b] } }, select: { id: true, username: true, nickname: true, logoUrl: true } }),
    getAllSettledBets(),
    getAllMeetings(),
    loadOutlookMatches(id, [a, b]),
    getPlayerColors(),
  ])
  if (!round || users.length !== 2) notFound()

  const userA = users.find((u) => u.id === a)!
  const userB = users.find((u) => u.id === b)!
  const nameA = userA.nickname ?? userA.username
  const nameB = userB.nickname ?? userB.username
  const finished = round.status === "RESULTS"

  const outlook = computePairOutlook({
    aId: a,
    bId: b,
    matches: outlookMatches,
    allBets,
    allMeetings,
    seasonId: round.seasonId,
    roundMatchIds: new Set(round.matches.map((m) => m.id)),
  })

  // Shown numbers include every settled bet (also this round's), so "last 15" matches what
  // players see elsewhere. The model itself excludes this round to avoid double counting.
  const shown = (userId: string) => {
    const mine = allBets.filter((x) => x.userId === userId)
    return {
      season: record(round.seasonId ? mine.filter((x) => x.seasonId === round.seasonId) : []),
      recent: record(mine.slice(-FORM_WINDOW)),
      allTime: record(mine),
      last5: mine.slice(-5).map((x) => x.isWinner as boolean),
    }
  }
  const statsA = shown(a)
  const statsB = shown(b)

  const teamLogoMap = await getTeamLogoMap(round.matches.flatMap((m) => [m.homeTeam, m.awayTeam]))
  const correctA = round.matches.filter((m) => m.bets.some((x) => x.userId === a && x.isWinner === true)).length
  const correctB = round.matches.filter((m) => m.bets.some((x) => x.userId === b && x.isWinner === true)).length

  const formA = meetingsFor(allMeetings, a).filter((m) => m.roundId !== round.id)
  const formB = meetingsFor(allMeetings, b).filter((m) => m.roundId !== round.id)
  const meetings = meetingsFor(allMeetings, a, { opponentId: b }).filter((m) => m.roundId !== round.id)

  const nameById = new Map<string, string>([[a, nameA], [b, nameB]])
  const opponentIds = [...new Set([...formA.slice(0, 5), ...formB.slice(0, 5)].map((m) => m.opponentId))]
  const opponents = await db.user.findMany({
    where: { id: { in: opponentIds } },
    select: { id: true, username: true, nickname: true },
  })
  for (const o of opponents) nameById.set(o.id, o.nickname ?? o.username)

  const fmtDate = (d: Date) => d.toLocaleDateString(locale, { day: "2-digit", month: "2-digit", year: "2-digit" })
  const { win, draw, loss } = outlook.percent
  const [colorA, colorB] = duelColors(colors[a], colors[b])
  const resultOfA = correctA > correctB ? "W" : correctA < correctB ? "L" : "D"

  return (
    <div className="max-w-2xl mx-auto" style={{ ["--home" as string]: colorA, ["--away" as string]: colorB }}>
      <Link href={`/rounds/${round.id}`} className="text-sm text-subtle hover:text-accent transition-colors">
        ← {round.name}
      </Link>

      {/* Scoreboard header: blue corner left, orange corner right */}
      <section className="mt-4 rounded-2xl border border-line bg-surface overflow-hidden">
        <div className="flex h-1">
          <span className="flex-1 bg-home" />
          <span className="flex-1 bg-away" />
        </div>
        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3 px-4 py-6">
          <Link href={`/players/${a}`} className="flex flex-col items-center gap-2 text-center min-w-0">
            <span className={`inline-flex rounded-md ring-2 ${SIDE.a.ring}`}>
              <UserAvatar logoUrl={userA.logoUrl} displayName={nameA} size={72} />
            </span>
            <span className="text-sm font-semibold leading-tight text-fg">{nameA}</span>
            <ResultDots results={formA.slice(0, 5).map((m) => m.result)} />
          </Link>
          <div className="text-center">
            <p className="font-display text-4xl font-extrabold tabular text-fg">
              {correctA}<span className="text-subtle mx-1">–</span>{correctB}
            </p>
            <p className="text-[11px] uppercase tracking-wider text-subtle mt-1">
              {finished ? t(`final.${resultOfA}`, { a: nameA, b: nameB }) : t("correctOf", { count: round.matches.length })}
            </p>
          </div>
          <Link href={`/players/${b}`} className="flex flex-col items-center gap-2 text-center min-w-0">
            <span className={`inline-flex rounded-md ring-2 ${SIDE.b.ring}`}>
              <UserAvatar logoUrl={userB.logoUrl} displayName={nameB} size={72} />
            </span>
            <span className="text-sm font-semibold leading-tight text-fg">{nameB}</span>
            <ResultDots results={formB.slice(0, 5).map((m) => m.result)} />
          </Link>
        </div>
      </section>

      {/* Win probability — only while the round can still change */}
      {!finished && (
        <section className="mt-4 rounded-2xl border border-line bg-surface p-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-fg">{t("chances")}</h2>
            {outlook.inPlay && (
              <span className="text-[10px] uppercase tracking-wider font-bold text-loss flex items-center gap-1">
                <span className="w-1.5 h-1.5 rounded-full bg-loss animate-pulse" /> {t("live")}
              </span>
            )}
          </div>
          <div className="mt-3 grid grid-cols-3 text-center">
            <div className="min-w-0">
              <p className="font-display text-2xl font-bold tabular text-fg">{win}%</p>
              <p className="text-xs text-muted truncate px-1"><span className="inline-block w-1.5 h-1.5 rounded-full bg-home mr-1 align-middle" />{nameA}</p>
            </div>
            <div>
              <p className="font-display text-2xl font-bold text-muted tabular">{draw}%</p>
              <p className="text-xs text-muted">{t("draw")}</p>
            </div>
            <div className="min-w-0">
              <p className="font-display text-2xl font-bold tabular text-fg">{loss}%</p>
              <p className="text-xs text-muted truncate px-1"><span className="inline-block w-1.5 h-1.5 rounded-full bg-away mr-1 align-middle" />{nameB}</p>
            </div>
          </div>
          <div className="mt-3 flex h-2 rounded-full overflow-hidden bg-surface-2">
            <div className={SIDE.a.bg} style={{ width: `${win}%` }} />
            <div className="bg-surface-4" style={{ width: `${draw}%` }} />
            <div className={SIDE.b.bg} style={{ width: `${loss}%` }} />
          </div>
          <p className="mt-3 text-xs text-subtle">
            {t("expected", { a: outlook.expectedA.toFixed(1), b: outlook.expectedB.toFixed(1) })}
          </p>
          <details className="mt-3 text-xs text-subtle">
            <summary className="cursor-pointer hover:text-fg-3">{t("howTitle")}</summary>
            <p className="mt-2 leading-relaxed">{t("howBody")}</p>
          </details>
        </section>
      )}

      {/* Side-by-side comparison */}
      <section className="mt-4 rounded-2xl border border-line bg-surface p-4">
        <h2 className="text-sm font-bold text-fg mb-3">{t("compare")}</h2>
        <div className="grid grid-cols-[1fr_auto_1fr] gap-y-2.5 gap-x-3 text-sm">
          <StatRow left={pct(statsA.season)} label={t("seasonHitRate")} right={pct(statsB.season)} />
          <StatRow left={pct(statsA.recent)} label={t("recentHitRate", { count: FORM_WINDOW })} right={pct(statsB.recent)} />
          <StatRow left={pct(statsA.allTime)} label={t("allTimeHitRate")} right={pct(statsB.allTime)} />
          <StatRow left={`${outlook.meetings.wins}`} label={t("h2hWins")} right={`${outlook.meetings.losses}`} />
          <span className="flex items-center"><PickDots picks={statsA.last5} /></span>
          <span className="text-xs text-subtle text-center self-center">{t("last5")}</span>
          <span className="flex items-center justify-end"><PickDots picks={statsB.last5} /></span>
        </div>
      </section>

      {/* Per-match: each player's pick chance + club history */}
      <section className="mt-4">
        <h2 className="text-sm font-bold text-fg mb-2">{t("byMatch")}</h2>
        <div className="space-y-2">
          {outlook.matches.map((m) => {
            const match = round.matches.find((x) => x.id === m.matchId)!
            const live = outlookMatches.find((x) => x.id === m.matchId)?.live?.state
            return (
              <div key={m.matchId} className="rounded-xl border border-line bg-surface p-3.5">
                <div className="flex items-center gap-2 text-sm font-medium text-fg-2">
                  <TeamLogo name={m.homeTeam} logoUrl={teamLogoMap[m.homeTeam.toLowerCase()]} size={18} />
                  <span className="truncate">{m.homeTeam}</span>
                  <span className="text-subtle">–</span>
                  <TeamLogo name={m.awayTeam} logoUrl={teamLogoMap[m.awayTeam.toLowerCase()]} size={18} />
                  <span className="truncate">{m.awayTeam}</span>
                  {live && !live.finished ? (
                    <span className="ml-auto flex items-center gap-1.5 font-mono font-bold text-fg">
                      <span className="text-[10px] text-loss animate-pulse">{Math.round(live.minute)}&apos;</span>
                      {live.homeScore}:{live.awayScore}
                    </span>
                  ) : match.homeScore !== null && match.awayScore !== null ? (
                    <span className="ml-auto font-mono font-bold text-fg">{match.homeScore}:{match.awayScore}</span>
                  ) : null}
                </div>
                <div className="mt-2.5 grid grid-cols-2 gap-2">
                  {(["a", "b"] as const).map((side) => {
                    const s = m[side]
                    const name = side === "a" ? nameA : nameB
                    return (
                      <div key={side} className="rounded-lg bg-surface-2/60 px-3 py-2 min-w-0">
                        <p className="text-xs text-fg-3 leading-tight truncate">{name}</p>
                        <div className="mt-1 flex items-center justify-between gap-2 min-h-[28px]">
                          <PickStateBadge state={s.state} p={s.p} t={t} />
                        </div>
                        <div className="mt-1.5 pt-1.5 border-t border-line space-y-0.5 text-[11px] leading-snug">
                          <ClubLine team={m.homeTeam} rec={s.home} t={t} />
                          <ClubLine team={m.awayTeam} rec={s.away} t={t} />
                        </div>
                      </div>
                    )
                  })}
                </div>
              </div>
            )
          })}
        </div>
        <p className="mt-2 text-[11px] text-subtle">{t("clubNote")}</p>
      </section>

      {/* Head-to-head history, written out so it's clear who won */}
      <section className="mt-6">
        <h2 className="text-sm font-bold text-fg mb-2">{t("meetings")}</h2>
        {meetings.length === 0 ? (
          <p className="text-sm text-subtle">{t("noMeetings")}</p>
        ) : (
          <>
            <div className="grid grid-cols-3 rounded-xl border border-line bg-surface text-center py-3 mb-2">
              <div className="min-w-0"><p className={`font-display text-xl font-bold ${SIDE.a.text}`}>{outlook.meetings.wins}</p><p className="text-[11px] text-subtle truncate px-1">{t("winsOf", { name: nameA })}</p></div>
              <div><p className="font-display text-xl font-bold text-muted">{outlook.meetings.draws}</p><p className="text-[11px] text-subtle">{t("draws")}</p></div>
              <div className="min-w-0"><p className={`font-display text-xl font-bold ${SIDE.b.text}`}>{outlook.meetings.losses}</p><p className="text-[11px] text-subtle truncate px-1">{t("winsOf", { name: nameB })}</p></div>
            </div>
            <div className="rounded-xl border border-line bg-surface divide-y divide-line overflow-hidden">
              {meetings.map((m) => (
                <Link key={m.roundId} href={`/rounds/${m.roundId}/vs/${a}/${b}`} className="block px-3.5 py-2.5 hover:bg-surface-2/50 transition-colors">
                  <div className="flex items-center justify-between text-[11px] text-subtle">
                    <span>{m.roundName} · {m.seasonName}</span>
                    <span className="font-mono">{fmtDate(m.date)}</span>
                  </div>
                  <div className="mt-1 grid grid-cols-[1fr_auto_1fr] items-center gap-2 text-sm">
                    <span className={`text-right truncate ${m.result === "W" ? `${SIDE.a.text} font-semibold` : "text-fg-3"}`}>{nameA}</span>
                    <span className="font-mono font-bold text-fg tabular px-1">{m.mine}:{m.theirs}</span>
                    <span className={`truncate ${m.result === "L" ? `${SIDE.b.text} font-semibold` : "text-fg-3"}`}>{nameB}</span>
                  </div>
                  <p className="mt-0.5 text-center text-[11px] text-subtle">
                    {m.result === "D" ? t("draw") : t("winnerIs", { name: m.result === "W" ? nameA : nameB })}
                  </p>
                </Link>
              ))}
            </div>
          </>
        )}
      </section>

      {/* Recent form of each player */}
      <section className="mt-6 grid sm:grid-cols-2 gap-6">
        {([[a, nameA, formA], [b, nameB, formB]] as const).map(([uid, name, form]) => (
          <div key={uid} className="min-w-0">
            <h2 className="text-sm font-bold mb-2 text-fg">{t("formOf")} {name}</h2>
            {form.length === 0 ? (
              <p className="text-sm text-subtle">{t("noMeetings")}</p>
            ) : (
              <FormList rows={form.slice(0, 5)} nameOf={(oid) => nameById.get(oid) ?? "?"} fmtDate={fmtDate} t={t} />
            )}
          </div>
        ))}
      </section>
    </div>
  )
}

type T = Awaited<ReturnType<typeof getTranslations<"matchup">>>

function StatRow({ left, label, right }: { left: string; label: string; right: string }) {
  // Neutral colours: the better side reads white, the other one dimmed.
  const l = parseFloat(left)
  const r = parseFloat(right)
  const cls = (me: number, other: number) =>
    Number.isNaN(me) || Number.isNaN(other) || me === other ? "text-fg-2" : me > other ? "text-fg" : "text-subtle"
  return (
    <>
      <span className={`font-mono font-semibold ${cls(l, r)}`}>{left}</span>
      <span className="text-xs text-subtle text-center self-center">{label}</span>
      <span className={`font-mono font-semibold text-right ${cls(r, l)}`}>{right}</span>
    </>
  )
}

function ResultDots({ results }: { results: ("W" | "D" | "L")[] }) {
  return (
    <span className="inline-flex gap-1">
      {results.map((r, i) => (
        <span key={i} className={`w-2 h-2 rounded-full ${r === "W" ? "bg-win" : r === "D" ? "bg-draw" : "bg-loss"} opacity-80`} />
      ))}
    </span>
  )
}

function ClubLine({ team, rec, t }: { team: string; rec: { wins: number; settled: number }; t: T }) {
  const good = rec.settled > 0 && rec.wins / rec.settled >= 0.6
  const bad = rec.settled > 0 && rec.wins / rec.settled < 0.4
  return (
    <p className="flex items-center justify-between gap-2">
      <span className="truncate text-subtle">{team}</span>
      <span className={`whitespace-nowrap font-mono ${good ? "text-fg" : bad ? "text-subtle" : "text-fg-3"}`}>
        {rec.settled === 0 ? "—" : t("clubShort", { wins: rec.wins, total: rec.settled })}
      </span>
    </p>
  )
}

function PickStateBadge({ state, p, t }: { state: string; p: number; t: T }) {
  if (state === "settled")
    return (
      <span className="flex items-center gap-1.5">
        <FormBadge result={p === 1 ? "W" : "L"} size={18} />
        <span className="text-[11px] text-subtle">{t(p === 1 ? "pickWon" : "pickLost")}</span>
      </span>
    )
  if (state === "missed") return <span className="text-[11px] text-subtle whitespace-nowrap">{t("noBet")}</span>
  return (
    <span className="flex items-baseline gap-1.5 text-[11px] text-subtle whitespace-nowrap">
      {t("pickChance")}
      <span className="font-mono text-sm font-bold text-fg">{Math.round(p * 100)}%</span>
    </span>
  )
}

function FormList({ rows, nameOf, fmtDate, t }: { rows: PlayerMeeting[]; nameOf: (id: string) => string; fmtDate: (d: Date) => string; t: T }) {
  return (
    <div className="rounded-xl border border-line bg-surface divide-y divide-line overflow-hidden">
      {rows.map((m) => (
        <Link key={m.roundId} href={`/rounds/${m.roundId}`} className="flex items-center gap-3 px-3.5 py-2.5 hover:bg-surface-2/50 transition-colors">
          <span className="text-[11px] text-subtle font-mono w-14 flex-shrink-0">{fmtDate(m.date)}</span>
          <span className="min-w-0 flex-1">
            <span className="block text-sm text-fg-2 truncate">{t("vsName", { name: nameOf(m.opponentId) })}</span>
            <span className="block text-[11px] text-subtle truncate">{m.roundName}</span>
          </span>
          <span className="font-mono font-bold text-fg tabular">{m.mine}:{m.theirs}</span>
          <FormBadge result={m.result} />
        </Link>
      ))}
    </div>
  )
}
