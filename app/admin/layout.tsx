import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { getSession } from "@/lib/auth/session";
import { isSuperAdminEmail, isSuperAdminDomain } from "@/lib/auth/super-admin";
import Link from "next/link";
import AdminThemeToggle from "./AdminThemeToggle";
import AdminWidthToggle from "./AdminWidthToggle";
import FloatingNotificationCenter from "@/app/_components/FloatingNotificationCenter";

export default async function SuperAdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await getSession();
  if (!session) redirect("/login?redirect=%2Fadmin");

  // Strict owner-only access gate — regular merchants never see or enter this panel
  if (!isSuperAdminEmail(session.email)) {
    redirect("/dashboard");
  }

  const headersList = await headers();
  const host = headersList.get("host") || "";
  if (!isSuperAdminDomain(host)) {
    redirect("/dashboard");
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100 flex flex-col selection:bg-blue-600 selection:text-white transition-colors">
      {/* Standalone Super Admin Header */}
      <header className="border-b border-slate-200 dark:border-slate-800/90 bg-white/95 dark:bg-slate-950/95 backdrop-blur-md px-4 sm:px-6 py-3.5 sticky top-0 z-50 transition-colors">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-blue-600 text-white flex items-center justify-center shadow-sm shrink-0">
              <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
              </svg>
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-sm sm:text-base font-bold text-slate-900 dark:text-white tracking-tight">
                  Omnichat Master Console
                </span>
                <span className="hidden sm:inline-flex text-[10px] font-semibold bg-blue-500/15 text-blue-700 dark:text-blue-300 border border-blue-500/30 px-2 py-0.5 rounded-md uppercase tracking-wider">
                  Owner Console
                </span>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                কেন্দ্রীয় নিয়ন্ত্রণ কেন্দ্র — সাধারণ মার্চেন্ট প্যানেল থেকে সম্পূর্ণ আলাদা
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <AdminWidthToggle />
            <AdminThemeToggle />

            <div className="hidden lg:flex items-center gap-2 px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs text-slate-700 dark:text-slate-300">
              <span className="w-2 h-2 rounded-full bg-emerald-500" />
              <span className="font-mono text-[11px]">{session.email}</span>
            </div>

            <Link
              href="/dashboard"
              className="text-xs px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-900 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-200 transition font-medium border border-slate-300 dark:border-slate-700/80"
            >
              স্টোর প্যানেল
            </Link>

            <form action="/api/auth/logout" method="POST">
              <button
                type="submit"
                className="text-xs px-3 py-1.5 rounded-xl bg-red-50 hover:bg-red-100 text-red-700 border border-red-200 dark:bg-red-950/70 dark:hover:bg-red-900/80 dark:text-red-200 dark:border-red-800/50 transition font-medium cursor-pointer"
              >
                লগআউট
              </button>
            </form>
          </div>
        </div>
      </header>

      <main id="admin-main-content" className="admin-theme-scope flex-1 max-w-7xl w-full mx-auto p-4 sm:p-6 md:p-8 transition-all">
        {children}
      </main>
      <FloatingNotificationCenter isAdminShell />
    </div>
  );
}
