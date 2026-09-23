"use client";

import { useState, useRef, useEffect, use } from "react";

interface Message {
  id: string;
  sender: "customer" | "ai";
  text: string;
  imageUrl?: string;
  timestamp: string;
}

export default function WidgetPage({
  searchParams,
}: {
  searchParams: Promise<{ workspaceId?: string }>;
}) {
  const resolvedParams = use(searchParams);
  const workspaceId = resolvedParams.workspaceId;

  const [messages, setMessages] = useState<Message[]>([
    {
      id: "init",
      sender: "ai",
      text: "আসসালামু আলাইকুম! আমি আপনার কীভাবে সহায়তা করতে পারি?",
      timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
    },
  ]);
  const [inputText, setInputText] = useState("");
  const [selectedImage, setSelectedImage] = useState<string | null>(null);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages]);

  const handleSend = async (textToSend?: string, imageToSend?: string | null) => {
    const text = textToSend !== undefined ? textToSend : inputText;
    const img = imageToSend !== undefined ? imageToSend : selectedImage;
    if ((!text.trim() && !img) || !workspaceId) return;

    const attachments = img ? [{ type: "image" as const, url: img }] : [];

    const userMsg: Message = {
      id: String(Date.now()),
      sender: "customer",
      text: text.trim() || (img ? "পণ্যের ছবি পাঠানো হয়েছে" : ""),
      imageUrl: img || undefined,
      timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
    };

    setMessages((prev) => [...prev, userMsg]);
    setInputText("");
    setSelectedImage(null);
    setSending(true);

    try {
      const res = await fetch("/api/widget/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          workspaceId,
          message: userMsg.text,
          attachments,
          conversationId: conversationId || undefined,
        }),
      });

      const data = await res.json();
      if (res.ok && data.reply) {
        if (data.conversationId) setConversationId(data.conversationId);
        const aiMsg: Message = {
          id: String(Date.now() + 1),
          sender: "ai",
          text: data.reply,
          imageUrl: data.imageUrl || undefined,
          timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
        };
        setMessages((prev) => [...prev, aiMsg]);
      } else {
        const errorMsg: Message = {
          id: String(Date.now() + 1),
          sender: "ai",
          text: data.error || "দুঃখিত, এই মুহূর্তে উত্তর দিতে সাময়িক সমস্যা হচ্ছে। অনুগ্রহ করে একটু পর আবার চেষ্টা করুন।",
          timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
        };
        setMessages((prev) => [...prev, errorMsg]);
      }
    } catch {
      const netErrorMsg: Message = {
        id: String(Date.now() + 1),
        sender: "ai",
        text: "ইন্টারনেট সংযোগে সমস্যা হয়েছে। অনুগ্রহ করে সংযোগ চেক করে আবার চেষ্টা করুন।",
        timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
      };
      setMessages((prev) => [...prev, netErrorMsg]);
    } finally {
      setSending(false);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onload = (event) => {
        if (event.target?.result) {
          setSelectedImage(event.target.result as string);
        }
      };
      reader.readAsDataURL(file);
    }
  };

interface SpeechRecognitionResultItem {
  transcript: string;
}

interface SpeechRecognitionResultList {
  [index: number]: {
    [index: number]: SpeechRecognitionResultItem;
  };
}

interface SpeechRecognitionEventLike {
  results: SpeechRecognitionResultList;
}

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onstart: (() => void) | null;
  onend: (() => void) | null;
  onerror: (() => void) | null;
  onresult: ((e: SpeechRecognitionEventLike) => void) | null;
  start: () => void;
}

