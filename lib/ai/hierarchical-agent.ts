import type { TaskComplexity } from "@/lib/ai/provider";

/**
 * Single-API Hierarchical Multi-Agent Registry
 *
 * All 5 specialized sub-agents share ONE workspace API key (BYOK) —
 * no extra servers or duplicate models needed (optimized for i5-4670 / 8GB RAM).
 * The Super Master Agent (Orchestrator) decomposes each command, assigns
 * sub-agent(s), checks whether user approval is required, and synthesizes
 * the final answer.
 */

export type SubAgentId =
  | "web_search"
  | "desktop_control"
  | "coding_studio"
  | "media_video"
  | "comm_approval";

export interface SubAgentSpec {
  id: SubAgentId;
  titleBn: string;
  titleEn: string;
  descBn: string;
  descEn: string;
  phaseBn: string;
  phaseEn: string;
  complexity: TaskComplexity;
  requiresApprovalForActions: boolean;
}

export const SUB_AGENTS: readonly SubAgentSpec[] = [
  {
    id: "web_search",
    titleBn: "ওয়েব সার্চ এজেন্ট",
    titleEn: "Web Search Agent",
    descBn: "ইন্টারনেট থেকে লাইভ তথ্য খুঁজে এনে রিপোর্ট দেয়",
    descEn: "Gathers live information from the web with zero heavy DB",
    phaseBn: "Phase 2",
    phaseEn: "Phase 2",
    complexity: "fast",
    requiresApprovalForActions: false,
  },
  {
    id: "desktop_control",
    titleBn: "ডেস্কটপ ভিশন ও কন্ট্রোল",
    titleEn: "Desktop Vision & Control",
    descBn: "720p JPEG স্ক্রিন দেখে মাউস, কিবোর্ড ও অ্যাপ নিয়ন্ত্রণ",
    descEn: "720p JPEG vision with on-demand browser/mouse/keyboard control",
    phaseBn: "Phase 3",
    phaseEn: "Phase 3",
    complexity: "power",
    requiresApprovalForActions: true,
  },
  {
    id: "coding_studio",
    titleBn: "কোডিং ও স্টুডিও এজেন্ট",
    titleEn: "Coding & Studio Agent",
    descBn: "স্যান্ডবক্স ফোল্ডারে কোড/সফটওয়্যার তৈরি ও এরর ফিক্স",
    descEn: "Creates, builds, and fixes code inside a sandboxed folder",
    phaseBn: "Phase 2",
    phaseEn: "Phase 2",
    complexity: "power",
    requiresApprovalForActions: true,
  },
  {
    id: "media_video",
    titleBn: "মিডিয়া ও ভিডিও এজেন্ট",
    titleEn: "Media & Video Agent",
    descBn: "ভিডিও এডিটিং, সাবটাইটেল ও ফাইল প্রসেসিং (লোকাল-ফার্স্ট)",
    descEn: "Handles local-first video editing, subtitles, and file tasks",
    phaseBn: "Phase 3",
    phaseEn: "Phase 3",
    complexity: "balanced",
    requiresApprovalForActions: false,
  },
  {
    id: "comm_approval",
    titleBn: "যোগাযোগ ও অনুমোদন এজেন্ট",
    titleEn: "Comm & Approval Agent",
    descBn: "৪-ধাপের কল/পুশ ফলব্যাক ও ঝুঁকিপূর্ণ কাজের অনুমতি গ্রহণ",
    descEn: "Runs the 4-step call/push fallback and approval gates",
    phaseBn: "Phase 4",
    phaseEn: "Phase 4",
    complexity: "fast",
    requiresApprovalForActions: true,
  },
] as const;

export interface AgentDelegation {
  agentId: SubAgentId;
  reason: string;
  requiresApproval: boolean;
}

const KEYWORD_RULES: Array<{ id: SubAgentId; pattern: RegExp; bn: string; en: string }> = [
  {
    id: "web_search",
    pattern: /search|google|সার্চ|খোঁজ|খবর|দাম|রেট|internet|web|news|weather|আবহাওয়া|গুগল/i,
    bn: "লাইভ তথ্য খোঁজা ও যাচাই করার জন্য",
    en: "To gather and verify live web information",
  },
  {
    id: "desktop_control",
    pattern: /screen|mouse|keyboard|click|browser|chrome|open app|স্ক্রিন|মাউস|কিবোর্ড|ব্রাউজার|অ্যাপ|খোলো|ক্লিক/i,
    bn: "পিসির স্ক্রিন/অ্যাপ নিয়ন্ত্রণের জন্য (অনুমোদন ও desktop-helper প্রয়োজন)",
    en: "For PC screen/app control (requires desktop-helper & safety gate)",
  },
  {
    id: "coding_studio",
    pattern: /code|app|software|website|bug|fix|build|কোড|সফটওয়্যার|ওয়েবসাইট|অ্যাপ বানা|বাগ|ফিক্স|স্ক্রিপ্ট/i,
    bn: "কোড তৈরি, পরিকল্পনা ও ফিক্স করার জন্য",
    en: "To architect, write, and fix code inside the sandbox",
  },
  {
    id: "media_video",
    pattern: /video|edit|subtitle|clip|audio|thumbnail|ভিডিও|এডিট|সাবটাইটেল|ক্লিপ|থাম্বনেইল|অডিও/i,
    bn: "মিডিয়া ও ভিডিও প্রসেসিং পরিকল্পনার জন্য",
    en: "For local-first video editing and media workflow",
  },
  {
    id: "comm_approval",
    pattern: /call|message|send|sms|whatsapp|email|notify|approve|কল|মেসেজ|পাঠাও|হোয়াটসঅ্যাপ|ইমেইল|অনুমতি|ফোন/i,
    bn: "মেসেজ/কল পাঠানোর আগে স্পষ্ট অনুমোদন নেওয়ার জন্য",
    en: "To handle calls/messages and require explicit user approval",
  },
];

