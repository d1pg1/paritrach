import { db } from "@/lib/db"
import { getTranslations } from "next-intl/server"
import Link from "next/link"
import { CreateRoundForm } from "./CreateRoundForm"
import { CreateSeasonForm } from "./CreateSeasonForm"
import { StartSeasonForm } from "./StartSeasonForm"
import { CurrentSeasonNameEditor } from "./CurrentSeasonNameEditor"
import { CompetitionBadge } from "@/components/cup/CompetitionBadge"

const STATUS_COLOR: Record<string, string> = {
  SETUP: "text-subtle",
  BETTING: "text-accent",
  CLOSED: "text-muted",
  RESULTS: "text-fg",
}

interface RoundRow {
  id: string
  name: string
  status: string
  competition: string
  cupStage: string | null
  _count: { matches: number; bets: number }
}

export default async function AdminPage() {
  const t = await getTranslations("admin")

  const [rounds, settings, allUsers, currentContestants] = await Promise.all([
    db.round.findMany({
      orderBy: { createdAt: "desc" },
      include: {
        _count: { select: { matches: true, bets: true } },
      },
    }),
    db.settings.findUnique({ where: { id: "singleton" } }),
    db.user.findMany({
      select: { id: true, username: true, nickname: true },
      orderBy: { username: "asc" },
    }),
    db.seasonContestant.findMany({ where: { seasonId: null }, select: { userId: true } }),
  ])

  const currentContestantIds = new Set(currentContestants.map((c) => c.userId))
  const startSeasonUsers = allUsers.map((u) => ({ ...u, isContestant: currentContestantIds.has(u.id) }))

  return (
    <div>
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-2xl font-bold">{t("title")}</h1>
        <div className="flex items-center gap-2">
          <Link
            href="/admin/contestants"
            className="bg-surface-2 hover:bg-surface-3 text-fg font-bold rounded-lg px-4 py-2 text-sm transition-colors"
          >
            {t("contestants")}
          </Link>
          <Link
            href="/admin/cup"
            className="bg-surface-2 hover:bg-surface-3 text-fg font-bold rounded-lg px-4 py-2 text-sm transition-colors"
          >
            {t("cup")}
          </Link>
          <CreateSeasonForm initialName={settings?.currentSeasonName ?? null} />
          <StartSeasonForm users={startSeasonUsers} />
          <CreateRoundForm />
        </div>
      </div>

      <CurrentSeasonNameEditor initialName={settings?.currentSeasonName ?? null} />

      {rounds.length === 0 ? (
        <p className="text-muted">{t("noRounds")}</p>
      ) : (
        <div className="space-y-3">
          {(rounds as RoundRow[]).map((r) => (
            <Link
              key={r.id}
              href={`/admin/rounds/${r.id}`}
              className="flex items-center justify-between bg-surface border border-line rounded-xl px-5 py-4 hover:border-yellow-500 transition-colors"
            >
              <div>
                <div className="flex items-center gap-2">
                  <p className="font-semibold text-fg">{r.name}</p>
                  <CompetitionBadge competition={r.competition} cupStage={r.cupStage} />
                </div>
                <p className="text-sm text-muted mt-0.5">
                  {t("matchesCount", { matches: r._count.matches, bets: r._count.bets })}
                </p>
              </div>
              <span className={`text-sm font-medium ${STATUS_COLOR[r.status]}`}>
                {r.status}
              </span>
            </Link>
          ))}
        </div>
      )}
    </div>
  )
}
