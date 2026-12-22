import fs from "node:fs/promises";
import fsSync from "node:fs";
import path from "node:path";

export type FileCategory = "video" | "image" | "audio" | "code" | "document" | "data" | "other";

export interface StudioFileInfo {
  path: string; // normalized relative posix path inside workspace studio
  name: string;
  size: number;
  ext: string;
  mimeType: string;
  category: FileCategory;
  isText: boolean;
  updatedAt: string;
}

export interface LocalFileInfo {
  name: string;
  fullPath: string;
  size: number;
  ext: string;
  mimeType: string;
  category: FileCategory;
  modifiedAt: string;
}

const VIDEO_EXTS = new Set([".mp4", ".mov", ".mkv", ".webm", ".avi", ".m4v", ".3gp", ".flv", ".wmv"]);
const IMAGE_EXTS = new Set([".png", ".jpg", ".jpeg", ".webp", ".gif", ".svg", ".bmp", ".ico"]);
const AUDIO_EXTS = new Set([".mp3", ".wav", ".ogg", ".m4a", ".aac", ".flac", ".opus"]);
const CODE_EXTS = new Set([
  ".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".html", ".htm", ".css", ".scss",
  ".py", ".java", ".kt", ".go", ".rs", ".php", ".rb", ".c", ".cpp", ".h", ".cs",
  ".sql", ".sh", ".ps1", ".bat", ".yaml", ".yml", ".toml", ".ini", ".dockerfile",
]);
const DATA_EXTS = new Set([".json", ".csv", ".tsv", ".xml", ".ndjson"]);
const DOC_EXTS = new Set([".md", ".txt", ".srt", ".vtt", ".pdf", ".doc", ".docx", ".rtf", ".log"]);

const MIME_MAP: Record<string, string> = {
  ".mp4": "video/mp4",
  ".mov": "video/quicktime",
  ".mkv": "video/x-matroska",
  ".webm": "video/webm",
  ".avi": "video/x-msvideo",
  ".m4v": "video/x-m4v",
  ".3gp": "video/3gpp",
  ".flv": "video/x-flv",
  ".wmv": "video/x-ms-wmv",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".svg": "image/svg+xml",
  ".bmp": "image/bmp",
  ".ico": "image/x-icon",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".ogg": "audio/ogg",
  ".m4a": "audio/mp4",
  ".aac": "audio/aac",
  ".flac": "audio/flac",
  ".html": "text/html; charset=utf-8",
  ".htm": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".ts": "text/plain; charset=utf-8",
  ".tsx": "text/plain; charset=utf-8",
  ".jsx": "text/plain; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".csv": "text/csv; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".srt": "application/x-subrip; charset=utf-8",
  ".vtt": "text/vtt; charset=utf-8",
  ".py": "text/plain; charset=utf-8",
  ".sql": "text/plain; charset=utf-8",
  ".sh": "text/plain; charset=utf-8",
  ".ps1": "text/plain; charset=utf-8",
  ".yaml": "text/yaml; charset=utf-8",
  ".yml": "text/yaml; charset=utf-8",
  ".pdf": "application/pdf",
};

const TEXT_EXTS = new Set([
  ...CODE_EXTS,
  ...DATA_EXTS,
  ".md", ".txt", ".srt", ".vtt", ".log", ".svg", ".env.example", ".gitignore", ".editorconfig",
]);

export function classifyFile(filename: string): {
  ext: string;
  mimeType: string;
  category: FileCategory;
  isText: boolean;
} {
  const ext = path.extname(filename).toLowerCase();
  const base = path.basename(filename).toLowerCase();
  let category: FileCategory = "other";
  if (VIDEO_EXTS.has(ext)) category = "video";
  else if (IMAGE_EXTS.has(ext)) category = "image";
  else if (AUDIO_EXTS.has(ext)) category = "audio";
  else if (CODE_EXTS.has(ext) || base === "dockerfile" || base === "makefile") category = "code";
  else if (DATA_EXTS.has(ext)) category = "data";
  else if (DOC_EXTS.has(ext)) category = "document";

  const isText = TEXT_EXTS.has(ext) || base === "dockerfile" || base === "makefile" || base === "readme";
  const mimeType = MIME_MAP[ext] ?? (isText ? "text/plain; charset=utf-8" : "application/octet-stream");
  return { ext, mimeType, category, isText };
}

function sanitizeWorkspaceId(workspaceId: string): string {
  const clean = workspaceId.trim().replace(/[^a-zA-Z0-9_-]/g, "");
  if (!clean || clean.length < 4) {
    throw new Error("Invalid workspace ID.");
  }
  return clean;
}

