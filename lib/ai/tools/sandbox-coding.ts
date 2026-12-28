import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

/**
 * Strictly Sandboxed Coding & Studio Filesystem Helper (Phase 2).
 *
 * Security invariants:
 * - Every file operation is locked inside `~/OmnichatProjects/<workspaceSlug>/`
 *   (or `OMNICHAT_SANDBOX_ROOT` if explicitly set).
 * - Blocks path traversal (`..`), absolute paths, drive letters, `.env*`,
 *   `.git`, and `node_modules`.
 * - Enforces max file size (128 KB) and max listing entries (100).
 */

const MAX_FILE_BYTES = 128 * 1024;
const MAX_LIST_ENTRIES = 100;
const BLOCKED_SEGMENTS = new Set([".git", "node_modules"]);

function sanitizeSlug(rawSlug: string): string {
  const cleaned = rawSlug.toLowerCase().replace(/[^a-z0-9_-]/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "");
  return cleaned.slice(0, 60) || "default-workspace";
}

export function getWorkspaceSandboxRoot(workspaceSlug: string): string {
  const base = process.env.OMNICHAT_SANDBOX_ROOT?.trim()
    ? path.resolve(/*turbopackIgnore: true*/ process.env.OMNICHAT_SANDBOX_ROOT.trim())
    : path.join(/*turbopackIgnore: true*/ os.homedir(), "OmnichatProjects");
  return path.join(/*turbopackIgnore: true*/ base, sanitizeSlug(workspaceSlug));
}

export function resolveSafeSandboxPath(
  workspaceSlug: string,
  relativePath: string
): { root: string; fullPath: string; normalizedRelative: string } {
  const root = path.resolve(/*turbopackIgnore: true*/ getWorkspaceSandboxRoot(workspaceSlug));
  const raw = relativePath.trim();

  if (!raw || raw.includes("\0")) {
    throw new Error("SANDBOX_INVALID_PATH");
  }
  if (path.isAbsolute(raw) || /^[a-zA-Z]:/.test(raw) || raw.startsWith("\\")) {
    throw new Error("SANDBOX_ABSOLUTE_PATH_BLOCKED");
  }

  const normalized = path.posix.normalize(raw.replaceAll("\\", "/"));
  if (normalized === "." || normalized.startsWith("../") || normalized === "..") {
    throw new Error("SANDBOX_TRAVERSAL_BLOCKED");
  }

  const segments = normalized.split("/");
  for (const seg of segments) {
    const lower = seg.toLowerCase();
    if (BLOCKED_SEGMENTS.has(lower) || lower === ".env" || lower.startsWith(".env.")) {
      throw new Error("SANDBOX_FORBIDDEN_FILE");
    }
  }

  const fullPath = path.resolve(root, ...segments);
  if (fullPath !== root && !fullPath.startsWith(root + path.sep)) {
    throw new Error("SANDBOX_TRAVERSAL_BLOCKED");
  }

  return { root, fullPath, normalizedRelative: normalized };
}

export async function listSandboxFiles(workspaceSlug: string): Promise<{
  root: string;
  files: Array<{ path: string; size: number }>;
}> {
  const root = path.resolve(/*turbopackIgnore: true*/ getWorkspaceSandboxRoot(workspaceSlug));
  const files: Array<{ path: string; size: number }> = [];

  async function walk(dir: string, depth: number) {
    if (depth > 4 || files.length >= MAX_LIST_ENTRIES) return;
    let entries;
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (files.length >= MAX_LIST_ENTRIES) break;
      const lower = entry.name.toLowerCase();
      if (BLOCKED_SEGMENTS.has(lower) || lower === ".env" || lower.startsWith(".env.")) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        await walk(full, depth + 1);
      } else if (entry.isFile()) {
        const st = await fs.stat(full).catch(() => null);
        files.push({
          path: path.relative(root, full).replaceAll("\\", "/"),
          size: st?.size ?? 0,
        });
      }
    }
  }

  await walk(root, 0);
  return { root, files };
}

export async function readSandboxFile(
  workspaceSlug: string,
  relativePath: string
): Promise<{ path: string; content: string; size: number }> {
  const { fullPath, normalizedRelative } = resolveSafeSandboxPath(workspaceSlug, relativePath);
  const st = await fs.stat(fullPath);
  if (!st.isFile() || st.size > MAX_FILE_BYTES) {
    throw new Error("SANDBOX_FILE_TOO_LARGE_OR_INVALID");
  }
  const content = await fs.readFile(fullPath, "utf8");
  return { path: normalizedRelative, content, size: st.size };
}

export async function writeSandboxFile(
  workspaceSlug: string,
  relativePath: string,
  content: string
): Promise<{ path: string; size: number }> {
  const byteLength = Buffer.byteLength(content, "utf8");
  if (byteLength > MAX_FILE_BYTES) {
    throw new Error("SANDBOX_FILE_TOO_LARGE");
  }
  const { fullPath, normalizedRelative } = resolveSafeSandboxPath(workspaceSlug, relativePath);
  await fs.mkdir(path.dirname(fullPath), { recursive: true });
  await fs.writeFile(fullPath, content, "utf8");
  return { path: normalizedRelative, size: byteLength };
}
