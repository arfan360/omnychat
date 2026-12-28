"use client";

import { useEffect } from "react";

/**
 * Registers the lightweight Omnichat service worker once on mount so the app
 * is installable as a PWA on Android / desktop and ready for Push notifications.
 */
export function PwaRegistrar() {
  useEffect(() => {
    if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;
    navigator.serviceWorker
      .register("/sw.js", { scope: "/" })
      .catch(() => {
        // Silently ignore in environments where SW is unavailable (e.g. non-secure HTTP LAN origin)
      });
  }, []);

  return null;
}
