#!/usr/bin/env node
/**
 * Omnichat Desktop Helper Agent (Zero External Dependencies)
 *
 * Automatically watches local folders on Windows / macOS / Linux for new videos,
 * uploads them to your Omnichat workspace via X-Desktop-Token, and triggers real
 * publishing through official APIs (Facebook, YouTube Data API v3, WhatsApp, TikTok).
 *
 * Also supports interactive commands in the terminal:
 *   status | scan | upload <path> | open youtube | open facebook | open studio | help | quit
 */
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { exec } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CONFIG_PATH = path.join(__dirname, "config.json");
const STATE_PATH = path.join(__dirname, ".processed.json");
const VIDEO_EXTS = new Set([".mp4", ".mov", ".mkv", ".webm", ".avi", ".m4v", ".3gp"]);

function loadConfig() {
  if (!fs.existsSync(CONFIG_PATH)) {
    console.error("[ERROR] config.json পাওয়া যায়নি!");
    console.error("প্রথমে config.example.json কপি করে config.json বানান এবং /command-agent → ভিডিও API থেকে আপনার টোকেন বসান।");
    process.exit(1);
  }
  const raw = fs.readFileSync(CONFIG_PATH, "utf8");
  const cfg = JSON.parse(raw);
  if (!cfg.serverUrl || !cfg.desktopToken) {
    console.error("[ERROR] config.json-এ serverUrl এবং desktopToken থাকা বাধ্যতামূলক।");
    process.exit(1);
  }
  return {
    serverUrl: String(cfg.serverUrl).replace(/\/+$/, ""),
    desktopToken: String(cfg.desktopToken).trim(),
    watchFolders: Array.isArray(cfg.watchFolders) ? cfg.watchFolders : [],
    platforms: Array.isArray(cfg.platforms) && cfg.platforms.length > 0 ? cfg.platforms : ["facebook", "youtube"],
    privacy: cfg.privacy || "private",
    whatsappRecipient: cfg.whatsappRecipient || "",
    pollIntervalSeconds: Math.max(3, Number(cfg.pollIntervalSeconds || 10)),
    autoPublish: cfg.autoPublish !== false,
  };
}

function loadProcessed() {
  try {
    if (fs.existsSync(STATE_PATH)) {
      return new Set(JSON.parse(fs.readFileSync(STATE_PATH, "utf8")));
    }
  } catch {
    // Ignore corrupted cache
  }
  return new Set();
}

function saveProcessed(set) {
  fs.writeFileSync(STATE_PATH, JSON.stringify([...set], null, 2), "utf8");
}

