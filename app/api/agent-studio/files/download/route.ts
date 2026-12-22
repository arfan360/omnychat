import fs from "node:fs/promises";
import path from "node:path";
import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { getActiveWorkspaceContext } from "@/lib/auth/tenant";
import { classifyFile, resolveSafeStudioPath } from "@/lib/agent-studio/workspace-files";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) {
    return NextResponse.json({ error: "No workspace found" }, { status: 404 });
  }

  const relPath = req.nextUrl.searchParams.get("path") || "";
  const preview = req.nextUrl.searchParams.get("preview") === "1";

  try {
    const { absPath } = resolveSafeStudioPath(context.activeWorkspace.id, relPath);
    const stat = await fs.stat(absPath);
    if (!stat.isFile()) {
      return NextResponse.json({ error: "Not a file" }, { status: 404 });
    }
    const bytes = await fs.readFile(absPath);
    const fileName = path.basename(absPath);
    const meta = classifyFile(fileName);

    const headers = new Headers();
    headers.set("X-Content-Type-Options", "nosniff");

    if (preview && (meta.ext === ".html" || meta.ext === ".htm")) {
      headers.set("Content-Type", "text/html; charset=utf-8");
      // Strictly sandboxed so previewed user/AI HTML cannot access app session or cookies
      headers.set("Content-Security-Policy", "sandbox allow-scripts allow-forms allow-modals;");
      headers.set("Content-Disposition", `inline; filename="${encodeURIComponent(fileName)}"`);
    } else if (preview && (meta.category === "image" || meta.category === "video" || meta.category === "audio")) {
      headers.set("Content-Type", meta.mimeType);
      headers.set("Content-Disposition", `inline; filename="${encodeURIComponent(fileName)}"`);
    } else {
      headers.set("Content-Type", meta.mimeType);
      headers.set("Content-Disposition", `attachment; filename="${encodeURIComponent(fileName)}"`);
    }

    return new NextResponse(new Uint8Array(bytes), { status: 200, headers });
  } catch (err) {
    return NextResponse.json(
      { error: "download_failed", message: err instanceof Error ? err.message : "ফাইল ডাউনলোড করা যায়নি।" },
      { status: 404 }
    );
  }
}
