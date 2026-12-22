"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";

export interface DeviceInfo {
  id: string;
  deviceName: string;
  deviceType: "computer" | "android";
  status: "online" | "offline" | "busy";
  isOnline: boolean;
  batteryLevel: number | null;
  networkType: string | null;
  simInfo: string | null;
  lastHeartbeatAt: string | null;
  deviceToken?: string | null;
}

interface Props {
  devices: DeviceInfo[];
}

export default function DeviceStatusBar({ devices }: Props) {
  const [showPairModal, setShowPairModal] = useState(false);
  const [deviceNameInput, setDeviceNameInput] = useState("");
  const [simInfoInput, setSimInfoInput] = useState("");
  const [createdToken, setCreatedToken] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [serverOrigin, setServerOrigin] = useState<string>("");
  const [lanUrl, setLanUrl] = useState<string>("http://localhost:3000");
  const [selectedUrlType, setSelectedUrlType] = useState<"lan" | "origin">("origin");
  const router = useRouter();

  const handleDeleteDevice = async (deviceId: string, name: string) => {
    if (!confirm(`আপনি কি "${name}" ফোনটি তালিকা থেকে মুছে ফেলতে চান?`)) return;
    setDeletingId(deviceId);
    try {
      const res = await fetch(`/api/voice/devices?deviceId=${deviceId}`, {
        method: "DELETE",
      });
      if (res.ok) {
        router.refresh();
      } else {
        alert("ডিভাইস ডিলিট করতে ব্যর্থ হয়েছে।");
      }
    } catch {
      alert("নেটওয়ার্ক সমস্যা। আবার চেষ্টা করুন।");
    } finally {
      setDeletingId(null);
    }
  };

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const origin = window.location.origin;
      setServerOrigin(origin);
      if (origin.includes("localhost") || origin.includes("127.0.0.1")) {
        setLanUrl(origin);
        setSelectedUrlType("lan");
      } else {
        setLanUrl(origin);
        setSelectedUrlType("origin");
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  const handleRegisterDevice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deviceNameInput.trim()) return;

    setIsSubmitting(true);
    try {
      const res = await fetch("/api/voice/devices", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          deviceName: deviceNameInput.trim(),
          deviceType: "android",
          simInfo: simInfoInput.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (res.ok && data.device?.deviceToken) {
        setCreatedToken(data.device.deviceToken);
        router.refresh();
      }
    } catch {
      alert("Failed to register device");
    } finally {
      setIsSubmitting(false);
    }
  };

  const copyToClipboard = (text: string, id: string) => {
    navigator.clipboard.writeText(text);
    setCopied(id);
    setTimeout(() => setCopied(null), 2000);
  };

  const androidDevices = devices.filter((d) => d.deviceType === "android");

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100 flex items-center gap-2">
          <span>Calling Devices & Availability</span>
        </h3>
        <div className="flex items-center gap-2">
          <a
            href="/downloads/omnichat-gateway.apk"
            download="omnichat-gateway.apk"
            className="text-xs bg-emerald-600 hover:bg-emerald-700 text-white font-medium px-3 py-1.5 rounded-lg transition-colors cursor-pointer flex items-center gap-1.5 shadow-xs"
            title="Download Android Gateway Companion APK"
          >
            <span>📥</span>
            <span>Download APK</span>
          </a>
          <button
            onClick={() => {
              setCreatedToken(null);
              setShowPairModal(true);
            }}
            className="text-xs bg-neutral-900 hover:bg-neutral-800 dark:bg-neutral-100 dark:hover:bg-neutral-200 text-white dark:text-neutral-900 font-medium px-3 py-1.5 rounded-lg transition-colors cursor-pointer"
          >
            + Pair Android Phone
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {/* Computer Calling Node */}
        <div className="p-4 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 shadow-xs">
          <div className="flex items-start justify-between">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-blue-50 dark:bg-blue-950/60 flex items-center justify-center text-blue-600 dark:text-blue-400 text-sm">
                💻
              </div>
              <div>
                <h4 className="text-sm font-medium text-neutral-900 dark:text-neutral-100">Computer / Web Calling</h4>
                <p className="text-[11px] text-neutral-500 dark:text-neutral-400">Browser Audio & Server Telephony</p>
              </div>
            </div>
            <span className="flex items-center gap-1.5 text-xs font-medium px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
              Online
            </span>
          </div>
          <div className="mt-3 pt-3 border-t border-neutral-100 dark:border-neutral-800 text-xs text-neutral-500 dark:text-neutral-400 flex items-center justify-between">
            <span>Role: Mode 1 & Hybrid Node</span>
            <span className="text-[11px] text-emerald-600 dark:text-emerald-400">Ready for Live AI calls</span>
          </div>
        </div>

        {/* Android Devices Section */}
        {androidDevices.length === 0 ? (
          <div className="p-4 rounded-xl border border-dashed border-neutral-300 dark:border-neutral-700 bg-neutral-50/50 dark:bg-neutral-900/30 flex flex-col items-center justify-center text-center">
            <p className="text-xs text-neutral-600 dark:text-neutral-400 mb-1">No Android devices connected yet</p>
            <p className="text-[11px] text-neutral-400 dark:text-neutral-500 max-w-xs mb-2">
              Pair an Android phone to enable standalone SIM calls when your computer is OFF.
            </p>
            <button
              onClick={() => {
                setCreatedToken(null);
                setShowPairModal(true);
              }}
              className="text-xs text-blue-600 dark:text-blue-400 font-medium underline"
            >
              Connect your first Android phone
            </button>
          </div>
        ) : (
          androidDevices.map((d) => (
            <div
              key={d.id}
              className="p-4 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 shadow-xs"
            >
              <div className="flex items-start justify-between">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 flex items-center justify-center text-emerald-600 dark:text-emerald-400 text-sm">
                    📱
                  </div>
                  <div>
                    <h4 className="text-sm font-medium text-neutral-900 dark:text-neutral-100">{d.deviceName}</h4>
                    <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                      {d.simInfo || "SIM Network Gateway"}
                    </p>
                  </div>
                </div>

                <span
                  className={`flex items-center gap-1.5 text-xs font-medium px-2.5 py-1 rounded-full ${
                    d.isOnline
                      ? d.status === "busy"
                        ? "bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300"
                        : "bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300"
                      : "bg-neutral-100 text-neutral-600 dark:bg-neutral-800 dark:text-neutral-400"
                  }`}
                >
                  <span
                    className={`w-2 h-2 rounded-full ${
                      d.isOnline
                        ? d.status === "busy"
                          ? "bg-amber-500"
                          : "bg-emerald-500"
                        : "bg-neutral-400"
                    }`}
                  ></span>
                  {d.isOnline ? (d.status === "busy" ? "On Call" : "Online") : "Offline"}
                </span>
              </div>

              <div className="mt-3 pt-3 border-t border-neutral-100 dark:border-neutral-800 flex items-center justify-between text-xs text-neutral-500 dark:text-neutral-400">
                <div className="flex items-center gap-3">
                  {d.batteryLevel !== null && (
                    <span className="flex items-center gap-1">
                      🔋 {d.batteryLevel}%
                    </span>
                  )}
                  {d.networkType && (
                    <span className="uppercase text-[10px] px-1.5 py-0.5 rounded bg-neutral-100 dark:bg-neutral-800">
                      {d.networkType}
                    </span>
                  )}
                </div>
                <span className="text-[11px]">
                  {d.lastHeartbeatAt
                    ? `Ping: ${new Date(d.lastHeartbeatAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`
                    : "No ping"}
                </span>
              </div>

              {/* Action Buttons: Copy Token & Delete Phone */}
              <div className="mt-3 pt-2.5 border-t border-neutral-100 dark:border-neutral-800/60 flex items-center justify-between gap-2">
                {d.deviceToken ? (
                  <button
                    type="button"
                    onClick={() => copyToClipboard(d.deviceToken!, d.id)}
                    className="flex-1 py-1.5 px-2.5 rounded-lg text-[11px] font-medium bg-neutral-100 hover:bg-neutral-200 dark:bg-neutral-800 dark:hover:bg-neutral-700 text-neutral-800 dark:text-neutral-200 flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                    title="এই ফোনের Device Token কপি করুন"
                  >
                    <span>{copied === d.id ? "✓ Copied" : "📋 Copy Token"}</span>
                  </button>
                ) : (
                  <span className="text-[10px] text-neutral-400">Token unavailable</span>
                )}

                <button
                  type="button"
                  disabled={deletingId === d.id}
                  onClick={() => handleDeleteDevice(d.id, d.deviceName)}
                  className="py-1.5 px-2.5 rounded-lg text-[11px] font-medium bg-red-50 hover:bg-red-100 dark:bg-red-950/40 dark:hover:bg-red-950/70 text-red-600 dark:text-red-400 flex items-center gap-1 transition-colors cursor-pointer disabled:opacity-50"
                  title="এই ফোনটি ড্যাশবোর্ড থেকে মুছে ফেলুন"
                >
                  <span>🗑️</span>
                  <span>{deletingId === d.id ? "মুছছি..." : "Delete Phone"}</span>
                </button>
              </div>
            </div>
          ))
        )}
      </div>

      {/* Pair Modal */}
      {showPairModal && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 max-w-md w-full space-y-4 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-neutral-900 dark:text-neutral-100">
                Pair Android Device
              </h3>
              <button
                onClick={() => setShowPairModal(false)}
                className="text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-200"
              >
                ✕
              </button>
            </div>

            {!createdToken ? (
              <form onSubmit={handleRegisterDevice} className="space-y-3">
                <p className="text-xs text-neutral-500 dark:text-neutral-400">
                  Register your Android phone to execute scheduled cellular calls automatically, even when your computer is turned off.
                </p>
                <div>
                  <label className="text-xs font-medium text-neutral-700 dark:text-neutral-300">Device Name</label>
                  <input
                    required
                    placeholder="e.g. Galaxy S24 Ultra (SIM 1)"
                    value={deviceNameInput}
                    onChange={(e) => setDeviceNameInput(e.target.value)}
                    className="w-full mt-1 rounded-lg border border-neutral-300 dark:border-neutral-700 px-3 py-2 text-sm bg-white dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100"
                  />
                </div>
                <div>
                  <label className="text-xs font-medium text-neutral-700 dark:text-neutral-300">Carrier / SIM Info (Optional)</label>
                  <input
                    placeholder="e.g. Grameenphone 4G"
                    value={simInfoInput}
                    onChange={(e) => setSimInfoInput(e.target.value)}
                    className="w-full mt-1 rounded-lg border border-neutral-300 dark:border-neutral-700 px-3 py-2 text-sm bg-white dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100"
                  />
                </div>
                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setShowPairModal(false)}
                    className="px-3 py-2 rounded-lg text-xs font-medium text-neutral-600 dark:text-neutral-400 hover:bg-neutral-100 dark:hover:bg-neutral-800"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmitting}
                    className="px-4 py-2 rounded-lg text-xs font-medium bg-neutral-900 text-white dark:bg-neutral-100 dark:text-neutral-900"
                  >
                    {isSubmitting ? "Generating..." : "Generate Pairing Token"}
                  </button>
                </div>
              </form>
            ) : (
              <div className="space-y-4">
                <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300 text-xs">
                  ✅ ডিভাইস সফলভাবে তৈরি হয়েছে! নিচের তথ্যগুলো আপনার ফোনে ওপেন করে কানেক্ট করুন:
                </div>

                {/* Server URL */}
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-[11px] font-semibold text-neutral-600 dark:text-neutral-400">
                      ১. Server URL (ফোনের অ্যাপের Server URL ঘরে পেস্ট করুন)
                    </label>
                    <div className="flex items-center gap-1 text-[10px]">
                      <button
                        type="button"
                        onClick={() => setSelectedUrlType("lan")}
                        className={`px-2 py-0.5 rounded cursor-pointer ${selectedUrlType === "lan" ? "bg-blue-600 text-white font-bold" : "bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400"}`}
                      >
                        Wi-Fi IP
                      </button>
                      <button
                        type="button"
                        onClick={() => setSelectedUrlType("origin")}
                        className={`px-2 py-0.5 rounded cursor-pointer ${selectedUrlType === "origin" ? "bg-blue-600 text-white font-bold" : "bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400"}`}
                      >
                        Web Origin
                      </button>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      readOnly
                      value={selectedUrlType === "lan" ? lanUrl : serverOrigin}
                      className="flex-1 font-mono text-xs p-2.5 rounded-lg border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100 font-semibold"
                    />
                    <button
                      type="button"
                      onClick={() => copyToClipboard(selectedUrlType === "lan" ? lanUrl : serverOrigin, "url")}
                      className="px-3 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-medium cursor-pointer transition-colors"
                    >
                      {copied === "url" ? "Copied ✓" : "Copy URL"}
                    </button>
                  </div>
                  <p className="text-[10px] text-emerald-600 dark:text-emerald-400 mt-1.5 flex items-center gap-1">
                    <span>💡</span>
                    <span>ফোন ও পিসি একই Wi-Fi-এ থাকলে <strong>Wi-Fi IP ({lanUrl})</strong> কপি করে ফোনে পেস্ট করুন।</span>
                  </p>
                </div>

                {/* Device Token */}
                <div>
                  <label className="text-[11px] font-semibold text-neutral-600 dark:text-neutral-400 block mb-1">
                    ২. Device Token (অ্যাপের Token ঘরে পেস্ট করুন)
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      readOnly
                      value={createdToken}
                      className="flex-1 font-mono text-xs p-2.5 rounded-lg border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100"
                    />
                    <button
                      type="button"
                      onClick={() => copyToClipboard(createdToken ?? "", "token")}
                      className="px-3.5 py-2.5 bg-neutral-900 dark:bg-neutral-100 text-white dark:text-neutral-900 rounded-lg text-xs font-medium cursor-pointer"
                    >
                      {copied === "token" ? "Copied ✓" : "Copy Token"}
                    </button>
                  </div>
                </div>

                {/* Download APK & Permissions Guide */}
                <div className="p-3.5 rounded-xl border border-blue-100 dark:border-blue-900/50 bg-blue-50/60 dark:bg-blue-950/30 text-xs space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-blue-900 dark:text-blue-300">📱 ফোনে ৩টি পারমিশন Allow করুন:</span>
                    <a
                      href="/downloads/omnichat-gateway.apk"
                      download="omnichat-gateway.apk"
                      className="inline-flex items-center gap-1 text-[11px] bg-emerald-600 hover:bg-emerald-700 text-white font-medium px-2.5 py-1 rounded-md transition-colors"
                    >
                      <span>📥</span> Download APK (9.2 MB)
                    </a>
                  </div>
                  <ul className="text-[11px] text-blue-800 dark:text-blue-300/90 space-y-1 list-disc list-inside">
                    <li><strong>Microphone (অডিও):</strong> গ্রাহকের কথা শোনার জন্য।</li>
                    <li><strong>Phone Calls (সিম কল):</strong> সিমে কল লাগানো ও রিসিভ করার জন্য।</li>
                    <li><strong>Ignore Battery Optimization:</strong> ফোন লক থাকলেও কল যাতে সচল থাকে।</li>
                  </ul>
                  <p className="text-[10px] text-neutral-500 dark:text-neutral-400 pt-1 border-t border-blue-100 dark:border-blue-900/40">
                    💡 কোনো অ্যাপ ছাড়া চালাতে চাইলে ফোনের ক্রোম ব্রাউজারে সরাসরি <strong>/voice</strong> পেইজে এসে লাইভ কল করতে পারেন।
                  </p>
                </div>

                <div className="flex justify-end pt-1">
                  <button
                    onClick={() => setShowPairModal(false)}
                    className="px-4 py-2 rounded-lg text-xs font-medium bg-neutral-900 text-white dark:bg-neutral-100 dark:text-neutral-900 cursor-pointer"
                  >
                    Done
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
