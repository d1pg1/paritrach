# Cup Tournament — Implementation Spec

Requirements: [cup-tournament.md](cup-tournament.md) (FR-x references below point there).

## Overview

- A round gets a **competition** (`LEAGUE` | `CUP`) and, for Cup, a **stage**.
- The **draw** is the only stored Cup state: the ordered bracket positions of the qualified contestants.
- Everything else is **computed on read** by pure functions in `src/lib/cup.ts`: the qualification table, tie scores, winners, advancement and the Cup winner. Inputs are rounds, bets and admin overrides. Nothing has to be kept in sync after settlement, overrides or late re-settlement.
- The current season works like it does now (`seasonId = null`). Archiving a season moves the Cup rows along with its rounds.

```
Qualification rounds (CUP/QUALIFICATION) ──settled──► qualification table (computed)
                                                         │
                                Admin: "Run draw" ───────┘──► CupBracketSlot rows (stored)
                                                                     │
Knockout rounds (CUP/QF, SF, FINAL) ──settled──► bracket (computed) ◄┘ + CupTieOverride rows
```

---

## Scoring rule (shared)

The existing scoreboard metric is extracted into a shared helper and reused everywhere:

- `points` = number of winning bets.
- `coefScore` = for each round, the **product** of that round's winning coefficients; then the **sum** over rounds. This is exactly what the League scoreboard does today ([scoreboard/page.tsx:64-73](../src/app/(app)/scoreboard/page.tsx)). In a single knockout round it reduces to the product of the winning coefficients.
- An unbet match has no `Bet` row, so it contributes nothing. That already gives FR-2.3 (unbet = lost).
- Comparator (FR-2.4): `points desc → coefScore desc → username asc` (plain code-point comparison, not locale-dependent).

---

## Data Model Changes

```prisma
enum Competition {
  LEAGUE
  CUP
}

enum CupStage {
  QUALIFICATION
  ROUND_OF_16
  QUARTER_FINAL
  SEMI_FINAL
  FINAL
}

model Round {
  // ...existing fields
  competition Competition @default(LEAGUE)
  cupStage    CupStage?   // required iff competition = CUP
}

// Stored result of the draw. Position p and p^1 form a first-stage tie:
// (0,1) = tie 0, (2,3) = tie 1, ...
model CupBracketSlot {
  id        String   @id @default(cuid())
  seasonId  String?  // null = current season (same convention as SeasonContestant)
  position  Int      // 0..N-1
  userId    String
  seed      Int      // qualification place, 1-based (for display)
  createdAt DateTime @default(now())
  season    Season?  @relation(fields: [seasonId], references: [id])
  user      User     @relation(fields: [userId], references: [id])

  @@unique([position], map: "cbs_current_pos_uniq", where: raw("(\"seasonId\" IS NULL)"))
  @@unique([seasonId, position], map: "cbs_season_pos_uniq", where: raw("(\"seasonId\" IS NOT NULL)"))
}

// Admin override of a tie winner (FR-7.3). A tie is identified by stage + slot.
model CupTieOverride {
  id        String   @id @default(cuid())
  seasonId  String?
  stage     CupStage
  slot      Int      // tie index within the stage, 0-based
  winnerId  String
  createdAt DateTime @default(now())
  season    Season?  @relation(fields: [seasonId], references: [id])
  winner    User     @relation(fields: [winnerId], references: [id])

  @@unique([stage, slot], map: "cto_current_uniq", where: raw("(\"seasonId\" IS NULL)"))
  @@unique([seasonId, stage, slot], map: "cto_season_uniq", where: raw("(\"seasonId\" IS NOT NULL)"))
}
```

Back-relations: `Season.cupSlots`, `Season.cupOverrides`, `User.cupSlots`, `User.cupOverrideWins`.

Migration `add_cup`: additive. Existing rounds get `competition = LEAGUE` from the default. No backfill.

Supported bracket sizes: N ∈ {2, 4, 8, 16}, i.e. up to 31 contestants. With more, N stays at 16. Larger brackets are out of scope.

---

## Core Library — `src/lib/cup.ts`

The pure functions take no DB access, so they can be tested with a script.

