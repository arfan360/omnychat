"use client";

import { ThemeProvider } from "next-themes";
import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { dictionaries, type Locale, type DictionaryKey } from "@/lib/i18n/dictionary";

interface LocaleContextValue {
  locale: Locale;
  setLocale: (locale: Locale) => void;
  t: (key: DictionaryKey) => string;
}

const LocaleContext = createContext<LocaleContextValue | null>(null);

const LOCALE_STORAGE_KEY = "omnichat-locale";

function LocaleProvider({ children }: { children: React.ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>("en");

  useEffect(() => {
    const stored = window.localStorage.getItem(LOCALE_STORAGE_KEY);
    // One-time hydration from localStorage on mount — window/localStorage
    // aren't available during server rendering, so this can't be derived
    // during render; an effect is the correct, standard place for it.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (stored === "en" || stored === "bn") setLocaleState(stored);
  }, []);

  const setLocale = useCallback((next: Locale) => {
    setLocaleState(next);
    window.localStorage.setItem(LOCALE_STORAGE_KEY, next);
  }, []);

  const t = useCallback((key: DictionaryKey) => dictionaries[locale][key] ?? dictionaries.en[key] ?? key, [locale]);

  return <LocaleContext.Provider value={{ locale, setLocale, t }}>{children}</LocaleContext.Provider>;
}

export function useLocale() {
  const ctx = useContext(LocaleContext);
  if (!ctx) throw new Error("useLocale must be used within <Providers>");
  return ctx;
}

/**
 * Root client-side providers: theme (dark/light, via next-themes —
 * persists to localStorage, respects system preference by default, no
 * flash-of-wrong-theme) and locale (bn/en, lightweight dictionary-based
 * — see lib/i18n/dictionary.ts and AGENT.md for why this is a simpler
 * approach than full next-intl routing).
 */
export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <ThemeProvider attribute="class" defaultTheme="system" enableSystem>
      <LocaleProvider>{children}</LocaleProvider>
    </ThemeProvider>
  );
}
