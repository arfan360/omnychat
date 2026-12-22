import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSession } from "@/lib/auth/session";
import { getActiveWorkspaceContext, requireWorkspaceRole } from "@/lib/auth/tenant";
import { db } from "@/db";
import { conversations, messages } from "@/db/schema.channels";
import { and, asc, eq } from "drizzle-orm";
import { completeForWorkspace } from "@/lib/ai/provider";

const CopilotRequestSchema = z.object({
  conversationId: z.string().uuid(),
  action: z.enum(["summarize", "draft", "ask"]).default("draft"),
  question: z.string().max(500).optional(),
});

export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace" }, { status: 400 });

  const workspaceId = context.activeWorkspace.id;
  await requireWorkspaceRole(session.userId, workspaceId, ["owner", "admin", "agent"]);

  const rawBody = await req.json().catch(() => ({}));
  const parsed = CopilotRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid request parameters" }, { status: 400 });
  }

  const { conversationId, action, question } = parsed.data;

  // Verify conversation belongs to this workspace (prevents cross-tenant IDOR)
  const [conv] = await db
    .select({ id: conversations.id })
    .from(conversations)
    .where(and(eq(conversations.id, conversationId), eq(conversations.workspaceId, workspaceId)))
    .limit(1);

  if (!conv) {
    return NextResponse.json({ error: "Conversation not found" }, { status: 404 });
  }

  const history = await db
    .select({ senderType: messages.senderType, content: messages.content })
    .from(messages)
    .where(and(eq(messages.conversationId, conversationId), eq(messages.workspaceId, workspaceId)))
    .orderBy(asc(messages.createdAt))
    .limit(30);

  if (history.length === 0) {
    return NextResponse.json({ result: "এখনো কোনো বার্তা নেই।" });
  }

  const transcript = history
    .map((m) => `${m.senderType === "customer" ? "Customer" : "Agent"}: ${m.content}`)
    .join("\n");

  const prompt =
    action === "summarize"
      ? `নিচের কথোপকথনটি পড়ে ২ লাইনে বাংলাতে মূল বিষয়বস্তু (সারাংশ) লিখুন:\n\n${transcript}`
      : action === "ask" && question?.trim()
      ? `নিচের কথোপকথনের ভিত্তিতে মডারেটরের প্রশ্নের সংক্ষিপ্ত ও নির্ভুল বাংলা উত্তর দিন:\nপ্রশ্ন: ${question.trim()}\n\nকথোপকথন:\n${transcript}`
      : `আপনি একজন দক্ষ ই-কমার্স সাপোর্ট সেলসম্যান। নিচের কথোপকথনটি দেখে কাস্টমারকে পাঠানোর জন্য একটি সবচেয়ে মানানসই, বিনয়ী ও বিক্রয় সহায়ক ড্রাফট রিপ্লাই লিখুন (বাংলা ভাষায়, কোনো স্টার ব্যবহার করবেন না):\n\n${transcript}`;

  const res = await completeForWorkspace(workspaceId, {
    systemPrompt: "You are an expert sales copilot assisting human support agents in Bangladesh.",
    history: [{ role: "user", content: prompt }],
  });

  return NextResponse.json({ result: res.text.trim() });
}
