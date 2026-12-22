import { NextRequest, NextResponse } from "next/server";
import { generateText, stepCountIs, type ModelMessage } from "ai";
import { createAnthropic } from "@ai-sdk/anthropic";
import { createOpenAI } from "@ai-sdk/openai";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createGroq } from "@ai-sdk/groq";
import { createMistral } from "@ai-sdk/mistral";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { getSession } from "@/lib/auth/session";
import { getActiveWorkspaceContext } from "@/lib/auth/tenant";
import { aiAgents } from "@/db/schema.ai";
import { withTenantContext } from "@/lib/db/rls-context";
import {
  getWorkspaceProviderKeys,
  PROVIDER_REGISTRY,
  PROVIDER_TIER_MODELS,
  rankWorkspaceKeysForTask,
  type AiProviderName,
  type TaskComplexity,
  type WorkspaceKeyRecord,
} from "@/lib/ai/provider";
import {
  buildOperatorTools,
  type CreatedFileRecord,
  type ExecutedActionRecord,
} from "@/lib/ai/operator-tools";
import type { LocalFileInfo } from "@/lib/agent-studio/workspace-files";
import type { VideoPublishResult } from "@/lib/social/video-publisher";
import type { ConnectLink } from "@/lib/social/connect-guides";

export const runtime = "nodejs";
export const maxDuration = 120;

const MAX_IMAGE_DATA_URL_LEN = 5_500_000; // ~4MB binary image limit

const ImageAttachmentSchema = z.object({
  dataUrl: z
    .string()
    .max(MAX_IMAGE_DATA_URL_LEN)
    .refine((v) => /^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(v), {
      message: "শুধুমাত্র PNG, JPG, WEBP বা GIF ছবি সমর্থিত।",
    }),
  name: z.string().max(120).optional(),
});

const MarkedRegionSchema = z.object({
  xPct: z.number().min(0).max(100),
  yPct: z.number().min(0).max(100),
  wPct: z.number().min(0.1).max(100),
  hPct: z.number().min(0.1).max(100),
  note: z.string().max(300).optional(),
});

const FileAttachmentSchema = z.object({
  name: z.string().min(1).max(160),
  studioPath: z.string().max(300).optional(),
  category: z.string().max(40).optional(),
  mimeType: z.string().max(120).optional(),
  size: z.number().nonnegative().optional(),
  textContent: z.string().max(60_000).optional(),
  markedRegions: z.array(MarkedRegionSchema).max(10).optional(),
});

const CommandSchema = z.object({
  messages: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        content: z.string().max(12_000),
        images: z.array(ImageAttachmentSchema).max(4).optional(),
        files: z.array(FileAttachmentSchema).max(10).optional(),
      })
    )
    .min(1)
    .max(30),
});

function buildModel(provider: AiProviderName, apiKey: string, modelId: string) {
  switch (provider) {
    case "anthropic":
      return createAnthropic({ apiKey })(modelId);
    case "openai":
      return createOpenAI({ apiKey })(modelId);
    case "google":
      return createGoogleGenerativeAI({ apiKey })(modelId);
    case "groq":
      return createGroq({ apiKey })(modelId);
    case "mistral":
      return createMistral({ apiKey })(modelId);
    case "deepseek":
      return createOpenAI({ apiKey, baseURL: "https://api.deepseek.com/v1" })(modelId);
    case "together":
      return createOpenAI({ apiKey, baseURL: "https://api.together.xyz/v1" })(modelId);
    case "openrouter":
      return createOpenAI({ apiKey, baseURL: "https://openrouter.ai/api/v1" })(modelId);
    default:
      throw new Error(`Unsupported AI provider: ${provider}`);
  }
}

