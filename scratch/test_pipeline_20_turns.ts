import { completeForWorkspace } from "../lib/ai/provider";
import { cleanVoiceText } from "../lib/ai/text-cleaner";

const WORKSPACE_ID = "4bb93f24-1d36-4f7c-a2bc-a13d57cdba85";

const USER_UTTERANCES = [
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

async function runTest() {
  console.log("===============================================================");
  console.log("STARTING 20-TURN CONTINUOUS CONVERSATION PIPELINE AUDIT TEST");
  console.log("Testing completeForWorkspace with real workspace keys & AI models");
  console.log("===============================================================\n");

  const systemPrompt = [
    `আপনি "রহমানিয়া ইনস্টিটিউট"-এর অফিসিয়াল প্রতিনিধি। আপনি সরাসরি ফোনে কাস্টমারের সাথে কথা বলছেন।`,
    `🎯 পরম নিয়ম: উত্তর সবসময় ১ থেকে ২ বাক্যের মধ্যে একদম সংক্ষিপ্ত, স্পষ্ট ও টু-দ্য-পয়েন্ট রাখুন। কোনো মার্কডাউন বা স্টার ব্যবহার করবেন না।`
  ].join("\n");

  // In-memory conversation history simulating 20 turns
  const history: Array<{ role: "user" | "assistant"; content: string }> = [];

  const turnResults: Array<{
    turn: number;
    userInput: string;
    aiReply: string;
    latencyMs: number;
    status: "PASS" | "FAIL";
    historyLength: number;
  }> = [];

  for (let i = 0; i < USER_UTTERANCES.length; i++) {
    const turnNumber = i + 1;
    const userInput = USER_UTTERANCES[i];

    // 1. Add user turn to conversation history
    history.push({ role: "user", content: userInput });

    // 2. Sliding window of last 20 messages (Widget turn logic)
    const windowHistory = history.slice(-20);
    while (windowHistory.length > 1 && windowHistory[0].role !== "user") {
      windowHistory.shift();
    }

    const start = Date.now();
    try {
      const result = await completeForWorkspace(WORKSPACE_ID, {
        systemPrompt,
        history: windowHistory,
        maxTokens: 300,
        timeoutMs: 15000,
      });

      const latencyMs = Date.now() - start;
      const cleanReply = cleanVoiceText(result.text);

      // 3. Add AI reply to history
      history.push({ role: "assistant", content: cleanReply });

      const pass = cleanReply.length > 0 && latencyMs < 10000;
      turnResults.push({
        turn: turnNumber,
        userInput,
        aiReply: cleanReply,
        latencyMs,
        status: pass ? "PASS" : "FAIL",
        historyLength: windowHistory.length,
      });

      console.log(`[Turn ${turnNumber.toString().padStart(2, " ")}] [${latencyMs}ms] [History: ${windowHistory.length}]`);
      console.log(`  👤 User: "${userInput}"`);
      console.log(`  🤖 AI  : "${cleanReply}"\n`);
    } catch (err) {
      const latencyMs = Date.now() - start;
      console.error(`❌ [Turn ${turnNumber}] FAILED after ${latencyMs}ms:`, err);
      turnResults.push({
        turn: turnNumber,
        userInput,
        aiReply: `ERROR: ${err instanceof Error ? err.message : String(err)}`,
        latencyMs,
        status: "FAIL",
        historyLength: windowHistory.length,
      });
    }

    // Short realistic pause between turns (200ms)
    await new Promise((r) => setTimeout(r, 200));
  }

  console.log("===============================================================");
  console.log("20-TURN CONTINUOUS CONVERSATION AUDIT SUMMARY");
  console.log("===============================================================");
  const passedTurns = turnResults.filter((t) => t.status === "PASS").length;
  const avgLatency = Math.round(turnResults.reduce((acc, t) => acc + t.latencyMs, 0) / turnResults.length);
  console.log(`Total Turns Tested: ${turnResults.length}`);
  console.log(`Passed Turns      : ${passedTurns} / ${turnResults.length} (${Math.round((passedTurns / turnResults.length) * 100)}%)`);
  console.log(`Average Latency   : ${avgLatency}ms`);

  // Explicit check on Milestone Turns 1, 5, 10, 15, 20
  console.log("\n--- MILESTONE TURN VERIFICATIONS ---");
  for (const t of [1, 5, 10, 15, 20]) {
    const res = turnResults.find((r) => r.turn === t);
    if (res) {
      console.log(`Turn ${t.toString().padStart(2, " ")}: ${res.status} (${res.latencyMs}ms) -> "${res.aiReply.slice(0, 50)}..."`);
    }
  }

  process.exit(passedTurns === 20 ? 0 : 1);
}

runTest().catch((err) => {
  console.error("Fatal test error:", err);
  process.exit(1);
});
