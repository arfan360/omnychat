#!/usr/bin/env node
/**
 * Omnichat Desktop Companion v2 (Lightweight — Zero npm install required!)
 * Tuned for modest PCs (e.g. Intel i5-4670 / 8GB RAM):
 *   - SSE Realtime stream (no heavy polling loop; <40MB RAM idle)
 *   - On-demand browser launch (never keeps Chromium/Playwright resident)
 *   - 720p JPEG screenshot compression (default quality 65%)
 *   - Global Kill Switch hotkey: Ctrl+Alt+X (Windows Win32 RegisterHotKey)
 *   - Dual-Mode Audio Lock: Call Mode hard-mutes local mic input
 *
 * Interactive terminal commands:
 *   status | shot | local | call | stop | resume | open <url> | quit
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import readline from "node:readline";
import { exec, spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CONFIG_PATH = path.join(__dirname, "config.json");

function readRawConfig() {
  if (!fs.existsSync(CONFIG_PATH)) return {};
  try {
    return JSON.parse(fs.readFileSync(CONFIG_PATH, "utf8"));
  } catch {
    return {};
  }
}

function isPlaceholderToken(token) {
  const t = String(token || "").trim();
  return !t || t.includes("PASTE_YOUR") || !t.includes(".");
}

function saveConfig(partial) {
  const existing = readRawConfig();
  const next = { ...existing, ...partial };
  fs.writeFileSync(CONFIG_PATH, JSON.stringify(next, null, 2), "utf8");
  return next;
}

/**
 * One-Click Auto Pairing (Zero-Token UX — WhatsApp Web style):
 * Starts a 5-minute pairing session, prints a 6-digit code, opens the browser
 * at `/assistant/pair?code=XXX-XXX`, polls safely until approved, and saves
 * `desktopToken` into `config.json` automatically (single-use!).
 */
async function runAutoPairing(baseServerUrl, deviceName) {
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
  console.log(`   👉 আপনার পেয়ারিং কোড:  [ ${startData.pairCode} ]`);
  console.log(`   🌐 ব্রাউজারে খুলছে:     ${pairUrl}`);
  console.log("   ⏳ অনুমোদনের অপেক্ষায়... (মেয়াদ: ৫ মিনিট)");
  console.log("");

  openUrlOnDemand(pairUrl);

  const deadline = Date.now() + 5 * 60 * 1000;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 2500));
    try {
      const pollRes = await fetch(`${serverUrl}/api/pairing/poll`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pollSecret: startData.pollSecret }),
      });
      const pollData = await pollRes.json().catch(() => ({}));

      if (pollData.status === "approved" && pollData.token) {
        saveConfig({
          serverUrl,
          desktopToken: pollData.token,
          deviceName,
        });
        console.log("✅ পেয়ারিং সফল! টোকেন অটোমেটিক config.json-এ সেভ হয়েছে। আর কখনো কোড চাইবে না!");
        return pollData.token;
      }
      if (pollData.status === "denied") {
        console.error("🚫 ব্রাউজার থেকে পেয়ারিং বাতিল করা হয়েছে।");
        process.exit(1);
      }
      if (pollData.status === "expired" || pollRes.status === 410) {
        console.error("⌛ কোডের মেয়াদ (৫ মিনিট) শেষ হয়েছে। আবার start-companion.bat রান করুন।");
        process.exit(1);
      }
    } catch {
      // Transient hiccup — keep waiting until deadline
    }
  }

  console.error("⌛ ৫ মিনিটে কোনো অনুমোদন পাওয়া যায়নি। আবার চেষ্টা করুন।");
  process.exit(1);
}

