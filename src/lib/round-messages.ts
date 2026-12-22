import { escapeHtml } from "@/lib/telegram"
import type { CupStage } from "@/lib/cup"

export const ROUND_OPENED_PHRASES = [
  "Да начнётся лудка!",
  "Лудоманы, подъём! Прячьте почки и ипотеку, касса открыта!",
  "Додеп одобрен! Детям на школу потом заработаем!",
  "Новый тур, новый шанс всё проебать!",
  "Ну что, эксперты херовы, опять сосём всем составом?",
  "Казино открыто!",
]

// Sent about three hours before the first match (earlier if that falls at night), so no exact time here.
// The rude army version follows an hour before each match, see last-call.ts.
export const ROUND_SOON_PHRASES = [
  "Ставок нет. Вы там сдохли?",
  "Морги обзвонили, вас там нет. Значит, живые. Значит, ставим, блять!",
  "Если вас держат в заложниках, моргните. Если нет, какого хуя без ставок?!",
  "Хватит дрочить на статистику. Всё равно не зайдёт, ставьте уже!",
  "Уважительная причина не поставить одна: смерть",
]

const STAGE_RU: Record<CupStage, string> = {
  QUALIFICATION: "Квалификация",
  ROUND_OF_16: "1/8 финала",
  QUARTER_FINAL: "Четвертьфинал",
  SEMI_FINAL: "Полуфинал",
  FINAL: "Финал",
}

interface RoundInfo {
  name: string
  competition: string
  cupStage: string | null
}

function cupLine(round: RoundInfo): string {
  if (round.competition !== "CUP") return ""
  return `🏆 Кубок${round.cupStage ? ` · ${STAGE_RU[round.cupStage as CupStage]}` : ""}\n`
}

const mentionAll = (usernames: string[]) => usernames.map((u) => `@${escapeHtml(u)}`).join(" ")

export function buildRoundOpenedText(
  round: RoundInfo,
  telegramUsernames: string[],
  random: () => number = Math.random
): string {
  const phrase = ROUND_OPENED_PHRASES[Math.floor(random() * ROUND_OPENED_PHRASES.length)]
  const mentions = mentionAll(telegramUsernames)
  return `🎰 <b>${escapeHtml(phrase)}</b>\n\n${cupLine(round)}<b>${escapeHtml(round.name)}</b>: ставки открыты${mentions ? `\n\n${mentions}` : ""}`
}

export function buildRoundSoonText(round: RoundInfo, missing: string[], random: () => number = Math.random): string {
  const phrase = ROUND_SOON_PHRASES[Math.floor(random() * ROUND_SOON_PHRASES.length)]
  return `⏰ <b>${escapeHtml(phrase)}</b>\n\n${cupLine(round)}<b>${escapeHtml(round.name)}</b> скоро начнётся\nНе все ставки сделаны: ${mentionAll(missing)}`
}
