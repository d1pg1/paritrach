import { describe, it, expect } from "vitest"
import { findEspnEventForMatch, teamNamesLooselyMatch, type EspnEvent, parseRedCards, parseTimeline } from "./espn"

function event(id: string, home: string, away: string): EspnEvent {
  return {
    id,
    name: `${away} at ${home}`,
    date: "2026-10-13T19:00Z",
    status: { type: { name: "STATUS_FULL_TIME", completed: true } },
    competitions: [{
      competitors: [
        { homeAway: "home", team: { id: `${id}h`, displayName: home }, score: "0" },
        { homeAway: "away", team: { id: `${id}a`, displayName: away }, score: "0" },
      ],
    }],
  }
}

describe("findEspnEventForMatch", () => {
  const events = [
    event("1", "Atlético Madrid", "Manchester United"),
    event("2", "Villarreal", "Napoli"),
    event("3", "Internazionale", "Club Brugge"),
    event("4", "Brighton & Hove Albion", "FC Cologne"),
  ]

  it("matches accented ESPN names", () => {
    expect(findEspnEventForMatch(events, "Atletico Madrid", "Manchester United")?.id).toBe("1")
  })

  it("matches names with extra club prefixes/suffixes", () => {
    expect(findEspnEventForMatch(events, "Villarreal CF", "SSC Napoli")?.id).toBe("2")
  })

  it("matches via aliases", () => {
    expect(findEspnEventForMatch(events, "Inter Milano", "Club Brugge")?.id).toBe("3")
    expect(findEspnEventForMatch(events, "Brighton and Hove Albion", "1. FC Köln")?.id).toBe("4")
  })

  it("returns undefined when only one team matches", () => {
    expect(findEspnEventForMatch(events, "Manchester City", "Napoli")).toBeUndefined()
  })
})

describe("teamNamesLooselyMatch", () => {
  it("accepts word subsets", () => {
    expect(teamNamesLooselyMatch("FSV Mainz 05", "Mainz")).toBe(true)
    expect(teamNamesLooselyMatch("RKS Rakow Czestochowa", "Raków Czestochowa")).toBe(true)
  })

  it("rejects partial-word overlaps", () => {
    expect(teamNamesLooselyMatch("Glasgow Rangers", "Angers")).toBe(false)
    expect(teamNamesLooselyMatch("AC Omonia Nicosia", "Como")).toBe(false)
    expect(teamNamesLooselyMatch("Lillestroem SK", "Lille")).toBe(false)
  })

  it("ignores generic short words like FC", () => {
    expect(teamNamesLooselyMatch("FC", "FC Barcelona")).toBe(false)
  })
})

describe("parseRedCards", () => {
  it("counts red cards per side and ignores yellows", () => {
    const card = (id: string, redCard: boolean) => ({ scoringPlay: false, ownGoal: false, penaltyKick: false, redCard, clock: { displayValue: "50'" }, team: { id } })
    const event = {
      id: "1", name: "", date: "",
      status: { type: { name: "STATUS_SECOND_HALF", completed: false } },
      competitions: [{
        competitors: [
          { homeAway: "home" as const, team: { id: "10", displayName: "A" }, score: "0" },
          { homeAway: "away" as const, team: { id: "20", displayName: "B" }, score: "0" },
        ],
        details: [card("10", false), card("20", true), card("20", true), card("10", true)],
      }],
    }
    expect(parseRedCards(event)).toEqual({ homeReds: 1, awayReds: 2 })
  })
})

describe("parseTimeline", () => {
  it("reads goals and red cards with stoppage time, skipping cards and shootouts", () => {
    const detail = (id: string, clock: string, o: object) => ({ scoringPlay: false, ownGoal: false, penaltyKick: false, clock: { displayValue: clock }, team: { id }, ...o })
    const base = event("1", "A", "B")
    const [home, away] = base.competitions[0].competitors.map((c) => c.team.id)
    const timeline = parseTimeline({
      ...base,
      status: { type: { name: "STATUS_FULL_TIME", completed: true }, displayClock: "90'+4'" },
      competitions: [{
        ...base.competitions[0],
        details: [
          detail(home, "45'+2'", { scoringPlay: true }),
          detail(away, "50'", {}),
          detail(away, "60'", { redCard: true }),
          detail(away, "120'", { scoringPlay: true, shootout: true }),
        ],
      }],
    })
    expect(timeline).toEqual({
      stoppage: 4,
      events: [
        { kind: "goal", side: "home", minute: 45, added: 2 },
        { kind: "red", side: "away", minute: 60, added: 0 },
      ],
    })
  })
})
