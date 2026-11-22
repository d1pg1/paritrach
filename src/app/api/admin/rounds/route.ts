import { NextResponse } from "next/server"
import { auth } from "@/lib/auth"
import { db } from "@/lib/db"
import { CUP_STAGES, stagesFor, type CupStage } from "@/lib/cup"

export async function GET() {
  const session = await auth()
  if (session?.user?.role !== "ADMIN") return new NextResponse("Forbidden", { status: 403 })

  const rounds = await db.round.findMany({
    orderBy: { createdAt: "desc" },
    include: { _count: { select: { matches: true, bets: true } } },
  })
  return NextResponse.json(rounds)
}

export async function POST(req: Request) {
  const session = await auth()
  if (session?.user?.role !== "ADMIN") return new NextResponse("Forbidden", { status: 403 })

  const { name, competition = "LEAGUE", cupStage = null } = await req.json()
  if (!name?.trim()) return new NextResponse("Name required", { status: 400 })

  if (competition !== "LEAGUE" && competition !== "CUP") {
    return new NextResponse("Invalid competition", { status: 400 })
  }
  if (competition === "LEAGUE" && cupStage != null) {
    return new NextResponse("League rounds cannot have a Cup stage", { status: 400 })
  }

  const settings = await db.settings.findUnique({ where: { id: "singleton" } })
  if (!settings?.currentSeasonId) {
    return new NextResponse("Start a season before creating rounds", { status: 400 })
  }
  const currentSeasonId = settings.currentSeasonId

  // Cup rounds belong to the current season but never get a sequenceNumber,
  // so the H2H League schedule and standings ignore them.
  if (competition === "CUP") {
    if (!CUP_STAGES.includes(cupStage)) return new NextResponse("Cup stage required", { status: 400 })
    if (cupStage !== "QUALIFICATION") {
      const slotCount = await db.cupBracketSlot.count({ where: { seasonId: currentSeasonId } })
      if (slotCount === 0) {
        return new NextResponse("Run the Cup draw before creating knockout rounds", { status: 400 })
      }
      if (!(stagesFor(slotCount) as CupStage[]).includes(cupStage)) {
        return new NextResponse(`Stage ${cupStage} is not part of a ${slotCount}-player bracket`, { status: 400 })
      }
      const existing = await db.round.count({ where: { seasonId: currentSeasonId, competition: "CUP", cupStage } })
      if (existing > 0) {
        return new NextResponse(`A ${cupStage} round already exists this season`, { status: 400 })
      }
    }
    const round = await db.round.create({
      data: { name: name.trim(), competition: "CUP", cupStage, seasonId: currentSeasonId },
    })
    return NextResponse.json(round, { status: 201 })
  }

  const season = await db.season.findUnique({ where: { id: currentSeasonId }, select: { format: true } })

  const data: { name: string; seasonId?: string; sequenceNumber?: number } = { name: name.trim() }
  if (season?.format === "H2H") {
    const lastRound = await db.round.findFirst({
      // Cup rounds share the season but have a null sequenceNumber, and Postgres sorts
      // NULLs first on DESC — without this filter a Cup round resets the count to 1.
      where: { seasonId: currentSeasonId, sequenceNumber: { not: null } },
      orderBy: { sequenceNumber: "desc" },
      select: { sequenceNumber: true },
    })
    data.seasonId = currentSeasonId
    data.sequenceNumber = (lastRound?.sequenceNumber ?? 0) + 1
  }

  const round = await db.round.create({ data })
  return NextResponse.json(round, { status: 201 })
}
