"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, useEffect } from "react";
import { useLocale } from "@/app/providers";
import { ThemeLocaleToggle } from "./ThemeLocaleToggle";
import { WorkspaceSwitcher } from "./WorkspaceSwitcher";
import { NotificationBell } from "./NotificationBell";
import type { DictionaryKey } from "@/lib/i18n/dictionary";

function NavIcon({ name, className = "w-4 h-4 shrink-0" }: { name: string; className?: string }) {
  const props = {
    className,
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.85,
    viewBox: "0 0 24 24",
    "aria-hidden": true as const,
  };
  switch (name) {
    case "home":
      return <svg {...props}><path strokeLinecap="round" strokeLinejoin="round" d="M3 10.5L12 3l9 7.5V20a1 1 0 01-1 1h-5v-6H9v6H4a1 1 0 01-1-1v-9.5z" /></svg>;
    case "terminal":
      return <svg {...props}><path strokeLinecap="round" strokeLinejoin="round" d="M8 9l3 3-3 3m5 0h3M5 20h14a2 2 0 002-2V6a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" /></svg>;
    case "inbox":
      return <svg {...props}><path strokeLinecap="round" strokeLinejoin="round" d="M8 10h.01M12 10h.01M16 10h.01M9 16H5a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v8a2 2 0 01-2 2h-5l-5 5v-5z" /></svg>;
    case "orders":
      return <svg {...props}><path strokeLinecap="round" strokeLinejoin="round" d="M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4" /></svg>;
    case "leads":
      return <svg {...props}><path strokeLinecap="round" strokeLinejoin="round" d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z" /></svg>;
    case "agents":
      return <svg {...props}><path strokeLinecap="round" strokeLinejoin="round" d="M9.75 17L9 20l-1 1h8l-1-1-.75-3M3 13h18M5 17h14a2 2 0 002-2V5a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" /></svg>;
    case "voice":
      return <svg {...props}><path strokeLinecap="round" strokeLinejoin="round" d="M19 11a7 7 0 01-7 7m0 0a7 7 0 01-7-7m7 7v4m0 0H8m4 0h4m-4-8a3 3 0 01-3-3V5a3 3 0 116 0v6a3 3 0 01-3 3z" /></svg>;
    case "broadcast":
      return <svg {...props}><path strokeLinecap="round" strokeLinejoin="round" d="M11 5.882V19.24a1.76 1.76 0 01-3.417.592l-2.147-6.15M18 13a3 3 0 100-6M5.436 13.683A4.001 4.001 0 017 6h1.832c4.1 0 7.625-1.234 9.168-3v14c-1.543-1.766-5.067-3-9.168-3H7a3.988 3.988 0 01-1.564-.317z" /></svg>;
    case "flow":
      return <svg {...props}><path strokeLinecap="round" strokeLinejoin="round" d="M13 10V3L4 14h7v7l9-11h-7z" /></svg>;
    case "palette":
      return <svg {...props}><path strokeLinecap="round" strokeLinejoin="round" d="M7 21a4 4 0 01-4-4V5a2 2 0 012-2h4a2 2 0 012 2v12a4 4 0 01-4 4zm0 0h12a2 2 0 002-2v-4a2 2 0 00-2-2h-2.343M11 7.343l1.657-1.657a2 2 0 012.828 0l2.829 2.829a2 2 0 010 2.828l-8.486 8.485M7 17h.01" /></svg>;
    case "card":
      return <svg {...props}><path strokeLinecap="round" strokeLinejoin="round" d="M3 10h18M7 15h1m4 0h1m-7 4h12a3 3 0 003-3V8a3 3 0 00-3-3H6a3 3 0 00-3 3v8a3 3 0 003 3z" /></svg>;
    case "phone":
      return <svg {...props}><path strokeLinecap="round" strokeLinejoin="round" d="M3 5a2 2 0 012-2h3.28a1 1 0 01.948.684l1.498 4.493a1 1 0 01-.502 1.21l-2.257 1.13a11.042 11.042 0 005.516 5.516l1.13-2.257a1 1 0 011.21-.502l4.493 1.498a1 1 0 01.684.949V19a2 2 0 01-2 2h-1C9.716 21 3 14.284 3 6V5z" /></svg>;
    case "channels":
      return <svg {...props}><path strokeLinecap="round" strokeLinejoin="round" d="M13.828 10.172a4 4 0 00-5.656 0l-4 4a4 4 0 105.656 5.656l1.102-1.101m-.758-4.899a4 4 0 005.656 0l4-4a4 4 0 00-5.656-5.656l-1.1 1.1" /></svg>;
    case "shield":
      return <svg {...props}><path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" /></svg>;
    case "apps":
      return <svg {...props}><path strokeLinecap="round" strokeLinejoin="round" d="M4 6a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2H6a2 2 0 01-2-2V6zM14 6a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2V6zM4 16a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2H6a2 2 0 01-2-2v-2zM14 16a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2v-2z" /></svg>;
    case "knowledge":
      return <svg {...props}><path strokeLinecap="round" strokeLinejoin="round" d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253" /></svg>;
    case "analytics":
      return <svg {...props}><path strokeLinecap="round" strokeLinejoin="round" d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" /></svg>;
    case "sms":
      return <svg {...props}><path strokeLinecap="round" strokeLinejoin="round" d="M12 18h.01M8 21h8a2 2 0 002-2V5a2 2 0 00-2-2H8a2 2 0 00-2 2v14a2 2 0 002 2z" /></svg>;
    case "approvals":
      return <svg {...props}><path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>;
    case "activity":
      return <svg {...props}><path strokeLinecap="round" strokeLinejoin="round" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2" /></svg>;
    default:
      return <svg {...props}><path strokeLinecap="round" strokeLinejoin="round" d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" /><path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" /></svg>;
  }
}

