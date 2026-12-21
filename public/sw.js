// Minimal service worker: makes PariTrach installable as an app.
// No caching on purpose: scores and bets must always come fresh from the network.
self.addEventListener("install", () => self.skipWaiting())
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()))
self.addEventListener("fetch", () => {})