interface WindowWithSpeech {
  SpeechRecognition?: new () => SpeechRecognitionLike;
  webkitSpeechRecognition?: new () => SpeechRecognitionLike;
}

  const toggleMic = () => {
    if (typeof window === "undefined") return;
    const win = window as unknown as WindowWithSpeech;
    const SpeechRecognition = win.SpeechRecognition || win.webkitSpeechRecognition;

    if (!SpeechRecognition) {
      alert("আপনার ব্রাউজারে স্পিচ রিকগনিশন সাপোর্ট নেই।");
      return;
    }

    if (isListening) {
      setIsListening(false);
      return;
    }

    try {
      const rec = new SpeechRecognition();
      rec.lang = "bn-BD";
      rec.continuous = false;
      rec.interimResults = false;

      rec.onstart = () => setIsListening(true);
      rec.onend = () => setIsListening(false);
      rec.onerror = () => setIsListening(false);
      rec.onresult = (e: SpeechRecognitionEventLike) => {
        const transcript = e.results[0]?.[0]?.transcript;
        if (transcript) {
          handleSend(transcript);
        }
      };

      rec.start();
    } catch {
      setIsListening(false);
    }
  };

  if (!workspaceId) {
    return (
      <div className="flex h-screen items-center justify-center p-4 bg-neutral-50 text-neutral-500 text-xs text-center">
        Workspace ID প্রদান করা হয়নি।
      </div>
    );
  }

  return (
    <div className="flex flex-col h-screen bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-xl overflow-hidden font-sans">
      {/* Header */}
      <div className="px-4 py-3 bg-blue-600 text-white flex items-center justify-between shadow-xs">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-full bg-white/20 flex items-center justify-center text-sm font-bold">
            🤖
          </div>
          <div>
            <h3 className="text-xs font-bold leading-tight">AI Assistant</h3>
            <span className="text-[10px] text-blue-100 flex items-center gap-1">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400"></span>
              অনলাইন (২৪/৭)
            </span>
          </div>
        </div>
      </div>

      {/* Messages */}
      <div className="flex-1 overflow-y-auto p-3 space-y-3 bg-neutral-50/50 dark:bg-neutral-950/40">
        {messages.map((msg) => (
          <div
            key={msg.id}
            className={`flex ${msg.sender === "customer" ? "justify-end" : "justify-start"}`}
          >
            <div
              className={`max-w-[82%] px-3.5 py-2.5 rounded-2xl text-xs leading-relaxed ${
                msg.sender === "customer"
                  ? "bg-blue-600 text-white rounded-br-xs"
                  : "bg-white dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100 border border-neutral-200/80 dark:border-neutral-700/80 rounded-bl-xs shadow-2xs"
              }`}
            >
              {msg.imageUrl && (
                <div className="mb-2 overflow-hidden rounded-xl border border-black/10 dark:border-white/10 max-h-48">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={msg.imageUrl}
                    alt="পণ্য/সংযুক্ত ছবি"
                    className="w-full h-auto object-cover max-h-48 hover:scale-105 transition duration-300"
                  />
                </div>
              )}
              <p className="whitespace-pre-wrap">{msg.text}</p>
              <span
                className={`text-[9px] block text-right mt-1 ${
                  msg.sender === "customer" ? "text-blue-200" : "text-neutral-400"
                }`}
              >
                {msg.timestamp}
              </span>
            </div>
          </div>
        ))}
        {sending && (
          <div className="flex justify-start">
            <div className="px-3.5 py-2 rounded-2xl bg-white dark:bg-neutral-800 border border-neutral-200/80 dark:border-neutral-700/80 text-xs text-neutral-400 animate-pulse">
              AI টাইপ করছে...
            </div>
          </div>
        )}
        <div ref={messagesEndRef} />
      </div>

      {/* Selected Image Preview Pill */}
      {selectedImage && (
        <div className="px-3 py-1.5 bg-neutral-100 dark:bg-neutral-800 border-t border-neutral-200 dark:border-neutral-700 flex items-center justify-between">
          <div className="flex items-center gap-2">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={selectedImage} alt="Preview" className="w-8 h-8 rounded-md object-cover border" />
            <span className="text-[11px] text-neutral-600 dark:text-neutral-300">ছবি সংযুক্ত হয়েছে</span>
          </div>
          <button
            type="button"
            onClick={() => setSelectedImage(null)}
            className="text-neutral-400 hover:text-red-500 text-xs p-1"
          >
            ✕
          </button>
        </div>
      )}

      {/* Input Box */}
      <div className="p-2.5 bg-white dark:bg-neutral-900 border-t border-neutral-100 dark:border-neutral-800">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleSend();
          }}
          className="flex items-center gap-1.5"
        >
          <input
            type="file"
            accept="image/*"
            ref={fileInputRef}
            onChange={handleFileChange}
            className="hidden"
          />

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="p-2 rounded-xl text-xs transition cursor-pointer bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300 hover:bg-neutral-200"
            title="পণ্যের ছবি পাঠান"
          >
            📷
          </button>

          <input
            type="text"
            placeholder="আপনার প্রশ্ন লিখুন..."
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            className="flex-1 px-3 py-2 text-xs rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100 focus:outline-hidden focus:ring-2 focus:ring-blue-500"
          />

          <button
            type="button"
            onClick={toggleMic}
            className={`p-2 rounded-xl text-xs transition cursor-pointer ${
              isListening
                ? "bg-red-500 text-white animate-pulse"
                : "bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300 hover:bg-neutral-200"
            }`}
            title="মুখে বলে প্রশ্ন করুন"
          >
            🎙️
          </button>

          <button
            type="submit"
            disabled={(!inputText.trim() && !selectedImage) || sending}
            className="p-2 px-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-50 transition shadow-xs"
          >
            পাঠান
          </button>
        </form>
      </div>
    </div>
  );
}
