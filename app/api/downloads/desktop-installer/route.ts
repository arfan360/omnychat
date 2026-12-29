import { NextRequest, NextResponse } from "next/server";

/**
 * GET /api/downloads/desktop-installer
 * Generates a ready-to-run Windows 1-Click Setup launcher (`Omnichat-PC-Setup.bat`)
 * pre-configured with this exact server's origin — downloads the latest `companion.mjs`
 * straight from our own site, preserves any existing pairing, creates a Desktop shortcut,
 * and launches One-Click Auto-Pairing automatically (zero GitHub, zero copy-paste!).
 */
export async function GET(request: NextRequest) {
  const proto = request.headers.get("x-forwarded-proto") || "https";
  const host = request.headers.get("x-forwarded-host") || request.headers.get("host") || "omnychat-3m35.vercel.app";
  const configuredAppUrl = process.env.NEXT_PUBLIC_APP_URL?.trim().replace(/\/+$/, "");
  const serverUrl = host.includes("localhost") || host.includes("127.0.0.1")
    ? `http://${host}`
    : configuredAppUrl && /^https?:\/\//i.test(configuredAppUrl)
      ? configuredAppUrl
      : `${proto}://${host}`;

  const batLines = [
    "@echo off",
    "setlocal",
    "title Omnichat PC Companion - One-Click Installer",
    "echo ========================================================",
    "echo   Omnichat PC Companion (One-Click Auto Setup)",
    `echo   Server: ${serverUrl}`,
    "echo ========================================================",
    "echo.",
    "where node >nul 2>nul",
    "if errorlevel 1 (",
    "  echo [ERROR] Node.js not found on this PC!",
    "  echo Opening https://nodejs.org so you can install Node.js LTS...",
    "  start https://nodejs.org",
    "  pause",
    "  exit /b 1",
    ")",
    'set "APP_DIR=%USERPROFILE%\\OmnichatCompanion"',
    'if not exist "%APP_DIR%" mkdir "%APP_DIR%"',
    'if not exist "%APP_DIR%\\lib" mkdir "%APP_DIR%\\lib"',
    'echo Downloading latest modular companion from Omnichat...',
    `powershell -NoProfile -Command "$ErrorActionPreference='Stop'; [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12; $base='${serverUrl}/downloads'; Invoke-WebRequest -Uri ($base+'/companion.mjs') -OutFile '%APP_DIR%\\companion.mjs' -UseBasicParsing; foreach ($f in @('config-pairing.mjs','screen-capture.mjs','windows-controls.mjs','vision-loop.mjs','desktop-overlay.mjs','overlay.ps1','icon.png','app-icon.ico')) { Invoke-WebRequest -Uri ($base+'/lib/'+$f) -OutFile ('%APP_DIR%\\lib\\'+$f) -UseBasicParsing }"`,
    "if errorlevel 1 (",
    "  echo [ERROR] Could not download companion files. Check your internet connection.",
    "  pause",
    "  exit /b 1",
    ")",
    'if not exist "%APP_DIR%\\config.json" (',
    `  > "%APP_DIR%\\config.json" echo {"serverUrl":"${serverUrl}","desktopToken":"","jpegQuality":65,"heartbeatSeconds":30,"enableHotkey":true}`,
    ")",
    'set "SHORTCUT=%USERPROFILE%\\Desktop\\Omnichat PC Companion.bat"',
    '> "%SHORTCUT%" echo @echo off',
    '>> "%SHORTCUT%" echo title Omnichat PC Companion (Kill Switch: Ctrl+Alt+X)',
    '>> "%SHORTCUT%" echo cd /d "%APP_DIR%"',
    '>> "%SHORTCUT%" echo node companion.mjs',
    '>> "%SHORTCUT%" echo pause',
    "echo.",
    "echo [READY] Desktop shortcut created: Omnichat PC Companion.bat",
    "echo [STARTING] Opening browser for 1-click approval...",
    'cd /d "%APP_DIR%"',
    "node companion.mjs",
    "pause",
  ];

  const script = batLines.join("\r\n") + "\r\n";

  return new NextResponse(script, {
    status: 200,
    headers: {
      "Content-Type": "application/octet-stream",
      "Content-Disposition": 'attachment; filename="Omnichat-PC-Setup.bat"',
      "Cache-Control": "no-store",
    },
  });
}
