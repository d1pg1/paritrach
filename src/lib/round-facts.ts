import { meetingsFor, streakSummary, type HistoryBet, type Meeting } from "@/lib/matchup-data"

export type FactKey =
  | "streakRecordBroken"
  | "streakRecordExtends"
  | "streakRecordTied"
  | "streakRecordChase"
  | "streakHot"
  | "coldStreak"
  | "h2hUnbeaten"
  | "h2hWinless"
  | "h2hDominance"
  | "pairNeverWon"
  | "pairNeverWonDraws"
  | "revenge"
  | "topClash"

export interface Fact {
  icon: string
  key: FactKey
  values: Record<string, string | number>
  weight: number
  /** Players the fact is about; a player appears in at most one fact per round. */
  about: string[]
}

// Counters that grow every round ("16 in a row", "17 in a row"…) only surface at
// milestones, so the same fact doesn't repeat round after round.
const isMilestone = (n: number) => n === 5 || n === 7 || (n >= 10 && n % 5 === 0)

/** Deterministic 0..1 noise per round + fact, so the pick varies between rounds but not on reload. */
function jitter(seed: string): number {
  let h = 2166136261
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return ((h >>> 0) % 1000) / 1000
}

export function buildRoundFacts(params: {
  contestantIds: string[]
  pairings: [string, string][]
  nameOf: (id: string) => string
  allBets: HistoryBet[]
  allMeetings: Meeting[]
  roundId: string
  /** Current table position by user id (1 = leader), if the season has a table. */
  rankOf?: (id: string) => number | null
}): Fact[] {
  const { contestantIds, pairings, nameOf, allBets, allMeetings, roundId } = params
  const facts: Fact[] = []
  const { best, current } = streakSummary(allBets)

  for (const userId of contestantIds) {
    const cur = current.get(userId) ?? 0
    const name = nameOf(userId)

    // League record held by someone else.
    let top = 0
    let season = ""
    for (const [otherId, rec] of best) {
      if (otherId === userId || rec.length <= top) continue
      top = rec.length
      season = rec.seasonName ?? ""
    }
    const holder = [...best.values()]
      .filter((r) => r.userId !== userId && r.length === top)
      .map((r) => nameOf(r.userId))
      .join(", ")

    if (cur >= 5 && top > 0) {
      if (cur > top && cur <= top + 2) {
        facts.push({ icon: "🏆", key: "streakRecordBroken", values: { name, count: cur, holder, record: top, season }, weight: 100, about: [userId] })
      } else if (cur > top + 2 && cur % 5 === 0) {
        facts.push({ icon: "🏆", key: "streakRecordExtends", values: { name, count: cur }, weight: 80, about: [userId] })
      } else if (cur === top) {
        facts.push({ icon: "🔥", key: "streakRecordTied", values: { name, count: cur, holder, season }, weight: 95, about: [userId] })
      } else if (top - cur <= 2 && top - cur > 0) {
        facts.push({ icon: "🔥", key: "streakRecordChase", values: { name, count: cur, holder, record: top, left: top - cur + 1 }, weight: 85, about: [userId] })
      } else if (cur < top && isMilestone(cur)) {
        facts.push({ icon: "🔥", key: "streakHot", values: { name, count: cur }, weight: 50, about: [userId] })
      }
    }
    if (cur < 0 && (isMilestone(-cur) || -cur === 8)) {
      facts.push({ icon: "🥶", key: "coldStreak", values: { name, count: -cur }, weight: 45, about: [userId] })
    }

    const mine = meetingsFor(allMeetings, userId).filter((m) => m.roundId !== roundId)
    let unbeaten = 0
    for (const m of mine) {
      if (m.result === "L") break
      unbeaten++
    }
    if (isMilestone(unbeaten)) facts.push({ icon: "🛡️", key: "h2hUnbeaten", values: { name, count: unbeaten }, weight: 55, about: [userId] })
    let winless = 0
    for (const m of mine) {
      if (m.result === "W") break
      winless++
    }
    if (isMilestone(winless)) facts.push({ icon: "🫠", key: "h2hWinless", values: { name, count: winless }, weight: 40, about: [userId] })
  }

  for (const [a, b] of pairings) {
    const ms = meetingsFor(allMeetings, a, { opponentId: b }).filter((m) => m.roundId !== roundId)
    const nameA = nameOf(a)
    const nameB = nameOf(b)

    if (ms.length >= 3 && ms[0].result !== "D") {
      let run = 0
      for (const m of ms) {
        if (m.result !== ms[0].result) break
        run++
      }
      if (run >= 3) {
        const [winner, loser] = ms[0].result === "W" ? [nameA, nameB] : [nameB, nameA]
        facts.push({ icon: "⚔️", key: "h2hDominance", values: { winner, loser, count: run }, weight: 60 + run, about: [a, b] })
      }
    }

    if (ms.length >= 2) {
      const aWins = ms.filter((m) => m.result === "W").length
      const bWins = ms.filter((m) => m.result === "L").length
      // One side never beat the other, and the other won at least twice.
      // Draws are named explicitly so "all wins" never hides a drawn meeting.
      const wins = Math.max(aWins, bWins)
      if ((aWins === 0 || bWins === 0) && wins >= 2) {
        const [winner, loser] = aWins === 0 ? [nameB, nameA] : [nameA, nameB]
        const draws = ms.length - wins
        facts.push(
          draws === 0
            ? { icon: "🧱", key: "pairNeverWon", values: { winner, loser, count: ms.length }, weight: 58, about: [a, b] }
            : { icon: "🧱", key: "pairNeverWonDraws", values: { winner, loser, count: ms.length, wins, draws }, weight: 54, about: [a, b] }
        )
      }
    }

    const last = ms[0]
    if (last && Math.abs(last.mine - last.theirs) >= 2) {
      const [winner, loser, w, l] = last.result === "W" ? [nameA, nameB, last.mine, last.theirs] : [nameB, nameA, last.theirs, last.mine]
      facts.push({ icon: "🔁", key: "revenge", values: { winner, loser, score: `${w}:${l}` }, weight: 48, about: [a, b] })
    }

    const ra = params.rankOf?.(a)
    const rb = params.rankOf?.(b)
    if (ra && rb && ra <= 3 && rb <= 3) {
      facts.push({ icon: "👑", key: "topClash", values: { a: nameA, b: nameB, ra, rb }, weight: 90, about: [a, b] })
    }
  }

  // Weighted pick with per-round noise; one fact per player and per kind, at most three.
  const ranked = facts
    .map((f) => ({ f, score: f.weight * (0.7 + 0.6 * jitter(`${roundId}:${f.key}:${f.about.join(",")}`)) }))
    .sort((x, y) => y.score - x.score)
  const usedPeople = new Set<string>()
  const usedKinds = new Set<FactKey>()
  const out: Fact[] = []
  for (const { f } of ranked) {
    if (out.length >= 3) break
    if (usedKinds.has(f.key) || f.about.some((p) => usedPeople.has(p))) continue
    out.push(f)
    usedKinds.add(f.key)
    f.about.forEach((p) => usedPeople.add(p))
  }
  return out
}
