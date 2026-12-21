import { describe, expect, it } from "vitest"
import { INITIAL_COLORS, PALETTE, duelColors, resolveColors } from "./player-colors"

describe("resolveColors", () => {
  const league = Object.keys(INITIAL_COLORS)

  it("gives every current player their starting colour, all unique", () => {
    const c = resolveColors(league, {})
    for (const id of league) expect(c[id]).toBe(INITIAL_COLORS[id])
    expect(new Set(Object.values(c)).size).toBe(league.length)
  })

  it("a saved choice wins and bumps the starting owner to a free colour", () => {
    const igor = "cmpvkjehb0001twv799s0m6ib"
    const danya = "cmpvlccmw0000dyv7x1g4hm1a" // starts blue
    const c = resolveColors(league, { [igor]: "blue" })
    expect(c[igor]).toBe("blue")
    expect(c[danya]).not.toBe("blue")
    expect(new Set(Object.values(c)).size).toBe(league.length)
  })

  it("new players get a colour nobody uses", () => {
    const c = resolveColors([...league, "newbie"], {})
    expect(Object.values(c).filter((x) => x === c.newbie)).toHaveLength(1)
  })

  it("never uses grey — every colour is from the palette", () => {
    const c = resolveColors(["a", "b", "c"], {})
    for (const v of Object.values(c)) expect(PALETTE.some((p) => p.id === v)).toBe(true)
  })
})

describe("duelColors", () => {
  it("switches the right-hand player to an away colour on a clash", () => {
    const [a, b] = duelColors("blue", "blue")
    expect(a).not.toBe(b)
  })
})
