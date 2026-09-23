import { getSession } from "@/lib/auth/session";
import { redirect } from "next/navigation";
import { db } from "@/db";
import { workspaceMembers } from "@/db/schema.core";
import { aiAgents } from "@/db/schema.ai";
import { aiCallSchedules, aiCallingDevices, aiCalls, aiPhoneNumbers, aiVoiceContacts } from "@/db/schema.voice";
import { contacts } from "@/db/schema.channels";
import { eq, and, desc } from "drizzle-orm";
import { getCallingSettings, getDevicesLiveStatus } from "@/lib/voice/scheduler";
import VoicePageHeader from "./VoicePageHeader";
import BusinessPhoneNumberCard from "./BusinessPhoneNumberCard";
import AutomaticCallingToggle from "./AutomaticCallingToggle";
import DeviceStatusBar from "./DeviceStatusBar";
import VoiceContactsPanel, { type VoiceContact } from "./VoiceContactsPanel";
import ScheduleCallForm from "./ScheduleCallForm";
import ScheduledCallsList from "./ScheduledCallsList";
import RecentCallsList from "./RecentCallsList";
import VoiceWidget from "./VoiceWidget";
import { getActiveWorkspaceContext } from "@/lib/auth/tenant";

export default async function VoicePage() {
  const session = await getSession();
  if (!session) redirect("/login");

  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) redirect("/login");
  const workspaceId = context.activeWorkspace.id;

  // 1. Settings (Automatic Calling Switch)
  const settings = await getCallingSettings(workspaceId);

  // 2. Devices status
  const devicesRaw = await getDevicesLiveStatus(workspaceId);
  const devices = devicesRaw.map((d) => ({
    ...d,
    lastHeartbeatAt: d.lastHeartbeatAt ? d.lastHeartbeatAt.toISOString() : null,
  }));

  // 3. Agents
  const agents = await db
    .select({ id: aiAgents.id, name: aiAgents.name })
    .from(aiAgents)
    .where(and(eq(aiAgents.workspaceId, workspaceId), eq(aiAgents.isActive, true)));

  // 4. Scheduled Call Jobs
  const rawSchedules = await db
    .select({
      id: aiCallSchedules.id,
      phoneNumber: aiCallSchedules.phoneNumber,
      customerName: aiCallSchedules.customerName,
      callingMode: aiCallSchedules.callingMode,
      assignedDeviceId: aiCallSchedules.assignedDeviceId,
      deviceName: aiCallingDevices.deviceName,
      fallbackPolicy: aiCallSchedules.fallbackPolicy,
      scheduledAt: aiCallSchedules.scheduledAt,
      repeatInterval: aiCallSchedules.repeatInterval,
      customInstructions: aiCallSchedules.customInstructions,
      callSettings: aiCallSchedules.callSettings,
      status: aiCallSchedules.status,
      executionLock: aiCallSchedules.executionLock,
      errorMessage: aiCallSchedules.errorMessage,
      createdAt: aiCallSchedules.createdAt,
    })
    .from(aiCallSchedules)
    .leftJoin(aiCallingDevices, eq(aiCallSchedules.assignedDeviceId, aiCallingDevices.id))
    .where(eq(aiCallSchedules.workspaceId, workspaceId))
    .orderBy(desc(aiCallSchedules.scheduledAt))
    .limit(30);

  const schedules = rawSchedules.map((s) => ({
    ...s,
    scheduledAt: s.scheduledAt.toISOString(),
    createdAt: s.createdAt.toISOString(),
    callSettings: (s.callSettings as Record<string, unknown>) ?? {},
  }));

  // 5. Recent Calls History
  const rawCalls = await db
    .select({
      id: aiCalls.id,
      source: aiCalls.source,
      callingMode: aiCalls.callingMode,
      deviceName: aiCalls.deviceName,
      direction: aiCalls.direction,
      status: aiCalls.status,
      startedAt: aiCalls.startedAt,
      durationSeconds: aiCalls.durationSeconds,
      contactName: contacts.displayName,
      contactPhone: contacts.externalContactId,
      scheduleCustomerName: aiCallSchedules.customerName,
      schedulePhone: aiCallSchedules.phoneNumber,
    })
    .from(aiCalls)
    .leftJoin(contacts, eq(aiCalls.contactId, contacts.id))
    .leftJoin(aiCallSchedules, eq(aiCalls.scheduleId, aiCallSchedules.id))
    .where(eq(aiCalls.workspaceId, workspaceId))
    .orderBy(desc(aiCalls.startedAt))
    .limit(30);

  const calls = rawCalls.map((c) => ({
    id: c.id,
    source: c.source,
    callingMode: (c.callingMode as "computer" | "android" | "both") ?? "computer",
    deviceName: c.deviceName,
    direction: c.direction,
    status: c.status,
    startedAt: c.startedAt.toISOString(),
    durationSeconds: c.durationSeconds,
    contactName:
      c.scheduleCustomerName ||
      c.contactName ||
      (c.source === "browser" ? "ব্রাউজার টেস্ট ইউজার (মালিক)" : null),
    phoneNumber:
      c.schedulePhone ||
      c.contactPhone ||
      (c.source === "browser" ? "Browser Live Audio" : "Unknown Contact"),
  }));

  // 6. Business Phone Number / Caller ID
  const [businessPhoneRecord] = await db
    .select({ phoneNumber: aiPhoneNumbers.phoneNumber })
    .from(aiPhoneNumbers)
    .where(eq(aiPhoneNumbers.workspaceId, workspaceId))
    .limit(1);

  // 7. Saved Voice Contacts (for Voice Dispatcher: "রাকিব ভাইকে কল দাও")
  const rawContacts = await db
    .select({
      id: aiVoiceContacts.id,
      name: aiVoiceContacts.name,
      phoneNumber: aiVoiceContacts.phoneNumber,
      aliases: aiVoiceContacts.aliases,
      relationship: aiVoiceContacts.relationship,
      notes: aiVoiceContacts.notes,
      preferredCallingMode: aiVoiceContacts.preferredCallingMode,
      preferredDeviceId: aiVoiceContacts.preferredDeviceId,
      deviceName: aiCallingDevices.deviceName,
      callCount: aiVoiceContacts.callCount,
      lastCalledAt: aiVoiceContacts.lastCalledAt,
      createdAt: aiVoiceContacts.createdAt,
      updatedAt: aiVoiceContacts.updatedAt,
    })
    .from(aiVoiceContacts)
    .leftJoin(aiCallingDevices, eq(aiVoiceContacts.preferredDeviceId, aiCallingDevices.id))
    .where(eq(aiVoiceContacts.workspaceId, workspaceId))
    .orderBy(desc(aiVoiceContacts.lastCalledAt), desc(aiVoiceContacts.createdAt))
    .limit(50);

  const initialVoiceContacts: VoiceContact[] = rawContacts.map((c) => ({
    ...c,
    aliases: c.aliases ?? [],
    lastCalledAt: c.lastCalledAt ? c.lastCalledAt.toISOString() : null,
    createdAt: c.createdAt.toISOString(),
    updatedAt: c.updatedAt.toISOString(),
  }));

  return (
    <div className="p-4 md:p-8 max-w-5xl mx-auto space-y-6">
      {/* Header */}
      <VoicePageHeader />

      {/* Official Business Phone Number (SIM & Caller ID) */}
      <BusinessPhoneNumberCard initialPhoneNumber={businessPhoneRecord?.phoneNumber ?? null} />

      {/* Automatic Calling Master ON/OFF Switch */}
      <AutomaticCallingToggle initialEnabled={settings.autoCallingEnabled} />

      {/* Calling Devices & Availability Monitor */}
      <DeviceStatusBar devices={devices} />

      {/* AI Voice Dispatcher ("রাকিব ভাইকে কল দাও") & Browser Voice Tester */}
      <div className="p-5 rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 shadow-xs space-y-3">
        <div>
          <h3 className="text-base font-bold text-neutral-900 dark:text-neutral-100 flex items-center gap-2">
            <span>⚡</span>
            <span>এআই ভয়েস ডিসপ্যাচার ও লাইভ ভয়েস টেস্টার (AI Voice Dispatcher)</span>
          </h3>
          <p className="text-xs text-neutral-500 dark:text-neutral-400">
            মুখে বলুন বা টাইপ করুন &ldquo;রাকিব ভাইকে কল দাও&rdquo; — এআই সেভ করা কন্টাক্ট থেকে নম্বর খুঁজে স্বয়ংক্রিয়ভাবে কল ডায়াল করবে।
          </p>
        </div>
        <VoiceWidget />
      </div>

      {/* Voice Contacts Directory Panel */}
      <VoiceContactsPanel initialContacts={initialVoiceContacts} />

      {/* Schedule AI Call Form (Extended with 3 Calling Modes & Device Selection) */}
      <ScheduleCallForm devices={devices} agents={agents} />

      {/* Scheduled Call Queue Table */}
      <ScheduledCallsList schedules={schedules} />

      {/* Recent Calls & Transcripts History */}
      <RecentCallsList calls={calls} />
    </div>
  );
}

