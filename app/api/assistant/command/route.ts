import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSession } from "@/lib/auth/session";
import { getActiveWorkspaceContext, requireWorkspaceRole } from "@/lib/auth/tenant";
import { completeForWorkspace } from "@/lib/ai/provider";
import { getWorkspaceAiAccessLive } from "@/lib/ai/admin-api-access";
import { buildSuperMasterSystemPrompt, planDelegations } from "@/lib/ai/hierarchical-agent";
import { runLiveWebSearch, type WebSearchResponse } from "@/lib/ai/tools/web-search";
import { listSandboxFiles } from "@/lib/ai/tools/sandbox-coding";

const CommandSchema = z.object({
  command: z.string().trim().min(1).max(2000),
  mode: z.enum(["local", "call"]).default("local"),
  locale: z.enum(["bn", "en"]).default("bn"),
  voiceReply: z.boolean().optional(),
  history: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        content: z.string().trim().min(1).max(2000),
      })
    )
    .max(12)
    .optional(),
});

/**
 * POST /api/assistant/command
 *
 * Unified Auth (Cookie OR Bearer access token) + Immediate-effect Dual-API control:
 * - Zero-cache check of `workspaces.allow_admin_api` and `daily_ai_quota` on EVERY call.
 * - Executes real Live Web Search (`web_search`) & isolated Sandbox inspection (`coding_studio`).
 * - Shares ONE single API key across the Super Master and all 5 sub-agents.
 */
