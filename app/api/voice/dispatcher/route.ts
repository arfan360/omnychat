import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { getActiveWorkspaceContext, requireWorkspaceRole } from "@/lib/auth/tenant";
import { db } from "@/db";
import { aiVoiceContacts, aiCallSchedules, aiCallingDevices } from "@/db/schema.voice";
import { aiAgents } from "@/db/schema.ai";
import { eq, and, desc } from "drizzle-orm";
import { z } from "zod";
import { getCallingSettings } from "@/lib/voice/scheduler";
import { completeForWorkspace } from "@/lib/ai/provider";

const DispatcherRequestSchema = z.object({
  query: z.string().min(1, "Voice or text command is required"),
  autoExecute: z.boolean().default(true),
  callingMode: z.enum(["computer", "android", "both"]).optional(),
  deviceId: z.string().uuid().optional().nullable(),
});

interface ParsedCallIntent {
  isCallIntent: boolean;
  targetName: string | null;
  directPhoneNumber: string | null;
  rawQuery: string;
}

/**
 * Normalizes Bengali / English strings for robust fuzzy comparison.
 */
function normalizeString(str: string): string {
  return str
    .toLowerCase()
    .trim()
    .replace(/[.,/#!$%^&*;:{}=\-_`~()?"'–—]/g, " ")
    .replace(/\s+/g, " ");
}

/**
 * Strips common Bengali & English honorifics and suffixes from a contact query.
 * e.g., "রাকিবকে" -> "রাকিব", "রাকিব ভাইকে" -> "রাকিব ভাই", "রাকিবের নম্বরে" -> "রাকিব", "Call uncle Karim" -> "Karim"
 */
function cleanTargetName(name: string): string {
  let cleaned = name.trim();

  // Strip leading polite / filler expressions
  cleaned = cleaned.replace(/^(?:please|can you|hey|hello|ai|bot|ওহে|এই|দয়া করে|দয়া করে|একটু|প্লিজ)\s+/gi, "").trim();

  // Strip trailing fillers before keywords
  cleaned = cleaned.replace(/\s+(?:একটি|একটা|একখানা|একটু|এখন|তাড়াতাড়ি|তাড়াতারি|প্লিজ|please|নম্বরে|নাম্বারে|ফোনে|মোবাইলে|সাথে|কাছে|লগে)$/gi, "").trim();

  // Strip Bengali postpositions and e-kar suffixes: -দের, -ের, -রে, -কে, -তে, -র, -ে, -এ
  cleaned = cleaned.replace(/(?:দের|ের|রে|কে|তে|র|ে|এ)$/, "").trim();

  // Strip common English honorifics/prefixes
  cleaned = cleaned.replace(/^(?:uncle|aunt|brother|sister|mr|mrs|ms|dr)\s+/i, "");

  return cleaned.trim();
}

/**
 * Extract intent, target name, and direct phone number from speech transcript or text.
 */
function parseVoiceCommandLocally(query: string): ParsedCallIntent {
  const normalized = normalizeString(query);

  // Check for direct phone number (BD local or international)
  const phoneRegex = /(?:\+?8801[3-9]\d{8}|01[3-9]\d{8}|\+?[1-9]\d{8,14})/;
  const phoneMatch = query.match(phoneRegex);
  const directPhoneNumber = phoneMatch ? phoneMatch[0] : null;

  // Bengali intent trigger patterns
  const banglaKeywords = [
    "কল দাও", "কল দেও", "কল করো", "কল করেন", "কল দিন", "কল দে", "কল লাগাও", "কল লাগান",
    "ফোন দাও", "ফোন দেও", "ফোন করো", "ফোন করেন", "ফোন দিন", "ফোন দে", "ফোন লাগাও", "ফোন লাগান",
    "রিং দাও", "রিং দেও", "রিং করো", "রিং দিন",
    "ডায়াল করো", "ডায়াল করো", "ডায়াল করুন", "ডায়াল করুন",
    "কথা বলতে চাই", "যোগাযোগ করো", "যোগাযোগ করুন"
  ];

  // English intent trigger patterns
  const englishKeywords = [
    "call", "dial", "ring", "phone", "reach out to", "make a call to", "place a call to"
  ];

  let isCallIntent = false;
  let target = "";

  // Check Bengali triggers
  for (const kw of banglaKeywords) {
    if (normalized.includes(kw)) {
      isCallIntent = true;
      // Extract target before or after the keyword
      // e.g. "রাকিব ভাইকে কল দাও" -> target: "রাকিব ভাইকে"
      const parts = normalized.split(kw);
      target = (parts[0] || parts[1] || "").trim();
      break;
    }
  }

  // Check English triggers
  if (!isCallIntent) {
    for (const kw of englishKeywords) {
      const regex = new RegExp(`\\b${kw}\\b`, "i");
      if (regex.test(normalized)) {
        isCallIntent = true;
        const parts = normalized.split(regex);
        target = (parts[1] || parts[0] || "").trim();
        break;
      }
    }
  }

  // If query is short or just a name/number (e.g. "রাকিব ভাই" in the call prompt)
  if (!isCallIntent) {
    if (directPhoneNumber || query.split(/\s+/).length <= 4) {
      isCallIntent = true;
      target = query;
    }
  }

  // Clean target
  const finalTarget = target ? cleanTargetName(target) : null;

  return {
    isCallIntent,
    targetName: finalTarget && finalTarget.length > 0 ? finalTarget : null,
    directPhoneNumber,
    rawQuery: query,
  };
}

/**
 * Calculates match score between search query and contact name/aliases.
 */
function scoreContactMatch(
  searchQuery: string,
  contactName: string,
  aliases: string[] = [],
  relationship?: string | null
): number {
  const normQuery = normalizeString(searchQuery);
  const cleanQuery = cleanTargetName(normQuery);

  const normName = normalizeString(contactName);
  const cleanName = cleanTargetName(normName);

  // Exact matches
  if (normName === normQuery || cleanName === cleanQuery) return 100;
  if (normName === cleanQuery || cleanName === normQuery) return 98;

  // Check aliases
  for (const alias of aliases) {
    const normAlias = normalizeString(alias);
    const cleanAlias = cleanTargetName(normAlias);
    if (normAlias === normQuery || cleanAlias === cleanQuery) return 95;
    if (normAlias === cleanQuery || cleanAlias === normQuery) return 94;
    if (normQuery.includes(normAlias) || normAlias.includes(normQuery)) return 85;
  }

  // Check relationship (e.g., "মামা", "brother", "friend")
  if (relationship) {
    const normRel = normalizeString(relationship);
    if (normRel === normQuery || normRel === cleanQuery) return 90;
    if (normQuery.includes(normRel)) return 80;
  }

  // Substring matches
  if (normQuery.includes(cleanName) || cleanName.includes(normQuery)) return 85;
  if (cleanQuery.includes(normName) || normName.includes(cleanQuery)) return 85;
  if (normName.includes(cleanQuery) || cleanQuery.includes(normName)) return 80;

  // Word overlap
  const queryTokens = new Set(cleanQuery.split(" ").filter((w) => w.length > 1));
  const nameTokens = new Set(cleanName.split(" ").filter((w) => w.length > 1));

  let sharedTokens = 0;
  for (const token of queryTokens) {
    if (nameTokens.has(token)) sharedTokens++;
  }

  if (sharedTokens > 0) {
    return 60 + (sharedTokens / Math.max(queryTokens.size, nameTokens.size)) * 30;
  }

  return 0;
}

/**
 * AI Voice Dispatcher Endpoint.
 * Translates speech/text ("রাকিব ভাইকে কল দাও") into an active calling job.
 */
export async function POST(request: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });

  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace" }, { status: 404 });
  const workspaceId = context.activeWorkspace.id;

  await requireWorkspaceRole(session.userId, workspaceId, ["owner", "admin", "agent"]);

  const body = await request.json().catch(() => ({}));
  const parsed = DispatcherRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid command input", details: parsed.error }, { status: 400 });
  }

  const { query, autoExecute, callingMode: userCallingMode, deviceId: userDeviceId } = parsed.data;

  // Step 1: Parse intent & target using rule-based parsing
  let intent = parseVoiceCommandLocally(query);

  // If no clear target from local parser, try fast AI completion if configured
  if (!intent.targetName && !intent.directPhoneNumber) {
    try {
      const aiResponse = await completeForWorkspace(workspaceId, {
        systemPrompt: `You are an AI call intent dispatcher. Extract the person's name or phone number the user wants to call.
Output JSON only with keys: "isCallIntent" (boolean), "targetName" (string or null), "phoneNumber" (string or null).`,
        history: [{ role: "user", content: query }],
        maxTokens: 100,
      });

      const parsedJson = JSON.parse(aiResponse.text.replace(/```json|```/g, "").trim());
      if (parsedJson && parsedJson.isCallIntent) {
        intent = {
          isCallIntent: true,
          targetName: parsedJson.targetName || null,
          directPhoneNumber: parsedJson.phoneNumber || null,
          rawQuery: query,
        };
      }
    } catch {
      // Local fallback stays as-is
    }
  }

  if (!intent.isCallIntent && !intent.targetName && !intent.directPhoneNumber) {
    return NextResponse.json({
      status: "unrecognized",
      message: "কল করার কোনো নির্দেশনা বুঝতে পারিনি। যেমন বলুন: 'রাকিব ভাইকে কল দাও' বা '017XXXXXXXX এ কল করো'",
      intent,
    });
  }

  // Step 2: Fetch all workspace voice contacts
  const allContacts = await db
    .select({
      id: aiVoiceContacts.id,
      name: aiVoiceContacts.name,
      phoneNumber: aiVoiceContacts.phoneNumber,
      aliases: aiVoiceContacts.aliases,
      relationship: aiVoiceContacts.relationship,
      notes: aiVoiceContacts.notes,
      preferredCallingMode: aiVoiceContacts.preferredCallingMode,
      preferredDeviceId: aiVoiceContacts.preferredDeviceId,
      callCount: aiVoiceContacts.callCount,
      lastCalledAt: aiVoiceContacts.lastCalledAt,
    })
    .from(aiVoiceContacts)
    .where(eq(aiVoiceContacts.workspaceId, workspaceId));

  // Step 3: Check direct phone number vs contacts
  if (intent.directPhoneNumber) {
    const existing = allContacts.find(
      (c) => c.phoneNumber.replace(/[\s-]/g, "") === intent.directPhoneNumber?.replace(/[\s-]/g, "")
    );

    if (existing) {
      return await scheduleCallForContact(existing, workspaceId, autoExecute, userCallingMode, userDeviceId);
    }

    // Direct phone number with no existing saved contact
    if (autoExecute) {
      const scheduleResult = await createCallSchedule({
        workspaceId,
        phoneNumber: intent.directPhoneNumber,
        customerName: intent.targetName || "Direct Call",
        callingMode: userCallingMode || "android",
        assignedDeviceId: userDeviceId || null,
      });

      return NextResponse.json({
        status: "scheduled",
        message: `${intent.directPhoneNumber} নম্বরে কল দেওয়া হচ্ছে...`,
        phoneNumber: intent.directPhoneNumber,
        schedule: scheduleResult,
      });
    }

    return NextResponse.json({
      status: "direct_number",
      message: `${intent.directPhoneNumber} নম্বরে কল দিতে চান?`,
      phoneNumber: intent.directPhoneNumber,
    });
  }

  // Step 4: Contact matching by name/aliases
  const targetToMatch = intent.targetName || query;
  const scoredMatches = allContacts
    .map((contact) => ({
      contact,
      score: scoreContactMatch(targetToMatch, contact.name, contact.aliases, contact.relationship),
    }))
    .filter((item) => item.score >= 50)
    .sort((a, b) => b.score - a.score);

  // Case A: No matches found
  if (scoredMatches.length === 0) {
    return NextResponse.json({
      status: "not_found",
      notFound: true,
      targetName: targetToMatch,
      message: `"${targetToMatch}" নামে কোনো কন্টাক্ট খুঁজে পাওয়া যায়নি। আপনি কি এই নামে একটি নতুন নম্বর যোগ করতে চান?`,
      availableContacts: allContacts.slice(0, 5).map((c) => ({ id: c.id, name: c.name, phone: c.phoneNumber })),
    });
  }

  // Case B: High confidence single match (score >= 80 and substantially higher than runner up, or only candidate with score >= 70)
  const bestMatch = scoredMatches[0];
  const secondBest = scoredMatches[1];

  const isClearWinner =
    bestMatch.score >= 80 && (!secondBest || bestMatch.score - secondBest.score >= 20);

  if (isClearWinner || (scoredMatches.length === 1 && bestMatch.score >= 70)) {
    return await scheduleCallForContact(
      bestMatch.contact,
      workspaceId,
      autoExecute,
      userCallingMode,
      userDeviceId
    );
  }

  // Case C: Ambiguous matches (multiple candidates e.g. "Rakib Office", "Rakib Brother")
  return NextResponse.json({
    status: "ambiguous",
    ambiguous: true,
    targetName: targetToMatch,
    message: `"${targetToMatch}" এর জন্য একাধিক কন্টাক্ট পাওয়া গেছে। কোনটিতে কল দিতে চান?`,
    matches: scoredMatches.slice(0, 5).map((m) => ({
      ...m.contact,
      matchScore: m.score,
    })),
  });
}

