/**
 * Safe Web → Native Android Hybrid Bridge helper (`window.OmnichatNative`).
 * No-ops gracefully in regular desktop/mobile browsers and PWAs.
 */

export interface NativeAppInfo {
  platform: string;
  version: string;
  gatewayRunning: boolean;
  deviceTokenConfigured: boolean;
}

interface OmnichatNativeInterface {
  getAppInfo?: () => string;
  startGateway?: (serverUrl: string, deviceToken: string) => void;
  stopGateway?: () => void;
  triggerKillSwitch?: () => void;
  vibrate?: (durationMs: number) => void;
  openExternal?: (url: string) => void;
}

function getBridge(): OmnichatNativeInterface | null {
  if (typeof window === "undefined") return null;
  const win = window as unknown as { OmnichatNative?: OmnichatNativeInterface };
  return win.OmnichatNative ?? null;
}

export function isAndroidHybridApp(): boolean {
  return Boolean(getBridge());
}

export function getNativeAppInfo(): NativeAppInfo | null {
  const bridge = getBridge();
  if (!bridge?.getAppInfo) return null;
  try {
    return JSON.parse(bridge.getAppInfo()) as NativeAppInfo;
  } catch {
    return null;
  }
}

export function triggerNativeKillSwitch(): void {
  getBridge()?.triggerKillSwitch?.();
}

export function triggerNativeVibrate(durationMs = 120): void {
  getBridge()?.vibrate?.(durationMs);
}

export function openNativeExternalUrl(url: string): boolean {
  const bridge = getBridge();
  if (!bridge?.openExternal) return false;
  bridge.openExternal(url);
  return true;
}
