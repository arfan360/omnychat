import fs from "node:fs";
import path from "node:path";
import { exec, spawn } from "node:child_process";

const SAFE_WINDOWS_APPS = {
  notepad: "notepad.exe",
  calc: "calc.exe",
  chrome: "chrome.exe",
  edge: "msedge.exe",
  explorer: "explorer.exe",
  paint: "mspaint.exe",
  word: "winword.exe",
  excel: "excel.exe",
  powerpoint: "powerpnt.exe",
  taskmgr: "taskmgr.exe",
  snippingtool: "snippingtool.exe",
  settings: "ms-settings:",
  camera: "microsoft.windows.camera:",
  vlc: "vlc.exe",
  obs: "obs64.exe",
  spotify: "spotify.exe",
  discord: "discord.exe",
  telegram: "telegram.exe",
  vscode: "code",
  capcut: "capcut.exe",
  canva: "canva.exe",
  figma: "figma.exe",
  photoshop: "photoshop.exe",
};

const APP_FALLBACK_URLS = {
  capcut: "https://www.capcut.com/editor",
  canva: "https://www.canva.com",
  figma: "https://www.figma.com",
  spotify: "https://open.spotify.com",
  telegram: "https://web.telegram.org",
  discord: "https://discord.com/app",
};

function findDirectExeOnWindows(appKey) {
  const localApp = process.env.LOCALAPPDATA || "";
  const progFiles = process.env.ProgramFiles || "C:\\Program Files";
  const progFiles86 = process.env["ProgramFiles(x86)"] || "C:\\Program Files (x86)";
  const candidates = {
    capcut: [
      path.join(localApp, "CapCut", "Apps", "CapCut.exe"),
      path.join(progFiles, "CapCut", "CapCut.exe"),
    ],
    vscode: [
      path.join(localApp, "Programs", "Microsoft VS Code", "Code.exe"),
      path.join(progFiles, "Microsoft VS Code", "Code.exe"),
    ],
    telegram: [path.join(process.env.APPDATA || "", "Telegram Desktop", "Telegram.exe")],
    discord: [path.join(localApp, "Discord", "Update.exe")],
    spotify: [path.join(process.env.APPDATA || "", "Spotify", "Spotify.exe")],
    obs: [path.join(progFiles, "obs-studio", "bin", "64bit", "obs64.exe")],
    vlc: [path.join(progFiles, "VideoLAN", "VLC", "vlc.exe"), path.join(progFiles86, "VideoLAN", "VLC", "vlc.exe")],
    canva: [path.join(localApp, "Programs", "Canva", "Canva.exe")],
    figma: [path.join(localApp, "Figma", "Figma.exe")],
    chrome: [path.join(progFiles, "Google", "Chrome", "Application", "chrome.exe"), path.join(progFiles86, "Google", "Chrome", "Application", "chrome.exe")],
    edge: [path.join(progFiles86, "Microsoft", "Edge", "Application", "msedge.exe"), path.join(progFiles, "Microsoft", "Edge", "Application", "msedge.exe")],
  };
  for (const p of candidates[appKey] || []) {
    try {
      if (p && fs.existsSync(p)) return p;
    } catch {
      // ignore
    }
  }
  return null;
}

function findStartMenuShortcut(appKey) {
  const safeName = appKey.toLowerCase().replace(/[^a-z0-9]/g, "");
  if (safeName.length < 3) return null;
  const dirs = [
    path.join(process.env.APPDATA || "", "Microsoft", "Windows", "Start Menu", "Programs"),
    path.join(process.env.ProgramData || "C:\\ProgramData", "Microsoft", "Windows", "Start Menu", "Programs"),
  ];
  const stack = dirs.filter((d) => {
    try { return fs.existsSync(d); } catch { return false; }
  });
  let visited = 0;
  while (stack.length > 0 && visited < 400) {
    const dir = stack.pop();
    visited += 1;
    let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { continue; }
    for (const ent of entries) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) {
        stack.push(full);
      } else if (ent.name.toLowerCase().endsWith(".lnk")) {
        const base = ent.name.slice(0, -4).toLowerCase().replace(/[^a-z0-9]/g, "");
        if (base === safeName || base.includes(safeName)) return full;
      }
    }
  }
  return null;
}

const SAFE_KEY_MAP = {
  ENTER: "{ENTER}",
  TAB: "{TAB}",
  ESC: "{ESC}",
  ESCAPE: "{ESC}",
  BACKSPACE: "{BACKSPACE}",
  SPACE: " ",
  UP: "{UP}",
  DOWN: "{DOWN}",
  LEFT: "{LEFT}",
  RIGHT: "{RIGHT}",
  HOME: "{HOME}",
  END: "{END}",
  PGUP: "{PGUP}",
  PGDN: "{PGDN}",
  "CTRL+L": "^l",
  "CTRL+A": "^a",
  "CTRL+C": "^c",
  "CTRL+V": "^v",
  "CTRL+T": "^t",
  "CTRL+W": "^w",
};

