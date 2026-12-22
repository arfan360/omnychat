"use client";

import { useState, useEffect, useRef } from "react";

export function VoicePersonaModal() {
  const [isOpen, setIsOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [cloning, setCloning] = useState(false);

  // Active Tab
  const [activeTab, setActiveTab] = useState<"record" | "upload" | "tuning">("record");

  // Settings
  const [voiceId, setVoiceId] = useState("");
  const [greeting, setGreeting] = useState("আসসালামু আলাইকুম! আমি আপনার এআই ভয়েস অ্যাসিস্ট্যান্ট। কীভাবে সহায়তা করতে পারি?");
  const [pitch, setPitch] = useState(1.0);
  const [rate, setRate] = useState(1.0);
  const [elevenApiKey, setElevenApiKey] = useState("");
  const [statusText, setStatusText] = useState("");
  const [errorMessage, setErrorMessage] = useState("");

  // Recording State
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [audioBlob, setAudioBlob] = useState<Blob | null>(null);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // This effect intentionally synchronizes modal open/close with server settings and recording cleanup.
  useEffect(() => {
    if (isOpen) {
      loadSettings();
    } else {
      stopRecording();
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  async function loadSettings() {
    setLoading(true);
    setErrorMessage("");
    try {
      const res = await fetch("/api/voice/persona");
      if (res.ok) {
        const data = await res.json();
        if (data.agent) {
          if (data.agent.greeting) setGreeting(data.agent.greeting);
          if (data.agent.voiceId) {
            setVoiceId(data.agent.voiceId);
          }
        }
      }
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }

  // Start Mic Recording
  const startRecording = async () => {
    setErrorMessage("");
    setStatusText("");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mediaRecorder = new MediaRecorder(stream);
      mediaRecorderRef.current = mediaRecorder;
      audioChunksRef.current = [];

      mediaRecorder.ondataavailable = (e) => {
        if (e.data.size > 0) {
          audioChunksRef.current.push(e.data);
        }
      };

      mediaRecorder.onstop = () => {
        const blob = new Blob(audioChunksRef.current, { type: "audio/webm" });
        setAudioBlob(blob);
        setAudioUrl(URL.createObjectURL(blob));
        stream.getTracks().forEach((track) => track.stop());
      };

      mediaRecorder.start();
      setIsRecording(true);
      setRecordingSeconds(0);

      timerRef.current = setInterval(() => {
        setRecordingSeconds((prev) => prev + 1);
      }, 1000);
    } catch {
      setErrorMessage("মাইক্রোফোনের অনুমতি পাওয়া যায়নি। অনুগ্রহ করে ব্রাউজারে মাইক পারমিশন Allow করুন।");
    }
  };

  // Stop Mic Recording
  function stopRecording() {
    if (mediaRecorderRef.current && isRecording) {
      mediaRecorderRef.current.stop();
      setIsRecording(false);
    }
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }

  // Handle File Upload
  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      setAudioBlob(file);
      setAudioUrl(URL.createObjectURL(file));
      setErrorMessage("");
      setStatusText(`✓ ফাইল নির্বাচন করা হয়েছে: ${file.name}`);
    }
  };

  // Execute Voice Clone
  const handleCloneVoice = async () => {
    if (!audioBlob) {
      setErrorMessage("দয়া করে প্রথমে আপনার কণ্ঠ রেকর্ড করুন অথবা অডিও ফাইল আপলোড করুন।");
      return;
    }

    setCloning(true);
    setErrorMessage("");
    setStatusText("মালিকের কণ্ঠ বিশ্লেষণ ও নিউরাল মডেল তৈরি হচ্ছে...");

    try {
      const formData = new FormData();
      formData.append("audio", audioBlob, "owner_voice.webm");
      formData.append("voiceName", "Owner Voice Model");
      if (elevenApiKey.trim()) {
        formData.append("apiKey", elevenApiKey.trim());
      }

      const res = await fetch("/api/voice/clone", {
        method: "POST",
        body: formData,
      });

      const data = await res.json();
      if (res.ok && data.success) {
        setVoiceId(data.voiceId);
        setStatusText(data.message || "✓ মালিকের কণ্ঠ সফলভাবে ক্লোন হয়েছে!");
      } else {
        setErrorMessage(data.error || "ভয়েস ক্লোন করতে সমস্যা হয়েছে। আবার চেষ্টা করুন।");
      }
    } catch {
      setErrorMessage("নেটওয়ার্ক সমস্যার কারণে ক্লোন সম্পন্ন করা যায়নি।");
    } finally {
      setCloning(false);
    }
  };

  // Live Sound Test
  const handleTestVoice = async () => {
    setErrorMessage("");
    const testText = greeting || "আসসালামু আলাইকুম! এটি মালিকের ক্লোন করা এআই ভয়েস টেস্ট।";

    // First try synthesizing using the cloned voice API
    if (voiceId) {
      try {
        const res = await fetch("/api/voice/synthesize", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text: testText, voiceId }),
        });

        const contentType = res.headers.get("content-type");
        if (res.ok && contentType && contentType.includes("audio")) {
          const blob = await res.blob();
          const audio = new Audio(URL.createObjectURL(blob));
          audio.play();
          return;
        }
      } catch {
        // Fallback to browser speech
      }
    }

    // Fallback: Browser Speech Synthesis with pitch modulation
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(testText);
      utterance.lang = "bn-BD";
      const effectivePitch = pitch;
      utterance.pitch = effectivePitch;
      utterance.rate = rate;
      window.speechSynthesis.speak(utterance);
    } else {
      alert("আপনার ব্রাউজারে স্পিচ সিন্থেসিস সাপোর্ট নেই।");
    }
  };

  // Save Persona Settings
  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setStatusText("");
    setErrorMessage("");

    try {
      const res = await fetch("/api/voice/persona", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          voiceId: voiceId ? voiceId.trim() : null,
          greeting: greeting.trim(),
        }),
      });

      if (res.ok) {
        setStatusText("✓ ভয়েস সেটিংস সফলভাবে সংরক্ষিত হয়েছে!");
        setTimeout(() => {
          setIsOpen(false);
          setStatusText("");
        }, 1200);
      } else {
        setErrorMessage("সেভ করতে সমস্যা হয়েছে।");
      }
    } catch {
      setErrorMessage("নেটওয়ার্ক এরর।");
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <button
        onClick={() => setIsOpen(true)}
        className="flex items-center gap-2 px-3.5 py-2 rounded-xl border border-purple-200 dark:border-purple-800 bg-gradient-to-r from-purple-50 via-white to-indigo-50 dark:from-neutral-900 dark:via-neutral-900 dark:to-neutral-800 text-purple-900 dark:text-purple-200 text-xs font-bold hover:shadow-md transition cursor-pointer"
      >
        <span className="text-base">🎙️</span>
        <span>মালিকের কণ্ঠ নকল ও সেটিংস (Voice Cloning Studio)</span>
      </button>

      {isOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in">
          <div className="w-full max-w-xl rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-6 shadow-2xl space-y-5 max-h-[92vh] overflow-y-auto">
            {/* Header */}
            <div className="flex items-start justify-between border-b border-neutral-100 dark:border-neutral-800 pb-3">
              <div>
                <h3 className="text-base font-bold text-neutral-900 dark:text-neutral-100 flex items-center gap-2">
                  <span className="text-xl">🧬</span>
                  <span>মালিকের কণ্ঠ নকল স্টুডিও (AI Voice Cloning)</span>
                </h3>
                <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
                  যে কেউ আপনার নম্বরে কল করলে বা AI যখন কল করবে, তখন রোবট হুবহু আপনার (মালিকের) কণ্ঠে কথা বলবে।
                </p>
              </div>
              <button
                onClick={() => setIsOpen(false)}
                className="text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-200 text-lg p-1 cursor-pointer"
              >
                ✕
              </button>
            </div>

            {loading ? (
              <div className="py-12 text-center text-xs text-neutral-400 animate-pulse">
                সেটিংস লোড হচ্ছে...
              </div>
            ) : (
              <form onSubmit={handleSave} className="space-y-4">
                {/* Method Navigation Tabs */}
                <div className="grid grid-cols-3 gap-1.5 p-1 bg-neutral-100 dark:bg-neutral-800/80 rounded-xl text-xs font-semibold">
                  <button
                    type="button"
                    onClick={() => setActiveTab("record")}
                    className={`py-2 px-2 rounded-lg transition cursor-pointer flex items-center justify-center gap-1.5 ${
                      activeTab === "record"
                        ? "bg-white dark:bg-neutral-900 text-purple-700 dark:text-purple-300 shadow-xs"
                        : "text-neutral-600 dark:text-neutral-400"
                    }`}
                  >
                    <span>🎙️ মাইকে রেকর্ড</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab("upload")}
                    className={`py-2 px-2 rounded-lg transition cursor-pointer flex items-center justify-center gap-1.5 ${
                      activeTab === "upload"
                        ? "bg-white dark:bg-neutral-900 text-purple-700 dark:text-purple-300 shadow-xs"
                        : "text-neutral-600 dark:text-neutral-400"
                    }`}
                  >
                    <span>📁 ফাইল আপলোড</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab("tuning")}
                    className={`py-2 px-2 rounded-lg transition cursor-pointer flex items-center justify-center gap-1.5 ${
                      activeTab === "tuning"
                        ? "bg-white dark:bg-neutral-900 text-purple-700 dark:text-purple-300 shadow-xs"
                        : "text-neutral-600 dark:text-neutral-400"
                    }`}
                  >
                    <span>⚙️ স্পিচ টিউনিং</span>
                  </button>
                </div>

                {/* Tab 1: Live Microphone Recording */}
                {activeTab === "record" && (
                  <div className="p-4 rounded-xl bg-purple-50/60 dark:bg-purple-950/20 border border-purple-200 dark:border-purple-900/40 space-y-4">
                    <div className="flex items-center justify-between">
                      <p className="text-xs font-bold text-purple-950 dark:text-purple-200 flex items-center gap-1.5">
                        <span>🎙️</span>
                        <span>সরাসরি মাইক দিয়ে নিজের কণ্ঠ রেকর্ড করুন:</span>
                      </p>
                      {isRecording && (
                        <span className="flex items-center gap-1.5 text-xs font-bold text-red-600 animate-pulse">
                          <span className="w-2.5 h-2.5 rounded-full bg-red-600"></span>
                          রেকর্ডিং হচ্ছে ({recordingSeconds}s)
                        </span>
                      )}
                    </div>

                    {/* Reading Script Prompt */}
                    <div className="p-3 rounded-lg bg-white dark:bg-neutral-900 border border-purple-100 dark:border-purple-800/40 text-xs text-neutral-700 dark:text-neutral-300 space-y-1">
                      <p className="text-[11px] font-semibold text-purple-800 dark:text-purple-300">
                        💡 রেকর্ড বাটনে চাপ দিয়ে নিচের বাক্যটি স্বাভাবিকভাবে পড়ুন:
                      </p>
                      <p className="italic bg-neutral-50 dark:bg-neutral-800/50 p-2 rounded-md font-medium text-neutral-800 dark:text-neutral-200">
                        &quot;আসসালামু আলাইকুম! আমাদের প্রতিষ্ঠানে কল করার জন্য ধন্যবাদ। আমি সবসময় আপনার সেবায় প্রস্তুত আছি। আপনি কীভাবে সাহায্য চান বলুন।&quot;
                      </p>
                    </div>

                    {/* Record / Stop Action Button */}
                    <div className="flex flex-col sm:flex-row items-center gap-3">
                      {!isRecording ? (
                        <button
                          type="button"
                          onClick={startRecording}
                          className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-purple-600 hover:bg-purple-700 text-white text-xs font-bold transition shadow-sm cursor-pointer flex items-center justify-center gap-2"
                        >
                          <span className="w-3 h-3 rounded-full bg-white animate-ping"></span>
                          <span>রেকর্ড শুরু করুন (Start Recording)</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={stopRecording}
                          className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold transition shadow-sm cursor-pointer flex items-center justify-center gap-2"
                        >
                          <span>⏹️ রেকর্ড শেষ করুন (Stop Recording)</span>
                        </button>
                      )}

                      {audioUrl && !isRecording && (
                        <div className="w-full sm:flex-1 flex items-center gap-2">
                          <audio src={audioUrl} controls className="h-9 w-full rounded-lg" />
                        </div>
                      )}
                    </div>

                    {/* One-Click Clone Trigger */}
                    {audioBlob && !isRecording && (
                      <button
                        type="button"
                        onClick={handleCloneVoice}
                        disabled={cloning}
                        className="w-full py-2.5 px-4 rounded-xl bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-700 hover:to-indigo-700 text-white text-xs font-bold shadow-md transition cursor-pointer flex items-center justify-center gap-2 disabled:opacity-50"
                      >
                        <svg className="w-4 h-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M19 11a7 7 0 01-7 7m0 0a7 7 0 01-7-7m7 7v4m0 0H8m4 0h4m-4-8a3 3 0 01-3-3V5a3 3 0 116 0v6a3 3 0 01-3 3z" /></svg>
                        <span>{cloning ? "ক্লোন করা হচ্ছে..." : "এই কণ্ঠটি ক্লোন করুন (Clone My Voice)"}</span>
                      </button>
                    )}
                  </div>
                )}

                {/* Tab 2: Audio File Upload */}
                {activeTab === "upload" && (
                  <div className="p-4 rounded-xl bg-indigo-50/60 dark:bg-indigo-950/20 border border-indigo-200 dark:border-indigo-900/40 space-y-3">
                    <p className="text-xs font-bold text-indigo-950 dark:text-indigo-200">
                      📁 নিজের কণ্ঠের পূর্বের কোনো অডিও ফাইল আপলোড করুন:
                    </p>
                    <p className="text-[11px] text-neutral-500">
                      আপনার ফোনে বা কম্পিউটারে রেকর্ড করা ১০ সেকেন্ড থেকে ১ মিনিটের স্পষ্ট কোনো অডিও (MP3, WAV, M4A) নির্বাচন করুন।
                    </p>

                    <input
                      type="file"
                      accept="audio/*"
                      onChange={handleFileUpload}
                      className="block w-full text-xs text-neutral-700 dark:text-neutral-300 file:mr-3 file:py-2 file:px-4 file:rounded-xl file:border-0 file:text-xs file:font-bold file:bg-indigo-600 file:text-white hover:file:bg-indigo-700 cursor-pointer"
                    />

                    {audioUrl && (
                      <div className="pt-2">
                        <audio src={audioUrl} controls className="h-9 w-full rounded-lg" />
                      </div>
                    )}

                    {audioBlob && (
                      <button
                        type="button"
                        onClick={handleCloneVoice}
                        disabled={cloning}
                        className="w-full py-2.5 px-4 rounded-xl bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-700 hover:to-purple-700 text-white text-xs font-bold shadow-md transition cursor-pointer flex items-center justify-center gap-2 disabled:opacity-50 mt-2"
                      >
                        <svg className="w-4 h-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12" /></svg>
                        <span>{cloning ? "ক্লোন করা হচ্ছে..." : "আপলোডকৃত কণ্ঠটি ক্লোন করুন (Clone Voice)"}</span>
                      </button>
                    )}
                  </div>
                )}

                {/* Tab 3: Tuning & Manual Key */}
                {activeTab === "tuning" && (
                  <div className="p-4 rounded-xl bg-neutral-50 dark:bg-neutral-800/40 border border-neutral-200 dark:border-neutral-800 space-y-3">
                    <div>
                      <label className="block text-[11px] font-semibold text-neutral-700 dark:text-neutral-300 mb-1">
                        ভয়েস ক্লোন আইডি (Cloned Voice ID)
                      </label>
                      <input
                        type="text"
                        placeholder="স্বয়ংক্রিয়ভাবে তৈরি হবে অথবা ElevenLabs Voice ID দিন"
                        value={voiceId}
                        onChange={(e) => setVoiceId(e.target.value)}
                        className="w-full px-3 py-2 text-xs font-mono rounded-xl border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-neutral-900 dark:text-neutral-100"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-neutral-700 dark:text-neutral-300 mb-1">
                        ঐচ্ছিক: ElevenLabs API Key (যদি নিজস্ব প্রিমিয়াম কি থাকে)
                      </label>
                      <input
                        type="password"
                        placeholder="xi-..."
                        value={elevenApiKey}
                        onChange={(e) => setElevenApiKey(e.target.value)}
                        className="w-full px-3 py-2 text-xs font-mono rounded-xl border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-neutral-900 dark:text-neutral-100"
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-3 pt-1">
                      <div>
                        <label className="block text-[11px] font-medium text-neutral-700 dark:text-neutral-300 mb-1">
                          স্বরের গভীরতা / Pitch: {pitch}x
                        </label>
                        <input
                          type="range"
                          min="0.6"
                          max="1.4"
                          step="0.1"
                          value={pitch}
                          onChange={(e) => setPitch(parseFloat(e.target.value))}
                          className="w-full accent-purple-600"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-neutral-700 dark:text-neutral-300 mb-1">
                          কথা বলার গতি / Rate: {rate}x
                        </label>
                        <input
                          type="range"
                          min="0.8"
                          max="1.3"
                          step="0.1"
                          value={rate}
                          onChange={(e) => setRate(parseFloat(e.target.value))}
                          className="w-full accent-purple-600"
                        />
                      </div>
                    </div>
                  </div>
                )}

                {/* Initial Greeting Text */}
                <div>
                  <label className="block text-xs font-bold text-neutral-800 dark:text-neutral-200 mb-1">
                    কল রিসিভ করার পর প্রাথমিক সম্ভাষণ (Initial Spoken Greeting):
                  </label>
                  <textarea
                    rows={2}
                    value={greeting}
                    onChange={(e) => setGreeting(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-xs rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100 focus:ring-2 focus:ring-purple-500 shadow-2xs"
                  />
                </div>

                {/* Cloned Voice Active Badge */}
                {voiceId && (
                  <div className="flex items-center gap-2 p-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300 text-xs font-semibold">
                    <span>✅</span>
                    <span>মালিকের ক্লোন করা ভয়েস সক্রিয় আছে (ID: {voiceId.substring(0, 16)}...)</span>
                  </div>
                )}

                {/* Live Voice Audio Test */}
                <div className="flex items-center justify-between p-3 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-800/40">
                  <div>
                    <p className="text-xs font-bold text-neutral-800 dark:text-neutral-200">
                      স্পিকারে কণ্ঠের সাউন্ড শুনুন
                    </p>
                    <p className="text-[10px] text-neutral-500">
                      AI কথা বলার সময় কেমন শোনাবে তা পরীক্ষা করুন।
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleTestVoice}
                    className="px-4 py-2 text-xs font-bold rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer transition shadow-xs flex items-center gap-1.5"
                  >
                    <span>🔊</span>
                    <span>শুনুন (Test Voice)</span>
                  </button>
                </div>

                {/* Notifications & Feedback */}
                {statusText && (
                  <p className="text-xs font-bold text-center text-emerald-600 dark:text-emerald-400 animate-in fade-in">
                    {statusText}
                  </p>
                )}
                {errorMessage && (
                  <p className="text-xs font-bold text-center text-red-600 dark:text-red-400 animate-in fade-in">
                    ⚠️ {errorMessage}
                  </p>
                )}

                {/* Action Buttons */}
                <div className="flex items-center justify-end gap-2 pt-2 border-t border-neutral-100 dark:border-neutral-800">
                  <button
                    type="button"
                    onClick={() => setIsOpen(false)}
                    className="px-4 py-2 text-xs font-medium rounded-xl text-neutral-600 dark:text-neutral-400 hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer"
                  >
                    বন্ধ করুন
                  </button>
                  <button
                    type="submit"
                    disabled={saving}
                    className="px-6 py-2.5 text-xs font-bold rounded-xl bg-purple-600 hover:bg-purple-700 text-white cursor-pointer disabled:opacity-50 transition shadow-sm"
                  >
                    {saving ? "সংরক্ষণ হচ্ছে..." : "💾 ভয়েস সেটিংস সেভ করুন"}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </>
  );
}
