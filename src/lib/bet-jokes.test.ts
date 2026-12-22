import { describe, expect, it } from "vitest"
import { buildBetJoke } from "@/lib/bet-jokes"

describe("buildBetJoke", () => {
  it("jokes about exact coefficients and anything above 4", () => {
    for (const k of [1.4, 1.69, 2, 4.01, 4.2, 8.5]) {
      for (const r of [0, 0.5, 0.999]) {
        const text = buildBetJoke("Саша", k, () => r)!
        expect(text).toContain("<b>Саша</b>")
        expect(text).toContain(`<b>${k.toFixed(2)}</b>`)
        expect(text).not.toMatch(/[{}]/)
      }
    }
  })

  it("stays silent for ordinary coefficients", () => {
    for (const k of [1.41, 1.68, 1.99, 2.01, 2.28, 4]) expect(buildBetJoke("Саша", k)).toBeNull()
  })

  it("escapes names", () => {
    expect(buildBetJoke("<$&>", 2, () => 0)).toContain("<b>&lt;$&amp;&gt;</b>")
  })
})