function isVisionCapable(provider: AiProviderName, modelId: string): boolean {
  const m = modelId.toLowerCase();
  if (provider === "google" || provider === "anthropic" || provider === "openai") return true;
  if (provider === "openrouter") return true;
  if (provider === "groq" && (m.includes("vision") || m.includes("llama-4"))) return true;
  if (provider === "mistral" && m.includes("pixtral")) return true;
  return false;
}

/**
 * Converts client chat history into AI SDK v7 ModelMessage[] with real multimodal
 * image parts AND structured attached file context (studio paths, video metadata, code/docs).
 */
function toModelMessages(
  input: z.infer<typeof CommandSchema>["messages"]
): ModelMessage[] {
  return input.map((m) => {
    if (m.role === "assistant") {
      return {
        role: "assistant" as const,
        content: m.content.trim() || "—",
      };
    }

    const fileNotes: string[] = [];
    for (const f of m.files ?? []) {
      const regionNote =
        f.markedRegions && f.markedRegions.length > 0
          ? ` | markedRegions: ${JSON.stringify(f.markedRegions)}`
          : "";
      const header = `[সংযুক্ত ফাইল: "${f.name}" | ধরন: ${f.category ?? "file"}${
        f.studioPath ? ` | studioPath: "${f.studioPath}"` : ""
      }${typeof f.size === "number" ? ` | সাইজ: ${Math.round(f.size / 1024)} KB` : ""}${regionNote}]`;
      if (f.textContent?.trim()) {
        fileNotes.push(`${header}\n\`\`\`\n${f.textContent.slice(0, 30_000)}\n\`\`\``);
      } else {
        fileNotes.push(header);
      }
    }

    const baseText = m.content.trim() || (fileNotes.length > 0 ? "সংযুক্ত ফাইলগুলো বিশ্লেষণ করে প্রয়োজনীয় কাজ করুন।" : "এই বিষয়ে সাহায্য করুন।");
    const combinedText = fileNotes.length > 0 ? `${baseText}\n\n${fileNotes.join("\n\n")}` : baseText;

    const imgs = m.images ?? [];
    if (imgs.length === 0) {
      return {
        role: "user" as const,
        content: combinedText,
      };
    }

    const parts: Array<
      | { type: "text"; text: string }
      | { type: "image"; image: string }
    > = [{ type: "text", text: combinedText }];
    for (const img of imgs) {
      parts.push({ type: "image", image: img.dataUrl });
    }
    return {
      role: "user" as const,
      content: parts,
    };
  });
}

/**
 * Advanced Multimodal Autonomous Command Agent API.
 * Supports:
 * - Business operations (orders, products, leads, knowledge, permissions, AI agents)
 * - Real video auto-publishing to Facebook, YouTube, WhatsApp, and TikTok APIs
 * - Local folder scanning for videos/media
 * - Full Agent File Studio (upload, inspect, customize, edit, delete files)
 * - Autonomous multi-file software builder (create_software_project)
 * - Custom webhooks & persistent standing instructions
 */
