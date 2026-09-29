import { db } from "../db";
import { aiCalls, aiCallMessages } from "../db/schema.voice";
import { cleanVoiceText } from "../lib/ai/text-cleaner";
import { and, desc, eq } from "drizzle-orm";
import { aiAgents, knowledgeItems, aiBusinessRules, aiProviderKeys } from "../db/schema.ai";
import { workspaces } from "../db/schema.core";
import { decryptSecret } from "../lib/security/encryption";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { generateText } from "ai";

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
  console.log("Starting 20-turn test with gemini-flash-lite-latest...");

  const [row] = await db
    .select()
    .from(aiProviderKeys)
    .where(eq(aiProviderKeys.workspaceId, WORKSPACE_ID))
    .limit(1);

  const apiKey = decryptSecret({ ciphertext: row.encryptedKey, iv: row.keyIv, tag: row.keyTag });
  const google = createGoogleGenerativeAI({ apiKey });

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

  // Initial greeting
  await db.insert(aiCallMessages).values({
    callId,
    workspaceId: WORKSPACE_ID,
    speaker: "ai",
    transcriptText: "আসসালামু আলাইকুম! রহমানিয়া ইনস্টিটিউটে আপনাকে স্বাগতম। কীভাবে সহযোগিতা করতে পারি?",
  });

  const [agent] = await db.select().from(aiAgents).where(eq(aiAgents.id, AGENT_ID)).limit(1);
  const [ws] = await db.select({ name: workspaces.name }).from(workspaces).where(eq(workspaces.id, WORKSPACE_ID)).limit(1);

  const businessName = ws?.name || "রহমানিয়া ইনস্টিটিউট";
  const agentName = agent?.name || "প্রতিনিধি";

  const systemPrompt = `আপনি "${agentName}" — "${businessName}" এর অফিসিয়াল প্রতিনিধি। উত্তর ১-২ বাক্যে স্পষ্ট বাংলায় দিন।`;

  const results = [];

  for (let i = 0; i < USER_TURNS.length; i++) {
    const turnNum = i + 1;
    const transcript = USER_TURNS[i];

    // Insert customer utterance
    await db.insert(aiCallMessages).values({
      callId,
      workspaceId: WORKSPACE_ID,
      speaker: "customer",
      transcriptText: transcript,
    });

    // History fetch (widget/call/turn logic)
    const recentHistory = await db
      .select({ speaker: aiCallMessages.speaker, transcriptText: aiCallMessages.transcriptText })
      .from(aiCallMessages)
      .where(eq(aiCallMessages.callId, callId))
      .orderBy(desc(aiCallMessages.createdAt))
      .limit(20);
    const history = recentHistory.reverse();
    while (history.length > 1 && history[0].speaker !== "customer") history.shift();

    const t0 = Date.now();
    try {
      // Primary model: gemini-flash-lite-latest, fallback: gemini-3.5-flash-lite
      let res;
      try {
        res = await generateText({
          model: google("gemini-flash-lite-latest"),
          system: systemPrompt,
          messages: history.map((h) => ({
            role: h.speaker === "customer" ? "user" : "assistant",
            content: cleanVoiceText(h.transcriptText),
          })),
          maxOutputTokens: 200,
          abortSignal: AbortSignal.timeout(6000),
        });
      } catch (err: any) {
        console.warn(`Turn ${turnNum}: Primary failed (${err.message.slice(0, 60)}), trying fallback...`);
        res = await generateText({
          model: google("gemini-3.5-flash-lite"),
          system: systemPrompt,
          messages: history.map((h) => ({
            role: h.speaker === "customer" ? "user" : "assistant",
            content: cleanVoiceText(h.transcriptText),
          })),
          maxOutputTokens: 200,
          abortSignal: AbortSignal.timeout(6000),
        });
      }

      const dur = Date.now() - t0;
      const text = cleanVoiceText(res.text);

      await db.insert(aiCallMessages).values({
        callId,
        workspaceId: WORKSPACE_ID,
        speaker: "ai",
        transcriptText: text,
      });

      console.log(`[PASS] Turn ${turnNum} (${dur}ms): "${text.slice(0, 80)}"`);
      results.push({ turn: turnNum, success: true, dur, historyLen: history.length, text: text.slice(0, 50) });
    } catch (err: any) {
      const dur = Date.now() - t0;
      console.error(`[FAIL] Turn ${turnNum} (${dur}ms):`, err.message);
      results.push({ turn: turnNum, success: false, dur, historyLen: history.length, error: err.message });
    }

    await new Promise((r) => setTimeout(r, 600));
  }

  console.log("\n================ 20-TURN RESULT ================");
  console.table(results);

  await db.update(aiCalls).set({ status: "completed", endedAt: new Date() }).where(eq(aiCalls.id, callId));
}

run().then(() => process.exit(0)).catch((err) => {
  console.error(err);
  process.exit(1);
});
