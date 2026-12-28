/**
 * 4-Step Smart Call & Notification Fallback Chain (Architecture Contract)
 *
 * Strictly ordered from lowest cost / highest convenience to guaranteed delivery:
 *   1. webrtc_push   — Free in-app internet call (WebRTC + FCM/Web Push)
 *   2. local_sim     — Local Android / PC SIM gateway call (no Twilio fee)
 *   3. twilio_backup — Optional Twilio BYOK backup call (OFF by default)
 *   4. in_app_push   — Always-on in-app approval card + push notification
 *
 * SAFETY INVARIANT:
 * If NO step gets an explicit human answer, risky tasks NEVER auto-approve.
 */

export type FallbackChannelId =
  | "webrtc_push"
  | "local_sim"
  | "twilio_backup"
  | "in_app_push";

export interface FallbackStepSpec {
  order: 1 | 2 | 3 | 4;
  id: FallbackChannelId;
  titleBn: string;
  titleEn: string;
  costLabelBn: string;
  costLabelEn: string;
  statusNoteBn: string;
  statusNoteEn: string;
  defaultEnabled: boolean;
}

export const NEVER_AUTO_APPROVE_ON_TIMEOUT = true as const;

export const FALLBACK_CHAIN: readonly FallbackStepSpec[] = [
  {
    order: 1,
    id: "webrtc_push",
    titleBn: "ইন্টারনেট কল (WebRTC + Push)",
    titleEn: "Internet Call (WebRTC + Push)",
    costLabelBn: "ফ্রি",
    costLabelEn: "Free",
    statusNoteBn: "Phase 4-এ রিয়েল কল সিগন্যাল যুক্ত হবে",
    statusNoteEn: "Live call signaling wires in Phase 4",
    defaultEnabled: true,
  },
  {
    order: 2,
    id: "local_sim",
    titleBn: "লোকাল SIM কল (Android গেটওয়ে)",
    titleEn: "Local SIM Call (Android Gateway)",
    costLabelBn: "সিম প্যাক",
    costLabelEn: "SIM plan",
    statusNoteBn: "পেয়ার করা ফোন অনলাইন থাকলে চলবে",
    statusNoteEn: "Runs when a paired Android gateway is online",
    defaultEnabled: true,
  },
  {
    order: 3,
    id: "twilio_backup",
    titleBn: "Twilio ব্যাকআপ কল",
    titleEn: "Twilio Backup Call",
    costLabelBn: "ঐচ্ছিক (BYOK)",
    costLabelEn: "Optional (BYOK)",
    statusNoteBn: "ডিফল্টভাবে বন্ধ",
    statusNoteEn: "Disabled by default",
    defaultEnabled: false,
  },
  {
    order: 4,
    id: "in_app_push",
    titleBn: "ইন-অ্যাপ মেসেজ ও পুশ নোটিফিকেশন",
    titleEn: "In-App Card & Push Notification",
    costLabelBn: "সবসময় চালু",
    costLabelEn: "Always on",
    statusNoteBn: "কোনো উত্তর না মিললে অটো-অনুমোদন নয়",
    statusNoteEn: "No response never auto-approves",
    defaultEnabled: true,
  },
] as const;

export interface ApprovalDecisionState {
  status: "pending_approval" | "approved" | "denied" | "expired_no_action";
  resolvedByChannel: FallbackChannelId | null;
}

/** Ensures timeouts always fail closed (`expired_no_action`), never `approved`. */
export function resolveTimedOutApproval(): ApprovalDecisionState {
  return {
    status: "expired_no_action",
    resolvedByChannel: "in_app_push",
  };
}
