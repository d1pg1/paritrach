"use client"

import { useEffect, useState } from "react"
import { useTranslations } from "next-intl"

/**
 * "Install as an app". Android/Chrome: the browser's own install prompt.
 * iPhone (no API for it): a sheet with the Safari steps. Hidden once PariTrach runs as an app.
 * Mounted once in the app layout; also opened from the user menu via openInstall().
 */
export const OPEN_INSTALL_EVENT = "paritrach:open-install"
export function openInstall() {
  window.dispatchEvent(new Event(OPEN_INSTALL_EVENT))
}

const DISMISS_KEY = "paritrach:install-banner-dismissed"
// The browser's install prompt arrives once per page load; kept outside React so listeners always see it.
const latest: { prompt: BIPEvent | null } = { prompt: null }

type BIPEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> }
type Env = "hidden" | "ios" | "android" | "inapp" | "other"

function detectEnv(): Env {
  const standalone =
    matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone
  if (standalone) return "hidden"
  const ua = navigator.userAgent
  const ios = /iPhone|iPad|iPod/.test(ua) || (ua.includes("Macintosh") && navigator.maxTouchPoints > 1)
  const android = /Android/.test(ua)
  // Telegram, Instagram… can't install web apps: Android WebViews ("; wv)"), iOS WKWebViews without "Safari/".
  const inapp =
    /Instagram|FBAN|FBAV|FB_IAB|Line\/|TikTok|Messenger|WhatsApp|Telegram|Viber|Snapchat/i.test(ua) ||
    (android && /; wv\)/.test(ua)) ||
    (ios && !/Safari\//.test(ua) && !/CriOS|FxiOS|EdgiOS/.test(ua))
  return inapp ? "inapp" : ios ? "ios" : android ? "android" : "other"
}

/** Whether the install entry makes sense here (used by the user menu). */
export function useCanInstall() {
  const [can, setCan] = useState(false)
  useEffect(() => {
    const env = detectEnv()
    setCan(env !== "hidden" && env !== "other")
    const onPrompt = () => setCan(true)
    const onInstalled = () => setCan(false)
    addEventListener("beforeinstallprompt", onPrompt)
    addEventListener("appinstalled", onInstalled)
    return () => {
      removeEventListener("beforeinstallprompt", onPrompt)
      removeEventListener("appinstalled", onInstalled)
    }
  }, [])
  return can
}

export function InstallApp() {
  const t = useTranslations("install")
  const [env, setEnv] = useState<Env>("hidden")
  const [open, setOpen] = useState(false)
  const [banner, setBanner] = useState(false)

  useEffect(() => {
    const e = detectEnv()
    setEnv(e)
    setBanner(e !== "hidden" && e !== "other" && !localStorage.getItem(DISMISS_KEY))
    if (e !== "hidden" && "serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {})
    const onPrompt = (ev: Event) => {
      ev.preventDefault()
      latest.prompt = ev as BIPEvent
      if (!localStorage.getItem(DISMISS_KEY)) setBanner(true)
    }
    const onInstalled = () => {
      setEnv("hidden")
      setBanner(false)
      setOpen(false)
    }
    const onOpen = () => void start()
    addEventListener("beforeinstallprompt", onPrompt)
    addEventListener("appinstalled", onInstalled)
    addEventListener(OPEN_INSTALL_EVENT, onOpen)
    return () => {
      removeEventListener("beforeinstallprompt", onPrompt)
      removeEventListener("appinstalled", onInstalled)
      removeEventListener(OPEN_INSTALL_EVENT, onOpen)
    }
  }, [])

  async function start() {
    const p = latest.prompt
    if (p) {
      await p.prompt()
      const { outcome } = await p.userChoice
      latest.prompt = null
      if (outcome === "accepted") {
        setEnv("hidden")
        setBanner(false)
      }
      return
    }
    setOpen(true)
  }

  function dismiss() {
    localStorage.setItem(DISMISS_KEY, "1")
    setBanner(false)
  }

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false)
    document.addEventListener("keydown", onKey)
    return () => document.removeEventListener("keydown", onKey)
  }, [open])

  if (env === "hidden") return null

  const steps = env === "ios" ? (t.raw("ios") as string[]) : env === "android" ? (t.raw("android") as string[]) : null

  return (
    <>
      {banner && (
        <div className="sm:hidden fixed inset-x-3 bottom-[calc(0.75rem+env(safe-area-inset-bottom))] z-30 flex items-center gap-3 rounded-2xl border border-accent-3/70 bg-surface/95 backdrop-blur px-3 py-2.5 shadow-lg shadow-black/40">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/icon-v2-192.png" width={36} height={36} alt="" className="rounded-lg flex-none" />
          <button type="button" onClick={() => void start()} className="flex-1 min-w-0 text-left">
            <span className="block text-sm font-semibold text-fg leading-tight">{t("bannerTitle")}</span>
            <span className="block text-xs text-subtle leading-tight mt-0.5">{t("bannerText")}</span>
          </button>
          <button
            type="button"
            onClick={() => void start()}
            className="flex-none rounded-full bg-accent text-black text-xs font-bold px-3 py-1.5"
          >
            {t("button")}
          </button>
          <button type="button" onClick={dismiss} aria-label={t("close")} className="flex-none text-subtle text-lg leading-none px-1">
            ×
          </button>
        </div>
      )}

      {open && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-end sm:items-center justify-center" onClick={() => setOpen(false)}>
          <div
            className="w-full max-w-md rounded-t-3xl sm:rounded-3xl border border-line bg-surface px-5 pt-6 pb-[calc(2rem+env(safe-area-inset-bottom))]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-3.5 mb-5">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/icon-v2-192.png" width={52} height={52} alt="" className="rounded-xl" />
              <div>
                <h3 className="font-display font-bold text-lg text-fg leading-tight">{t("title")}</h3>
                <p className="text-sm text-subtle mt-0.5">{t("after")}</p>
              </div>
            </div>

            {steps ? (
              <ol className="space-y-2.5">
                {steps.map((s, i) => (
                  <li key={i} className="flex items-center gap-3 rounded-xl bg-surface-2 px-3.5 py-3">
                    <span className="flex-none w-7 h-7 rounded-full bg-accent text-black font-bold text-sm grid place-items-center">
                      {i + 1}
                    </span>
                    <span className="flex-1 text-sm text-fg">{s}</span>
                    {env === "ios" && i === 0 && (
                      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#0a84ff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden className="flex-none">
                        <path d="M12 3v12M8 7l4-4 4 4" />
                        <path d="M6 11H5a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-8a1 1 0 0 0-1-1h-1" />
                      </svg>
                    )}
                  </li>
                ))}
              </ol>
            ) : (
              <p className="text-sm text-fg-3 leading-relaxed">{env === "inapp" ? t("inapp") : t("other")}</p>
            )}

            {env === "ios" && <div className="text-center text-3xl text-accent mt-4 animate-bounce" aria-hidden>↓</div>}

            <button
              type="button"
              onClick={() => setOpen(false)}
              className="mt-5 w-full rounded-xl bg-accent text-black font-bold py-3"
            >
              {t("done")}
            </button>
          </div>
        </div>
      )}
    </>
  )
}

