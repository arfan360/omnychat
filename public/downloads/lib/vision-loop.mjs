import { capture720pJpegDataUrl } from "./screen-capture.mjs";
import {
  clickAt,
  getPrimaryScreenSize,
  pressSafeKey,
  scrollMouse,
  typeTextSafely,
} from "./windows-controls.mjs";

/**
 * Lightweight Autonomous Vision -> Mouse/Keyboard Action Loop (max 5 steps).
 * Checks `state.killSwitchActive` (Ctrl+Alt+X) BEFORE every single step and
 * streams live step summaries + screenshots back to the web/mobile dashboard.
 */
export async function runVisionActionLoop({ goal, cfg, state, apiHeaders, onProgress }) {
  const maxSteps = 5;
  const history = [];
  const screen = await getPrimaryScreenSize();

  for (let stepIdx = 0; stepIdx < maxSteps; stepIdx++) {
    if (state.killSwitchActive) {
      return `Stopped by Kill Switch after ${stepIdx} step(s).`;
    }
    const jpeg = await capture720pJpegDataUrl(cfg);
    if (state.killSwitchActive) {
      return `Stopped by Kill Switch after ${stepIdx} step(s).`;
    }
    const scale = Math.min(1.0, Math.min(cfg.maxWidth / screen.width, cfg.maxHeight / screen.height));
    const imgW = Math.max(1, Math.round(screen.width * scale));
    const imgH = Math.max(1, Math.round(screen.height * scale));

    const res = await fetch(`${cfg.serverUrl}/api/assistant/desktop/vision-act`, {
      method: "POST",
      headers: apiHeaders(),
      body: JSON.stringify({
        goal,
        screenshotDataUrl: jpeg,
        imageWidth: imgW,
        imageHeight: imgH,
        stepIndex: stepIdx,
        history,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok || !data.step) {
      throw new Error(data.message || data.error || `VISION_API_${res.status}`);
    }

    const act = data.step;
    if (state.killSwitchActive) return `Stopped by Kill Switch before step ${stepIdx + 1}.`;
    if (act.action === "done") {
      await onProgress?.(`Step ${stepIdx + 1}/${maxSteps} DONE: ${act.reason || "Goal achieved"}`, jpeg);
      return `Vision loop finished at step ${stepIdx + 1}: ${act.reason || "Done"}`;
    }
    if (act.action === "abort") {
      await onProgress?.(`Step ${stepIdx + 1}/${maxSteps} PAUSED: ${act.reason || "Safety stop"}`, jpeg);
      return `Vision loop aborted safely at step ${stepIdx + 1}: ${act.reason || "Unsafe/blocked"}`;
    }

    const sx = typeof act.x === "number" ? Math.round((act.x / imgW) * screen.width) : 0;
    const sy = typeof act.y === "number" ? Math.round((act.y / imgH) * screen.height) : 0;

    if (act.action === "click") {
      await clickAt(state, sx, sy, "left", false);
      history.push(`click(${sx},${sy}): ${act.reason}`);
    } else if (act.action === "double_click") {
      await clickAt(state, sx, sy, "left", true);
      history.push(`double_click(${sx},${sy}): ${act.reason}`);
    } else if (act.action === "right_click") {
      await clickAt(state, sx, sy, "right", false);
      history.push(`right_click(${sx},${sy}): ${act.reason}`);
    } else if (act.action === "type") {
      await typeTextSafely(state, act.text || "");
      history.push(`type("${String(act.text || "").slice(0, 40)}"): ${act.reason}`);
    } else if (act.action === "key") {
      const pressed = await pressSafeKey(state, act.key || "");
      history.push(`key(${pressed}): ${act.reason}`);
    } else if (act.action === "scroll") {
      await scrollMouse(state, act.direction || "down", act.amount || 480);
      history.push(`scroll(${act.direction || "down"}): ${act.reason}`);
    }

    const latestNote = history[history.length - 1];
    console.log(`[VISION STEP ${stepIdx + 1}] ${latestNote}`);
    await onProgress?.(`Step ${stepIdx + 1}/${maxSteps}: ${latestNote}`, jpeg);
    await new Promise((r) => setTimeout(r, 650));
  }

  return `Vision loop reached max ${maxSteps} steps: ${history.join(" -> ")}`;
}