export function launchSafeApp(appKey) {
  const key = String(appKey || "").toLowerCase().trim();
  if (!/^[a-z0-9_-]{2,24}$/.test(key) || process.platform !== "win32") return false;

  // 1. Exact installed exe path (e.g. C:\Users\...\AppData\Local\CapCut\Apps\CapCut.exe)
  const directExe = findDirectExeOnWindows(key);
  if (directExe) {
    if (key === "discord" && directExe.toLowerCase().endsWith("update.exe")) {
      spawn(directExe, ["--processStart", "Discord.exe"], { detached: true, stdio: "ignore" }).unref();
    } else {
      spawn(directExe, [], { detached: true, stdio: "ignore" }).unref();
    }
    return true;
  }

  // 2. Start Menu shortcut (.lnk) lookup for any normal installed GUI app
  const lnk = findStartMenuShortcut(key);
  if (lnk) {
    exec(`start "" "${lnk}"`);
    return true;
  }

  // 3. Standard Windows exe/URI alias
  const exe = SAFE_WINDOWS_APPS[key];
  if (exe) {
    // Only fall back to web URL if local desktop app binary is unlikely to be on PATH
    if (APP_FALLBACK_URLS[key] && !["notepad", "calc", "chrome", "edge", "explorer", "paint", "taskmgr", "snippingtool"].includes(key)) {
      exec(`where ${exe}`, (err) => {
        if (!err) exec(`start "" "${exe}"`);
        else openUrlOnDemand(APP_FALLBACK_URLS[key]);
      });
      return true;
    }
    exec(`start "" "${exe}"`);
    return true;
  }

  return false;
}

