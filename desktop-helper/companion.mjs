#!/usr/bin/env node
/**
 * Omnichat Desktop Companion v2.2 (Modular & Lightweight — Zero npm install!)
 * Modules:
 *   ./lib/config-pairing.mjs   — 1-click pairing & explicit first-time consent
 *   ./lib/screen-capture.mjs   — FFmpeg gdigrab 720p JPEG + PowerShell fallback
 *   ./lib/windows-controls.mjs — Safe apps, volume, Win32 mouse/keyboard, Ctrl+Alt+X
 *   ./lib/vision-loop.mjs      — 5-step Vision action loop with Kill Switch guard
 */

import path from "node:path";
import readline from "node:readline";
import { fileURLToPath } from "node:url";
import { createConfigStore, loadOrPairConfig } from "./lib/config-pairing.mjs";
import { capture720pJpegDataUrl, findFfmpegBinary } from "./lib/screen-capture.mjs";
import {
  adjustWindowsVolume,
  clickAt,
  launchSafeApp,
  openUrlOnDemand,
  pressSafeKey,
  scrollMouse,
  speakOnWindows,
  startWindowsKillHotkey,
  typeTextSafely,
} from "./lib/windows-controls.mjs";
import { runVisionActionLoop } from "./lib/vision-loop.mjs";
import {
  createDesktopShortcut,
  openAssistantAppWindow,
  startFloatingSideButton,
  startQuickOpenHotkey,
} from "./lib/desktop-overlay.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const configStore = createConfigStore(path.join(__dirname, "config.json"));
const cfg = await loadOrPairConfig(configStore);

const state = {
  audioMode: "local",
  micMuted: false,
  voiceReply: configStore.readRawConfig().voiceReply !== false,
  killSwitchActive: false,
  runningTaskId: null,
  streamAbort: null,
};

function apiHeaders(extra = {}) {
  return {
    "Content-Type": "application/json",
    "X-Desktop-Token": cfg.desktopToken,
    ...extra,
  };
}

async function patchTask(taskId, payload) {
  const res = await fetch(`${cfg.serverUrl}/api/assistant/tasks/${taskId}`, {
    method: "PATCH",
    headers: apiHeaders(),
    body: JSON.stringify(payload),
  });
  return res.ok;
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
    if (data.device?.killSwitchActive) state.killSwitchActive = true;
    if (Array.isArray(data.tasks) && !state.killSwitchActive) {
      for (const task of data.tasks) void handleIncomingTask(task);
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
    // Syncs on next heartbeat
  }
  void sendHeartbeat("online");
}

function setAudioMode(mode) {
  state.audioMode = mode === "call" ? "call" : "local";
  state.micMuted = state.audioMode === "call";
  console.log(
    state.audioMode === "call"
      ? "[AUDIO LOCK] Call Mode ON → লোকাল মাইক HARD-MUTED 🔒"
      : "[AUDIO LOCK] Local Mode ON → লোকাল মাইক সক্রিয় 🎙️"
  );
  void sendHeartbeat("online");
}

