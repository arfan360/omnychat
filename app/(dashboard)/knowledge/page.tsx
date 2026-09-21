import { getSession } from "@/lib/auth/session";
import { db } from "@/db";
import { knowledgeItems } from "@/db/schema.ai";
import { getActiveWorkspaceContext } from "@/lib/auth/tenant";
import { eq, and, desc } from "drizzle-orm";
import KnowledgeClient, { KnowledgeItemData } from "./KnowledgeClient";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Knowledge Base | Omnichat",
  description: "Manage your AI knowledge base — add products, prices, and store information for smart AI responses.",
};

export default async function KnowledgePage() {
  const session = await getSession();
  if (!session) return null;

  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return null;

  const workspaceId = context.activeWorkspace.id;
  const workspaceName = context.activeWorkspace.name;

  const rawItems = await db
    .select({
      id: knowledgeItems.id,
      title: knowledgeItems.title,
      content: knowledgeItems.content,
      sourceType: knowledgeItems.sourceType,
      processedStatus: knowledgeItems.processedStatus,
      version: knowledgeItems.version,
      createdAt: knowledgeItems.createdAt,
      updatedAt: knowledgeItems.updatedAt,
    })
    .from(knowledgeItems)
    .where(and(eq(knowledgeItems.workspaceId, workspaceId), eq(knowledgeItems.isActive, true)))
    .orderBy(desc(knowledgeItems.createdAt));

  const items: KnowledgeItemData[] = rawItems.map((item) => ({
    ...item,
    createdAt: item.createdAt.toISOString(),
    updatedAt: item.updatedAt.toISOString(),
  }));

  return <KnowledgeClient initialItems={items} workspaceName={workspaceName} />;
}
