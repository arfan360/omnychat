import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/**
 * Gemini-style Floating Omnichat Logo Bubble + Drag-to-Close + Quick Panel + `Alt+L`
 *
 * - Displays the real Omnichat logo (`icon.png` or crisp GDI+ emerald/indigo `O`).
 * - Click toggles a clean Quick Action Panel (AI App, Live Voice, Screenshot, Inbox, Dashboard, Hide, STOP).
 * - Dragging shows a mobile Chat-Head style circular `×` close target at bottom-center;
 *   dropping the bubble onto `×` (or right-clicking) cleanly removes/hides it.
 * - Pressing global hotkey `Alt+L` anywhere in Windows immediately restores the bubble
 *   + opens the Quick Panel (or launches the standalone AI App!).
 */

function findAppBrowserExe() {
  const progFiles = process.env.ProgramFiles || "C:\\Program Files";
  const progFiles86 = process.env["ProgramFiles(x86)"] || "C:\\Program Files (x86)";
  const localApp = process.env.LOCALAPPDATA || "";
  const candidates = [
    path.join(progFiles, "Google", "Chrome", "Application", "chrome.exe"),
    path.join(progFiles86, "Google", "Chrome", "Application", "chrome.exe"),
    path.join(localApp, "Google", "Chrome", "Application", "chrome.exe"),
    path.join(progFiles86, "Microsoft", "Edge", "Application", "msedge.exe"),
    path.join(progFiles, "Microsoft", "Edge", "Application", "msedge.exe"),
  ];
  for (const p of candidates) {
    try {
      if (fs.existsSync(p)) return p;
    } catch {
      // ignore
    }
  }
  return null;
}

export function openSiteAppWindow(serverUrl, subPath = "/assistant?mode=mini&autostart=ready", width = 440, height = 740) {
  const base = String(serverUrl || "http://localhost:3000").replace(/\/+$/, "");
  const cleanSub = subPath.startsWith("/") ? subPath : `/${subPath}`;
  const targetUrl = `${base}${cleanSub}`;
  const exe = findAppBrowserExe();
  if (exe && process.platform === "win32") {
    spawn(
      exe,
      [`--app=${targetUrl}`, `--window-size=${width},${height}`, "--new-window"],
      { detached: true, stdio: "ignore" }
    ).unref();
    return true;
  }
  if (process.platform === "win32") {
    spawn("cmd", ["/c", "start", "", targetUrl], { detached: true, stdio: "ignore" }).unref();
    return true;
  }
  return false;
}

export function openAssistantAppWindow(serverUrl) {
  return openSiteAppWindow(serverUrl, "/assistant?mode=mini&autostart=ready", 440, 740);
}

export function createDesktopShortcut(serverUrl) {
  if (process.platform !== "win32") return false;
  const base = String(serverUrl || "http://localhost:3000").replace(/\/+$/, "");
  const targetUrl = `${base}/assistant?mode=mini&autostart=ready`;
  const exe = findAppBrowserExe() || "explorer.exe";
  const args = findAppBrowserExe() ? `--app=${targetUrl} --window-size=440,740` : targetUrl;
  const iconFile = path.join(__dirname, "app-icon.ico");
  const iconLine = fs.existsSync(iconFile) ? `$lnk.IconLocation = '${iconFile.replace(/'/g, "''")},0'` : "";
  const ps = `
$ws = New-Object -ComObject WScript.Shell
$desktop = [Environment]::GetFolderPath('Desktop')
$lnk = $ws.CreateShortcut((Join-Path $desktop 'Omnichat AI.lnk'))
$lnk.TargetPath = '${exe.replace(/'/g, "''")}'
$lnk.Arguments = '${args.replace(/'/g, "''")}'
$lnk.Hotkey = 'CTRL+ALT+L'
${iconLine}
$lnk.Description = 'Open Omnichat AI Assistant (Standalone Gemini-style App)'
$lnk.Save()
Write-Output 'SHORTCUT_OK'
`.trim();
  const child = spawn(
    "powershell",
    ["-NoProfile", "-NonInteractive", "-EncodedCommand", Buffer.from(ps, "utf16le").toString("base64")],
    { stdio: ["ignore", "pipe", "ignore"] }
  );
  child.stdout.on("data", (buf) => {
    if (buf.toString().includes("SHORTCUT_OK")) {
      console.log("[SHORTCUT READY] ডেস্কটপে 'AI ভাই (Omnichat)' শর্টকাট তৈরি হয়েছে (Hotkey: Ctrl+Alt+L)!");
    }
  });
  return true;
}

