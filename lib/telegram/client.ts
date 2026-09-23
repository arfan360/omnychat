import { db } from "@/db";
import { channels } from "@/db/schema.channels";
import { eq } from "drizzle-orm";
import { decryptSecret } from "@/lib/security/encryption";

/**
 * Telegram Bot API client. Distinct auth model from the Meta family:
 * the bot token is embedded in the API URL itself (not a header/query
 * param), and webhook authenticity is verified via a secret token
 * Telegram echoes back in a header (see webhook-verify.ts below), not
 * an HMAC signature over the body.
 *
 * `channels.encrypted_credentials` stores a JSON blob
 * `{ botToken, secretToken }` for Telegram channels (rather than a bare
 * token string, since two secrets need to travel together).
 */
interface TelegramCredentials {
  botToken: string;
  secretToken: string;
}

export async function getTelegramCredentials(channelId: string): Promise<TelegramCredentials> {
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
    throw new Error("Channel is not connected or has no stored bot token");
  }

  const json = decryptSecret({
    ciphertext: channel.encryptedCredentials,
    iv: channel.credentialsIv!,
    tag: channel.credentialsTag!,
  });
  return JSON.parse(json) as TelegramCredentials;
}

export async function sendTelegramMessage(
  channelId: string,
  chatId: string,
  text: string,
  imageUrl?: string
): Promise<{ ok: true } | { ok: false; error: string }> {
  let botToken: string;
  try {
    ({ botToken } = await getTelegramCredentials(channelId));
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }

  try {
    const endpoint = imageUrl ? "sendPhoto" : "sendMessage";
    const payload = imageUrl
      ? { chat_id: chatId, photo: imageUrl, caption: text }
      : { chat_id: chatId, text };

    const response = await fetch(`https://api.telegram.org/bot${botToken}/${endpoint}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (!response.ok) {
      const body = await response.text().catch(() => "");
      return { ok: false, error: `Telegram Send API error (${response.status}): ${body}` };
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

/**
 * Registers this workspace's webhook URL with Telegram for the given
 * bot token, with a secret token Telegram will echo back on every
 * webhook call for verification (see verifyTelegramSecretToken).
 */
export async function setTelegramWebhook(
  botToken: string,
  webhookUrl: string,
  secretToken: string
): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const response = await fetch(`https://api.telegram.org/bot${botToken}/setWebhook`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ url: webhookUrl, secret_token: secretToken }),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || data.ok === false) {
      return { ok: false, error: data.description ?? `Telegram setWebhook failed (${response.status})` };
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}
