import { db } from "@/lib/db"
import { resolveColors, type ColorId } from "@/lib/player-colors"

/** Colour of every player in the league (all users): starting colours, unique, new players get a free one. */
export async function getPlayerColors(): Promise<Record<string, ColorId>> {
  const users = await db.user.findMany({ select: { id: true } })
  return resolveColors(
    users.map((u) => u.id),
    {}
  )
}
