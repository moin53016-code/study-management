/* Study Management Service Worker — public app shell cache & Web Push */

const CACHE_NAME = "study-mgmt-shell-v4";

const APP_SHELL_ROUTES = [
  "/today",
  "/timetable",
  "/schedule",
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
  const p = pathname.replace(/\/+$/, "") || "/";

  return (
    AUTH_PAGES.includes(p) ||
    p === "/auth" ||
    p.startsWith("/auth/") ||
    p === "/api" ||
    p.startsWith("/api/")
  );
}

function isPublicShell(response, source) {
  if (!response.ok || response.redirected) {
    return false;
  }

  const url = new URL(
    response.url || source,
    self.location.origin
  );

  return (
    url.origin === self.location.origin &&
    APP_SHELL_ROUTES.includes(url.pathname) &&
    !url.search &&
    !isAuthPath(url.pathname) &&
    !/private|no-store/i.test(
      response.headers.get("Cache-Control") || ""
    )
  );
}

/* Install public app shell routes */

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE_NAME);

      await Promise.all(
        APP_SHELL_ROUTES.map(async (route) => {
          try {
            const response = await fetch(route, {
              cache: "reload",
              credentials: "same-origin",
            });

            if (isPublicShell(response, route)) {
              await cache.put(route, response);
            }
          } catch {
            // Unavailable routes are not cached.
          }
        })
      );

      await self.skipWaiting();
    })()
  );
});

/* Activate the updated app shell */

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

      const cache = await caches.open(CACHE_NAME);

      for (const request of await cache.keys()) {
        const url = new URL(request.url);

        if (
          isAuthPath(url.pathname) ||
          url.searchParams.has("token") ||
          url.searchParams.has("code")
        ) {
          await cache.delete(request);
        }
      }

      await self.clients.claim();
    })()
  );
});

/* Network and offline app shell handling */

self.addEventListener("fetch", (event) => {
  const req = event.request;
  const url = new URL(req.url);

  // Never cache private APIs or authentication requests.

  if (
    req.method !== "GET" ||
    url.origin !== self.location.origin ||
    isAuthPath(url.pathname) ||
    url.searchParams.has("token") ||
    url.searchParams.has("code")
  ) {
    return;
  }

  /* Static application assets */

  if (
    url.pathname.startsWith("/_next/static/") ||
    url.pathname.startsWith("/icons/")
  ) {
    event.respondWith(
      (async () => {
        const cached = await caches.match(req);

        if (cached) {
          return cached;
        }

        const response = await fetch(req);

        if (
          response.ok &&
          !response.redirected &&
          !/private|no-store/i.test(
            response.headers.get("Cache-Control") || ""
          )
        ) {
          const cache = await caches.open(CACHE_NAME);

          await cache
            .put(req, response.clone())
            .catch(() => undefined);
        }

        return response;
      })()
    );

    return;
  }

  /* Public app shell navigation */

  if (
    req.mode === "navigate" &&
    APP_SHELL_ROUTES.includes(url.pathname) &&
    !url.search
  ) {
    event.respondWith(
      (async () => {
        try {
          const response = await fetch(req);

          if (isPublicShell(response, req.url)) {
            const cache = await caches.open(CACHE_NAME);

            await cache
              .put(req, response.clone())
              .catch(() => undefined);
          }

          return response;
        } catch {
          return (
            (await caches.match(req)) ||
            (await caches.match("/today")) ||
            new Response(
              "<!doctype html><html><body><h1>Offline</h1><p>Reconnect to verify your session and open Study Management.</p></body></html>",
              {
                headers: {
                  "Content-Type": "text/html",
                  "Cache-Control": "no-store",
                },
              }
            )
          );
        }
      })()
    );
  }
});

/* Existing push notifications */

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

/* Existing notification navigation */

self.addEventListener("notificationclick", (event) => {
  event.notification.close();

  let target = "/today";

  try {
    const url = new URL(
      event.notification.data?.url || target,
      self.location.origin
    );

    if (
      url.origin === self.location.origin &&
      !isAuthPath(url.pathname)
    ) {
      target = url.pathname + url.search;
    }
  } catch {
    // Use the default app route.
  }

  event.waitUntil(
    self.clients
      .matchAll({
        type: "window",
        includeUncontrolled: true,
      })
      .then(async (clients) => {
        for (const client of clients) {
          if ("focus" in client) {
            await client.navigate(target);
            return client.focus();
          }
        }

        return self.clients.openWindow(target);
      })
  );
});