export function openUrlOnDemand(rawUrl) {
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

export function adjustWindowsVolume(action) {
  if (process.platform !== "win32") return false;
  const charMap = { up: "[char]175", down: "[char]174", mute: "[char]173" };
  const keyExpr = charMap[action];
  if (!keyExpr) return false;
  const repeat = action === "mute" ? 1 : 4;
  const ps = `$w = New-Object -ComObject WScript.Shell; 1..${repeat} | ForEach-Object { $w.SendKeys(${keyExpr}) }`;
  exec(`powershell -NoProfile -NonInteractive -Command "${ps}"`);
  return true;
}

export function speakOnWindows(text, voiceReplyEnabled) {
  if (!voiceReplyEnabled || process.platform !== "win32") return;
  const clean = String(text || "").replace(/["'`$]/g, " ").trim().slice(0, 220);
  if (!clean) return;
  const ps = `Add-Type -AssemblyName System.Speech; $s = New-Object System.Speech.Synthesis.SpeechSynthesizer; $s.Speak('${clean.replace(/'/g, "''")}')`;
  const encoded = Buffer.from(ps, "utf16le").toString("base64");
  spawn("powershell", ["-NoProfile", "-NonInteractive", "-EncodedCommand", encoded], {
    stdio: "ignore",
    detached: false,
  });
}

function runPsEncoded(psScript, timeoutMs = 10000) {
  return new Promise((resolve, reject) => {
    if (process.platform !== "win32") {
      return reject(new Error("Mouse/keyboard automation currently supports Windows."));
    }
    const encoded = Buffer.from(psScript, "utf16le").toString("base64");
    exec(
      `powershell -NoProfile -NonInteractive -EncodedCommand ${encoded}`,
      { maxBuffer: 2 * 1024 * 1024, timeout: timeoutMs },
      (err, stdout, stderr) => {
        if (err) return reject(new Error(stderr || err.message));
        resolve(String(stdout || "").trim());
      }
    );
  });
}

export async function getPrimaryScreenSize() {
  const out = await runPsEncoded(`
Add-Type -AssemblyName System.Windows.Forms
$b = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
Write-Output "$($b.Width)x$($b.Height)"
`.trim());
  const m = out.match(/(\d+)x(\d+)/);
  if (!m) return { width: 1280, height: 720 };
  return { width: Number(m[1]), height: Number(m[2]) };
}

export async function clickAt(state, rawX, rawY, button = "left", doubleClick = false) {
  if (state.killSwitchActive) throw new Error("KILL_SWITCH_ACTIVE");
  const { width, height } = await getPrimaryScreenSize();
  const x = Math.max(0, Math.min(width - 1, Math.round(Number(rawX))));
  const y = Math.max(0, Math.min(height - 1, Math.round(Number(rawY))));
  if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error("INVALID_COORDS");

  const downFlag = button === "right" ? "0x0008" : "0x0002";
  const upFlag = button === "right" ? "0x0010" : "0x0004";
  const clicks = doubleClick ? 2 : 1;
  // Smooth human-like cursor glide + glowing click highlight ring so user sees EVERY mouse move!
  await runPsEncoded(`
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
Add-Type @"
using System;
using System.Runtime.InteropServices;
public class MouseCtl {
  [StructLayout(LayoutKind.Sequential)] public struct POINT { public int X; public int Y; }
  [DllImport("user32.dll")] public static extern bool GetCursorPos(out POINT lpPoint);
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int X, int Y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint dwFlags, int dx, int dy, int dwData, UIntPtr dwExtraInfo);
}
"@
$pt = New-Object MouseCtl+POINT
[MouseCtl]::GetCursorPos([ref]$pt) | Out-Null
$sx = $pt.X; $sy = $pt.Y
$steps = 18
for ($s = 1; $s -le $steps; $s++) {
  $t = $s / [double]$steps
  $ease = 1.0 - [Math]::Pow(1.0 - $t, 3)
  $nx = [int]($sx + (${x} - $sx) * $ease)
  $ny = [int]($sy + (${y} - $sy) * $ease)
  [MouseCtl]::SetCursorPos($nx, $ny) | Out-Null
  Start-Sleep -Milliseconds 16
}
# Brief glowing click indicator ring around target coordinate (click-through, non-blocking)
$ringSize = 52
$f = New-Object System.Windows.Forms.Form
$f.FormBorderStyle = [System.Windows.Forms.FormBorderStyle]::None
$f.TopMost = $true
$f.ShowInTaskbar = $false
$f.Width = $ringSize; $f.Height = $ringSize
$f.StartPosition = [System.Windows.Forms.FormStartPosition]::Manual
$f.Left = ${x} - 26; $f.Top = ${y} - 26
$f.BackColor = [System.Drawing.Color]::Magenta
$f.TransparencyKey = [System.Drawing.Color]::Magenta
$f.Add_Paint({
  param($sender, $e)
  $g = $e.Graphics
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $p1 = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(16, 185, 129), 4)
  $g.DrawEllipse($p1, 4, 4, 44, 44)
  $p2 = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(56, 189, 248), 2)
  $g.DrawEllipse($p2, 13, 13, 26, 26)
  $p1.Dispose(); $p2.Dispose()
})
$f.Show()
[System.Windows.Forms.Application]::DoEvents()
Start-Sleep -Milliseconds 150
$f.Close(); $f.Dispose()
[MouseCtl]::SetCursorPos(${x}, ${y}) | Out-Null
for ($i = 0; $i -lt ${clicks}; $i++) {
  [MouseCtl]::mouse_event(${downFlag}, 0, 0, 0, [UIntPtr]::Zero)
  Start-Sleep -Milliseconds 35
  [MouseCtl]::mouse_event(${upFlag}, 0, 0, 0, [UIntPtr]::Zero)
  Start-Sleep -Milliseconds 60
}
`.trim(), 12000);
  return { x, y, button, doubleClick };
}

export async function scrollMouse(state, direction = "down", rawAmount = 480) {
  if (state.killSwitchActive) throw new Error("KILL_SWITCH_ACTIVE");
  const amt = Math.max(60, Math.min(1200, Math.round(Number(rawAmount) || 480)));
  const delta = String(direction).toLowerCase() === "up" ? amt : -amt;
  await runPsEncoded(`
Add-Type @"
using System;
using System.Runtime.InteropServices;
public class WheelCtl {
  [DllImport("user32.dll")] public static extern void mouse_event(uint dwFlags, int dx, int dy, int dwData, UIntPtr dwExtraInfo);
}
"@
[WheelCtl]::mouse_event(0x0800, 0, 0, ${delta}, [UIntPtr]::Zero)
`.trim());
  return { direction: delta > 0 ? "up" : "down", amount: amt };
}

export async function typeTextSafely(state, text) {
  if (state.killSwitchActive) throw new Error("KILL_SWITCH_ACTIVE");
  const clean = String(text || "").slice(0, 600);
  if (!clean) return false;
  const b64 = Buffer.from(clean, "utf8").toString("base64");
  await runPsEncoded(`
$bytes = [Convert]::FromBase64String('${b64}')
$txt = [System.Text.Encoding]::UTF8.GetString($bytes)
Set-Clipboard -Value $txt
Start-Sleep -Milliseconds 80
$w = New-Object -ComObject WScript.Shell
$w.SendKeys('^v')
`.trim());
  return true;
}

export async function pressSafeKey(state, rawKey) {
  if (state.killSwitchActive) throw new Error("KILL_SWITCH_ACTIVE");
  const k = String(rawKey || "").toUpperCase().trim();
  const seq = SAFE_KEY_MAP[k];
  if (!seq) throw new Error(`Key '${k}' is not in the safe allowlist.`);
  await runPsEncoded(`
$w = New-Object -ComObject WScript.Shell
$w.SendKeys('${seq}')
`.trim());
  return k;
}

/**
 * Registers global Windows hotkey `Ctrl+Alt+X` via Win32 RegisterHotKey.
 */
export function startWindowsKillHotkey(enableHotkey, onTrigger) {
  if (process.platform !== "win32" || !enableHotkey) return null;

  const psScript = `
Add-Type @"
using System;
using System.Runtime.InteropServices;
public class Hotkey {
  [DllImport("user32.dll")] public static extern bool RegisterHotKey(IntPtr hWnd, int id, uint fsModifiers, uint vk);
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
      void onTrigger("pc_hotkey_ctrl_alt_x");
    } else if (text.includes("HOTKEY_FAILED")) {
      console.warn("[HOTKEY WARN] Ctrl+Alt+X অন্য অ্যাপে ব্যস্ত — টার্মিনালে 'stop' লিখে থামাতে পারবেন।");
    }
  });

  return child;
}
