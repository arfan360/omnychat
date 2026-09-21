import { getSession } from "@/lib/auth/session";
import { db } from "@/db";
import { workspaceMembers } from "@/db/schema.core";
import { connectedApps, connectedAppPermissions } from "@/db/schema.connected-apps";
import { eq } from "drizzle-orm";
import { encryptSecret, decryptSecret } from "@/lib/security/encryption";
import { revalidatePath } from "next/cache";

// Default scope sets offered per app type — the business owner still
// explicitly grants each one; nothing is auto-granted.
const DEFAULT_SCOPES: Record<string, string[]> = {
  ecommerce: ["products.read", "inventory.read", "orders.read", "orders.create", "sales.read"],
  rahmania_institute: ["students.read", "teachers.read", "fees.read", "attendance.read", "salary.read"],
  education: ["courses.read", "enrollment.read", "schedule.read"],
  quran: ["progress.read", "teachers.read", "sessions.read"],
  universal: [],
};

/**
 * Real connectivity preflight before ever marking a connected app as
 * 'connected'. Since this is a genuinely arbitrary third-party API (the
 * whole point of the Universal Connector), this cannot validate business
 * logic or exact endpoint shapes — it validates what's honestly checkable
 * for any REST API: the base URL is reachable, and the provided
 * credential doesn't immediately get rejected with 401/403. A 2xx-4xx
 * response (other than 401/403) still counts as "reachable" since a 404
 * on the bare root path is normal for many APIs that only expose
 * sub-paths; a network failure, timeout, or 401/403/5xx counts as failed.
 */
async function testConnection(baseUrl: string, apiKey: string): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const response = await fetch(baseUrl, {
      method: "GET",
      headers: { authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(8000),
    });
    if (response.status === 401 || response.status === 403) {
      return { ok: false, error: `API rejected the credential (HTTP ${response.status}). Check the API key.` };
    }
    if (response.status >= 500) {
      return { ok: false, error: `API returned a server error (HTTP ${response.status}).` };
    }
    return { ok: true };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { ok: false, error: `Could not reach ${baseUrl}: ${message}` };
  }
}

async function connectApp(formData: FormData) {
  "use server";
  const session = await getSession();
  if (!session) return;

  const [membership] = await db
    .select({ workspaceId: workspaceMembers.workspaceId, role: workspaceMembers.role })
    .from(workspaceMembers)
    .where(eq(workspaceMembers.userId, session.userId))
    .limit(1);
  if (!membership || !["owner", "admin"].includes(membership.role)) return;

  const appType = String(formData.get("appType") ?? "ecommerce");
  const displayName = String(formData.get("displayName") ?? "").trim();
  const baseUrl = String(formData.get("baseUrl") ?? "").trim();
  const apiKey = String(formData.get("apiKey") ?? "").trim();
  const grantedScopes = formData.getAll("scopes").map(String);
  if (!displayName || !baseUrl || !apiKey) return;

  const { ciphertext, iv, tag } = encryptSecret(apiKey);
  const testResult = await testConnection(baseUrl, apiKey);

  const [app] = await db
    .insert(connectedApps)
    .values({
      workspaceId: membership.workspaceId,
      appType,
      displayName,
      baseUrl,
      authType: "api_key",
      encryptedCredentials: ciphertext,
      credentialsIv: iv,
      credentialsTag: tag,
      status: testResult.ok ? "connected" : "error",
      lastError: testResult.ok ? null : testResult.error,
      lastSyncedAt: testResult.ok ? new Date() : null,
    })
    .returning({ id: connectedApps.id });

  if (!app) return;

  const allScopes = DEFAULT_SCOPES[appType] ?? [];
  if (allScopes.length > 0) {
    await db.insert(connectedAppPermissions).values(
      allScopes.map((scope) => ({
        connectedAppId: app.id,
        scope,
        granted: grantedScopes.includes(scope),
        requiresApproval: scope.endsWith(".create") || scope.endsWith(".update") || scope === "salary.read",
      }))
    );
  }

  revalidatePath("/connected-apps");
}

/** Re-runs the same preflight against an already-connected app, e.g. after a credential rotation on the business's side. */
async function retestConnection(formData: FormData) {
  "use server";
  const session = await getSession();
  if (!session) return;

  const [membership] = await db
    .select({ workspaceId: workspaceMembers.workspaceId, role: workspaceMembers.role })
    .from(workspaceMembers)
    .where(eq(workspaceMembers.userId, session.userId))
    .limit(1);
  if (!membership || !["owner", "admin"].includes(membership.role)) return;

  const appId = String(formData.get("appId"));
  const [app] = await db
    .select({
      baseUrl: connectedApps.baseUrl,
      encryptedCredentials: connectedApps.encryptedCredentials,
      credentialsIv: connectedApps.credentialsIv,
      credentialsTag: connectedApps.credentialsTag,
      workspaceId: connectedApps.workspaceId,
    })
    .from(connectedApps)
    .where(eq(connectedApps.id, appId))
    .limit(1);

  if (!app || app.workspaceId !== membership.workspaceId || !app.baseUrl || !app.encryptedCredentials) return;

  const apiKey = decryptSecret({ ciphertext: app.encryptedCredentials, iv: app.credentialsIv!, tag: app.credentialsTag! });
  const testResult = await testConnection(app.baseUrl, apiKey);

  await db
    .update(connectedApps)
    .set({
      status: testResult.ok ? "connected" : "error",
      lastError: testResult.ok ? null : testResult.error,
      updatedAt: new Date(),
      ...(testResult.ok ? { lastSyncedAt: new Date() } : {}),
    })
    .where(eq(connectedApps.id, appId));

  revalidatePath("/connected-apps");
}