const SENSITIVE_ACTION_PATTERN =
  /delete|remove|pay|transfer|send|post|publish|buy|ডিলিট|মুছো|পেমেন্ট|টাকা|পাঠাও|পোস্ট|সাবমিট|কেনা|মেসেজ পাঠ/i;

/**
 * Lightweight deterministic router that runs locally with zero extra API calls,
 * picking the sub-agent(s) and risk level before invoking the single BYOK key.
 */
export function planDelegations(
  command: string,
  locale: "bn" | "en"
): { delegations: AgentDelegation[]; requiresApproval: boolean; complexity: TaskComplexity } {
  const matched: AgentDelegation[] = [];
  const sensitive = SENSITIVE_ACTION_PATTERN.test(command);

  for (const rule of KEYWORD_RULES) {
    if (rule.pattern.test(command)) {
      const spec = SUB_AGENTS.find((a) => a.id === rule.id);
      matched.push({
        agentId: rule.id,
        reason: locale === "bn" ? rule.bn : rule.en,
        requiresApproval: Boolean(sensitive || spec?.requiresApprovalForActions),
      });
    }
  }

  if (matched.length === 0) {
    matched.push({
      agentId: "web_search",
      reason:
        locale === "bn"
          ? "সাধারণ প্রশ্ন/পরিকল্পনা — Super Master নিজেই সমন্বয় করবে"
          : "General query/planning coordinated by the Super Master",
      requiresApproval: sensitive,
    });
  }

  const requiresApproval = sensitive || matched.some((m) => m.requiresApproval);
  const complexity: TaskComplexity = matched.some((m) => m.agentId === "coding_studio" || m.agentId === "desktop_control")
    ? "power"
    : matched.some((m) => m.agentId === "media_video")
      ? "balanced"
      : "fast";

  return { delegations: matched, requiresApproval, complexity };
}

export function buildSuperMasterSystemPrompt(
  locale: "bn" | "en",
  mode: "local" | "call",
  delegations: AgentDelegation[],
  requiresApproval: boolean
): string {
  const assignedList = delegations
    .map((d) => `- ${d.agentId}: ${d.reason}${d.requiresApproval ? " [APPROVAL REQUIRED]" : ""}`)
    .join("\n");

  if (locale === "bn") {
    return [
      "আপনি Omnichat-এর Super Master AI Orchestrator (হায়ারার্কিকাল মাল্টি-এজেন্ট সিস্টেম)।",
      "আপনি একটিই API Key ব্যবহার করে ৫টি স্পেশালাইজড সাব-এজেন্ট (Web Search, Desktop Vision & Control, Coding & Studio, Media/Video, Communication & Approval)-কে সমন্বয় করেন।",
      `বর্তমান অডিও মোড: ${mode === "call" ? "CALL MODE (পিসির লোকাল মাইক হার্ড-মিউট)" : "LOCAL MODE (পিসির সামনে লোকাল মাইক)"}।`,
      `সক্রিয় সাব-এজেন্ট প্ল্যান:\n${assignedList}`,
      requiresApproval
        ? "সতর্কতা: এই অনুরোধে সংবেদনশীল কাজ থাকতে পারে। কখনোই কাজটা নিজে থেকে সম্পন্ন হয়েছে বলে দাবি করবেন না; স্পষ্টভাবে ইউজারের অনুমোদন (হ্যাঁ/না) চাইবেন।"
        : "সৎ নিয়ম: Phase 1-এ পিসি মাউস/কিবোর্ড কন্ট্রোল (Phase 3), লাইভ ওয়েব সার্চ টুল (Phase 2) ও রিমোট কল (Phase 4) এখনো যুক্ত হয়নি — কোনো ভুয়া অ্যাকশন সম্পন্ন হয়েছে দাবি করবেন না।",
      "সংক্ষিপ্ত, পরিষ্কার, সহজ বাংলায় ধাপে ধাপে কর্মপরিকল্পনা ও উত্তর দিন।",
    ].join("\n\n");
  }

  return [
    "You are Omnichat's Super Master AI Orchestrator in a hierarchical multi-agent system.",
    "You share ONE API key across 5 specialized sub-agents: Web Search, Desktop Vision & Control, Coding & Studio, Media/Video, and Communication & Approval.",
    `Active audio mode: ${mode === "call" ? "CALL MODE (PC local mic hard-muted)" : "LOCAL MODE (local mic active)"}.`,
    `Planned sub-agent delegations:\n${assignedList}`,
    requiresApproval
      ? "Safety rule: this request may involve sensitive actions. Never claim the action has been executed; explicitly ask the user for approval (Yes/No)."
      : "Honesty rule: Phase 1 does not yet execute PC mouse/keyboard control (Phase 3), live web search tools (Phase 2), or outbound calls (Phase 4). Never pretend unbuilt hardware actions ran.",
    "Give a concise, clear, step-by-step response and plan.",
  ].join("\n\n");
}
