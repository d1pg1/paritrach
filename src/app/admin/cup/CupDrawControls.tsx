"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { useTranslations } from "next-intl"

export function CupDrawControls({
  drawn,
  drawDisabledReason,
  canRedo,
}: {
  drawn: boolean
  drawDisabledReason: string | null
  canRedo: boolean
}) {
  const t = useTranslations("cup")
  const router = useRouter()
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function call(method: "POST" | "DELETE") {
    if (method === "DELETE" && !confirm(t("redoConfirm"))) return
    setLoading(true)
    setError(null)
    const res = await fetch("/api/admin/cup/draw", { method })
    setLoading(false)
    if (!res.ok) setError(await res.text())
    router.refresh()
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <div className="flex items-center gap-2">
        {!drawn && (
          <button
            onClick={() => call("POST")}
            disabled={loading || drawDisabledReason != null}
            className="bg-yellow-400 hover:bg-yellow-300 disabled:opacity-50 text-black font-bold rounded-lg px-4 py-2 text-sm transition-colors"
          >
            {loading ? "…" : t("runDraw")}
          </button>
        )}
        {drawn && canRedo && (
          <button
            onClick={() => call("DELETE")}
            disabled={loading}
            className="bg-surface-2 hover:bg-surface-3 disabled:opacity-50 text-fg font-bold rounded-lg px-4 py-2 text-sm transition-colors"
          >
            {loading ? "…" : t("redoDraw")}
          </button>
        )}
      </div>
      {!drawn && drawDisabledReason && <p className="text-xs text-subtle">{drawDisabledReason}</p>}
      {error && <p className="text-xs text-danger">{error}</p>}
    </div>
  )
}
