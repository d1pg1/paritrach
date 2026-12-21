import { auth } from "@/lib/auth"
import { signOut } from "@/lib/auth"
import { RulesHelpButton } from "@/components/RulesHelpButton"
import { InstallApp } from "@/components/InstallApp"
import { UserMenu, LanguagePrompt } from "@/components/UserMenu"
import { getTranslations } from "next-intl/server"
import { cookies } from "next/headers"
import Link from "next/link"

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const session = await auth()
  const t = await getTranslations("nav")
  const hasChosenLocale = Boolean((await cookies()).get("NEXT_LOCALE")?.value)

  async function signOutAction() {
    "use server"
    await signOut({ redirectTo: "/login" })
  }

  const linkCls = "text-sm font-medium text-fg-3 hover:text-accent transition-colors"

  return (
    <div className="flex flex-col min-h-screen">
      <header className="border-b border-line bg-page/85 backdrop-blur sticky top-0 z-20 pt-[env(safe-area-inset-top)]">
        {/* Phones: logo + user menu, then links. sm+: one row. */}
        <div className="max-w-5xl mx-auto px-4 py-2.5 sm:py-0 sm:h-14 flex flex-wrap sm:flex-nowrap items-center justify-between gap-x-6 gap-y-2">
          <Link href="/rounds" className="font-display font-extrabold text-accent text-base sm:text-lg tracking-wide uppercase">
            PariTrach
          </Link>
          <nav className="order-last sm:order-none w-full sm:w-auto sm:mr-auto flex items-center gap-5 sm:gap-6">
            <Link href="/rounds" className={linkCls}>{t("rounds")}</Link>
            <Link href="/scoreboard" className={linkCls}>{t("scoreboard")}</Link>
            <Link href="/cup" className={linkCls}>{t("cup")}</Link>
            {session?.user?.role === "ADMIN" && (
              <Link href="/admin" className="text-sm font-medium text-accent-2 hover:text-accent transition-colors">
                {t("admin")}
              </Link>
            )}
          </nav>
          <UserMenu name={session?.user?.name ?? ""} signOutAction={signOutAction} />
        </div>
      </header>
      <main className="flex-1 max-w-5xl mx-auto w-full px-4 py-6">{children}</main>
      <RulesHelpButton />
      <InstallApp />
      {!hasChosenLocale && <LanguagePrompt />}
    </div>
  )
}