```ts
type Stats = { userId: string; username: string; points: number; coefScore: number }

// Shared with the League scoreboard
computeStats(bets: { userId; roundId; coefficient; isWinner }[]): Map<userId, { points; coefScore }>
compareStats(a: Stats, b: Stats): number   // FR-2.4 order

bracketSize(contestantCount: number): number   // largest power of 2 ≤ count, capped at 16; 0 if < 2
stagesFor(n: number): CupStage[]               // 8 → [QUARTER_FINAL, SEMI_FINAL, FINAL]
firstStage(n): CupStage

// FR-4: pots, random pairing, random tie order
drawBracket(ranked: Stats[], n: number, rng = cryptoRandomInt): { position; userId; seed }[]
//   pot1 = ranked[0..n/2), pot2 = ranked[n/2..n)
//   shuffle(pot1), shuffle(pot2)   (Fisher–Yates, crypto.randomInt)
//   tie i = (pot1[i], pot2[i]) → positions 2i, 2i+1
//   n = 2 → no shuffle, positions = [1st, 2nd]

type Tie = {
  stage: CupStage; slot: number
  a: string | null; b: string | null     // userIds; null = TBD
  aStats?: Stats; bStats?: Stats
  winnerId: string | null
  overridden: boolean
  roundId: string | null
}

// Builds the whole bracket stage by stage.
// Stage k, slot s takes its participants from the winners of stage k-1, slots 2s and 2s+1.
// A tie's winner is: override ?? (round.status === RESULTS && both sides known ? compare(aStats, bStats) : null)
buildBracket(input: {
  slots: CupBracketSlot[]
  rounds: { id; cupStage; status }[]        // knockout rounds of the season
  bets: { userId; roundId; coefficient; isWinner }[]
  overrides: CupTieOverride[]
  usernames: Map<userId, string>
}): { stages: { stage: CupStage; ties: Tie[] }[]; winnerId: string | null }

// Contestant status for UI and notifications
cupStatus(userId, qualifiedIds, bracket): "ACTIVE" | "OUT" | "WINNER"
```

The DB-facing loader returns everything the Cup page needs in one call:

```ts
loadCup(seasonId: string | null): Promise<{
  qualification: { rows: Stats[]; cutAt: number; complete: boolean }   // complete = ≥1 qual round and all in RESULTS
  drawn: boolean
  bracket: ReturnType<typeof buildBracket> | null
  status: Map<userId, "ACTIVE" | "OUT" | "WINNER">
}>
```

Rules encoded in the loader:
- The qualification table includes **all** season contestants, so people with 0 bets show with 0 points.
- `cutAt = bracketSize(contestants.length)`.
- Before the draw, nobody is OUT. After the draw, users without a bracket slot are OUT.

---

## Changes by File

### 1. Schema + migration
`prisma/schema.prisma` as above, then `prisma migrate dev --name add_cup`.

### 2. League scoreboard isolation (FR-1.4)
- [src/app/(app)/scoreboard/page.tsx](../src/app/(app)/scoreboard/page.tsx): add `competition: "LEAGUE"` to both `round:` filters on bets. Replace the inline stats calculation with `computeStats` / `compareStats` from `cup.ts`. Behaviour must stay identical, including the "Rounds" column.
- [src/app/api/scoreboard/route.ts](../src/app/api/scoreboard/route.ts): used per round from the admin page. No change needed.

### 3. Round creation (FR-7.1)
- [src/app/api/admin/rounds/route.ts](../src/app/api/admin/rounds/route.ts) `POST` accepts `{ name, competition?, cupStage? }`. Validation:
  - `competition` defaults to `LEAGUE`. `cupStage` is required iff `CUP`, and must be null for `LEAGUE`.
  - Knockout stage (not `QUALIFICATION`): the draw must exist for the current season, the stage must be in `stagesFor(N)`, and no other current-season round may have the same `cupStage`. Return 400 with a message otherwise.
  - `QUALIFICATION`: no count limit. The admin is responsible (FR-7.4).
  - The number of eligible matches is **not** validated anywhere (FR-7.4).
- [src/app/admin/CreateRoundForm.tsx](../src/app/admin/CreateRoundForm.tsx): add a competition select (League / Cup). When Cup is selected, show a stage select. The rest of the form is unchanged.

### 4. Settlement
- No changes to [settle-round.ts](../src/lib/settle-round.ts). The bracket is computed on read, so a round reaching `RESULTS` is picked up automatically.

### 5. Draw — `POST /api/admin/cup/draw` (FR-4, FR-7.2)
Admin only. Transaction:
1. Reject if current-season slots already exist (409).
2. `loadCup(null)`. Reject unless `qualification.complete` and contestants ≥ 2.
3. `drawBracket(qualification.rows, N)` → `createMany` CupBracketSlot.

`DELETE /api/admin/cup/draw` (redo the draw): allowed only if no current-season knockout round exists. Deletes slots and overrides.

### 6. Tie override — `PUT /api/admin/cup/override` (FR-7.3)
Body `{ stage, slot, winnerId | null }`. `winnerId` must be one of the tie's current participants (from `buildBracket`). `null` deletes the override. The new winner advances automatically on the next read. Overrides in later stages whose winner is no longer a participant are deleted in the same request.

