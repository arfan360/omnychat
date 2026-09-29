import { db } from "../db";
import { aiProviderKeys } from "../db/schema.ai";
import { eq } from "drizzle-orm";
import { decryptSecret } from "../lib/security/encryption";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { generateText } from "ai";

const WORKSPACE_ID = "4bb93f24-1d36-4f7c-a2bc-a13d57cdba85";

async function test() {
  const [row] = await db
    .select()
    .from(aiProviderKeys)
    .where(eq(aiProviderKeys.workspaceId, WORKSPACE_ID))
    .limit(1);

  if (!row) {
    console.log("No key row found!");
    return;
  }

  const apiKey = decryptSecret({ ciphertext: row.encryptedKey, iv: row.keyIv, tag: row.keyTag });
  console.log("API Key found, starts with:", apiKey.slice(0, 8), "label:", row.label);

  const google = createGoogleGenerativeAI({ apiKey });

  const candidateModels = [
    "gemini-2.5-flash",
    "gemini-2.0-flash",
    "gemini-1.5-flash",
    "gemini-1.5-flash-8b",
    "gemini-1.5-pro",
    "gemini-flash-lite-latest",
    "gemini-3.8-flash",
    "gemini-3.5-flash-lite",
  ];

  for (const modelId of candidateModels) {
    const t0 = Date.now();
    try {
      const res = await generateText({
        model: google(modelId),
        prompt: "Say 'Hello' in 1 word",
        maxOutputTokens: 20,
        abortSignal: AbortSignal.timeout(5000),
      });
      console.log(`[SUCCESS] ${modelId} in ${Date.now() - t0}ms -> "${res.text.trim()}"`);
    } catch (e: any) {
      console.log(`[FAILED] ${modelId} in ${Date.now() - t0}ms -> ${e.message?.slice(0, 120)}`);
    }
  }
}

test().then(() => process.exit(0)).catch(e => { console.error(e); process.exit(1); });
