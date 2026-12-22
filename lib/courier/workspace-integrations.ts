import { and, eq, inArray } from "drizzle-orm";
import { connectedApps } from "@/db/schema.connected-apps";
import { withTenantContext } from "@/lib/db/rls-context";
import { decryptSecret, encryptSecret } from "@/lib/security/encryption";
import { issuePathaoAccessToken, type PathaoCredentials } from "@/lib/courier/pathao";

export const LOGISTICS_APP_TYPES = [
  "courier_pathao",
  "courier_steadfast",
  "courier_redx",
  "google_maps",
] as const;

export type LogisticsIntegrationType = (typeof LOGISTICS_APP_TYPES)[number];

export interface LogisticsSummary {
  id: string;
  type: LogisticsIntegrationType;
  displayName: string;
  status: string;
  lastError: string | null;
  lastSyncedAt: string | null;
}

export async function listLogisticsIntegrations(workspaceId: string): Promise<LogisticsSummary[]> {
  const rows = await withTenantContext(workspaceId, (tx) =>
    tx
      .select({
        id: connectedApps.id,
        appType: connectedApps.appType,
        displayName: connectedApps.displayName,
        status: connectedApps.status,
        lastError: connectedApps.lastError,
        lastSyncedAt: connectedApps.lastSyncedAt,
      })
      .from(connectedApps)
      .where(
        and(
          eq(connectedApps.workspaceId, workspaceId),
          inArray(connectedApps.appType, [...LOGISTICS_APP_TYPES])
        )
      )
  );

  return rows.map((r) => ({
    id: r.id,
    type: r.appType as LogisticsIntegrationType,
    displayName: r.displayName,
    status: r.status,
    lastError: r.lastError,
    lastSyncedAt: r.lastSyncedAt ? r.lastSyncedAt.toISOString() : null,
  }));
}

