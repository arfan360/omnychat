import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth/session";
import { DesktopSidebar, MobileHeader, MobileBottomNav } from "./DashboardNav";
import LiveCallNotifier from "./LiveCallNotifier";

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const session = await getSession();
  if (!session) redirect("/login");

  return (
    <div className="min-h-screen bg-neutral-50 dark:bg-neutral-950 md:flex">
      <DesktopSidebar />

      <div className="flex-1 flex flex-col min-h-screen">
        <MobileHeader />
        <main className="flex-1 pb-20 md:pb-0">{children}</main>
        <MobileBottomNav />
      </div>

      {/* Global incoming call handler for all store dashboards */}
      <LiveCallNotifier />
    </div>
  );
}

