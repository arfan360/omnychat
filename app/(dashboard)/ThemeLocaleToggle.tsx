"use client";

import { useTheme } from "next-themes";
import { useEffect, useState } from "react";
import { useLocale } from "@/app/providers";

/** Small, accessible theme + language switcher, used in both the desktop sidebar and the mobile header. */
export function ThemeLocaleToggle({ compact = false }: { compact?: boolean }) {
  const { theme, setTheme } = useTheme();
  const { locale, setLocale, t } = useLocale();
  const [mounted, setMounted] = useState(false);

  // Avoid rendering theme-dependent UI before next-themes has resolved
  // the real theme client-side — prevents a one-frame mismatch flash.
  // This is next-themes' own documented "mounted" pattern; the effect
  // genuinely can't be replaced by derived state since it depends on
  // whether we're past the client's first paint.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => setMounted(true), []);
  if (!mounted) return <div className={compact ? "h-8 w-20" : "h-8 w-40"} />;

  return (
    <div className={`flex items-center gap-2 ${compact ? "" : "flex-wrap"}`}>
      <select
        value={theme}
        onChange={(e) => setTheme(e.target.value)}
        aria-label="Theme"
        className="text-xs rounded-md border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-neutral-700 dark:text-neutral-300 px-2 py-1"
      >
        <option value="light">☀️ {t("theme_light")}</option>
        <option value="dark">🌙 {t("theme_dark")}</option>
        <option value="system">💻 {t("theme_system")}</option>
      </select>

      <div className="flex rounded-md border border-neutral-300 dark:border-neutral-700 overflow-hidden text-xs">
        <button
          onClick={() => setLocale("en")}
          className={`px-2 py-1 ${locale === "en" ? "bg-neutral-900 text-white dark:bg-neutral-100 dark:text-neutral-900" : "bg-white dark:bg-neutral-900 text-neutral-600 dark:text-neutral-400"}`}
        >
          EN
        </button>
        <button
          onClick={() => setLocale("bn")}
          className={`px-2 py-1 ${locale === "bn" ? "bg-neutral-900 text-white dark:bg-neutral-100 dark:text-neutral-900" : "bg-white dark:bg-neutral-900 text-neutral-600 dark:text-neutral-400"}`}
        >
          বাং
        </button>
      </div>
    </div>
  );
}
