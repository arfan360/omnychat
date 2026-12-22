import { and, count, desc, eq, gte, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  platformBillingConfig,
  usageLedger,
  workspaceWallets,
} from "@/db/schema.growth";
import { notifications } from "@/db/schema.v4";
import { workspaces } from "@/db/schema.core";

export type BillingMode = "payg" | "hybrid" | "subscription";
export type MeteringOverride = "inherit" | "on" | "off";

export interface PlatformBillingConfigDTO {
  meteringEnabled: boolean;
  billingMode: BillingMode;
  zeroTokenRateBdt: string;
  fastRateBdt: string;
  balancedRateBdt: string;
  powerRateBdt: string;
  voiceCallRatePerMinBdt: string;
  freeStarterCreditBdt: string;
  chargeWhenOwnKey: boolean;
  blockWhenZero: boolean;
  manualBkashNumber: string;
  manualNagadNumber: string;
  manualRocketNumber: string;
  manualBankInfo: string;
  manualPaymentNote: string;
  tokenSystemEnabled: boolean;
  tokensPerMessage: number;
  starterTokens: number;
  tokensPerBdt: number;
  updatedByEmail: string | null;
  updatedAt: string | null;
}

export const DEFAULT_BILLING_CONFIG: PlatformBillingConfigDTO = {
  meteringEnabled: false,
  billingMode: "hybrid",
  zeroTokenRateBdt: "0.0000",
  fastRateBdt: "0.0500",
  balancedRateBdt: "0.1000",
  powerRateBdt: "0.2000",
  voiceCallRatePerMinBdt: "1.0000",
  freeStarterCreditBdt: "20.00",
  chargeWhenOwnKey: false,
  blockWhenZero: false,
  manualBkashNumber: "",
  manualNagadNumber: "",
  manualRocketNumber: "",
  manualBankInfo: "",
  manualPaymentNote: "",
  tokenSystemEnabled: false,
  tokensPerMessage: 1,
  starterTokens: 1000,
  tokensPerBdt: 10,
  updatedByEmail: null,
  updatedAt: null,
};

function isMissingTableError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  const code = (err as { code?: string; cause?: { code?: string } })?.code ||
    (err as { cause?: { code?: string } })?.cause?.code;
  return (
    code === "42P01" ||
    /relation "?(platform_billing_config|workspace_wallets|usage_ledger)"? does not exist/i.test(msg)
  );
}

function toConfigDTO(row: typeof platformBillingConfig.$inferSelect): PlatformBillingConfigDTO {
  return {
    meteringEnabled: row.meteringEnabled,
    billingMode: (row.billingMode as BillingMode) || "hybrid",
    zeroTokenRateBdt: String(row.zeroTokenRateBdt),
    fastRateBdt: String(row.fastRateBdt),
    balancedRateBdt: String(row.balancedRateBdt),
    powerRateBdt: String(row.powerRateBdt),
    voiceCallRatePerMinBdt: String(row.voiceCallRatePerMinBdt),
    freeStarterCreditBdt: String(row.freeStarterCreditBdt),
    chargeWhenOwnKey: row.chargeWhenOwnKey,
    blockWhenZero: row.blockWhenZero,
    manualBkashNumber: row.manualBkashNumber ?? "",
    manualNagadNumber: row.manualNagadNumber ?? "",
    manualRocketNumber: row.manualRocketNumber ?? "",
    manualBankInfo: row.manualBankInfo ?? "",
    manualPaymentNote: row.manualPaymentNote ?? "",
    tokenSystemEnabled: Boolean(row.tokenSystemEnabled),
    tokensPerMessage: Math.max(1, Number(row.tokensPerMessage) || 1),
    starterTokens: Math.max(0, Number(row.starterTokens) || 0),
    tokensPerBdt: Math.max(1, Number(row.tokensPerBdt) || 10),
    updatedByEmail: row.updatedByEmail ?? null,
    updatedAt: row.updatedAt ? row.updatedAt.toISOString() : null,
  };
}

