# Cup Tournament — Feature Spec (Requirements)

> Status: **requirements agreed**, not implemented. Next step: data model and implementation plan.

## Overview

Add a second competition type — **Cup** — that runs in parallel with the main season (**League**), similar to domestic league + cup in real football. By the end of a season there are two winners: the **League champion** and the **Cup winner**.

The Cup has two stages:

1. **Qualification** — individual scoring (everyone plays for themselves), produces a qualification table.
2. **Knockout (playoff)** — top N from qualification (N = largest power of 2 ≤ number of contestants), seeded draw, single elimination up to the Final.

---

## Terminology

| Term | Meaning |
|---|---|
| League | The existing main season competition (current scoreboard). |
| Cup | The new parallel competition defined here. |
| Cup round | A `Round` that belongs to the Cup instead of the League. |
| Qualification table | Standings built only from Cup qualification rounds. |
| Tie | A head-to-head knockout pairing of two contestants (e.g. QF1: A vs B). |
| Bracket size (N) | Number of contestants who qualify for the knockout stage. |
| Out of competition | A contestant eliminated from the Cup (in qualification or in a knockout tie). |

---

## Functional Requirements

### FR-1. Competition type
- FR-1.1 A season can contain rounds of two competition types: `LEAGUE` (existing behaviour) and `CUP`.
- FR-1.2 The Cup belongs to the same season as the League and uses the same contestant list (`SeasonContestant`).
- FR-1.3 Cup rounds and League rounds are scheduled independently and can be interleaved over the season. The system sets no schedule constraints: no fixed start for qualification and no deadline for the Final. The admin decides when each Cup round happens.
- FR-1.4 Cup rounds **do not count** toward the League. The League scoreboard includes only `LEAGUE` rounds; Cup standings include only `CUP` rounds.
- FR-1.5 Each round belongs to exactly one competition.

### FR-2. Scoring (common to all Cup rounds)
- FR-2.1 Each contestant places 1 bet per eligible match, independent of other contestants. This is the same as the existing League scoring.
- FR-2.2 1 point per winning bet. Secondary metric: sum of coefficients of winning bets.
- FR-2.3 **An unbet match counts as a lost bet** (0 points, 0 coefficient).
- FR-2.4 Ranking / tie-break order everywhere in the Cup:
  1. more points;
  2. higher sum of winning coefficients;
  3. alphabetical by username (A first). This is not expected to happen in practice; it exists only so the order is always strict.

### FR-3. Qualification stage
- FR-3.1 Qualification consists of **2 rounds**, each with **5 eligible matches** → **10 matches total**. The match count is not enforced by the system (see FR-7.4).
- FR-3.2 After both qualification rounds are settled, the system builds the **Cup qualification table** using FR-2.4.
- FR-3.3 Bracket size **N = the largest power of 2 ≤ number of season contestants**. Examples: 10 → 8, 16 → 16, 7 → 4, 5 → 4.
- FR-3.4 Places **1..N** qualify. Places **N+1 and below** are marked out of competition (with 10 contestants: places 9 and 10).
- FR-3.5 If the number of contestants is already a power of 2, everyone qualifies. Qualification is still played, because it decides the seeding (FR-4).
- FR-3.6 A Cup requires at least 2 contestants.

### FR-4. Knockout draw (Champions League style)
- FR-4.1 The draw is seeded by qualification place:
  - **Pot 1 (seeded):** places 1..N/2;
  - **Pot 2 (unseeded):** places N/2+1..N.
- FR-4.2 Each first-stage tie pairs one seeded and one unseeded contestant, drawn randomly. Two seeded contestants can't meet in the first knockout stage.
- FR-4.3 The positions of the ties in the bracket are also drawn randomly. After that the bracket is fixed for the whole Cup: the winner of tie 1 meets the winner of tie 2, and so on. There are no re-draws between stages.
- FR-4.4 The draw is triggered by an admin after qualification is complete. The result is stored permanently and visible to all users.
- FR-4.5 With N = 2 there is no draw: places 1 and 2 go straight to the Final.

