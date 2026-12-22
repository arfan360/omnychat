/**
 * lib/courier/redx.ts
 *
 * RedX OpenAPI Integration (honest real HTTP client — zero mock fallbacks).
 * Sandbox: https://sandbox.redx.com.bd/v1.0.0-beta
 * Production: https://openapi.redx.com.bd/v1.0.0-beta
 */

export interface RedxCredentials {
  accessToken: string;
  sandbox?: boolean;
}

export interface RedxParcelPayload {
  customer_name: string;
  customer_phone: string;
  delivery_area: string;
  delivery_area_id: number;
  customer_address: string;
  merchant_invoice_id: string;
  cash_collection_amount: number;
  parcel_weight?: number;
  instruction?: string;
}

function getBaseUrl(sandbox?: boolean): string {
  return sandbox
    ? "https://sandbox.redx.com.bd/v1.0.0-beta"
    : "https://openapi.redx.com.bd/v1.0.0-beta";
}

export async function verifyRedxToken(creds: RedxCredentials): Promise<{ ok: boolean; areasCount?: number; error?: string }> {
  const token = creds.accessToken?.trim();
  if (!token) return { ok: false, error: "RedX API access token is required." };
  try {
    const res = await fetch(`${getBaseUrl(creds.sandbox)}/areas`, {
      method: "GET",
      headers: { "API-ACCESS-TOKEN": `Bearer ${token}` },
      signal: AbortSignal.timeout(12_000),
    });
    if (!res.ok) {
      return { ok: false, error: `RedX API verification failed (${res.status})` };
    }
    const data = (await res.json().catch(() => ({}))) as { areas?: unknown[] };
    return { ok: true, areasCount: Array.isArray(data.areas) ? data.areas.length : 0 };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export async function createRedxParcel(
  creds: RedxCredentials,
  payload: RedxParcelPayload
): Promise<{ trackingId: string }> {
  const token = creds.accessToken?.trim();
  if (!token) throw new Error("RedX API access token is not configured.");

  const res = await fetch(`${getBaseUrl(creds.sandbox)}/parcel`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "API-ACCESS-TOKEN": `Bearer ${token}`,
    },
    body: JSON.stringify({
      ...payload,
      parcel_weight: payload.parcel_weight ?? 500,
    }),
    signal: AbortSignal.timeout(15_000),
  });

  const data = (await res.json().catch(() => ({}))) as { tracking_id?: string; message?: string };
  if (!res.ok || !data.tracking_id) {
    throw new Error(data.message || `RedX parcel creation failed (${res.status})`);
  }
  return { trackingId: data.tracking_id };
}

export async function getRedxParcelStatus(
  creds: RedxCredentials,
  trackingId: string
): Promise<{ status: string; message?: string }> {
  const token = creds.accessToken?.trim();
  if (!token) throw new Error("RedX API access token is not configured.");

  const res = await fetch(`${getBaseUrl(creds.sandbox)}/parcel/track/${encodeURIComponent(trackingId)}`, {
    method: "GET",
    headers: { "API-ACCESS-TOKEN": `Bearer ${token}` },
    signal: AbortSignal.timeout(12_000),
  });

  if (!res.ok) {
    return { status: "unknown", message: `RedX status lookup failed (${res.status})` };
  }

  const data = (await res.json().catch(() => ({}))) as {
    tracking?: Array<{ message_en?: string; status?: string }>;
  };
  const latest = Array.isArray(data.tracking) ? data.tracking[data.tracking.length - 1] : undefined;
  return {
    status: latest?.status || latest?.message_en || "unknown",
    message: latest?.message_en,
  };
}
