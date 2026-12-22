import { and, eq } from "drizzle-orm";
import { connectedApps } from "@/db/schema.connected-apps";
import { orders, products } from "@/db/schema.ecommerce";
import { withTenantContext } from "@/lib/db/rls-context";
import { decryptSecret, encryptSecret } from "@/lib/security/encryption";

export interface RiskRuleConfig {
  partialCodEnabled: boolean;
  advanceAmountBdt: number;
  advancePaymentNumber: string; // e.g. bKash/Nagad merchant/personal number
  advanceMethodLabel: string; // e.g. "bKash / Nagad"
  highRiskThreshold: number; // default 60
  mediumRiskThreshold: number; // default 30
  autoVoiceConfirmMediumRisk: boolean;
  autoReviewOnDelivery: boolean;
  autoReviewRequireApproval: boolean;
  autoCourierNotifyInTransit: boolean;
  lowStockThreshold: number; // default 5
}

export const DEFAULT_RISK_CONFIG: RiskRuleConfig = {
  partialCodEnabled: true,
  advanceAmountBdt: 120,
  advancePaymentNumber: "",
  advanceMethodLabel: "bKash / Nagad",
  highRiskThreshold: 60,
  mediumRiskThreshold: 30,
  autoVoiceConfirmMediumRisk: false,
  autoReviewOnDelivery: true,
  autoReviewRequireApproval: true,
  autoCourierNotifyInTransit: true,
  lowStockThreshold: 5,
};

export async function getRiskRuleConfig(workspaceId: string): Promise<RiskRuleConfig> {
  const [row] = await withTenantContext(workspaceId, (tx) =>
    tx
      .select({
        encryptedCredentials: connectedApps.encryptedCredentials,
        credentialsIv: connectedApps.credentialsIv,
        credentialsTag: connectedApps.credentialsTag,
      })
      .from(connectedApps)
      .where(and(eq(connectedApps.workspaceId, workspaceId), eq(connectedApps.appType, "growth_rules")))
      .limit(1)
  );

  if (!row?.encryptedCredentials || !row.credentialsIv || !row.credentialsTag) {
    return DEFAULT_RISK_CONFIG;
  }

  try {
    const raw = decryptSecret({
      ciphertext: row.encryptedCredentials,
      iv: row.credentialsIv,
      tag: row.credentialsTag,
    });
    const parsed = JSON.parse(raw) as Partial<RiskRuleConfig>;
    return { ...DEFAULT_RISK_CONFIG, ...parsed };
  } catch {
    return DEFAULT_RISK_CONFIG;
  }
}

