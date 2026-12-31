import type { AgentDelegation } from "@/lib/ai/hierarchical-agent";

export interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

export interface SpeechRecognitionResultLike {
  0: SpeechRecognitionAlternativeLike;
  isFinal: boolean;
}

export interface SpeechRecognitionEventLike {
  results: ArrayLike<SpeechRecognitionResultLike>;
}

export interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

export type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

export interface WebSearchResult {
  title: string;
  url: string;
  snippet: string;
}

export interface AssistantResponse {
  reply?: string;
  delegations: AgentDelegation[];
  requiresApproval: boolean;
  complexity?: string;
  routingMeta?: { provider: string; model: string; tier: string } | null;
  error?: string;
  message?: string;
  keySource?: string;
  allowAdminApi?: boolean;
  usedToday?: number;
  dailyAiQuota?: number;
  webSearch?: {
    provider: string;
    query: string;
    results: WebSearchResult[];
  } | null;
  sandboxFiles?: Array<{ path: string; size: number }>;
}

export interface ApprovalAttempt {
  stepOrder: number;
  channel: string;
  status: string;
  detail?: string | null;
}

export interface LiveAgentTask {
  id: string;
  command: string;
  taskType: string;
  targetDevice: string;
  status: string;
  requiresApproval: boolean;
  audioMode: string;
  resultSummary?: string | null;
  screenshotDataUrl?: string | null;
  errorMessage?: string | null;
  approvalAttempts?: ApprovalAttempt[];
  createdAt: string;
}

export interface LiveDesktopDevice {
  id: string;
  deviceName: string;
  osPlatform: string;
  audioMode: string;
  micMuted: boolean;
  killSwitchActive: boolean;
  status: string;
  lastSeenAt: string;
}

export interface AssistantClientProps {
  workspaceName: string;
  hasWorkspaceApiKey: boolean;
  configuredProviderCount: number;
  initialAllowAdminApi: boolean;
  initialDailyQuota: number;
  initialUsedToday: number;
  hasSystemEnvKey: boolean;
}
