import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSession } from "@/lib/auth/session";
import { getActiveWorkspaceContext, requireWorkspaceRole } from "@/lib/auth/tenant";
import { completeForWorkspace } from "@/lib/ai/provider";
import { getWorkspaceAiAccessLive } from "@/lib/ai/admin-api-access";
import { buildSuperMasterSystemPrompt, planDelegations } from "@/lib/ai/hierarchical-agent";
import { buildWorkspaceBusinessSnapshot } from "@/lib/ai/workspace-snapshot";
import { queueDesktopQuickAction } from "@/lib/ai/desktop-quick-task";
import { detectPcQuickAction, detectSpeechLocale, extractSearchQuery } from "@/lib/voice/assistant-speech";
import { runLiveWebSearch, type WebSearchResponse } from "@/lib/ai/tools/web-search";
import { listSandboxFiles } from "@/lib/ai/tools/sandbox-coding";

const AttachmentSchema = z.object({
  kind: z.enum(["image", "text_file"]),
  name: z.string().trim().min(1).max(160),
  mimeType: z.string().trim().min(3).max(100),
  dataUrl: z
    .string()
    .max(4_000_000)
    .refine((v) => /^data:image\/[a-zA-Z0-9.+-]+;base64,/.test(v), "Invalid image dataUrl")
    .optional(),
  textContent: z.string().max(12_500).optional(),
});