### 7. Cup page — `src/app/(app)/cup/page.tsx` (FR-8.1)
- `SeasonSelector`, same as on the Scoreboard and Rounds pages.
- **Qualification table**: columns are rank, player, points, coef score, status badge. A divider after row `cutAt`; rows below it are dimmed.
- **Bracket**: one column per stage. Each tie card shows both players (avatar, name, seed), points / coef score once the round has started settling, and the winner highlighted. Unknown participants show "TBD", and an "overridden" mark appears where it applies.
- Cup winner banner when `bracket.winnerId` is set.
- Before the draw: "Draw pending" placeholder.
- Add a "Cup" link to the nav in [src/app/(app)/layout.tsx](../src/app/(app)/layout.tsx).

### 8. Admin Cup panel — `src/app/admin/cup/page.tsx`
Read-only view of the qualification table and bracket (it reuses the Cup page components), plus:
- a "Run draw" button, disabled with a reason until qualification is complete;
- a "Redo draw" button while allowed;
- per tie, a winner override select (A / B / Auto).

Link to it from [src/app/admin/page.tsx](../src/app/admin/page.tsx) next to "Contestants".

### 9. Round lists and round page (FR-8.2, FR-8.3)
- [rounds/page.tsx](../src/app/(app)/rounds/page.tsx) and [admin/page.tsx](../src/app/admin/page.tsx): show a badge with `League` or `Cup · <stage>`.
- [rounds/[id]/page.tsx](../src/app/(app)/rounds/[id]/page.tsx): for knockout rounds, a header block with the current user's tie: opponent, live head-to-head points / coef score, and a "you are out of competition" note for OUT users. A compact list of all ties in this stage.
- Betting ([api/bets/route.ts](../src/app/api/bets/route.ts)): **no change**. OUT users can still bet (FR-6.1).

### 10. Season archive (FR-8.4)
- [api/admin/seasons/route.ts](../src/app/api/admin/seasons/route.ts): inside the transaction, also `updateMany` CupBracketSlot and CupTieOverride from `seasonId: null` to the new season id.
- Archived seasons show League and Cup winners: the Scoreboard page header shows the League #1, and the Cup page shows the Cup winner banner. Both are read through `SeasonSelector`.

### 11. Telegram (FR-9)
- [telegram-notifications.ts](../src/lib/telegram-notifications.ts) `getUsersWithMissingBets`: if the round is a CUP knockout round, restrict contestants to the participants of that stage's ties (`buildBracket` → `stage.ties` → a/b). LEAGUE and QUALIFICATION rounds are unchanged.
- [round-opened/route.ts](../src/app/api/telegram/round-opened/route.ts) and [reminder/route.ts](../src/app/api/telegram/reminder/route.ts): add the competition label to the message, e.g. `🏆 Cup · Quarter-final <b>name</b> is open for betting!`.

### 12. i18n (FR-8.5)
New keys in `messages/{en,ru,uk,pl}.json`:
- `nav.cup`;
- a `cup.*` namespace: titles, table headers, statuses, draw pending, TBD, winner, overridden;
- `competition.LEAGUE|CUP`;
- `cupStage.*`;
- admin form labels and errors.

---

## Task Order

1. Schema + migration.
2. `src/lib/cup.ts` pure functions + `scripts/check-cup.ts` verification script (see below).
3. Scoreboard refactor + LEAGUE filter. Check that the current season's numbers are unchanged.
4. Round creation API + form.
5. `loadCup`, Cup page, nav link.
6. Draw API + admin Cup panel.
7. Knockout round page block, round list badges.
8. Override API + UI.
9. Season archive.
10. Telegram changes.
11. i18n for all four locales.

---

## Verification

There's no test runner in the repo. Add `scripts/check-cup.ts` (run with `npx tsx`), in the style of the existing scripts, that asserts:
- `bracketSize`: 1→0, 2→2, 3→2, 7→4, 8→8, 10→8, 16→16, 40→16.
- `compareStats`: points beat coef score; coef score beats username; usernames break exact ties.
- `drawBracket` (seeded rng, 10 contestants): 8 slots; each tie has exactly one of places 1–4 and one of places 5–8; places 9–10 are absent.
- `buildBracket`: winners advance to slot `s>>1`; an unsettled round gives winner `null`; an override beats the computed result; a missing bet counts as lost; a tie with both sides at 0 points goes to the alphabetically first username.

Manual check on a local DB with `prisma/simulate-results.ts`-style data:
- League scoreboard numbers are unchanged after the migration.
- Full Cup flow: 2 qualification rounds → draw → QF/SF/F rounds → Cup winner shown.
- Archive season → League and Cup history still visible under the archived season.

---

## Out of Scope

- Brackets larger than 16, byes.
- Enforcing match counts per round.
- Changing contestants after the draw. The admin can redo the draw before knockout rounds exist.