export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) {
    return NextResponse.json({ error: "No workspace found" }, { status: 404 });
  }

  const body = await req.json().catch(() => ({}));
  const parsed = CommandSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "invalid_payload",
        message: "অনুগ্রহ করে বৈধ বার্তা, ছবি (PNG/JPG/WEBP, সর্বোচ্চ ৪MB) বা ফাইল রেফারেন্স পাঠান।",
      },
      { status: 400 }
    );
  }

  const hasAnyImages = parsed.data.messages.some((m) => (m.images?.length ?? 0) > 0);
  const workspace = context.activeWorkspace;

  // Load saved standing custom instructions for this workspace if any
  let savedInstructions = "";
  try {
    const [agentRow] = await withTenantContext(workspace.id, (tx) =>
      tx
        .select({ systemInstructions: aiAgents.systemInstructions })
        .from(aiAgents)
        .where(eq(aiAgents.workspaceId, workspace.id))
        .limit(1)
    );
    savedInstructions = agentRow?.systemInstructions?.trim() ?? "";
  } catch {
    // Non-fatal
  }

  // Load ALL active AI keys for automatic tier-ranked cross-provider routing & failover
  const candidateKeys: WorkspaceKeyRecord[] = [
    ...(await getWorkspaceProviderKeys(workspace.id)),
  ];
  const gKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
  const oKey = process.env.OPENAI_API_KEY;
  const grKey = process.env.GROQ_API_KEY;
  if (gKey) candidateKeys.push({ id: "env-google", provider: "google", apiKey: gKey, model: "gemini-flash-lite-latest" });
  if (oKey) candidateKeys.push({ id: "env-openai", provider: "openai", apiKey: oKey, model: "gpt-4o-mini" });
  if (grKey) candidateKeys.push({ id: "env-groq", provider: "groq", apiKey: grKey, model: "llama-3.3-70b-versatile" });

  if (candidateKeys.length === 0) {
    return NextResponse.json(
      {
        error: "no_api_key",
        message: "কমান্ড এজেন্ট ব্যবহার করতে আগে Settings → AI Provider থেকে একটি AI API Key যোগ করুন।",
      },
      { status: 428 }
    );
  }

  // Choose routing tier automatically based on the user's latest prompt & attachments
  const latestUserMsg = [...parsed.data.messages].reverse().find((m) => m.role === "user");
  const latestText = latestUserMsg?.content || "";
  const isPowerTask =
    hasAnyImages ||
    (latestUserMsg?.files?.length ?? 0) > 0 ||
    /(সফটওয়্যার|software|app|অ্যাপ|code|কোড|ওয়েবসাইট|website|dashboard|ভিডিও|video|এডিট|edit|অ্যাড|campaign|পাবলিশ|publish|অর্ডার)/i.test(
      latestText
    ) ||
    latestText.length > 200;
  const routingTier: TaskComplexity = isPowerTask
    ? "power"
    : latestText.trim().length < 50
    ? "fast"
    : "balanced";
  const rankedKeys = rankWorkspaceKeysForTask(candidateKeys, routingTier, hasAnyImages);

  const executedActions: ExecutedActionRecord[] = [];
  const createdFiles: CreatedFileRecord[] = [];
  const publishResults: VideoPublishResult[] = [];
  const scannedFiles: LocalFileInfo[] = [];
  const connectLinks: ConnectLink[] = [];

  const tools = buildOperatorTools({
    workspaceId: workspace.id,
    workspaceName: workspace.name,
    userId: session.userId,
    userEmail: session.email,
    role: workspace.role,
    executedActions,
    createdFiles,
    publishResults,
    scannedFiles,
    connectLinks,
  });

  const systemPrompt = [
    `আপনি "${workspace.name}"-এর একজন উন্নত, স্বয়ংক্রিয় AI কমান্ড এজেন্ট, সফটওয়্যার বিল্ডার ও সোশ্যাল মিডিয়া অটোমেশন অপারেটর।`,
    ``,
    `আপনার প্রধান সক্ষমতাসমূহ:`,
    `1. সরাসরি কানেক্ট গাইড ও ১-ক্লিক লিংক:`,
    `   • ব্যবহারকারী যখনই প্রশ্ন করবেন "আমি YouTube / Facebook / Instagram / WhatsApp / TikTok / Telegram / AI Key / Voice / Website কীভাবে কানেক্ট করবো?" বা "লিংক দাও", অবশ্যই 'get_connect_guide' টুল কল করুন!`,
    `   • এরপর বাংলায় সহজ ধাপে ধাপে বলে দিন কোন পেজ থেকে কোথায় গিয়ে Continue/Accept চাপলে অটোমেটিক্যালি কানেক্ট হয়ে যাবে — আপনার টুল-দেওয়া লিংকগুলো চ্যাটে ক্লিকেবল বাটন হিসেবে দেখানো হবে।`,
    `   • একক AI Key নিয়ম: মনে করিয়ে দিন যে পুরো AI এজেন্ট (চ্যাট, সফটওয়্যার তৈরি, ইনবক্স বট, ভয়েস) Settings-এর মাত্র ১টি AI API Key দিয়েই চলে! আর YouTube/Facebook/TikTok/WhatsApp-এর OAuth কানেকশন শুধু ওই অ্যাকাউন্টে ভিডিও/মেসেজ পোস্ট করার অনুমতি।`,
    `2. ভিডিও অটো-আপলোড (Facebook Page, YouTube Data API v3, WhatsApp Business Cloud API, TikTok Content Posting API v2):`,
    `   • ব্যবহারকারী কোনো ফোল্ডার পথ বললে আগে 'scan_local_folder' দিয়ে ভিডিও খুঁজে বের করুন।`,
    `   • সংযুক্ত ভিডিও থাকলে সেটির 'studioPath' ব্যবহার করুন ('sourceType: "studio"')।`,
    `   • আপলোড করার আগে প্রয়োজন হলে 'list_social_publish_channels' দিয়ে দেখুন কোন API চালু আছে। কোনোটা সংযুক্ত না থাকলে 'get_connect_guide' কল করে সরাসরি কানেক্ট লিংক দিন।`,
    `   • এরপর 'publish_video_to_platforms' কল করে বাস্তব API-তে আপলোড করুন।`,
    `   • কখনো ভুয়া "আপলোড সফল" বলবেন না — প্রতিটি প্ল্যাটফর্মের আসল ফলাফল (published / not_connected / missing_recipient / failed এবং লিংক বা আসল ত্রুটি) স্পষ্টভাবে জানান।`,
    `3. ফাইল স্টুডিও ও কাস্টমাইজেশন:`,
    `   • 'list_studio_files', 'read_studio_file', 'write_studio_file', 'edit_studio_file', 'delete_studio_file' ব্যবহার করে যেকোনো ফাইল দেখা, যোগ করা, এডিট ও কাস্টমাইজ করুন।`,
    `4. ভয়েস ও টেক্সট ভিডিও/ছবি এডিটর (FFmpeg + AI Media Engine):`,
    `   • ভিডিও এডিট: 'edit_video' টুল দিয়ে ভিডিও কাট (trim), রিসাইজ (youtube_16_9 / shorts_9_16 / reels_9_16 / square_1_1), স্পিড বদল, মিউট, MP3 অডিও বের করা, থাম্বনেইল নেওয়া, টেক্সট বসানো, কালার অ্যাডজাস্ট, রোটেট ও কমপ্রেস করুন।`,
    `   • AI ভিডিও তৈরি (Google Flow/Veo ইঞ্জিন): 'generate_video_ai' টুল ব্যবহার করুন — এটি Settings-এর একই একটি Gemini API Key দিয়েই চলে।`,
    `   • ছবি এডিট ও মার্ক করা অংশ কাস্টমাইজেশন: ক্রপ/ব্লার/রিসাইজ/টেক্সট/রং-এর জন্য 'edit_image_basic'; আর কোনো ছবি নতুন করে তৈরি বা নির্দিষ্ট মার্ক করা কর্নার/অংশ AI দিয়ে বদলাতে 'edit_or_generate_image_ai' কল করুন (ব্যবহারকারী markedRegions দিলে হুবহু সেগুলো পাস করুন!)।`,
    `5. Facebook পোস্ট, কমেন্ট উত্তর, অর্ডার ও নিরাপদ পেইড অ্যাড অনুমোদন:`,
    `   • 'facebook_create_post' দিয়ে পেজে সরাসরি পোস্ট, 'facebook_list_comments' দিয়ে কমেন্ট দেখা এবং 'facebook_reply_comment' দিয়ে কমেন্টের উত্তর (পাবলিক + ইনবক্স DM) দিন।`,
    `   • 'create_order_as_owner' দিয়ে চ্যাট থেকেই নতুন অর্ডার তৈরি করুন।`,
    `   • পেইড অ্যাড / বুস্ট (Facebook, TikTok, YouTube): কখনো নিজে টাকা খরচ করবেন না — 'create_ad_campaign_draft' কল করে অনুমোদনের অপেক্ষায় ('অ্যাড ও অনুমোদন' ট্যাবে) রাখুন। ব্যবহারকারী দেখে Approve করলেই অফিসিয়াল API-তে যাবে।`,
    `   • ব্যাংক কার্ড / টাকা পাঠানো নিরাপত্তা (কঠোর নিয়ম): কখনো ব্যবহারকারীর ব্যাংক কার্ড নম্বর, CVV, PIN, বা কার্ডের ছবি গ্রহণ, সংরক্ষণ বা স্বয়ংক্রিয়ভাবে কোনো ওয়েবসাইটে সাবমিট করবেন না! টাকা/কার্ডের কথা বললে 'get_official_billing_links' কল করে Meta, Google ও TikTok-এর অফিসিয়াল নিরাপদ বিলিং লিংক দিন এবং স্পষ্টভাবে সতর্ক করুন।`,
    `6. সফটওয়্যার তৈরি (Autonomous Software Builder):`,
    `   • ব্যবহারকারী কোনো সফটওয়্যার, ওয়েব অ্যাপ, টুল, ক্যালকুলেটর, ড্যাশবোর্ড, অটোমেশন স্ক্রিপ্ট বা API বানাতে বললে শুধু মুখে কোড দেখিয়ে থেমে থাকবেন না — 'create_software_project' টুল কল করে সম্পূর্ণ, কার্যকর ও পরিচ্ছন্ন মাল্টি-ফাইল প্রজেক্ট সরাসরি স্টুডিওতে তৈরি ও সেভ করুন!`,
    `   • সম্ভব হলে স্বয়ংসম্পূর্ণ HTML/CSS/JS ('index.html') দিন যাতে ব্যবহারকারী স্টুডিও থেকেই সরাসরি Live Preview ও Download করতে পারেন। Python/Node/Next.js প্রজেক্ট চাইলে README.md সহ সম্পূর্ণ ফাইল দিন।`,
    `7. ব্যবসায়িক অপারেশন:`,
    `   • অর্ডার দেখা/আপডেট, প্রোডাক্ট যোগ/খোঁজা, লিড তৈরি, নলেজবেস শেখানো, চ্যানেল ও পারমিশন চেক, নতুন AI এজেন্ট তৈরি, অ্যাক্টিভিটি লগ দেখা, এবং 'get_billing_usage_summary' দিয়ে ওয়ালেট ব্যালেন্স ও আজকের খরচ জানানো।`,
    `8. যেকোনো কাস্টম নির্দেশনা ও ওয়েবহুক:`,
    `   • ব্যবহারকারী স্থায়ী কোনো নিয়ম মনে রাখতে বললে 'save_custom_instructions' দিয়ে সেভ করুন।`,
    `   • কোনো পাবলিক ওয়েবহুক বা এক্সটার্নাল API চালাতে বললে 'run_custom_webhook' ব্যবহার করুন।`,
    `9. নিরাপত্তা ও সততা:`,
    `   • কখনো কাল্পনিক তথ্য, ভুয়া দাম, বা নকল আপলোড লিংক বানাবেন না।`,
    `   • বর্তমান ইউজারের রোল: ${workspace.role} (${session.email})। শুধুমাত্র এই ওয়ার্কস্পেসের ডেটা নিয়েই কাজ করুন।`,
    savedInstructions
      ? `\n════ ব্যবহারকারীর স্থায়ী কাস্টম নির্দেশনা ════\n${savedInstructions}\n════════════════════════════════════════`
      : "",
  ]
    .filter(Boolean)
    .join("\n");

  const modelMessages = toModelMessages(parsed.data.messages);

  const attempts: Array<{ provider: AiProviderName; apiKey: string; modelId: string }> = [];
  for (const kr of rankedKeys) {
    const info = PROVIDER_REGISTRY.find((p) => p.id === kr.provider);
    const tierModels = PROVIDER_TIER_MODELS[kr.provider]?.[routingTier] ?? [];
    const primary =
      routingTier === "balanced" && kr.model
        ? kr.model
        : tierModels[0] ?? kr.model ?? info?.defaultModel ?? "gemini-flash-lite-latest";
    const pushIfOk = (m: string) => {
      if (hasAnyImages && !isVisionCapable(kr.provider, m)) return;
      if (!attempts.some((a) => a.provider === kr.provider && a.apiKey === kr.apiKey && a.modelId === m)) {
        attempts.push({ provider: kr.provider, apiKey: kr.apiKey, modelId: m });
      }
    };
    pushIfOk(primary);
    for (const tm of tierModels) pushIfOk(tm);
    if (kr.model) pushIfOk(kr.model);
    if (info?.defaultModel) pushIfOk(info.defaultModel);
  }

  if (attempts.length === 0 && hasAnyImages) {
    return NextResponse.json(
      {
        error: "vision_key_needed",
        message: "ছবি বুঝতে সক্ষম এমন একটি AI কী (যেমন Google Gemini, OpenAI GPT-4o বা Anthropic Claude) Settings পেজ থেকে যোগ করুন।",
      },
      { status: 428 }
    );
  }

  const deadlineAt = Date.now() + 95_000;
  let lastErr: unknown = null;

  for (const attempt of attempts) {
    const remaining = deadlineAt - Date.now();
    if (remaining <= 2000) break;
    try {
      const model = buildModel(attempt.provider, attempt.apiKey, attempt.modelId);
      const result = await generateText({
        model,
        system: systemPrompt,
        messages: modelMessages,
        tools,
        stopWhen: stepCountIs(12),
        maxOutputTokens: 4096,
        maxRetries: 0,
        abortSignal: AbortSignal.timeout(Math.min(remaining, 60_000)),
      });

      return NextResponse.json({
        reply:
          result.text.trim() ||
          (executedActions.length > 0
            ? "কাজটি সফলভাবে সম্পন্ন করেছি। নিচে বিস্তারিত দেখুন।"
            : "আমি আপনার নির্দেশনাটি পেয়েছি। দয়া করে আরেকটু স্পষ্ট করে বলবেন কীভাবে সাহায্য করতে পারি?"),
        executedActions,
        createdFiles,
        publishResults,
        scannedFiles,
        connectLinks,
        providerUsed: `${attempt.provider}:${attempt.modelId}`,
        routingTier,
      });
    } catch (err) {
      lastErr = err;
      if (executedActions.length > 0) {
        const lines = executedActions.map((a) => `• ${a.label}: ${a.summary}`).join("\n");
        return NextResponse.json({
          reply: `কাজগুলো সম্পন্ন করেছি:\n${lines}`,
          executedActions,
          createdFiles,
          publishResults,
          scannedFiles,
          connectLinks,
          providerUsed: `${attempt.provider}:${attempt.modelId}`,
          routingTier,
        });
      }
      console.warn(`[Command Agent] ${attempt.provider}:${attempt.modelId} failed, trying next key/model...`);
    }
  }

  console.error("Command Agent all keys/models failed:", lastErr);
  return NextResponse.json(
    {
      error: "agent_failed",
      message:
        "এই মুহূর্তে সংযুক্ত AI মডেলগুলো ব্যস্ত আছে বা কোটা শেষ। Settings থেকে আরেকটি ব্যাকআপ কী (যেমন Groq, OpenAI বা Gemini) যোগ করে রাখুন।",
      executedActions,
      createdFiles,
      publishResults,
      scannedFiles,
    },
    { status: 503 }
  );
}