/** Loads the single global billing/metering config row (auto-creating defaults if absent). */
export async function getPlatformBillingConfig(): Promise<{
  config: PlatformBillingConfigDTO;
  schemaReady: boolean;
}> {
  try {
    const [existing] = await db
      .select()
      .from(platformBillingConfig)
      .where(eq(platformBillingConfig.id, "default"))
      .limit(1);
    if (existing) {
      return { config: toConfigDTO(existing), schemaReady: true };
    }
    const [created] = await db
      .insert(platformBillingConfig)
      .values({ id: "default" })
      .onConflictDoNothing()
      .returning();
    if (created) {
      return { config: toConfigDTO(created), schemaReady: true };
    }
    const [refetched] = await db
      .select()
      .from(platformBillingConfig)
      .where(eq(platformBillingConfig.id, "default"))
      .limit(1);
    return { config: refetched ? toConfigDTO(refetched) : DEFAULT_BILLING_CONFIG, schemaReady: true };
  } catch (err) {
    if (isMissingTableError(err)) {
      return { config: DEFAULT_BILLING_CONFIG, schemaReady: false };
    }
    throw err;
  }
}

export async function updatePlatformBillingConfig(
  patch: Partial<{
    meteringEnabled: boolean;
    billingMode: BillingMode;
    zeroTokenRateBdt: number;
    fastRateBdt: number;
    balancedRateBdt: number;
    powerRateBdt: number;
    voiceCallRatePerMinBdt: number;
    freeStarterCreditBdt: number;
    chargeWhenOwnKey: boolean;
    blockWhenZero: boolean;
    manualBkashNumber: string;
    manualNagadNumber: string;
    manualRocketNumber: string;
    manualBankInfo: string;
    manualPaymentNote: string;
    tokenSystemEnabled: boolean;
    tokensPerMessage: number;
    starterTokens: number;
    tokensPerBdt: number;
  }>,
  adminEmail: string
): Promise<PlatformBillingConfigDTO> {
  await getPlatformBillingConfig();

  const updateValues: Partial<typeof platformBillingConfig.$inferInsert> = {
    updatedByEmail: adminEmail,
    updatedAt: new Date(),
  };
  if (typeof patch.meteringEnabled === "boolean") updateValues.meteringEnabled = patch.meteringEnabled;
  if (patch.billingMode) updateValues.billingMode = patch.billingMode;
  if (typeof patch.zeroTokenRateBdt === "number") updateValues.zeroTokenRateBdt = patch.zeroTokenRateBdt.toFixed(4);
  if (typeof patch.fastRateBdt === "number") updateValues.fastRateBdt = patch.fastRateBdt.toFixed(4);
  if (typeof patch.balancedRateBdt === "number") updateValues.balancedRateBdt = patch.balancedRateBdt.toFixed(4);
  if (typeof patch.powerRateBdt === "number") updateValues.powerRateBdt = patch.powerRateBdt.toFixed(4);
  if (typeof patch.voiceCallRatePerMinBdt === "number") updateValues.voiceCallRatePerMinBdt = patch.voiceCallRatePerMinBdt.toFixed(4);
  if (typeof patch.freeStarterCreditBdt === "number") updateValues.freeStarterCreditBdt = patch.freeStarterCreditBdt.toFixed(2);
  if (typeof patch.chargeWhenOwnKey === "boolean") updateValues.chargeWhenOwnKey = patch.chargeWhenOwnKey;
  if (typeof patch.blockWhenZero === "boolean") updateValues.blockWhenZero = patch.blockWhenZero;
  if (typeof patch.manualBkashNumber === "string") updateValues.manualBkashNumber = patch.manualBkashNumber.trim();
  if (typeof patch.manualNagadNumber === "string") updateValues.manualNagadNumber = patch.manualNagadNumber.trim();
  if (typeof patch.manualRocketNumber === "string") updateValues.manualRocketNumber = patch.manualRocketNumber.trim();
  if (typeof patch.manualBankInfo === "string") updateValues.manualBankInfo = patch.manualBankInfo.trim();
  if (typeof patch.manualPaymentNote === "string") updateValues.manualPaymentNote = patch.manualPaymentNote.trim();
  if (typeof patch.tokenSystemEnabled === "boolean") updateValues.tokenSystemEnabled = patch.tokenSystemEnabled;
  if (typeof patch.tokensPerMessage === "number") updateValues.tokensPerMessage = Math.max(1, Math.round(patch.tokensPerMessage));
  if (typeof patch.starterTokens === "number") updateValues.starterTokens = Math.max(0, Math.round(patch.starterTokens));
  if (typeof patch.tokensPerBdt === "number") updateValues.tokensPerBdt = Math.max(1, Math.round(patch.tokensPerBdt));

  const [updated] = await db
    .update(platformBillingConfig)
    .set(updateValues)
    .where(eq(platformBillingConfig.id, "default"))
    .returning();

  return toConfigDTO(updated);
}

