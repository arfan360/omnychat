import { analyzeSentimentAndDialect, type DialectSentimentResult } from "@/lib/ai/supervisor";

/**
 * lib/voice/tone-analyzer.ts
 *
 * Deep Local Dialect & Real-Time Voice Tone Analyzer.
 * Combines text sentiment + regional Bangla dialect detection with optional
 * acoustic signals (RMS energy, speech rate wpm, pause ratio) to dynamically
 * adjust the AI agent's response SPEED (`speechRate`), PITCH, and STYLE in real time.
 */

export interface AcousticSignals {
  /** Microphone RMS loudness (0.0 - 0.5) */
  rmsEnergy?: number;
  /** Estimated words per minute from STT transcript + clip duration */
  wordsPerMinute?: number;
  /** Duration of the customer utterance in ms */
  durationMs?: number;
}

export interface VoiceToneProfile extends DialectSentimentResult {
  /** Suggested TTS playback rate (0.88 = calm/slow, 1.0 = normal, 1.18 = crisp/fast) */
  speechRate: number;
  /** Suggested TTS pitch offset (0.94 - 1.06) */
  pitch: number;
  /** Suggested max sentences so urgent/angry callers aren't lectured */
  maxSentences: number;
  /** Energy classification from acoustic input */
  energyLevel: "calm" | "normal" | "elevated";
  /** Dynamic real-time instruction injected into the voice LLM system prompt */
  voiceStylePromptBn: string;
}

export function analyzeVoiceTone(text: string, acoustic: AcousticSignals = {}): VoiceToneProfile {
  const base = analyzeSentimentAndDialect(text);
  const rms = acoustic.rmsEnergy ?? 0.06;
  const wpm = acoustic.wordsPerMinute ?? 120;

  let energyLevel: VoiceToneProfile["energyLevel"] = "normal";
  if (rms >= 0.14 || wpm >= 165) energyLevel = "elevated";
  else if (rms <= 0.035 || wpm <= 85) energyLevel = "calm";

  // Refine mood using acoustic loudness/speed when text alone looks neutral
  let mood = base.sentiment;
  let score = base.sentimentScore;
  if (mood === "neutral" && energyLevel === "elevated") {
    if (wpm >= 175) {
      mood = "urgent";
      score = 10;
    } else if (rms >= 0.18) {
      mood = "frustrated";
      score = -30;
    }
  }

  let speechRate = 1.0;
  let pitch = 1.0;
  let maxSentences = 3;
  let voiceStylePromptBn = "স্বাভাবিক গতি ও আন্তরিক কণ্ঠে পরিষ্কারভাবে উত্তর দিন।";

  if (mood === "angry") {
    speechRate = 0.88;
    pitch = 0.94;
    maxSentences = 2;
    voiceStylePromptBn =
      "গ্রাহক রাগী স্বরে কথা বলছেন — অত্যন্ত শান্ত, ধীর (0.88x গতি), বিনয়ী ও সহানুভূতিশীল ভঙ্গিতে ২ বাক্যের মধ্যে ক্ষমা চেয়ে সমাধানের আশ্বাস দিন। কখনো তর্ক করবেন না।";
  } else if (mood === "frustrated") {
    speechRate = 0.92;
    pitch = 0.96;
    maxSentences = 2;
    voiceStylePromptBn =
      "গ্রাহক বিরক্ত — ধীর ও যত্নশীল স্বরে (0.92x গতি) সমস্যাটি স্বীকার করে দ্রুত বাস্তব সমাধান বলুন।";
  } else if (mood === "urgent") {
    speechRate = 1.15;
    pitch = 1.02;
    maxSentences = 2;
    voiceStylePromptBn =
      "গ্রাহক তাড়াহুড়োয় আছেন — কোনো ভূমিকা ছাড়াই দ্রুত ও স্পষ্টভাবে (1.15x গতি) মূল উত্তরটি ১–২ বাক্যে দিন।";
  } else if (mood === "happy") {
    speechRate = 1.03;
    pitch = 1.05;
    maxSentences = 3;
    voiceStylePromptBn =
      "গ্রাহক খুশি ও উচ্ছ্বসিত — প্রাণবন্ত, উষ্ণ স্বরে (1.03x গতি) ধন্যবাদ জানান ও মানানসই অফার শেয়ার করতে পারেন।";
  } else if (base.dialect !== "standard_bn" && base.dialect !== "english") {
    voiceStylePromptBn = `গ্রাহক ${base.dialectLabelBn} টানে কথা বলছেন — তাঁর কথা বুঝে আন্তরিক ও সহজ বাংলায় উত্তর দিন।`;
  }

  return {
    ...base,
    sentiment: mood,
    sentimentScore: score,
    speechRate,
    pitch,
    maxSentences,
    energyLevel,
    voiceStylePromptBn,
  };
}