export function startQuickOpenHotkey(enable, onTrigger) {
  if (process.platform !== "win32" || !enable) return null;

  const psScript = `
Add-Type @"
using System;
using System.Runtime.InteropServices;
public class QuickKey {
  [DllImport("user32.dll")] public static extern bool RegisterHotKey(IntPtr hWnd, int id, uint fsModifiers, uint vk);
  [DllImport("user32.dll")] public static extern bool GetMessage(out MSG lpMsg, IntPtr hWnd, uint wMsgFilterMin, uint wMsgFilterMax);
  public struct MSG { public IntPtr hwnd; public uint message; public IntPtr wParam; public IntPtr lParam; public uint time; public int pt_x; public int pt_y; }
}
"@
$MOD_ALT = 0x0001
$VK_L = 0x4C
$WM_HOTKEY = 0x0312
if (-not [QuickKey]::RegisterHotKey([IntPtr]::Zero, 2, $MOD_ALT, $VK_L)) {
  Write-Output "QUICK_HOTKEY_FAILED"
  exit 1
}
Write-Output "QUICK_HOTKEY_READY"
[Console]::Out.Flush()
$msg = New-Object QuickKey+MSG
while ([QuickKey]::GetMessage([ref]$msg, [IntPtr]::Zero, 0, 0)) {
  if ($msg.message -eq $WM_HOTKEY) {
    Write-Output "QUICK_HOTKEY_TRIGGERED"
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
    if (text.includes("QUICK_HOTKEY_READY")) {
      console.log("[QUICK-OPEN READY] Alt+L চাপলেই ফ্লোটিং লোগো ও কুইক প্যানেল ফিরে আসবে!");
    } else if (text.includes("QUICK_HOTKEY_TRIGGERED")) {
      void onTrigger?.();
    } else if (text.includes("QUICK_HOTKEY_FAILED")) {
      console.warn("[QUICK-OPEN WARN] Alt+L অন্য অ্যাপে ব্যস্ত — ডেস্কটপ শর্টকাট Ctrl+Alt+L ব্যবহার করুন।");
    }
  });

  return child;
}

export function startFloatingSideButton(enable, serverUrl, callbacks = {}) {
  if (process.platform !== "win32" || !enable) return null;

  const psFile = path.join(__dirname, "overlay.ps1");
  if (!fs.existsSync(psFile)) {
    console.warn("[SIDE ICON WARN] overlay.ps1 পাওয়া যায়নি:", psFile);
    return null;
  }

  const iconCandidates = [
    path.join(__dirname, "icon.png"),
    path.join(__dirname, "..", "icon.png"),
  ];
  const iconPath = iconCandidates.find((p) => {
    try { return fs.existsSync(p); } catch { return false; }
  }) || "";

  const child = spawn(
    "powershell",
    [
      "-NoProfile",
      "-STA",
      "-ExecutionPolicy", "Bypass",
      "-WindowStyle", "Hidden",
      "-File", psFile,
      "-IconPath", iconPath,
      "-ServerUrl", String(serverUrl || "http://localhost:3000"),
    ],
    { stdio: ["pipe", "pipe", "pipe"] }
  );

  child.stdout.on("data", (buf) => {
    const lines = buf.toString().split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
    for (const line of lines) {
      if (line === "OVERLAY_READY") {
        console.log("[SIDE ICON READY] Omnichat লোগো বাবল চালু! ক্লিক=কুইক মেনু • ড্র্যাগ→নিচে ×=রিমুভ • Alt+L=ফিরিয়ে আনুন!");
      } else if (line === "ACTION:open_app") {
        openAssistantAppWindow(serverUrl);
      } else if (line === "ACTION:open_live") {
        openSiteAppWindow(serverUrl, "/assistant?mode=mini&autostart=live", 440, 740);
      } else if (line === "ACTION:open_inbox") {
        openSiteAppWindow(serverUrl, "/inbox", 1100, 760);
      } else if (line === "ACTION:open_dashboard") {
        openSiteAppWindow(serverUrl, "/dashboard", 1180, 780);
      } else if (line === "ACTION:screenshot") {
        void callbacks.onScreenshot?.();
      } else if (line === "ACTION:kill_switch") {
        void callbacks.onKillSwitch?.("side_panel_stop");
      } else if (line === "ACTION:hidden") {
        console.log("[SIDE ICON] লুকানো হয়েছে — আবার আনতে Alt+L চাপুন!");
      }
    }
  });

  child.stderr.on("data", (buf) => {
    const err = buf.toString().trim();
    if (err) console.warn("[SIDE ICON ERR]", err.slice(0, 200));
  });

  child.sendOverlayCommand = (cmd) => {
    try {
      if (child.stdin && !child.stdin.destroyed) child.stdin.write(`${cmd}\n`);
    } catch {
      // ignore
    }
  };

  return child;
}
