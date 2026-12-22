import crypto from "node:crypto";
import { and, eq } from "drizzle-orm";
import { connectedApps } from "@/db/schema.connected-apps";
import { aiActivityLog } from "@/db/schema.channels";
import { withTenantContext } from "@/lib/db/rls-context";
import { decryptSecret, encryptSecret } from "@/lib/security/encryption";

export interface MetaCapiConfig {
  pixelId: string;
  accessToken: string;
  testEventCode?: string;
  enabled: boolean;
}

function sha256(val: string): string {
  return crypto.createHash("sha256").update(val.trim().toLowerCase()).digest("hex");
}

function normalizePhoneForMeta(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  if (digits.startsWith("01") && digits.length === 11) return `88${digits}`;
  return digits;
}

export async function getMetaCapiSummary(workspaceId: string): Promise<{
  configured: boolean;
  enabled: boolean;
  pixelId: string;
  testEventCode: string;
  lastError: string | null;
}> {
  const [row] = await withTenantContext(workspaceId, (tx) =>
    tx
      .select({
        encryptedCredentials: connectedApps.encryptedCredentials,
        credentialsIv: connectedApps.credentialsIv,
        credentialsTag: connectedApps.credentialsTag,
        lastError: connectedApps.lastError,
      })
      .from(connectedApps)
      .where(and(eq(connectedApps.workspaceId, workspaceId), eq(connectedApps.appType, "meta_capi")))
      .limit(1)
  );
  if (!row?.encryptedCredentials || !row.credentialsIv || !row.credentialsTag) {
    return { configured: false, enabled: false, pixelId: "", testEventCode: "", lastError: null };
  }
  try {
    const cfg = JSON.parse(
      decryptSecret({
        ciphertext: row.encryptedCredentials,
        iv: row.credentialsIv,
        tag: row.credentialsTag,
      })
    ) as MetaCapiConfig;
    return {
      configured: Boolean(cfg.pixelId && cfg.accessToken),
      enabled: Boolean(cfg.enabled),
      pixelId: cfg.pixelId || "",
      testEventCode: cfg.testEventCode || "",
      lastError: row.lastError,
    };
  } catch {
    return { configured: false, enabled: false, pixelId: "", testEventCode: "", lastError: "Token decrypt error" };
  }
}

