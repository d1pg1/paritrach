"use client"

import { useEffect, useRef, useState } from "react"
import { useRouter, useSearchParams } from "next/navigation"
import { useTranslations } from "next-intl"

interface Season {
  id: string
  name: string
}

interface Props {
  seasons: Season[]
  currentSeasonId: string | null
  currentSeasonName?: string | null
}

// Compact season picker: shows only the selected season as a pill; the full history
// (archived seasons, Cup, warm-ups…) opens in a dropdown. The current season stays the default.
export function SeasonSelector({ seasons, currentSeasonId, currentSeasonName }: Props) {
  const t = useTranslations("seasons")
  const router = useRouter()
  const searchParams = useSearchParams()
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    function onDown(e: MouseEvent | TouchEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false)
    }
    document.addEventListener("mousedown", onDown)
    document.addEventListener("touchstart", onDown)
    document.addEventListener("keydown", onKey)
    return () => {
      document.removeEventListener("mousedown", onDown)
      document.removeEventListener("touchstart", onDown)
      document.removeEventListener("keydown", onKey)
    }
  }, [open])

  function select(seasonId: string | null) {
    setOpen(false)
    const params = new URLSearchParams(searchParams.toString())
    if (seasonId === null) params.delete("seasonId")
    else params.set("seasonId", seasonId)
    const qs = params.toString()
    router.push(qs ? `?${qs}` : "?")
  }

  const defaultLabel = currentSeasonName || t("current")
  const options: { id: string | null; name: string }[] = [{ id: null, name: defaultLabel }, ...seasons]
  const selected = options.find((o) => o.id === currentSeasonId) ?? options[0]
  const isDefault = selected.id === null

  return (
    <div ref={ref} className="relative inline-block mb-6">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="listbox"
        aria-expanded={open}
        className={`flex items-center gap-2 text-sm pl-3.5 pr-2.5 py-1.5 rounded-full border transition-colors ${
          isDefault
            ? "border-line-2 text-fg-2 hover:border-line-4"
            : "border-accent text-accent hover:border-accent-hi"
        }`}
      >
        <span className="text-[11px] uppercase tracking-wider text-subtle">{t("label")}</span>
        <span className="font-semibold">{selected.name}</span>
        <svg
          width="14"
          height="14"
          viewBox="0 0 20 20"
          fill="currentColor"
          className={`text-subtle transition-transform ${open ? "rotate-180" : ""}`}
          aria-hidden
        >
          <path d="M5.23 7.21a.75.75 0 011.06.02L10 11.06l3.71-3.83a.75.75 0 111.08 1.04l-4.25 4.39a.75.75 0 01-1.08 0L5.21 8.27a.75.75 0 01.02-1.06z" />
        </svg>
      </button>
      {open && (
        <ul
          role="listbox"
          className="absolute left-0 top-full mt-1.5 z-30 min-w-56 max-h-80 overflow-auto rounded-xl border border-line-2 bg-surface shadow-xl shadow-black/40 py-1"
        >
          {options.map((o) => {
            const active = o.id === selected.id
            return (
              <li key={o.id ?? "current"}>
                <button
                  type="button"
                  role="option"
                  aria-selected={active}
                  onClick={() => select(o.id)}
                  className={`w-full flex items-center justify-between gap-3 text-left text-sm px-3.5 py-2 transition-colors ${
                    active ? "text-accent font-semibold" : "text-fg-3 hover:bg-surface-2"
                  }`}
                >
                  <span>{o.name}</span>
                  {o.id === null && <span className="text-[10px] uppercase tracking-wider text-subtle">{t("now")}</span>}
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