### FR-5. Knockout stage
- FR-5.1 There are log2(N) stages, named from the end: …, Round of 16, Quarter-finals, Semi-finals, Final. With 10 contestants (N = 8): **QF (4 ties) → SF (2 ties) → Final (1 tie)**.
- FR-5.2 Each stage is played in one Cup round with **3 eligible matches by default**. The match count is not enforced (see FR-7.4).
- FR-5.3 In each tie both contestants are scored on all eligible matches of that round (FR-2). The winner is decided by FR-2.4.
- FR-5.4 After a knockout round is settled, winners automatically advance to the next stage of the bracket. Losers are marked out of competition.
- FR-5.5 The Final winner is recorded as the **Cup winner** for the season.

### FR-6. Contestants who are out of competition
- FR-6.1 Contestants who are out of competition (eliminated in qualification or in a knockout tie) **can still bet** in later Cup rounds.
- FR-6.2 Their bets are settled and shown, but have no effect on the Cup.
- FR-6.3 They are clearly marked as "out of competition" wherever Cup results are shown.

### FR-7. Admin
- FR-7.1 The round creation and match selection flow stays as it is. The only addition is marking a round as Cup and choosing its stage (`QUALIFICATION` or a knockout stage). Default is `LEAGUE`.
- FR-7.2 Admin action to run the knockout draw (FR-4). Available only when all qualification rounds are settled.
- FR-7.3 Admin can see and override tie results in case of disputes.
- FR-7.4 No validation of the number of eligible matches in Cup rounds. The admin is responsible for adding 5 matches to qualification rounds and 3 to knockout rounds.

### FR-8. UI
- FR-8.1 A **Cup page** shows:
  - the qualification table, with a cut line after place N;
  - the knockout bracket with per-tie results (points and coefficient sum of each side);
  - each contestant's status: active, out of competition, or Cup winner.
- FR-8.2 Round lists show the competition and stage of each round (e.g. "League", "Cup · Qualification", "Cup · Semi-final").
- FR-8.3 Inside a knockout round page, each contestant sees their opponent and the head-to-head score.
- FR-8.4 The season summary/archive shows both the League champion and the Cup winner.
- FR-8.5 All new text is translated into en / ru / uk / pl.

### FR-9. Notifications
- FR-9.1 The existing Telegram notifications (round opened, missing-bet reminder) also work for Cup rounds.
- FR-9.2 The missing-bet reminder for knockout rounds tags only contestants still in the Cup. Contestants who are out of competition can bet but aren't reminded.

---

## Decisions Log

| # | Question | Decision |
|---|---|---|
| Q1 | Do Cup rounds count toward the League? | No (FR-1.4). |
| Q2 | Matches per round? | Qualification 5, knockout 3 by default. Not enforced; the admin is responsible (FR-7.4). |
| Q3 | How is a knockout tie decided? | Points, then coefficient sum (FR-2.4). |
| Q4 | What if it is still equal? | Alphabetical by username; assumed never to happen (FR-2.4). |
| Q5 | No bet placed on a match? | Counts as lost (FR-2.3). |
| Q6 | Can eliminated contestants keep betting? | Yes, marked as out of competition (FR-6). |
| Q7 | Qualification table tie-break? | Same order as knockout ties (FR-2.4). |
| Q8 | Number of contestants not equal to 10? | Cut to the largest power of 2 ≤ the number of contestants (FR-3.3). |
| Q9 | Qualification scoring "as before this season"? | Yes, the existing individual scoring (FR-2). |
| Q10 | How is the draw done? | Champions League style: seeded pots, random pairing (FR-4). |
| Q11 | Schedule constraints? | None; the admin controls timing (FR-1.3). |

---

## Out of Scope (for now)

- Group stage, two-legged ties, third-place match.
- Byes / play-in rounds (non-power-of-2 brackets).
- Multiple Cups per season.
- Changes to League scoring.
