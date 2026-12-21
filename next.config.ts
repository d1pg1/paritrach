import createNextIntlPlugin from "next-intl/plugin"
import type { NextConfig } from "next"

const withNextIntl = createNextIntlPlugin("./src/i18n/request.ts")

const nextConfig: NextConfig = {
  // Extra LAN hosts for testing the dev server from a phone: DEV_ORIGINS=192.168.0.70 in .env.local
  allowedDevOrigins: ["172.24.177.1", ...(process.env.DEV_ORIGINS?.split(",").filter(Boolean) ?? [])],
}

export default withNextIntl(nextConfig)
