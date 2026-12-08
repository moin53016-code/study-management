/* Study Management Service Worker
   App Shell Cache & Web Push */

const CACHE_NAME = "study-mgmt-shell-v1";

const APP_SHELL_ROUTES = [
  "/today",
  "/timetable",
  "/attendance",
  "/history",
  "/semesters",
  "/holidays",
  "/settings",
  "/notifications",
  "/manifest.webmanifest",
  "/icons/icon.svg",
];

const AUTH_PAGES = [
  "/login",
  "/signup",
  "/verify-email",
  "/forgot-password",
  "/reset-password",
  "/onboarding",
];

function isAuthPath(pathname) {
  const normalized =
    pathname.replace(/\/+$/, "") || "/";

  return (
    AUTH_PAGES.includes(normalized) ||
    normalized === "/auth" ||
    normalized.startsWith("/auth/") ||
    normalized === "/api" ||
    normalized.startsWith("/api/")
  );
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) =>
        cache
          .addAll(APP_SHELL_ROUTES)
          .catch(() => undefined)
      )
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();

      await Promise.all(
        keys
          .filter(
            (key) =>
              key.startsWith("study-mgmt-shell-") &&
              key !== CACHE_NAME
          )
          .map((key) => caches.delete(key))
      );

      // Remove previously cached authentication
      // pages, including URLs with reset tokens.
      const cache =
        await caches.open(CACHE_NAME);

      const requests = await cache.keys();

      await Promise.all(
        requests
          .filter((request) =>
            isAuthPath(
              new URL(request.url).pathname
            )
          )
          .map((request) =>
            cache.delete(request)
          )
      );

      await self.clients.claim();
    })()
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;

  if (request.method !== "GET") return;

  const url = new URL(request.url);

  if (
    url.origin !== self.location.origin
  ) {
    return;
  }

  // Authentication pages, API responses and
  // sensitive token URLs are network-only.
  if (
    isAuthPath(url.pathname) ||
    url.searchParams.has("token") ||
    url.searchParams.has("code")
  ) {
    return;
  }

  // Static assets: cache-first.
  if (
    url.pathname.startsWith("/_next/static/") ||
    url.pathname.startsWith("/icons/")
  ) {
    event.respondWith(
      caches.match(request).then((cached) => {
        if (cached) return cached;

        return fetch(request).then((response) => {
          if (response && response.ok) {
            const copy = response.clone();

            caches
              .open(CACHE_NAME)
              .then((cache) =>
                cache.put(request, copy)
              )
              .catch(() => undefined);
          }

          return response;
        });
      })
    );

    return;
  }

  // Academic app navigation: network-first
  // with the existing offline fallback.
  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response && response.ok) {
            const responseUrl = new URL(
              response.url || request.url
            );

            const cacheControl =
              response.headers.get(
                "Cache-Control"
              ) || "";

            if (
              !isAuthPath(responseUrl.pathname) &&
              !responseUrl.searchParams.has("token") &&
              !responseUrl.searchParams.has("code") &&
              !cacheControl.includes("no-store") &&
              !cacheControl.includes("private")
            ) {
              const copy = response.clone();

              caches
                .open(CACHE_NAME)
                .then((cache) =>
                  cache.put(request, copy)
                )
                .catch(() => undefined);
            }
          }

          return response;
        })
        .catch(async () => {
          const cached =
            await caches.match(request);

          if (cached) return cached;

          const fallback =
            await caches.match("/today");

          return (
            fallback ||
            new Response(
              "<!doctype html><html><body><h1>Offline</h1><p>Open Study Management once online to cache screens for offline use.</p></body></html>",
              {
                headers: {
                  "Content-Type": "text/html",
                },
              }
            )
          );
        })
    );
  }
});

self.addEventListener("push", (event) => {
  let payload = {
    title: "Class Reminder",
    body: "You have an upcoming class.",
    url: "/today",
  };

  if (event.data) {
    try {
      payload = {
        ...payload,
        ...event.data.json(),
      };
    } catch {
      payload.body = event.data.text();
    }
  }

  event.waitUntil(
    self.registration.showNotification(
      payload.title,
      {
        body: payload.body,
        icon: "/icons/icon-192.png",
        badge: "/icons/icon-192.png",
        data: {
          url: payload.url || "/today",
        },
      }
    )
  );
});

self.addEventListener(
  "notificationclick",
  (event) => {
    event.notification.close();

    const targetUrl =
      (
        event.notification.data &&
        event.notification.data.url
      ) || "/today";

    event.waitUntil(
      self.clients
        .matchAll({
          type: "window",
          includeUncontrolled: true,
        })
        .then((clients) => {
          for (const client of clients) {
            if ("focus" in client) {
              client.navigate(targetUrl);
              return client.focus();
            }
          }

          if (self.clients.openWindow) {
            return self.clients.openWindow(
              targetUrl
            );
          }
        })
    );
  }
);