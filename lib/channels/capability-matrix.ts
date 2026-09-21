/**
 * Capability matrix per the spec's "no fake features" / "native call vs
 * callback" requirement (sections 8 and 34 of the voice-agent spec).
 *
 * This is the ONLY place that should ever answer "does channel X support
 * voice/messaging" — dashboard UI must read from here rather than
 * hard-coding a claim, so that a channel's real capabilities (as this
 * codebase has actually implemented them) can never drift out of sync
 * with what the UI tells the business owner.
 *
 * `implemented` reflects THIS CODEBASE's current state, which is more
 * conservative than what the underlying platform APIs theoretically
 * allow — e.g. Meta does not offer a public "AI voice call" API for
 * Messenger/Instagram at all as of this writing, so nativeVoice is
 * correctly 'unsupported' there regardless of this build's progress.
 */

export type CapabilityLevel = "supported" | "provider_dependent" | "unsupported" | "not_applicable";

export interface ChannelCapability {
  channelType: string;
  label: string;
  messaging: CapabilityLevel;
  nativeVoice: CapabilityLevel;
  aiCallback: CapabilityLevel; // can the AI call the customer's phone as a fallback?
  browserVoice: CapabilityLevel;
  implemented: boolean; // has THIS codebase actually built the integration, not just "is it possible"
  notes: string;
}

export const CHANNEL_CAPABILITIES: ChannelCapability[] = [
  {
    channelType: "facebook",
    label: "Facebook Messenger",
    messaging: "supported",
    nativeVoice: "unsupported", // Meta does not offer a public API for AI-controlled voice calls on Messenger
    aiCallback: "supported", // via a connected phone number, once telephony is live
    browserVoice: "not_applicable",
    implemented: true,
    notes: "Inbound + outbound messaging fully implemented (see lib/meta/client.ts). Voice callback requires a connected, live phone number (not yet available — see ai_phone_numbers status).",
  },
  {
    channelType: "whatsapp",
    label: "WhatsApp Business",
    messaging: "supported",
    nativeVoice: "unsupported", // WhatsApp Business Cloud API has no public AI-voice-call capability
    aiCallback: "supported",
    browserVoice: "not_applicable",
    implemented: true,
    notes: "Inbound + outbound messaging fully implemented. Same voice-callback caveat as Facebook.",
  },
  {
    channelType: "instagram",
    label: "Instagram",
    messaging: "supported",
    nativeVoice: "unsupported",
    aiCallback: "supported",
    browserVoice: "not_applicable",
    implemented: false,
    notes: "Not yet built — same webhook/Send-API pattern as Facebook would apply.",
  },
  {
    channelType: "telegram",
    label: "Telegram",
    messaging: "supported",
    nativeVoice: "unsupported",
    aiCallback: "supported",
    browserVoice: "not_applicable",
    implemented: false,
    notes: "Not yet built.",
  },
  {
    channelType: "sms",
    label: "SMS",
    messaging: "supported",
    nativeVoice: "not_applicable",
    aiCallback: "supported",
    browserVoice: "not_applicable",
    implemented: false,
    notes: "Not yet built — would piggyback on the telephony provider (e.g. Twilio SMS).",
  },
  {
    channelType: "email",
    label: "Email",
    messaging: "supported",
    nativeVoice: "not_applicable",
    aiCallback: "supported",
    browserVoice: "not_applicable",
    implemented: false,
    notes: "Not yet built.",
  },
  {
    channelType: "website",
    label: "Website Chat",
    messaging: "supported",
    nativeVoice: "not_applicable",
    aiCallback: "supported",
    browserVoice: "supported",
    implemented: false,
    notes: "Text chat widget not yet built. Browser Voice MVP (this module) IS built and reachable from the dashboard, independent of a public chat-widget embed.",
  },
  {
    channelType: "phone",
    label: "Phone Number",
    messaging: "not_applicable",
    nativeVoice: "provider_dependent",
    aiCallback: "supported",
    browserVoice: "not_applicable",
    implemented: false,
    notes: "Architecture built (ai_phone_numbers table, TelephonyProvider interface, Twilio adapter skeleton) but requires a real Twilio account + phone number to actually place/receive a call — none exists in this build. Status will correctly show 'requires_configuration' until then.",
  },
  {
    channelType: "sip",
    label: "SIP / VoIP",
    messaging: "not_applicable",
    nativeVoice: "provider_dependent",
    aiCallback: "supported",
    browserVoice: "not_applicable",
    implemented: false,
    notes: "Not yet built — TelephonyProvider interface is designed to accommodate a SIP adapter later without changing call-handling code above it.",
  },
];

export function getCapability(channelType: string): ChannelCapability | undefined {
  return CHANNEL_CAPABILITIES.find((c) => c.channelType === channelType);
}
