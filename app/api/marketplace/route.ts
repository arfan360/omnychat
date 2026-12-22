import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { and, eq } from "drizzle-orm";
import { getSession } from "@/lib/auth/session";
import { getActiveWorkspaceContext, requireWorkspaceRole } from "@/lib/auth/tenant";
import { db } from "@/db";
import { aiAgents } from "@/db/schema.ai";
import { automationRules } from "@/db/schema.growth";

interface TemplatePack {
  id: string;
  category: "agent_prompt" | "workflow" | "website" | "video";
  titleBn: string;
  descriptionBn: string;
  priceBdt: number;
  promptOrRule: string;
}

const BUILTIN_MARKETPLACE_PACKS: TemplatePack[] = [
  {
    id: "pack-fashion-bd",
    category: "agent_prompt",
    titleBn: "ফ্যাশন ও পাঞ্জাবি শপ AI সেলসম্যান প্যাক",
    descriptionBn: "সাইজ গাইড, কম্বো অফার, সম্মানজনক স্যার/ম্যাম সম্বোধন ও দ্রুত অর্ডার ক্লোজিং প্রম্পট।",
    priceBdt: 0,
    promptOrRule:
      "আপনি একটি বাংলাদেশি প্রিমিয়াম ফ্যাশন শপের সেলস এজেন্ট। সবসময় স্যার/ম্যাম বলে সম্বোধন করবেন। সাইজ জানতে চাইলে M, L, XL, XXL বাটন দেখাবেন এবং ২টা নিলে ডেলিভারি ফ্রি কম্বো অফার জানাবেন।",
  },
  {
    id: "pack-pharmacy-bd",
    category: "agent_prompt",
    titleBn: "ফার্মেসি ও হেলথকেয়ার অ্যাসিস্ট্যান্ট প্যাক",
    descriptionBn: "সাবধানী ও দায়িত্বশীল ফার্মেসি সাপোর্ট প্রম্পট (প্রেসক্রিপশন যাচাইসহ, কোনো মেডিকেল অনুমান নয়)।",
    priceBdt: 0,
    promptOrRule:
      "আপনি একটি ফার্মেসির সহায়ক AI। কখনো নিজে থেকে রোগ নির্ণয় বা ওষুধের ডোজ বদলানোর পরামর্শ দেবেন না; প্রেসক্রিপশন ছবি পেলে ফার্মাসিস্টকে হ্যান্ডওভার করবেন।",
  },
  {
    id: "pack-coaching-bd",
    category: "agent_prompt",
    titleBn: "কোচিং সেন্টার ও এডটেক অ্যাডমিশন প্যাক",
    descriptionBn: "ব্যাচ টাইম, ভর্তি ফি, ডেমো ক্লাস ও ফলো-আপ বুকিং নেওয়ার জন্য রেডিমেড প্রম্পট।",
    priceBdt: 0,
    promptOrRule:
      "আপনি একটি কোচিং সেন্টারের অ্যাডমিশন কাউন্সেলর। শিক্ষার্থীর শ্রেণি ও লক্ষ্য জেনে উপযুক্ত ব্যাচের সময় ও ফি জানান এবং ফ্রি ডেমো ক্লাস বুক করার অনুরোধ করুন।",
  },
  {
    id: "wf-vip-5000",
    category: "workflow",
    titleBn: "৫,০০০৳+ অর্ডারে VIP ট্যাগ ও অ্যালার্ট ওয়ার্কফ্লো",
    descriptionBn: "৫,০০০ টাকার বেশি অর্ডার এলে মালিককে অ্যালার্ট, VIP ট্যাগ ও যাচাই নোট যুক্ত করে।",
    priceBdt: 0,
    promptOrRule: JSON.stringify({
      kind: "visual_workflow",
      triggerType: "order_over_amount",
      conditionValue: "5000",
      actions: ["notify_whatsapp", "tag_vip", "log_sheet"],
    }),
  },
];

const InstallSchema = z.object({
  packId: z.string().min(1),
});

export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  return NextResponse.json({ ok: true, packs: BUILTIN_MARKETPLACE_PACKS });
}

export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace" }, { status: 404 });

  const wsId = context.activeWorkspace.id;
  await requireWorkspaceRole(session.userId, wsId, ["owner", "admin"]);

  const parsed = InstallSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: "Invalid packId" }, { status: 400 });

  const pack = BUILTIN_MARKETPLACE_PACKS.find((p) => p.id === parsed.data.packId);
  if (!pack) return NextResponse.json({ error: "Template pack not found" }, { status: 404 });

  if (pack.category === "agent_prompt") {
    const [agent] = await db.select({ id: aiAgents.id }).from(aiAgents).where(eq(aiAgents.workspaceId, wsId)).limit(1);
    if (!agent) return NextResponse.json({ error: "No AI agent found in this workspace." }, { status: 404 });
    await db
      .update(aiAgents)
      .set({ systemInstructions: pack.promptOrRule, updatedAt: new Date() })
      .where(and(eq(aiAgents.id, agent.id), eq(aiAgents.workspaceId, wsId)));
    return NextResponse.json({ ok: true, installed: pack.titleBn, target: "ai_agent" });
  }

  if (pack.category === "workflow") {
    await db.insert(automationRules).values({
      workspaceId: wsId,
      name: pack.titleBn,
      channelType: "all",
      triggerType: "order_over_amount",
      triggerKeyword: "5000",
      replyTemplate: pack.promptOrRule,
      delayMinutes: 0,
      isActive: true,
    });
    return NextResponse.json({ ok: true, installed: pack.titleBn, target: "workflow" });
  }

  return NextResponse.json({ ok: true, installed: pack.titleBn });
}
