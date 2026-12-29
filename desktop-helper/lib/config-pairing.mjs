import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import readline from "node:readline";
import { exec } from "node:child_process";

export const DEFAULT_PERMISSIONS = {
  screenCapture: false,
  mouseControl: false,
  keyboardControl: false,
  appControl: false,
  consentedAt: null,
};

export function createConfigStore(configPath) {
  function readRawConfig() {
    if (!fs.existsSync(configPath)) return {};
    try {
      return JSON.parse(fs.readFileSync(configPath, "utf8"));
    } catch {
      return {};
    }
  }

  function saveConfig(partial) {
    const existing = readRawConfig();
    const next = { ...existing, ...partial };
    fs.writeFileSync(configPath, JSON.stringify(next, null, 2), "utf8");
    return next;
  }

  return { readRawConfig, saveConfig };
}

export function isPlaceholderToken(token) {
  const t = String(token || "").trim();
  return !t || t.includes("PASTE_YOUR") || !t.includes(".");
}

export function normalizePermissions(rawPerms) {
  if (!rawPerms || typeof rawPerms !== "object") return { ...DEFAULT_PERMISSIONS };
  return {
    screenCapture: Boolean(rawPerms.screenCapture),
    mouseControl: Boolean(rawPerms.mouseControl),
    keyboardControl: Boolean(rawPerms.keyboardControl),
    appControl: Boolean(rawPerms.appControl),
    consentedAt: rawPerms.consentedAt ? String(rawPerms.consentedAt) : null,
  };
}

function askQuestion(rl, prompt) {
  return new Promise((resolve) => rl.question(prompt, (ans) => resolve(String(ans || "").trim())));
}

function openUrlSilent(url) {
  if (!/^https?:\/\//i.test(url)) return;
  const cmd =
    process.platform === "win32"
      ? `start "" "${url}"`
      : process.platform === "darwin"
        ? `open "${url}"`
        : `xdg-open "${url}"`;
  exec(cmd);
}

/**
 * One-Click Auto Pairing (Zero-Token UX — WhatsApp Web style):
 * Requests a 5-minute single-use 6-digit pairing code, opens `/assistant/pair?code=XXX-XXX`,
 * polls safely until approved, and stores `desktopToken` locally in `config.json`.
 */
export async function runAutoPairing(baseServerUrl, deviceName, saveConfig) {
  const serverUrl = String(baseServerUrl || "http://localhost:3000").replace(/\/+$/, "");
  console.log("══════════════════════════════════════════════════");
  console.log("  ১-ক্লিক অটো-পেয়ারিং শুরু হচ্ছে (কোনো টোকেন লাগবে না)");
  console.log(`  Server: ${serverUrl}`);
  console.log("══════════════════════════════════════════════════");

  const startRes = await fetch(`${serverUrl}/api/pairing/start`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      deviceType: "desktop",
      deviceName,
      osPlatform: process.platform,
    }),
  });
  const startData = await startRes.json().catch(() => ({}));
  if (!startRes.ok || !startData.pairCode || !startData.pollSecret) {
    console.error("[PAIR ERROR] সার্ভার থেকে পেয়ারিং কোড নেওয়া যায়নি:", startData.error || startRes.status);
    process.exit(1);
  }

  const pairUrl = `${serverUrl}${startData.verifyUrl || `/assistant/pair?code=${startData.pairCode}`}`;
  console.log("");
  console.log(`  পেয়ারিং কোড: ${startData.pairCode}`);
  console.log(`  ব্রাউজারে অনুমোদন দিন: ${pairUrl}`);
  console.log("");
  openUrlSilent(pairUrl);

  const deadline = Date.now() + 5 * 60 * 1000;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 2500));
    try {
      const pollRes = await fetch(`${serverUrl}/api/pairing/poll`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          pairCode: startData.pairCode,
          pollSecret: startData.pollSecret,
        }),
      });
      const pollData = await pollRes.json().catch(() => ({}));
      if (pollData.status === "approved" && pollData.token) {
        saveConfig({
          serverUrl,
          desktopToken: pollData.token,
          deviceName,
        });
        console.log("[PAIRED!] পিসিটি সফলভাবে কানেক্ট হয়েছে — ভবিষ্যতে আর পেয়ার করতে হবে না!");
        return pollData.token;
      }
      if (pollData.status === "expired" || pollData.status === "denied") {
        console.error("[PAIR STOPPED] পেয়ারিং বাতিল বা মেয়াদ শেষ হয়েছে।");
        process.exit(1);
      }
    } catch {
      // Transient hiccup — keep waiting until deadline
    }
  }

  console.error("⌛ ৫ মিনিটে কোনো অনুমোদন পাওয়া যায়নি। আবার চেষ্টা করুন।");
  process.exit(1);
}