export default async function ConnectedAppsPage() {
  const session = await getSession();
  if (!session) return null;

  const [membership] = await db
    .select({ workspaceId: workspaceMembers.workspaceId })
    .from(workspaceMembers)
    .where(eq(workspaceMembers.userId, session.userId))
    .limit(1);

  const apps = membership
    ? await db.select().from(connectedApps).where(eq(connectedApps.workspaceId, membership.workspaceId))
    : [];

  return (
    <div className="p-4 md:p-8 max-w-2xl space-y-8">
      <div>
        <h1 className="text-lg font-semibold text-neutral-900 dark:text-neutral-100 mb-1">Connected Apps</h1>
        <p className="text-sm text-neutral-500 dark:text-neutral-400 mb-6">
          Connect your existing business software once — the AI agent uses only the
          capabilities you explicitly grant below. No permission = no access.
        </p>

        <div className="space-y-3 mb-8">
          {apps.map((app) => (
            <div key={app.id} className="flex items-center justify-between rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 px-4 py-3">
              <div>
                <p className="text-sm font-medium text-neutral-900 dark:text-neutral-100">{app.displayName}</p>
                <p className="text-xs text-neutral-500 dark:text-neutral-400">{app.appType}</p>
              </div>
              <div className="flex items-center gap-2">
                <StatusBadge status={app.status} error={app.lastError} />
                <form action={retestConnection}>
                  <input type="hidden" name="appId" value={app.id} />
                  <button type="submit" className="text-[11px] underline text-neutral-500 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100">
                    Retest
                  </button>
                </form>
              </div>
            </div>
          ))}
          {apps.length === 0 && <p className="text-sm text-neutral-400 dark:text-neutral-500 italic">No applications connected yet.</p>}
        </div>

        <h2 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100 mb-2">Connect a new app</h2>
        <form action={connectApp} className="space-y-2">
          <select name="appType" defaultValue="ecommerce" className="w-full rounded-lg border border-neutral-300 dark:border-neutral-700 px-3 py-2 text-sm">
            <option value="ecommerce">E-commerce Platform</option>
            <option value="rahmania_institute">Rahmania Institute</option>
            <option value="education">Education Platform</option>
            <option value="quran">Quran Learning Platform</option>
            <option value="universal">Other (Universal Connector)</option>
          </select>
          <input name="displayName" required placeholder="Name, e.g. ElectroMart Store" className="w-full rounded-lg border border-neutral-300 dark:border-neutral-700 px-3 py-2 text-sm" />
          <input name="baseUrl" required placeholder="API base URL, e.g. https://api.yourstore.com" className="w-full rounded-lg border border-neutral-300 dark:border-neutral-700 px-3 py-2 text-sm" />
          <input name="apiKey" type="password" required placeholder="API key / token" className="w-full rounded-lg border border-neutral-300 dark:border-neutral-700 px-3 py-2 text-sm" />
          <p className="text-xs text-neutral-500 dark:text-neutral-400 pt-2">Permissions to grant:</p>
          <div className="grid grid-cols-2 gap-1 text-sm text-neutral-700 dark:text-neutral-300">
            {[...new Set(Object.values(DEFAULT_SCOPES).flat())].map((scope) => (
              <label key={scope} className="flex items-center gap-2">
                <input type="checkbox" name="scopes" value={scope} />
                {scope}
              </label>
            ))}
          </div>
          <button type="submit" className="rounded-lg bg-neutral-900 text-white text-sm font-medium px-4 py-2 mt-2">
            Test &amp; Connect
          </button>
          <p className="text-[11px] text-neutral-400 dark:text-neutral-500">
            Runs a real connectivity check against the base URL before saving — a failed test
            still saves the connection so you can fix credentials, but status will honestly
            show &quot;Connection error&quot; with the real reason, not a fake &quot;Connected&quot;.
          </p>
        </form>
      </div>
    </div>
  );
}

function StatusBadge({ status, error }: { status: string; error: string | null }) {
  if (status === "connected") return <span className="text-xs px-2 py-1 rounded-full bg-emerald-100 text-emerald-700">Connected ✓</span>;
  if (status === "error") return <span className="text-xs px-2 py-1 rounded-full bg-red-100 text-red-700" title={error ?? undefined}>Connection error</span>;
  return <span className="text-xs px-2 py-1 rounded-full bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400">Not connected</span>;
}
