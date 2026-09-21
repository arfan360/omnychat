import { db } from "@/db";
import { connectedApps, universalConnectorTools } from "@/db/schema.connected-apps";
import { and, eq } from "drizzle-orm";
import { decryptSecret } from "@/lib/security/encryption";
import { executeTool, type ToolContext } from "@/lib/ai/tools/registry";

/**
 * Executes an admin-configured universal connector tool (Phase 5):
 * a business connects an arbitrary REST API by describing base URL,
 * auth, endpoint, and request/response mapping — no new code per
 * third-party app. Simple path-param substitution + flat JSON mapping;
 * GraphQL/XML/pagination are future work (see PDF report).
 */
export async function runUniversalTool(
  ctx: ToolContext,
  connectedAppId: string,
  toolName: string,
  args: Record<string, string | number>
) {
  const [tool] = await db
    .select()
    .from(universalConnectorTools)
    .where(
      and(
        eq(universalConnectorTools.connectedAppId, connectedAppId),
        eq(universalConnectorTools.toolName, toolName),
        eq(universalConnectorTools.isActive, true)
      )
    )
    .limit(1);

  if (!tool) throw new Error(`Universal tool '${toolName}' is not configured for this connected app.`);

  const [app] = await db
    .select({
      baseUrl: connectedApps.baseUrl,
      encryptedCredentials: connectedApps.encryptedCredentials,
      credentialsIv: connectedApps.credentialsIv,
      credentialsTag: connectedApps.credentialsTag,
      authType: connectedApps.authType,
    })
    .from(connectedApps)
    .where(eq(connectedApps.id, connectedAppId))
    .limit(1);

  if (!app?.baseUrl) throw new Error("Universal connector is missing a base URL.");

  let authHeader: Record<string, string> = {};
  if (app.encryptedCredentials && app.credentialsIv && app.credentialsTag) {
    const secret = decryptSecret({
      ciphertext: app.encryptedCredentials, iv: app.credentialsIv, tag: app.credentialsTag,
    });
    authHeader = app.authType === "oauth2" ? { authorization: `Bearer ${secret}` } : { "x-api-key": secret };
  }

  let path = tool.endpointPath;
  for (const [key, value] of Object.entries(args)) {
    path = path.replace(`{${key}}`, encodeURIComponent(String(value)));
  }

  return executeTool(ctx, {
    connectedAppId,
    toolName: `universal.${toolName}`,
    requiredScope: tool.requiredScope,
    actionSummary: `Called universal connector tool '${toolName}'`,
    payload: args,
    run: async () => {
      const response = await fetch(`${app.baseUrl!.replace(/\/$/, "")}${path}`, {
        method: tool.httpMethod,
        headers: { "content-type": "application/json", ...authHeader },
        body: tool.httpMethod !== "GET" ? JSON.stringify(args) : undefined,
      });
      if (!response.ok) {
        const body = await response.text().catch(() => "");
        throw new Error(`Universal connector call failed (${response.status}): ${body}`);
      }
      const raw = await response.json();
      return applyResponseMapping(raw, tool.responseMapping as Record<string, string>);
    },
  });
}

function applyResponseMapping(raw: unknown, mapping: Record<string, string>): Record<string, unknown> {
  if (!mapping || Object.keys(mapping).length === 0) return raw as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const [outputKey, path] of Object.entries(mapping)) {
    out[outputKey] = path.split(".").reduce<unknown>((acc, part) => {
      if (acc && typeof acc === "object" && part in (acc as Record<string, unknown>)) {
        return (acc as Record<string, unknown>)[part];
      }
      return undefined;
    }, raw);
  }
  return out;
}
