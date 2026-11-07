import { NextResponse } from "next/server"
import { auth } from "@/lib/auth"
import { db } from "@/lib/db"
import { getCurrentSeasonId } from "@/lib/current-season"
import { KNOCKOUT_STAGES, type KnockoutStage } from "@/lib/cup"
import { loadCup } from "@/lib/cup-data"

// Override a tie winner in the current season (FR-7.3). winnerId = null removes the override.
export async function PUT(req: Request) {
  const session = await auth()
  if (session?.user?.role !== "ADMIN") return new NextResponse("Forbidden", { status: 403 })
  const seasonId = await getCurrentSeasonId()

  const { stage, slot, winnerId } = (await req.json()) as {
    stage: KnockoutStage
    slot: number
    winnerId: string | null
  }
  if (!KNOCKOUT_STAGES.includes(stage) || !Number.isInteger(slot) || slot < 0) {
    return new NextResponse("Invalid stage or slot", { status: 400 })
  }

  const cup = await loadCup(seasonId)
  if (!cup.bracket) return new NextResponse("Draw has not been run", { status: 400 })
  const stageIdx = cup.bracket.stages.findIndex((s) => s.stage === stage)
  const tie = cup.bracket.stages[stageIdx]?.ties[slot]
  if (!tie) return new NextResponse("Tie not found", { status: 404 })

  if (winnerId != null) {
    if (!tie.a || !tie.b) return new NextResponse("Both participants must be known", { status: 400 })
    if (winnerId !== tie.a && winnerId !== tie.b) {
      return new NextResponse("Winner must be one of the tie's participants", { status: 400 })
    }
  }

  await db.$transaction(async (tx) => {
    await tx.cupTieOverride.deleteMany({ where: { seasonId, stage, slot } })
    if (winnerId != null) {
      await tx.cupTieOverride.create({ data: { seasonId, stage, slot, winnerId } })
    }
  })

  // Drop later-stage overrides whose winner is no longer a participant of that tie.
  // Deleting one can change later participants again, so repeat until stable.
  for (let i = 0; i < KNOCKOUT_STAGES.length; i++) {
    const [next, overrides] = await Promise.all([
      loadCup(seasonId),
      db.cupTieOverride.findMany({ where: { seasonId }, select: { stage: true, slot: true } }),
    ])
    const existing = new Set(overrides.map((o) => `${o.stage}:${o.slot}`))
    const stale: { stage: KnockoutStage; slot: number }[] = []
    for (const s of next.bracket!.stages.slice(stageIdx + 1)) {
      for (const t of s.ties) {
        if (existing.has(`${s.stage}:${t.slot}`) && !t.overridden) stale.push({ stage: s.stage, slot: t.slot })
      }
    }
    if (stale.length === 0) break
    await db.cupTieOverride.deleteMany({
      where: { seasonId, OR: stale },
    })
  }

  return NextResponse.json({ ok: true })
}
