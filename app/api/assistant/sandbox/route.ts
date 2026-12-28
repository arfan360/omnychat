import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSession } from "@/lib/auth/session";
import { getActiveWorkspaceContext, requireWorkspaceRole } from "@/lib/auth/tenant";
import {
  listSandboxFiles,
  readSandboxFile,
  writeSandboxFile,
} from "@/lib/ai/tools/sandbox-coding";

const WriteSchema = z.object({
  path: z.string().trim().min(1).max(200),
  content: z.string().max(128 * 1024),
});

/**
 * GET /api/assistant/sandbox?path=...
 * Lists files inside the authenticated workspace's isolated sandbox folder,
 * or reads a single safe file inside it.
 */
export async function GET(request: NextRequest) {
  const session = await getSession(request);
  if (!session) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });

  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "NO_WORKSPACE" }, { status: 404 });

  await requireWorkspaceRole(session.userId, context.activeWorkspace.id, ["owner", "admin", "agent"]);
  const slug = context.activeWorkspace.slug;
  const relPath = request.nextUrl.searchParams.get("path");

  try {
    if (relPath) {
      const file = await readSandboxFile(slug, relPath);
      return NextResponse.json({ ok: true, file });
    }
    const listing = await listSandboxFiles(slug);
    return NextResponse.json({ ok: true, ...listing });
  } catch (err) {
    const code = err instanceof Error ? err.message : "SANDBOX_ERROR";
    return NextResponse.json({ error: code }, { status: 400 });
  }
}

/**
 * POST /api/assistant/sandbox
 * Creates or updates a file strictly inside the session workspace's sandbox folder.
 */
export async function POST(request: NextRequest) {
  const session = await getSession(request);
  if (!session) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });

  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "NO_WORKSPACE" }, { status: 404 });

  await requireWorkspaceRole(session.userId, context.activeWorkspace.id, ["owner", "admin"]);

  const body = await request.json().catch(() => ({}));
  const parsed = WriteSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "INVALID_INPUT" }, { status: 400 });
  }

  try {
    const saved = await writeSandboxFile(
      context.activeWorkspace.slug,
      parsed.data.path,
      parsed.data.content
    );
    return NextResponse.json({ ok: true, file: saved });
  } catch (err) {
    const code = err instanceof Error ? err.message : "SANDBOX_ERROR";
    return NextResponse.json({ error: code }, { status: 400 });
  }
}
