import { db } from "@/lib/db"
import { applyQuietHoursAdjustment } from "@/lib/quiet-hours"
import { scheduleLastCall, scheduleReminder } from "@/lib/qstash"
import { LAST_CALL_LEAD_MS, lastCallKickoffs, type LastCallMatch } from "@/lib/last-call"
import { sendGroupMessage } from "@/lib/telegram"
import { buildBetJoke } from "@/lib/bet-jokes"
import { isKnockoutRound } from "@/lib/cup"
import { loadCup } from "@/lib/cup-data"
import { buildRoundOpenedText } from "@/lib/round-messages"

const THREE_HOURS_MS = 3 * 60 * 60 * 1000

// Fired when a bet is placed or its coefficient changes; most coefficients say nothing.
export async function notifyBetJoke(name: string, coefficient: number): Promise<void> {
  const text = buildBetJoke(name, coefficient)
  if (!text) return
  try {
    await sendGroupMessage(text)
  } catch (err) {
    console.error("[telegram] failed to send bet joke", err)
  }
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

// Eligible matches of an open round starting at `kickoff`, each with the players who haven't bet on it.
export async function getMissingBetsAtKickoff(roundId: string, kickoff: Date): Promise<LastCallMatch[]> {
  const matches = await db.match.findMany({
    where: { roundId, isEligible: true, startTime: kickoff, round: { status: "BETTING" } },
    select: { homeTeam: true, awayTeam: true, bets: { select: { userId: true } } },
    orderBy: { homeTeam: "asc" },
  })
  if (matches.length === 0) return []

  const contestants = await getTaggableContestants(roundId)
  return matches.map((m) => {
    const placed = new Set(m.bets.map((b) => b.userId))
    return {
      homeTeam: m.homeTeam,
      awayTeam: m.awayTeam,
      missing: contestants.filter((c) => !placed.has(c.userId)).map((c) => c.user.telegramUsername!),
    }
  })
}

// Announces a round opening and schedules the pre-match reminders via QStash.
// Called directly (not over HTTP) from the open-betting route so it needs
// neither a public app URL nor a shared secret to run.
export async function notifyRoundOpened(roundId: string): Promise<void> {
  const round = await db.round.findUnique({
    where: { id: roundId },
    include: {
      matches: {
        where: { isEligible: true },
        orderBy: { startTime: "asc" },
      },
    },
  })
  if (!round) return

  try {
    const contestants = await getTaggableContestants(round.id)
    await sendGroupMessage(buildRoundOpenedText(round, contestants.map((c) => c.user.telegramUsername!)))
  } catch (err) {
    console.error("[telegram] failed to send round-opened announcement", err)
  }

  for (const kickoff of lastCallKickoffs(round.matches.map((m) => m.startTime), new Date())) {
    try {
      await scheduleLastCall(round.id, kickoff, new Date(kickoff.getTime() - LAST_CALL_LEAD_MS))
    } catch (err) {
      console.error("[telegram] failed to schedule last call", err)
    }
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
