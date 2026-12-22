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
 * Sends a human-like 'seen' checkmark followed by typing indicator (...).
 * As mentioned in the video: কাস্টমার নক দিলে এজেন্ট আগে সিন করে, তারপর টাইপিং দেখায়,
 * এরপর মানুষের মতো উত্তর দেয়।
 */
export async function sendSeenAndTyping(
  channelId: string,
  recipientPsid: string
): Promise<void> {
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

  if (!channel || channel.status !== "connected" || !channel.encryptedCredentials) return;

  try {
    const pageAccessToken = decryptSecret({
      ciphertext: channel.encryptedCredentials,
      iv: channel.credentialsIv!,
      tag: channel.credentialsTag!,
    });

    const url = `https://graph.facebook.com/v21.0/me/messages?access_token=${encodeURIComponent(pageAccessToken)}`;

    // 1. Mark Seen
    await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        recipient: { id: recipientPsid },
        sender_action: "mark_seen",
      }),
    }).catch(() => {});

    // 2. Typing On
    await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        recipient: { id: recipientPsid },
        sender_action: "typing_on",
      }),
    }).catch(() => {});
  } catch {
    // Ignore typing errors safely
  }
}

/**
 * Sends rich interactive Messenger Generic Template product cards / carousel.
 * Video requirement: "একগাদা ছবি না পাঠিয়ে প্রোডাক্ট কার্ড পাঠায় (যাতে থাকে ছবি, নাম,
 * দাম এবং 'এটি নিতে চাই' বাটন)।"
 */
export async function sendFacebookProductCards(
  channelId: string,
  recipientPsid: string,
  items: Array<{
    title: string;
    subtitle: string;
    imageUrl?: string;
    productUrl?: string;
    buyUrl?: string;
  }>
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
    return { ok: false, error: "Channel not connected" };
  }

  const pageAccessToken = decryptSecret({
    ciphertext: channel.encryptedCredentials,
    iv: channel.credentialsIv!,
    tag: channel.credentialsTag!,
  });

  const elements = items.slice(0, 10).map((item) => ({
    title: item.title,
    subtitle: item.subtitle,
    image_url: item.imageUrl || undefined,
    buttons: [
      {
        type: "postback",
        title: "🛒 এটি নিতে চাই",
        payload: `BUY_PRODUCT_${item.title}`,
      },
      ...(item.productUrl
        ? [
            {
              type: "web_url",
              url: item.productUrl,
              title: "🔍 বিস্তারিত",
            },
          ]
        : []),
    ],
  }));

  try {
    const res = await fetch(
      `https://graph.facebook.com/v21.0/me/messages?access_token=${encodeURIComponent(pageAccessToken)}`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          recipient: { id: recipientPsid },
          message: {
            attachment: {
              type: "template",
              payload: {
                template_type: "generic",
                elements,
              },
            },
          },
        }),
      }
    );
    if (!res.ok) {
      const err = await res.text();
      return { ok: false, error: err };
    }
    return { ok: true };
  } catch (e) {
    return { ok: false, error: String(e) };
  }
}

/**
 * Sends Quick Reply clickable buttons (e.g. Size: S, M, L, XL or Color).
 * Video requirement: "সাইজ বা কালার বেছে নেওয়ার ক্ষেত্রে কাস্টমারকে টাইপ করতে হয় না,
 * অপশনগুলো নিজে থেকেই ক্লিকেবল বাটন হয়ে যায়।"
 */
export async function sendFacebookQuickReplies(
  channelId: string,
  recipientPsid: string,
  text: string,
  options: string[]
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
    return { ok: false, error: "Channel not connected" };
  }

  const pageAccessToken = decryptSecret({
    ciphertext: channel.encryptedCredentials,
    iv: channel.credentialsIv!,
    tag: channel.credentialsTag!,
  });

  const quickReplies = options.slice(0, 11).map((opt) => ({
    content_type: "text",
    title: opt,
    payload: `SELECT_${opt.toUpperCase().replace(/\s+/g, "_")}`,
  }));

  try {
    const res = await fetch(
      `https://graph.facebook.com/v21.0/me/messages?access_token=${encodeURIComponent(pageAccessToken)}`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          recipient: { id: recipientPsid },
          message: {
            text,
            quick_replies: quickReplies,
          },
        }),
      }
    );
    if (!res.ok) return { ok: false, error: await res.text() };
    return { ok: true };
  } catch (e) {
    return { ok: false, error: String(e) };
  }
}

/**
 * Public comment reply on a Facebook Page post.
 * Video requirement: "এক ছবির পোস্টে কমেন্ট এলে সেই নির্দিষ্ট প্রোডাক্টের কথা উল্লেখ করে কমেন্টের উত্তর দেয়।"
 */
export async function replyToFacebookComment(
  pageAccessToken: string,
  commentId: string,
  message: string
): Promise<boolean> {
  try {
    const res = await fetch(
      `https://graph.facebook.com/v21.0/${encodeURIComponent(commentId)}/comments?access_token=${encodeURIComponent(pageAccessToken)}`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ message }),
      }
    );
    return res.ok;
  } catch {
    return false;
  }
}

/**
 * Sends a direct message to a user who commented on a Facebook Page post (Private Reply).
 * Video requirement: "...এবং ইনবক্সে মেসেজ পাঠায়।"
 */
export async function sendPrivateReplyToComment(
  pageAccessToken: string,
  commentId: string,
  text: string
): Promise<boolean> {
  try {
    const res = await fetch(
      `https://graph.facebook.com/v21.0/me/messages?access_token=${encodeURIComponent(pageAccessToken)}`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          recipient: { comment_id: commentId },
          message: { text },
        }),
      }
    );
    return res.ok;
  } catch {
    return false;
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
