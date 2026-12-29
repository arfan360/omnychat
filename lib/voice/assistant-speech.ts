/**
 * Shared Voice & Wake-Word Helpers for the Floating Corner Assistant
 * and the full /assistant page.
 *
 * Uses natural Bengali/English server TTS (`/api/voice/synthesize`) with
 * browser `speechSynthesis` fallback, plus safe wake-word, silent-mode,
 * hide/show, and PC desktop quick-action parsing.
 */

export interface AssistantSpeechRefs {
  audio: HTMLAudioElement | null;
  objectUrl: string | null;
  utterance: SpeechSynthesisUtterance | null;
  abortController: AbortController | null;
}

export function createSpeechRefs(): AssistantSpeechRefs {
  return { audio: null, objectUrl: null, utterance: null, abortController: null };
}

export function stripMarkdownForSpeech(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, " কোড ব্লক স্ক্রিনে দেখানো হয়েছে। ")
    .replace(/https?:\/\/\S+/g, " লিংক ")
    .replace(/[*#`_~>]+/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function stopAssistantSpeech(refs: AssistantSpeechRefs) {
  try {
    if (refs.abortController) {
      refs.abortController.abort();
      refs.abortController = null;
    }
  } catch {
    // Ignore cleanup errors
  }
  try {
    if (refs.audio) {
      refs.audio.pause();
      refs.audio.src = "";
      refs.audio = null;
    }
    if (refs.objectUrl) {
      URL.revokeObjectURL(refs.objectUrl);
      refs.objectUrl = null;
    }
  } catch {
    // Ignore cleanup errors
  }
  try {
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
  } catch {
    // Ignore cleanup errors
  }
  refs.utterance = null;
}

function truncateAtWordBoundary(text: string, maxLen: number): string {
  if (text.length <= maxLen) return text;
  const sliced = text.slice(0, maxLen);
  const lastStop = Math.max(sliced.lastIndexOf("।"), sliced.lastIndexOf("."), sliced.lastIndexOf("?"), sliced.lastIndexOf("!"));
  if (lastStop > maxLen * 0.55) return sliced.slice(0, lastStop + 1).trim();
  const lastSpace = sliced.lastIndexOf(" ");
  return (lastSpace > maxLen * 0.5 ? sliced.slice(0, lastSpace) : sliced).trim();
}

export {
  SITE_MAP,
  detectSpeechLocale,
  isCapabilityQuestion,
  hasOpenIntent,
  extractSearchQuery,
  detectPcQuickAction,
  verifyAiPcAction,
  type PcQuickAction,
  type SiteEntry,
} from "./pc-intent";

import { detectSpeechLocale } from "./pc-intent";

export type VoiceGender = "male" | "female";

const VOICE_GENDER_STORAGE_KEY = "omnichat_voice_gender_v1";

export function getSavedVoiceGender(): VoiceGender {
  if (typeof window === "undefined") return "male";
  try {
    const val = window.localStorage.getItem(VOICE_GENDER_STORAGE_KEY);
    return val === "female" ? "female" : "male";
  } catch {
    return "male";
  }
}

export function saveVoiceGender(gender: VoiceGender) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(VOICE_GENDER_STORAGE_KEY, gender);
    window.dispatchEvent(new CustomEvent("omnichat:voice-gender-changed", { detail: gender }));
  } catch {
    // Ignore storage errors
  }
}