/**
 * Explicit First-Time Consent Screen (Blueprint §5):
 * Requests Screen Capture, Mouse, Keyboard & Safe App/Volume permissions on first launch.
 */
export async function ensurePermissions(raw, saveConfig) {
  const existing = normalizePermissions(raw.permissions);
  if (existing.consentedAt) return existing;

  if (process.argv.includes("--accept-permissions")) {
    const grantedAll = {
      screenCapture: true,
      mouseControl: true,
      keyboardControl: true,
      appControl: true,
      consentedAt: new Date().toISOString(),
    };
    saveConfig({ permissions: grantedAll });
    console.log("[PERMISSIONS] --accept-permissions ফ্ল্যাগ অনুযায়ী সব ৪টি অনুমতি সংরক্ষিত হয়েছে।");
    return grantedAll;
  }

  if (!process.stdin.isTTY) {
    console.warn("[PERMISSIONS] প্রথমবার চালুর অনুমতি এখনো নেওয়া হয়নি (নন-ইন্টারঅ্যাক্টিভ মোড)।");
    console.warn("[PERMISSIONS] অনুমতি দিতে টার্মিনালে `permissions` বা `perm all on` লিখুন, অথবা `--accept-permissions` ফ্ল্যাগ দিয়ে চালান।");
    return {
      screenCapture: Boolean(raw.permissions?.screenCapture ?? true),
      mouseControl: Boolean(raw.permissions?.mouseControl ?? false),
      keyboardControl: Boolean(raw.permissions?.keyboardControl ?? false),
      appControl: Boolean(raw.permissions?.appControl ?? true),
      consentedAt: null,
    };
  }

  const promptRl = readline.createInterface({ input: process.stdin, output: process.stdout });
  console.log("");
  console.log("══════════════════════════════════════════════════");
  console.log("  প্রথমবার সেটআপ — পিসি কন্ট্রোল অনুমতি (Consent)");
  console.log("══════════════════════════════════════════════════");
  console.log("  1) Screen Capture (720p JPEG — শুধু Vision AI-এর দরকার হলে)");
  console.log("  2) Mouse Control (Move / Click / Scroll)");
  console.log("  3) Keyboard Control (Type / Allowlisted Hotkeys)");
  console.log("  4) Safe App Launch & System Volume (Notepad, Calc, Chrome, URL)");
  console.log("  (জরুরি বন্ধ করতে যেকোনো সময় Ctrl+Alt+X চাপবেন।)");
  console.log("");

  const quick = (await askQuestion(promptRl, "সব ৪টি অনুমতি দিতে 'a', আলাদা করে বাছতে 'c', বাতিল করতে 'q': ")).toLowerCase();
  if (quick === "q") {
    promptRl.close();
    console.log("সেটআপ বাতিল করা হয়েছে।");
    process.exit(0);
  }

  let perms;
  if (quick === "a" || quick === "y" || quick === "") {
    perms = {
      screenCapture: true,
      mouseControl: true,
      keyboardControl: true,
      appControl: true,
      consentedAt: new Date().toISOString(),
    };
  } else {
    const yes = async (label) => {
      const a = (await askQuestion(promptRl, `  ${label} (y/n): `)).toLowerCase();
      return a === "y" || a === "yes";
    };
    perms = {
      screenCapture: await yes("1) Screen Capture (720p JPEG)"),
      mouseControl: await yes("2) Mouse Control"),
      keyboardControl: await yes("3) Keyboard Control"),
      appControl: await yes("4) Safe App Launch & Volume"),
      consentedAt: new Date().toISOString(),
    };
  }

  promptRl.close();
  saveConfig({ permissions: perms });
  console.log("[PERMISSIONS SAVED]", perms);
  return perms;
}

export async function loadOrPairConfig(configStore) {
  const raw = configStore.readRawConfig();
  const serverUrl = String(raw.serverUrl || process.env.OMNICHAT_SERVER_URL || "http://localhost:3000").replace(/\/+$/, "");
  const deviceName = String(raw.deviceName || os.hostname() || "Windows PC").slice(0, 80);

  let desktopToken = String(raw.desktopToken || "").trim();
  if (isPlaceholderToken(desktopToken)) {
    desktopToken = await runAutoPairing(serverUrl, deviceName, configStore.saveConfig);
  }

  const permissions = await ensurePermissions(raw, configStore.saveConfig);

  return {
    serverUrl,
    desktopToken,
    deviceName,
    jpegQuality: Math.max(40, Math.min(80, Number(raw.jpegQuality || 65))),
    maxWidth: 1280,
    maxHeight: 720,
    heartbeatSeconds: Math.max(20, Number(raw.heartbeatSeconds || 30)),
    enableHotkey: raw.enableHotkey !== false,
    permissions,
  };
}
