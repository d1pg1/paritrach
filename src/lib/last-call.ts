import { escapeHtml } from "@/lib/telegram"

export const LAST_CALL_LEAD_MS = 60 * 60 * 1000

export interface LastCallMatch {
  homeTeam: string
  awayTeam: string
  /** Telegram usernames (without @) of players with no bet on this match. */
  missing: string[]
}

// Imperatives and nouns only: no past tense, so nothing depends on the player's gender.
export const LAST_CALL_ONE = [
  "А ну быстро, блять, поставь ставку!",
  "Рядовой, подъём, сука! Где ставка?!",
  "Отставить похуизм! Ставку на базу или яйца на плац!",
  "Час до матча, а ты хуи пинаешь! Упор лёжа, ставку к бою!",
  "Кто без ставки, тот чистит сортир. Языком!",
  "Минута на ставку, или тебя мать родная не узнает!",
  "Это армия, блять, а не санаторий для импотентов! Ставку, бегом марш!",
]

export const LAST_CALL_MANY = [
  "А ну быстро, блять, поставили ставки!",
  "Рота, подъём, сука! Где ставки?!",
  "Отставить похуизм! Ставки на базу или яйца на плац!",
  "Час до матча, а вы хуи пинаете! Упор лёжа, ставки к бою!",
  "Кто без ставки, тот чистит сортир. Языком!",
  "Минута на ставку, или вас мать родная не узнает!",
  "Это армия, блять, а не санаторий для импотентов! Ставки, бегом марш!",
]

/** Distinct kick-offs whose last call is still ahead: matches starting together share one message. */
export function lastCallKickoffs(startTimes: Date[], now: Date): Date[] {
  return [...new Set(startTimes.map((d) => d.getTime()))]
    .filter((ms) => ms - LAST_CALL_LEAD_MS > now.getTime())
    .sort((a, b) => a - b)
    .map((ms) => new Date(ms))
}

/** Group message for one kick-off, or null when everyone has bet. */
export function buildLastCallText(matches: LastCallMatch[], random: () => number = Math.random): string | null {
  const open = matches.filter((m) => m.missing.length > 0)
  if (open.length === 0) return null

  const people = new Set(open.flatMap((m) => m.missing))
  const phrases = people.size === 1 ? LAST_CALL_ONE : LAST_CALL_MANY
  const phrase = phrases[Math.floor(random() * phrases.length)]
  const lines = open.map(
    (m) =>
      `⚽ <b>${escapeHtml(m.homeTeam)} – ${escapeHtml(m.awayTeam)}</b>, начало через час\nБез ставки: ${m.missing.map((u) => `@${escapeHtml(u)}`).join(" ")}`
  )
  return `🪖 <b>${escapeHtml(phrase)}</b>\n\n${lines.join("\n\n")}`
}
