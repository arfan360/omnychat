"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { DeviceInfo } from "./DeviceStatusBar";

interface AgentOption {
  id: string;
  name: string;
}

interface Props {
  devices: DeviceInfo[];
  agents: AgentOption[];
}

export interface CustomerScheduleRow {
  id: string;
  customerName: string;
  phoneNumber: string;
  date: string;
  time: string;
}

export default function ScheduleCallForm({ devices, agents }: Props) {
  const router = useRouter();

  // Mode: "builder" (multi-row with + Add Customer button) vs "paste" (raw bulk paste)
  const [formMode, setFormMode] = useState<"builder" | "paste">("builder");

  // Dynamic list of customers — each with their own Name, Phone, Date, and Time!
  const [customers, setCustomers] = useState<CustomerScheduleRow[]>([
    {
      id: "cust-1",
      customerName: "",
      phoneNumber: "",
      date: new Date().toISOString().slice(0, 10),
      time: (() => {
        const d = new Date();
        d.setMinutes(d.getMinutes() + 10);
        return d.toTimeString().slice(0, 5);
      })(),
    },
  ]);

  // Bulk paste state
  const [bulkPasteText, setBulkPasteText] = useState("");
  const [bulkIntervalMinutes, setBulkIntervalMinutes] = useState(2);
  const [bulkBaseDate, setBulkBaseDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [bulkBaseTime, setBulkBaseTime] = useState(() => {
    const d = new Date();
    d.setMinutes(d.getMinutes() + 10);
    return d.toTimeString().slice(0, 5);
  });

  // Common Call Settings
  const [repeatInterval, setRepeatInterval] = useState<"none" | "daily" | "weekly" | "custom">("none");
  const [callingMode, setCallingMode] = useState<"computer" | "android" | "both">("computer");
  const [assignedDeviceId, setAssignedDeviceId] = useState<string>("");
  const [fallbackPolicy, setFallbackPolicy] = useState<string>("none");
  const [agentId, setAgentId] = useState<string>(agents[0]?.id ?? "");
  const [customInstructions, setCustomInstructions] = useState("");
  const [maxDurationSeconds, setMaxDurationSeconds] = useState(300);
  const [bargeIn, setBargeIn] = useState(true);
  const [languageMode, setLanguageMode] = useState("auto");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const androidDevices = devices.filter((d) => d.deviceType === "android");

  // Add another customer row
  const addCustomerRow = () => {
    // Default time is set to 1 hour after the previous customer's time or tomorrow
    const prev = customers[customers.length - 1];
    let nextDate = prev ? prev.date : new Date().toISOString().slice(0, 10);
    let nextTime = "10:00";

    if (prev) {
      const [h, m] = prev.time.split(":").map(Number);
      const nextHour = (h + 1) % 24;
      if (nextHour === 0) {
        // Next day
        const d = new Date(prev.date);
        d.setDate(d.getDate() + 1);
        nextDate = d.toISOString().slice(0, 10);
        nextTime = "10:00";
      } else {
        nextTime = `${String(nextHour).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
      }
    }

    setCustomers((prev) => [
      ...prev,
      {
        id: `cust-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        customerName: "",
        phoneNumber: "",
        date: nextDate,
        time: nextTime,
      },
    ]);
  };

  // Remove customer row
  const removeCustomerRow = (id: string) => {
    if (customers.length <= 1) return;
    setCustomers((prev) => prev.filter((c) => c.id !== id));
  };

  // Update customer field
  const updateCustomerField = (id: string, field: keyof CustomerScheduleRow, value: string) => {
    setCustomers((prev) =>
      prev.map((c) => (c.id === id ? { ...c, [field]: value } : c))
    );
  };

  // Helper to parse bulk paste text
  const parseBulkRecipients = (text: string) => {
    const lines = text.split(/[\n,;]+/).map((l) => l.trim()).filter(Boolean);
    const result: Array<{ phoneNumber: string; customerName?: string }> = [];

    for (const line of lines) {
      if (line.includes("-") || line.includes(":")) {
        const parts = line.split(/[-:]+/).map((p) => p.trim());
        const num0 = parts[0].replace(/[^0-9+]/g, "");
        const num1 = parts[1]?.replace(/[^0-9+]/g, "");
        if (num0.length >= 8) {
          result.push({ phoneNumber: num0, customerName: parts[1] });
        } else if (num1 && num1.length >= 8) {
          result.push({ phoneNumber: num1, customerName: parts[0] });
        }
      } else {
        const num = line.replace(/[^0-9+]/g, "");
        if (num.length >= 8) {
          result.push({ phoneNumber: num });
        }
      }
    }
    return result;
  };

  const parsedBulkRecipients = parseBulkRecipients(bulkPasteText);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);
    setSuccessMessage(null);
    setErrorMessage(null);

    let payload: Record<string, unknown>;

    if (formMode === "builder") {
      // Validate all customer rows
      const validRecipients: Array<{
        phoneNumber: string;
        customerName?: string;
        scheduledAt: string;
      }> = [];

      for (let i = 0; i < customers.length; i++) {
        const c = customers[i];
        const trimmedPhone = c.phoneNumber.trim();
        if (!trimmedPhone) {
          setErrorMessage(`গ্রাহক নং ${i + 1} এর ফোন নম্বর খালি রয়েছে।`);
          setIsSubmitting(false);
          return;
        }
        const isoTime = new Date(`${c.date}T${c.time}:00`).toISOString();
        validRecipients.push({
          phoneNumber: trimmedPhone,
          customerName: c.customerName.trim() || undefined,
          scheduledAt: isoTime,
        });
      }

      payload = {
        bulkRecipients: validRecipients,
        scheduledAt: validRecipients[0]?.scheduledAt || new Date().toISOString(),
        repeatInterval,
        callingMode,
        assignedDeviceId: assignedDeviceId || null,
        fallbackPolicy,
        agentId: agentId || undefined,
        customInstructions: customInstructions.trim() || undefined,
        callSettings: {
          maxDurationSeconds,
          bargeIn,
          languageMode,
        },
      };
    } else {
      // Bulk paste mode
      if (parsedBulkRecipients.length === 0) {
        setErrorMessage("দয়া করে কমপক্ষে একটি বৈধ ফোন নম্বর লিখুন বা পেস্ট করুন।");
        setIsSubmitting(false);
        return;
      }
      const baseIso = new Date(`${bulkBaseDate}T${bulkBaseTime}:00`).toISOString();
      payload = {
        bulkRecipients: parsedBulkRecipients,
        intervalMinutes: bulkIntervalMinutes,
        scheduledAt: baseIso,
        repeatInterval,
        callingMode,
        assignedDeviceId: assignedDeviceId || null,
        fallbackPolicy,
        agentId: agentId || undefined,
        customInstructions: customInstructions.trim() || undefined,
        callSettings: {
          maxDurationSeconds,
          bargeIn,
          languageMode,
        },
      };
    }

    try {
      const res = await fetch("/api/voice/schedules", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const data = await res.json();
      if (res.ok) {
        const count = data.count || 1;
        setSuccessMessage(
          count > 1
            ? `✅ সফলভাবে ${count} জন গ্রাহকের কাছে তাদের নির্দিষ্ট সময়ে কল শিডিউল করা হয়েছে!`
            : `✅ সফলভাবে কল শিডিউল করা হয়েছে!`
        );

        // Reset form
        setCustomers([
          {
            id: `cust-${Date.now()}`,
            customerName: "",
            phoneNumber: "",
            date: new Date().toISOString().slice(0, 10),
            time: (() => {
              const d = new Date();
              d.setMinutes(d.getMinutes() + 10);
              return d.toTimeString().slice(0, 5);
            })(),
          },
        ]);
        setBulkPasteText("");
        setCustomInstructions("");
        router.refresh();
      } else {
        setErrorMessage(data.error ?? "Failed to schedule call");
      }
    } catch {
      setErrorMessage("Network error scheduling call");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-xl p-5 shadow-xs space-y-5">
      <div>
        <h3 className="text-base font-semibold text-neutral-900 dark:text-neutral-100">Schedule AI Call</h3>
        <p className="text-xs text-neutral-500 dark:text-neutral-400">
          Configure automated live AI outbound calling with your choice of calling device.
        </p>
      </div>

      {successMessage && (
        <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300 text-xs font-medium animate-in fade-in">
          {successMessage}
        </div>
      )}
      {errorMessage && (
        <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-red-800 dark:text-red-300 text-xs font-medium">
          {errorMessage}
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-5">
        {/* Mode Switcher: Builder vs Paste */}
        <div className="flex items-center gap-2 p-1 bg-neutral-100 dark:bg-neutral-800/80 rounded-xl w-fit">
          <button
            type="button"
            onClick={() => setFormMode("builder")}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer flex items-center gap-1.5 ${
              formMode === "builder"
                ? "bg-white dark:bg-neutral-900 text-neutral-900 dark:text-neutral-100 shadow-xs"
                : "text-neutral-500 hover:text-neutral-900 dark:hover:text-neutral-200"
            }`}
          >
            <span>📋</span>
            <span>গ্রাহক অনুযায়ী ভিন্ন সময় (+ Add Customer)</span>
          </button>
          <button
            type="button"
            onClick={() => setFormMode("paste")}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer flex items-center gap-1.5 ${
              formMode === "paste"
                ? "bg-blue-600 text-white shadow-xs"
                : "text-neutral-500 hover:text-neutral-900 dark:hover:text-neutral-200"
            }`}
          >
            <span>📝</span>
            <span>একসাথে বাল্ক পেস্ট (Bulk Paste)</span>
          </button>
        </div>

        {/* ─── MODE 1: DYNAMIC CUSTOMER BUILDER (WITH + ADD CUSTOMER BUTTON) ─── */}
        {formMode === "builder" ? (
          <div className="space-y-3.5">
            <div className="flex items-center justify-between">
              <label className="text-xs font-bold text-neutral-700 dark:text-neutral-300 uppercase tracking-wide">
                কল করার গ্রাহক তালিকা ({customers.length} জন গ্রাহক)
              </label>
              <span className="text-[11px] text-neutral-500">
                💡 প্রতিটি গ্রাহকের জন্য আলাদা তারিখ ও সময় নির্ধারণ করতে পারবেন
              </span>
            </div>

            {/* Customer List Rows */}
            <div className="space-y-3">
              {customers.map((c, index) => (
                <div
                  key={c.id}
                  className="p-3.5 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50/50 dark:bg-neutral-950/40 relative space-y-3 animate-in fade-in duration-150"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-blue-700 dark:text-blue-400 flex items-center gap-1.5">
                      <span className="w-5 h-5 rounded-full bg-blue-100 dark:bg-blue-900/50 text-blue-800 dark:text-blue-300 flex items-center justify-center text-[11px]">
                        {index + 1}
                      </span>
                      <span>গ্রাহক #{index + 1}</span>
                    </span>

                    {customers.length > 1 && (
                      <button
                        type="button"
                        onClick={() => removeCustomerRow(c.id)}
                        className="text-xs text-red-500 hover:text-red-700 dark:hover:text-red-400 cursor-pointer flex items-center gap-1 px-2 py-0.5 rounded hover:bg-red-50 dark:hover:bg-red-950/30 transition"
                        title="এই গ্রাহককে বাদ দিন"
                      >
                        <span>🗑️</span>
                        <span>বাদ দিন</span>
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                    {/* Customer Name */}
                    <div>
                      <label className="text-[11px] font-medium text-neutral-600 dark:text-neutral-400 block mb-1">
                        গ্রাহকের নাম (ঐচ্ছিক)
                      </label>
                      <input
                        placeholder="যেমন: রহিম সাহেব"
                        value={c.customerName}
                        onChange={(e) => updateCustomerField(c.id, "customerName", e.target.value)}
                        className="w-full rounded-lg border border-neutral-300 dark:border-neutral-700 px-3 py-2 text-xs bg-white dark:bg-neutral-900 text-neutral-900 dark:text-neutral-100 focus:ring-2 focus:ring-blue-500"
                      />
                    </div>

                    {/* Phone Number */}
                    <div>
                      <label className="text-[11px] font-medium text-neutral-600 dark:text-neutral-400 block mb-1">
                        ফোন নম্বর <span className="text-red-500">*</span>
                      </label>
                      <input
                        type="tel"
                        required
                        placeholder="+8801XXXXXXXXX"
                        value={c.phoneNumber}
                        onChange={(e) => updateCustomerField(c.id, "phoneNumber", e.target.value)}
                        className="w-full rounded-lg border border-neutral-300 dark:border-neutral-700 px-3 py-2 text-xs font-mono bg-white dark:bg-neutral-900 text-neutral-900 dark:text-neutral-100 focus:ring-2 focus:ring-blue-500"
                      />
                    </div>

                    {/* Date */}
                    <div>
                      <label className="text-[11px] font-medium text-neutral-600 dark:text-neutral-400 block mb-1">
                        কলের তারিখ <span className="text-red-500">*</span>
                      </label>
                      <input
                        type="date"
                        required
                        value={c.date}
                        onChange={(e) => updateCustomerField(c.id, "date", e.target.value)}
                        className="w-full rounded-lg border border-neutral-300 dark:border-neutral-700 px-3 py-2 text-xs bg-white dark:bg-neutral-900 text-neutral-900 dark:text-neutral-100"
                      />
                    </div>

                    {/* Time */}
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="text-[11px] font-medium text-neutral-600 dark:text-neutral-400">
                          কলের সময় <span className="text-red-500">*</span>
                        </label>
                        <button
                          type="button"
                          onClick={() => {
                            const now = new Date();
                            updateCustomerField(c.id, "date", now.toISOString().slice(0, 10));
                            updateCustomerField(c.id, "time", now.toTimeString().slice(0, 5));
                          }}
                          className="text-[10px] text-blue-600 dark:text-blue-400 font-bold hover:underline cursor-pointer flex items-center gap-0.5"
                          title="এখনই কল পাঠাতে বর্তমান সময় সেট করুন"
                        >
                          <span>⚡</span>
                          <span>এখনই কল (Now)</span>
                        </button>
                      </div>
                      <input
                        type="time"
                        required
                        value={c.time}
                        onChange={(e) => updateCustomerField(c.id, "time", e.target.value)}
                        className="w-full rounded-lg border border-neutral-300 dark:border-neutral-700 px-3 py-2 text-xs bg-white dark:bg-neutral-900 text-neutral-900 dark:text-neutral-100"
                      />
                    </div>
                  </div>
                </div>
              ))}
            </div>

            {/* + ADD ANOTHER CUSTOMER BUTTON (THE CORE USER REQUEST) */}
            <button
              type="button"
              onClick={addCustomerRow}
              className="w-full py-3 px-4 rounded-xl border-2 border-dashed border-blue-300 dark:border-blue-700/80 bg-blue-50/50 hover:bg-blue-100/70 dark:bg-blue-950/20 dark:hover:bg-blue-900/30 text-blue-700 dark:text-blue-300 text-xs font-bold flex items-center justify-center gap-2 transition cursor-pointer shadow-2xs"
            >
              <span className="text-base">➕</span>
              <span>আরও নতুন গ্রাহক যোগ করুন (Add Another Customer)</span>
            </button>
          </div>
        ) : (
          /* ─── MODE 2: BULK PASTE ─── */
          <div className="space-y-3 p-4 rounded-xl border border-blue-200 dark:border-blue-900/40 bg-blue-50/40 dark:bg-blue-950/20 animate-in fade-in duration-150">
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold text-blue-950 dark:text-blue-200">
                একসাথে অনেক নম্বর লিখুন বা পেস্ট করুন:
              </label>
              <button
                type="button"
                onClick={() =>
                  setBulkPasteText(
                    "01711000001 - রহিম সাহেব\n01822000002 - করিম ভাই\n01933000003 - অভিভাবক (সাঈদ)\n01644000004 - আব্দুল্লাহ"
                  )
                }
                className="text-[11px] text-blue-600 dark:text-blue-400 underline hover:text-blue-700 cursor-pointer"
              >
                + নমুনা তালিকা বসান
              </button>
            </div>

            <textarea
              rows={4}
              placeholder={`নম্বর ও নাম লিখুন (কমা বা নতুন লাইনে):\n01711XXXXXX - রহিম সাহেব\n01822XXXXXX - করিম ভাই\n01933XXXXXX\n01644XXXXXX - সুজন`}
              value={bulkPasteText}
              onChange={(e) => setBulkPasteText(e.target.value)}
              className="w-full rounded-lg border border-blue-200 dark:border-blue-800/60 px-3 py-2 text-xs font-mono bg-white dark:bg-neutral-900 text-neutral-900 dark:text-neutral-100 focus:ring-2 focus:ring-blue-500"
            />

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
              <div>
                <label className="text-[11px] font-medium text-neutral-700 dark:text-neutral-300 block mb-1">
                  শুরুর তারিখ
                </label>
                <input
                  type="date"
                  value={bulkBaseDate}
                  onChange={(e) => setBulkBaseDate(e.target.value)}
                  className="w-full rounded-lg border border-neutral-300 dark:border-neutral-700 px-3 py-2 text-xs bg-white dark:bg-neutral-900 text-neutral-900 dark:text-neutral-100"
                />
              </div>
              <div>
                <label className="text-[11px] font-medium text-neutral-700 dark:text-neutral-300 block mb-1">
                  শুরুর সময়
                </label>
                <input
                  type="time"
                  value={bulkBaseTime}
                  onChange={(e) => setBulkBaseTime(e.target.value)}
                  className="w-full rounded-lg border border-neutral-300 dark:border-neutral-700 px-3 py-2 text-xs bg-white dark:bg-neutral-900 text-neutral-900 dark:text-neutral-100"
                />
              </div>
              <div>
                <label className="text-[11px] font-medium text-neutral-700 dark:text-neutral-300 block mb-1">
                  প্রতি কলের বিরতি
                </label>
                <select
                  value={bulkIntervalMinutes}
                  onChange={(e) => setBulkIntervalMinutes(Number(e.target.value))}
                  className="w-full rounded-lg border border-neutral-300 dark:border-neutral-700 px-3 py-2 text-xs bg-white dark:bg-neutral-900 text-neutral-900 dark:text-neutral-100"
                >
                  <option value={1}>প্রতি ১ মিনিট পর পর</option>
                  <option value={2}>প্রতি ২ মিনিট পর পর (Recommended)</option>
                  <option value={3}>প্রতি ৩ মিনিট পর পর</option>
                  <option value={5}>প্রতি ৫ মিনিট পর পর</option>
                </select>
              </div>
            </div>

            <div className="flex items-center gap-2 pt-1 text-xs text-emerald-700 dark:text-emerald-300 font-semibold">
              <svg className="w-4 h-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="2.2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" /></svg>
              <span>{parsedBulkRecipients.length} জন গ্রাহক পাওয়া গেছে</span>
            </div>
          </div>
        )}

        {/* --- 3 CALLING MODES SELECTION (Computer / Android SIM / Both) --- */}
        <div className="pt-2">
          <label className="text-xs font-semibold text-neutral-900 dark:text-neutral-100 block mb-2">
            Calling Mode <span className="text-red-500">*</span>
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            {/* Mode 1: Computer */}
            <label
              className={`flex items-start gap-2.5 p-3 rounded-xl border cursor-pointer transition-all ${
                callingMode === "computer"
                  ? "border-blue-500 bg-blue-50/40 dark:bg-blue-950/20 ring-1 ring-blue-500"
                  : "border-neutral-200 dark:border-neutral-800 hover:bg-neutral-50 dark:hover:bg-neutral-800/50"
              }`}
            >
              <input
                type="radio"
                name="callingMode"
                value="computer"
                checked={callingMode === "computer"}
                onChange={() => setCallingMode("computer")}
                className="mt-0.5 text-blue-600"
              />
              <div>
                <span className="text-xs font-semibold text-neutral-900 dark:text-neutral-100 block">
                  Computer
                </span>
                <span className="text-[11px] text-neutral-500 dark:text-neutral-400 block mt-0.5">
                  Web browser or server calling backend. No phone required.
                </span>
              </div>
            </label>

            {/* Mode 2: Android Phone */}
            <label
              className={`flex items-start gap-2.5 p-3 rounded-xl border cursor-pointer transition-all ${
                callingMode === "android"
                  ? "border-emerald-500 bg-emerald-50/40 dark:bg-emerald-950/20 ring-1 ring-emerald-500"
                  : "border-neutral-200 dark:border-neutral-800 hover:bg-neutral-50 dark:hover:bg-neutral-800/50"
              }`}
            >
              <input
                type="radio"
                name="callingMode"
                value="android"
                checked={callingMode === "android"}
                onChange={() => setCallingMode("android")}
                className="mt-0.5 text-emerald-600"
              />
              <div>
                <span className="text-xs font-semibold text-neutral-900 dark:text-neutral-100 block">
                  Android Phone
                </span>
                <span className="text-[11px] text-neutral-500 dark:text-neutral-400 block mt-0.5">
                  Direct cellular/SIM call. Works even when computer is OFF.
                </span>
              </div>
            </label>

            {/* Mode 3: Computer + Android */}
            <label
              className={`flex items-start gap-2.5 p-3 rounded-xl border cursor-pointer transition-all ${
                callingMode === "both"
                  ? "border-purple-500 bg-purple-50/40 dark:bg-purple-950/20 ring-1 ring-purple-500"
                  : "border-neutral-200 dark:border-neutral-800 hover:bg-neutral-50 dark:hover:bg-neutral-800/50"
              }`}
            >
              <input
                type="radio"
                name="callingMode"
                value="both"
                checked={callingMode === "both"}
                onChange={() => setCallingMode("both")}
                className="mt-0.5 text-purple-600"
              />
              <div>
                <span className="text-xs font-semibold text-neutral-900 dark:text-neutral-100 block">
                  Computer + Android
                </span>
                <span className="text-[11px] text-neutral-500 dark:text-neutral-400 block mt-0.5">
                  Simultaneous hybrid system with intelligent device balancing.
                </span>
              </div>
            </label>
          </div>
        </div>

        {/* Device & Fallback Options */}
        {(callingMode === "android" || callingMode === "both") && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3.5 rounded-lg bg-neutral-50 dark:bg-neutral-800/50 border border-neutral-200 dark:border-neutral-800">
            <div>
              <label className="text-xs font-medium text-neutral-700 dark:text-neutral-300">
                Target Android Device
              </label>
              <select
                value={assignedDeviceId}
                onChange={(e) => setAssignedDeviceId(e.target.value)}
                className="w-full mt-1 rounded-lg border border-neutral-300 dark:border-neutral-700 px-3 py-2 text-xs bg-white dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100"
              >
                <option value="">Auto-assign to any online Android device</option>
                {androidDevices.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.deviceName} ({d.isOnline ? "Online" : "Offline"})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="text-xs font-medium text-neutral-700 dark:text-neutral-300">
                Smart Fallback Policy
              </label>
              <select
                value={fallbackPolicy}
                onChange={(e) => setFallbackPolicy(e.target.value)}
                className="w-full mt-1 rounded-lg border border-neutral-300 dark:border-neutral-700 px-3 py-2 text-xs bg-white dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100"
              >
                <option value="none">Strict (Fail if selected device offline)</option>
                <option value="fallback_to_android">Fallback to Android if Computer offline</option>
                <option value="fallback_to_computer">Fallback to Computer if Android offline</option>
                <option value="smart_balance">Smart Load Balance (Route to first available)</option>
              </select>
            </div>
          </div>
        )}

        {/* AI Persona & Instructions */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="text-xs font-medium text-neutral-700 dark:text-neutral-300">AI Agent</label>
            <select
              value={agentId}
              onChange={(e) => setAgentId(e.target.value)}
              className="w-full mt-1 rounded-lg border border-neutral-300 dark:border-neutral-700 px-3 py-2 text-sm bg-white dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100"
            >
              {agents.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="text-xs font-medium text-neutral-700 dark:text-neutral-300">Language Mode</label>
            <select
              value={languageMode}
              onChange={(e) => setLanguageMode(e.target.value)}
              className="w-full mt-1 rounded-lg border border-neutral-300 dark:border-neutral-700 px-3 py-2 text-sm bg-white dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100"
            >
              <option value="auto">Auto-detect (Bangla / English / Banglish)</option>
              <option value="bn">বাংলা (Bengali)</option>
              <option value="en">English</option>
            </select>
          </div>
          <div>
            <label className="text-xs font-medium text-neutral-700 dark:text-neutral-300">Repeat Interval</label>
            <select
              value={repeatInterval}
              onChange={(e) => setRepeatInterval(e.target.value as "none" | "daily" | "weekly" | "custom")}
              className="w-full mt-1 rounded-lg border border-neutral-300 dark:border-neutral-700 px-3 py-2 text-sm bg-white dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100"
            >
              <option value="none">Once (No repeat)</option>
              <option value="daily">Daily</option>
              <option value="weekly">Weekly</option>
            </select>
          </div>
        </div>

        <div>
          <label className="text-xs font-medium text-neutral-700 dark:text-neutral-300">
            AI Goal & Specific Call Instructions (কথোপকথনের উদ্দেশ্য বা নোটিশ)
          </label>
          <textarea
            rows={2}
            placeholder="e.g. মাদ্রাসার বেতন বকেয়া রয়েছে, নম্রভাবে পরিশোধের তাগিদ দিন অথবা অর্ডারের ডেলিভারি সময় নিশ্চিত করুন।"
            value={customInstructions}
            onChange={(e) => setCustomInstructions(e.target.value)}
            className="w-full mt-1 rounded-lg border border-neutral-300 dark:border-neutral-700 px-3 py-2 text-sm bg-white dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100"
          />
        </div>

        {/* Call Settings Footer */}
        <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-neutral-100 dark:border-neutral-800">
          <div className="flex items-center gap-4">
            <label className="flex items-center gap-2 text-xs text-neutral-700 dark:text-neutral-300 cursor-pointer">
              <input
                type="checkbox"
                checked={bargeIn}
                onChange={(e) => setBargeIn(e.target.checked)}
                className="rounded text-neutral-900"
              />
              <span>Barge-in (গ্রাহক কথা শুরু করলে AI থামবে)</span>
            </label>

            <div className="flex items-center gap-1.5 text-xs text-neutral-600 dark:text-neutral-400">
              <span>সর্বোচ্চ কথা:</span>
              <select
                value={maxDurationSeconds}
                onChange={(e) => setMaxDurationSeconds(Number(e.target.value))}
                className="rounded border border-neutral-300 dark:border-neutral-700 px-2 py-1 text-xs bg-white dark:bg-neutral-800"
              >
                <option value={180}>৩ মিনিট</option>
                <option value={300}>৫ মিনিট</option>
                <option value={600}>১০ মিনিট</option>
              </select>
            </div>
          </div>

          <button
            type="submit"
            disabled={isSubmitting}
            className="px-6 py-2.5 rounded-xl text-xs font-semibold bg-neutral-900 hover:bg-neutral-800 dark:bg-neutral-100 dark:hover:bg-neutral-200 text-white dark:text-neutral-900 transition-colors cursor-pointer shadow-sm"
          >
            {isSubmitting
              ? "শিডিউল হচ্ছে..."
              : formMode === "builder"
              ? `Schedule Calls (${customers.length} জন গ্রাহক)`
              : "Schedule AI Calls"}
          </button>
        </div>
      </form>
    </div>
  );
}
