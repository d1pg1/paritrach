import { describe, expect, it } from "vitest"
import { buildLastCallText, LAST_CALL_MANY, LAST_CALL_ONE, lastCallKickoffs } from "@/lib/last-call"

const at = (iso: string) => new Date(iso)

describe("lastCallKickoffs", () => {
  it("merges simultaneous matches and drops kick-offs less than an hour away", () => {
    const now = at("2026-12-22T12:00:00Z")
    const times = ["2026-12-22T20:00:00Z", "2026-12-22T17:00:00Z", "2026-12-22T20:00:00Z", "2026-12-22T12:40:00Z"].map(at)
    expect(lastCallKickoffs(times, now).map((d) => d.toISOString())).toEqual([
      "2026-12-22T17:00:00.000Z",
      "2026-12-22T20:00:00.000Z",
    ])
  })
})

describe("buildLastCallText", () => {
  it("stays silent when everyone has bet", () => {
    expect(buildLastCallText([{ homeTeam: "A", awayTeam: "B", missing: [] }])).toBeNull()
  })

  it("uses singular for one person, even across two matches", () => {
    const text = buildLastCallText(
      [
        { homeTeam: "A", awayTeam: "B", missing: ["one"] },
        { homeTeam: "C", awayTeam: "D", missing: ["one"] },
      ],
      () => 0
    )!
    expect(text).toContain(LAST_CALL_ONE[0])
    expect(text).toContain("C – D")
  })

  it("tags only those missing, skips fully bet matches and escapes HTML", () => {
    const text = buildLastCallText(
      [
        { homeTeam: "Brighton & Hove", awayTeam: "B", missing: ["one", "two"] },
        { homeTeam: "Full", awayTeam: "D", missing: [] },
      ],
      () => 0
    )!
    expect(text).toContain(LAST_CALL_MANY[0])
    expect(text).toContain("Brighton &amp; Hove")
    expect(text).toContain("@one @two")
    expect(text).not.toContain("Full")
  })
})
