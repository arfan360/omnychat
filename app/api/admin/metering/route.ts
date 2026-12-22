import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { eq } from "drizzle-orm";
import { requireSuperAdmin } from "@/lib/auth/super-admin";
import { db } from "@/db";
import { workspaces } from "@/db/schema.core";
import { workspaceWallets } from "@/db/schema.growth";
import { logSuperAdminAudit } from "@/lib/auth/platform-permissions";
import {
  adjustWorkspaceTokens,
  adjustWorkspaceWallet,
  ensureWorkspaceWallet,
  getAdminMeteringOverview,
  getPlatformBillingConfig,
  updatePlatformBillingConfig,
} from "@/lib/billing/metering";

const UpdateConfigSchema = z.object({
  meteringEnabled: z.boolean().optional(),
  billingMode: z.enum(["payg", "hybrid", "subscription"]).optional(),
  zeroTokenRateBdt: z.number().min(0).max(10).optional(),
  fastRateBdt: z.number().min(0).max(10).optional(),
  balancedRateBdt: z.number().min(0).max(10).optional(),
  powerRateBdt: z.number().min(0).max(20).optional(),
  voiceCallRatePerMinBdt: z.number().min(0).max(100).optional(),
  freeStarterCreditBdt: z.number().min(0).max(10000).optional(),
  chargeWhenOwnKey: z.boolean().optional(),
  blockWhenZero: z.boolean().optional(),
  manualBkashNumber: z.string().max(40).optional(),
  manualNagadNumber: z.string().max(40).optional(),
  manualRocketNumber: z.string().max(40).optional(),
  manualBankInfo: z.string().max(300).optional(),
  manualPaymentNote: z.string().max(400).optional(),
  tokenSystemEnabled: z.boolean().optional(),
  tokensPerMessage: z.number().int().min(1).max(1000).optional(),
  starterTokens: z.number().int().min(0).max(10_000_000).optional(),
  tokensPerBdt: z.number().int().min(1).max(100_000).optional(),
});

const WorkspaceActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("adjust_wallet"),
    workspaceId: z.string().uuid(),
    amountBdt: z.number().min(-50000).max(50000).refine((v) => v !== 0),
    note: z.string().trim().min(1).max(200).default("সুপার অ্যাডমিন ব্যালেন্স সমন্বয়"),
  }),
  z.object({
    action: z.literal("adjust_tokens"),
    workspaceId: z.string().uuid(),
    tokensDelta: z.number().int().min(-1_000_000).max(10_000_000).refine((v) => v !== 0),
    note: z.string().trim().min(1).max(200).default("সুপার অ্যাডমিন টোকেন সমন্বয়"),
  }),
  z.object({
    action: z.literal("update_override"),
    workspaceId: z.string().uuid(),
    meteringOverride: z.enum(["inherit", "on", "off"]),
    customRateMultiplier: z.number().min(0).max(10).optional(),
  }),
  z.object({
    action: z.literal("update_token_policy"),
    workspaceId: z.string().uuid(),
    tokenSystemOverride: z.enum(["inherit", "on", "off"]),
    customTokensPerMessage: z.number().int().min(1).max(1000).nullable(),
  }),
]);

export async function GET(req: NextRequest) {
  try {
    await requireSuperAdmin(req.headers.get("host"));
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "Forbidden" }, { status: 403 });
  }
  const overview = await getAdminMeteringOverview();
  return NextResponse.json(overview);
}

export async function PATCH(req: NextRequest) {
  let admin: { userId: string; email: string };
  try {
    admin = await requireSuperAdmin(req.headers.get("host"));
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "Forbidden" }, { status: 403 });
  }

  const body = await req.json().catch(() => ({}));
  const parsed = UpdateConfigSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "অবৈধ রেট বা সেটিংস মান।" }, { status: 400 });
  }

  const updated = await updatePlatformBillingConfig(parsed.data, admin.email);

  await logSuperAdminAudit({
    actorEmail: admin.email,
    action: "metering.config_updated",
    summary: `মিটারিং ${updated.meteringEnabled ? "চালু" : "বন্ধ"} | রেট: ০-টোকেন ৳${Number(updated.zeroTokenRateBdt).toFixed(2)}, দ্রুত ৳${Number(updated.fastRateBdt).toFixed(2)}, সাধারণ ৳${Number(updated.balancedRateBdt).toFixed(2)}, শক্তিশালী ৳${Number(updated.powerRateBdt).toFixed(2)}`,
    meta: parsed.data,
  });

  return NextResponse.json({ ok: true, config: updated });
}

