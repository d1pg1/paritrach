import { NextResponse } from "next/server"
import { verifyQStashRequest } from "@/lib/qstash"
import { sendGroupMessage } from "@/lib/telegram"
import { buildLastCallText } from "@/lib/last-call"
import { getMissingBetsAtKickoff } from "@/lib/telegram-notifications"

// Fired by QStash an hour before a kick-off: tags whoever still has no bet on that match.
export async function POST(req: Request) {
  const valid = await verifyQStashRequest(req)
  if (!valid) return new NextResponse("Invalid signature", { status: 200 })

  const { roundId, kickoff } = await req.json()
  const startTime = new Date(kickoff)
  // A late retry must not nag people about a match they can no longer bet on.
  if (Number.isNaN(startTime.getTime()) || startTime.getTime() <= Date.now()) {
    return NextResponse.json({ sent: false })
  }

  const text = buildLastCallText(await getMissingBetsAtKickoff(roundId, startTime))
  if (!text) return NextResponse.json({ sent: false })

  await sendGroupMessage(text)
  return NextResponse.json({ sent: true })
}
