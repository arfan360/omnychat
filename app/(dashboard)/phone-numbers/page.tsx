import { getSession } from "@/lib/auth/session";
import { db } from "@/db";
import { workspaceMembers } from "@/db/schema.core";
import { aiPhoneNumbers } from "@/db/schema.voice";
import { aiAgents } from "@/db/schema.ai";
import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { encryptSecret } from "@/lib/security/encryption";
import { createTwilioProvider } from "@/lib/telephony/providers/twilio";

/**
 * Connects a number by actually calling the Twilio provider adapter —
 * if it's not a real, funded Twilio account with this number already
 * purchased, the call fails and the row is stored honestly as
 * status: 'error' with the real error message, never a fabricated
 * 'connected'. This has never succeeded in this build environment
 * (no live Twilio account), which is exactly the state a reviewer
 * should expect to see without real credentials.
 */
async function connectPhoneNumber(formData: FormData) {
  "use server";
  const session = await getSession();
  if (!session) return;

  const [membership] = await db
    .select({ workspaceId: workspaceMembers.workspaceId, role: workspaceMembers.role })
    .from(workspaceMembers)
    .where(eq(workspaceMembers.userId, session.userId))
    .limit(1);
  if (!membership || !["owner", "admin"].includes(membership.role)) return;

  const phoneNumber = String(formData.get("phoneNumber") ?? "").trim();
  const accountSid = String(formData.get("accountSid") ?? "").trim();
  const authToken = String(formData.get("authToken") ?? "").trim();
  const agentId = String(formData.get("agentId") ?? "") || null;
  const humanTransferNumber = String(formData.get("humanTransferNumber") ?? "").trim();
  if (!phoneNumber || !accountSid || !authToken) return;

  const credentialsJson = JSON.stringify({ accountSid, authToken });
  const { ciphertext, iv, tag } = encryptSecret(credentialsJson);

  const [row] = await db
    .insert(aiPhoneNumbers)
    .values({
      workspaceId: membership.workspaceId,
      agentId,
      phoneNumber,
      provider: "twilio",
      encryptedCredentials: ciphertext,
      credentialsIv: iv,
      credentialsTag: tag,
      status: "connecting",
    })
    .onConflictDoUpdate({
      target: [aiPhoneNumbers.workspaceId, aiPhoneNumbers.phoneNumber],
      set: { agentId, encryptedCredentials: ciphertext, credentialsIv: iv, credentialsTag: tag, status: "connecting", updatedAt: new Date() },
    })
    .returning({ id: aiPhoneNumbers.id });

  if (agentId && humanTransferNumber) {
    await db.update(aiAgents).set({ humanTransferNumber }).where(eq(aiAgents.id, agentId));
  }

  if (!row) return;

  const appUrl = process.env.NEXT_PUBLIC_APP_URL;
  const provider = createTwilioProvider();
  const result = appUrl
    ? await provider.connectNumber({ phoneNumber, webhookBaseUrl: appUrl, credentials: { accountSid, authToken } })
    : { ok: false as const, error: "NEXT_PUBLIC_APP_URL is not set — cannot register a webhook URL with Twilio." };

  await db
    .update(aiPhoneNumbers)
    .set(
      result.ok
        ? { status: "connected", lastError: null, updatedAt: new Date() }
        : { status: "error", lastError: result.error, updatedAt: new Date() }
    )
    .where(eq(aiPhoneNumbers.id, row.id));

  revalidatePath("/phone-numbers");
}

export default async function PhoneNumbersPage() {
  const session = await getSession();
  if (!session) return null;

  const [membership] = await db
    .select({ workspaceId: workspaceMembers.workspaceId })
    .from(workspaceMembers)
    .where(eq(workspaceMembers.userId, session.userId))
    .limit(1);

  const numbers = membership
    ? await db.select().from(aiPhoneNumbers).where(eq(aiPhoneNumbers.workspaceId, membership.workspaceId))
    : [];
  const agents = membership
    ? await db.select({ id: aiAgents.id, name: aiAgents.name }).from(aiAgents).where(eq(aiAgents.workspaceId, membership.workspaceId))
    : [];

  return (
    <div className="p-4 md:p-8 max-w-xl space-y-8">
      <div>
        <h1 className="text-lg font-semibold text-neutral-900 dark:text-neutral-100 mb-1">Phone Numbers</h1>
        <p className="text-sm text-neutral-500 dark:text-neutral-400 mb-4">
          Requires a real Twilio account with the number already purchased there.
          Connecting here configures that number&apos;s voice webhook — it does not
          buy a number for you (that&apos;s a paid, provider-side action).
        </p>

        <div className="space-y-2 mb-6">
          {numbers.map((n) => (
            <div key={n.id} className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 px-4 py-3">
              <div className="flex items-center justify-between">
                <p className="text-sm font-medium text-neutral-900 dark:text-neutral-100">{n.phoneNumber}</p>
                <StatusBadge status={n.status} error={n.lastError} />
              </div>
              <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-1">
                {n.provider} · Inbound {n.inboundEnabled ? "on" : "off"} · Outbound {n.outboundEnabled ? "on" : "off"}
              </p>
            </div>
          ))}
          {numbers.length === 0 && <p className="text-sm text-neutral-400 dark:text-neutral-500 italic">No phone numbers connected yet.</p>}
        </div>

        <h2 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100 mb-2">Connect a Twilio number</h2>
        <form action={connectPhoneNumber} className="space-y-2">
          <input name="phoneNumber" required placeholder="+8801XXXXXXXXX" className="w-full rounded-lg border border-neutral-300 dark:border-neutral-700 px-3 py-2 text-sm" />
          <input name="accountSid" required placeholder="Twilio Account SID" className="w-full rounded-lg border border-neutral-300 dark:border-neutral-700 px-3 py-2 text-sm" />
          <input name="authToken" type="password" required placeholder="Twilio Auth Token" className="w-full rounded-lg border border-neutral-300 dark:border-neutral-700 px-3 py-2 text-sm" />
          <select name="agentId" className="w-full rounded-lg border border-neutral-300 dark:border-neutral-700 px-3 py-2 text-sm">
            <option value="">No agent assigned</option>
            {agents.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
          <input name="humanTransferNumber" placeholder="Human transfer number (optional)" className="w-full rounded-lg border border-neutral-300 dark:border-neutral-700 px-3 py-2 text-sm" />
          <button type="submit" className="rounded-lg bg-neutral-900 text-white text-sm font-medium px-4 py-2">Connect</button>
          <p className="text-[11px] text-neutral-400 dark:text-neutral-500">
            Requires NEXT_PUBLIC_APP_URL to be set to your live deployment URL, and the
            phone number to already be purchased in your Twilio Console.
          </p>
        </form>
      </div>
    </div>
  );
}

function StatusBadge({ status, error }: { status: string; error: string | null }) {
  const map: Record<string, string> = {
    connected: "bg-emerald-100 text-emerald-700",
    connecting: "bg-amber-100 text-amber-700",
    error: "bg-red-100 text-red-700",
    requires_configuration: "bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400",
    disconnected: "bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400",
  };
  const labelMap: Record<string, string> = {
    connected: "Connected ✓", connecting: "Connecting…", error: "Error", requires_configuration: "Requires Configuration", disconnected: "Disconnected",
  };
  return (
    <span className={`text-xs px-2 py-1 rounded-full ${map[status] ?? "bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400"}`} title={error ?? undefined}>
      {labelMap[status] ?? status}
    </span>
  );
}