/** Ensures a wallet exists for the workspace, granting the configured free starter credit once. */
export async function ensureWorkspaceWallet(workspaceId: string, config?: PlatformBillingConfigDTO) {
  const [existing] = await db
    .select()
    .from(workspaceWallets)
    .where(eq(workspaceWallets.workspaceId, workspaceId))
    .limit(1);
  if (existing) return existing;

  const cfg = config ?? (await getPlatformBillingConfig()).config;
  const starter = Math.max(0, Number(cfg.freeStarterCreditBdt) || 0);
  const starterStr = starter.toFixed(4);
  const starterTok = Math.max(0, Math.round(Number(cfg.starterTokens) || 0));

  const [created] = await db
    .insert(workspaceWallets)
    .values({
      workspaceId,
      balanceBdt: starterStr,
      totalTopupBdt: starterStr,
      totalSpentBdt: "0.0000",
      meteringOverride: "inherit",
      customRateMultiplier: "1.00",
      tokenBalance: starterTok,
      totalTokensGranted: starterTok,
      totalTokensUsed: 0,
      tokenPaused: false,
      tokenPausedReason: null,
    })
    .onConflictDoNothing()
    .returning();

  if (created) {
    if (starter > 0) {
      await db
        .insert(usageLedger)
        .values({
          workspaceId,
          entryType: "starter_credit",
          channelType: "system",
          tier: "credit",
          amountBdt: starterStr,
          balanceAfterBdt: starterStr,
          note: "ফ্রি স্টার্টার ক্রেডিট",
          idempotencyKey: `starter:${workspaceId}`,
        })
        .onConflictDoNothing();
    }
    return created;
  }

  const [refetched] = await db
    .select()
    .from(workspaceWallets)
    .where(eq(workspaceWallets.workspaceId, workspaceId))
    .limit(1);
  return refetched;
}

export function isMeteringActiveForWallet(
  config: PlatformBillingConfigDTO,
  override: string
): boolean {
  if (override === "on") return true;
  if (override === "off") return false;
  return config.meteringEnabled;
}

/**
 * Resolves a single store's independent token/coin policy.
 * Example: Rakib = ON, 2 coins/msg; Rafiq = ON, 5 coins/msg; Store C = OFF.
 */
export function resolveStoreTokenPolicy(
  config: PlatformBillingConfigDTO,
  wallet?: { tokenSystemOverride?: string | null; customTokensPerMessage?: number | null } | null
): { enabled: boolean; costPerMsg: number } {
  const override = wallet?.tokenSystemOverride || "inherit";
  const enabled =
    override === "on" ? true : override === "off" ? false : Boolean(config.tokenSystemEnabled);
  const custom = wallet?.customTokensPerMessage;
  const costPerMsg =
    typeof custom === "number" && Number.isFinite(custom) && custom >= 1
      ? Math.round(custom)
      : Math.max(1, Math.round(config.tokensPerMessage || 1));
  return { enabled, costPerMsg };
}

/**
 * Checks whether a workspace should be paused because its prepaid wallet hit 0.
 * Never blocks when metering is OFF or Super Admin has `blockWhenZero = false`.
 */
export async function shouldBlockForLowBalance(workspaceId: string, hasOwnKey: boolean): Promise<boolean> {
  try {
    const { config, schemaReady } = await getPlatformBillingConfig();
    if (!schemaReady) return false;
    if (hasOwnKey && !config.chargeWhenOwnKey) return false;

    const wallet = await ensureWorkspaceWallet(workspaceId, config);
    if (!wallet) return false;

    // 1. Per-Store Token/Coin Quota check (e.g. Rakib: 2 coins/msg, Rafiq: 5 coins/msg)
    const tokenPolicy = resolveStoreTokenPolicy(config, wallet);
    if (tokenPolicy.enabled && wallet.meteringOverride !== "off") {
      const cost = tokenPolicy.costPerMsg;
      if (wallet.tokenBalance < cost) {
        if (!wallet.tokenPaused) {
          const reason = `আপনার টোকেন/কয়েন শেষ হয়ে গেছে (বাকি ${wallet.tokenBalance}, প্রতি মেসেজে ${cost} কয়েন লাগে)। অনুগ্রহ করে রিচার্জ করুন।`;
          await db
            .update(workspaceWallets)
            .set({ tokenPaused: true, tokenPausedReason: reason, updatedAt: new Date() })
            .where(eq(workspaceWallets.workspaceId, workspaceId));
          await db.insert(notifications).values({
            workspaceId,
            type: "token_exhausted",
            title: "🛑 AI কয়েন/টোকেন শেষ — স্বয়ংক্রিয়ভাবে বন্ধ",
            body: reason,
            linkUrl: "/billing",
          }).catch(() => {});
        }
        return true;
      }
    }

    // 2. Prepaid BDT balance check (when blockWhenZero is enabled)
    if (!config.blockWhenZero) return false;
    if (!isMeteringActiveForWallet(config, wallet.meteringOverride)) return false;

    return Number(wallet.balanceBdt) <= 0;
  } catch {
    return false;
  }
}