const NAV_GROUPS: Array<{
  titleBn: string;
  titleEn: string;
  items: Array<{ href: string; labelKey: DictionaryKey; icon: string }>;
}> = [
  {
    titleBn: "মূল কাজ",
    titleEn: "Workspace",
    items: [
      { href: "/dashboard", labelKey: "nav_dashboard", icon: "home" },
      { href: "/assistant", labelKey: "nav_assistant", icon: "voice" },
      { href: "/automatic", labelKey: "nav_automatic", icon: "flow" },
      { href: "/command-agent", labelKey: "nav_command_agent", icon: "terminal" },
      { href: "/inbox", labelKey: "nav_inbox", icon: "inbox" },
      { href: "/messages", labelKey: "nav_messages", icon: "inbox" },
    ],
  },
  {
    titleBn: "বিক্রয় ও গ্রাহক",
    titleEn: "Sales & CRM",
    items: [
      { href: "/orders", labelKey: "nav_orders", icon: "orders" },
      { href: "/tickets", labelKey: "nav_tickets", icon: "approvals" },
      { href: "/leads", labelKey: "nav_leads", icon: "leads" },
      { href: "/bookings", labelKey: "nav_bookings", icon: "activity" },
      { href: "/suppliers", labelKey: "nav_suppliers", icon: "apps" },
      { href: "/resellers", labelKey: "nav_resellers", icon: "leads" },
      { href: "/profit", labelKey: "nav_profit", icon: "analytics" },
      { href: "/automations", labelKey: "nav_automations", icon: "flow" },
      { href: "/broadcast", labelKey: "nav_broadcast", icon: "broadcast" },
      { href: "/sms-accounting", labelKey: "nav_sms_accounting", icon: "sms" },
    ],
  },
  {
    titleBn: "ক্রিয়েটর ও স্টুডিও",
    titleEn: "Creator Studios",
    items: [
      { href: "/social-hub", labelKey: "nav_social_hub", icon: "channels" },
      { href: "/video-studio", labelKey: "nav_video_studio", icon: "voice" },
      { href: "/web-studio", labelKey: "nav_web_studio", icon: "terminal" },
    ],
  },
  {
    titleBn: "AI ও কলিং",
    titleEn: "AI & Voice",
    items: [
      { href: "/knowledge", labelKey: "nav_knowledge", icon: "knowledge" },
      { href: "/supervisor", labelKey: "nav_supervisor", icon: "agents" },
      { href: "/smart-ops", labelKey: "nav_smart_ops", icon: "approvals" },
      { href: "/agent-desk", labelKey: "nav_agent_desk", icon: "terminal" },
      { href: "/agents", labelKey: "nav_agents", icon: "agents" },
      { href: "/voice", labelKey: "nav_voice", icon: "voice" },
      { href: "/phone-numbers", labelKey: "nav_phone_numbers", icon: "phone" },
    ],
  },
  {
    titleBn: "সংযোগ ও নিয়ন্ত্রণ",
    titleEn: "Connect & Settings",
    items: [
      { href: "/channels", labelKey: "nav_channels", icon: "channels" },
      { href: "/permissions", labelKey: "nav_permissions", icon: "shield" },
      { href: "/connected-apps", labelKey: "nav_connected_apps", icon: "apps" },
      { href: "/approvals", labelKey: "nav_approvals", icon: "approvals" },
      { href: "/analytics", labelKey: "nav_analytics", icon: "analytics" },
      { href: "/activity", labelKey: "nav_activity", icon: "activity" },
      { href: "/branding", labelKey: "nav_branding", icon: "palette" },
      { href: "/billing", labelKey: "nav_billing", icon: "card" },
      { href: "/feature-requests", labelKey: "nav_feature_requests", icon: "flow" },
      { href: "/settings", labelKey: "nav_settings", icon: "settings" },
    ],
  },
];

