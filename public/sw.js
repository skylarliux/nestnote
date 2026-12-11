const CACHE_NAME = "nestnote-shell-v6";
const APP_SHELL_URLS = [
  "/",
  "/manifest.json",
  "/favicon.ico",
  "/icon.svg",
  "/ibabylog-apple-touch-icon.png",
  "/ibabylog-icon-192.png",
  "/ibabylog-icon-512.png",
  "/brand-logo.png",
  "/brand-logo-dark.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(APP_SHELL_URLS))
      .catch(() => {})
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith("nestnote-shell-") && key !== CACHE_NAME)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

function isCacheableStaticAsset(url) {
  return (
    url.pathname.startsWith("/_next/static/") ||
    url.pathname === "/icon.svg" ||
    url.pathname === "/manifest.json" ||
    /\.(?:js|css|svg|png|jpg|jpeg|webp|woff2?|ico)$/i.test(url.pathname)
  );
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.protocol !== "http:" && url.protocol !== "https:") return;

  // Never intercept cross-origin APIs (including Supabase REST / Realtime) or Next.js dev / API routes
  if (
    url.origin !== self.location.origin ||
    url.hostname.endsWith(".supabase.co") ||
    url.hostname.endsWith(".supabase.in") ||
    url.pathname.startsWith("/_next/webpack-hmr") ||
    url.pathname.startsWith("/__nextjs") ||
    url.pathname.startsWith("/api/")
  ) {
    return;
  }

  // Navigation requests: Network-First with cache fallback to app shell
  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response && response.ok && response.type === "basic") {
            const copy = response.clone();
            const rootCopy = url.pathname === "/" ? response.clone() : null;
            caches
              .open(CACHE_NAME)
              .then((cache) => {
                cache.put(request, copy);
                if (rootCopy) {
                  cache.put("/", rootCopy);
                }
              })
              .catch(() => {});
          }
          return response;
        })
        .catch(async () => {
          const cached = await caches.match(request);
          if (cached) return cached;
          const shell = await caches.match("/");
          if (shell) return shell;
          return new Response("Offline", {
            status: 503,
            statusText: "Service Unavailable",
          });
        })
    );
    return;
  }

  // Manifest requests: Network-First so PWA name & shortcut icon updates apply immediately
  if (url.pathname === "/manifest.json") {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response && response.ok && response.type === "basic") {
            const copy = response.clone();
            caches
              .open(CACHE_NAME)
              .then((cache) => cache.put("/manifest.json", copy))
              .catch(() => {});
          }
          return response;
        })
        .catch(async () => {
          const cached = await caches.match("/manifest.json");
          if (cached) return cached;
          return new Response("{}", {
            status: 503,
            headers: { "Content-Type": "application/manifest+json" },
          });
        })
    );
    return;
  }

  // Static assets (same-origin): Stale-While-Revalidate
  if (url.origin === self.location.origin && isCacheableStaticAsset(url)) {
    event.respondWith(
      caches.open(CACHE_NAME).then(async (cache) => {
        const cached = await cache.match(request);
        const networkPromise = fetch(request)
          .then((response) => {
            if (response && response.ok && response.type === "basic") {
              cache.put(request, response.clone()).catch(() => {});
            }
            return response;
          })
          .catch(() => undefined);

        if (cached) {
          event.waitUntil(networkPromise);
          return cached;
        }
        const fresh = await networkPromise;
        return (
          fresh ||
          new Response("", {
            status: 504,
            statusText: "Gateway Timeout",
          })
        );
      })
    );
  }
});

// Handle Android / Desktop PWA lock-screen & notification-bar active timer clicks
self.addEventListener("notificationclick", (event) => {
  const action = event.action;
  const data = event.notification && event.notification.data ? event.notification.data : {};
  event.notification.close();

  event.waitUntil(
    self.clients
      .matchAll({ type: "window", includeUncontrolled: true })
      .then((clientList) => {
        const targetClient =
          clientList.find((c) => c.visibilityState === "visible") || clientList[0];

        if (targetClient) {
          if (action === "finish_timer") {
            targetClient.postMessage({
              type: "NESTNOTE_FINISH_ACTIVE_TIMER",
              startedAt: data.startedAt || null,
            });
          }
          if (typeof targetClient.focus === "function") {
            return targetClient.focus();
          }
          return undefined;
        }

        const openUrl = action === "finish_timer" ? "/?finishTimer=1" : "/";
        if (typeof self.clients.openWindow === "function") {
          return self.clients.openWindow(openUrl);
        }
        return undefined;
      })
      .catch(() => {})
  );
});
