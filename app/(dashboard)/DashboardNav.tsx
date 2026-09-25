"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, useEffect } from "react";
import { useLocale } from "@/app/providers";
import { ThemeLocaleToggle } from "./ThemeLocaleToggle";
import { WorkspaceSwitcher } from "./WorkspaceSwitcher";
import type { DictionaryKey } from "@/lib/i18n/dictionary";

const NAV_ITEMS: Array<{ href: string; labelKey: DictionaryKey; icon: string }> = [
  { href: "/dashboard", labelKey: "nav_dashboard", icon: "🏠" },
  { href: "/inbox", labelKey: "nav_inbox", icon: "💬" },
  { href: "/agents", labelKey: "nav_agents", icon: "🤖" },
  { href: "/voice", labelKey: "nav_voice", icon: "🎙️" },
  { href: "/broadcast", labelKey: "nav_broadcast", icon: "📢" },
  { href: "/phone-numbers", labelKey: "nav_phone_numbers", icon: "☎️" },
  { href: "/channels", labelKey: "nav_channels", icon: "🔌" },
  { href: "/connected-apps", labelKey: "nav_connected_apps", icon: "🧩" },
  { href: "/knowledge", labelKey: "nav_knowledge", icon: "📚" },
  { href: "/analytics", labelKey: "nav_analytics", icon: "📊" },
  { href: "/approvals", labelKey: "nav_approvals", icon: "✅" },
  { href: "/activity", labelKey: "nav_activity", icon: "🧾" },
  { href: "/settings", labelKey: "nav_settings", icon: "⚙️" },
];

// Primary 4 items for mobile bottom bar
const MOBILE_PRIMARY = NAV_ITEMS.slice(0, 4);
// The rest go in the "More" drawer
const MOBILE_MORE = NAV_ITEMS.slice(4);

export function DesktopSidebar() {
  const { t } = useLocale();
  const pathname = usePathname();

  return (
    <aside className="hidden md:flex md:w-60 md:flex-col border-r border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 px-4 py-5 space-y-4">
      <div className="flex items-center justify-between px-1">
        <span className="text-lg font-bold text-neutral-900 dark:text-neutral-100 tracking-tight">Omnichat</span>
      </div>

      {/* Multi-Tenant Workspace Selector */}
      <div className="px-1">
        <WorkspaceSwitcher />
      </div>

      <div className="px-1"><ThemeLocaleToggle /></div>

      <nav className="flex-1 space-y-1 overflow-y-auto pr-1">
        {NAV_ITEMS.map((item) => {
          const active = pathname?.startsWith(item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              className={`flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors ${
                active
                  ? "bg-neutral-900 text-white dark:bg-neutral-100 dark:text-neutral-900 font-medium"
                  : "text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800"
              }`}
            >
              <span aria-hidden>{item.icon}</span>
              {t(item.labelKey)}
            </Link>
          );
        })}

        <div className="pt-2 border-t border-neutral-200 dark:border-neutral-800">
          <Link
            href="/admin"
            className={`flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors ${
              pathname?.startsWith("/admin")
                ? "bg-purple-900 text-white font-bold"
                : "text-purple-600 dark:text-purple-400 hover:bg-purple-50 dark:hover:bg-purple-950/40 font-semibold"
            }`}
          >
            <span>👑</span>
            <span>সুপার এডমিন</span>
          </Link>
        </div>
      </nav>
    </aside>
  );
}

function InstallAppButton() {
  const [promptEvent, setPromptEvent] = useState<any>(null);
  const [installed, setInstalled] = useState(false);

  useEffect(() => {
    const handler = (e: any) => {
      e.preventDefault();
      setPromptEvent(e);
    };
    window.addEventListener("beforeinstallprompt", handler);
    window.addEventListener("appinstalled", () => setInstalled(true));
    return () => {
      window.removeEventListener("beforeinstallprompt", handler);
    };
  }, []);

  if (installed) return null;

  async function handleInstall() {
    if (promptEvent) {
      promptEvent.prompt();
      const choice = await promptEvent.userChoice;
      if (choice?.outcome === "accepted") setInstalled(true);
    } else {
      alert("ফোনে অ্যাপটি হোম স্ক্রিনে আনতে: Chrome ব্রাউজারের ৩ ডট মেনু (⋮) থেকে 'Install app' বা 'Add to Home screen' চাপুন।");
    }
  }

  return (
    <button
      onClick={handleInstall}
      className="text-[11px] bg-emerald-600 hover:bg-emerald-700 text-white font-semibold px-2 py-1 rounded-md flex items-center gap-1 transition shadow-xs cursor-pointer"
      title="Install Omnichat App on Phone"
    >
      <span>📱</span>
      <span>Install App</span>
    </button>
  );
}

