import { NextResponse } from "next/server"
import { auth } from "@/lib/auth"
import { db } from "@/lib/db"
import { getCurrentSeasonId } from "@/lib/current-season"
import { drawBracket } from "@/lib/cup"
import { loadCup } from "@/lib/cup-data"

// Run the Cup knockout draw for the current season (FR-4, FR-7.2).
export async function POST() {
  const session = await auth()
  if (session?.user?.role !== "ADMIN") return new NextResponse("Forbidden", { status: 403 })
  const seasonId = await getCurrentSeasonId()

  const existing = await db.cupBracketSlot.count({ where: { seasonId } })
  if (existing > 0) return new NextResponse("Draw already done", { status: 409 })

  const cup = await loadCup(seasonId)
  if (!cup.qualification.complete) {
    return new NextResponse("All qualification rounds must be settled first", { status: 400 })
  }
  const n = cup.qualification.cutAt
  if (n < 2) return new NextResponse("A Cup needs at least 2 contestants", { status: 400 })

  const slots = drawBracket(cup.qualification.rows, n)
  try {
    await db.$transaction(async (tx) => {
      if ((await tx.cupBracketSlot.count({ where: { seasonId } })) > 0) throw new Error("ALREADY_DRAWN")
      await tx.cupBracketSlot.createMany({ data: slots.map((s) => ({ ...s, seasonId })) })
    })
  } catch (e) {
    // A concurrent draw hits the partial unique index on position.
    const code = (e as { code?: string }).code
    if (code === "P2002" || (e as Error).message === "ALREADY_DRAWN") {
      return new NextResponse("Draw already done", { status: 409 })
    }
    throw e
  }

  return NextResponse.json({ slots }, { status: 201 })
}

// Redo the draw: allowed only while no current-season knockout round exists.
export async function DELETE() {
  const session = await auth()
  if (session?.user?.role !== "ADMIN") return new NextResponse("Forbidden", { status: 403 })
  const seasonId = await getCurrentSeasonId()

  const knockoutRounds = await db.round.count({
    where: { seasonId, competition: "CUP", cupStage: { not: "QUALIFICATION" } },
  })
  if (knockoutRounds > 0) {
    return new NextResponse("Knockout rounds already exist; the draw can no longer be redone", { status: 409 })
  }

  await db.$transaction([
    db.cupTieOverride.deleteMany({ where: { seasonId } }),
    db.cupBracketSlot.deleteMany({ where: { seasonId } }),
  ])
  return new NextResponse(null, { status: 204 })
}
