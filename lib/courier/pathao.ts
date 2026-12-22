/**
 * lib/courier/pathao.ts
 *
 * Official Pathao Courier Merchant API (Aladdin v1) integration.
 * Supports both Sandbox (`courier-api-sandbox.pathao.com`) and
 * Production (`api-hermes.pathao.com`).
 */

export interface PathaoCredentials {
  clientId: string;
  clientSecret: string;
  username: string;
  password: string;
  storeId: number;
  sandbox?: boolean;
}

export interface PathaoOrderPayload {
  merchantOrderId: string;
  recipientName: string;
  recipientPhone: string;
  recipientAddress: string;
  recipientCity?: number;
  recipientZone?: number;
  recipientArea?: number;
  amountToCollect: number;
  itemWeight?: number;
  itemQuantity?: number;
  itemDescription?: string;
  specialInstruction?: string;
}

export interface PathaoOrderResult {
  consignmentId: string;
  merchantOrderId: string;
  orderStatus: string;
  deliveryFee?: number;
}

function getBaseUrl(sandbox?: boolean): string {
  return sandbox
    ? "https://courier-api-sandbox.pathao.com"
    : "https://api-hermes.pathao.com";
}

export async function issuePathaoAccessToken(creds: PathaoCredentials): Promise<string> {
  const res = await fetch(`${getBaseUrl(creds.sandbox)}/aladdin/api/v1/issue-token`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({
      client_id: creds.clientId,
      client_secret: creds.clientSecret,
      username: creds.username,
      password: creds.password,
      grant_type: "password",
    }),
    signal: AbortSignal.timeout(20_000),
  });

  const json = (await res.json().catch(() => ({}))) as {
    access_token?: string;
    message?: string;
  };
  if (!res.ok || !json.access_token) {
    throw new Error(json.message || `Pathao Auth ত্রুটি (${res.status})`);
  }
  return json.access_token;
}

export async function createPathaoOrder(
  creds: PathaoCredentials,
  order: PathaoOrderPayload
): Promise<PathaoOrderResult> {
  const accessToken = await issuePathaoAccessToken(creds);
  const res = await fetch(`${getBaseUrl(creds.sandbox)}/aladdin/api/v1/orders`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({
      store_id: creds.storeId,
      merchant_order_id: order.merchantOrderId,
      recipient_name: order.recipientName,
      recipient_phone: order.recipientPhone,
      recipient_address: order.recipientAddress,
      ...(order.recipientCity ? { recipient_city: order.recipientCity } : { recipient_city: 1 }),
      ...(order.recipientZone ? { recipient_zone: order.recipientZone } : { recipient_zone: 1 }),
      ...(order.recipientArea ? { recipient_area: order.recipientArea } : {}),
      delivery_type: 48, // Normal delivery
      item_type: 2, // Parcel
      special_instruction: order.specialInstruction || "",
      item_quantity: Math.max(1, order.itemQuantity ?? 1),
      item_weight: order.itemWeight ?? 0.5,
      amount_to_collect: Math.max(0, Math.round(order.amountToCollect)),
      item_description: order.itemDescription || order.merchantOrderId,
    }),
    signal: AbortSignal.timeout(25_000),
  });

  const json = (await res.json().catch(() => ({}))) as {
    message?: string;
    errors?: Record<string, string[]>;
    data?: {
      consignment_id?: string;
      merchant_order_id?: string;
      order_status?: string;
      delivery_fee?: number;
    };
  };

  if (!res.ok || !json.data?.consignment_id) {
    const errDetails = json.errors
      ? Object.values(json.errors).flat().join("; ")
      : json.message || `HTTP ${res.status}`;
    throw new Error(`Pathao Order API ত্রুটি: ${errDetails}`);
  }

  return {
    consignmentId: json.data.consignment_id,
    merchantOrderId: json.data.merchant_order_id || order.merchantOrderId,
    orderStatus: json.data.order_status || "Pending",
    deliveryFee: json.data.delivery_fee,
  };
}

export async function getPathaoOrderStatus(
  creds: PathaoCredentials,
  consignmentId: string
): Promise<{ status: string; message?: string }> {
  const accessToken = await issuePathaoAccessToken(creds);
  const res = await fetch(
    `${getBaseUrl(creds.sandbox)}/aladdin/api/v1/orders/${encodeURIComponent(consignmentId)}/info`,
    {
      headers: { Authorization: `Bearer ${accessToken}`, Accept: "application/json" },
      signal: AbortSignal.timeout(15_000),
    }
  );
  const json = (await res.json().catch(() => ({}))) as {
    data?: { order_status?: string; order_status_slug?: string };
    message?: string;
  };
  if (!res.ok) {
    return { status: "unknown", message: json.message || `HTTP ${res.status}` };
  }
  return {
    status: json.data?.order_status_slug || json.data?.order_status || "unknown",
  };
}
