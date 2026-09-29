import { db } from "../db";
import { aiCalls, aiCallMessages } from "../db/schema.voice";
import { completeForWorkspace } from "../lib/ai/provider";
import { cleanVoiceText } from "../lib/ai/text-cleaner";
import { and, desc, eq } from "drizzle-orm";
import { aiAgents, knowledgeItems, aiBusinessRules } from "../db/schema.ai";
import { workspaces } from "../db/schema.core";

const WORKSPACE_ID = "4bb93f24-1d36-4f7c-a2bc-a13d57cdba85";
const AGENT_ID = "deb664b0-2256-4376-a5bf-8076c0465a31";

const USER_TURNS = [
  "আসসালামু আলাইকুম",
  "কেমন আছেন?",
  "আপনাদের প্রতিষ্ঠান সম্পর্কে বলুন",
  "এখানে কি কি কোর্স করানো হয়?",
  "কোর্স ফি কত?",
  "ভর্তি হওয়ার নিয়ম কি?",
  "অনলাইনে ক্লাস করার সুযোগ আছে কি?",
  "ক্লাসের সময়সূচী কেমন?",
  "সার্টিফিকেট দেওয়া হয় কি?",
  "শিক্ষক কারা আছেন?",
  "কোর্সের মেয়াদ কতদিন?",
  "পেমেন্ট কিভাবে করতে হয়?",
  "বিকাশে পেমেন্ট নেওয়া হয় কি?",
  "ক্লাস মিস হলে কি ব্যাকআপ পাওয়া যায়?",
  "আমি কি সরাসরি অফিসে এসে কথা বলতে পারি?",
  "অফিসের ঠিকানা কোথায়?",
  "অফিস কখন খোলা থাকে?",
  "যোগাযোগের ফোন নম্বর কি?",
  "ভর্তির শেষ তারিখ কবে?",
  "অনেক ধন্যবাদ তথ্যের জন্য"
];

async function simulateTurn(callId: string, transcript: string, turnNumber: number) {
  const start = Date.now();
  console.log(`\n========================================`);
  console.log(`Turn ${turnNumber}: Customer says: "${transcript}"`);

  // 1. Insert customer message into aiCallMessages
  await db.insert(aiCallMessages).values({
    callId,
    workspaceId: WORKSPACE_ID,
    speaker: "customer",
    transcriptText: transcript,
  });

  // 2. Resolve Agent, Rules, Knowledge
  const [agent] = await db.select().from(aiAgents).where(eq(aiAgents.id, AGENT_ID)).limit(1);
  const knowledge = await db
    .select({ title: knowledgeItems.title, content: knowledgeItems.content })
    .from(knowledgeItems)
    .where(and(eq(knowledgeItems.workspaceId, WORKSPACE_ID), eq(knowledgeItems.isActive, true)))
    .limit(50);
  const rules = await db
    .select({ ruleText: aiBusinessRules.ruleText })
    .from(aiBusinessRules)
    .where(and(eq(aiBusinessRules.workspaceId, WORKSPACE_ID), eq(aiBusinessRules.isActive, true)));

  // 3. Load history exactly as widget/call/turn does:
  const recentHistory = await db
    .select({ speaker: aiCallMessages.speaker, transcriptText: aiCallMessages.transcriptText })
    .from(aiCallMessages)
    .where(eq(aiCallMessages.callId, callId))
    .orderBy(desc(aiCallMessages.createdAt))
    .limit(20);
  const history = recentHistory.reverse();
  while (history.length > 1 && history[0].speaker !== "customer") history.shift();

  console.log(`History length: ${history.length}, first speaker: ${history[0]?.speaker}, last speaker: ${history[history.length - 1]?.speaker}`);

  const [ws] = await db
    .select({ name: workspaces.name })
    .from(workspaces)
    .where(eq(workspaces.id, WORKSPACE_ID))
    .limit(1);

  const businessName = ws?.name || "Omnichat Store";
  const agentName = agent?.name || `${businessName} AI Assistant`;

  const systemPrompt = [
    `আপনি "${agentName}" — "${businessName}" এর অফিসিয়াল প্রতিনিধি।`,
    `উত্তর সবসময় ১ থেকে ২ বাক্যের মধ্যে একদম সংক্ষিপ্ত, স্পষ্ট ও টু-দ্য-পয়েন্ট রাখুন।`,
  ].join("\n");

  // 4. Call AI
  try {
    const aiStart = Date.now();
    const result = await completeForWorkspace(WORKSPACE_ID, {
      systemPrompt,
      history: history.map((h) => ({
        role: h.speaker === "customer" ? "user" : "assistant",
        content: cleanVoiceText(h.transcriptText),
      })),
      maxTokens: 500,
      timeoutMs: 20000,
    });
    const aiDuration = Date.now() - aiStart;
    const replyText = cleanVoiceText(result.text);

    console.log(`AI Response (${aiDuration}ms): "${replyText}"`);

    // 5. Insert AI message
    await db.insert(aiCallMessages).values({
      callId,
      workspaceId: WORKSPACE_ID,
      speaker: "ai",
      transcriptText: replyText,
    });

    console.log(`Turn ${turnNumber} completed successfully in ${Date.now() - start}ms.`);
    return { success: true, replyText, durationMs: Date.now() - start };
  } catch (err: any) {
    console.error(`Turn ${turnNumber} FAILED:`, err);
    return { success: false, error: err.message, durationMs: Date.now() - start };
  }
}

async function run() {
  console.log("Creating new test call...");
  const [call] = await db
    .insert(aiCalls)
    .values({
      workspaceId: WORKSPACE_ID,
      agentId: AGENT_ID,
      source: "browser",
      direction: "inbound",
      status: "active",
      callingMode: "computer",
      startedAt: new Date(),
    })
    .returning({ id: aiCalls.id });

  const callId = call.id;
  console.log("Call created:", callId);

  // Initial greeting
  await db.insert(aiCallMessages).values({
    callId,
    workspaceId: WORKSPACE_ID,
    speaker: "ai",
    transcriptText: "আসসালামু আলাইকুম! রহমানিয়া ইনস্টিটিউটে আপনাকে স্বাগতম। কীভাবে সহযোগিতা করতে পারি?",
  });

  const results = [];
  for (let i = 0; i < USER_TURNS.length; i++) {
    const res = await simulateTurn(callId, USER_TURNS[i], i + 1);
    results.push({ turn: i + 1, ...res });
    // short delay between turns
    await new Promise((r) => setTimeout(r, 1000));
  }

  console.log("\n================ SUMMARY ================");
  console.table(results);

  // cleanup test call
  await db.update(aiCalls).set({ status: "completed", endedAt: new Date() }).where(eq(aiCalls.id, callId));
  console.log("Test call ended.");
}

run().then(() => process.exit(0)).catch((err) => {
  console.error(err);
  process.exit(1);
});
