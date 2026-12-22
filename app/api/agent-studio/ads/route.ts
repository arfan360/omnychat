import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSession } from "@/lib/auth/session";
import { getActiveWorkspaceContext } from "@/lib/auth/tenant";
import {
  AD_PLATFORMS,
  createAdCampaignDraft,
  decideAdDraft,
  listAdAccounts,
  listAdDrafts,
  OFFICIAL_BILLING_LINKS,
  saveAdAccount,
} from "@/lib/social/ads-and-comments";

export const runtime = "nodejs";

const CreateDraftSchema = z.object({
  mode: z.literal("draft"),
  platform: z.enum(AD_PLATFORMS),
  campaignName: z.string().min(2).max(160),
  objective: z.enum(["traffic", "messages", "sales", "video_views", "leads"]).default("traffic"),
  dailyBudget: z.number().positive().max(1_000_000),
  currency: z.string().min(3).max(6).default("USD"),
  durationDays: z.number().int().min(1).max(90).default(7),
  targetAudience: z.string().min(2).max(400),
  adCopy: z.string().min(2).max(2000),
  destinationUrl: z.string().max(400).optional(),
  mediaPath: z.string().max(400).optional(),
});

const SaveAccountSchema = z.object({
  mode: z.literal("account"),
  platform: z.enum(AD_PLATFORMS),
  displayName: z.string().min(1).max(120),
  adAccountId: z.string().min(1).max(120),
  accessToken: z.string().min(5).max(4000),
  developerToken: z.string().max(500).optional(),
});

const DecideSchema = z.object({
  actionId: z.string().uuid(),
  decision: z.enum(["approve_launch", "reject"]),
});

export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace found" }, { status: 404 });

  try {
    const [drafts, accounts] = await Promise.all([
      listAdDrafts(context.activeWorkspace.id),
      listAdAccounts(context.activeWorkspace.id),
    ]);
    return NextResponse.json({ drafts, accounts, billingLinks: OFFICIAL_BILLING_LINKS });
  } catch (err) {
    return NextResponse.json(
      { error: "load_failed", message: err instanceof Error ? err.message : "লোড করা যায়নি।" },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace found" }, { status: 404 });
  if (!["owner", "admin"].includes(context.activeWorkspace.role)) {
    return NextResponse.json(
      { error: "Forbidden", message: "শুধুমাত্র মালিক বা অ্যাডমিন অ্যাড বা বিলিং অ্যাকাউন্ট পরিচালনা করতে পারবেন।" },
      { status: 403 }
    );
  }

  const body = await req.json().catch(() => ({}));
  if (body?.mode === "account") {
    const parsed = SaveAccountSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "invalid_payload", message: "সঠিক Ads Account ID ও Token দিন।" }, { status: 400 });
    }
    const saved = await saveAdAccount(context.activeWorkspace.id, parsed.data);
    return NextResponse.json({ ok: true, account: saved });
  }

  const parsed = CreateDraftSchema.safeParse({ ...body, mode: "draft" });
  if (!parsed.success) {
    return NextResponse.json({ error: "invalid_payload", message: "অ্যাড ক্যাম্পেইনের তথ্য সঠিকভাবে দিন।" }, { status: 400 });
  }
  const draft = await createAdCampaignDraft(context.activeWorkspace.id, parsed.data);
  return NextResponse.json({ ok: true, draft });
}

export async function PATCH(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace found" }, { status: 404 });
  if (!["owner", "admin"].includes(context.activeWorkspace.role)) {
    return NextResponse.json(
      { error: "Forbidden", message: "শুধুমাত্র মালিক বা অ্যাডমিন অ্যাড অনুমোদন করতে পারবেন।" },
      { status: 403 }
    );
  }

  const body = await req.json().catch(() => ({}));
  const parsed = DecideSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "invalid_payload" }, { status: 400 });
  }

  const outcome = await decideAdDraft(
    context.activeWorkspace.id,
    session.userId,
    parsed.data.actionId,
    parsed.data.decision
  );
  return NextResponse.json(outcome, { status: outcome.ok ? 200 : 400 });
}
