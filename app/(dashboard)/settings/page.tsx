import { getSession } from "@/lib/auth/session";
import { db } from "@/db";
import { aiProviderKeys } from "@/db/schema.ai";
import { and, desc, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { encryptSecret } from "@/lib/security/encryption";
import { getActiveWorkspaceContext } from "@/lib/auth/tenant";
import {
  PROVIDER_REGISTRY,
  clearWorkspaceKeyCache,
  detectProviderFromKey,
} from "@/lib/ai/provider";
import { SmartKeyForm } from "./SmartKeyForm";
import { RoutingAndCacheCard } from "./RoutingAndCacheCard";

async function saveProviderKey(formData: FormData) {
  "use server";
  const session = await getSession();
  if (!session) return;

  const context = await getActiveWorkspaceContext(session.userId);
  if (!context || !["owner", "admin"].includes(context.activeWorkspace.role)) return;

  const workspaceId = context.activeWorkspace.id;
  const apiKey = String(formData.get("apiKey") ?? "").trim();
  if (!apiKey) return;

  // Always auto-detect provider on the server too so a single box works reliably
  const detected = detectProviderFromKey(apiKey);
  const requestedProvider = String(formData.get("provider") ?? "").trim();
  const provider = detected?.id || requestedProvider;
  if (!provider) return;

  const model = String(formData.get("model") ?? "").trim() || detected?.defaultModel || "";
  const { ciphertext, iv, tag } = encryptSecret(apiKey);
  const label = model ? `${provider}:${model}` : provider;

  // Keep existing keys so multiple free/paid AI keys can run with automatic failover
  await db.insert(aiProviderKeys).values({
    workspaceId,
    provider,
    label,
    encryptedKey: ciphertext,
    keyIv: iv,
    keyTag: tag,
    isActive: true,
  });

  clearWorkspaceKeyCache(workspaceId);
  revalidatePath("/settings");
}

async function toggleProviderKey(formData: FormData) {
  "use server";
  const session = await getSession();
  if (!session) return;
  const context = await getActiveWorkspaceContext(session.userId);
  if (!context || !["owner", "admin"].includes(context.activeWorkspace.role)) return;

  const keyId = String(formData.get("keyId") ?? "").trim();
  const nextActive = String(formData.get("nextActive")) === "true";
  if (!keyId) return;

  await db
    .update(aiProviderKeys)
    .set({ isActive: nextActive })
    .where(
      and(
        eq(aiProviderKeys.id, keyId),
        eq(aiProviderKeys.workspaceId, context.activeWorkspace.id)
      )
    );

  clearWorkspaceKeyCache(context.activeWorkspace.id);
  revalidatePath("/settings");
}

async function removeProviderKey(formData: FormData) {
  "use server";
  const session = await getSession();
  if (!session) return;
  const context = await getActiveWorkspaceContext(session.userId);
  if (!context || !["owner", "admin"].includes(context.activeWorkspace.role)) return;

  const keyId = String(formData.get("keyId") ?? "").trim();
  if (!keyId) return;

  await db
    .delete(aiProviderKeys)
    .where(
      and(
        eq(aiProviderKeys.id, keyId),
        eq(aiProviderKeys.workspaceId, context.activeWorkspace.id)
      )
    );

  clearWorkspaceKeyCache(context.activeWorkspace.id);
  revalidatePath("/settings");
}

export default async function SettingsPage() {
  const session = await getSession();
  if (!session) return null;

  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return null;

  const workspaceId = context.activeWorkspace.id;

  const savedKeys = await db
    .select({
      id: aiProviderKeys.id,
      provider: aiProviderKeys.provider,
      label: aiProviderKeys.label,
      isActive: aiProviderKeys.isActive,
      createdAt: aiProviderKeys.createdAt,
    })
    .from(aiProviderKeys)
    .where(eq(aiProviderKeys.workspaceId, workspaceId))
    .orderBy(desc(aiProviderKeys.createdAt));

  const activeCount = savedKeys.filter((k) => k.isActive).length;
  const canManage = ["owner", "admin"].includes(context.activeWorkspace.role);

  return (
    <div className="p-4 md:p-8 max-w-3xl space-y-8">
      <div className="flex items-center gap-3">
        <div className="w-10 h-10 rounded-2xl bg-blue-600/10 text-blue-600 dark:text-blue-400 flex items-center justify-center text-xl shrink-0">
          ⚙️
        </div>
        <div>
          <h1 className="text-xl md:text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
            AI কী ও অটো-রাউটিং
          </h1>
          <div className="flex flex-wrap gap-1.5 mt-1 text-[11px] font-semibold text-slate-600 dark:text-neutral-400">
            <span className="px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-neutral-800">① কপি</span>
            <span>→</span>
            <span className="px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-neutral-800">② পেস্ট</span>
            <span>→</span>
            <span className="px-2 py-0.5 rounded-lg bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300">③ অটো-কানেক্ট</span>
          </div>
        </div>
      </div>

      {/* Smart Single-Box Auto-Detect Key Form */}
      <SmartKeyForm
        saveProviderKey={saveProviderKey}
        providerRegistry={PROVIDER_REGISTRY}
        hasExistingKey={savedKeys.length > 0}
      />

      {/* Live Auto Model Routing & Catalog Cache / Memory Cleanup */}
      <RoutingAndCacheCard canManage={canManage} />

      {/* Saved Keys List (Multi-Key Failover Pool) */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-neutral-400">
            সংরক্ষিত API Key তালিকা ({activeCount} চালু / মোট {savedKeys.length})
          </h2>
          {activeCount > 1 && (
            <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300">
              অটো-ফেলওভার সক্রিয়
            </span>
          )}
        </div>

        {savedKeys.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-200 dark:border-neutral-800 p-8 text-center text-xs text-slate-500 dark:text-neutral-400">
            এখনো কোনো API Key যোগ করা হয়নি। উপরের বক্সে একটি Key পেস্ট করে যোগ করুন।
          </div>
        ) : (
          <div className="space-y-2.5">
            {savedKeys.map((k) => {
              const info = PROVIDER_REGISTRY.find((p) => p.id === k.provider);
              const model = k.label?.includes(":") ? k.label.split(":")[1] : info?.defaultModel;
              return (
                <div
                  key={k.id}
                  className={`rounded-2xl border p-4 bg-white dark:bg-neutral-900 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                    k.isActive
                      ? "border-emerald-200 dark:border-emerald-800/60"
                      : "border-slate-200 dark:border-neutral-800 opacity-75"
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={`w-9 h-9 rounded-xl flex items-center justify-center text-xs font-bold shrink-0 ${
                        k.isActive
                          ? "bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/60"
                          : "bg-slate-100 dark:bg-neutral-800 text-slate-500"
                      }`}
                    >
                      {(info?.name || k.provider).slice(0, 2).toUpperCase()}
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                          {info?.name || k.provider}
                        </p>
                        <span
                          className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${
                            k.isActive
                              ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300"
                              : "bg-slate-100 text-slate-500 dark:bg-neutral-800 dark:text-neutral-400"
                          }`}
                        >
                          {k.isActive ? "চালু" : "বন্ধ"}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-neutral-400 font-mono mt-0.5 truncate">
                        মডেল: {model || "default"} · যোগ: {new Date(k.createdAt).toLocaleDateString("bn-BD")}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <form action={toggleProviderKey}>
                      <input type="hidden" name="keyId" value={k.id} />
                      <input type="hidden" name="nextActive" value={k.isActive ? "false" : "true"} />
                      <button
                        type="submit"
                        className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-neutral-700 hover:bg-slate-50 dark:hover:bg-neutral-800 text-xs font-semibold text-slate-700 dark:text-neutral-300 cursor-pointer"
                      >
                        {k.isActive ? "বন্ধ করুন" : "চালু করুন"}
                      </button>
                    </form>
                    <form action={removeProviderKey}>
                      <input type="hidden" name="keyId" value={k.id} />
                      <button
                        type="submit"
                        className="px-3 py-1.5 rounded-lg bg-red-50 dark:bg-red-950/40 hover:bg-red-100 dark:hover:bg-red-900/50 text-red-600 dark:text-red-300 text-xs font-semibold cursor-pointer"
                      >
                        মুছুন
                      </button>
                    </form>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Supported Providers Reference */}
      <div>
        <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-neutral-400 mb-3">
          স্বয়ংক্রিয়ভাবে শনাক্তযোগ্য AI প্রোভাইডারসমূহ
        </h2>
        <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
          {PROVIDER_REGISTRY.map((p) => (
            <a
              key={p.id}
              href={p.docsUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="rounded-2xl border border-slate-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-3.5 hover:border-blue-400 dark:hover:border-blue-600 transition group flex flex-col gap-1.5"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-lg">{p.logo}</span>
                <span className="text-[10px] font-bold text-blue-600 dark:text-blue-400 group-hover:underline">
                  Key আনুন ↗
                </span>
              </div>
              <p className="text-xs font-bold text-slate-900 dark:text-neutral-100 truncate">
                {p.name}
              </p>
              <p className="text-[10px] text-slate-400 dark:text-neutral-500 font-mono truncate">
                {p.keyPlaceholder}
              </p>
            </a>
          ))}
        </div>
      </div>
    </div>
  );
}