interface MatchedVoiceContact {
  id: string;
  name: string;
  phoneNumber: string;
  relationship?: string | null;
  notes?: string | null;
  preferredCallingMode?: "computer" | "android" | "both";
  preferredDeviceId?: string | null;
  callCount: number;
}

/**
 * Creates schedule and updates contact call metrics.
 */
async function scheduleCallForContact(
  contact: MatchedVoiceContact,
  workspaceId: string,
  autoExecute: boolean,
  overrideCallingMode?: "computer" | "android" | "both",
  overrideDeviceId?: string | null
) {
  if (!autoExecute) {
    return NextResponse.json({
      status: "matched",
      message: `${contact.name} (${contact.phoneNumber}) পাওয়া গেছে। কল নিশ্চিত করুন।`,
      contact,
    });
  }

  const callingSettings = await getCallingSettings(workspaceId);
  const callingMode = overrideCallingMode || contact.preferredCallingMode || callingSettings.defaultCallingMode || "android";
  const assignedDeviceId = overrideDeviceId || contact.preferredDeviceId || callingSettings.defaultDeviceId || null;

  // Resolve default active AI agent for persona & knowledge
  const [defaultAgent] = await db
    .select({ id: aiAgents.id, name: aiAgents.name })
    .from(aiAgents)
    .where(and(eq(aiAgents.workspaceId, workspaceId), eq(aiAgents.isActive, true)))
    .limit(1);

  const schedule = await createCallSchedule({
    workspaceId,
    phoneNumber: contact.phoneNumber,
    customerName: contact.name,
    callingMode,
    assignedDeviceId,
    agentId: defaultAgent?.id || null,
    customInstructions: `Calling ${contact.name}. Relationship/Notes: ${contact.relationship || contact.notes || "None"}.`,
  });

  // Increment contact call count and update lastCalledAt
  await db
    .update(aiVoiceContacts)
    .set({
      callCount: contact.callCount + 1,
      lastCalledAt: new Date(),
      updatedAt: new Date(),
    })
    .where(eq(aiVoiceContacts.id, contact.id));

  return NextResponse.json({
    status: "scheduled",
    message: `${contact.name} (${contact.phoneNumber})-কে কল দেওয়া হচ্ছে...`,
    contact,
    schedule,
    callingMode,
  });
}

/**
 * Helper to insert call schedule.
 */
async function createCallSchedule(params: {
  workspaceId: string;
  phoneNumber: string;
  customerName?: string | null;
  callingMode: "computer" | "android" | "both";
  assignedDeviceId?: string | null;
  agentId?: string | null;
  customInstructions?: string | null;
}) {
  const [schedule] = await db
    .insert(aiCallSchedules)
    .values({
      workspaceId: params.workspaceId,
      agentId: params.agentId || null,
      phoneNumber: params.phoneNumber,
      customerName: params.customerName || null,
      callingMode: params.callingMode,
      assignedDeviceId: params.assignedDeviceId || null,
      scheduledAt: new Date(), // Immediate call!
      repeatInterval: "none",
      customInstructions: params.customInstructions || null,
      status: "scheduled",
    })
    .returning();

  return schedule;
}
