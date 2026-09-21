/**
 * Provider-agnostic telephony interface. Nothing outside
 * lib/telephony/providers/* should reference a specific vendor
 * (Twilio, a SIP library, etc.) — call-handling code, the dashboard,
 * and the AI orchestrator only ever talk to this interface.
 */
export interface TelephonyProvider {
  readonly name: string;

  /** Registers a phone number with this provider account for the given webhook base URL. */
  connectNumber(params: { phoneNumber: string; webhookBaseUrl: string; credentials: Record<string, string> }): Promise<
    { ok: true } | { ok: false; error: string }
  >;

  disconnectNumber(params: { phoneNumber: string; credentials: Record<string, string> }): Promise<
    { ok: true } | { ok: false; error: string }
  >;

  /** Initiates an outbound call; returns a provider-side call ID on success. */
  initiateOutgoingCall(params: {
    fromNumber: string;
    toNumber: string;
    webhookUrl: string;
    credentials: Record<string, string>;
  }): Promise<{ ok: true; providerCallId: string } | { ok: false; error: string }>;

  transferCall(params: { providerCallId: string; toNumber: string; credentials: Record<string, string> }): Promise<
    { ok: true } | { ok: false; error: string }
  >;

  hangupCall(params: { providerCallId: string; credentials: Record<string, string> }): Promise<
    { ok: true } | { ok: false; error: string }
  >;

  getCallStatus(params: { providerCallId: string; credentials: Record<string, string> }): Promise<
    { ok: true; status: string } | { ok: false; error: string }
  >;

  /** Verifies an inbound webhook actually came from this provider. */
  verifyWebhookSignature(params: { rawBody: string; headers: Headers; credentials: Record<string, string> }): boolean;
}

/**
 * Returned by every method above when a real telephony account isn't
 * configured. Used instead of throwing, so calling code (dashboard
 * actions, call-initiation routes) can show a clean "Requires
 * Configuration" state rather than a stack trace — per the spec's
 * explicit instruction never to fake success and never to leak internals.
 */
export function notConfiguredResult(providerName: string) {
  return {
    ok: false as const,
    error: `${providerName} is not configured for this workspace. Add provider credentials under Phone Numbers before connecting a number.`,
  };
}
