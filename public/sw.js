/* Grow Rich service worker.
 * - Precaches nothing private. Caches the app shell and static assets only.
 * - Never caches API/auth requests or non-GET requests.
 * - Navigation: network first, falling back to the cached shell when offline.
 * - User data lives in localStorage on the device, so it is available offline by nature.
 */
const VERSION = "v4";
const SHELL = `pf-shell-${VERSION}`;
const ASSETS = `pf-assets-${VERSION}`;
// The manifest is deliberately NOT cached: a stale copy would keep an old app name/icons installed.
const SHELL_URLS = ["/overview", "/icon.svg", "/icons/icon-192.png"];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(SHELL).then((c) => c.addAll(SHELL_URLS)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== SHELL && k !== ASSETS).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// ---- Push (Firebase Cloud Messaging delivers standard Web Push). The server sends data-only messages:
// { kind: "reminder" | "digest" | "risk", title, body, url, tag } (FCM wraps them as { data: {...} }).
self.addEventListener("push", (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch (e) {
    payload = {};
  }
  const d = payload.data || payload.notification || payload;
  event.waitUntil(
    (async () => {
      const wins = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      // A reminder is already shown in-app while the app is focused; the goals digest and the day-at-risk warning always show.
      if (d.kind === "reminder" && wins.some((w) => w.visibilityState === "visible" && w.focused)) return;
      await self.registration.showNotification(d.title || "Grow Rich", {
        body: d.body || "",
        icon: "/icons/icon-192.png",
        badge: "/icons/icon-192.png",
        tag: d.tag || undefined, // same tag replaces the previous one, so the goals digest never stacks up
        renotify: !!d.tag,
        data: { url: d.url || "/overview" },
      });
    })(),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL((event.notification.data && event.notification.data.url) || "/overview", self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((wins) => {
      const open = wins.find((w) => new URL(w.url).origin === self.location.origin);
      if (open) return open.focus().then((c) => (c && "navigate" in c ? c.navigate(url) : c));
      return self.clients.openWindow(url);
    }),
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/auth/")) return;

  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone();
          caches.open(SHELL).then((c) => c.put(req, copy));
          return res;
        })
        .catch(() => caches.match(req).then((hit) => hit || caches.match("/overview"))),
    );
    return;
  }

  if (url.pathname.startsWith("/_next/static/") || /\.(svg|png|ico|woff2?)$/.test(url.pathname)) {
    event.respondWith(
      caches.match(req).then(
        (hit) =>
          hit ||
          fetch(req).then((res) => {
            const copy = res.clone();
            caches.open(ASSETS).then((c) => c.put(req, copy));
            return res;
          }),
      ),
    );
  }
});
