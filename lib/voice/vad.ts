/**
 * lib/voice/vad.ts
 *
 * Client-side real-time RMS Energy Voice Activity Detection (VAD) for
 * instant barge-in / interruption handling (<150ms reaction).
 * Zero external WASM CDN dependency — runs natively via Web Audio API.
 */

export interface VadCallbacks {
  onSpeechStart?: (energy: number) => void;
  onSpeechEnd?: (durationMs: number) => void;
  onEnergy?: (rms: number) => void;
}

export interface VadOptions {
  /** RMS amplitude threshold (0.01 - 0.2). Default 0.045 filters quiet fan noise. */
  threshold?: number;
  /** Consecutive active frames (~16ms each) needed to trigger speech start. */
  startFrames?: number;
  /** Silence duration (ms) before triggering speech end. */
  silenceMs?: number;
}

export class EnergyVadDetector {
  private ctx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private rafId: number | null = null;
  private speaking = false;
  private activeFrameCount = 0;
  private speechStartedAt = 0;
  private lastVoiceAt = 0;
  private readonly threshold: number;
  private readonly startFrames: number;
  private readonly silenceMs: number;
  private readonly callbacks: VadCallbacks;

  constructor(callbacks: VadCallbacks, options: VadOptions = {}) {
    this.callbacks = callbacks;
    this.threshold = options.threshold ?? 0.045;
    this.startFrames = options.startFrames ?? 4;
    this.silenceMs = options.silenceMs ?? 700;
  }

  start(stream: MediaStream) {
    this.stop();
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    this.ctx = new AudioCtx();
    this.analyser = this.ctx.createAnalyser();
    this.analyser.fftSize = 512;
    this.source = this.ctx.createMediaStreamSource(stream);
    this.source.connect(this.analyser);

    const data = new Float32Array(this.analyser.fftSize);
    const loop = () => {
      if (!this.analyser) return;
      this.analyser.getFloatTimeDomainData(data);
      let sum = 0;
      for (let i = 0; i < data.length; i++) sum += data[i] * data[i];
      const rms = Math.sqrt(sum / data.length);
      this.callbacks.onEnergy?.(rms);

      const now = performance.now();
      if (rms >= this.threshold) {
        this.lastVoiceAt = now;
        this.activeFrameCount++;
        if (!this.speaking && this.activeFrameCount >= this.startFrames) {
          this.speaking = true;
          this.speechStartedAt = now;
          this.callbacks.onSpeechStart?.(rms);
        }
      } else {
        this.activeFrameCount = 0;
        if (this.speaking && now - this.lastVoiceAt >= this.silenceMs) {
          this.speaking = false;
          this.callbacks.onSpeechEnd?.(Math.max(0, now - this.speechStartedAt));
        }
      }

      this.rafId = window.requestAnimationFrame(loop);
    };
    this.rafId = window.requestAnimationFrame(loop);
  }

  stop() {
    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.source?.disconnect();
    this.source = null;
    this.analyser = null;
    if (this.ctx) {
      void this.ctx.close().catch(() => {});
      this.ctx = null;
    }
    this.speaking = false;
    this.activeFrameCount = 0;
  }
}
