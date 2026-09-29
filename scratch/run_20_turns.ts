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
  "১. আসসালামু আলাইকুম",
  "২. কেমন আছেন?",
  "৩. আপনাদের প্রতিষ্ঠান সম্পর্কে বলুন",
  "৪. এখানে কি কি কোর্স করানো হয়?",
  "৫. কোর্স ফি কত?",
  "৬. ভর্তি হওয়ার নিয়ম কি?",
  "৭. অনলাইনে ক্লাস করার সুযোগ আছে কি?",
  "৮. ক্লাসের সময়সূচী কেমন?",
  "৯. সার্টিফিকেট দেওয়া হয় কি?",
  "১০. শিক্ষক কারা আছেন?",
  "১১. কোর্সের মেয়াদ কতদিন?",
  "১২. পেমেন্ট কিভাবে করতে হয়?",
  "১৩. বিকাশে পেমেন্ট নেওয়া হয় কি?",
  "১৪. ক্লাস মিস হলে কি ব্যাকআপ পাওয়া যায়?",
  "১৫. আমি কি সরাসরি অফিসে এসে কথা বলতে পারি?",
  "১৬. অফিসের ঠিকানা কোথায়?",
  "১৭. অফিস কখন খোলা থাকে?",
  "১৮. যোগাযোগের ফোন নম্বর কি?",
  "১৯. ভর্তির শেষ তারিখ কবে?",
  "২০. অনেক ধন্যবাদ তথ্যের জন্য"
];

async function run() {
  console.log("Starting 20-turn test with direct model resolution...");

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

  const results = [];

  for (let i = 0; i < USER_TURNS.length; i++) {
    const turnNum = i + 1;
    const transcript = USER_TURNS[i];
    const turnStart = Date.now();

    console.log(`\n--- Starting Turn ${turnNum} ---`);
    console.log(`User: ${transcript}`);

    // Insert customer utterance
    await db.insert(aiCallMessages).values({
      callId,
      workspaceId: WORKSPACE_ID,
      speaker: "customer",
      transcriptText: transcript,
    });

    // Fetch history exactly as widget/call/turn/route.ts
    const recentHistory = await db
      .select({ speaker: aiCallMessages.speaker, transcriptText: aiCallMessages.transcriptText })
      .from(aiCallMessages)
      .where(eq(aiCallMessages.callId, callId))
      .orderBy(desc(aiCallMessages.createdAt))
      .limit(20);
    const history = recentHistory.reverse();
    while (history.length > 1 && history[0].speaker !== "customer") history.shift();

    console.log(`History count: ${history.length}, first speaker: ${history[0]?.speaker}, last speaker: ${history[history.length - 1]?.speaker}`);

    try {
      const completionStart = Date.now();
      const result = await completeForWorkspace(WORKSPACE_ID, {
        systemPrompt,
        history: history.map((h) => ({
          role: h.speaker === "customer" ? "user" : "assistant",
          content: cleanVoiceText(h.transcriptText),
        })),
        maxTokens: 500,
        timeoutMs: 20000,
      });
      const completionTime = Date.now() - completionStart;
      const replyText = cleanVoiceText(result.text);

      console.log(`Turn ${turnNum} AI replied in ${completionTime}ms: "${replyText.slice(0, 100)}"`);

      // Insert AI utterance
      await db.insert(aiCallMessages).values({
        callId,
        workspaceId: WORKSPACE_ID,
        speaker: "ai",
        transcriptText: replyText,
      });

      results.push({
        turn: turnNum,
        success: true,
        historyCount: history.length,
        completionTimeMs: completionTime,
        reply: replyText.slice(0, 60),
      });
    } catch (err: any) {
      console.error(`Turn ${turnNum} ERROR:`, err.message);
      results.push({
        turn: turnNum,
        success: false,
        historyCount: history.length,
        error: err.message,
      });
    }

    // Short gap
    await new Promise((r) => setTimeout(r, 500));
  }

  console.log("\n================ 20-TURN TEST SUMMARY ================");
  console.table(results);

  await db.update(aiCalls).set({ status: "completed", endedAt: new Date() }).where(eq(aiCalls.id, callId));
  console.log("Test finished.");
}

run().then(() => process.exit(0)).catch((err) => {
  console.error(err);
  process.exit(1);
});