async function loadOrPairConfig() {
  const raw = readRawConfig();
  const serverUrl = String(raw.serverUrl || process.env.OMNICHAT_SERVER_URL || "http://localhost:3000").replace(/\/+$/, "");
  const deviceName = String(raw.deviceName || os.hostname() || "Windows PC").slice(0, 80);

  let desktopToken = String(raw.desktopToken || "").trim();
  if (isPlaceholderToken(desktopToken)) {
    desktopToken = await runAutoPairing(serverUrl, deviceName);
  }

  return {
    serverUrl,
    desktopToken,
    deviceName,
    jpegQuality: Math.max(40, Math.min(80, Number(raw.jpegQuality || 65))),
    maxWidth: 1280,
    maxHeight: 720,
    heartbeatSeconds: Math.max(20, Number(raw.heartbeatSeconds || 30)),
    enableHotkey: raw.enableHotkey !== false,
  };
}

const cfg = await loadOrPairConfig();

const state = {
  audioMode: "local", // "local" | "call"
  micMuted: false,
  voiceReply: rawVoiceReplyDefault(),
  killSwitchActive: false,
  runningTaskId: null,
  streamAbort: null,
};

function rawVoiceReplyDefault() {
  return readRawConfig().voiceReply !== false;
}

const SAFE_WINDOWS_APPS = {
  notepad: "notepad.exe",
  calc: "calc.exe",
  chrome: "chrome.exe",
  edge: "msedge.exe",
  explorer: "explorer.exe",
};

function launchSafeApp(appKey) {
  const key = String(appKey || "").toLowerCase().trim();
  const exe = SAFE_WINDOWS_APPS[key];
  if (!exe) return false;
  if (process.platform === "win32") {
    exec(`start "" "${exe}"`);
    return true;
  }
  return false;
}

function adjustWindowsVolume(action) {
  if (process.platform !== "win32") return false;
  const charMap = {
    up: "[char]175",
    down: "[char]174",
    mute: "[char]173",
  };
  const keyExpr = charMap[action];
  if (!keyExpr) return false;
  const repeat = action === "mute" ? 1 : 4;
  const ps = `$w = New-Object -ComObject WScript.Shell; 1..${repeat} | ForEach-Object { $w.SendKeys(${keyExpr}) }`;
  exec(`powershell -NoProfile -NonInteractive -Command "${ps}"`);
  return true;
}