export function MobileHeader() {
  return (
    <header className="md:hidden flex flex-col border-b border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 px-4 py-2.5 gap-2">
      <div className="flex items-center justify-between">
        <span className="text-base font-bold text-neutral-900 dark:text-neutral-100">Omnichat</span>
        <div className="flex items-center gap-1.5">
          <InstallAppButton />
          <ThemeLocaleToggle compact />
        </div>
      </div>
      <div className="w-full">
        <WorkspaceSwitcher />
      </div>
    </header>
  );
}

export function MobileBottomNav() {
  const { t } = useLocale();
  const pathname = usePathname();
  const [moreOpen, setMoreOpen] = useState(false);

  // Check if any "more" item is active
  const moreActive = MOBILE_MORE.some((item) => pathname?.startsWith(item.href));

  return (
    <>
      {/* More Drawer Backdrop */}
      {moreOpen && (
        <div
          className="md:hidden fixed inset-0 z-40 bg-black/40 backdrop-blur-sm"
          onClick={() => setMoreOpen(false)}
        />
      )}

      {/* More Items Drawer (slides up from bottom) */}
      {moreOpen && (
        <div className="md:hidden fixed bottom-[calc(3.5rem+env(safe-area-inset-bottom))] inset-x-0 z-50 bg-white dark:bg-neutral-900 border-t border-neutral-200 dark:border-neutral-800 rounded-t-2xl shadow-xl px-4 py-3 animate-in slide-in-from-bottom-4 duration-200">
          <div className="w-10 h-1 bg-neutral-200 dark:bg-neutral-700 rounded-full mx-auto mb-3" />
          <p className="text-[10px] font-bold uppercase tracking-wider text-neutral-400 dark:text-neutral-500 mb-2 px-1">More Pages</p>
          <div className="grid grid-cols-4 gap-1">
            {MOBILE_MORE.map((item) => {
              const active = pathname?.startsWith(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={() => setMoreOpen(false)}
                  className={`flex flex-col items-center gap-1 px-1 py-2.5 rounded-xl text-center transition ${
                    active
                      ? "bg-neutral-900 dark:bg-neutral-100 text-white dark:text-neutral-900"
                      : "hover:bg-neutral-100 dark:hover:bg-neutral-800 text-neutral-600 dark:text-neutral-400"
                  }`}
                >
                  <span className="text-xl leading-none">{item.icon}</span>
                  <span className="text-[10px] leading-none font-medium">{t(item.labelKey)}</span>
                </Link>
              );
            })}
            <Link
              href="/admin"
              onClick={() => setMoreOpen(false)}
              className={`flex flex-col items-center gap-1 px-1 py-2.5 rounded-xl text-center transition ${
                pathname?.startsWith("/admin")
                  ? "bg-purple-900 text-white"
                  : "hover:bg-purple-50 dark:hover:bg-purple-950/40 text-purple-600 dark:text-purple-400 font-semibold"
              }`}
            >
              <span className="text-xl leading-none">👑</span>
              <span className="text-[10px] leading-none font-medium">সুপার এডমিন</span>
            </Link>
          </div>
        </div>
      )}

      {/* Bottom Nav Bar */}
      <nav className="md:hidden fixed bottom-0 inset-x-0 bg-white/95 dark:bg-neutral-900/95 backdrop-blur border-t border-neutral-200 dark:border-neutral-800 flex justify-around py-1.5 pb-[max(0.375rem,env(safe-area-inset-bottom))] z-30">
        {MOBILE_PRIMARY.map((item) => {
          const active = pathname?.startsWith(item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              className={`flex flex-col items-center gap-0.5 text-[10px] px-2 py-1 rounded-lg min-w-[56px] transition ${
                active ? "text-neutral-900 dark:text-neutral-50" : "text-neutral-500 dark:text-neutral-500"
              }`}
            >
              <span className={`text-lg leading-none ${active ? "scale-110" : ""}`} aria-hidden>{item.icon}</span>
              <span className="leading-none">{t(item.labelKey)}</span>
            </Link>
          );
        })}

        {/* "More" button */}
        <button
          onClick={() => setMoreOpen((p) => !p)}
          className={`flex flex-col items-center gap-0.5 text-[10px] px-2 py-1 rounded-lg min-w-[56px] transition cursor-pointer ${
            moreActive || moreOpen
              ? "text-neutral-900 dark:text-neutral-50"
              : "text-neutral-500 dark:text-neutral-500"
          }`}
        >
          <span className={`text-lg leading-none ${moreOpen ? "rotate-180 scale-110" : ""} transition-transform`} aria-hidden>
            ⋯
          </span>
          <span className="leading-none">আরও</span>
        </button>
      </nav>
    </>
  );
}
