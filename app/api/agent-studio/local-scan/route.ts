import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSession } from "@/lib/auth/session";
import { getActiveWorkspaceContext } from "@/lib/auth/tenant";
import { scanLocalFolder } from "@/lib/agent-studio/workspace-files";

export const runtime = "nodejs";

const ScanSchema = z.object({
  folderPath: z.string().min(1).max(500),
  filter: z.enum(["video", "media", "all"]).default("video"),
  limit: z.number().int().min(1).max(150).default(50),
});

export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) {
    return NextResponse.json({ error: "No workspace found" }, { status: 404 });
  }
  if (!["owner", "admin"].includes(context.activeWorkspace.role)) {
    return NextResponse.json(
      { error: "Forbidden", message: "শুধুমাত্র মালিক বা অ্যাডমিন লোকাল ফোল্ডার স্ক্যান করতে পারবেন।" },
      { status: 403 }
    );
  }

  const body = await req.json().catch(() => ({}));
  const parsed = ScanSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "invalid_payload", message: "সঠিক ফোল্ডার পথ লিখুন (যেমন C:\\Users\\Name\\Videos)।" },
      { status: 400 }
    );
  }

  try {
    const result = await scanLocalFolder(parsed.data.folderPath, {
      filter: parsed.data.filter,
      limit: parsed.data.limit,
    });
    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      { error: "scan_failed", message: err instanceof Error ? err.message : "ফোল্ডার স্ক্যান করা যায়নি।" },
      { status: 400 }
    );
  }
}