async function handleIncomingTask(task) {
  if (!task?.id || state.killSwitchActive || state.runningTaskId === task.id) return;
  if (task.targetDevice && task.targetDevice !== "desktop") return;
  if (task.requiresApproval && task.status !== "approved") return;
  if (task.status !== "queued" && task.status !== "approved") return;

  if (task.audioMode === "call" && state.audioMode !== "call") setAudioMode("call");
  state.runningTaskId = task.id;
  if (!(await patchTask(task.id, { action: "start" }))) {
    state.runningTaskId = null;
    return;
  }

  console.log(`[TASK START] ${task.taskType}: ${task.command}`);
  const fail = (errorMessage) => patchTask(task.id, { action: "fail", errorMessage });
  const done = (resultSummary, extra = {}) => patchTask(task.id, { action: "complete", resultSummary, ...extra });

  try {
    const rawCmd = String(task.command || "").trim();
    if (task.taskType === "screenshot") {
      if (!cfg.permissions.screenCapture) return void (await fail("Screen capture permission disabled ('perm screen on')."));
      const jpeg = await capture720pJpegDataUrl(cfg);
      if (state.killSwitchActive) return;
      await done(`Captured 720p JPEG (quality ${cfg.jpegQuality}%, ~${Math.round(jpeg.length / 1024)} KB)`, { screenshotDataUrl: jpeg });
      return console.log("[TASK DONE] 720p JPEG স্ক্রিনশট পাঠানো হয়েছে।");
    }
    if (rawCmd.startsWith("overlay:")) {
      const act = rawCmd.slice("overlay:".length).trim().toLowerCase();
      if (act === "hide") {
        overlayChild?.sendOverlayCommand?.("HIDE");
        console.log("[SIDE ICON] অ্যাপের মাধ্যমে লুকানো হয়েছে।");
        return void (await done("Desktop floating bubble hidden."));
      }
      if (overlayChild?.sendOverlayCommand) {
        overlayChild.sendOverlayCommand(act === "show_panel" ? "SHOW" : "SHOW_ICON");
      } else {
        launchOverlay();
      }
      console.log("[SIDE ICON] অ্যাপের এক ক্লিকে আবার দেখানো হলো!");
      return void (await done("Desktop floating bubble restored!"));
    }
    if (rawCmd.startsWith("open_app:")) {
      if (!cfg.permissions.appControl) return void (await fail("App launch permission disabled ('perm app on')."));
      const appKey = rawCmd.slice("open_app:".length).trim();
      if (!launchSafeApp(appKey)) return void (await fail(`App '${appKey}' is not in the safe allowlist.`));
      await done(`Launched safe app: ${appKey}`);
      speakOnWindows(`Opened ${appKey}`, state.voiceReply);
      return console.log(`[TASK DONE] অ্যাপ খোলা হয়েছে: ${appKey}`);
    }
    if (rawCmd.startsWith("volume:")) {
      if (!cfg.permissions.appControl) return void (await fail("Volume permission disabled ('perm app on')."));
      const vol = rawCmd.slice("volume:".length).trim();
      if (adjustWindowsVolume(vol)) return void (await done(`Adjusted Windows volume: ${vol}`));
    }
    if (/^(?:click|right_click|double_click):(\d+)\s*,\s*(\d+)$/i.test(rawCmd)) {
      if (!cfg.permissions.mouseControl) return void (await fail("Mouse control disabled ('perm mouse on')."));
      const [, kindRaw, x, y] = rawCmd.match(/^(click|right_click|double_click):(\d+)\s*,\s*(\d+)$/i);
      const kind = kindRaw.toLowerCase();
      const res = await clickAt(state, Number(x), Number(y), kind === "right_click" ? "right" : "left", kind === "double_click");
      return void (await done(`Mouse ${kind} at (${res.x}, ${res.y})`));
    }
    if (rawCmd.startsWith("scroll:")) {
      if (!cfg.permissions.mouseControl) return void (await fail("Mouse scroll disabled ('perm mouse on')."));
      const [dir, amt] = rawCmd.slice("scroll:".length).split(":");
      const res = await scrollMouse(state, dir || "down", Number(amt || 480));
      return void (await done(`Scrolled ${res.direction} by ${res.amount}`));
    }
    if (rawCmd.startsWith("type:")) {
      if (!cfg.permissions.keyboardControl) return void (await fail("Keyboard control disabled ('perm keyboard on')."));
      const txt = rawCmd.slice("type:".length);
      await typeTextSafely(state, txt);
      return void (await done(`Typed ${txt.length} character(s) via safe clipboard paste`));
    }
    if (rawCmd.startsWith("key:")) {
      if (!cfg.permissions.keyboardControl) return void (await fail("Keyboard control disabled ('perm keyboard on')."));
      const pressed = await pressSafeKey(state, rawCmd.slice("key:".length));
      return void (await done(`Pressed safe key: ${pressed}`));
    }
    if (rawCmd.startsWith("vision_act:")) {
      const p = cfg.permissions;
      if (!p.screenCapture || !p.mouseControl || !p.keyboardControl) {
        return void (await fail("Vision loop needs screen, mouse & keyboard permissions ('perm all on')."));
      }
      const summary = await runVisionActionLoop({
        goal: rawCmd.slice("vision_act:".length).trim(),
        cfg,
        state,
        apiHeaders,
        onProgress: async (msg, jpeg) => {
          try {
            await patchTask(task.id, { action: "start", resultSummary: msg.slice(0, 500), screenshotDataUrl: jpeg });
          } catch {
            // Non-fatal live progress update
          }
        },
      });
      return void (await done(summary.slice(0, 1000)));
    }
    const urlMatch = rawCmd.match(/https?:\/\/\S+/i);
    if ((task.taskType === "open_url" || task.taskType === "browser_task") && urlMatch) {
      if (!cfg.permissions.appControl) return void (await fail("App/URL permission disabled ('perm app on')."));
      if (openUrlOnDemand(urlMatch[0])) {
        await done(`On-demand browser opened: ${urlMatch[0]}`);
        speakOnWindows("Opened the website in your browser", state.voiceReply);
        return console.log(`[TASK DONE] ব্রাউজারে খোলা হয়েছে: ${urlMatch[0]}`);
      }
    }
    await done(`Desktop Companion received command (mode=${state.audioMode}, micMuted=${state.micMuted}).`);
  } catch (err) {
    await fail(err instanceof Error ? err.message.slice(0, 500) : "Desktop task failed");
    console.error("[TASK ERR]", err.message);
  } finally {
    if (state.runningTaskId === task.id) state.runningTaskId = null;
  }
}