export async function saveMetaCapiConfig(
  workspaceId: string,
  cfg: Omit<MetaCapiConfig, "accessToken"> & { accessToken?: string }
) {
  let effectiveToken = (cfg.accessToken || "").trim();
  if (!effectiveToken) {
    // Preserve existing encrypted accessToken when updating pixelId/enabled/testEventCode
    const [existingRow] = await withTenantContext(workspaceId, (tx) =>
      tx
        .select({
          encryptedCredentials: connectedApps.encryptedCredentials,
          credentialsIv: connectedApps.credentialsIv,
          credentialsTag: connectedApps.credentialsTag,
        })
        .from(connectedApps)
        .where(and(eq(connectedApps.workspaceId, workspaceId), eq(connectedApps.appType, "meta_capi")))
        .limit(1)
    );
    if (existingRow?.encryptedCredentials && existingRow.credentialsIv && existingRow.credentialsTag) {
      try {
        const prev = JSON.parse(
          decryptSecret({
            ciphertext: existingRow.encryptedCredentials,
            iv: existingRow.credentialsIv,
            tag: existingRow.credentialsTag,
          })
        ) as MetaCapiConfig;
        effectiveToken = (prev.accessToken || "").trim();
      } catch {
        // leave empty to trigger clear error below
      }
    }
  }
  if (!effectiveToken || effectiveToken.length < 10) {
    throw new Error("Meta CAPI Access Token প্রয়োজন (প্রথমবার সেট করার সময় দিন)।");
  }

  const enc = encryptSecret(
    JSON.stringify({
      pixelId: cfg.pixelId.trim(),
      accessToken: effectiveToken,
      testEventCode: cfg.testEventCode?.trim() || "",
      enabled: cfg.enabled,
    })
  );

  await withTenantContext(workspaceId, async (tx) => {
    const [existing] = await tx
      .select({ id: connectedApps.id })
      .from(connectedApps)
      .where(and(eq(connectedApps.workspaceId, workspaceId), eq(connectedApps.appType, "meta_capi")))
      .limit(1);
    if (existing) {
      await tx
        .update(connectedApps)
        .set({
          encryptedCredentials: enc.ciphertext,
          credentialsIv: enc.iv,
          credentialsTag: enc.tag,
          status: cfg.enabled ? "connected" : "disconnected",
          lastError: null,
          lastSyncedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(and(eq(connectedApps.workspaceId, workspaceId), eq(connectedApps.id, existing.id)));
    } else {
      await tx.insert(connectedApps).values({
        workspaceId,
        appType: "meta_capi",
        displayName: "Meta Conversions API (CAPI)",
        authType: "api_key",
        encryptedCredentials: enc.ciphertext,
        credentialsIv: enc.iv,
        credentialsTag: enc.tag,
        status: cfg.enabled ? "connected" : "disconnected",
        lastSyncedAt: new Date(),
      });
    }
  });
}

/**
 * Fires a CLEAN server-side Meta Conversions API `Purchase` event ONLY when
 * an order is actually DELIVERED (never on unverified COD / cancelled orders).
 */
export async function sendCleanPurchaseToMetaCapi(
  workspaceId: string,
  order: {
    id: string;
    orderNumber: string;
    customerPhone: string;
    deliveryCity?: string | null;
    totalAmount: string | number;
    currency?: string;
  }
): Promise<{ sent: boolean; skippedReason?: string; error?: string }> {
  const [row] = await withTenantContext(workspaceId, (tx) =>
    tx
      .select({
        id: connectedApps.id,
        encryptedCredentials: connectedApps.encryptedCredentials,
        credentialsIv: connectedApps.credentialsIv,
        credentialsTag: connectedApps.credentialsTag,
      })
      .from(connectedApps)
      .where(and(eq(connectedApps.workspaceId, workspaceId), eq(connectedApps.appType, "meta_capi")))
      .limit(1)
  );
  if (!row?.encryptedCredentials || !row.credentialsIv || !row.credentialsTag) {
    return { sent: false, skippedReason: "not_configured" };
  }

  let cfg: MetaCapiConfig;
  try {
    cfg = JSON.parse(
      decryptSecret({
        ciphertext: row.encryptedCredentials,
        iv: row.credentialsIv,
        tag: row.credentialsTag,
      })
    ) as MetaCapiConfig;
  } catch {
    return { sent: false, error: "CAPI token decrypt failed" };
  }

  if (!cfg.enabled || !cfg.pixelId || !cfg.accessToken) {
    return { sent: false, skippedReason: "disabled" };
  }

  const phoneNorm = normalizePhoneForMeta(order.customerPhone);
  const payload: Record<string, unknown> = {
    data: [
      {
        event_name: "Purchase",
        event_time: Math.floor(Date.now() / 1000),
        event_id: `delivered_${order.orderNumber}`,
        action_source: "system_generated",
        user_data: {
          ...(phoneNorm ? { ph: [sha256(phoneNorm)] } : {}),
          ...(order.deliveryCity ? { ct: [sha256(order.deliveryCity)] } : {}),
          external_id: [sha256(order.id)],
        },
        custom_data: {
          currency: order.currency || "BDT",
          value: Number(order.totalAmount) || 0,
          order_id: order.orderNumber,
        },
      },
    ],
    ...(cfg.testEventCode ? { test_event_code: cfg.testEventCode } : {}),
  };

  try {
    const res = await fetch(
      `https://graph.facebook.com/v21.0/${encodeURIComponent(cfg.pixelId)}/events?access_token=${encodeURIComponent(cfg.accessToken)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(15_000),
      }
    );
    const text = await res.text().catch(() => "");
    if (!res.ok) {
      await withTenantContext(workspaceId, (tx) =>
        tx
          .update(connectedApps)
          .set({ lastError: `Meta CAPI ${res.status}: ${text.slice(0, 180)}`, updatedAt: new Date() })
          .where(eq(connectedApps.id, row.id))
      ).catch(() => {});
      return { sent: false, error: `Meta CAPI HTTP ${res.status}: ${text.slice(0, 200)}` };
    }

    await withTenantContext(workspaceId, (tx) =>
      Promise.all([
        tx
          .update(connectedApps)
          .set({ lastError: null, lastSyncedAt: new Date(), updatedAt: new Date() })
          .where(eq(connectedApps.id, row.id)),
        tx.insert(aiActivityLog).values({
          workspaceId,
          actionLabel: `Meta CAPI: #${order.orderNumber} (Delivered)`,
          toolName: "meta_capi_purchase",
          status: "success",
          detail: { orderNumber: order.orderNumber, value: Number(order.totalAmount) },
        }),
      ])
    ).catch(() => {});

    return { sent: true };
  } catch (err) {
    return { sent: false, error: err instanceof Error ? err.message : String(err) };
  }
}
