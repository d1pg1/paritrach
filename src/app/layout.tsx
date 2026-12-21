import type { Metadata, Viewport } from "next"
import { Onest, Unbounded, JetBrains_Mono } from "next/font/google"
import { NextIntlClientProvider } from "next-intl"
import { getLocale, getMessages } from "next-intl/server"
import { cookies } from "next/headers"
import "./globals.css"

const body = Onest({ variable: "--font-body", subsets: ["latin", "cyrillic"] })
const heading = Unbounded({ variable: "--font-heading", subsets: ["latin", "cyrillic"], weight: ["500", "700", "800"] })
const numeric = JetBrains_Mono({ variable: "--font-numeric", subsets: ["latin", "cyrillic"], weight: ["500", "700"] })

export const metadata: Metadata = {
  title: "PariTrach",
  description: "Friendly World Cup betting — no real money",
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "PariTrach", statusBarStyle: "black" },
  icons: { apple: "/apple-icon-v2.png", icon: "/icon-v2-192.png" },
}

export const viewport: Viewport = { themeColor: "#000000", width: "device-width", initialScale: 1, viewportFit: "cover" }

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const locale = await getLocale()
  const messages = await getMessages()
  const theme = (await cookies()).get("THEME")?.value === "light" ? "light" : "dark"

  return (
    <html lang={locale} data-theme={theme} className={`${body.variable} ${heading.variable} ${numeric.variable} h-full antialiased`}>
      <body className="min-h-full bg-page text-fg flex flex-col">
        <NextIntlClientProvider locale={locale} messages={messages}>
          {children}
        </NextIntlClientProvider>
      </body>
    </html>
  )
}
