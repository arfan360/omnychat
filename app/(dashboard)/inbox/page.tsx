import { getSession } from "@/lib/auth/session";
import { db } from "@/db";
import { conversations, channels, contacts } from "@/db/schema.channels";
import { workspaceMembers } from "@/db/schema.core";
import { users } from "@/db/schema.auth";
import { eq, desc } from "drizzle-orm";
import { getActiveWorkspaceContext } from "@/lib/auth/tenant";
import InboxClient, { type ConversationItem, type TeamMemberOption } from "./InboxClient";

export default async function InboxPage({
  searchParams,
}: {
  searchParams: Promise<{ c?: string }>;
}) {
  const session = await getSession();
  if (!session) return null;

  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) {
    return (
      <div className="flex flex-col items-center justify-center text-center px-6 py-24">
        <h2 className="text-base font-semibold text-neutral-900 dark:text-neutral-100">No workspace yet</h2>
        <p className="text-sm text-neutral-500 dark:text-neutral-400 mt-1 max-w-sm">
          Create a workspace to start connecting channels.
        </p>
      </div>
    );
  }

  const workspaceId = context.activeWorkspace.id;
  const resolvedSearch = await searchParams;
  const initialSelectedId = typeof resolvedSearch.c === "string" ? resolvedSearch.c : null;

  const [rawRows, memberRows] = await Promise.all([
    db
      .select({
        id: conversations.id,
        status: conversations.status,
        mode: conversations.mode,
        lastMessageAt: conversations.lastMessageAt,
        assignedAgentUserId: conversations.assignedAgentUserId,
        snoozeUntil: conversations.snoozeUntil,
        channelType: channels.channelType,
        channelName: channels.displayName,
        contactName: contacts.displayName,
        contactExternalId: contacts.externalContactId,
      })
      .from(conversations)
      .innerJoin(channels, eq(conversations.channelId, channels.id))
      .innerJoin(contacts, eq(conversations.contactId, contacts.id))
      .where(eq(conversations.workspaceId, workspaceId))
      .orderBy(desc(conversations.lastMessageAt))
      .limit(80),
    db
      .select({
        userId: workspaceMembers.userId,
        role: workspaceMembers.role,
        email: users.email,
      })
      .from(workspaceMembers)
      .innerJoin(users, eq(workspaceMembers.userId, users.id))
      .where(eq(workspaceMembers.workspaceId, workspaceId)),
  ]);

  const formattedConversations: ConversationItem[] = rawRows.map((r) => ({
    id: r.id,
    status: r.status as "open" | "pending" | "resolved",
    mode: r.mode as "ai" | "human" | "ai_and_human" | "paused",
    lastMessageAt: r.lastMessageAt.toISOString(),
    assignedAgentUserId: r.assignedAgentUserId,
    snoozeUntil: r.snoozeUntil ? r.snoozeUntil.toISOString() : null,
    channelType: r.channelType,
    channelName: r.channelName,
    contactName: r.contactName,
    contactExternalId: r.contactExternalId,
  }));

  const teamMembers: TeamMemberOption[] = memberRows.map((m) => ({
    userId: m.userId,
    displayName: m.email.split("@")[0],
    email: m.email,
    role: m.role,
  }));

  return (
    <div className="px-3 py-3 md:p-6 max-w-7xl mx-auto space-y-3">
      <div className="flex items-center justify-between px-1">
        <div>
          <h1 className="text-lg md:text-2xl font-bold text-neutral-900 dark:text-neutral-100">
            Inbox (গ্রাহক চ্যাট ইনবক্স)
          </h1>
          <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5 hidden sm:block">
            সেন্ট্রাল মেসেজিং হাব — সকল চ্যানেল (Facebook, WhatsApp, Instagram, Telegram, Web Chat)।
          </p>
        </div>
      </div>

      <InboxClient
        conversations={formattedConversations}
        currentUserId={session.userId}
        teamMembers={teamMembers}
        initialSelectedId={initialSelectedId}
      />
    </div>
  );
}