/**
 * Atomically charges a workspace wallet for an AI reply and appends an immutable
 * ledger entry (`usage_ledger`). Zero-token replies are logged cleanly at `0.0000`
 * (or custom rate if configured) so merchants can verify their exact savings!
 */
export async function recordAiReplyCharge(params: {
  workspaceId: string;
  conversationId?: string;
  channelType: string;
  laneUsed?: string;
  routingMeta?: { provider: string; model: string; tier: "fast" | "balanced" | "power" };
  hasOwnKey?: boolean;
}): Promise<{ charged: boolean; amountBdt: number; reason?: string; balanceAfterBdt?: number }> {
  try {
    const { config, schemaReady } = await getPlatformBillingConfig();
    if (!schemaReady) return { charged: false, amountBdt: 0, reason: "schema_not_ready" };

    const wallet = await ensureWorkspaceWallet(params.workspaceId, config);
    if (!wallet) return { charged: false, amountBdt: 0, reason: "wallet_unavailable" };

    if (params.hasOwnKey && !config.chargeWhenOwnKey) {
      return { charged: false, amountBdt: 0, reason: "byok_exempt" };
    }

    const isZeroToken = Boolean(params.laneUsed && params.laneUsed.startsWith("zero_token:"));

    // 1. Per-Store Token/Coin deduction (independent per merchant!)
    const tokenPolicy = resolveStoreTokenPolicy(config, wallet);
    if (tokenPolicy.enabled && wallet.meteringOverride !== "off" && !isZeroToken) {
      const cost = tokenPolicy.costPerMsg;
      const [tokUpdated] = await db
        .update(workspaceWallets)
        .set({
          tokenBalance: sql`greatest(0, ${workspaceWallets.tokenBalance} - ${cost})`,
          totalTokensUsed: sql`${workspaceWallets.totalTokensUsed} + ${cost}`,
          tokenPaused: sql`case when (${workspaceWallets.tokenBalance} - ${cost}) < ${cost} then true else false end`,
          tokenPausedReason: sql`case when (${workspaceWallets.tokenBalance} - ${cost}) < ${cost} then ${`আপনার টোকেন/কয়েন শেষ হয়ে গেছে (প্রতি মেসেজে ${cost} কয়েন লাগে)। অনুগ্রহ করে রিচার্জ করুন।`} else null end`,
          updatedAt: new Date(),
        })
        .where(eq(workspaceWallets.workspaceId, params.workspaceId))
        .returning({
          tokenBalance: workspaceWallets.tokenBalance,
          tokenPaused: workspaceWallets.tokenPaused,
        });

      const remaining = tokUpdated?.tokenBalance ?? Math.max(0, wallet.tokenBalance - cost);
      await db.insert(usageLedger).values({
        workspaceId: params.workspaceId,
        conversationId: params.conversationId ?? null,
        entryType: "token_usage",
        channelType: params.channelType,
        tier: "token",
        provider: params.routingMeta?.provider ?? null,
        model: params.routingMeta?.model ?? null,
        amountBdt: "0.0000",
        balanceAfterBdt: String(wallet.balanceBdt),
        note: tokUpdated?.tokenPaused
          ? `AI উত্তর (-${cost} কয়েন | বাকি ${remaining} — শেষ, অটো-বন্ধ!)`
          : `AI উত্তর (-${cost} কয়েন | বাকি ${remaining})`,
      }).catch(() => {});

      if (tokUpdated?.tokenPaused && !wallet.tokenPaused) {
        await db.insert(notifications).values({
          workspaceId: params.workspaceId,
          type: "token_exhausted",
          title: "🛑 AI কয়েন/টোকেন শেষ — স্বয়ংক্রিয়ভাবে বন্ধ",
          body: `আপনার আর মাত্র ${remaining}টি কয়েন বাকি আছে (প্রতি মেসেজে ${cost} কয়েন লাগে)। AI পুনরায় চালু করতে /billing থেকে রিচার্জ অনুরোধ পাঠান।`,
          linkUrl: "/billing",
        }).catch(() => {});
      }
    }

    if (!isMeteringActiveForWallet(config, wallet.meteringOverride)) {
      return { charged: false, amountBdt: 0, reason: "metering_off" };
    }

    const tier: "zero_token" | "fast" | "balanced" | "power" = isZeroToken
      ? "zero_token"
      : params.routingMeta?.tier ?? "balanced";

    const baseRate =
      tier === "zero_token"
        ? Number(config.zeroTokenRateBdt)
        : tier === "fast"
        ? Number(config.fastRateBdt)
        : tier === "power"
        ? Number(config.powerRateBdt)
        : Number(config.balancedRateBdt);

    const multiplier = Math.max(0, Number(wallet.customRateMultiplier) || 1);
    const chargeNum = Math.max(0, Number((baseRate * multiplier).toFixed(4)));
    const chargeStr = chargeNum.toFixed(4);

    let balanceAfterStr = String(wallet.balanceBdt);
    if (chargeNum > 0) {
      const [updatedWallet] = await db
        .update(workspaceWallets)
        .set({
          balanceBdt: sql`${workspaceWallets.balanceBdt} - ${chargeStr}::numeric`,
          totalSpentBdt: sql`${workspaceWallets.totalSpentBdt} + ${chargeStr}::numeric`,
          updatedAt: new Date(),
        })
        .where(eq(workspaceWallets.workspaceId, params.workspaceId))
        .returning({ balanceBdt: workspaceWallets.balanceBdt });
      if (updatedWallet) balanceAfterStr = String(updatedWallet.balanceBdt);
    }

    const note = isZeroToken
      ? "০-টোকেন ফাস্ট-পাথ উত্তর (সাশ্রয়)"
      : tier === "fast"
      ? "সহজ/দ্রুত AI উত্তর"
      : tier === "power"
      ? "শক্তিশালী AI উত্তর (ছবি/অর্ডার)"
      : "সাধারণ AI উত্তর";

    await db.insert(usageLedger).values({
      workspaceId: params.workspaceId,
      conversationId: params.conversationId ?? null,
      entryType: isZeroToken ? "zero_token" : "ai_reply",
      channelType: params.channelType,
      tier,
      provider: params.routingMeta?.provider ?? (isZeroToken ? "cache" : null),
      model: params.routingMeta?.model ?? (isZeroToken ? params.laneUsed ?? "zero_token" : null),
      amountBdt: chargeNum > 0 ? `-${chargeStr}` : "0.0000",
      balanceAfterBdt: balanceAfterStr,
      note,
    });

    return {
      charged: chargeNum > 0,
      amountBdt: chargeNum,
      balanceAfterBdt: Number(balanceAfterStr),
    };
  } catch (err) {
    // Never break customer replies because of metering errors
    console.warn("[Metering] Failed to record reply charge:", err);
    return { charged: false, amountBdt: 0, reason: "error" };
  }
}