function openUrlInBrowser(url) {
  const safe = url.trim();
  if (!/^https?:\/\//i.test(safe)) return;
  const cmd =
    process.platform === "win32"
      ? `start "" "${safe}"`
      : process.platform === "darwin"
      ? `open "${safe}"`
      : `xdg-open "${safe}"`;
  exec(cmd, (err) => {
    if (err) console.error("[OPEN ERROR]", err.message);
  });
}

async function pingServer(cfg) {
  try {
    const res = await fetch(`${cfg.serverUrl}/api/agent-studio/desktop-sync`, {
      headers: { "X-Desktop-Token": cfg.desktopToken },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      console.error(`[AUTH/ERROR ${res.status}]`, data.message || data.error || "Connection failed");
      return false;
    }
    const list = (data.connectedPlatforms || []).map((p) => `${p.platform} (${p.displayName})`).join(", ");
    console.log(`[CONNECTED] Workspace: ${data.workspaceId}`);
    console.log(`[PLATFORMS] ${list || "কোনো ভিডিও API এখনো সংযুক্ত নয় (টোকেন যুক্ত করুন)"}`);
    return true;
  } catch (err) {
    console.error("[NETWORK ERROR]", err.message);
    return false;
  }
}

async function waitForStableFile(filePath, checks = 2) {
  let lastSize = -1;
  let stable = 0;
  for (let i = 0; i < 20; i++) {
    try {
      const stat = fs.statSync(filePath);
      if (stat.size > 0 && stat.size === lastSize) {
        stable += 1;
        if (stable >= checks) return true;
      } else {
        stable = 0;
        lastSize = stat.size;
      }
    } catch {
      return false;
    }
    await new Promise((r) => setTimeout(r, 1500));
  }
  return false;
}

function getMime(ext) {
  const map = {
    ".mp4": "video/mp4",
    ".mov": "video/quicktime",
    ".mkv": "video/x-matroska",
    ".webm": "video/webm",
    ".avi": "video/x-msvideo",
    ".m4v": "video/x-m4v",
    ".3gp": "video/3gpp",
  };
  return map[ext] || "video/mp4";
}

async function uploadVideo(cfg, filePath, processed) {
  const fullPath = path.resolve(filePath);
  if (!fs.existsSync(fullPath)) {
    console.error("[MISSING]", fullPath);
    return;
  }
  const stat = fs.statSync(fullPath);
  const name = path.basename(fullPath);
  const ext = path.extname(name).toLowerCase();
  const fingerprint = `${fullPath}::${stat.size}::${Math.floor(stat.mtimeMs)}`;

  if (processed.has(fingerprint)) return;

  console.log(`\n[DETECTED] নতুন ভিডিও: ${name} (${(stat.size / (1024 * 1024)).toFixed(2)} MB)`);
  const stable = await waitForStableFile(fullPath);
  if (!stable) {
    console.log("[SKIP] ফাইলটি এখনো কপি হচ্ছে, পরের চক্রে চেষ্টা করবো...");
    return;
  }

  console.log(`[UPLOADING] Omnichat → ${cfg.platforms.join(", ")} ...`);
  try {
    const bytes = fs.readFileSync(fullPath);
    const fd = new FormData();
    fd.append("file", new Blob([bytes], { type: getMime(ext) }), name);
    fd.append("title", name.replace(/\.[^.]+$/, ""));
    fd.append("description", name.replace(/\.[^.]+$/, ""));
    fd.append("platforms", cfg.platforms.join(","));
    fd.append("privacy", cfg.privacy);
    fd.append("autoPublish", String(cfg.autoPublish));
    if (cfg.whatsappRecipient) fd.append("whatsappRecipient", cfg.whatsappRecipient);

    const res = await fetch(`${cfg.serverUrl}/api/agent-studio/desktop-sync`, {
      method: "POST",
      headers: { "X-Desktop-Token": cfg.desktopToken },
      body: fd,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      console.error(`[UPLOAD FAILED ${res.status}]`, data.message || data.error || "Unknown error");
      return;
    }

    if (Array.isArray(data.results) && data.results.length > 0) {
      for (const r of data.results) {
        if (r.ok) {
          console.log(`  ✅ ${r.platform.toUpperCase()}: আপলোড সফল ${r.postUrl ? `→ ${r.postUrl}` : ""}`);
        } else {
          console.log(`  ⚠️ ${r.platform.toUpperCase()}: ${r.status} — ${r.error || ""}`);
        }
      }
    } else if (data.storedOnly) {
      console.log(`  📦 স্টুডিওতে সেভ হয়েছে: ${data.file?.path}`);
    }

    processed.add(fingerprint);
    saveProcessed(processed);
  } catch (err) {
    console.error("[ERROR]", err.message);
  }
}

async function scanAllFolders(cfg, processed) {
  for (const folder of cfg.watchFolders) {
    if (!folder) continue;
    const resolved = path.resolve(folder);
    if (!fs.existsSync(resolved)) continue;
    let entries;
    try {
      entries = fs.readdirSync(resolved, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (!entry.isFile()) continue;
      const ext = path.extname(entry.name).toLowerCase();
      if (!VIDEO_EXTS.has(ext)) continue;
      await uploadVideo(cfg, path.join(resolved, entry.name), processed);
    }
  }
}

async function main() {
  const cfg = loadConfig();
  const processed = loadProcessed();

  console.log("═══════════════════════════════════════════════");
  console.log("  Omnichat Desktop Helper Agent চালু হয়েছে");
  console.log("═══════════════════════════════════════════════");
  console.log(`Server : ${cfg.serverUrl}`);
  console.log(`Folders: ${cfg.watchFolders.join(" | ") || "(কোনো ফোল্ডার দেওয়া হয়নি)"}`);
  console.log(`Targets: ${cfg.platforms.join(", ")} | AutoPublish: ${cfg.autoPublish}`);
  console.log("কমান্ড: status | scan | upload <path> | open youtube/facebook/tiktok/studio | help | quit\n");

  await pingServer(cfg);

  let busy = false;
  const tick = async () => {
    if (busy) return;
    busy = true;
    try {
      await scanAllFolders(cfg, processed);
    } finally {
      busy = false;
    }
  };

  await tick();
  setInterval(() => void tick(), cfg.pollIntervalSeconds * 1000);

  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  rl.on("line", async (line) => {
    const raw = line.trim();
    if (!raw) return;
    const lower = raw.toLowerCase();

    if (lower === "quit" || lower === "exit") {
      console.log("বিদায়!");
      process.exit(0);
    } else if (lower === "status") {
      await pingServer(cfg);
    } else if (lower === "scan") {
      console.log("ফোল্ডার স্ক্যান হচ্ছে...");
      await tick();
      console.log("স্ক্যান সম্পন্ন।");
    } else if (lower.startsWith("upload ")) {
      const target = raw.slice(7).trim().replace(/^["']|["']$/g, "");
      await uploadVideo(cfg, target, processed);
    } else if (lower === "open youtube") {
      openUrlInBrowser("https://studio.youtube.com/");
    } else if (lower === "open facebook") {
      openUrlInBrowser("https://www.facebook.com/");
    } else if (lower === "open tiktok") {
      openUrlInBrowser("https://www.tiktok.com/tiktokstudio");
    } else if (lower === "open whatsapp") {
      openUrlInBrowser("https://web.whatsapp.com/");
    } else if (lower === "open studio") {
      openUrlInBrowser(`${cfg.serverUrl}/command-agent`);
    } else if (lower === "help") {
      console.log("উপলব্ধ কমান্ড:");
      console.log("  status              — সার্ভার ও সংযুক্ত প্ল্যাটফর্ম দেখুন");
      console.log("  scan                — এখনই ওয়াচ ফোল্ডার স্ক্যান করুন");
      console.log("  upload <videoPath>  — নির্দিষ্ট ভিডিও এখনই আপলোড করুন");
      console.log("  open youtube        — YouTube Studio ব্রাউজারে খুলুন");
      console.log("  open facebook       — Facebook ব্রাউজারে খুলুন");
      console.log("  open tiktok         — TikTok Studio ব্রাউজারে খুলুন");
      console.log("  open whatsapp       — WhatsApp Web ব্রাউজারে খুলুন");
      console.log("  open studio         — Omnichat Command Agent খুলুন");
      console.log("  quit                — হেল্পার বন্ধ করুন");
    } else {
      console.log("অজানা কমান্ড। 'help' লিখুন।");
    }
  });
}

void main();
