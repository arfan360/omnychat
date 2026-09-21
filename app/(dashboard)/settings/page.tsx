import { getSession } from "@/lib/auth/session";
import { db } from "@/db";
import { aiProviderKeys } from "@/db/schema.ai";
import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { encryptSecret } from "@/lib/security/encryption";
import { getActiveWorkspaceContext } from "@/lib/auth/tenant";
import { PROVIDER_REGISTRY } from "@/lib/ai/provider";
import { SmartKeyForm } from "./SmartKeyForm";

async function saveProviderKey(formData: FormData) {
  "use server";
  const session = await getSession();
  if (!session) return;

  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return;

  const workspaceId = context.activeWorkspace.id;

  const provider = String(formData.get("provider"));
  const model = String(formData.get("model") ?? "");
  const apiKey = String(formData.get("apiKey") ?? "").trim();
  if (!apiKey || !provider) return;

  const { ciphertext, iv, tag } = encryptSecret(apiKey);
  // store selected model in the label field as "provider:model"
  const label = model ? `${provider}:${model}` : provider;

  await db.delete(aiProviderKeys).where(eq(aiProviderKeys.workspaceId, workspaceId));
  await db.insert(aiProviderKeys).values({
    workspaceId,
    provider,
    label,
    encryptedKey: ciphertext,
    keyIv: iv,
    keyTag: tag,
  });

  revalidatePath("/settings");
}

async function removeProviderKey(formData: FormData) {
  "use server";
  const session = await getSession();
  if (!session) return;
  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return;
  await db.delete(aiProviderKeys).where(eq(aiProviderKeys.workspaceId, context.activeWorkspace.id));
  revalidatePath("/settings");
}

export default async function SettingsPage() {
  const session = await getSession();
  if (!session) return null;

  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return null;

  const workspaceId = context.activeWorkspace.id;

  const [existingKey] = await db
    .select({ provider: aiProviderKeys.provider, label: aiProviderKeys.label })
    .from(aiProviderKeys)
    .where(eq(aiProviderKeys.workspaceId, workspaceId))
    .limit(1);

  const activeProvider = existingKey
    ? PROVIDER_REGISTRY.find((p) => p.id === existingKey.provider)
    : null;
  const activeModel = existingKey?.label?.includes(":")
    ? existingKey.label.split(":")[1]
    : activeProvider?.defaultModel;

  return (
    <div className="p-4 md:p-8 max-w-2xl space-y-8">
      <div>
        <h1 className="text-xl md:text-2xl font-bold text-neutral-900 dark:text-neutral-100 mb-1">
          ⚙️ Settings — AI Provider
        </h1>
        <p className="text-sm text-neutral-500 dark:text-neutral-400">
          যেকোনো AI API key পেস্ট করুন — সিস্টেম স্বয়ংক্রিয়ভাবে বুঝে নেবে এটা কোন প্রোভাইডারের।
        </p>
      </div>

      {/* Active Key Status */}
      {activeProvider && (
        <div className="rounded-2xl border border-emerald-200 dark:border-emerald-800/50 bg-gradient-to-br from-emerald-50 to-white dark:from-emerald-950/30 dark:to-neutral-900 p-5">
          <div className="flex items-start justify-between gap-4">
            <div className="flex items-center gap-3">
              <span className="text-3xl">{activeProvider.logo}</span>
              <div>
                <p className="text-sm font-bold text-emerald-800 dark:text-emerald-300 flex items-center gap-2">
                  <span>✅</span> সক্রিয় AI Key
                </p>
                <p className="text-xs text-neutral-600 dark:text-neutral-400 mt-0.5">
                  <strong>{activeProvider.name}</strong>
                  {activeModel && (
                    <span className="ml-2 px-2 py-0.5 rounded-full text-[10px] bg-emerald-100 dark:bg-emerald-900/50 text-emerald-700 dark:text-emerald-300 font-mono">
                      {activeModel}
                    </span>
                  )}
                </p>
              </div>
            </div>
            <form action={removeProviderKey}>
              <button
                type="submit"
                className="text-xs text-red-500 hover:text-red-700 dark:hover:text-red-400 underline transition"
              >
                Remove
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Smart Key Form (Client Component) */}
      <SmartKeyForm
        saveProviderKey={saveProviderKey}
        providerRegistry={PROVIDER_REGISTRY}
        hasExistingKey={!!existingKey}
      />

      {/* Provider Reference Cards */}
      <div>
        <h2 className="text-sm font-bold uppercase tracking-wider text-neutral-500 dark:text-neutral-500 mb-4">
          সমর্থিত AI প্রোভাইডারসমূহ
        </h2>
        <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
          {PROVIDER_REGISTRY.map((p) => (
            <a
              key={p.id}
              href={p.docsUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-3 hover:border-neutral-300 dark:hover:border-neutral-700 hover:shadow-sm transition group"
            >
              <span className="text-xl">{p.logo}</span>
              <p className="text-xs font-semibold text-neutral-800 dark:text-neutral-200 mt-1.5 group-hover:text-blue-600 dark:group-hover:text-blue-400 transition">
                {p.name}
              </p>
              <p className="text-[10px] text-neutral-400 dark:text-neutral-500 mt-0.5 font-mono">
                {p.keyPlaceholder}
              </p>
              <p className="text-[10px] text-blue-500 dark:text-blue-400 mt-1 opacity-0 group-hover:opacity-100 transition">
                API Key নিন →
              </p>
            </a>
          ))}
        </div>
      </div>
    </div>
  );
}


