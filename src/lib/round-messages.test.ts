import { describe, expect, it } from "vitest"
import { buildRoundOpenedText, buildRoundSoonText } from "@/lib/round-messages"

describe("buildRoundOpenedText", () => {
  it("announces a league round and tags players", () => {
    expect(buildRoundOpenedText({ name: "Тур 28", competition: "LEAGUE", cupStage: null }, ["one", "two"], () => 0)).toBe(
      "🎰 <b>Да начнётся лудка!</b>\n\n<b>Тур 28</b>: ставки открыты\n\n@one @two"
    )
  })

  it("names the cup stage", () => {
    const text = buildRoundOpenedText({ name: "Кубок 3", competition: "CUP", cupStage: "QUARTER_FINAL" }, [], () => 0)
    expect(text).toContain("🏆 Кубок · Четвертьфинал\n<b>Кубок 3</b>: ставки открыты")
    expect(text).not.toContain("@")
  })
})

describe("buildRoundSoonText", () => {
  it("tags those with missing bets", () => {
    expect(buildRoundSoonText({ name: "Тур 28", competition: "LEAGUE", cupStage: null }, ["one", "two"], () => 0)).toBe(
      "⏰ <b>Ставок нет. Вы там сдохли?</b>\n\n<b>Тур 28</b> скоро начнётся\nНе все ставки сделаны: @one @two"
    )
  })
})
