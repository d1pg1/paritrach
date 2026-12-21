"use client"

import { openRules } from "@/components/RulesHelpButton"
import { openInstall, useCanInstall } from "@/components/InstallApp"
import { useEffect, useRef, useState } from "react"
import { useLocale, useTranslations } from "next-intl"
import { useRouter } from "next/navigation"

export const LOCALES = [
  { code: "ru", label: "RU", name: "Русский" },
  { code: "uk", label: "UA", name: "Українська" },
  { code: "en", label: "EN", name: "English" },
  { code: "pl", label: "PL", name: "Polski" },
]

export function setLocaleCookie(code: string) {
  document.cookie = `NEXT_LOCALE=${code}; path=/; max-age=315360000`
}

// One compact button in the header (name + chevron). Language, theme and sign-out live
// inside, since they are set once and rarely touched again.
export function UserMenu({ name, signOutAction }: { name: string; signOutAction: () => Promise<void> }) {
  const t = useTranslations("nav")
  const tInstall = useTranslations("install")
  const canInstall = useCanInstall()
  const locale = useLocale()
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    function onDown(e: MouseEvent | TouchEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener("mousedown", onDown)
    document.addEventListener("touchstart", onDown)
    return () => {
      document.removeEventListener("mousedown", onDown)
      document.removeEventListener("touchstart", onDown)
    }
  }, [open])

  function switchLocale(code: string) {
    setLocaleCookie(code)
    setOpen(false)
    router.refresh()
  }

  function toggleTheme() {
    const next = document.documentElement.dataset.theme === "light" ? "dark" : "light"
    document.documentElement.dataset.theme = next
    document.cookie = `THEME=${next}; path=/; max-age=315360000`
  }

  const initial = name.trim().charAt(0).toUpperCase() || "?"

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex items-center gap-2 rounded-full border border-line-2 hover:border-line-4 pl-1 pr-2.5 py-1 transition-colors"
      >
        <span className="w-6 h-6 rounded-full bg-accent text-black text-xs font-bold grid place-items-center">{initial}</span>
        <span className="max-w-28 truncate text-sm text-fg-2">{name}</span>
        <svg width="12" height="12" viewBox="0 0 20 20" fill="currentColor" className="text-subtle" aria-hidden>
          <path d="M5.23 7.21a.75.75 0 011.06.02L10 11.06l3.71-3.83a.75.75 0 111.08 1.04l-4.25 4.39a.75.75 0 01-1.08 0L5.21 8.27a.75.75 0 01.02-1.06z" />
        </svg>
      </button>
      {open && (
        <div className="absolute right-0 top-full mt-1.5 z-40 w-56 rounded-xl border border-line-2 bg-surface shadow-xl shadow-black/40 p-1.5">
          <p className="px-2.5 pt-1.5 pb-1 text-[10px] uppercase tracking-wider text-subtle">{t("language")}</p>
          <div className="grid grid-cols-4 gap-1 px-1 pb-1.5">
            {LOCALES.map((l) => (
              <button
                key={l.code}
                type="button"
                onClick={() => switchLocale(l.code)}
                title={l.name}
                className={`text-xs py-1.5 rounded-md transition-colors ${
                  locale === l.code ? "bg-accent text-black font-semibold" : "text-muted hover:bg-surface-2"
                }`}
              >
                {l.label}
              </button>
            ))}
          </div>
          <div className="border-t border-line my-1" />
          <button
            type="button"
            onClick={toggleTheme}
            className="w-full text-left text-sm px-2.5 py-2 rounded-md text-fg-3 hover:bg-surface-2 transition-colors"
          >
            <span className="light:hidden">☀ {t("lightTheme")}</span>
            <span className="hidden light:inline">☾ {t("darkTheme")}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setOpen(false)
              openRules()
            }}
            className="w-full text-left text-sm px-2.5 py-2 rounded-md text-fg-3 hover:bg-surface-2 transition-colors"
          >
            ? {t("rules")}
          </button>
          {canInstall && (
            <button
              type="button"
              onClick={() => {
                setOpen(false)
                openInstall()
              }}
              className="w-full text-left text-sm px-2.5 py-2 rounded-md text-accent hover:bg-surface-2 transition-colors"
            >
              📲 {tInstall("menu")}
            </button>
          )}
          <form action={signOutAction}>
            <button
              type="submit"
              className="w-full text-left text-sm px-2.5 py-2 rounded-md text-fg-3 hover:bg-surface-2 hover:text-danger transition-colors"
            >
              {t("signOut")}
            </button>
          </form>
        </div>
      )}
    </div>
  )
}

// Shown once to anyone who has never picked a language (no NEXT_LOCALE cookie).
export function LanguagePrompt() {
  const router = useRouter()
  const [hidden, setHidden] = useState(false)
  if (hidden) return null

  function choose(code: string) {
    setLocaleCookie(code)
    setHidden(true)
    router.refresh()
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm grid place-items-center p-6">
      <div className="w-full max-w-xs rounded-2xl border border-line-2 bg-surface p-6 text-center">
        <p className="font-display text-lg font-bold text-fg">Язык · Мова · Language</p>
        <div className="mt-5 grid grid-cols-2 gap-2">
          {LOCALES.map((l) => (
            <button
              key={l.code}
              type="button"
              onClick={() => choose(l.code)}
              className="rounded-xl border border-line-2 hover:border-accent hover:text-accent py-3 text-sm font-medium text-fg-2 transition-colors"
            >
              {l.name}
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}
