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
}

export function createSpeechRefs(): AssistantSpeechRefs {
  return { audio: null, objectUrl: null, utterance: null };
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

export async function speakAssistantReply(
  rawText: string,
  locale: "bn" | "en",
  refs: AssistantSpeechRefs,
  onStart?: () => void,
  onEnd?: () => void
): Promise<void> {
  const cleanText = stripMarkdownForSpeech(rawText).slice(0, 600);
  if (!cleanText) {
    onEnd?.();
    return;
  }

  stopAssistantSpeech(refs);
  onStart?.();

  // 1. Try natural neural TTS via /api/voice/synthesize (fast 1.8s timeout so replies speak almost immediately!)
  try {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 1800);
    const res = await fetch("/api/voice/synthesize", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        text: cleanText,
        voiceId: locale === "bn" ? "bn-BD-PradeepNeural" : "en-US-AriaNeural",
      }),
      signal: controller.signal,
    }).finally(() => window.clearTimeout(timer));

    const contentType = res.headers.get("content-type") || "";
    if (res.ok && (contentType.includes("audio") || contentType.includes("mpeg"))) {
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const audio = new Audio(url);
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
  } catch {
    // Fall back to browser speechSynthesis
  }

  // 2. Fallback: Browser Web Speech Synthesis
  if (typeof window !== "undefined" && "speechSynthesis" in window) {
    try {
      const utterance = new SpeechSynthesisUtterance(cleanText);
      utterance.lang = locale === "bn" ? "bn-BD" : "en-US";
      utterance.rate = 1.02;
      refs.utterance = utterance;

      await new Promise<void>((resolve) => {
        let settled = false;
        const finish = () => {
          if (settled) return;
          settled = true;
          if (refs.utterance === utterance) refs.utterance = null;
          onEnd?.();
          resolve();
        };
        utterance.onend = finish;
        utterance.onerror = finish;
        // Safety timeout so recognition never gets stuck paused
        window.setTimeout(finish, Math.max(4000, cleanText.length * 110));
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

export interface PcQuickAction {
  taskType: "screenshot" | "open_url" | "browser_task";
  command: string;
  replyBn: string;
  replyEn: string;
}

const SITE_MAP: Array<{ pattern: RegExp; url: string; labelBn: string; labelEn: string }> = [
  { pattern: /(youtube|ইউটিউব)/i, url: "https://www.youtube.com", labelBn: "YouTube", labelEn: "YouTube" },
  { pattern: /(facebook|ফেসবুক)/i, url: "https://www.facebook.com", labelBn: "Facebook", labelEn: "Facebook" },
  { pattern: /(gmail|জিমেইল)/i, url: "https://mail.google.com", labelBn: "Gmail", labelEn: "Gmail" },
  { pattern: /(google|গুগল)/i, url: "https://www.google.com", labelBn: "Google", labelEn: "Google" },
];

export function detectPcQuickAction(text: string): PcQuickAction | null {
  const clean = text.trim();
  if (/(স্ক্রিনশট|screenshot|screen\s*shot|পিসির\s*স্ক্রিন)/i.test(clean)) {
    return {
      taskType: "screenshot",
      command: "Capture 720p JPEG PC screenshot",
      replyBn: "জি ভাই, পিসি থেকে স্ক্রিনশট নেওয়ার কমান্ড পাঠিয়ে দিয়েছি।",
      replyEn: "Got it, sending a screenshot command to your PC.",
    };
  }

  const wantsOpen = /(খোলো|খুলে\s*দাও|ওপেন|open|launch)/i.test(clean);
  if (wantsOpen) {
    const urlMatch = clean.match(/https?:\/\/\S+/i);
    if (urlMatch) {
      return {
        taskType: "open_url",
        command: urlMatch[0],
        replyBn: "জি ভাই, পিসিতে লিংকটি খোলার কমান্ড পাঠিয়েছি।",
        replyEn: "Opening that link on your PC.",
      };
    }

    for (const site of SITE_MAP) {
      if (site.pattern.test(clean)) {
        return {
          taskType: "open_url",
          command: site.url,
          replyBn: `জি ভাই, পিসিতে ${site.labelBn} খোলার কমান্ড পাঠিয়ে দিয়েছি।`,
          replyEn: `Opening ${site.labelEn} on your PC.`,
        };
      }
    }

    const apps: Array<{ re: RegExp; cmd: string; nameBn: string; nameEn: string }> = [
      { re: /(নোটপ্যাড|notepad)/i, cmd: "open_app:notepad", nameBn: "Notepad", nameEn: "Notepad" },
      { re: /(ক্যালকুলেটর|calculator|calc)/i, cmd: "open_app:calc", nameBn: "Calculator", nameEn: "Calculator" },
      { re: /(ক্রোম|chrome)/i, cmd: "open_app:chrome", nameBn: "Chrome", nameEn: "Chrome" },
      { re: /(এজ|edge)/i, cmd: "open_app:edge", nameBn: "Edge", nameEn: "Edge" },
      { re: /(ফাইল|এক্সপ্লোরার|explorer|folder)/i, cmd: "open_app:explorer", nameBn: "File Explorer", nameEn: "File Explorer" },
    ];
    for (const app of apps) {
      if (app.re.test(clean)) {
        return {
          taskType: "browser_task",
          command: app.cmd,
          replyBn: `জি ভাই, পিসিতে ${app.nameBn} খোলার কমান্ড পাঠিয়েছি।`,
          replyEn: `Launching ${app.nameEn} on your PC.`,
        };
      }
    }
  }

  if (/(ভলিউম\s*বাড়া|সাউন্ড\s*বাড়া|volume\s*up)/i.test(clean)) {
    return {
      taskType: "browser_task",
      command: "volume:up",
      replyBn: "জি ভাই, পিসির সাউন্ড বাড়াচ্ছি।",
      replyEn: "Turning PC volume up.",
    };
  }
  if (/(ভলিউম\s*কমা|সাউন্ড\s*কমা|volume\s*down)/i.test(clean)) {
    return {
      taskType: "browser_task",
      command: "volume:down",
      replyBn: "জি ভাই, পিসির সাউন্ড কমাচ্ছি।",
      replyEn: "Turning PC volume down.",
    };
  }
  if (/(পিসি\s*মিউট|সাউন্ড\s*মিউট|mute\s*pc)/i.test(clean)) {
    return {
      taskType: "browser_task",
      command: "volume:mute",
      replyBn: "জি ভাই, পিসির সাউন্ড মিউট/আনমিউট করছি।",
      replyEn: "Toggling PC mute.",
    };
  }

  return null;
}
