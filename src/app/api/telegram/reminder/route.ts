import { NextResponse } from "next/server"
import { db } from "@/lib/db"
import { sendGroupMessage } from "@/lib/telegram"
import { verifyQStashRequest } from "@/lib/qstash"
import { buildRoundSoonText } from "@/lib/round-messages"
import { getUsersWithMissingBets } from "@/lib/telegram-notifications"

export async function POST(req: Request) {
  const valid = await verifyQStashRequest(req)
  if (!valid) return new NextResponse("Invalid signature", { status: 200 })

  const { roundId } = await req.json()

  const round = await db.round.findUnique({ where: { id: roundId } })
  if (!round || round.status !== "BETTING") {
    return NextResponse.json({ sent: false })
  }

  const missing = await getUsersWithMissingBets(roundId)
  if (missing.length === 0) return NextResponse.json({ sent: false })

  await sendGroupMessage(buildRoundSoonText(round, missing.map((u) => u.telegramUsername)))
  return NextResponse.json({ sent: true })
}
