import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth/session";
import { getActiveWorkspaceContext } from "@/lib/auth/tenant";
import { isSuperAdminEmail } from "@/lib/auth/super-admin";
import { DesktopSidebar, MobileHeader, MobileBottomNav } from "./DashboardNav";
import LiveCallNotifier from "./LiveCallNotifier";
import FloatingCornerAssistant from "./FloatingCornerAssistant";
import FloatingNotificationCenter from "@/app/_components/FloatingNotificationCenter";

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const session = await getSession();
  if (!session) redirect("/login");

  const isSuper = isSuperAdminEmail(session.email);
  const context = await getActiveWorkspaceContext(session.userId);
  const activeStatus = context?.activeWorkspace?.status || "active";

  // 1. Pending Approval Gate (New signups must wait for Super Admin approval)
  if (activeStatus === "pending" && !isSuper) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-neutral-900 text-white p-6 font-sans">
        <div className="max-w-md w-full bg-neutral-800/90 border border-neutral-700/80 rounded-3xl p-8 text-center shadow-2xl backdrop-blur-md space-y-4">
          <div className="w-16 h-16 rounded-full bg-amber-500/20 text-amber-400 border border-amber-500/30 flex items-center justify-center text-3xl mx-auto shadow-inner">
            ⏳
          </div>
          <h2 className="text-xl font-bold text-white">অ্যাকাউন্টটি অনুমোদনের অপেক্ষায় রয়েছে</h2>
          <p className="text-xs text-neutral-300 leading-relaxed">
            ধন্যবাদ! আপনার দোকানটি সফলভাবে তৈরি হয়েছে। সুপার এডমিন অ্যাকাউন্টটি যাচাই ও অনুমোদন প্রদান করার পরেই আপনার ড্যাশবোর্ড সক্রিয় হবে।
          </p>
          <div className="p-3.5 bg-neutral-900/80 rounded-2xl border border-neutral-700/60 text-xs text-neutral-300 text-left space-y-1.5">
            <p><span className="text-neutral-400">দোকানের নাম:</span> <strong>{context?.activeWorkspace?.name}</strong></p>
            <p><span className="text-neutral-400">লগইন ইমেইল:</span> <strong>{session.email}</strong></p>
            <p><span className="text-neutral-400">স্ট্যাটাস:</span> <span className="text-amber-400 font-bold bg-amber-950/60 px-2 py-0.5 rounded-full border border-amber-600/40">অনুমোদন বাকি (Pending)</span></p>
          </div>
          <p className="text-[11px] text-neutral-400">
            জরুরি প্রয়োজনে সুপার এডমিনের সাথে যোগাযোগ করুন।
          </p>
          <form action="/api/auth/logout" method="POST">
            <button
              type="submit"
              className="w-full py-2.5 bg-neutral-700 hover:bg-neutral-600 text-white text-xs font-semibold rounded-xl transition cursor-pointer"
            >
              লগআউট করুন
            </button>
          </form>
        </div>
      </div>
    );
  }

  // 2. Suspended Account Gate
  if (activeStatus === "suspended" && !isSuper) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-neutral-900 text-white p-6 font-sans">
        <div className="max-w-md w-full bg-neutral-800/90 border border-red-500/40 rounded-3xl p-8 text-center shadow-2xl space-y-4">
          <div className="w-16 h-16 rounded-full bg-red-500/20 text-red-400 border border-red-500/30 flex items-center justify-center text-3xl mx-auto">
            🚫
          </div>
          <h2 className="text-xl font-bold text-white">অ্যাকাউন্ট স্থগিত করা হয়েছে</h2>
          <p className="text-xs text-neutral-300 leading-relaxed">
            আপনার অ্যাকাউন্টের অ্যাক্সেস সাময়িকভাবে স্থগিত (Suspended) রয়েছে। বিস্তারিত জানতে সরাসরি সুপার এডমিনের সাথে যোগাযোগ করুন।
          </p>
          <form action="/api/auth/logout" method="POST">
            <button
              type="submit"
              className="w-full py-2.5 bg-neutral-700 hover:bg-neutral-600 text-white text-xs font-semibold rounded-xl transition cursor-pointer"
            >
              লগআউট করুন
            </button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-neutral-50 dark:bg-neutral-950 md:flex">
      <DesktopSidebar />

      <div className="flex-1 min-w-0 flex flex-col min-h-screen">
        <MobileHeader />
        <main className="flex-1 pb-20 md:pb-0">{children}</main>
        <MobileBottomNav />
      </div>

      {/* Global incoming call handler for all store dashboards */}
      <LiveCallNotifier />

      {/* Messenger-style floating notification bubble & push setup center */}
      <FloatingNotificationCenter />

      {/* Always-available floating corner voice assistant (Alt+A to Hide/Show) */}
      <FloatingCornerAssistant />
    </div>
  );
}