export async function speakAssistantReply(
  rawText: string,
  locale: string,
  refs: AssistantSpeechRefs,
  onStart?: () => void,
  onEnd?: () => void,
  voiceGender?: VoiceGender
): Promise<void> {
  const cleanText = truncateAtWordBoundary(stripMarkdownForSpeech(rawText), 700);
  if (!cleanText) {
    onEnd?.();
    return;
  }

  const gender: VoiceGender = voiceGender || getSavedVoiceGender();
  const isMale = gender === "male";
  const resolvedLang = detectSpeechLocale(cleanText, locale || "en");
  const voiceByLang: Record<string, string> = {
    bn: isMale ? "bn-BD-PradeepNeural" : "bn-BD-NabanitaNeural",
    hi: isMale ? "hi-IN-MadhurNeural" : "hi-IN-SwaraNeural",
    ar: isMale ? "ar-EG-ShakirNeural" : "ar-EG-SalmaNeural",
    ur: isMale ? "ur-PK-AsadNeural" : "ur-PK-UzmaNeural",
    zh: isMale ? "zh-CN-YunxiNeural" : "zh-CN-XiaoxiaoNeural",
    ja: isMale ? "ja-JP-KeitaNeural" : "ja-JP-NanamiNeural",
    ko: isMale ? "ko-KR-InJoonNeural" : "ko-KR-SunHiNeural",
    ru: isMale ? "ru-RU-DmitryNeural" : "ru-RU-SvetlanaNeural",
    ta: isMale ? "ta-IN-ValluvarNeural" : "ta-IN-PallaviNeural",
    th: isMale ? "th-TH-NiwatNeural" : "th-TH-PremwadeeNeural",
    en: isMale ? "en-US-GuyNeural" : "en-US-AriaNeural",
  };
  const bcp47ByLang: Record<string, string> = {
    bn: "bn-BD",
    hi: "hi-IN",
    ar: "ar-SA",
    ur: "ur-PK",
    zh: "zh-CN",
    ja: "ja-JP",
    ko: "ko-KR",
    ru: "ru-RU",
    ta: "ta-IN",
    th: "th-TH",
    en: "en-US",
  };

  stopAssistantSpeech(refs);
  const controller = new AbortController();
  refs.abortController = controller;
  onStart?.();

  // 1. Try natural neural TTS via /api/voice/synthesize (7s timeout)
  let timedOut = false;
  let abortedByStop = false;
  try {
    const timer = window.setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, 7000);
    const res = await fetch("/api/voice/synthesize", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        text: cleanText,
        voiceId: voiceByLang[resolvedLang] || (isMale ? "en-US-GuyNeural" : "en-US-AriaNeural"),
        lang: resolvedLang,
        gender,
      }),
      signal: controller.signal,
    }).finally(() => {
      window.clearTimeout(timer);
      if (refs.abortController === controller) refs.abortController = null;
    });

    if (controller.signal.aborted && !timedOut) {
      abortedByStop = true;
      onEnd?.();
      return;
    }

    const contentType = res.headers.get("content-type") || "";
    const ttsProvider = (res.headers.get("x-tts-provider") || "").toLowerCase();
    if (res.ok && (contentType.includes("audio") || contentType.includes("mpeg"))) {
      const blob = await res.blob();
      if (controller.signal.aborted) {
        onEnd?.();
        return;
      }
      const url = URL.createObjectURL(blob);
      const audio = new Audio(url);
      // Google Translate TTS only ships a female voice — apply a gentle, natural lower pitch shift when user selected Male
      if (ttsProvider === "google" && isMale) {
        try {
          (audio as HTMLAudioElement & { preservesPitch?: boolean; webkitPreservesPitch?: boolean }).preservesPitch = false;
          (audio as HTMLAudioElement & { mozPreservesPitch?: boolean }).mozPreservesPitch = false;
          (audio as HTMLAudioElement & { webkitPreservesPitch?: boolean }).webkitPreservesPitch = false;
          audio.playbackRate = 0.87;
        } catch {
          // Ignore pitch tuning errors
        }
      }
      refs.audio = audio;
      refs.objectUrl = url;

      await new Promise<void>((resolve) => {
        const done = () => {
          if (refs.objectUrl === url) {
            URL.revokeObjectURL(url);
            refs.objectUrl = null;
          }
          if (refs.audio === audio) {
            refs.audio = null;
          }
          onEnd?.();
          resolve();
        };
        audio.onended = done;
        audio.onerror = done;
        audio.play().catch(done);
      });
      return;
    }
  } catch (err) {
    if (refs.abortController === controller) refs.abortController = null;
    if ((err as { name?: string })?.name === "AbortError" && !timedOut) {
      abortedByStop = true;
      onEnd?.();
      return;
    }
    // Fall back to browser speechSynthesis
  }

  // If caller explicitly stopped speech while TTS fetch was in flight, do NOT play fallback!
  if (abortedByStop) {
    onEnd?.();
    return;
  }

  // 2. Fallback: Browser Web Speech Synthesis
  if (typeof window !== "undefined" && "speechSynthesis" in window) {
    try {
      const utterance = new SpeechSynthesisUtterance(cleanText);
      const targetLang = bcp47ByLang[resolvedLang] || "en-US";
      utterance.lang = targetLang;
      utterance.rate = 1.02;
      const voices = window.speechSynthesis.getVoices?.() ?? [];
      const langVoices = voices.filter((v) => v.lang.toLowerCase().startsWith(resolvedLang));
      const genderHint = isMale
        ? /(male|pradeep|guy|david|mark|daniel|madhur|shakir|asad|man|boy)/i
        : /(female|nabanita|aria|zira|jenny|swara|salma|uzma|woman|girl)/i;
      const matchedVoice =
        langVoices.find((v) => genderHint.test(v.name)) ||
        voices.find((v) => v.lang.toLowerCase() === targetLang.toLowerCase()) ||
        langVoices[0];
      if (matchedVoice) utterance.voice = matchedVoice;
      utterance.pitch = isMale ? 0.85 : 1.05;
      refs.utterance = utterance;

      await new Promise<void>((resolve) => {
        let settled = false;
        let safetyTimer: number | null = null;
        const finish = () => {
          if (settled) return;
          settled = true;
          if (safetyTimer !== null) {
            window.clearTimeout(safetyTimer);
            safetyTimer = null;
          }
          if (refs.utterance === utterance) refs.utterance = null;
          onEnd?.();
          resolve();
        };
        utterance.onend = finish;
        utterance.onerror = finish;
        // Safety timeout so recognition never gets stuck paused
        safetyTimer = window.setTimeout(finish, Math.max(4000, cleanText.length * 110));
        window.speechSynthesis.speak(utterance);
      });
      return;
    } catch {
      // Ignore synthesis errors
    }
  }

  onEnd?.();
}