export async function saveLogisticsIntegration(
  workspaceId: string,
  params: {
    type: LogisticsIntegrationType;
    displayName: string;
    credentials: Record<string, unknown>;
    verify?: boolean;
  }
): Promise<{ item: LogisticsSummary; verified: boolean; verifyMessage?: string }> {
  let status: "connected" | "error" = "connected";
  let lastError: string | null = null;
  let verifyMessage: string | undefined;

  // Honest real connectivity check when requested
  if (params.verify) {
    try {
      if (params.type === "courier_pathao") {
        await issuePathaoAccessToken(params.credentials as unknown as PathaoCredentials);
        verifyMessage = "Pathao API লগইন সফলভাবে যাচাই হয়েছে!";
      } else if (params.type === "google_maps") {
        const apiKey = String(params.credentials.apiKey || "").trim();
        const res = await fetch(
          `https://maps.googleapis.com/maps/api/geocode/json?address=Dhaka,Bangladesh&key=${encodeURIComponent(apiKey)}`,
          { signal: AbortSignal.timeout(12_000) }
        );
        const json = (await res.json().catch(() => ({}))) as { status?: string; error_message?: string };
        if (json.status === "OK" || json.status === "ZERO_RESULTS") {
          verifyMessage = "Google Maps API Key সফলভাবে যাচাই হয়েছে!";
        } else {
          status = "error";
          lastError = json.error_message || `Google Maps স্ট্যাটাস: ${json.status || res.status}`;
        }
      } else if (params.type === "courier_steadfast") {
        const apiKey = String(params.credentials.apiKey || "").trim();
        const secretKey = String(params.credentials.secretKey || "").trim();
        const res = await fetch("https://portal.steadfast.com.bd/api/v1/get_balance", {
          headers: { "Api-Key": apiKey, "Secret-Key": secretKey },
          signal: AbortSignal.timeout(12_000),
        });
        if (res.ok) {
          const json = (await res.json().catch(() => ({}))) as { current_balance?: number };
          verifyMessage = `Steadfast যাচাই সফল! বর্তমান ব্যালেন্স: ৳${json.current_balance ?? 0}`;
        } else {
          status = "error";
          lastError = `Steadfast যাচাই ব্যর্থ (${res.status})`;
        }
      } else if (params.type === "courier_redx") {
        // Honest status: RedX live API client is not implemented yet (do NOT fake "connected")
        status = "error";
        lastError = "RedX API ক্লায়েন্ট এখনো তৈরি হয়নি — Phase 2-তে যুক্ত হবে।";
      }
    } catch (err) {
      status = "error";
      lastError = err instanceof Error ? err.message : String(err);
    }
  }

  const enc = encryptSecret(JSON.stringify(params.credentials));

  const saved = await withTenantContext(workspaceId, async (tx) => {
    const [existing] = await tx
      .select({ id: connectedApps.id })
      .from(connectedApps)
      .where(and(eq(connectedApps.workspaceId, workspaceId), eq(connectedApps.appType, params.type)))
      .limit(1);

    if (existing) {
      const [updated] = await tx
        .update(connectedApps)
        .set({
          displayName: params.displayName.trim(),
          encryptedCredentials: enc.ciphertext,
          credentialsIv: enc.iv,
          credentialsTag: enc.tag,
          status,
          lastError,
          lastSyncedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(and(eq(connectedApps.workspaceId, workspaceId), eq(connectedApps.id, existing.id)))
        .returning({
          id: connectedApps.id,
          appType: connectedApps.appType,
          displayName: connectedApps.displayName,
          status: connectedApps.status,
          lastError: connectedApps.lastError,
          lastSyncedAt: connectedApps.lastSyncedAt,
        });
      return updated;
    }

    const [inserted] = await tx
      .insert(connectedApps)
      .values({
        workspaceId,
        appType: params.type,
        displayName: params.displayName.trim(),
        authType: "api_key",
        encryptedCredentials: enc.ciphertext,
        credentialsIv: enc.iv,
        credentialsTag: enc.tag,
        status,
        lastError,
        lastSyncedAt: new Date(),
      })
      .returning({
        id: connectedApps.id,
        appType: connectedApps.appType,
        displayName: connectedApps.displayName,
        status: connectedApps.status,
        lastError: connectedApps.lastError,
        lastSyncedAt: connectedApps.lastSyncedAt,
      });
    return inserted;
  });

  return {
    item: {
      id: saved.id,
      type: saved.appType as LogisticsIntegrationType,
      displayName: saved.displayName,
      status: saved.status,
      lastError: saved.lastError,
      lastSyncedAt: saved.lastSyncedAt ? saved.lastSyncedAt.toISOString() : null,
    },
    verified: status === "connected",
    verifyMessage: lastError ?? verifyMessage,
  };
}

export async function getLogisticsCredentials<T = Record<string, unknown>>(
  workspaceId: string,
  type: LogisticsIntegrationType
): Promise<T | null> {
  const [row] = await withTenantContext(workspaceId, (tx) =>
    tx
      .select({
        encryptedCredentials: connectedApps.encryptedCredentials,
        credentialsIv: connectedApps.credentialsIv,
        credentialsTag: connectedApps.credentialsTag,
        status: connectedApps.status,
      })
      .from(connectedApps)
      .where(and(eq(connectedApps.workspaceId, workspaceId), eq(connectedApps.appType, type)))
      .limit(1)
  );

  if (!row || !row.encryptedCredentials || !row.credentialsIv || !row.credentialsTag) {
    return null;
  }

  try {
    const plain = decryptSecret({
      ciphertext: row.encryptedCredentials,
      iv: row.credentialsIv,
      tag: row.credentialsTag,
    });
    return JSON.parse(plain) as T;
  } catch {
    return null;
  }
}

export async function deleteLogisticsIntegration(
  workspaceId: string,
  id: string
): Promise<boolean> {
  const [deleted] = await withTenantContext(workspaceId, (tx) =>
    tx
      .delete(connectedApps)
      .where(and(eq(connectedApps.workspaceId, workspaceId), eq(connectedApps.id, id)))
      .returning({ id: connectedApps.id })
  );
  return Boolean(deleted);
}

/**
 * Real Google Maps Geocoding API address verifier for orders in Bangladesh / worldwide.
 */
export async function verifyAddressWithGoogleMaps(
  workspaceId: string,
  address: string
): Promise<
  | {
      ok: true;
      formattedAddress: string;
      lat: number;
      lng: number;
      city: string;
      mapUrl: string;
    }
  | { ok: false; error: string }
> {
  const saved = await getLogisticsCredentials<{ apiKey?: string }>(workspaceId, "google_maps");
  const apiKey = saved?.apiKey?.trim() || process.env.GOOGLE_MAPS_API_KEY?.trim() || "";
  if (!apiKey) {
    return {
      ok: false,
      error: "Google Maps API Key যুক্ত করা হয়নি। Orders পেজের 'কুরিয়ার ও Google API' কার্ড থেকে কী যোগ করুন।",
    };
  }

  try {
    const res = await fetch(
      `https://maps.googleapis.com/maps/api/geocode/json?address=${encodeURIComponent(address)}&region=bd&key=${encodeURIComponent(apiKey)}`,
      { signal: AbortSignal.timeout(12_000) }
    );
    const json = (await res.json().catch(() => ({}))) as {
      status?: string;
      error_message?: string;
      results?: Array<{
        formatted_address?: string;
        geometry?: { location?: { lat: number; lng: number } };
        address_components?: Array<{ long_name: string; types: string[] }>;
      }>;
    };

    if (json.status !== "OK" || !json.results?.[0]) {
      return {
        ok: false,
        error: json.error_message || `ঠিকানাটি পাওয়া যায়নি (${json.status || res.status})।`,
      };
    }

    const first = json.results[0];
    const lat = first.geometry?.location?.lat ?? 0;
    const lng = first.geometry?.location?.lng ?? 0;
    const cityComp = first.address_components?.find(
      (c) => c.types.includes("locality") || c.types.includes("administrative_area_level_2")
    );
    return {
      ok: true,
      formattedAddress: first.formatted_address || address,
      lat,
      lng,
      city: cityComp?.long_name || "Dhaka",
      mapUrl: `https://www.google.com/maps?q=${lat},${lng}`,
    };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}
