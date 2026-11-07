"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { useTranslations } from "next-intl"

export function TieOverrideSelect({
  stage,
  slot,
  a,
  b,
  value,
}: {
  stage: string
  slot: number
  a: { id: string; name: string }
  b: { id: string; name: string }
  value: string | null
}) {
  const t = useTranslations("cup")
  const router = useRouter()
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function change(winnerId: string | null) {
    setSaving(true)
    setError(null)
    const res = await fetch("/api/admin/cup/override", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ stage, slot, winnerId }),
    })
    setSaving(false)
    if (!res.ok) setError(await res.text())
    router.refresh()
  }

  return (
    <div className="flex items-center gap-1">
      <select
        aria-label={t("overrideLabel")}
        disabled={saving}
        value={value ?? ""}
        onChange={(e) => change(e.target.value || null)}
        className="bg-panel border border-line-2 text-fg rounded px-1.5 py-0.5 text-xs disabled:opacity-50"
      >
        <option value="">{t("overrideAuto")}</option>
        <option value={a.id}>{a.name}</option>
        <option value={b.id}>{b.name}</option>
      </select>
      {error && <span className="text-xs text-danger">{error}</span>}
    </div>
  )
}