/** Atomically credits or adjusts a workspace wallet with idempotency protection. */
export async function adjustWorkspaceWallet(params: {
  workspaceId: string;
  amountBdt: number; // positive = top-up/credit, negative = debit
  entryType: "topup" | "admin_adjust";
  note: string;
  idempotencyKey?: string;
}): Promise<{ ok: boolean; balanceAfterBdt: number; deduplicated?: boolean }> {
  const wallet = await ensureWorkspaceWallet(params.workspaceId);
  if (!wallet) throw new Error("Wallet could not be created");

  const deltaNum = Number(params.amountBdt.toFixed(4));
  const deltaStr = deltaNum.toFixed(4);
  const absStr = Math.abs(deltaNum).toFixed(4);

  // Run inside a single transaction and claim idempotencyKey FIRST (insert ledger -> update wallet)
  // so concurrent webhooks/IPN calls can NEVER double-credit the wallet balance.
  return db.transaction(async (tx) => {
    if (params.idempotencyKey) {
      const [dup] = await tx
        .select({ balanceAfterBdt: usageLedger.balanceAfterBdt })
        .from(usageLedger)
        .where(eq(usageLedger.idempotencyKey, params.idempotencyKey))
        .limit(1);
      if (dup) {
        return { ok: true, balanceAfterBdt: Number(dup.balanceAfterBdt), deduplicated: true };
      }
    }

    const [insertedLedger] = await tx
      .insert(usageLedger)
      .values({
        workspaceId: params.workspaceId,
        entryType: params.entryType,
        channelType: "admin",
        tier: deltaNum >= 0 ? "topup" : "credit",
        amountBdt: deltaStr,
        balanceAfterBdt: String(wallet.balanceBdt),
        note: params.note,
        idempotencyKey: params.idempotencyKey ?? null,
      })
      .onConflictDoNothing()
      .returning({ id: usageLedger.id });

    if (!insertedLedger && params.idempotencyKey) {
      const [existing] = await tx
        .select({ balanceAfterBdt: usageLedger.balanceAfterBdt })
        .from(usageLedger)
        .where(eq(usageLedger.idempotencyKey, params.idempotencyKey))
        .limit(1);
      return {
        ok: true,
        balanceAfterBdt: Number(existing?.balanceAfterBdt ?? wallet.balanceBdt),
        deduplicated: true,
      };
    }

    const [updated] = await tx
      .update(workspaceWallets)
      .set({
        balanceBdt: sql`${workspaceWallets.balanceBdt} + ${deltaStr}::numeric`,
        totalTopupBdt:
          deltaNum > 0
            ? sql`${workspaceWallets.totalTopupBdt} + ${absStr}::numeric`
            : workspaceWallets.totalTopupBdt,
        totalSpentBdt:
          deltaNum < 0
            ? sql`${workspaceWallets.totalSpentBdt} + ${absStr}::numeric`
            : workspaceWallets.totalSpentBdt,
        updatedAt: new Date(),
      })
      .where(eq(workspaceWallets.workspaceId, params.workspaceId))
      .returning({ balanceBdt: workspaceWallets.balanceBdt });

    const balanceAfterStr = String(updated?.balanceBdt ?? wallet.balanceBdt);
    if (insertedLedger) {
      await tx
        .update(usageLedger)
        .set({ balanceAfterBdt: balanceAfterStr })
        .where(eq(usageLedger.id, insertedLedger.id));
    }

    return { ok: true, balanceAfterBdt: Number(balanceAfterStr) };
  });
}