const WAKE_WORD_REGEX =
  /^(?:ও\s+|আরে\s+|হ্যালো\s+|hey\s+|hi\s+|hello\s+|ok\s+|okay\s+)?(?:ভাই(?:য়া)?|এজেন্ট|অ্যাসিস্ট্যান্ট|assistant|agent|bhai(?:ya)?)\s*(?:শুনছো|শুনছেন|শুনছ|আছো|আছেন|জানান|বলো|shunchho|shunchen|shuncho|listen|are you there|you there)?[\s,।.!?:-]*/i;

const STANDALONE_WAKE_REGEX =
  /^(?:ও\s+|হ্যালো\s+|hey\s+|hi\s+|hello\s+)?(?:(?:ভাই(?:য়া)?|bhai(?:ya)?)\s*(?:শুনছো|শুনছেন|শুনছ|আছো|আছেন|shunchho|shunchen|shuncho)|(?:শুনছো|শুনছেন|shunchho)\s*(?:ভাই(?:য়া)?|bhai(?:ya)?)?|(?:hey|hi|hello)\s+(?:assistant|agent|bhai(?:ya)?)|are you (?:there|listening))[\s।.!?]*$/i;

export function parseWakeWord(transcript: string): {
  detected: boolean;
  wakeOnly: boolean;
  command: string;
} {
  const clean = transcript.trim();
  if (!clean) return { detected: false, wakeOnly: false, command: "" };

  if (STANDALONE_WAKE_REGEX.test(clean)) {
    return { detected: true, wakeOnly: true, command: "" };
  }

  const m = clean.match(WAKE_WORD_REGEX);
  if (m && m[0].trim().length >= 3) {
    const rest = clean.slice(m[0].length).trim();
    // Require wake word to actually include a greeting/call cue when stripping
    const matched = m[0];
    const hasCue = /শুন|আছ|হ্যালো|hey|hi|hello|ok|okay|assistant|agent|এজেন্ট|অ্যাসিস্ট্যান্ট|ও\s/i.test(matched);
    if (hasCue) {
      if (!rest) return { detected: true, wakeOnly: true, command: "" };
      return { detected: true, wakeOnly: false, command: rest };
    }
  }

  return { detected: false, wakeOnly: false, command: clean };
}

export function detectSilentModeCommand(text: string): "mute" | "unmute" | null {
  const t = text.trim().toLowerCase();
  if (
    /(উত্তর\s*(বন্ধ|দিও\s*না|দেবে\s*না)|কথা\s*(বলা\s*বন্ধ|বন্ধ|বলবে\s*না|বলো\s*না)|চুপ\s*(থাকো|করো|হও)|সাইলেন্ট\s*মোড|ভয়েস\s*(অফ|বন্ধ)|ভয়েস\s*(অফ|বন্ধ)|শুধু\s*কাজ\s*করো|silent\s*mode|mute\s*(reply|voice|yourself)|stop\s*(talking|speaking)|voice\s*off)/i.test(
      t
    )
  ) {
    return "mute";
  }
  if (
    /(উত্তর\s*(চালু|দাও|অন)|কথা\s*(বলো|চালু|অন)|ভয়েস\s*(অন|চালু)|ভয়েস\s*(অন|চালু)|আবার\s*বলো|unmute|voice\s*on|speak\s*(again|replies|mode))/i.test(
      t
    )
  ) {
    return "unmute";
  }
  return null;
}

export function detectHideCommand(text: string): boolean {
  return /(লুকি(?:য়ে|য়ে)\s*(যাও|থাকো|রাখো)|হাইড\s*(হও|করো|রাখো|যাও)|স্ক্রিন\s*থেকে\s*যাও|hide\s*(yourself|assistant|window|widget))/i.test(
    text.trim()
  );
}