const NAV_ITEMS = NAV_GROUPS.flatMap((g) => g.items);

const MOBILE_PRIMARY = NAV_ITEMS.slice(0, 4);
const MOBILE_MORE = NAV_ITEMS.slice(4);

export function DesktopSidebar() {
  const { t, locale } = useLocale();
  const pathname = usePathname();
  const [collapsed, setCollapsed] = useState(false);

  useEffect(() => {
    const saved = window.localStorage.getItem("omnichat-sidebar-collapsed") === "1";
    if (saved) {
      const timer = window.setTimeout(() => setCollapsed(true), 0);
      return () => window.clearTimeout(timer);
    }
  }, []);

  const toggleCollapse = () => {
    const next = !collapsed;
    setCollapsed(next);
    window.localStorage.setItem("omnichat-sidebar-collapsed", next ? "1" : "0");
  };

  return (
    <aside
      className={`hidden md:flex md:flex-col md:sticky md:top-0 md:h-screen border-r border-slate-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 py-5 space-y-4 shrink-0 transition-all duration-200 ${
        collapsed ? "md:w-[68px] px-2" : "md:w-64 px-3.5"
      }`}
    >
      <div className={`flex items-center ${collapsed ? "flex-col gap-2" : "justify-between gap-2 px-1"}`}>
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-900 flex items-center justify-center font-extrabold text-sm tracking-tight shrink-0">
            O
          </div>
          {!collapsed && (
            <div className="leading-tight min-w-0">
              <span className="text-base font-bold text-slate-900 dark:text-white tracking-tight block truncate">Omnichat</span>
              <span className="text-[11px] font-medium text-slate-400 dark:text-neutral-500 block">বিজনেস প্যানেল</span>
            </div>
          )}
        </div>
        <button
          type="button"
          onClick={toggleCollapse}
          title={collapsed ? "সাইডবার বড় করুন" : "সাইডবার ছোট/হাইড করুন (মূল পাতা বড় হবে)"}
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          className="w-7 h-7 rounded-lg border border-slate-200 dark:border-neutral-700 bg-slate-50 hover:bg-slate-100 dark:bg-neutral-800 dark:hover:bg-neutral-700 text-slate-600 dark:text-neutral-300 flex items-center justify-center text-xs font-bold shrink-0 cursor-pointer transition"
        >
          {collapsed ? "»" : "«"}
        </button>
      </div>

      {!collapsed && (
        <>
          <div className="px-1">
            <WorkspaceSwitcher />
          </div>

          <div className="px-1">
            <ThemeLocaleToggle />
          </div>

          <div className="px-1">
            <NotificationBell />
          </div>
        </>
      )}

      <nav className="flex-1 space-y-4 overflow-y-auto pr-0.5">
        {NAV_GROUPS.map((group) => (
          <div key={group.titleEn} className="space-y-1">
            {!collapsed && (
              <p className="px-3 text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-neutral-500">
                {locale === "bn" ? group.titleBn : group.titleEn}
              </p>
            )}
            <div className="space-y-0.5">
              {group.items.map((item) => {
                const active = pathname?.startsWith(item.href);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    title={collapsed ? t(item.labelKey) : undefined}
                    className={`flex items-center rounded-xl text-[13px] font-medium transition-colors ${
                      collapsed ? "justify-center p-2.5" : "gap-2.5 px-3 py-2"
                    } ${
                      active
                        ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900 font-semibold shadow-xs"
                        : "text-slate-600 dark:text-neutral-300 hover:bg-slate-100 dark:hover:bg-neutral-800 hover:text-slate-900 dark:hover:text-white"
                    }`}
                  >
                    <NavIcon name={item.icon} />
                    {!collapsed && <span className="truncate">{t(item.labelKey)}</span>}
                  </Link>
                );
              })}
            </div>
          </div>
        ))}
      </nav>
    </aside>
  );
}

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

