// Every player owns one colour from a fixed league palette — like a club's kit colour.
// Grey/white/black are deliberately absent: grey means "draw" on the chance bars.
// Pure module: safe to import from client and server.

export const PALETTE = [
  { id: "red", hex: "#ef4444" },
  { id: "orange", hex: "#f97316" },
  { id: "yellow", hex: "#eab308" },
  { id: "lime", hex: "#84cc16" },
  { id: "green", hex: "#22c55e" },
  { id: "teal", hex: "#14b8a6" },
  { id: "sky", hex: "#0ea5e9" },
  { id: "blue", hex: "#3b82f6" },
  { id: "indigo", hex: "#6366f1" },
  { id: "purple", hex: "#a855f7" },
  { id: "magenta", hex: "#d946ef" },
  { id: "pink", hex: "#ec4899" },
] as const

export type ColorId = (typeof PALETTE)[number]["id"]
export const isColorId = (v: unknown): v is ColorId => PALETTE.some((c) => c.id === v)
export const hexOf = (id: ColorId) => PALETTE.find((c) => c.id === id)!.hex

/**
 * Starting colours, picked from each logo's dominant colour (see scripts in the PR):
 * where two logos wanted the same colour, the more saturated logo kept it and the other
 * got the nearest free one; black-and-white logos got what was left.
 */
export const INITIAL_COLORS: Record<string, ColorId> = {
  cmpvkje1u0000twv7cjbwos0q: "orange", // Павел Пасько
  cmrkny5qo000004jsm7mujn32: "yellow", // Артем-Боб Азаренко
  cmrz9xjl6000004l5t16cxddn: "red", // Герман Любарец
  cmrza2ka0000104l5sfmihjbm: "pink", // Олександр Гузенко
  cmpvlccmw0000dyv7x1g4hm1a: "blue", // Даниил Трач
  cmpvkjehb0001twv799s0m6ib: "sky", // Игорь Васюк (blue taken by a stronger blue logo)
  cmpvf0gj100045ev72vnd7ggu: "purple", // Дарина Белик (blue/indigo logo)
  cmpwjvb82000004jogdut5kx6: "teal", // Кирилл Винник
  cmpvf0faj00015ev71xm0oeoz: "green", // Дмитрий Казаков
  cmpvf0g4300035ev772zt6g09: "magenta", // Александр Замчий (black & white logo)
  cmrjepu8u000004ju3qhck5ch: "lime", // Александр Селин (black & white logo)
}

function hash(s: string) {
  let h = 0
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0
  return Math.abs(h)
}

/**
 * Final colour per user: a saved choice wins, then the starting colour, then the first
 * colour nobody uses yet (stable per user).
 */
export function resolveColors(userIds: string[], saved: Record<string, ColorId>): Record<string, ColorId> {
  const out: Record<string, ColorId> = {}
  const used = new Set<ColorId>()
  const ids = [...new Set(userIds)].sort()
  for (const id of ids) {
    const c = saved[id]
    if (c) {
      out[id] = c
      used.add(c)
    }
  }
  for (const id of ids) {
    if (out[id]) continue
    const c = INITIAL_COLORS[id]
    if (c && !used.has(c)) {
      out[id] = c
      used.add(c)
    }
  }
  for (const id of ids) {
    if (out[id]) continue
    const free = PALETTE.filter((p) => !used.has(p.id))
    const pool = free.length > 0 ? free : PALETTE
    const c = pool[hash(id) % pool.length].id
    out[id] = c
    used.add(c)
  }
  return out
}

/**
 * Colours for a duel. With unique colours this is just a lookup; if the league ever has more
 * players than colours and two collide, the right-hand player switches to the farthest colour
 * (the "away kit").
 */
export function duelColors(a: ColorId, b: ColorId): [string, string] {
  if (a !== b) return [hexOf(a), hexOf(b)]
  const i = PALETTE.findIndex((p) => p.id === a)
  return [hexOf(a), PALETTE[(i + PALETTE.length / 2) % PALETTE.length].hex]
}
