import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { getActiveWorkspaceContext } from "@/lib/auth/tenant";
import { db } from "@/db";
import { messages } from "@/db/schema.channels";
import { eq, asc } from "drizzle-orm";
import { completeForWorkspace } from "@/lib/ai/provider";

export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace" }, { status: 400 });

  const { conversationId, action } = await req.json();
  if (!conversationId) return NextResponse.json({ error: "Conversation ID required" }, { status: 400 });

  const history = await db
    .select({ senderType: messages.senderType, content: messages.content })
    .from(messages)
    .where(eq(messages.conversationId, conversationId))
    .orderBy(asc(messages.createdAt))
    .limit(20);

  if (history.length === 0) {
    return NextResponse.json({ result: "এখনো কোনো বার্তা নেই।" });
  }

  const transcript = history
    .map((m) => `${m.senderType === "customer" ? "Customer" : "Agent"}: ${m.content}`)
    .join("\n");

  const prompt =
    action === "summarize"
      ? `নিচের কথোপকথনটি পড়ে ২ লাইনে বাংলাতে মূল বিষয়বস্তু (সারাংশ) লিখুন:\n\n${transcript}`
      : `আপনি একজন দক্ষ ই-কমার্স সাপোর্ট সেলসম্যান। নিচের কথোপকথনটি দেখে কাস্টমারকে পাঠানোর জন্য একটি সবচেয়ে মানানসই, বিনয়ী ও বিক্রয় সহায়ক ড্রাফট রিপ্লাই লিখুন (বাংলা ভাষায়, কোনো স্টার ব্যবহার করবেন না):\n\n${transcript}`;

  const res = await completeForWorkspace(context.activeWorkspace.id, {
    systemPrompt: "You are an expert sales copilot assisting human support agents in Bangladesh.",
    history: [{ role: "user", content: prompt }],
  });

  return NextResponse.json({ result: res.text.trim() });
}
