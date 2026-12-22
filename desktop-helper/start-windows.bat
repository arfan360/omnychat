@echo off
title Omnichat Desktop Helper Agent
cd /d "%~dp0"

where node >nul 2>nul
if %errorlevel% neq 0 (
  echo [ERROR] Node.js ইনস্টল করা নেই। দয়া করে https://nodejs.org থেকে Node.js ইনস্টল করুন।
  pause
  exit /b 1
)

if not exist "config.json" (
  echo [SETUP] config.json পাওয়া যায়নি। config.example.json থেকে কপি করা হচ্ছে...
  copy "config.example.json" "config.json" >nul
  echo config.json এডিট করে desktopToken ও watchFolders বসিয়ে আবার চালু করুন।
  notepad "config.json"
  exit /b 0
)

node watcher.mjs
pause
