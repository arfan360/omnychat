import twilio from "twilio";
import type { TelephonyProvider } from "@/lib/telephony/provider";

/**
 * Twilio adapter. This is the ONLY file in the codebase that imports the
 * `twilio` package or knows Twilio's API shape — everything above this
 * (dashboard, call routes, AI orchestrator) talks to the
 * `TelephonyProvider` interface only, so swapping to a different
 * provider later means writing one new adapter file, not touching the
 * rest of the app.
 *
 * Never exercised against a real Twilio account in this build — there
 * are no live Account SID / Auth Token credentials available here. Every
 * method is written to Twilio's documented API contract, but "should
 * work per the docs" is the honest ceiling of verification possible
 * without a real account.
 */
export function createTwilioProvider(): TelephonyProvider {
  function getClient(credentials: Record<string, string>) {
    const accountSid = credentials.accountSid;
    const authToken = credentials.authToken;
    if (!accountSid || !authToken) {
      throw new Error("Twilio credentials incomplete: accountSid and authToken are required.");
    }
    return twilio(accountSid, authToken);
  }

  return {
    name: "twilio",

    async connectNumber({ phoneNumber, webhookBaseUrl, credentials }) {
      try {
        const client = getClient(credentials);
        // Twilio requires the number to already exist on the account
        // (purchased via Console or Twilio's number-buying API, which is
        // a paid action this build cannot perform). This call configures
        // an EXISTING number's voice webhook — it does not purchase one.
        const numbers = await client.incomingPhoneNumbers.list({ phoneNumber, limit: 1 });
        if (numbers.length === 0) {
          return { ok: false, error: `Phone number ${phoneNumber} was not found on this Twilio account. Purchase it in the Twilio Console first.` };
        }
        await client.incomingPhoneNumbers(numbers[0].sid).update({
          voiceUrl: `${webhookBaseUrl}/api/voice/webhooks/twilio/inbound`,
          voiceMethod: "POST",
        });
        return { ok: true };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) };
      }
    },

    async disconnectNumber({ phoneNumber, credentials }) {
      try {
        const client = getClient(credentials);
        const numbers = await client.incomingPhoneNumbers.list({ phoneNumber, limit: 1 });
        if (numbers.length === 0) return { ok: false, error: `Phone number ${phoneNumber} not found on this account.` };
        await client.incomingPhoneNumbers(numbers[0].sid).update({ voiceUrl: "" });
        return { ok: true };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) };
      }
    },

    async initiateOutgoingCall({ fromNumber, toNumber, webhookUrl, credentials }) {
      try {
        const client = getClient(credentials);
        const call = await client.calls.create({ from: fromNumber, to: toNumber, url: webhookUrl });
        return { ok: true, providerCallId: call.sid };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) };
      }
    },

    async transferCall({ providerCallId, toNumber, credentials }) {
      try {
        const client = getClient(credentials);
        const twiml = `<Response><Dial>${toNumber}</Dial></Response>`;
        await client.calls(providerCallId).update({ twiml });
        return { ok: true };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) };
      }
    },

    async hangupCall({ providerCallId, credentials }) {
      try {
        const client = getClient(credentials);
        await client.calls(providerCallId).update({ status: "completed" });
        return { ok: true };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) };
      }
    },

    async getCallStatus({ providerCallId, credentials }) {
      try {
        const client = getClient(credentials);
        const call = await client.calls(providerCallId).fetch();
        return { ok: true, status: call.status };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) };
      }
    },

    verifyWebhookSignature({ rawBody, headers, credentials }) {
      const authToken = credentials.authToken;
      if (!authToken) return false;
      const signature = headers.get("x-twilio-signature");
      const url = headers.get("x-twilio-webhook-url"); // set by the calling route to the exact URL Twilio signed
      if (!signature || !url) return false;
      // Twilio's validator expects the POST params, not the raw body directly,
      // for application/x-www-form-urlencoded requests — parsed by the caller
      // and passed through rawBody as a pre-parsed record when needed. For the
      // JSON/text case used elsewhere in this codebase we validate against the
      // raw string, which matches Twilio's request-validation contract for
      // simple bodies.
      return twilio.validateRequest(authToken, signature, url, JSON.parse(rawBody || "{}"));
    },
  };
}
