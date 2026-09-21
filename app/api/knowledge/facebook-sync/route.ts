import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { getActiveWorkspaceContext } from "@/lib/auth/tenant";
import { db } from "@/db";
import { channels } from "@/db/schema.channels";
import { eq, and } from "drizzle-orm";
import { decryptSecret } from "@/lib/security/encryption";
import { completeForWorkspace } from "@/lib/ai/provider";

/**
 * POST /api/knowledge/facebook-sync
 * Fetches page info, description, and recent product posts from the workspace's
 * connected Facebook Page via Meta Graph API, and synthesizes it into a structured
 * Bengali Knowledge Profile using Gemini AI.
 */
export async function POST(request: NextRequest) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "অনুমোদিত নয় (Unauthorized)" }, { status: 401 });
  }

  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) {
    return NextResponse.json({ error: "কোনো সক্রিয় ওয়ার্কস্পেস পাওয়া যায়নি।" }, { status: 404 });
  }

  const workspaceId = context.activeWorkspace.id;
  const workspaceName = context.activeWorkspace.name;

  try {
    // Find connected Facebook page for this workspace
    const [fbChannel] = await db
      .select({
        id: channels.id,
        displayName: channels.displayName,
        externalAccountId: channels.externalAccountId,
        encryptedCredentials: channels.encryptedCredentials,
        credentialsIv: channels.credentialsIv,
        credentialsTag: channels.credentialsTag,
        status: channels.status,
      })
      .from(channels)
      .where(and(eq(channels.workspaceId, workspaceId), eq(channels.channelType, "facebook")))
      .limit(1);

    if (!fbChannel || !fbChannel.externalAccountId || !fbChannel.encryptedCredentials) {
      return NextResponse.json(
        {
          error:
            "আপনার ওয়ার্কস্পেসে কোনো ফেসবুক পেজ কানেক্ট করা নেই। দয়া করে আগে Channels পেজ থেকে আপনার ফেসবুক পেজটি কানেক্ট করুন।",
        },
        { status: 400 }
      );
    }

    if (!fbChannel.credentialsIv || !fbChannel.credentialsTag) {
      return NextResponse.json(
        { error: "ফেসবুক পেজের ক্রেডেনশিয়াল সুরক্ষিতভাবে ডিক্রিপ্ট করা সম্ভব হয়নি।" },
        { status: 400 }
      );
    }

    // Decrypt page access token
    const pageAccessToken = decryptSecret({
      ciphertext: fbChannel.encryptedCredentials,
      iv: fbChannel.credentialsIv,
      tag: fbChannel.credentialsTag,
    });

    const pageId = fbChannel.externalAccountId;

    // Fetch Page Profile & Recent Posts from Meta Graph API
    const fields = "name,about,description,emails,phone,single_line_address,website,feed.limit(15){message,created_time}";
    const metaRes = await fetch(
      `https://graph.facebook.com/v20.0/${pageId}?fields=${encodeURIComponent(fields)}&access_token=${encodeURIComponent(pageAccessToken)}`,
      { signal: AbortSignal.timeout(12000) }
    );

    const metaData = await metaRes.json().catch(() => ({}));

    if (!metaRes.ok || metaData.error) {
      const fbErrMsg = metaData.error?.message || "ফেসবুক গ্রাফ এপিআই রেসপন্স দেয়নি।";
      return NextResponse.json(
        { error: `ফেসবুক থেকে ডাটা ফেচ করতে সমস্যা হয়েছে: ${fbErrMsg}` },
        { status: 400 }
      );
    }

    const pageName = metaData.name || fbChannel.displayName;
    const about = metaData.about || "";
    const description = metaData.description || "";
    const phone = metaData.phone || "";
    const email = Array.isArray(metaData.emails) ? metaData.emails.join(", ") : "";
    const address = metaData.single_line_address || "";
    const website = metaData.website || "";

    const rawPosts: Array<{ message?: string; created_time?: string }> = metaData.feed?.data || [];
    const postMessages = rawPosts
      .map((p) => p.message?.trim())
      .filter((msg): msg is string => Boolean(msg && msg.length > 5));

    const combinedRawText = [
      `ফেসবুক পেজের নাম: ${pageName}`,
      about ? `পেজ অ্যাবাউট: ${about}` : "",
      description ? `পেজের বিবরণ: ${description}` : "",
      phone ? `ফোন নম্বর: ${phone}` : "",
      email ? `ইমেইল: ${email}` : "",
      address ? `ঠিকানা: ${address}` : "",
      website ? `ওয়েবসাইট: ${website}` : "",
      postMessages.length > 0
        ? `\nসাম্প্রতিক ফেসবুক পোস্টসমূহ (পণ্য, মূল্য ও অফার):\n${postMessages.map((m, idx) => `[পোস্ট ${idx + 1}]: ${m}`).join("\n\n")}`
        : "সাম্প্রতিক কোনো পাবলিক পোস্টের টেক্সট পাওয়া যায়নি।",
    ]
      .filter(Boolean)
      .join("\n");

    // Call Gemini AI to structure into clean Bengali Markdown
    const aiPrompt = `
You are an expert e-commerce knowledge architect.
The business/store name is "${workspaceName}".
We have extracted the store's official Facebook Page information and recent promotional/product posts:

"""
${combinedRawText.slice(0, 15000)}
"""

Your task is to synthesize this into a well-organized, accurate, and comprehensive Store Knowledge Profile in natural Bengali (বাংলা).
The AI agent will use this document to answer customer questions about products, availability, prices, benefits, delivery, and alternatives!

STRUCTURE YOUR OUTPUT IN THIS EXACT MARKDOWN FORMAT:
# ${pageName} - ফেসবুক পেজ নলেজ প্রোফাইল

### 🏪 ব্যবসা ও পেজ পরিচিতি (About the Business & Page)
- ব্যবসার মূল কার্যক্রম, বৈশিষ্ট্য ও বিশেষত্ব।

### 🛍️ পণ্যসমূহ, অফার ও মূল্যতালিকা (Products, Offers & Pricing)
- ফেসবুক পোস্টে পাওয়া সকল পণ্য/সার্ভিসের নাম, বিবরণ ও মূল্য সুস্পষ্টভাবে পয়েন্ট আকারে লিখুন।

### 🚚 ডেলিভারি ও অর্ডার পলিসি (Delivery & Ordering)
- ডেলিভারি চার্জ, ক্যাশ অন ডেলিভারি বা অর্ডার করার নিয়ম। (তথ্য না থাকলে নোট দিন)

### 📞 অফিসিয়াল যোগাযোগ ও ঠিকানা (Contact & Hours)
- ফোন: ${phone || "পেজে উল্লেখ নেই"}
- ইমেইল: ${email || "পেজে উল্লেখ নেই"}
- ঠিকানা: ${address || "পেজে উল্লেখ নেই"}
- ওয়েবসাইট: ${website || "পেজে উল্লেখ নেই"}

### ❓ সাধারণ প্রশ্নোত্তর (Customer FAQs)
- কাস্টমারদের সচরাচর জিজ্ঞাসার ৩-৪টি সরাসরি প্রশ্ন ও উত্তর।
`.trim();

    let synthesizedSummary = "";
    try {
      const completion = await completeForWorkspace(workspaceId, {
        systemPrompt: "You are a professional business knowledge curator. Output clean Bengali markdown with high clarity.",
        history: [{ role: "user", content: aiPrompt }],
        maxTokens: 1800,
      });
      synthesizedSummary = completion.text.trim();
    } catch {
      synthesizedSummary = `# ${pageName} - ফেসবুক পেজ নলেজ\n\n${combinedRawText.slice(0, 4000)}`;
    }

    return NextResponse.json({
      ok: true,
      pageName,
      postCount: postMessages.length,
      aiSummary: synthesizedSummary,
      detectedPhones: phone ? [phone] : [],
      detectedEmails: email ? [email] : [],
      sourceUrl: `https://facebook.com/${pageId}`,
    });
  } catch (err: unknown) {
    console.error("Error in /api/knowledge/facebook-sync:", err);
    const errorMessage = err instanceof Error ? err.message : "ফেসবুক ডাটা সিঙ্ক করার সময় ত্রুটি ঘটেছে।";
    return NextResponse.json({ error: errorMessage }, { status: 400 });
  }
}