function InstallAppButton() {
  const [promptEvent, setPromptEvent] = useState<BeforeInstallPromptEvent | null>(null);
  const [installed, setInstalled] = useState(false);

  useEffect(() => {
    const handler = (e: Event) => {
      const installEvent = e as BeforeInstallPromptEvent;
      e.preventDefault();
      setPromptEvent(installEvent);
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
      alert("ফোনে অ্যাপটি হোম স্ক্রিনে আনতে: Chrome ব্রাউজারের মেনু থেকে 'Install app' বা 'Add to Home screen' চাপুন।");
    }
  }

  return (
    <button
      type="button"
      onClick={handleInstall}
      className="text-[11px] bg-emerald-600 hover:bg-emerald-700 text-white font-semibold px-2.5 py-1 rounded-lg flex items-center gap-1 transition cursor-pointer"
    >
      <span>ইনস্টল</span>
    </button>
  );
}

export function MobileHeader() {
  return (
    <header className="md:hidden flex flex-col border-b border-slate-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 px-4 py-2.5 gap-2">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-900 flex items-center justify-center font-extrabold text-xs">
            O
          </div>
          <span className="text-sm font-bold text-slate-900 dark:text-white">Omnichat</span>
        </div>
        <div className="flex items-center gap-1.5">
          <NotificationBell compact />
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

  const moreActive = MOBILE_MORE.some((item) => pathname?.startsWith(item.href));

  return (
    <>
      {moreOpen && (
        <div
          className="md:hidden fixed inset-0 z-40 bg-black/40 backdrop-blur-xs"
          onClick={() => setMoreOpen(false)}
        />
      )}

      {moreOpen && (
        <div className="md:hidden fixed bottom-[calc(3.75rem+env(safe-area-inset-bottom))] inset-x-0 z-50 bg-white dark:bg-neutral-900 border-t border-slate-200 dark:border-neutral-800 rounded-t-2xl shadow-xl px-4 py-3 max-h-[70dvh] flex flex-col">
          <div className="w-10 h-1 bg-slate-200 dark:bg-neutral-700 rounded-full mx-auto mb-3 shrink-0" />
          <p className="text-[11px] font-semibold text-slate-400 dark:text-neutral-500 mb-2 px-1 shrink-0">আরও পেজ</p>
          <div className="grid grid-cols-3 gap-1.5 overflow-y-auto overscroll-contain pb-2">
            {MOBILE_MORE.map((item) => {
              const active = pathname?.startsWith(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={() => setMoreOpen(false)}
                  className={`flex flex-col items-center gap-1.5 px-2 py-2.5 rounded-xl text-center transition ${
                    active
                      ? "bg-slate-900 dark:bg-white text-white dark:text-slate-900"
                      : "hover:bg-slate-100 dark:hover:bg-neutral-800 text-slate-600 dark:text-neutral-300"
                  }`}
                >
                  <NavIcon name={item.icon} className="w-4 h-4" />
                  <span className="text-[11px] leading-tight font-medium">{t(item.labelKey)}</span>
                </Link>
              );
            })}
          </div>
        </div>
      )}

      <nav className="md:hidden fixed bottom-0 inset-x-0 bg-white/95 dark:bg-neutral-900/95 backdrop-blur border-t border-slate-200 dark:border-neutral-800 flex justify-around py-1.5 pb-[max(0.375rem,env(safe-area-inset-bottom))] z-30">
        {MOBILE_PRIMARY.map((item) => {
          const active = pathname?.startsWith(item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              className={`flex flex-col items-center gap-1 text-[11px] px-2 py-1 rounded-lg min-w-[60px] transition ${
                active ? "text-slate-900 dark:text-white font-semibold" : "text-slate-500 dark:text-neutral-400"
              }`}
            >
              <NavIcon name={item.icon} className="w-4 h-4" />
              <span className="leading-none">{t(item.labelKey)}</span>
            </Link>
          );
        })}

        <button
          type="button"
          onClick={() => setMoreOpen((p) => !p)}
          className={`flex flex-col items-center gap-1 text-[11px] px-2 py-1 rounded-lg min-w-[60px] transition cursor-pointer ${
            moreActive || moreOpen
              ? "text-slate-900 dark:text-white font-semibold"
              : "text-slate-500 dark:text-neutral-400"
          }`}
        >
          <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" d="M5 12h.01M12 12h.01M19 12h.01" />
          </svg>
          <span className="leading-none">আরও</span>
        </button>
      </nav>
    </>
  );
}