export async function POST(request: NextRequest) {
  const session = await getSession(request);
  if (!session) {
    return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  }

  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) {
    return NextResponse.json({ error: "NO_WORKSPACE" }, { status: 404 });
  }

  const workspaceId = context.activeWorkspace.id;
  await requireWorkspaceRole(session.userId, workspaceId, ["owner", "admin", "agent"]);

  const body = await request.json().catch(() => ({}));
  const parsed = CommandSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "INVALID_INPUT", details: parsed.error.flatten() }, { status: 400 });
  }

  const { command, mode, locale, voiceReply, history = [] } = parsed.data;
  const plan = planDelegations(command, locale);

  // Run lightweight Phase 2 sub-agent tools in parallel (zero extra AI key needed!)
  const wantsSearch = plan.delegations.some((d) => d.agentId === "web_search");
  const wantsCoding = plan.delegations.some((d) => d.agentId === "coding_studio");

  const [access, searchResponse, sandboxListing] = await Promise.all([
    getWorkspaceAiAccessLive(workspaceId),
    wantsSearch ? runLiveWebSearch(command, 5) : Promise.resolve<WebSearchResponse | null>(null),
    wantsCoding ? listSandboxFiles(context.activeWorkspace.slug).catch(() => null) : Promise.resolve(null),
  ]);

  if (access.effectiveSource === "blocked_quota") {
    return NextResponse.json(
      {
        error: "DAILY_QUOTA_EXCEEDED",
        allowAdminApi: access.allowAdminApi,
        usedToday: access.usedToday,
        dailyAiQuota: access.dailyAiQuota,
        delegations: plan.delegations,
        requiresApproval: plan.requiresApproval,
        webSearch: searchResponse,
        sandboxFiles: sandboxListing?.files ?? [],
        message:
          locale === "bn"
            ? `আজকের অ্যাডমিন API দৈনিক কোটা (${access.usedToday}/${access.dailyAiQuota}) শেষ হয়ে গেছে। চালু রাখতে Settings → AI Provider-এ নিজস্ব API Key যোগ করুন।`
            : `Today's admin-shared API daily quota (${access.usedToday}/${access.dailyAiQuota}) has been reached. Add your own key under Settings → AI Provider to continue.`,
      },
      { status: 429 }
    );
  }

  if (access.effectiveSource === "blocked_no_key") {
    return NextResponse.json(
      {
        error: "NO_API_KEY",
        allowAdminApi: access.allowAdminApi,
        usedToday: access.usedToday,
        dailyAiQuota: access.dailyAiQuota,
        delegations: plan.delegations,
        requiresApproval: plan.requiresApproval,
        complexity: plan.complexity,
        webSearch: searchResponse,
        sandboxFiles: sandboxListing?.files ?? [],
        message:
          locale === "bn"
            ? "আপনার ওয়ার্কস্পেসে কোনো নিজস্ব AI API Key নেই এবং অ্যাডমিন API শেয়ারিং (allowAdminApi) বর্তমানে OFF আছে (কোনো ক্যাশ নেই)। Settings → AI Provider-এ একটি API Key যোগ করুন অথবা অ্যাডমিনের অনুমতি নিন।"
            : "No personal AI API key is configured and admin API sharing (allowAdminApi) is currently OFF (zero cache). Add your own key under Settings → AI Provider or ask the admin to enable access.",
      },
      { status: 403 }
    );
  }

  // Build real tool context for Super Master
  const toolContextBlocks: string[] = [];
  if (searchResponse && searchResponse.results.length > 0) {
    const formatted = searchResponse.results
      .map((r, i) => `${i + 1}. ${r.title}\n   URL: ${r.url}\n   Snippet: ${r.snippet}`)
      .join("\n");
    toolContextBlocks.push(
      `[Live Web Search Results via ${searchResponse.provider}]\n${formatted}`
    );
  }
  if (sandboxListing) {
    const fileList =
      sandboxListing.files.length > 0
        ? sandboxListing.files.map((f) => `- ${f.path} (${f.size} B)`).join("\n")
        : "(empty sandbox folder)";
    toolContextBlocks.push(
      `[Sandbox Coding Folder: ${context.activeWorkspace.slug}]\n${fileList}`
    );
  }

  try {
    const basePrompt = buildSuperMasterSystemPrompt(
      locale,
      mode,
      plan.delegations,
      plan.requiresApproval
    );
    const voiceHint = voiceReply
      ? locale === "bn"
        ? "ব্যবহারকারী এখন আপনার উত্তর ভয়েসে শুনছেন। তাই উত্তরটি সংক্ষিপ্ত, স্বাভাবিক, বাংলায় ও সরাসরি কাজের মতো করে দিন (অতিরিক্ত মার্কডাউন বা দীর্ঘ তালিকা এড়িয়ে চলুন)।"
        : "The user is listening via voice. Keep your reply concise, natural, and conversational without heavy markdown."
      : "";
    const systemPromptParts = [basePrompt, voiceHint, ...toolContextBlocks].filter(Boolean);
    const systemPrompt = systemPromptParts.join("\n\n");

    const conversationHistory = [
      ...history.slice(-10).map((m) => ({ role: m.role, content: m.content })),
      { role: "user" as const, content: command },
    ];

    // `completeForWorkspace()` uses BYOK first, else performs an atomic zero-cache DB quota increment
    const completion = await completeForWorkspace(workspaceId, {
      systemPrompt,
      history: conversationHistory,
      taskComplexity: plan.complexity,
      maxTokens: voiceReply ? 450 : 750,
      timeoutMs: 25000,
    });

    const refreshedAccess =
      access.effectiveSource === "admin_system"
        ? await getWorkspaceAiAccessLive(workspaceId)
        : access;

    return NextResponse.json({
      ok: true,
      reply: completion.text,
      delegations: plan.delegations,
      requiresApproval: plan.requiresApproval,
      complexity: plan.complexity,
      routingMeta: completion.routingMeta ?? null,
      keySource: access.effectiveSource,
      allowAdminApi: refreshedAccess.allowAdminApi,
      usedToday: refreshedAccess.usedToday,
      dailyAiQuota: refreshedAccess.dailyAiQuota,
      webSearch: searchResponse,
      sandboxFiles: sandboxListing?.files ?? [],
      mode,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "AI_REQUEST_FAILED";
    const isDisabled = message.includes("ADMIN_API_DISABLED");
    const isQuota = message.includes("DAILY_QUOTA_EXCEEDED");
    return NextResponse.json(
      {
        error: isDisabled
          ? "ADMIN_API_DISABLED"
          : isQuota
            ? "DAILY_QUOTA_EXCEEDED"
            : "AI_REQUEST_FAILED",
        delegations: plan.delegations,
        requiresApproval: plan.requiresApproval,
        webSearch: searchResponse,
        sandboxFiles: sandboxListing?.files ?? [],
        message,
      },
      { status: isDisabled ? 403 : isQuota ? 429 : 502 }
    );
  }
}