async function startRealtimeStream() {
  while (true) {
    const controller = new AbortController();
    state.streamAbort = controller;
    try {
      const res = await fetch(`${cfg.serverUrl}/api/assistant/tasks/stream`, {
        headers: { "X-Desktop-Token": cfg.desktopToken, Accept: "text/event-stream" },
        signal: controller.signal,
      });
      if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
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
          const ev = chunk.match(/^event:\s*(.+)$/m)?.[1]?.trim();
          const raw = chunk.match(/^data:\s*(.+)$/m)?.[1];
          if (!ev || !raw) continue;
          let data;
          try { data = JSON.parse(raw); } catch { continue; }
          if (ev === "kill_switch") {
            if (data.payload?.killSwitchActive === false) {
              state.killSwitchActive = false;
              console.log("[REMOTE RESUME] মোবাইল/ওয়েব থেকে রিসেট হয়েছে।");
            } else {
              state.killSwitchActive = true;
              state.runningTaskId = null;
              console.warn("[REMOTE STOP] Kill Switch চাপা হয়েছে!");
            }
          } else if (ev === "overlay.control") {
            const act = String(data.payload?.action || "show").toLowerCase();
            if (act === "hide") {
              overlayChild?.sendOverlayCommand?.("HIDE");
              console.log("[SIDE ICON] অ্যাপ থেকে লুকানো হয়েছে।");
            } else if (overlayChild?.sendOverlayCommand) {
              overlayChild.sendOverlayCommand(act === "show_panel" ? "SHOW" : "SHOW_ICON");
              console.log("[SIDE ICON] অ্যাপের এক ক্লিকে আবার দেখানো হলো!");
            } else {
              launchOverlay();
            }
          } else if (ev === "task.created" || ev === "task.updated") {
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

console.log("══════════════════════════════════════════════════");
console.log("  Omnichat Desktop Companion v2.2 (Modular)");
console.log(`  Device: ${cfg.deviceName} | JPEG: 720p @ ${cfg.jpegQuality}%`);
console.log(`  Capture: ${findFfmpegBinary() ? "FFmpeg gdigrab (Safe)" : "PowerShell fallback"}`);
console.log(`  Permissions: screen=${cfg.permissions.screenCapture} mouse=${cfg.permissions.mouseControl} kb=${cfg.permissions.keyboardControl} app=${cfg.permissions.appControl}`);
console.log("  Kill Switch: Ctrl+Alt+X (or type 'stop')");
console.log("  Quick Open AI App: Alt+L (works outside browser!)");
console.log("══════════════════════════════════════════════════");

const hotkeyChild = startWindowsKillHotkey(cfg.enableHotkey, triggerKillSwitch);
let overlayChild = null;
const launchOverlay = () => {
  overlayChild = startFloatingSideButton(cfg.enableOverlay !== false, cfg.serverUrl, {
    onKillSwitch: triggerKillSwitch,
    onScreenshot: async () => {
      try {
        const jpeg = await capture720pJpegDataUrl(cfg);
        console.log(`[SIDE SCREENSHOT OK] ~${Math.round(jpeg.length / 1024)} KB captured.`);
        openAssistantAppWindow(cfg.serverUrl);
      } catch (e) {
        console.warn("[SIDE SCREENSHOT ERR]", e.message);
      }
    },
  });
};
launchOverlay();
const quickOpenChild = startQuickOpenHotkey(cfg.enableHotkey !== false, () => {
  if (overlayChild?.sendOverlayCommand) {
    console.log("[QUICK-OPEN] Alt+L — লোগো ও কুইক প্যানেল দেখাচ্ছি!");
    overlayChild.sendOverlayCommand("SHOW");
  } else {
    launchOverlay();
  }
});
createDesktopShortcut(cfg.serverUrl);
void sendHeartbeat("online");
const hbTimer = setInterval(() => void sendHeartbeat("online"), cfg.heartbeatSeconds * 1000);
void startRealtimeStream();

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
rl.on("line", async (line) => {
  const [cmd, ...rest] = line.trim().split(/\s+/);
  const arg = rest.join(" ");
  switch ((cmd || "").toLowerCase()) {
    case "status":
      console.log({ ...state, serverUrl: cfg.serverUrl, jpegQuality: cfg.jpegQuality, captureBackend: findFfmpegBinary() ? "ffmpeg_gdigrab" : "powershell", permissions: cfg.permissions });
      break;
    case "permissions":
    case "perms":
      console.log("[PERMISSIONS]", cfg.permissions);
      console.log("বদলাতে: perm screen|mouse|keyboard|app|all on|off");
      break;
    case "perm": {
      const target = String(rest[0] || "").toLowerCase();
      const val = String(rest[1] || "").toLowerCase();
      if (!["on", "off"].includes(val)) { console.log("ব্যবহার: perm <screen|mouse|keyboard|app|all> <on|off>"); break; }
      const on = val === "on";
      const next = { ...cfg.permissions, consentedAt: new Date().toISOString() };
      if (target === "screen") next.screenCapture = on;
      else if (target === "mouse") next.mouseControl = on;
      else if (target === "keyboard") next.keyboardControl = on;
      else if (target === "app") next.appControl = on;
      else if (target === "all") Object.assign(next, { screenCapture: on, mouseControl: on, keyboardControl: on, appControl: on });
      else { console.log("বৈধ নাম: screen | mouse | keyboard | app | all"); break; }
      cfg.permissions = next;
      configStore.saveConfig({ permissions: next });
      console.log("[PERMISSIONS UPDATED]", next);
      break;
    }
    case "shot":
      try { console.log(`[SCREENSHOT OK] ~${Math.round((await capture720pJpegDataUrl(cfg)).length / 1024)} KB`); }
      catch (e) { console.error("[SCREENSHOT ERR]", e.message); }
      break;
    case "call": setAudioMode("call"); break;
    case "local": setAudioMode("local"); break;
    case "mute": state.voiceReply = false; console.log("[SILENT MODE] ভয়েস উত্তর বন্ধ।"); break;
    case "unmute": state.voiceReply = true; console.log("[VOICE REPLY] ভয়েস উত্তর চালু।"); speakOnWindows("Voice replies enabled", true); break;
    case "ai":
    case "mini":
      openAssistantAppWindow(cfg.serverUrl);
      console.log("[AI APP] Gemini-style AI উইন্ডো খোলা হচ্ছে...");
      break;
    case "overlay":
      if (arg.toLowerCase() === "off") { overlayChild?.sendOverlayCommand?.("HIDE"); console.log("[SIDE ICON] লুকানো হয়েছে (আবার আনতে Alt+L)।"); }
      else if (overlayChild?.sendOverlayCommand) { overlayChild.sendOverlayCommand("SHOW"); console.log("[SIDE ICON] দেখানো হচ্ছে।"); }
      else launchOverlay();
      break;
    case "app": console.log(launchSafeApp(arg) ? `[LAUNCHED] ${arg}` : "অ্যাপের নাম দিন (যেমন: capcut, notepad, calc, chrome, vscode, obs, vlc)"); break;
    case "vol": console.log(adjustWindowsVolume(arg) ? `[VOLUME] ${arg}` : "ব্যবহার: vol up | down | mute"); break;
    case "click":
      try { const r = await clickAt(state, Number(rest[0]), Number(rest[1])); console.log(`[CLICK OK] (${r.x}, ${r.y})`); }
      catch (e) { console.error("[CLICK ERR]", e.message); }
      break;
    case "scroll":
      try { const r = await scrollMouse(state, rest[0] || "down", Number(rest[1] || 480)); console.log(`[SCROLL OK] ${r.direction} ${r.amount}`); }
      catch (e) { console.error("[SCROLL ERR]", e.message); }
      break;
    case "type":
      try { await typeTextSafely(state, arg); console.log("[TYPE OK]", arg.slice(0, 60)); }
      catch (e) { console.error("[TYPE ERR]", e.message); }
      break;
    case "key":
      try { console.log("[KEY OK]", await pressSafeKey(state, arg)); }
      catch (e) { console.error("[KEY ERR]", e.message); }
      break;
    case "vision":
      try { console.log("[VISION DONE]", await runVisionActionLoop({ goal: arg, cfg, state, apiHeaders })); }
      catch (e) { console.error("[VISION ERR]", e.message); }
      break;
    case "stop": case "kill": await triggerKillSwitch("terminal_stop"); break;
    case "resume": await resumeFromKillSwitch(); break;
    case "open": console.log(openUrlOnDemand(arg) ? `[OPENED] ${arg}` : "সঠিক URL দিন"); break;
    case "quit": case "exit":
      clearInterval(hbTimer); state.streamAbort?.abort(); hotkeyChild?.kill(); quickOpenChild?.kill(); overlayChild?.kill(); rl.close(); process.exit(0);
      break;
    default:
      console.log("কমান্ড: status | permissions | perm <type> on|off | ai | overlay on|off | shot | local | call | mute | unmute | app | vol | click | scroll | type | key | vision | stop | resume | open | quit");
  }
});

process.on("SIGINT", () => {
  clearInterval(hbTimer); state.streamAbort?.abort(); hotkeyChild?.kill(); quickOpenChild?.kill(); overlayChild?.kill(); process.exit(0);
});
