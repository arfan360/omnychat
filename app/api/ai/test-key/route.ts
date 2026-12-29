import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { generateText } from "ai";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createOpenAI } from "@ai-sdk/openai";
import { createAnthropic } from "@ai-sdk/anthropic";
import { createGroq } from "@ai-sdk/groq";
import { createMistral } from "@ai-sdk/mistral";
import { createCohere } from "@ai-sdk/cohere";
import { z } from "zod";

const TestKeySchema = z.object({
  provider: z.string().min(1),
  model: z.string().min(1),
  apiKey: z.string().min(5),
});

/**
 * AI API Key Diagnostics & Testing API.
 * Returns crystal-clear, plain Bengali explanations of any API key or quota issue.
 */
export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "অননুমোদিত অনুরোধ। দয়া করে লগইন করুন।" }, { status: 401 });
  }

  const body = await req.json().catch(() => ({}));
  const parsed = TestKeySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { success: false, message: "দয়া করে সঠিক প্রোভাইডার, মডেল এবং API Key প্রদান করুন।" },
      { status: 400 }
    );
  }

  const { provider, model: modelId, apiKey } = parsed.data;

  try {
    let modelInstance;
    switch (provider) {
      case "google":
        modelInstance = createGoogleGenerativeAI({ apiKey })(modelId);
        break;
      case "openai":
        modelInstance = createOpenAI({ apiKey })(modelId);
        break;
      case "anthropic":
        modelInstance = createAnthropic({ apiKey })(modelId);
        break;
      case "groq":
        modelInstance = createGroq({ apiKey })(modelId);
        break;
      case "mistral":
        modelInstance = createMistral({ apiKey })(modelId);
        break;
      case "cohere":
        modelInstance = createCohere({ apiKey })(modelId);
        break;
      case "deepseek":
        modelInstance = createOpenAI({ apiKey, baseURL: "https://api.deepseek.com/v1" })(modelId);
        break;
      case "together":
        modelInstance = createOpenAI({ apiKey, baseURL: "https://api.together.xyz/v1" })(modelId);
        break;
      case "openrouter":
        modelInstance = createOpenAI({ apiKey, baseURL: "https://openrouter.ai/api/v1" })(modelId);
        break;
      default:
        return NextResponse.json(
          { success: false, message: `অসমর্থিত AI প্রোভাইডার: ${provider}` },
          { status: 400 }
        );
    }

    // Run a tiny 1-token test prompt
    const testResult = await generateText({
      model: modelInstance,
      system: "You are a test validator. Reply with only one word: OK.",
      prompt: "Ping",
      maxOutputTokens: 5,
    });

    return NextResponse.json({
      success: true,
      message: `✅ অভিনন্দন! আপনার "${modelId}" API Key সম্পূর্ণ সক্রিয় ও কার্যকরভাবে কানেক্ট হয়েছে।`,
      output: testResult.text.trim(),
    });
  } catch (err: unknown) {
    const errRecord = err && typeof err === "object" ? (err as Record<string, unknown>) : null;
    const errStr = (err instanceof Error ? err.message : String(err)).toLowerCase();
    const causeRecord = errRecord?.cause && typeof errRecord.cause === "object" ? (errRecord.cause as Record<string, unknown>) : null;
    const dataRecord = errRecord?.data && typeof errRecord.data === "object" ? (errRecord.data as Record<string, unknown>) : null;
    const dataErrorRecord = dataRecord?.error && typeof dataRecord.error === "object" ? (dataRecord.error as Record<string, unknown>) : null;

    const statusCode = (errRecord?.statusCode || errRecord?.status || dataErrorRecord?.code || causeRecord?.status) as number | undefined;

    let friendlyMessage = "❌ এআই কী পরীক্ষায় সমস্যা হয়েছে।";

    // 1. Invalid / Unauthorized Key (401 / 403)
    if (
      statusCode === 401 ||
      statusCode === 403 ||
      errStr.includes("401") ||
      errStr.includes("403") ||
      errStr.includes("invalid api key") ||
      errStr.includes("incorrect api key") ||
      errStr.includes("api_key_invalid") ||
      errStr.includes("permission_denied") ||
      errStr.includes("unauthorized")
    ) {
      friendlyMessage =
        "❌ আপনার API Key টি সঠিক নয় বা মেয়াদোত্তীর্ণ। দয়া করে প্রোভাইডারের কনসোল (Google AI Studio / OpenAI / Groq) থেকে পুনরায় ফ্রেশ Key কপি করে পেস্ট করুন।";
    }
    // 2. Quota Exceeded / Out of Balance (429)
    else if (
      statusCode === 429 ||
      errStr.includes("429") ||
      errStr.includes("quota") ||
      errStr.includes("resource_exhausted") ||
      errStr.includes("exceeded your current quota") ||
      errStr.includes("insufficient_quota") ||
      errStr.includes("rate limit")
    ) {
      friendlyMessage =
        "⚠️ আপনার AI অ্যাকাউন্টের ফ্রি কোটা বা ক্রেডিট ব্যালেন্স শেষ হয়ে গেছে (Quota Exceeded)। দয়া করে নতুন একটি ফ্রি Gemini/Groq Key ব্যবহার করুন অথবা ব্যালেন্স রিচার্জ করুন।";
    }
    // 3. Model Not Found / Unsupported (404)
    else if (
      statusCode === 404 ||
      errStr.includes("404") ||
      errStr.includes("not_found") ||
      errStr.includes("is not found") ||
      errStr.includes("not supported")
    ) {
      friendlyMessage =
        `⚠️ "${modelId}" মডেলটি এই API Key দিয়ে অ্যাক্সেস করা যাচ্ছে না। দয়া করে ড্রপডাউন থেকে অন্য কোনো মডেল (যেমন: Gemini 2.5 Flash বা Llama 3.3) নির্বাচন করুন।`;
    }
    // 4. General network or timeout
    else {
      friendlyMessage = `⚠️ এআই সংযোগে সমস্যা: ${err instanceof Error ? err.message : String(err)}`;
    }

    return NextResponse.json({
      success: false,
      message: friendlyMessage,
    });
  }
}
