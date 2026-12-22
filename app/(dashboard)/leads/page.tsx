import { getSession } from "@/lib/auth/session";
import { redirect } from "next/navigation";
import { db } from "@/db";
import { leads } from "@/db/schema.ecommerce";
import { getActiveWorkspaceContext } from "@/lib/auth/tenant";
import { eq, desc } from "drizzle-orm";
import LeadsClient from "./LeadsClient";

export default async function LeadsPage() {
  const session = await getSession();
  if (!session) redirect("/login");

  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) redirect("/login");

  const wsId = context.activeWorkspace.id;

  const initialLeads = await db
    .select()
    .from(leads)
    .where(eq(leads.workspaceId, wsId))
    .orderBy(desc(leads.createdAt))
    .limit(100);

  const formattedLeads = initialLeads.map((l) => ({
    id: l.id,
    name: l.name,
    phone: l.phone,
    stage: l.stage as "interested" | "negotiating" | "follow_up" | "won" | "lost",
    dealValue: l.dealValue,
    followUpDate: l.followUpDate ? l.followUpDate.toISOString() : null,
    lostReason: l.lostReason,
    notes: l.notes,
    createdAt: l.createdAt.toISOString(),
  }));

  return (
    <div className="p-4 md:p-8 max-w-7xl mx-auto space-y-6">
      <div>
        <h1 className="text-xl md:text-2xl font-bold text-neutral-900 dark:text-neutral-100 flex items-center gap-2">
          <span>🎯</span>
          <span>Leads & Smart Follow-Up Pipeline (লিড ও ফলো-আপ ইঞ্জিন)</span>
        </h1>
        <p className="text-xs md:text-sm text-neutral-500 dark:text-neutral-400 mt-1">
          আগ্রহী কাস্টমার, ফলো-আপ শিডিউলার এবং সেল হারানোর কারণ বিশ্লেষণ।
        </p>
      </div>

      <LeadsClient initialLeads={formattedLeads} />
    </div>
  );
}