/**
 * Atomically grants or deducts AI tokens and AUTO-RESUMES the workspace when
 * the resulting token balance is enough to send another message (`>= tokensPerMessage`).
 */
export async function adjustWorkspaceTokens(params: {
  workspaceId: string;
  tokensDelta: number;
  note: string;
  idempotencyKey?: string;
}): Promise<{ ok: boolean; tokenBalance: number; tokenPaused: boolean; deduplicated?: boolean }> {
  const { config } = await getPlatformBillingConfig();
  const wallet = await ensureWorkspaceWallet(params.workspaceId, config);
  if (!wallet) throw new Error("Wallet could not be created");

  const delta = Math.round(params.tokensDelta);
  const policy = resolveStoreTokenPolicy(config, wallet);
  const costPerMsg = policy.costPerMsg;

  return db.transaction(async (tx) => {
    if (params.idempotencyKey) {
      const [dup] = await tx
        .select({ id: usageLedger.id })
        .from(usageLedger)
        .where(eq(usageLedger.idempotencyKey, params.idempotencyKey))
        .limit(1);
      if (dup) {
        return {
          ok: true,
          tokenBalance: wallet.tokenBalance,
          tokenPaused: wallet.tokenPaused,
          deduplicated: true,
        };
      }
    }

    const [insertedLedger] = await tx
      .insert(usageLedger)
      .values({
        workspaceId: params.workspaceId,
        entryType: delta >= 0 ? "token_topup" : "token_adjust",
        channelType: "admin",
        tier: "token",
        amountBdt: "0.0000",
        balanceAfterBdt: String(wallet.balanceBdt),
        note: params.note,
        idempotencyKey: params.idempotencyKey ?? null,
      })
      .onConflictDoNothing()
      .returning({ id: usageLedger.id });

    if (!insertedLedger && params.idempotencyKey) {
      return {
        ok: true,
        tokenBalance: wallet.tokenBalance,
        tokenPaused: wallet.tokenPaused,
        deduplicated: true,
      };
    }

    const [updated] = await tx
      .update(workspaceWallets)
      .set({
        tokenBalance: sql`greatest(0, ${workspaceWallets.tokenBalance} + ${delta})`,
        totalTokensGranted:
          delta > 0
            ? sql`${workspaceWallets.totalTokensGranted} + ${delta}`
            : workspaceWallets.totalTokensGranted,
        tokenPaused: sql`case when greatest(0, ${workspaceWallets.tokenBalance} + ${delta}) < ${costPerMsg} and ${policy.enabled} then true else false end`,
        tokenPausedReason: sql`case when greatest(0, ${workspaceWallets.tokenBalance} + ${delta}) < ${costPerMsg} and ${policy.enabled} then ${`আপনার টোকেন/কয়েন শেষ হয়ে গেছে (প্রতি মেসেজে ${costPerMsg} কয়েন লাগে)।`} else null end`,
        updatedAt: new Date(),
      })
      .where(eq(workspaceWallets.workspaceId, params.workspaceId))
      .returning({
        tokenBalance: workspaceWallets.tokenBalance,
        tokenPaused: workspaceWallets.tokenPaused,
      });

    return {
      ok: true,
      tokenBalance: updated?.tokenBalance ?? wallet.tokenBalance,
      tokenPaused: Boolean(updated?.tokenPaused),
    };
  });
}

