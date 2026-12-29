export interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

export interface SpeechRecognitionResultLike {
  0: SpeechRecognitionAlternativeLike;
  isFinal: boolean;
}

export interface SpeechRecognitionEventLike {
  resultIndex: number;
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

export interface CornerMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  errorCode?: string;
  pcQueued?: boolean;
  imagePreviews?: string[];
  attachmentNames?: string[];
}

export const STORAGE_KEY = "omnichat_corner_assistant_v1";

export interface SavedCornerPrefs {
  hidden?: boolean;
  side?: "right" | "left";
  voiceReply?: boolean;
  messages?: CornerMessage[];
}

export function loadSavedPrefs(): SavedCornerPrefs {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    return JSON.parse(raw) as SavedCornerPrefs;
  } catch {
    return {};
  }
}

export function savePrefs(partial: {
  hidden: boolean;
  side: "right" | "left";
  voiceReply: boolean;
  messages: CornerMessage[];
}) {
  try {
    const compactMessages = partial.messages.slice(-12).map((m) => ({
      id: m.id,
      role: m.role,
      text: m.text,
      ...(m.errorCode ? { errorCode: m.errorCode } : {}),
      ...(m.pcQueued ? { pcQueued: m.pcQueued } : {}),
      ...(m.attachmentNames && m.attachmentNames.length > 0 ? { attachmentNames: m.attachmentNames } : {}),
    }));
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ ...partial, messages: compactMessages })
    );
  } catch {
    // Ignore storage quota errors
  }
}