export async function saveRiskRuleConfig(
  workspaceId: string,
  config: Partial<RiskRuleConfig>
): Promise<RiskRuleConfig> {
  const current = await getRiskRuleConfig(workspaceId);
  const merged: RiskRuleConfig = {
    ...current,
    ...config,
    advanceAmountBdt: Math.max(20, Math.min(5000, Number(config.advanceAmountBdt ?? current.advanceAmountBdt))),
    highRiskThreshold: Math.max(30, Math.min(95, Number(config.highRiskThreshold ?? current.highRiskThreshold))),
    mediumRiskThreshold: Math.max(10, Math.min(80, Number(config.mediumRiskThreshold ?? current.mediumRiskThreshold))),
    lowStockThreshold: Math.max(1, Math.min(100, Number(config.lowStockThreshold ?? current.lowStockThreshold))),
  };
  const enc = encryptSecret(JSON.stringify(merged));

  await withTenantContext(workspaceId, async (tx) => {
    const [existing] = await tx
      .select({ id: connectedApps.id })
      .from(connectedApps)
      .where(and(eq(connectedApps.workspaceId, workspaceId), eq(connectedApps.appType, "growth_rules")))
      .limit(1);

    if (existing) {
      await tx
        .update(connectedApps)
        .set({
          encryptedCredentials: enc.ciphertext,
          credentialsIv: enc.iv,
          credentialsTag: enc.tag,
          status: "connected",
          lastSyncedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(and(eq(connectedApps.workspaceId, workspaceId), eq(connectedApps.id, existing.id)));
    } else {
      await tx.insert(connectedApps).values({
        workspaceId,
        appType: "growth_rules",
        displayName: "Growth & Risk Rules",
        authType: "api_key",
        encryptedCredentials: enc.ciphertext,
        credentialsIv: enc.iv,
        credentialsTag: enc.tag,
        status: "connected",
        lastSyncedAt: new Date(),
      });
    }
  });

  return merged;
}

export interface RiskDecision {
  phone: string;
  totalOrders: number;
  delivered: number;
  returned: number;
  cancelled: number;
  riskScore: number;
  riskLevel: "low" | "medium" | "high" | "new";
  decision: "auto_approve" | "voice_confirm" | "partial_cod";
  advanceRequiredBdt: number;
  customerMessageBn: string;
}

export async function evaluateOrderRisk(
  workspaceId: string,
  phone: string
): Promise<RiskDecision> {
  const cfg = await getRiskRuleConfig(workspaceId);
  const rows = await withTenantContext(workspaceId, (tx) =>
    tx
      .select({ status: orders.status })
      .from(orders)
      .where(and(eq(orders.workspaceId, workspaceId), eq(orders.customerPhone, phone.trim())))
  );

  const totalOrders = rows.length;
  const delivered = rows.filter((r) => r.status === "delivered").length;
  const cancelled = rows.filter((r) => r.status === "cancelled").length;
  const returned = rows.filter((r) => r.status === "returned").length;

  let riskScore = 20;
  let riskLevel: RiskDecision["riskLevel"] = "new";
  if (totalOrders > 0) {
    const badRate = (cancelled + returned) / totalOrders;
    const successRate = delivered / totalOrders;
    riskScore = Math.min(100, Math.max(5, Math.round(badRate * 100 + (1 - successRate) * 20)));
    riskLevel =
      riskScore >= cfg.highRiskThreshold
        ? "high"
        : riskScore >= cfg.mediumRiskThreshold
        ? "medium"
        : "low";
  }

  let decision: RiskDecision["decision"] = "auto_approve";
  let advanceRequiredBdt = 0;
  let customerMessageBn = "অর্ডারটি নিরাপদ — সরাসরি কুরিয়ারে বুক করতে পারেন।";

  if (riskLevel === "high" && cfg.partialCodEnabled) {
    decision = "partial_cod";
    advanceRequiredBdt = cfg.advanceAmountBdt;
    const payNum = cfg.advancePaymentNumber ? ` (${cfg.advancePaymentNumber})` : "";
    customerMessageBn = `অর্ডারটি কনফার্ম করতে অনুগ্রহ করে ডেলিভারি চার্জ ৳${cfg.advanceAmountBdt} ${cfg.advanceMethodLabel}${payNum}-এ পাঠিয়ে TrxID দিন।`;
  } else if (riskLevel === "medium" && cfg.autoVoiceConfirmMediumRisk) {
    decision = "voice_confirm";
    customerMessageBn = "পার্সেল পাঠানোর আগে AI ভয়েস কল বা মেসেজে কনফার্ম করে নিন।";
  }

  return {
    phone,
    totalOrders,
    delivered,
    returned,
    cancelled,
    riskScore,
    riskLevel,
    decision,
    advanceRequiredBdt,
    customerMessageBn,
  };
}

export async function getLowStockProducts(workspaceId: string) {
  const cfg = await getRiskRuleConfig(workspaceId);
  const rows = await withTenantContext(workspaceId, (tx) =>
    tx
      .select({
        id: products.id,
        name: products.name,
        slug: products.slug,
        stockQuantity: products.stockQuantity,
        price: products.price,
      })
      .from(products)
      .where(and(eq(products.workspaceId, workspaceId), eq(products.isActive, true)))
  );
  return {
    threshold: cfg.lowStockThreshold,
    items: rows.filter((p) => p.stockQuantity <= cfg.lowStockThreshold),
  };
}
