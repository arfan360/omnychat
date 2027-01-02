// Omnichat Lightweight Service Worker (Phase 1 PWA + Push Ready)
// Security rule: NEVER cache /api/* responses or authenticated workspace JSON.

const CACHE_NAME = "omnichat-static-v5";
const STATIC_ASSETS = ["/favicon.ico", "/icon.svg", "/icon-192.png", "/icon-512.png", "/apple-touch-icon.png", "/manifest.json"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(STATIC_ASSETS))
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
            .filter((key) => key !== CACHE_NAME)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  // Never intercept/cache Next.js dev chunks on localhost (dev chunk URLs are NOT immutable)
  if (url.hostname === "localhost" || url.hostname === "127.0.0.1") return;
  // Only handle same-origin requests; never intercept API, webhooks, or auth mutations
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/")) return;

  // Cache-first only for immutable Next.js static assets and brand icons
  if (
    url.pathname.startsWith("/_next/static/") ||
    STATIC_ASSETS.includes(url.pathname)
  ) {
    event.respondWith(
      caches.match(request).then(
        (cached) =>
          cached ||
          fetch(request).then((response) => {
            if (response.ok && response.type === "basic") {
              const copy = response.clone();
              caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
            }
            return response;
          })
      )
    );
    return;
  }

  // Network-first for navigations so authenticated state is always fresh
  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request).catch(
        () =>
          new Response(
            `<!doctype html><html lang="bn"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Offline — Omnichat</title><style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;font-family:system-ui,sans-serif;background:#09090b;color:#f4f4f5;padding:24px;text-align:center}.card{max-width:360px;padding:28px;border:1px solid #27272a;border-radius:16px;background:#18181b}button{margin-top:16px;padding:10px 18px;border:0;border-radius:10px;background:#059669;color:#fff;font-weight:600;cursor:pointer}</style></head><body><div class="card"><h2>ইন্টারনেট সংযোগ নেই</h2><p>পুনরায় সংযোগ দিয়ে আবার চেষ্টা করুন।</p><button onclick="location.reload()">রিফ্রেশ</button></div></body></html>`,
            {
              status: 503,
              headers: { "Content-Type": "text/html; charset=utf-8" },
            }
          )
      )
    );
  }
});

// Web Push receiver (VAPID Web Push — works even when screen is off or browser/PWA is closed!)
self.addEventListener("push", (event) => {
  let payload = {
    title: "Omnichat AI",
    body: "নতুন নোটিফিকেশন বা বার্তা এসেছে।",
    url: "/dashboard",
    tag: "omnichat-general",
    taskId: null,
    notificationId: null,
    type: "general",
    urgent: false,
    actions: null,
  };

  if (event.data) {
    try {
      const parsed = event.data.json();
      const safeUrl =
        typeof parsed.url === "string" && parsed.url.startsWith("/") && !parsed.url.startsWith("//")
          ? parsed.url
          : "/dashboard";
      payload = {
        title: parsed.title || payload.title,
        body: parsed.body || payload.body,
        url: safeUrl,
        tag: parsed.tag || payload.tag,
        taskId: parsed.taskId || null,
        notificationId: parsed.notificationId || null,
        type: parsed.type || "general",
        urgent: Boolean(parsed.urgent || parsed.type === "incoming_approval_call"),
        actions: Array.isArray(parsed.actions) ? parsed.actions.slice(0, 2) : null,
      };
    } catch {
      payload.body = event.data.text() || payload.body;
    }
  }

  const isUrgent =
    payload.urgent ||
    payload.type === "incoming_approval_call" ||
    payload.type === "new_order" ||
    payload.type === "high_risk_order" ||
    payload.type === "payment_submitted" ||
    payload.type === "payment_approved" ||
    payload.type === "payment_rejected" ||
    payload.type === "refund_request" ||
    payload.type === "return_request" ||
    payload.type === "workspace_signup" ||
    payload.type === "workspace_approved" ||
    payload.type === "merchant_message" ||
    payload.type === "admin_reply" ||
    payload.type === "customer_message";

  const options = {
    body: payload.body,
    icon: "/icon-192.png",
    badge: "/icon-192.png",
    tag: payload.tag,
    renotify: true,
    silent: false,
    requireInteraction: isUrgent,
    timestamp: Date.now(),
    vibrate: isUrgent ? [260, 120, 260, 120, 260] : [180, 90, 180],
    data: {
      url: payload.url,
      taskId: payload.taskId,
      notificationId: payload.notificationId,
      type: payload.type,
    },
    actions:
      payload.actions ||
      (payload.taskId
        ? [
            { action: "open", title: "দেখুন ও অনুমোদন দিন" },
            { action: "dismiss", title: "পরে দেখব" },
          ]
        : [
            { action: "open", title: "খুলুন" },
            { action: "dismiss", title: "বন্ধ করুন" },
          ]),
  };

  event.waitUntil(
    Promise.all([
      self.registration.showNotification(payload.title, options),
      self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => {
        for (const client of clients) {
          client.postMessage({
            type: "OMNICHAT_PUSH_RECEIVED",
            payload,
          });
        }
      }),
    ])
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  if (event.action === "dismiss") return;

  const rawUrl = event.notification?.data?.url;
  const targetUrl =
    typeof rawUrl === "string" && rawUrl.startsWith("/") && !rawUrl.startsWith("//")
      ? rawUrl
      : "/dashboard";

  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if ("focus" in client && client.url.includes(self.location.origin)) {
          if ("navigate" in client) {
            return client.navigate(targetUrl).then(() => client.focus()).catch(() => client.focus());
          }
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
      return undefined;
    })
  );
});

self.addEventListener("pushsubscriptionchange", (event) => {
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        client.postMessage({ type: "OMNICHAT_PUSH_SUBSCRIPTION_CHANGE" });
      }
    })
  );
});
