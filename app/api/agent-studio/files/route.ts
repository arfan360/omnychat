import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSession } from "@/lib/auth/session";
import { getActiveWorkspaceContext } from "@/lib/auth/tenant";
import {
  deleteStudioFile,
  listStudioFiles,
  readStudioFile,
  renameStudioFile,
  writeStudioBinaryFile,
  writeStudioTextFile,
} from "@/lib/agent-studio/workspace-files";

export const runtime = "nodejs";
export const maxDuration = 60;

const CreateTextSchema = z.object({
  path: z.string().min(1).max(240),
  content: z.string().max(2_000_000),
});

const PatchSchema = z.object({
  path: z.string().min(1).max(240),
  content: z.string().max(2_000_000).optional(),
  newPath: z.string().min(1).max(240).optional(),
});

const DeleteSchema = z.object({
  path: z.string().min(1).max(240),
});

async function requireCtx(requireMutate = false) {
  const session = await getSession();
  if (!session) return { error: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return { error: NextResponse.json({ error: "No workspace found" }, { status: 404 }) };
  if (requireMutate && !["owner", "admin"].includes(context.activeWorkspace.role)) {
    return {
      error: NextResponse.json(
        { error: "Forbidden", message: "শুধুমাত্র মালিক বা অ্যাডমিন ফাইল পরিবর্তন করতে পারবেন।" },
        { status: 403 }
      ),
    };
  }
  return { session, workspace: context.activeWorkspace };
}

export async function GET(req: NextRequest) {
  const auth = await requireCtx(false);
  if ("error" in auth) return auth.error;

  const filePath = req.nextUrl.searchParams.get("path");
  const subFolder = req.nextUrl.searchParams.get("folder") || undefined;

  try {
    if (filePath) {
      const data = await readStudioFile(auth.workspace.id, filePath);
      return NextResponse.json(data);
    }
    const files = await listStudioFiles(auth.workspace.id, subFolder);
    return NextResponse.json({ files });
  } catch (err) {
    return NextResponse.json(
      { error: "file_error", message: err instanceof Error ? err.message : "ফাইল পড়া যায়নি।" },
      { status: 400 }
    );
  }
}

export async function POST(req: NextRequest) {
  const auth = await requireCtx(true);
  if ("error" in auth) return auth.error;

  const contentType = req.headers.get("content-type") || "";
  try {
    if (contentType.includes("multipart/form-data")) {
      const formData = await req.formData();
      const folderPrefix = String(formData.get("folder") || "")
        .replace(/\\/g, "/")
        .replace(/^\/+|\/+$/g, "")
        .trim();
      const uploaded = [];
      const entries = formData.getAll("files");
      const single = formData.get("file");
      const list: File[] = [];
      for (const e of entries) {
        if (e instanceof File) list.push(e);
      }
      if (single instanceof File && list.length === 0) {
        list.push(single);
      }
      if (list.length === 0) {
        return NextResponse.json(
          { error: "no_files", message: "আপলোড করার জন্য অন্তত একটি ফাইল নির্বাচন করুন।" },
          { status: 400 }
        );
      }
      for (const file of list) {
        const arrayBuf = await file.arrayBuffer();
        const buf = Buffer.from(arrayBuf);
        const targetName = file.name || `upload-${Date.now()}`;
        const relPath = folderPrefix ? `${folderPrefix}/${targetName}` : `uploads/${targetName}`;
        const saved = await writeStudioBinaryFile(auth.workspace.id, relPath, buf);
        uploaded.push(saved);
      }
      return NextResponse.json({ ok: true, files: uploaded });
    }

    const body = await req.json().catch(() => ({}));
    const parsed = CreateTextSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "invalid_payload", message: "ফাইলের নাম ও কনটেন্ট সঠিকভাবে দিন।" },
        { status: 400 }
      );
    }
    const saved = await writeStudioTextFile(auth.workspace.id, parsed.data.path, parsed.data.content);
    return NextResponse.json({ ok: true, file: saved });
  } catch (err) {
    return NextResponse.json(
      { error: "save_failed", message: err instanceof Error ? err.message : "ফাইল সেভ করা যায়নি।" },
      { status: 400 }
    );
  }
}

export async function PATCH(req: NextRequest) {
  const auth = await requireCtx(true);
  if ("error" in auth) return auth.error;

  const body = await req.json().catch(() => ({}));
  const parsed = PatchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "invalid_payload", message: "অবৈধ আপডেট তথ্য।" }, { status: 400 });
  }

  try {
    let activePath = parsed.data.path;
    let info;
    if (typeof parsed.data.content === "string") {
      info = await writeStudioTextFile(auth.workspace.id, activePath, parsed.data.content);
    }
    if (parsed.data.newPath && parsed.data.newPath !== activePath) {
      info = await renameStudioFile(auth.workspace.id, activePath, parsed.data.newPath);
      activePath = info.path;
    }
    if (!info) {
      const read = await readStudioFile(auth.workspace.id, activePath);
      info = read.info;
    }
    return NextResponse.json({ ok: true, file: info });
  } catch (err) {
    return NextResponse.json(
      { error: "update_failed", message: err instanceof Error ? err.message : "ফাইল আপডেট করা যায়নি।" },
      { status: 400 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  const auth = await requireCtx(true);
  if ("error" in auth) return auth.error;

  const qPath = req.nextUrl.searchParams.get("path");
  const body = qPath ? { path: qPath } : await req.json().catch(() => ({}));
  const parsed = DeleteSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "invalid_payload", message: "মুছে ফেলার জন্য ফাইলের পথ দিন।" }, { status: 400 });
  }

  try {
    await deleteStudioFile(auth.workspace.id, parsed.data.path);
    return NextResponse.json({ ok: true, deleted: parsed.data.path });
  } catch (err) {
    return NextResponse.json(
      { error: "delete_failed", message: err instanceof Error ? err.message : "ফাইল মুছা যায়নি।" },
      { status: 400 }
    );
  }
}