const CommandSchema = z
  .object({
    command: z.string().trim().max(2000).default(""),
    mode: z.enum(["local", "call"]).default("local"),
    locale: z.enum(["bn", "en"]).default("bn"),
    voiceReply: z.boolean().optional(),
    attachments: z.array(AttachmentSchema).max(4).optional(),
    history: z
      .array(
        z.object({
          role: z.enum(["user", "assistant"]),
          content: z.string().trim().min(1).max(2000),
        })
      )
      .max(12)
      .optional(),
  })
  .superRefine((val, ctx) => {
    const hasCmd = val.command.trim().length > 0;
    const hasAtt = Array.isArray(val.attachments) && val.attachments.length > 0;
    if (!hasCmd && !hasAtt) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Provide a command or at least one attachment.",
        path: ["command"],
      });
    }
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
  try {
    await requireWorkspaceRole(session.userId, workspaceId, ["owner", "admin", "agent"]);
  } catch {
    return NextResponse.json({ error: "FORBIDDEN" }, { status: 403 });
  }

  const body = await request.json().catch(() => ({}));
  const parsed = CommandSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "INVALID_INPUT", details: parsed.error.flatten() }, { status: 400 });
  }

  const { command: rawCommand, mode, locale, voiceReply, attachments = [], history = [] } = parsed.data;
  const imageAttachments = attachments.filter((a) => a.kind === "image" && Boolean(a.dataUrl));
  const textAttachments = attachments.filter((a) => a.kind === "text_file" && Boolean(a.textContent));
  const hasAttachments = imageAttachments.length > 0 || textAttachments.length > 0;
  const command =
    rawCommand.trim() ||
    (locale === "bn"
      ? imageAttachments.length > 0
        ? "এই ছবিটি/স্ক্রিনশটটি ভালো করে দেখে বলো কী আছে এবং আমি কী সাহায্য করতে পারি।"
        : "সংযুক্ত ফাইলটি পড়ে মূল বিষয় ও সমাধান সংক্ষেপে বলো।"
      : imageAttachments.length > 0
        ? "Inspect this attached image/screenshot and explain clearly what you see and how to help."
        : "Review the attached file and summarize key findings.");

  const detectedLang = detectSpeechLocale(command, locale);
  const replyLocale: "bn" | "en" = detectedLang === "bn" ? "bn" : "en";

  // 1. Direct Intent -> Real PC Task Bridge ("গুগল খোলো", "Instagram open koro", "YouTube kholo")
  // Skip when the user explicitly attached an image/file to show the AI.
  const quickAction = !hasAttachments ? detectPcQuickAction(command) : null;
  if (quickAction) {
    try {
      const queued = await queueDesktopQuickAction({
        workspaceId,
        userId: session.userId,
        action: quickAction,
        audioMode: mode,
        locale: replyLocale,
      });
      const baseReply = replyLocale === "bn" ? quickAction.replyBn : quickAction.replyEn;
      const companionHint = queued.killSwitchActive
        ? replyLocale === "bn"
          ? " (নোট: আপনার পিসিতে Kill Switch চালু আছে — /assistant বা টার্মিনালে `resume` করে চালু করুন।)"
          : " (Note: PC Kill Switch is active — resume it in /assistant or terminal.)"
        : !queued.deviceOnline
          ? replyLocale === "bn"
            ? " (নোট: `companion.mjs` এখন অফলাইন — পিসিতে চালু করলেই সাথে সাথে ব্রাউজারে খুলে যাবে!)"
            : " (Note: PC companion is offline — start companion.mjs to execute immediately.)"
          : "";

      return NextResponse.json({
        ok: true,
        reply: `${baseReply}${companionHint}`,
        detectedLang,
        pcTask: queued.task,
        pcDeviceOnline: queued.deviceOnline,
        delegations: [
          {
            agentId: "desktop_control",
            reason:
              replyLocale === "bn"
                ? `সরাসরি পিসি টাস্ক কিউ হয়েছে: ${quickAction.command}`
                : `Queued desktop task: ${quickAction.command}`,
            requiresApproval: queued.task.requiresApproval,
          },
        ],
        requiresApproval: queued.task.requiresApproval,
        complexity: "fast",
        webSearch: null,
        sandboxFiles: [],
        mode,
      });
    } catch (err) {
      return NextResponse.json(
        {
          error: "PC_TASK_FAILED",
          message: err instanceof Error ? err.message : "Failed to queue PC task",
        },
        { status: 500 }
      );
    }
  }

  const plan = planDelegations(command, replyLocale);

  // 2. Run lightweight Phase 2 sub-agent tools + live business snapshot in parallel (zero extra AI key needed!)
  const extractedQuery = extractSearchQuery(command);
  const explicitWebSearchCue =
    /\b(search|google|internet|web|news|weather|price|rate|latest|today)\b|(সার্চ|খোঁজ|খুঁজে|খবর|দাম|রেট|আবহাওয়া|গুগল|ইন্টারনেট|সর্বশেষ|सर्च|खोजो|ابحث)/i.test(
      command
    );
  const wantsSearch = Boolean(extractedQuery) || (!hasAttachments && explicitWebSearchCue);
  const wantsCoding = plan.delegations.some((d) => d.agentId === "coding_studio");
  const wantsBusinessData =
    !extractedQuery &&
    /(অর্ডার|order|বিক্রি|সেল|revenue|পণ্য|প্রোডাক্ট|product|দাম|স্টক|stock|চ্যাট|মেসেজ|কাস্টমার|পেন্ডিং|pending|ব্যবসা|রিপোর্ট|আজকের|summary|approval|অনুমোদন)/i.test(
      command
    );
  const searchQuery = extractedQuery || command;

  const [access, searchResponse, sandboxListing, businessSnapshot] = await Promise.all([
    getWorkspaceAiAccessLive(workspaceId),
    wantsSearch && !wantsBusinessData
      ? runLiveWebSearch(searchQuery, 5)
      : Promise.resolve<WebSearchResponse | null>(null),
    wantsCoding ? listSandboxFiles(context.activeWorkspace.slug).catch(() => null) : Promise.resolve(null),
    buildWorkspaceBusinessSnapshot(workspaceId, context.activeWorkspace.name, replyLocale),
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
  if (businessSnapshot) {
    toolContextBlocks.push(businessSnapshot);
  }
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
      replyLocale,
      mode,
      plan.delegations,
      plan.requiresApproval
    );
    const voiceHint = voiceReply
      ? "The user is listening via voice. Keep your reply concise (1-3 natural conversational sentences) in the EXACT same language the user used, without heavy markdown."
      : "";
    const autoLangHint =
      `AUTO-LANGUAGE RULE (STRICT): The user's message language is detected as "${detectedLang}". Reply 100% naturally in the EXACT same language as the user's latest message (Bengali, Banglish, English, Hindi, Urdu, Arabic, Spanish, French, Tamil, Chinese, etc.) — NEVER mix in words from another language unless the user did.`;
    const systemPromptParts = [basePrompt, autoLangHint, voiceHint, ...toolContextBlocks].filter(Boolean);
    const systemPrompt = systemPromptParts.join("\n\n");

    const fileBlocks = textAttachments
      .map((f) => `[Attached File: ${f.name}]\n\`\`\`\n${(f.textContent || "").slice(0, 12_000)}\n\`\`\``)
      .join("\n\n");
    const combinedUserText = fileBlocks ? `${command}\n\n${fileBlocks}` : command;

    const currentUserMessage =
      imageAttachments.length > 0
        ? {
            role: "user" as const,
            content: [
              { type: "text" as const, text: combinedUserText },
              ...imageAttachments.map((img) => ({
                type: "image" as const,
                image: img.dataUrl as string,
              })),
            ],
          }
        : { role: "user" as const, content: combinedUserText };

    const conversationHistory = [
      ...history.slice(-10).map((m) => ({ role: m.role, content: m.content })),
      currentUserMessage,
    ];

    // `completeForWorkspace()` uses BYOK first, else performs an atomic zero-cache DB quota increment
    const completion = await completeForWorkspace(workspaceId, {
      systemPrompt,
      history: conversationHistory,
      taskComplexity: imageAttachments.length > 0 ? "power" : plan.complexity,
      requireVision: imageAttachments.length > 0,
      maxTokens: voiceReply ? 450 : 900,
      timeoutMs: imageAttachments.length > 0 ? 35000 : 25000,
    });

    if (completion.failed) {
      const diag = completion.errorMessage || "AI_MODELS_FAILED";
      const isQuota = /429|quota|resource_exhausted|rate limit/i.test(diag);
      return NextResponse.json(
        {
          error: isQuota ? "DAILY_QUOTA_EXCEEDED" : "AI_REQUEST_FAILED",
          delegations: plan.delegations,
          requiresApproval: plan.requiresApproval,
          webSearch: searchResponse,
          sandboxFiles: sandboxListing?.files ?? [],
          message:
            locale === "bn"
              ? isQuota
                ? "আপনার AI API Key-এর কোটা/লিমিট শেষ হয়ে গেছে। Settings থেকে নতুন বা ব্যাকআপ API Key যোগ করুন।"
                : `এই মুহূর্তে AI থেকে উত্তর পাওয়া যায়নি (${diag.slice(0, 100)})। Settings থেকে API Key যাচাই করুন।`
              : isQuota
                ? "Your AI API key quota has been reached. Add a backup key under Settings."
                : `AI request failed (${diag.slice(0, 100)}). Verify your API key in Settings.`,
        },
        { status: isQuota ? 429 : 502 }
      );
    }

    const refreshedAccess =
      access.effectiveSource === "admin_system"
        ? await getWorkspaceAiAccessLive(workspaceId)
        : access;

    return NextResponse.json({
      ok: true,
      reply: completion.text,
      detectedLang,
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
