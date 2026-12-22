/**
 * Optional SSLCommerz payment gateway helper + manual account env reader.
 * When SSLCOMMERZ_STORE_ID / SSLCOMMERZ_STORE_PASSWORD are NOT set, the app
 * cleanly stays in easy Manual bKash / Nagad / Rocket / Bank recharge mode.
 */

export function getSslCommerzConfig() {
  const storeId = (process.env.SSLCOMMERZ_STORE_ID || "").trim();
  const storePassword = (process.env.SSLCOMMERZ_STORE_PASSWORD || "").trim();
  const isLive = String(process.env.SSLCOMMERZ_IS_LIVE || "").toLowerCase() === "true";
  const baseUrl = isLive
    ? "https://securepay.sslcommerz.com"
    : "https://sandbox.sslcommerz.com";

  return {
    configured: Boolean(storeId && storePassword),
    isLive,
    storeId,
    storePassword,
    baseUrl,
  };
}

export function getManualPaymentAccounts() {
  return {
    bkash: (process.env.MANUAL_BKASH_NUMBER || "").trim(),
    nagad: (process.env.MANUAL_NAGAD_NUMBER || "").trim(),
    rocket: (process.env.MANUAL_ROCKET_NUMBER || "").trim(),
    bank: (process.env.MANUAL_BANK_INFO || "").trim(),
  };
}

export async function initSslCommerzSession(params: {
  tranId: string;
  amountBdt: number;
  productName: string;
  customerName: string;
  customerEmail: string;
  customerPhone?: string;
  callbackBaseUrl: string;
}): Promise<{ ok: true; gatewayUrl: string } | { ok: false; error: string }> {
  const cfg = getSslCommerzConfig();
  if (!cfg.configured) {
    return {
      ok: false,
      error: "SSLCommerz API কী এখনো যুক্ত করা হয়নি। অনুগ্রহ করে ম্যানুয়াল bKash/Nagad দিয়ে রিচার্জ করুন।",
    };
  }

  const form = new URLSearchParams({
    store_id: cfg.storeId,
    store_passwd: cfg.storePassword,
    total_amount: params.amountBdt.toFixed(2),
    currency: "BDT",
    tran_id: params.tranId,
    success_url: `${params.callbackBaseUrl}/api/billing/sslcommerz/callback?state=success`,
    fail_url: `${params.callbackBaseUrl}/api/billing/sslcommerz/callback?state=fail`,
    cancel_url: `${params.callbackBaseUrl}/api/billing/sslcommerz/callback?state=cancel`,
    ipn_url: `${params.callbackBaseUrl}/api/billing/sslcommerz/callback?state=ipn`,
    shipping_method: "NO",
    product_name: params.productName,
    product_category: "SaaS",
    product_profile: "non-physical-goods",
    cus_name: params.customerName || "Merchant",
    cus_email: params.customerEmail,
    cus_add1: "Dhaka",
    cus_city: "Dhaka",
    cus_postcode: "1200",
    cus_country: "Bangladesh",
    cus_phone: params.customerPhone || "01700000000",
  });

  try {
    const res = await fetch(`${cfg.baseUrl}/gwprocess/v4/api.php`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: form.toString(),
      signal: AbortSignal.timeout(15_000),
    });
    const data = (await res.json().catch(() => ({}))) as {
      status?: string;
      GatewayPageURL?: string;
      failedreason?: string;
    };
    if (data.status === "SUCCESS" && data.GatewayPageURL) {
      return { ok: true, gatewayUrl: data.GatewayPageURL };
    }
    return {
      ok: false,
      error: data.failedreason || "SSLCommerz সেশন শুরু করা যায়নি।",
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "SSLCommerz নেটওয়ার্ক ত্রুটি।",
    };
  }
}

export async function validateSslCommerzTransaction(valId: string): Promise<{
  ok: boolean;
  status?: string;
  tranId?: string;
  amount?: number;
}> {
  const cfg = getSslCommerzConfig();
  if (!cfg.configured || !valId) return { ok: false };

  try {
    const url =
      `${cfg.baseUrl}/validator/api/validationserverAPI.php` +
      `?val_id=${encodeURIComponent(valId)}` +
      `&store_id=${encodeURIComponent(cfg.storeId)}` +
      `&store_passwd=${encodeURIComponent(cfg.storePassword)}` +
      `&format=json`;
    const res = await fetch(url, { signal: AbortSignal.timeout(15_000) });
    if (!res.ok) return { ok: false };
    const data = (await res.json()) as {
      status?: string;
      tran_id?: string;
      amount?: string;
    };
    const isValid = data.status === "VALID" || data.status === "VALIDATED";
    return {
      ok: isValid,
      status: data.status,
      tranId: data.tran_id,
      amount: data.amount ? Number(data.amount) : undefined,
    };
  } catch {
    return { ok: false };
  }
}
