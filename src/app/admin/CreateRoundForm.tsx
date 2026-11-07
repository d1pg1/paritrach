"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { useTranslations } from "next-intl"

const CUP_STAGES = ["QUALIFICATION", "ROUND_OF_16", "QUARTER_FINAL", "SEMI_FINAL", "FINAL"] as const
type CupStageOption = (typeof CUP_STAGES)[number]

const selectClass =
  "bg-surface border border-line-2 text-fg rounded-lg px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-yellow-400"

export function CreateRoundForm() {
  const t = useTranslations("admin")
  const tc = useTranslations("competition")
  const ts = useTranslations("cupStage")
  const [name, setName] = useState("")
  const [competition, setCompetition] = useState<"LEAGUE" | "CUP">("LEAGUE")
  const [cupStage, setCupStage] = useState<CupStageOption>("QUALIFICATION")
  const [open, setOpen] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState("")
  const router = useRouter()

  async function handleCreate() {
    if (!name.trim()) return
    setLoading(true)
    setError("")
    const res = await fetch("/api/admin/rounds", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, competition, cupStage: competition === "CUP" ? cupStage : null }),
    })
    setLoading(false)
    if (!res.ok) {
      setError((await res.text()) || t("createRoundError"))
      return
    }
    setName("")
    setCompetition("LEAGUE")
    setOpen(false)
    router.refresh()
  }

  return (
    <div>
      {!open ? (
        <button
          onClick={() => setOpen(true)}
          className="bg-yellow-400 hover:bg-yellow-300 text-black font-bold rounded-lg px-4 py-2 text-sm transition-colors"
        >
          {t("newRound")}
        </button>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <input
            autoFocus
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={t("roundNamePlaceholder")}
            className="bg-surface border border-line-2 text-fg placeholder-subtle rounded-lg px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-yellow-400"
            onKeyDown={(e) => e.key === "Enter" && handleCreate()}
          />
          <select
            aria-label={t("competitionLabel")}
            value={competition}
            onChange={(e) => setCompetition(e.target.value as "LEAGUE" | "CUP")}
            className={selectClass}
          >
            <option value="LEAGUE">{tc("LEAGUE")}</option>
            <option value="CUP">{tc("CUP")}</option>
          </select>
          {competition === "CUP" && (
            <select
              aria-label={t("cupStageLabel")}
              value={cupStage}
              onChange={(e) => setCupStage(e.target.value as CupStageOption)}
              className={selectClass}
            >
              {CUP_STAGES.map((s) => (
                <option key={s} value={s}>
                  {ts(s)}
                </option>
              ))}
            </select>
          )}
          <button
            onClick={handleCreate}
            disabled={loading || !name.trim()}
            className="bg-yellow-400 hover:bg-yellow-300 disabled:opacity-50 text-black font-bold rounded-lg px-3 py-1.5 text-sm transition-colors"
          >
            {loading ? "…" : t("create")}
          </button>
          <button onClick={() => setOpen(false)} className="text-muted text-sm">
            {t("cancel")}
          </button>
          {error && <p className="text-danger text-sm w-full">{error}</p>}
        </div>
      )}
    </div>
  )
}
