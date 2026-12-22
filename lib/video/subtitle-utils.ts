/**
 * lib/video/subtitle-utils.ts
 *
 * Pure TS helpers (works in both Browser/Mobile & Node.js server)
 * for parsing plain Bangla/English lines or SRT/VTT timestamps and exporting valid UTF-8 .srt files.
 */

export interface SubtitleCue {
  index: number;
  startSec: number;
  endSec: number;
  text: string;
}

export function formatSrtTime(sec: number): string {
  const safe = Math.max(0, Number.isFinite(sec) ? sec : 0);
  const totalMs = Math.round(safe * 1000);
  const h = Math.floor(totalMs / 3_600_000);
  const m = Math.floor((totalMs % 3_600_000) / 60_000);
  const s = Math.floor((totalMs % 60_000) / 1000);
  const ms = totalMs % 1000;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")},${String(ms).padStart(3, "0")}`;
}

export function formatShortTime(sec: number): string {
  const safe = Math.max(0, Math.round(Number.isFinite(sec) ? sec : 0));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  if (h > 0) return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export function parseTimeToSeconds(raw: string | undefined, fallback = 0): number {
  if (!raw) return fallback;
  const trimmed = raw.trim().replace(",", ".");
  if (!trimmed) return fallback;
  if (/^\d+(\.\d+)?$/.test(trimmed)) return Math.max(0, Number(trimmed));
  const parts = trimmed.split(":").map((p) => Number(p));
  if (parts.some((n) => Number.isNaN(n) || n < 0)) return fallback;
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return fallback;
}

const SRT_RANGE_RE = /(\d{1,2}:\d{2}:\d{2}[,.]\d{1,3})\s*-->\s*(\d{1,2}:\d{2}:\d{2}[,.]\d{1,3})/;

/**
 * Parses either:
 *  - valid SRT/VTT blocks with `00:00:01,000 --> 00:00:04,000`, OR
 *  - plain multi-line Bangla/English text (auto-timed evenly across `totalDurationSec`).
 */
export function buildSubtitleCues(rawText: string, totalDurationSec: number): SubtitleCue[] {
  const text = rawText.trim();
  if (!text) return [];

  const duration = Math.max(2, Number.isFinite(totalDurationSec) && totalDurationSec > 0 ? totalDurationSec : 15);

  if (SRT_RANGE_RE.test(text)) {
    const blocks = text.replace(/\r\n/g, "\n").split(/\n\s*\n/);
    const cues: SubtitleCue[] = [];
    for (const block of blocks) {
      const lines = block.split("\n").map((l) => l.trim()).filter(Boolean);
      const timeIdx = lines.findIndex((l) => SRT_RANGE_RE.test(l));
      if (timeIdx === -1) continue;
      const m = lines[timeIdx].match(SRT_RANGE_RE);
      if (!m) continue;
      const startSec = parseTimeToSeconds(m[1], 0);
      const endSec = parseTimeToSeconds(m[2], startSec + 2);
      const body = lines.slice(timeIdx + 1).join("\n").trim();
      if (!body) continue;
      cues.push({
        index: cues.length + 1,
        startSec,
        endSec: Math.max(startSec + 0.4, endSec),
        text: body,
      });
    }
    if (cues.length > 0) return cues;
  }

  // Plain text lines -> evenly split across trimmed duration
  const lines = text
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length === 0) return [];
  const step = duration / lines.length;
  return lines.map((line, i) => ({
    index: i + 1,
    startSec: Number((i * step).toFixed(2)),
    endSec: Number(((i + 1) * step).toFixed(2)),
    text: line,
  }));
}

export function cuesToSrt(cues: SubtitleCue[]): string {
  return cues
    .map(
      (c, i) =>
        `${i + 1}\n${formatSrtTime(c.startSec)} --> ${formatSrtTime(c.endSec)}\n${c.text.trim()}\n`
    )
    .join("\n");
}
