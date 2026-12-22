import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSession } from "@/lib/auth/session";
import { getActiveWorkspaceContext, requireWorkspaceRole } from "@/lib/auth/tenant";
import {
  getLowStockProducts,
  getRiskRuleConfig,
  saveRiskRuleConfig,
} from "@/lib/ecommerce/risk-rules";
import { getMetaCapiSummary, saveMetaCapiConfig } from "@/lib/meta/capi";

export const runtime = "nodejs";

const SaveSchema = z.discriminatedUnion("section", [
  z.object({
    section: z.literal("risk"),
    partialCodEnabled: z.boolean(),
    advanceAmountBdt: z.number().min(20).max(5000),
    advancePaymentNumber: z.string().max(40).default(""),
    advanceMethodLabel: z.string().max(40).default("bKash / Nagad"),
    autoVoiceConfirmMediumRisk: z.boolean(),
    autoReviewOnDelivery: z.boolean(),
    autoReviewRequireApproval: z.boolean().optional(),
    autoCourierNotifyInTransit: z.boolean().optional(),
    lowStockThreshold: z.number().int().min(1).max(100),
  }),
  z.object({
    section: z.literal("capi"),
    pixelId: z.string().min(4).max(60),
    accessToken: z.string().max(4000).optional(),
    testEventCode: z.string().max(80).optional(),
    enabled: z.boolean(),
  }),
]);

export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace found" }, { status: 404 });

  const wsId = context.activeWorkspace.id;
  await requireWorkspaceRole(session.userId, wsId, ["owner", "admin", "agent"]);
  try {
    const [riskConfig, capi, lowStock] = await Promise.all([
      getRiskRuleConfig(wsId),
      getMetaCapiSummary(wsId),
      getLowStockProducts(wsId),
    ]);
    return NextResponse.json({ riskConfig, capi, lowStock });
  } catch (err) {
    return NextResponse.json(
      { error: "load_failed", message: err instanceof Error ? err.message : "লোড করা যায়নি।" },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace found" }, { status: 404 });
  if (!["owner", "admin"].includes(context.activeWorkspace.role)) {
    return NextResponse.json(
      { error: "Forbidden", message: "শুধুমাত্র মালিক বা অ্যাডমিন সেটিংস বদলাতে পারবেন।" },
      { status: 403 }
    );
  }

  const body = await req.json().catch(() => ({}));
  const parsed = SaveSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "invalid_payload", message: "সঠিক তথ্য দিয়ে আবার চেষ্টা করুন।" },
      { status: 400 }
    );
  }

  const wsId = context.activeWorkspace.id;
  await requireWorkspaceRole(session.userId, wsId, ["owner", "admin", "agent"]);
  try {
    const payload = parsed.data;
    if (payload.section === "risk") {
      const saved = await saveRiskRuleConfig(wsId, {
        partialCodEnabled: payload.partialCodEnabled,
        advanceAmountBdt: payload.advanceAmountBdt,
        advancePaymentNumber: payload.advancePaymentNumber,
        advanceMethodLabel: payload.advanceMethodLabel,
        autoVoiceConfirmMediumRisk: payload.autoVoiceConfirmMediumRisk,
        autoReviewOnDelivery: payload.autoReviewOnDelivery,
        ...(typeof payload.autoReviewRequireApproval === "boolean"
          ? { autoReviewRequireApproval: payload.autoReviewRequireApproval }
          : {}),
        ...(typeof payload.autoCourierNotifyInTransit === "boolean"
          ? { autoCourierNotifyInTransit: payload.autoCourierNotifyInTransit }
          : {}),
        lowStockThreshold: payload.lowStockThreshold,
      });
      return NextResponse.json({ ok: true, riskConfig: saved });
    }

    await saveMetaCapiConfig(wsId, {
      pixelId: payload.pixelId,
      accessToken: payload.accessToken,
      testEventCode: payload.testEventCode,
      enabled: payload.enabled,
    });
    const capi = await getMetaCapiSummary(wsId);
    return NextResponse.json({ ok: true, capi });
  } catch (err) {
    return NextResponse.json(
      { error: "save_failed", message: err instanceof Error ? err.message : "সেভ করা যায়নি।" },
      { status: 500 }
    );
  }
}
