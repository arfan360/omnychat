import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { getActiveWorkspaceContext } from "@/lib/auth/tenant";

export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) {
    return NextResponse.json({ error: "No workspace" }, { status: 400 });
  }

  const body = await req.json().catch(() => ({}));
  const prompt = String(body.prompt ?? "").trim();
  const channel = String(body.channel ?? "sms");
  const workspaceName = context.activeWorkspace.name;

  if (!prompt) {
    return NextResponse.json({ error: "Prompt is required" }, { status: 400 });
  }

  // Generate courteous, context-aware announcement tailored for schools, madrasahs, or shops
  const isMadrasah = workspaceName.toLowerCase().includes("madrasah") || workspaceName.toLowerCase().includes("institute") || prompt.includes("ছুটি") || prompt.includes("মাদ্রাসা") || prompt.includes("অভিভাবক");

  let draftedMessage = "";

  if (isMadrasah) {
    if (prompt.includes("ছুটি") || prompt.includes("holiday")) {
      draftedMessage = `আসসালামু আলাইকুম সম্মানিত অভিভাবক,\n${workspaceName}-এর সকল সম্মানিত অভিভাবক ও শুভানুধ্যায়ীদের অবগতির জন্য জানানো যাচ্ছে যে, ${prompt} উপলক্ষে মাদ্রাসার সকল শ্রেণি কার্যক্রম সাময়িকভাবে স্থগিত থাকবে। ইনশাআল্লাহ নির্ধারিত সময়ে আবার ক্লাস শুরু হবে। যেকোনো প্রয়োজনে মাদ্রাসার অফিসে যোগাযোগ করুন। ধন্যবাদ।`;
    } else if (prompt.includes("ফি") || prompt.includes("fee")) {
      draftedMessage = `আসসালামু আলাইকুম সম্মানিত অভিভাবক,\n${workspaceName}-এর সকল ছাত্র-ছাত্রীদের সম্মানিত অভিভাবকদের সদয় দৃষ্টি আকর্ষণ করছি: ${prompt}। আপনার সন্তানের মাসিক ফি মাদ্রাসার হিসাব শাখায় পরিশোধ করার জন্য বিনীত অনুরোধ করা হচ্ছে। জাযাকুমুল্লাহু খাইরান।`;
    } else {
      draftedMessage = `আসসালামু আলাইকুম সম্মানিত অভিভাবক,\n${workspaceName} থেকে জরুরি বিজ্ঞপ্তি: ${prompt}। শিক্ষার্থীদের সার্বিক কল্যাণে আপনাদের আন্তরিক সহযোগিতা কামনা করছি। ধন্যবাদ।`;
    }
  } else {
    // E-commerce or general retail
    if (prompt.includes("অফার") || prompt.includes("ছাড়") || prompt.includes("discount") || prompt.includes("sale")) {
      draftedMessage = `প্রিয় গ্রাহক,\n${workspaceName}-এ শুরু হয়েছে বিশেষ ধামাকা অফার! ${prompt}। সীমিত সময়ের এই অফার উপভোগ করতে এখনই আমাদের শপে ভিজিট করুন অথবা ইনবক্সে অর্ডার কনফার্ম করুন। ধন্যবাদ!`;
    } else {
      draftedMessage = `সম্মানিত গ্রাহক,\n${workspaceName}-এর পক্ষ থেকে গুরুত্বপূর্ণ বার্তা: ${prompt}। আপনার যেকোনো প্রশ্ন বা অর্ডারের জন্য আমাদের ইনবক্সে সরাসরি মেসেজ করুন। সবসময় সাথে থাকার জন্য ধন্যবাদ!`;
    }
  }

  return NextResponse.json({
    ok: true,
    draft: draftedMessage,
  });
}