/** Loads complete metering summary & recent ledger rows for a single workspace. */
export async function getWorkspaceMeteringSummary(workspaceId: string) {
  const { config, schemaReady } = await getPlatformBillingConfig();
  if (!schemaReady) {
    return {
      schemaReady: false,
      config,
      effectiveEnabled: false,
      wallet: {
        balanceBdt: "0.0000",
        totalSpentBdt: "0.0000",
        totalTopupBdt: "0.0000",
        meteringOverride: "inherit" as MeteringOverride,
        customRateMultiplier: "1.00",
        tokenSystemOverride: "inherit" as MeteringOverride,
        customTokensPerMessage: null as number | null,
        effectiveTokenEnabled: false,
        effectiveTokensPerMessage: 1,
        tokenBalance: 0,
        totalTokensGranted: 0,
        totalTokensUsed: 0,
        tokenPaused: false,
        tokenPausedReason: null as string | null,
      },
      stats: {
        todayReplies: 0,
        todaySpentBdt: 0,
        zeroTokenSaved: 0,
        totalChargedReplies: 0,
      },
      ledger: [],
    };
  }

  const wallet = await ensureWorkspaceWallet(workspaceId, config);
  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);

  const [ledgerRows, todayChargeRows, zeroSavedRows, totalChargedRows] = await Promise.all([
    db
      .select({
        id: usageLedger.id,
        entryType: usageLedger.entryType,
        channelType: usageLedger.channelType,
        tier: usageLedger.tier,
        provider: usageLedger.provider,
        model: usageLedger.model,
        amountBdt: usageLedger.amountBdt,
        balanceAfterBdt: usageLedger.balanceAfterBdt,
        note: usageLedger.note,
        createdAt: usageLedger.createdAt,
      })
      .from(usageLedger)
      .where(eq(usageLedger.workspaceId, workspaceId))
      .orderBy(desc(usageLedger.createdAt))
      .limit(40),
    db
      .select({
        replies: count(),
        spent: sql<string>`coalesce(sum(case when ${usageLedger.amountBdt} < 0 then abs(${usageLedger.amountBdt}) else 0 end), 0)`,
      })
      .from(usageLedger)
      .where(
        and(
          eq(usageLedger.workspaceId, workspaceId),
          eq(usageLedger.entryType, "ai_reply"),
          gte(usageLedger.createdAt, startOfToday)
        )
      ),
    db
      .select({ v: count() })
      .from(usageLedger)
      .where(and(eq(usageLedger.workspaceId, workspaceId), eq(usageLedger.entryType, "zero_token"))),
    db
      .select({ v: count() })
      .from(usageLedger)
      .where(and(eq(usageLedger.workspaceId, workspaceId), eq(usageLedger.entryType, "ai_reply"))),
  ]);

  const override = (wallet?.meteringOverride as MeteringOverride) || "inherit";
  const tokenPolicy = resolveStoreTokenPolicy(config, wallet);

  return {
    schemaReady: true,
    config,
    effectiveEnabled: isMeteringActiveForWallet(config, override),
    wallet: {
      balanceBdt: String(wallet?.balanceBdt ?? "0.0000"),
      totalSpentBdt: String(wallet?.totalSpentBdt ?? "0.0000"),
      totalTopupBdt: String(wallet?.totalTopupBdt ?? "0.0000"),
      meteringOverride: override,
      customRateMultiplier: String(wallet?.customRateMultiplier ?? "1.00"),
      tokenSystemOverride: ((wallet?.tokenSystemOverride as MeteringOverride) || "inherit"),
      customTokensPerMessage: wallet?.customTokensPerMessage ?? null,
      effectiveTokenEnabled: tokenPolicy.enabled,
      effectiveTokensPerMessage: tokenPolicy.costPerMsg,
      tokenBalance: wallet?.tokenBalance ?? 0,
      totalTokensGranted: wallet?.totalTokensGranted ?? 0,
      totalTokensUsed: wallet?.totalTokensUsed ?? 0,
      tokenPaused: Boolean(wallet?.tokenPaused),
      tokenPausedReason: wallet?.tokenPausedReason ?? null,
    },
    stats: {
      todayReplies: Number(todayChargeRows[0]?.replies ?? 0),
      todaySpentBdt: Number(todayChargeRows[0]?.spent ?? 0),
      zeroTokenSaved: Number(zeroSavedRows[0]?.v ?? 0),
      totalChargedReplies: Number(totalChargedRows[0]?.v ?? 0),
    },
    ledger: ledgerRows.map((r) => ({
      ...r,
      amountBdt: String(r.amountBdt),
      balanceAfterBdt: String(r.balanceAfterBdt),
      createdAt: r.createdAt.toISOString(),
    })),
  };
}

