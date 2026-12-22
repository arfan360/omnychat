import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { channels } from "@/db/schema.channels";
import { encryptSecret } from "@/lib/security/encryption";
import { verifyOAuthState, exchangeMetaCodeForAccounts } from "@/lib/meta/oauth";
import { getSession } from "@/lib/auth/session";
import { requireWorkspaceRole } from "@/lib/auth/tenant";

export async function GET(request: NextRequest) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const stateParam = url.searchParams.get("state");
  const errorParam = url.searchParams.get("error");
  const errorReason = url.searchParams.get("error_description") || url.searchParams.get("error_reason");

  const baseUrl = new URL("/channels", request.url);

  if (errorParam) {
    baseUrl.searchParams.set("oauth", "error");
    baseUrl.searchParams.set("message", errorReason || errorParam || "User declined authorization.");
    return NextResponse.redirect(baseUrl);
  }

  if (!code || !stateParam) {
    baseUrl.searchParams.set("oauth", "error");
    baseUrl.searchParams.set("message", "Missing code or state parameter from Meta callback.");
    return NextResponse.redirect(baseUrl);
  }

  const oauthState = verifyOAuthState(stateParam);
  if (!oauthState) {
    baseUrl.searchParams.set("oauth", "error");
    baseUrl.searchParams.set("message", "Invalid or expired OAuth state token.");
    return NextResponse.redirect(baseUrl);
  }

  // Bind callback to the currently authenticated owner/admin session (prevents OAuth Login CSRF)
  const session = await getSession();
  if (!session || session.userId !== oauthState.userId) {
    baseUrl.searchParams.set("oauth", "error");
    baseUrl.searchParams.set("message", "Session mismatch. Please log in again and retry connecting Facebook.");
    return NextResponse.redirect(baseUrl);
  }
  try {
    await requireWorkspaceRole(session.userId, oauthState.workspaceId, ["owner", "admin"]);
  } catch {
    baseUrl.searchParams.set("oauth", "error");
    baseUrl.searchParams.set("message", "You must be an owner or admin of this workspace to connect channels.");
    return NextResponse.redirect(baseUrl);
  }

  const exchangeResult = await exchangeMetaCodeForAccounts(code);
  if (!exchangeResult.ok || !exchangeResult.pages) {
    baseUrl.searchParams.set("oauth", "error");
    baseUrl.searchParams.set("message", exchangeResult.error || "Failed to exchange authorization code with Meta.");
    return NextResponse.redirect(baseUrl);
  }

  let connectedCount = 0;

  for (const page of exchangeResult.pages) {
    if (!page.id || !page.access_token) continue;

    // Encrypt Page Access Token via AES-256-GCM
    const { ciphertext, iv, tag } = encryptSecret(page.access_token);

    // Upsert Facebook Page Channel
    await db
      .insert(channels)
      .values({
        workspaceId: oauthState.workspaceId,
        channelType: "facebook",
        displayName: page.name || `Facebook Page ${page.id}`,
        externalAccountId: page.id,
        encryptedCredentials: ciphertext,
        credentialsIv: iv,
        credentialsTag: tag,
        status: "connected",
        lastSyncedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: [channels.workspaceId, channels.channelType, channels.externalAccountId],
        set: {
          displayName: page.name || `Facebook Page ${page.id}`,
          encryptedCredentials: ciphertext,
          credentialsIv: iv,
          credentialsTag: tag,
          status: "connected",
          lastSyncedAt: new Date(),
          updatedAt: new Date(),
        },
      });

    connectedCount++;

    // If linked Instagram Business account is discovered, connect it automatically
    if (page.instagram_business_account?.id) {
      const igId = page.instagram_business_account.id;
      const igName = page.instagram_business_account.username
        ? `@${page.instagram_business_account.username} (Instagram)`
        : `${page.name} Instagram`;

      await db
        .insert(channels)
        .values({
          workspaceId: oauthState.workspaceId,
          channelType: "instagram",
          displayName: igName,
          externalAccountId: igId,
          encryptedCredentials: ciphertext,
          credentialsIv: iv,
          credentialsTag: tag,
          status: "connected",
          lastSyncedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: [channels.workspaceId, channels.channelType, channels.externalAccountId],
          set: {
            displayName: igName,
            encryptedCredentials: ciphertext,
            credentialsIv: iv,
            credentialsTag: tag,
            status: "connected",
            lastSyncedAt: new Date(),
            updatedAt: new Date(),
          },
        });

      connectedCount++;
    }
  }

  baseUrl.searchParams.set("oauth", "success");
  baseUrl.searchParams.set("count", String(connectedCount));
  return NextResponse.redirect(baseUrl);
}
