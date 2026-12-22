import { escapeHtml } from "@/lib/telegram"

// Easter eggs for the group chat when someone takes a notable coefficient.
// They never name the match or the pick: bets stay hidden from opponents until kick-off.
// {name} and {coef} are filled in below. No past tense about the player, so no gender.
const EXACT: Record<string, string[]> = {
  "1.40": [
    "🧷 {name} ставит очень безопасно: {coef}. Походу, и трахается в двух гандонах для надёжности.",
    "🪦 {name}, {coef}. На памятнике напишут: «Ни разу не рискнул. Всё равно сдох».",
  ],
  "1.69": ["👅 {name} берёт {coef}. Поза известная, только букмекер отсасывать в ответ не собирается."],
  "2.00": [
    "🪙 {name}, ровно {coef}. Как секс по пьяни: то ли встанет, то ли нет.",
    "🪙 {name}, ровно {coef}. Либо зайдёт, либо опять судья гондон.",
    "🪙 {name}, ровно {coef}. И рискнуть хочется, и обосраться страшно.",
  ],
}

const HIGH_ABOVE = 4
const HIGH = [
  "Такое ставят либо по инсайду, либо по синьке. Инсайда нет.",
  "Из той же серии: «Не ссы, я успею вытащить».",
  "С таким характером и после вокзальной шаурмы пердят не сжимая.",
  "Вот с такой же уверенностью люди пишут бывшей в три часа ночи.",
  "Последние слова таких людей обычно: «Смотри, как я могу».",
  "Даже тренер этой команды в такое не верит.",
  "Это не смелость, это недолеченное сотрясение.",
  "Бабушка ещё жива, а квартиру уже проебали.",
].map((joke) => `🎰 {name} ставит {coef}. ${joke}`)

/** Chat message for a notable coefficient, or null for an ordinary one. */
export function buildBetJoke(name: string, coefficient: number, random: () => number = Math.random): string | null {
  const coef = coefficient.toFixed(2)
  const pool = EXACT[coef] ?? (Number(coef) > HIGH_ABOVE ? HIGH : null)
  if (!pool) return null
  const values: Record<string, string> = { name: `<b>${escapeHtml(name)}</b>`, coef: `<b>${coef}</b>` }
  return pool[Math.floor(random() * pool.length)].replace(/\{(name|coef)\}/g, (_, key: string) => values[key])
}
