import { db } from "@/db";
import { channels } from "@/db/schema.channels";
import { eq } from "drizzle-orm";
import { decryptSecret } from "@/lib/security/encryption";

/**
 * Sends a text message to a customer via Meta's Send API, using the
 * Page Access Token stored (encrypted) on the `channels` row for this
 * workspace's Facebook connection.
 *
 * Not exercised end-to-end in this build — there is no live, valid Page
 * Access Token available here, so this has never actually delivered a
 * message to a real Facebook user. It is written to Meta's documented
 * contract (POST to /me/messages with a page token) and will work once
 * a real token is stored via the /channels connect flow — that's the
 * only piece this build couldn't verify live.
 */
export async function sendFacebookMessage(
  channelId: string,
  recipientPsid: string,
  text: string,
  imageUrl?: string
): Promise<{ ok: true } | { ok: false; error: string }> {
  const [channel] = await db
    .select({
      encryptedCredentials: channels.encryptedCredentials,
      credentialsIv: channels.credentialsIv,
      credentialsTag: channels.credentialsTag,
      status: channels.status,
    })
    .from(channels)
    .where(eq(channels.id, channelId))
    .limit(1);

  if (!channel || channel.status !== "connected" || !channel.encryptedCredentials) {
    return { ok: false, error: "Channel is not connected or has no stored access token" };
  }

  const pageAccessToken = decryptSecret({
    ciphertext: channel.encryptedCredentials,
    iv: channel.credentialsIv!,
    tag: channel.credentialsTag!,
  });

  try {
    if (imageUrl) {
      await fetch(
        `https://graph.facebook.com/v21.0/me/messages?access_token=${encodeURIComponent(pageAccessToken)}`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            recipient: { id: recipientPsid },
            message: {
              attachment: {
                type: "image",
                payload: { url: imageUrl, is_reusable: true },
              },
            },
            messaging_type: "RESPONSE",
          }),
        }
      );
    }

    if (text) {
      const response = await fetch(
        `https://graph.facebook.com/v21.0/me/messages?access_token=${encodeURIComponent(pageAccessToken)}`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            recipient: { id: recipientPsid },
            message: { text },
            messaging_type: "RESPONSE",
          }),
        }
      );

      if (!response.ok) {
        const body = await response.text().catch(() => "");
        return { ok: false, error: `Facebook Send API error (${response.status}): ${body}` };
      }
    }

    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

/**
 * Instagram Messaging API send — same Meta Graph API family, uses the
 * connected Instagram professional account's access token. Instagram
 * Direct messages route through the same /me/messages-shaped endpoint
 * as Messenger once the IG account is linked to a Facebook Page.
 */
export async function sendInstagramMessage(
  channelId: string,
  recipientIgsid: string,
  text: string,
  imageUrl?: string
): Promise<{ ok: true } | { ok: false; error: string }> {
  const [channel] = await db
    .select({
      encryptedCredentials: channels.encryptedCredentials,
      credentialsIv: channels.credentialsIv,
      credentialsTag: channels.credentialsTag,
      status: channels.status,
    })
    .from(channels)
    .where(eq(channels.id, channelId))
    .limit(1);

  if (!channel || channel.status !== "connected" || !channel.encryptedCredentials) {
    return { ok: false, error: "Channel is not connected or has no stored access token" };
  }

  const accessToken = decryptSecret({
    ciphertext: channel.encryptedCredentials,
    iv: channel.credentialsIv!,
    tag: channel.credentialsTag!,
  });

  try {
    if (imageUrl) {
      await fetch(
        `https://graph.facebook.com/v21.0/me/messages?access_token=${encodeURIComponent(accessToken)}`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            recipient: { id: recipientIgsid },
            message: {
              attachment: {
                type: "image",
                payload: { url: imageUrl },
              },
            },
            messaging_type: "RESPONSE",
          }),
        }
      );
    }

    if (text) {
      const response = await fetch(
        `https://graph.facebook.com/v21.0/me/messages?access_token=${encodeURIComponent(accessToken)}`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            recipient: { id: recipientIgsid },
            message: { text },
            messaging_type: "RESPONSE",
          }),
        }
      );
      if (!response.ok) {
        const body = await response.text().catch(() => "");
        return { ok: false, error: `Instagram Send API error (${response.status}): ${body}` };
      }
    }

    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

/**
 * WhatsApp Business Cloud API send — same Meta Graph API family as
 * Facebook Send API, but addressed to a phone-number-id and recipient
 * phone number rather than a Page/PSID pair. Uses the same
 * `channels.encrypted_credentials` column (storing the WhatsApp access
 * token) and the same `FACEBOOK_APP_SECRET`-based webhook signature
 * verification, since WhatsApp Business webhooks are also configured
 * inside the same Meta App as Messenger.
 */
export async function sendWhatsAppMessage(
  channelId: string,
  recipientPhoneE164: string,
  text: string,
  imageUrl?: string
): Promise<{ ok: true } | { ok: false; error: string }> {
  const [channel] = await db
    .select({
      externalAccountId: channels.externalAccountId, // WhatsApp phone_number_id
      encryptedCredentials: channels.encryptedCredentials,
      credentialsIv: channels.credentialsIv,
      credentialsTag: channels.credentialsTag,
      status: channels.status,
    })
    .from(channels)
    .where(eq(channels.id, channelId))
    .limit(1);

  if (!channel || channel.status !== "connected" || !channel.encryptedCredentials || !channel.externalAccountId) {
    return { ok: false, error: "Channel is not connected or has no stored access token / phone-number-id" };
  }

  const accessToken = decryptSecret({
    ciphertext: channel.encryptedCredentials,
    iv: channel.credentialsIv!,
    tag: channel.credentialsTag!,
  });

  try {
    const payload = imageUrl
      ? {
          messaging_product: "whatsapp",
          to: recipientPhoneE164,
          type: "image",
          image: {
            link: imageUrl,
            caption: text || undefined,
          },
        }
      : {
          messaging_product: "whatsapp",
          to: recipientPhoneE164,
          type: "text",
          text: { body: text },
        };

    const response = await fetch(
      `https://graph.facebook.com/v21.0/${encodeURIComponent(channel.externalAccountId)}/messages`,
      {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${accessToken}` },
        body: JSON.stringify(payload),
      }
    );

    if (!response.ok) {
      const body = await response.text().catch(() => "");
      return { ok: false, error: `WhatsApp Send API error (${response.status}): ${body}` };
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}
