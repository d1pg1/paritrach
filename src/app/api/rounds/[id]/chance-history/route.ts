import { NextResponse } from "next/server"
import { auth } from "@/lib/auth"
import { db } from "@/lib/db"
import { getRoundH2HPairings } from "@/lib/h2h-scoring"
import { loadChanceHistory } from "@/lib/round-chances"

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth()
  if (!session?.user) return new NextResponse("Unauthorized", { status: 401 })

  const { id } = await params
  const { searchParams } = new URL(req.url)
  const a = searchParams.get("a")
  const b = searchParams.get("b")

  const [round, pairings] = await Promise.all([
    db.round.findUnique({ where: { id }, select: { id: true, seasonId: true, status: true } }),
    getRoundH2HPairings(id),
  ])
  const pairing = pairings.find((p) => p.contestantAId === a && p.contestantBId === b)
  if (!round || !pairing) return new NextResponse("Duel not found", { status: 404 })

  return NextResponse.json(await loadChanceHistory(round, pairing.contestantAId, pairing.contestantBId))
}