/** Loads platform-wide metering overview for Super Admin Console. */
export async function getAdminMeteringOverview() {
  const { config, schemaReady } = await getPlatformBillingConfig();
  if (!schemaReady) {
    return { schemaReady: false, config, wallets: [], recentLedger: [] };
  }

  const allWs = await db
    .select({ id: workspaces.id, name: workspaces.name, plan: workspaces.plan, status: workspaces.status })
    .from(workspaces)
    .orderBy(desc(workspaces.createdAt))
    .limit(100);

  const walletRows = await db.select().from(workspaceWallets);
  const walletMap = new Map(walletRows.map((w) => [w.workspaceId, w]));

  const wallets = allWs.map((ws) => {
    const w = walletMap.get(ws.id);
    return {
      workspaceId: ws.id,
      workspaceName: ws.name,
      plan: ws.plan,
      status: ws.status,
      balanceBdt: String(w?.balanceBdt ?? config.freeStarterCreditBdt),
      totalSpentBdt: String(w?.totalSpentBdt ?? "0.0000"),
      totalTopupBdt: String(w?.totalTopupBdt ?? config.freeStarterCreditBdt),
      meteringOverride: (w?.meteringOverride as MeteringOverride) || "inherit",
      customRateMultiplier: String(w?.customRateMultiplier ?? "1.00"),
      tokenSystemOverride: ((w?.tokenSystemOverride as MeteringOverride) || "inherit"),
      customTokensPerMessage: w?.customTokensPerMessage ?? null,
      effectiveTokenEnabled: resolveStoreTokenPolicy(config, w).enabled,
      effectiveTokensPerMessage: resolveStoreTokenPolicy(config, w).costPerMsg,
      tokenBalance: w?.tokenBalance ?? config.starterTokens,
      totalTokensGranted: w?.totalTokensGranted ?? config.starterTokens,
      totalTokensUsed: w?.totalTokensUsed ?? 0,
      tokenPaused: Boolean(w?.tokenPaused),
      tokenPausedReason: w?.tokenPausedReason ?? null,
    };
  });

  const recentLedger = await db
    .select({
      id: usageLedger.id,
      workspaceName: workspaces.name,
      entryType: usageLedger.entryType,
      channelType: usageLedger.channelType,
      tier: usageLedger.tier,
      amountBdt: usageLedger.amountBdt,
      balanceAfterBdt: usageLedger.balanceAfterBdt,
      note: usageLedger.note,
      createdAt: usageLedger.createdAt,
    })
    .from(usageLedger)
    .innerJoin(workspaces, eq(usageLedger.workspaceId, workspaces.id))
    .orderBy(desc(usageLedger.createdAt))
    .limit(25);

  return {
    schemaReady: true,
    config,
    wallets,
    recentLedger: recentLedger.map((r) => ({
      ...r,
      amountBdt: String(r.amountBdt),
      balanceAfterBdt: String(r.balanceAfterBdt),
      createdAt: r.createdAt.toISOString(),
    })),
  };
}