export function getStudioRoot(workspaceId: string): string {
  const customBase = process.env.AGENT_STUDIO_ROOT?.trim();
  const base = customBase
    ? path.resolve(customBase)
    : path.resolve(process.cwd(), ".agent-studio");
  return path.join(base, sanitizeWorkspaceId(workspaceId));
}

export function sanitizeRelativePath(relPath: string): string {
  const normalized = relPath
    .replace(/\\/g, "/")
    .replace(/^\/+/, "")
    .trim();
  if (!normalized) {
    throw new Error("ফাইলের পথ খালি হতে পারে না।");
  }
  if (normalized.includes("\0")) {
    throw new Error("অবৈধ ফাইলের নাম।");
  }
  const parts = normalized.split("/").filter(Boolean);
  for (const part of parts) {
    if (part === "." || part === "..") {
      throw new Error("নিরাপত্তার কারণে '..' বা আপেক্ষিক পথ অনুমোদিত নয়।");
    }
  }
  const cleaned = parts.map((p) => p.replace(/[<>:"|?*]/g, "_")).join("/");
  if (!cleaned) {
    throw new Error("অবৈধ ফাইলের পথ।");
  }
  return cleaned;
}

export function resolveSafeStudioPath(workspaceId: string, relPath: string): {
  root: string;
  absPath: string;
  relPosix: string;
} {
  const root = path.resolve(getStudioRoot(workspaceId));
  const relPosix = sanitizeRelativePath(relPath);
  const absPath = path.resolve(root, ...relPosix.split("/"));
  if (!absPath.startsWith(root + path.sep)) {
    throw new Error("নিরাপত্তা লঙ্ঘন: ওয়ার্কস্পেসের বাইরের ফাইল অ্যাক্সেস করা যাবে না।");
  }
  return { root, absPath, relPosix };
}

export async function ensureStudioRoot(workspaceId: string): Promise<string> {
  const root = getStudioRoot(workspaceId);
  await fs.mkdir(root, { recursive: true });
  return root;
}

export async function listStudioFiles(
  workspaceId: string,
  subFolder?: string,
  maxFiles = 400
): Promise<StudioFileInfo[]> {
  const root = await ensureStudioRoot(workspaceId);
  const startDir = subFolder?.trim()
    ? resolveSafeStudioPath(workspaceId, subFolder).absPath
    : root;

  const files: StudioFileInfo[] = [];

  async function walk(dir: string) {
    if (files.length >= maxFiles) return;
    let entries;
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (files.length >= maxFiles) break;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        await walk(full);
      } else if (entry.isFile()) {
        try {
          const stat = await fs.stat(full);
          const relPosix = path.relative(root, full).split(path.sep).join("/");
          const meta = classifyFile(entry.name);
          files.push({
            path: relPosix,
            name: entry.name,
            size: stat.size,
            ext: meta.ext,
            mimeType: meta.mimeType,
            category: meta.category,
            isText: meta.isText,
            updatedAt: stat.mtime.toISOString(),
          });
        } catch {
          // Skip unreadable files
        }
      }
    }
  }

  await walk(startDir);
  files.sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
  return files;
}

export async function readStudioFile(
  workspaceId: string,
  relPath: string,
  maxChars = 200_000
): Promise<{
  info: StudioFileInfo;
  content: string | null;
  truncated: boolean;
}> {
  const { absPath, relPosix } = resolveSafeStudioPath(workspaceId, relPath);
  const stat = await fs.stat(absPath);
  if (!stat.isFile()) {
    throw new Error("এটি একটি ফাইল নয়।");
  }
  const name = path.basename(absPath);
  const meta = classifyFile(name);
  const info: StudioFileInfo = {
    path: relPosix,
    name,
    size: stat.size,
    ext: meta.ext,
    mimeType: meta.mimeType,
    category: meta.category,
    isText: meta.isText,
    updatedAt: stat.mtime.toISOString(),
  };

  if (!meta.isText) {
    return { info, content: null, truncated: false };
  }
  const raw = await fs.readFile(absPath, "utf8");
  const truncated = raw.length > maxChars;
  return {
    info,
    content: truncated ? raw.slice(0, maxChars) : raw,
    truncated,
  };
}

export const MAX_TEXT_FILE_BYTES = 2 * 1024 * 1024; // 2MB
export const MAX_BINARY_FILE_BYTES = 250 * 1024 * 1024; // 250MB for videos/assets

export async function writeStudioTextFile(
  workspaceId: string,
  relPath: string,
  content: string
): Promise<StudioFileInfo> {
  const bytes = Buffer.byteLength(content, "utf8");
  if (bytes > MAX_TEXT_FILE_BYTES) {
    throw new Error("টেক্সট/কোড ফাইলের সাইজ সর্বোচ্চ ২MB হতে পারে।");
  }
  const { absPath, relPosix } = resolveSafeStudioPath(workspaceId, relPath);
  await fs.mkdir(path.dirname(absPath), { recursive: true });
  await fs.writeFile(absPath, content, "utf8");
  const stat = await fs.stat(absPath);
  const name = path.basename(absPath);
  const meta = classifyFile(name);
  return {
    path: relPosix,
    name,
    size: stat.size,
    ext: meta.ext,
    mimeType: meta.mimeType,
    category: meta.category,
    isText: meta.isText,
    updatedAt: stat.mtime.toISOString(),
  };
}

export async function writeStudioBinaryFile(
  workspaceId: string,
  relPath: string,
  data: Buffer
): Promise<StudioFileInfo> {
  if (data.byteLength > MAX_BINARY_FILE_BYTES) {
    throw new Error("ফাইলের সাইজ সর্বোচ্চ ২৫০MB হতে পারে।");
  }
  const { absPath, relPosix } = resolveSafeStudioPath(workspaceId, relPath);
  await fs.mkdir(path.dirname(absPath), { recursive: true });
  await fs.writeFile(absPath, data);
  const stat = await fs.stat(absPath);
  const name = path.basename(absPath);
  const meta = classifyFile(name);
  return {
    path: relPosix,
    name,
    size: stat.size,
    ext: meta.ext,
    mimeType: meta.mimeType,
    category: meta.category,
    isText: meta.isText,
    updatedAt: stat.mtime.toISOString(),
  };
}

export async function renameStudioFile(
  workspaceId: string,
  oldRelPath: string,
  newRelPath: string
): Promise<StudioFileInfo> {
  const src = resolveSafeStudioPath(workspaceId, oldRelPath);
  const dst = resolveSafeStudioPath(workspaceId, newRelPath);
  await fs.mkdir(path.dirname(dst.absPath), { recursive: true });
  await fs.rename(src.absPath, dst.absPath);
  const stat = await fs.stat(dst.absPath);
  const name = path.basename(dst.absPath);
  const meta = classifyFile(name);
  return {
    path: dst.relPosix,
    name,
    size: stat.size,
    ext: meta.ext,
    mimeType: meta.mimeType,
    category: meta.category,
    isText: meta.isText,
    updatedAt: stat.mtime.toISOString(),
  };
}

export async function deleteStudioFile(workspaceId: string, relPath: string): Promise<void> {
  const { absPath, root } = resolveSafeStudioPath(workspaceId, relPath);
  const stat = await fs.stat(absPath);
  if (stat.isDirectory()) {
    await fs.rm(absPath, { recursive: true, force: true });
  } else {
    await fs.unlink(absPath);
  }
  // Clean empty parent directories up to workspace root (never delete root itself)
  let dir = path.dirname(absPath);
  while (dir.startsWith(root + path.sep)) {
    try {
      const rem = await fs.readdir(dir);
      if (rem.length === 0) {
        await fs.rmdir(dir);
        dir = path.dirname(dir);
      } else {
        break;
      }
    } catch {
      break;
    }
  }
}

export function studioFileExistsSync(workspaceId: string, relPath: string): boolean {
  try {
    const { absPath } = resolveSafeStudioPath(workspaceId, relPath);
    return fsSync.existsSync(absPath);
  } catch {
    return false;
  }
}

// ══════════════════════════════════════════════════════════════════════
// LOCAL FOLDER SCANNER & SAFETY GUARDS
// ══════════════════════════════════════════════════════════════════════

const BLOCKED_SYSTEM_PREFIXES_WIN = [
  "c:\\windows",
  "c:\\program files",
  "c:\\program files (x86)",
  "c:\\programdata",
  "c:\\system volume information",
  "c:\\$recycle.bin",
];

const BLOCKED_SYSTEM_PREFIXES_UNIX = [
  "/etc",
  "/proc",
  "/sys",
  "/dev",
  "/boot",
  "/usr/bin",
  "/usr/sbin",
  "/bin",
  "/sbin",
];

const SENSITIVE_NAME_REGEX = /^(\.env(\..+)?|\.ssh|\.aws|\.gnupg|id_rsa|id_ed25519|.*credentials.*\.json|.*\.pem|.*\.key)$/i;

function assertLocalPathAllowed(targetPath: string): string {
  const raw = targetPath.trim().replace(/^["']|["']$/g, "");
  if (!raw || raw.includes("\0")) {
    throw new Error("বৈধ ফোল্ডার বা ফাইলের পথ দিন।");
  }
  const resolved = path.resolve(raw);
  const lower = resolved.toLowerCase();

  const allowlistRaw = process.env.AGENT_ALLOWED_FOLDERS?.trim();
  if (allowlistRaw) {
    const roots = allowlistRaw
      .split(/[;,]/)
      .map((r) => r.trim())
      .filter(Boolean)
      .map((r) => path.resolve(r).toLowerCase());
    const allowed = roots.some((r) => lower === r || lower.startsWith(r + path.sep));
    if (!allowed) {
      throw new Error(
        `এই পথটি অনুমোদিত ফোল্ডারের তালিকায় (AGENT_ALLOWED_FOLDERS) নেই: ${resolved}`
      );
    }
  } else {
    const blockedWin = BLOCKED_SYSTEM_PREFIXES_WIN.some(
      (p) => lower === p || lower.startsWith(p + "\\")
    );
    const blockedUnix = BLOCKED_SYSTEM_PREFIXES_UNIX.some(
      (p) => lower === p || lower.startsWith(p + "/")
    );
    if (blockedWin || blockedUnix) {
      throw new Error("নিরাপত্তার কারণে সিস্টেম ফোল্ডার অ্যাক্সেস করা যাবে না।");
    }
  }

  const segments = resolved.split(/[\\/]+/);
  for (const seg of segments) {
    if (seg === ".ssh" || seg === ".aws" || seg === ".gnupg") {
      throw new Error("নিরাপত্তার কারণে গোপনীয় ফোল্ডার অ্যাক্সেস করা যাবে না।");
    }
  }

  return resolved;
}

export function resolveAllowedLocalFile(filePath: string): {
  fullPath: string;
  name: string;
  size: number;
  ext: string;
  mimeType: string;
  category: FileCategory;
  isText: boolean;
} {
  const resolved = assertLocalPathAllowed(filePath);
  const baseName = path.basename(resolved);
  if (SENSITIVE_NAME_REGEX.test(baseName)) {
    throw new Error("নিরাপত্তার কারণে গোপনীয় (.env / key / credentials) ফাইল পড়া যাবে না।");
  }
  const stat = fsSync.statSync(resolved);
  if (!stat.isFile()) {
    throw new Error(`এটি একটি বৈধ ফাইল নয়: ${resolved}`);
  }
  const meta = classifyFile(baseName);
  return {
    fullPath: resolved,
    name: baseName,
    size: stat.size,
    ext: meta.ext,
    mimeType: meta.mimeType,
    category: meta.category,
    isText: meta.isText,
  };
}

export async function scanLocalFolder(
  folderPath: string,
  options?: { filter?: "video" | "media" | "all"; limit?: number }
): Promise<{
  folderPath: string;
  files: LocalFileInfo[];
  totalMatched: number;
}> {
  const resolved = assertLocalPathAllowed(folderPath);
  let stat;
  try {
    stat = await fs.stat(resolved);
  } catch {
    throw new Error(`ফোল্ডারটি পাওয়া যায়নি বা অ্যাক্সেস করা যাচ্ছে না: ${resolved}`);
  }
  if (!stat.isDirectory()) {
    throw new Error(`এটি একটি ফোল্ডার নয়: ${resolved}`);
  }

  const filter = options?.filter ?? "video";
  const limit = Math.min(Math.max(options?.limit ?? 50, 1), 150);

  const entries = await fs.readdir(resolved, { withFileTypes: true });
  const matched: LocalFileInfo[] = [];

  for (const entry of entries) {
    if (!entry.isFile()) continue;
    if (SENSITIVE_NAME_REGEX.test(entry.name)) continue;
    const meta = classifyFile(entry.name);
    if (filter === "video" && meta.category !== "video") continue;
    if (filter === "media" && !["video", "image", "audio"].includes(meta.category)) continue;

    const fullPath = path.join(resolved, entry.name);
    try {
      const fStat = await fs.stat(fullPath);
      matched.push({
        name: entry.name,
        fullPath,
        size: fStat.size,
        ext: meta.ext,
        mimeType: meta.mimeType,
        category: meta.category,
        modifiedAt: fStat.mtime.toISOString(),
      });
    } catch {
      // Skip unreadable file
    }
  }

  matched.sort((a, b) => (a.modifiedAt < b.modifiedAt ? 1 : -1));
  return {
    folderPath: resolved,
    files: matched.slice(0, limit),
    totalMatched: matched.length,
  };
}

export function isSafePublicHttpUrl(urlStr: string): boolean {
  try {
    const parsed = new URL(urlStr);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === "localhost" ||
      host === "0.0.0.0" ||
      host === "::1" ||
      host === "[::1]" ||
      host.endsWith(".local") ||
      host.startsWith("127.") ||
      host.startsWith("10.") ||
      host.startsWith("192.168.") ||
      host.startsWith("169.254.")
    ) {
      return false;
    }
    const m172 = host.match(/^172\.(\d+)\./);
    if (m172) {
      const second = Number(m172[1]);
      if (second >= 16 && second <= 31) return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}