export async function POST(req: NextRequest) {
  let admin: { userId: string; email: string };
  try {
    admin = await requireSuperAdmin(req.headers.get("host"));
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "Forbidden" }, { status: 403 });
  }

  const body = await req.json().catch(() => ({}));
  const parsed = WorkspaceActionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "অবৈধ অনুরোধ।" }, { status: 400 });
  }

  const [ws] = await db
    .select({ id: workspaces.id, name: workspaces.name })
    .from(workspaces)
    .where(eq(workspaces.id, parsed.data.workspaceId))
    .limit(1);
  if (!ws) return NextResponse.json({ error: "Workspace not found" }, { status: 404 });

  if (parsed.data.action === "adjust_wallet") {
    const res = await adjustWorkspaceWallet({
      workspaceId: ws.id,
      amountBdt: parsed.data.amountBdt,
      entryType: parsed.data.amountBdt > 0 ? "topup" : "admin_adjust",
      note: parsed.data.note,
    });
    await logSuperAdminAudit({
      actorEmail: admin.email,
      action: "metering.wallet_adjusted",
      targetWorkspaceId: ws.id,
      targetWorkspaceName: ws.name,
      summary: `${ws.name} ওয়ালেট ${parsed.data.amountBdt > 0 ? "+" : ""}৳${parsed.data.amountBdt.toFixed(2)} (${parsed.data.note}) → ব্যালেন্স ৳${res.balanceAfterBdt.toFixed(2)}`,
      meta: { amountBdt: parsed.data.amountBdt, balanceAfterBdt: res.balanceAfterBdt },
    });
    return NextResponse.json({ ok: true, balanceAfterBdt: res.balanceAfterBdt });
  }

  if (parsed.data.action === "adjust_tokens") {
    const res = await adjustWorkspaceTokens({
      workspaceId: ws.id,
      tokensDelta: parsed.data.tokensDelta,
      note: `${parsed.data.note} (${parsed.data.tokensDelta > 0 ? "+" : ""}${parsed.data.tokensDelta} টোকেন)`,
    });
    await logSuperAdminAudit({
      actorEmail: admin.email,
      action: "metering.tokens_adjusted",
      targetWorkspaceId: ws.id,
      targetWorkspaceName: ws.name,
      summary: `${ws.name} টোকেন ${parsed.data.tokensDelta > 0 ? "+" : ""}${parsed.data.tokensDelta} → বাকি ${res.tokenBalance} (${res.tokenPaused ? "অটো-বন্ধ" : "চালু"})`,
      meta: { tokensDelta: parsed.data.tokensDelta, tokenBalance: res.tokenBalance, tokenPaused: res.tokenPaused },
    });
    return NextResponse.json({ ok: true, tokenBalance: res.tokenBalance, tokenPaused: res.tokenPaused });
  }

  if (parsed.data.action === "update_token_policy") {
    const { config } = await getPlatformBillingConfig();
    const wallet = await ensureWorkspaceWallet(ws.id, config);
    const nextOverride = parsed.data.tokenSystemOverride;
    const nextCost = parsed.data.customTokensPerMessage;
    const effectiveEnabled =
      nextOverride === "on" ? true : nextOverride === "off" ? false : config.tokenSystemEnabled;
    const effectiveCost = nextCost ?? Math.max(1, config.tokensPerMessage);
    const shouldPause = effectiveEnabled && (wallet?.tokenBalance ?? 0) < effectiveCost;

    await db
      .update(workspaceWallets)
      .set({
        tokenSystemOverride: nextOverride,
        customTokensPerMessage: nextCost,
        tokenPaused: shouldPause,
        tokenPausedReason: shouldPause
          ? `আপনার টোকেন/কয়েন শেষ হয়ে গেছে (প্রতি মেসেজে ${effectiveCost} কয়েন লাগে)।`
          : null,
        updatedAt: new Date(),
      })
      .where(eq(workspaceWallets.workspaceId, ws.id));

    await logSuperAdminAudit({
      actorEmail: admin.email,
      action: "metering.token_policy_updated",
      targetWorkspaceId: ws.id,
      targetWorkspaceName: ws.name,
      summary: `${ws.name} আলাদা টোকেন পলিসি: ${nextOverride} | প্রতি মেসেজে ${nextCost ?? "গ্লোবাল"} কয়েন`,
    });

    return NextResponse.json({ ok: true, effectiveEnabled, effectiveCost, tokenPaused: shouldPause });
  }

  await ensureWorkspaceWallet(ws.id);
  const patch: Partial<typeof workspaceWallets.$inferInsert> = {
    meteringOverride: parsed.data.meteringOverride,
    updatedAt: new Date(),
  };
  if (typeof parsed.data.customRateMultiplier === "number") {
    patch.customRateMultiplier = parsed.data.customRateMultiplier.toFixed(2);
  }
  await db
    .update(workspaceWallets)
    .set(patch)
    .where(eq(workspaceWallets.workspaceId, ws.id));

  await logSuperAdminAudit({
    actorEmail: admin.email,
    action: "metering.workspace_override",
    targetWorkspaceId: ws.id,
    targetWorkspaceName: ws.name,
    summary: `${ws.name} মিটারিং ওভাররাইড: ${parsed.data.meteringOverride}${typeof parsed.data.customRateMultiplier === "number" ? ` (×${parsed.data.customRateMultiplier})` : ""}`,
  });

  return NextResponse.json({ ok: true });
}
