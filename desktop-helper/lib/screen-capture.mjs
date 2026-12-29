import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { exec, execFile } from "node:child_process";

/**
 * Locates FFmpeg binary on PATH or inside standard WinGet Gyan.FFmpeg install path.
 * Native FFmpeg `gdigrab` captures 720p JPEG cleanly without triggering PowerShell AMSI blocks.
 */
export function findFfmpegBinary() {
  const candidates = [];
  if (process.env.FFMPEG_PATH) candidates.push(process.env.FFMPEG_PATH);
  candidates.push("ffmpeg");

  if (process.platform === "win32") {
    const localAppData = process.env.LOCALAPPDATA || "";
    const wingetPkgDir = path.join(localAppData, "Microsoft", "WinGet", "Packages");
    if (fs.existsSync(wingetPkgDir)) {
      try {
        for (const entry of fs.readdirSync(wingetPkgDir)) {
          if (!/^Gyan\.FFmpeg/i.test(entry)) continue;
          const pkgRoot = path.join(wingetPkgDir, entry);
          for (const sub of fs.readdirSync(pkgRoot)) {
            const bin = path.join(pkgRoot, sub, "bin", "ffmpeg.exe");
            if (fs.existsSync(bin)) candidates.push(bin);
          }
        }
      } catch {
        // Ignore directory read errors
      }
    }
  }

  for (const bin of candidates) {
    if (bin === "ffmpeg" || fs.existsSync(bin)) return bin;
  }
  return null;
}

function captureViaFfmpeg(ffmpegBin, cfg) {
  return new Promise((resolve, reject) => {
    const tmpFile = path.join(os.tmpdir(), `omnichat-shot-${Date.now()}-${Math.random().toString(36).slice(2, 6)}.jpg`);
    const qScale = Math.max(3, Math.min(20, Math.round(31 - (cfg.jpegQuality / 100) * 26)));
    const args = [
      "-hide_banner",
      "-loglevel",
      "error",
      "-y",
      "-f",
      "gdigrab",
      "-framerate",
      "1",
      "-i",
      "desktop",
      "-frames:v",
      "1",
      "-vf",
      `scale='min(${cfg.maxWidth},iw)':'min(${cfg.maxHeight},ih)':force_original_aspect_ratio=decrease`,
      "-q:v",
      String(qScale),
      tmpFile,
    ];

    execFile(ffmpegBin, args, { timeout: 12000 }, (err, _stdout, stderr) => {
      try {
        if (err) return reject(new Error(stderr || err.message || "FFmpeg capture failed"));
        if (!fs.existsSync(tmpFile)) return reject(new Error("FFmpeg did not output a JPEG file"));
        const buf = fs.readFileSync(tmpFile);
        if (buf.length < 256) return reject(new Error("FFmpeg captured an empty image"));
        resolve(`data:image/jpeg;base64,${buf.toString("base64")}`);
      } catch (readErr) {
        reject(readErr);
      } finally {
        try {
          if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
        } catch {
          // Ignore temp cleanup failure
        }
      }
    });
  });
}

function captureViaPowerShell(cfg) {
  return new Promise((resolve, reject) => {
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

/**
 * Captures the Windows screen as compressed 720p JPEG:
 *   1. Native FFmpeg `gdigrab` (fast, clean, never blocked by PowerShell AMSI)
 *   2. PowerShell `CopyFromScreen` fallback (only if FFmpeg is missing)
 */
export async function capture720pJpegDataUrl(cfg) {
  if (process.platform !== "win32") {
    throw new Error("Built-in screen capture currently supports Windows.");
  }

  const ffmpegBin = findFfmpegBinary();
  if (ffmpegBin) {
    try {
      return await captureViaFfmpeg(ffmpegBin, cfg);
    } catch (ffErr) {
      console.warn("[CAPTURE WARN] FFmpeg gdigrab ব্যর্থ:", ffErr.message);
      try {
        return await captureViaPowerShell(cfg);
      } catch (psErr) {
        throw new Error(
          `Screen capture failed. FFmpeg: ${ffErr.message}. PowerShell fallback: ${psErr.message}. Tip: install FFmpeg via 'winget install Gyan.FFmpeg' or use a native Tauri/Node capture plugin.`
        );
      }
    }
  }

  try {
    return await captureViaPowerShell(cfg);
  } catch (psErr) {
    throw new Error(
      `PowerShell capture blocked/failed (${psErr.message}). Install FFmpeg via 'winget install Gyan.FFmpeg' for safe Defender-friendly 720p JPEG capture.`
    );
  }
}
