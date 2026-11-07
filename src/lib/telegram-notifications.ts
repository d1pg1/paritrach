import { db } from "@/lib/db"
import { applyQuietHoursAdjustment } from "@/lib/quiet-hours"
import { scheduleReminder } from "@/lib/qstash"
import { escapeHtml, sendGroupMessage } from "@/lib/telegram"
import { isKnockoutRound, STAGE_LABEL_EN, type CupStage } from "@/lib/cup"
import { loadCup } from "@/lib/cup-data"

const THREE_HOURS_MS = 3 * 60 * 60 * 1000

const MIN_COEF_JOKES = [
  "living life on the edge of the couch.",
  "risk management 101.",
  "found the safest bet in the building and still hesitated.",
  "bold strategy: betting like it's someone else's money and still playing it safe.",
  "the thrill of almost taking a risk.",
  "playing chess while everyone else plays roulette.",
]

// Fired when a bet is placed or edited to sit exactly at the minimum
// allowed coefficient — a lighthearted jab at the safest possible pick.
export async function notifyMinCoefBet(
  username: string,
  homeTeam: string,
  awayTeam: string
): Promise<void> {
  const joke = MIN_COEF_JOKES[Math.floor(Math.random() * MIN_COEF_JOKES.length)]
  try {
    await sendGroupMessage(
      `🐢 <b>${escapeHtml(username)}</b> just bet the bare minimum (1.40) on <b>${escapeHtml(homeTeam)} vs ${escapeHtml(awayTeam)}</b> — ${escapeHtml(joke)}`
    )
  } catch (err) {
    console.error("[telegram] failed to send min-coef bet notification", err)
  }
}

/** e.g. "🏆 Cup · Quarter-final" for Cup rounds, null for League rounds. */
export function cupRoundLabel(round: { competition: string; cupStage: string | null }): string | null {
  if (round.competition !== "CUP") return null
  return round.cupStage ? `🏆 Cup · ${STAGE_LABEL_EN[round.cupStage as CupStage]}` : "🏆 Cup"
}

// Current season contestants who have a Telegram username to tag.
// For a Cup knockout round, only the participants of that stage's ties (FR-9.2):
// contestants who are out of the Cup can still bet but aren't tagged.
async function getTaggableContestants(roundId?: string) {
  // Current season contestants live under Settings.currentSeasonId once "Start Season"
  // has been used; seasonId: null is only still current for installs that haven't run
  // that flow yet.
  const settings = await db.settings.findUnique({ where: { id: "singleton" } })
  const currentSeasonId = settings?.currentSeasonId ?? null

  const contestants = await db.seasonContestant.findMany({
    where: { seasonId: currentSeasonId, user: { telegramUsername: { not: null } } },
    include: { user: { select: { username: true, telegramUsername: true } } },
  })

  const round = roundId
    ? await db.round.findUnique({
        where: { id: roundId },
        select: { competition: true, cupStage: true, seasonId: true },
      })
    : null
  if (!round || !isKnockoutRound(round)) return contestants

  const cup = await loadCup(round.seasonId)
  const stage = cup.bracket?.stages.find((s) => s.stage === round.cupStage)
  const participants = new Set(stage?.ties.flatMap((t) => [t.a, t.b]).filter((id): id is string => id != null))
  return contestants.filter((c) => participants.has(c.userId))
}

export async function getUsersWithMissingBets(
  roundId: string
): Promise<{ username: string; telegramUsername: string }[]> {
  const eligibleMatchCount = await db.match.count({ where: { roundId, isEligible: true } })
  if (eligibleMatchCount === 0) return []

  const contestants = await getTaggableContestants(roundId)
  if (contestants.length === 0) return []

  const betCounts = await db.bet.groupBy({
    by: ["userId"],
    where: { roundId, userId: { in: contestants.map((c) => c.userId) } },
    _count: { id: true },
  })
  const betCountByUserId = new Map(betCounts.map((b) => [b.userId, b._count.id]))

  return contestants
    .filter((c) => (betCountByUserId.get(c.userId) ?? 0) < eligibleMatchCount)
    .map((c) => ({ username: c.user.username, telegramUsername: c.user.telegramUsername! }))
}

// Announces a round opening and schedules a pre-match reminder via QStash.
// Called directly (not over HTTP) from the open-betting route so it needs
// neither a public app URL nor a shared secret to run.
export async function notifyRoundOpened(roundId: string): Promise<void> {
  const round = await db.round.findUnique({
    where: { id: roundId },
    include: {
      matches: {
        where: { isEligible: true },
        orderBy: { startTime: "asc" },
        take: 1,
      },
    },
  })
  if (!round) return

  try {
    const contestants = await getTaggableContestants(round.id)
    const mentions = contestants.map((c) => `@${escapeHtml(c.user.telegramUsername!)}`).join(" ")
    const cupLabel = cupRoundLabel(round)
    const headline = cupLabel
      ? `${cupLabel} <b>${escapeHtml(round.name)}</b> is open for betting!`
      : `🟡 Round <b>${escapeHtml(round.name)}</b> is open for betting!`
    await sendGroupMessage(`${headline}${mentions ? `\n\n${mentions}` : ""}`)
  } catch (err) {
    console.error("[telegram] failed to send round-opened announcement", err)
  }

  const firstMatch = round.matches[0]
  if (!firstMatch) return

  const timeZone = process.env.TELEGRAM_TIMEZONE
  if (!timeZone) {
    console.error("[telegram] TELEGRAM_TIMEZONE is not configured — skipping reminder scheduling")
    return
  }

  const fireAt = applyQuietHoursAdjustment(new Date(firstMatch.startTime.getTime() - THREE_HOURS_MS), timeZone)
  if (fireAt.getTime() <= Date.now()) return

  try {
    const messageId = await scheduleReminder(round.id, fireAt)
    await db.round.update({ where: { id: round.id }, data: { telegramReminderMessageId: messageId } })
  } catch (err) {
    console.error("[telegram] failed to schedule reminder", err)
  }
}