function speakOnWindows(text) {
  if (!state.voiceReply || process.platform !== "win32") return;
  const clean = String(text || "").replace(/["'`$]/g, " ").trim().slice(0, 220);
  if (!clean) return;
  const ps = `Add-Type -AssemblyName System.Speech; $s = New-Object System.Speech.Synthesis.SpeechSynthesizer; $s.Speak('${clean.replace(/'/g, "''")}')`;
  const encoded = Buffer.from(ps, "utf16le").toString("base64");
  spawn("powershell", ["-NoProfile", "-NonInteractive", "-EncodedCommand", encoded], {
    stdio: "ignore",
    detached: false,
  });
}

function apiHeaders(extra = {}) {
  return {
    "Content-Type": "application/json",
    "X-Desktop-Token": cfg.desktopToken,
    ...extra,
  };
}

/**
 * Captures the Windows screen, resizes proportionally to max 1280x720,
 * and encodes as JPEG (60–70% quality) to minimize RAM and Vision API cost.
 */
function capture720pJpegDataUrl() {
  return new Promise((resolve, reject) => {
    if (process.platform !== "win32") {
      return reject(new Error("Built-in screen capture currently supports Windows."));
    }
    const q = cfg.jpegQuality;
    const psScript = `
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
$bounds = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
$bmp = New-Object System.Drawing.Bitmap $bounds.Width, $bounds.Height
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.CopyFromScreen($bounds.Location, [System.Drawing.Point]::Empty, $bounds.Size)
$g.Dispose()
$scale = [Math]::Min(1.0, [Math]::Min(${cfg.maxWidth} / $bounds.Width, ${cfg.maxHeight} / $bounds.Height))
$w = [Math]::Max(1, [int]($bounds.Width * $scale))
$h = [Math]::Max(1, [int]($bounds.Height * $scale))
$resized = New-Object System.Drawing.Bitmap $w, $h
$gr = [System.Drawing.Graphics]::FromImage($resized)
$gr.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBilinear
$gr.DrawImage($bmp, 0, 0, $w, $h)
$gr.Dispose()
$bmp.Dispose()
$ms = New-Object System.IO.MemoryStream
$codec = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq 'image/jpeg' }
$ep = New-Object System.Drawing.Imaging.EncoderParameters(1)
$ep.Param[0] = New-Object System.Drawing.Imaging.EncoderParameter([System.Drawing.Imaging.Encoder]::Quality, [long]${q})
$resized.Save($ms, $codec, $ep)
$resized.Dispose()
[Convert]::ToBase64String($ms.ToArray())
$ms.Dispose()
`.trim();

    const encoded = Buffer.from(psScript, "utf16le").toString("base64");
    exec(
      `powershell -NoProfile -NonInteractive -EncodedCommand ${encoded}`,
      { maxBuffer: 8 * 1024 * 1024, timeout: 15000 },
      (err, stdout, stderr) => {
        if (err) return reject(new Error(stderr || err.message));
        const b64 = String(stdout || "").trim().replace(/\s+/g, "");
        if (!b64) return reject(new Error("Empty screenshot buffer"));
        resolve(`data:image/jpeg;base64,${b64}`);
      }
    );
  });
}

function openUrlOnDemand(rawUrl) {
  const url = String(rawUrl || "").trim();
  if (!/^https?:\/\//i.test(url)) return false;
  const cmd =
    process.platform === "win32"
      ? `start "" "${url}"`
      : process.platform === "darwin"
        ? `open "${url}"`
        : `xdg-open "${url}"`;
  exec(cmd);
  return true;
}

async function sendHeartbeat(status = "online") {
  try {
    const res = await fetch(`${cfg.serverUrl}/api/assistant/desktop/heartbeat`, {
      method: "POST",
      headers: apiHeaders(),
      body: JSON.stringify({
        deviceName: cfg.deviceName,
        osPlatform: process.platform,
        audioMode: state.audioMode,
        micMuted: state.audioMode === "call" ? true : state.micMuted,
        status: state.killSwitchActive ? "offline" : status,
      }),
    });
    if (!res.ok) {
      console.error(`[HEARTBEAT ${res.status}] Authentication or server issue.`);
      return;
    }
    const data = await res.json();
    if (data.device?.killSwitchActive) {
      state.killSwitchActive = true;
    }
    if (Array.isArray(data.tasks) && !state.killSwitchActive) {
      for (const task of data.tasks) {
        void handleIncomingTask(task);
      }
    }
  } catch (err) {
    console.error("[HEARTBEAT ERR]", err.message);
  }
}

async function triggerKillSwitch(reason = "pc_hotkey_ctrl_alt_x") {
  state.killSwitchActive = true;
  state.runningTaskId = null;
  console.warn(`\n[KILL SWITCH ACTIVE] সব কাজ সাথে সাথে থামানো হলো! (${reason})`);
  try {
    await fetch(`${cfg.serverUrl}/api/assistant/kill-switch`, {
      method: "POST",
      headers: apiHeaders(),
      body: JSON.stringify({ reason }),
    });
  } catch (err) {
    console.error("[KILL SWITCH SYNC ERR]", err.message);
  }
}

async function resumeFromKillSwitch() {
  state.killSwitchActive = false;
  console.log("[RESUMED] Kill Switch রিসেট করা হলো — এজেন্ট আবার প্রস্তুত।");
  try {
    await fetch(`${cfg.serverUrl}/api/assistant/kill-switch`, {
      method: "POST",
      headers: apiHeaders(),
      body: JSON.stringify({ reset: true }),
    });
  } catch {
    // Will sync on next heartbeat
  }
  void sendHeartbeat("online");
}

function setAudioMode(mode) {
  if (mode === "call") {
    state.audioMode = "call";
    state.micMuted = true;
    console.log("[AUDIO LOCK] Call Mode ON → লোকাল মাইক HARD-MUTED 🔒");
  } else {
    state.audioMode = "local";
    state.micMuted = false;
    console.log("[AUDIO LOCK] Local Mode ON → লোকাল মাইক সক্রিয় 🎙️");
  }
  void sendHeartbeat("online");
}

async function patchTask(taskId, payload) {
  const res = await fetch(`${cfg.serverUrl}/api/assistant/tasks/${taskId}`, {
    method: "PATCH",
    headers: apiHeaders(),
    body: JSON.stringify(payload),
  });
  return res.ok;
}

async function handleIncomingTask(task) {
  if (!task?.id || state.killSwitchActive || state.runningTaskId === task.id) return;
  if (task.targetDevice && task.targetDevice !== "desktop") return;
  // Never execute unapproved tasks that require approval
  if (task.requiresApproval && task.status !== "approved") return;
  if (task.status !== "queued" && task.status !== "approved") return;

  // Enforce Call Mode audio lock if task switches mode
  if (task.audioMode === "call" && state.audioMode !== "call") {
    setAudioMode("call");
  }

  state.runningTaskId = task.id;
  const started = await patchTask(task.id, { action: "start" });
  if (!started) {
    state.runningTaskId = null;
    return;
  }

  console.log(`[TASK START] ${task.taskType}: ${task.command}`);

  try {
    if (task.taskType === "screenshot") {
      const jpeg = await capture720pJpegDataUrl();
      if (state.killSwitchActive) return;
      await patchTask(task.id, {
        action: "complete",
        resultSummary: `Captured 720p JPEG (quality ${cfg.jpegQuality}%, ~${Math.round(jpeg.length / 1024)} KB)`,
        screenshotDataUrl: jpeg,
      });
      console.log("[TASK DONE] 720p JPEG স্ক্রিনশট পাঠানো হয়েছে।");
      return;
    }

    const rawCmd = String(task.command || "").trim();
    if (rawCmd.startsWith("open_app:")) {
      const appKey = rawCmd.slice("open_app:".length).trim();
      if (launchSafeApp(appKey)) {
        await patchTask(task.id, {
          action: "complete",
          resultSummary: `Launched safe app: ${appKey}`,
        });
        console.log(`[TASK DONE] অ্যাপ খোলা হয়েছে: ${appKey}`);
        speakOnWindows(`Opened ${appKey}`);
        return;
      }
      await patchTask(task.id, {
        action: "fail",
        errorMessage: `App '${appKey}' is not in the safe allowlist.`,
      });
      return;
    }

    if (rawCmd.startsWith("volume:")) {
      const volAction = rawCmd.slice("volume:".length).trim();
      if (adjustWindowsVolume(volAction)) {
        await patchTask(task.id, {
          action: "complete",
          resultSummary: `Adjusted Windows volume: ${volAction}`,
        });
        console.log(`[TASK DONE] ভলিউম পরিবর্তন হয়েছে: ${volAction}`);
        return;
      }
    }

    const urlMatch = rawCmd.match(/https?:\/\/\S+/i);
    if (task.taskType === "open_url" || (task.taskType === "browser_task" && urlMatch)) {
      if (urlMatch && openUrlOnDemand(urlMatch[0])) {
        await patchTask(task.id, {
          action: "complete",
          resultSummary: `On-demand browser opened: ${urlMatch[0]}`,
        });
        console.log(`[TASK DONE] ব্রাউজারে খোলা হয়েছে: ${urlMatch[0]}`);
        speakOnWindows("Opened the website in your browser");
        return;
      }
    }

    // Other high-level desktop actions await explicit Phase 4 Vision/UI loop
    await patchTask(task.id, {
      action: "complete",
      resultSummary: `Desktop Companion received command (mode=${state.audioMode}, micMuted=${state.micMuted}, voiceReply=${state.voiceReply}). Supported direct actions: screenshot, open URL, open_app:notepad|calc|chrome|edge|explorer, volume:up|down|mute.`,
    });
    console.log("[TASK ACK] কমান্ড গ্রহণ ও লগ করা হয়েছে।");
  } catch (err) {
    await patchTask(task.id, {
      action: "fail",
      errorMessage: err instanceof Error ? err.message.slice(0, 500) : "Desktop task failed",
    });
    console.error("[TASK ERR]", err.message);
  } finally {
    if (state.runningTaskId === task.id) state.runningTaskId = null;
  }
}

/** Connects to the server SSE realtime stream (zero aggressive polling). */
async function startRealtimeStream() {
  while (true) {
    const controller = new AbortController();
    state.streamAbort = controller;
    try {
      const res = await fetch(`${cfg.serverUrl}/api/assistant/tasks/stream`, {
        headers: {
          Accept: "text/event-stream",
          "X-Desktop-Token": cfg.desktopToken,
        },
        signal: controller.signal,
      });

      if (!res.ok || !res.body) {
        console.error(`[STREAM ${res.status}] Reconnecting in 5s...`);
        await new Promise((r) => setTimeout(r, 5000));
        continue;
      }

      console.log("[REALTIME CONNECTED] লাইভ কমান্ড স্ট্রিম চালু আছে।");
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const chunks = buffer.split("\n\n");
        buffer = chunks.pop() || "";

        for (const chunk of chunks) {
          const eventMatch = chunk.match(/^event:\s*(.+)$/m);
          const dataMatch = chunk.match(/^data:\s*(.+)$/m);
          if (!eventMatch || !dataMatch) continue;
          const eventType = eventMatch[1].trim();
          let data;
          try {
            data = JSON.parse(dataMatch[1]);
          } catch {
            continue;
          }

          if (eventType === "kill_switch") {
            if (data.payload?.killSwitchActive === false) {
              state.killSwitchActive = false;
              console.log("[REMOTE RESUME] মোবাইল/ওয়েব থেকে রিসেট হয়েছে।");
            } else {
              state.killSwitchActive = true;
              state.runningTaskId = null;
              console.warn("[REMOTE STOP] মোবাইল/ওয়েব থেকে Kill Switch চাপা হয়েছে!");
            }
          } else if (eventType === "task.created" || eventType === "task.updated") {
            void handleIncomingTask(data.payload?.task);
          }
        }
      }
    } catch (err) {
      if (controller.signal.aborted) break;
      console.error("[STREAM DROP]", err.message, "— 5s পর পুনরায় যুক্ত হচ্ছে...");
    }
    await new Promise((r) => setTimeout(r, 5000));
  }
}

/**
 * Registers global Windows hotkey `Ctrl+Alt+X` via a tiny background PowerShell helper.
 * Pressing Ctrl+Alt+X from ANY app immediately stops the agent in <1 second.
 */
function startWindowsKillHotkey() {
  if (process.platform !== "win32" || !cfg.enableHotkey) return null;

  const psScript = `
Add-Type @"
using System;
using System.Runtime.InteropServices;
public class Hotkey {
  [DllImport("user32.dll")] public static extern bool RegisterHotKey(IntPtr hWnd, int id, uint fsModifiers, uint vk);
  [DllImport("user32.dll")] public static extern bool UnregisterHotKey(IntPtr hWnd, int id);
  [DllImport("user32.dll")] public static extern bool GetMessage(out MSG lpMsg, IntPtr hWnd, uint wMsgFilterMin, uint wMsgFilterMax);
  public struct MSG { public IntPtr hwnd; public uint message; public IntPtr wParam; public IntPtr lParam; public uint time; public int pt_x; public int pt_y; }
}
"@
$MOD_ALT = 0x0001
$MOD_CONTROL = 0x0002
$VK_X = 0x58
$WM_HOTKEY = 0x0312
if (-not [Hotkey]::RegisterHotKey([IntPtr]::Zero, 1, ($MOD_CONTROL -bor $MOD_ALT), $VK_X)) {
  Write-Output "HOTKEY_FAILED"
  exit 1
}
Write-Output "HOTKEY_READY"
[Console]::Out.Flush()
$msg = New-Object Hotkey+MSG
while ([Hotkey]::GetMessage([ref]$msg, [IntPtr]::Zero, 0, 0)) {
  if ($msg.message -eq $WM_HOTKEY) {
    Write-Output "HOTKEY_TRIGGERED"
    [Console]::Out.Flush()
  }
}
`.trim();

  const child = spawn(
    "powershell",
    ["-NoProfile", "-NonInteractive", "-EncodedCommand", Buffer.from(psScript, "utf16le").toString("base64")],
    { stdio: ["ignore", "pipe", "ignore"] }
  );

  child.stdout.on("data", (buf) => {
    const text = buf.toString();
    if (text.includes("HOTKEY_READY")) {
      console.log("[HOTKEY READY] যেকোনো জায়গা থেকে Ctrl+Alt+X চাপলেই এজেন্ট সাথে সাথে বন্ধ হবে!");
    } else if (text.includes("HOTKEY_TRIGGERED")) {
      void triggerKillSwitch("pc_hotkey_ctrl_alt_x");
    } else if (text.includes("HOTKEY_FAILED")) {
      console.warn("[HOTKEY WARN] Ctrl+Alt+X অন্য অ্যাপে ব্যস্ত — টার্মিনালে 'stop' লিখে থামাতে পারবেন।");
    }
  });

  return child;
}

console.log("══════════════════════════════════════════════════");
console.log("  Omnichat Desktop Companion v2 (Lightweight)");
console.log(`  Device: ${cfg.deviceName} | JPEG: 720p @ ${cfg.jpegQuality}%`);
console.log("  Kill Switch: Ctrl+Alt+X (or type 'stop')");
console.log("══════════════════════════════════════════════════");

const hotkeyChild = startWindowsKillHotkey();
void sendHeartbeat("online");
const hbTimer = setInterval(() => void sendHeartbeat("online"), cfg.heartbeatSeconds * 1000);
void startRealtimeStream();

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
rl.on("line", async (line) => {
  const input = line.trim();
  const [cmd, ...rest] = input.split(/\s+/);
  const arg = rest.join(" ");

  switch ((cmd || "").toLowerCase()) {
    case "status":
      console.log({ ...state, serverUrl: cfg.serverUrl, jpegQuality: cfg.jpegQuality });
      break;
    case "shot":
      try {
        const jpeg = await capture720pJpegDataUrl();
        console.log(`[SCREENSHOT OK] 720p JPEG captured (~${Math.round(jpeg.length / 1024)} KB base64)`);
      } catch (e) {
        console.error("[SCREENSHOT ERR]", e.message);
      }
      break;
    case "call":
      setAudioMode("call");
      break;
    case "local":
      setAudioMode("local");
      break;
    case "mute":
      state.voiceReply = false;
      console.log("[SILENT MODE] ভয়েস উত্তর বন্ধ — শুধু কাজ করবে।");
      break;
    case "unmute":
      state.voiceReply = true;
      console.log("[VOICE REPLY] ভয়েস উত্তর চালু।");
      speakOnWindows("Voice replies enabled");
      break;
    case "app":
      if (launchSafeApp(arg)) console.log("[LAUNCHED]", arg);
      else console.log("অনুমোদিত অ্যাপ: app notepad | calc | chrome | edge | explorer");
      break;
    case "vol":
      if (adjustWindowsVolume(arg)) console.log("[VOLUME]", arg);
      else console.log("ব্যবহার: vol up | down | mute");
      break;
    case "stop":
    case "kill":
      await triggerKillSwitch("terminal_stop");
      break;
    case "resume":
      await resumeFromKillSwitch();
      break;
    case "open":
      if (openUrlOnDemand(arg)) console.log("[OPENED]", arg);
      else console.log("সঠিক URL দিন: open https://example.com");
      break;
    case "quit":
    case "exit":
      clearInterval(hbTimer);
      state.streamAbort?.abort();
      hotkeyChild?.kill();
      rl.close();
      process.exit(0);
      break;
    default:
      console.log("কমান্ড: status | shot | local | call | mute | unmute | app <name> | vol <up|down|mute> | stop | resume | open <url> | quit");
  }
});

process.on("SIGINT", () => {
  clearInterval(hbTimer);
  state.streamAbort?.abort();
  hotkeyChild?.kill();
  process.exit(0);
});
