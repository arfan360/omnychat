"use client";

import { useState, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";

export interface ConversationItem {
  id: string;
  mode: "ai" | "human" | "ai_and_human" | "paused";
  lastMessageAt: string;
  channelType: string;
  channelName: string;
  contactName: string | null;
  contactExternalId: string;
}

interface MessageItem {
  id: string;
  senderType: "customer" | "ai" | "human" | "system";
  content: string;
  deliveryStatus: string;
  createdAt: string;
}

interface Props {
  conversations: ConversationItem[];
}

type DeleteAction =
  | { type: "conversation"; id: string; name: string }
  | { type: "clear_history"; id: string; name: string }
  | { type: "message"; id: string };

export default function InboxClient({ conversations: initialConversations }: Props) {
  const router = useRouter();
  const [convList, setConvList] = useState<ConversationItem[]>(initialConversations);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [messages, setMessages] = useState<MessageItem[]>([]);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [replyText, setReplyText] = useState("");
  const [sending, setSending] = useState(false);
  const [togglingMode, setTogglingMode] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [deleteMenuOpen, setDeleteMenuOpen] = useState(false);
  const [activeDeleteAction, setActiveDeleteAction] = useState<DeleteAction | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  // Sync if initialConversations change & auto-select only on desktop screens (>=768px)
  useEffect(() => {
    const syncTimer = window.setTimeout(() => {
      setConvList(initialConversations);
      if (!selectedId && initialConversations.length > 0) {
        if (window.innerWidth >= 768) setSelectedId(initialConversations[0].id);
      }
    }, 0);
    return () => window.clearTimeout(syncTimer);
  }, [initialConversations, selectedId]);

  const selectedConv = convList.find((c) => c.id === selectedId) ?? null;

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  };

  // Fetch messages when selectedId changes
  useEffect(() => {
    if (!selectedId) {
      const clearTimer = window.setTimeout(() => setMessages([]), 0);
      return () => window.clearTimeout(clearTimer);
    }

    let isMounted = true;
    const loadingTimer = window.setTimeout(() => setLoadingMessages(true), 0);

    fetch(`/api/inbox/messages?conversationId=${selectedId}`)
      .then((res) => res.json())
      .then((data) => {
        if (isMounted) {
          setMessages(data.messages || []);
          setLoadingMessages(false);
          setTimeout(scrollToBottom, 50);
        }
      })
      .catch(() => {
        if (isMounted) setLoadingMessages(false);
      });

    return () => {
      isMounted = false;
      window.clearTimeout(loadingTimer);
    };
  }, [selectedId]);

  const handleSendReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!replyText.trim() || !selectedId || sending) return;

    const textToSend = replyText.trim();
    setSending(true);
    setReplyText("");

    // Optimistic message update
    const optimisticMsg: MessageItem = {
      id: `temp-${Date.now()}`,
      senderType: "human",
      content: textToSend,
      deliveryStatus: "delivered",
      createdAt: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, optimisticMsg]);
    setTimeout(scrollToBottom, 50);

    try {
      const res = await fetch("/api/inbox/messages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          conversationId: selectedId,
          content: textToSend,
        }),
      });

      if (res.ok) {
        router.refresh();
      }
    } catch {
      // ignore
    } finally {
      setSending(false);
    }
  };

  const handleToggleMode = async () => {
    if (!selectedConv || togglingMode) return;
    const nextMode = selectedConv.mode === "ai" ? "human" : "ai";
    setTogglingMode(true);

    const formData = new FormData();
    formData.append("conversationId", selectedConv.id);
    formData.append("nextMode", nextMode);

    try {
      const res = await fetch("/api/inbox/mode", {
        method: "POST",
        body: formData,
      });
      if (res.ok) {
        setConvList((current) => current.map((conversation) =>
          conversation.id === selectedConv.id ? { ...conversation, mode: nextMode } : conversation
        ));
        router.refresh();
      }
    } catch {
      // ignore
    } finally {
      setTogglingMode(false);
    }
  };

  // Perform confirmed deletion
  const handleExecuteDelete = async () => {
    if (!activeDeleteAction || isDeleting) return;
    setIsDeleting(true);

    try {
      if (activeDeleteAction.type === "conversation") {
        const res = await fetch(`/api/inbox/conversations?conversationId=${activeDeleteAction.id}`, {
          method: "DELETE",
        });
        if (res.ok) {
          const nextList = convList.filter((c) => c.id !== activeDeleteAction.id);
          setConvList(nextList);
          if (selectedId === activeDeleteAction.id) {
            setSelectedId(nextList[0]?.id ?? null);
          }
          router.refresh();
        }
      } else if (activeDeleteAction.type === "clear_history") {
        const res = await fetch(`/api/inbox/messages?conversationId=${activeDeleteAction.id}`, {
          method: "DELETE",
        });
        if (res.ok) {
          setMessages([]);
          router.refresh();
        }
      } else if (activeDeleteAction.type === "message") {
        const res = await fetch(`/api/inbox/messages?messageId=${activeDeleteAction.id}`, {
          method: "DELETE",
        });
        if (res.ok) {
          setMessages((prev) => prev.filter((m) => m.id !== activeDeleteAction.id));
        }
      }
    } catch {
      alert("মুছে ফেলতে সমস্যা হয়েছে। দয়া করে আবার চেষ্টা করুন।");
    } finally {
      setIsDeleting(false);
      setActiveDeleteAction(null);
      setDeleteMenuOpen(false);
    }
  };

  const filteredConversations = convList.filter((c) => {
    const query = searchQuery.toLowerCase().trim();
    if (!query) return true;
    const name = (c.contactName || c.contactExternalId).toLowerCase();
    const channel = (c.channelName || c.channelType).toLowerCase();
    return name.includes(query) || channel.includes(query);
  });

  const getChannelIcon = (type: string) => {
    switch (type.toLowerCase()) {
      case "facebook":
      case "messenger":
        return "📘";
      case "whatsapp":
        return "🟢";
      case "instagram":
        return "📷";
      case "telegram":
        return "✈️";
      case "website_chat":
        return "💬";
      default:
        return "🌐";
    }
  };

  if (convList.length === 0) {
    return (
      <div className="text-center py-16 px-4">
        <span className="text-4xl">💬</span>
        <h3 className="text-base font-semibold text-neutral-900 dark:text-neutral-100 mt-3">
          ইনবক্স খালি (Inbox is empty)
        </h3>
        <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-1 max-w-sm mx-auto">
          কানেক্টেড ফেসবুক, হোয়াটসঅ্যাপ বা ওয়েবসাইট চ্যাটে কোনো গ্রাহক বার্তা পাঠালে তা স্বয়ংক্রিয়ভাবে এখানে চলে আসবে।
        </p>
      </div>
    );
  }

  return (
    <div className="flex h-[calc(100vh-12rem)] md:h-[calc(100vh-4rem)] border border-neutral-200 dark:border-neutral-800 rounded-2xl overflow-hidden bg-white dark:bg-neutral-900 shadow-xs relative">
      {/* Left Column: Conversation List */}
      <div
        className={`w-full md:w-80 lg:w-96 flex flex-col border-r border-neutral-200 dark:border-neutral-800 ${
          selectedId ? "hidden md:flex" : "flex"
        }`}
      >
        {/* Search header */}
        <div className="p-3 border-b border-neutral-200 dark:border-neutral-800">
          <input
            type="text"
            placeholder="Search conversations / খুঁজুন..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500/30"
          />
        </div>

        {/* List items */}
        <div className="flex-1 overflow-y-auto divide-y divide-neutral-100 dark:divide-neutral-800/60">
          {filteredConversations.map((c) => {
            const isSelected = c.id === selectedId;
            return (
              <button
                key={c.id}
                onClick={() => setSelectedId(c.id)}
                className={`w-full text-left p-3.5 flex items-start gap-3 transition cursor-pointer ${
                  isSelected
                    ? "bg-blue-50/70 dark:bg-blue-950/40"
                    : "hover:bg-neutral-50/70 dark:hover:bg-neutral-800/30"
                }`}
              >
                <div className="w-9 h-9 rounded-full bg-neutral-100 dark:bg-neutral-800 flex items-center justify-center text-base shrink-0">
                  {getChannelIcon(c.channelType)}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-1">
                    <p className="text-xs font-semibold text-neutral-900 dark:text-neutral-100 truncate">
                      {c.contactName || c.contactExternalId}
                    </p>
                    <span className="text-[10px] text-neutral-400 dark:text-neutral-500 shrink-0">
                      {new Date(c.lastMessageAt).toLocaleTimeString([], {
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 mt-1">
                    <p className="text-[11px] text-neutral-500 dark:text-neutral-400 truncate">
                      {c.channelName || c.channelType}
                    </p>
                    <span
                      className={`text-[9px] font-semibold px-2 py-0.5 rounded-full ${
                        c.mode === "ai"
                          ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300"
                          : "bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300"
                      }`}
                    >
                      {c.mode === "ai" ? "AI" : "Human"}
                    </span>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Right Column: Active Thread Viewer */}
      <div className={`flex-1 flex flex-col ${!selectedId ? "hidden md:flex" : "flex"}`}>
        {selectedConv ? (
          <>
            {/* Thread Header */}
            <div className="p-3.5 border-b border-neutral-200 dark:border-neutral-800 flex items-center justify-between bg-white dark:bg-neutral-900 gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <button
                  onClick={() => setSelectedId(null)}
                  className="md:hidden text-neutral-500 hover:text-neutral-800 dark:hover:text-neutral-200 text-base p-1.5 rounded-lg border border-neutral-200 dark:border-neutral-700"
                  aria-label="Back to conversations list"
                >
                  ←
                </button>
                <div className="w-8 h-8 rounded-full bg-neutral-100 dark:bg-neutral-800 flex items-center justify-center text-sm shrink-0">
                  {getChannelIcon(selectedConv.channelType)}
                </div>
                <div className="min-w-0">
                  <h4 className="text-xs font-semibold text-neutral-900 dark:text-neutral-100 truncate">
                    {selectedConv.contactName || selectedConv.contactExternalId}
                  </h4>
                  <p className="text-[10px] text-neutral-500 dark:text-neutral-400 capitalize truncate">
                    {selectedConv.channelName || selectedConv.channelType}
                  </p>
                </div>
              </div>

              {/* Action Controls: Mode Switch & Delete Actions */}
              <div className="flex items-center gap-1.5 shrink-0">
                {/* Mode Indicator & Switch */}
                <button
                  onClick={handleToggleMode}
                  disabled={togglingMode}
                  title="Click to toggle between AI and Human mode"
                  className={`text-[11px] px-2.5 py-1.5 rounded-lg font-medium border transition cursor-pointer flex items-center gap-1.5 ${
                    selectedConv.mode === "ai"
                      ? "bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800"
                      : "bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800"
                  }`}
                >
                  <span>{selectedConv.mode === "ai" ? "🤖 AI" : "👤 Human"}</span>
                  <span className="hidden sm:inline text-[10px] opacity-80">
                    ({selectedConv.mode === "ai" ? "হাতে নিন" : "AI দিন"})
                  </span>
                </button>

                {/* Delete / Clear History Dropdown */}
                <div className="relative">
                  <button
                    onClick={() => setDeleteMenuOpen((prev) => !prev)}
                    className="p-1.5 rounded-lg border border-neutral-200 dark:border-neutral-700 hover:bg-neutral-100 dark:hover:bg-neutral-800 text-neutral-600 dark:text-neutral-300 text-xs transition cursor-pointer flex items-center gap-1"
                    title="চ্যাট হিস্ট্রি বা কনভারসেশন মুছুন"
                  >
                    <span>🗑️</span>
                    <span className="hidden sm:inline text-[11px] font-medium text-red-600 dark:text-red-400">মুছুন</span>
                  </button>

                  {deleteMenuOpen && (
                    <>
                      <div
                        className="fixed inset-0 z-20"
                        onClick={() => setDeleteMenuOpen(false)}
                      />
                      <div className="absolute right-0 mt-1.5 w-56 bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl shadow-lg z-30 py-1 text-xs animate-in fade-in slide-in-from-top-1">
                        <button
                          onClick={() => {
                            setDeleteMenuOpen(false);
                            setActiveDeleteAction({
                              type: "clear_history",
                              id: selectedConv.id,
                              name: selectedConv.contactName || selectedConv.contactExternalId,
                            });
                          }}
                          className="w-full text-left px-3.5 py-2 hover:bg-neutral-100 dark:hover:bg-neutral-700 text-neutral-700 dark:text-neutral-200 flex items-center gap-2 transition"
                        >
                          <span>🧹</span>
                          <div>
                            <p className="font-medium">মেসেজ হিস্ট্রি ক্লিয়ার করুন</p>
                            <p className="text-[10px] text-neutral-400">কনভারসেশন রেখে মেসেজ মুছবে</p>
                          </div>
                        </button>
                        <div className="border-t border-neutral-100 dark:border-neutral-700/60 my-1" />
                        <button
                          onClick={() => {
                            setDeleteMenuOpen(false);
                            setActiveDeleteAction({
                              type: "conversation",
                              id: selectedConv.id,
                              name: selectedConv.contactName || selectedConv.contactExternalId,
                            });
                          }}
                          className="w-full text-left px-3.5 py-2 hover:bg-red-50 dark:hover:bg-red-950/40 text-red-600 dark:text-red-400 flex items-center gap-2 transition font-medium"
                        >
                          <span>🗑️</span>
                          <div>
                            <p className="font-semibold">কনভারসেশন ডিলিট করুন</p>
                            <p className="text-[10px] text-red-500/80">সম্পূর্ণ থ্রেড চিরতরে মুছে যাবে</p>
                          </div>
                        </button>
                      </div>
                    </>
                  )}
                </div>
              </div>
            </div>

            {/* Messages Body */}
            <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-neutral-50/50 dark:bg-neutral-950/40">
              {loadingMessages ? (
                <div className="flex items-center justify-center h-full text-xs text-neutral-400">
                  মেসেজ লোড হচ্ছে…
                </div>
              ) : messages.length === 0 ? (
                <div className="flex flex-col items-center justify-center h-full text-xs text-neutral-400 gap-1">
                  <span>💬</span>
                  <p>এই কনভারসেশনে কোনো মেসেজ নেই।</p>
                </div>
              ) : (
                messages.map((m) => {
                  const isCustomer = m.senderType === "customer";
                  const isAi = m.senderType === "ai";
                  const isHuman = m.senderType === "human";

                  return (
                    <div
                      key={m.id}
                      className={`flex flex-col group ${isCustomer ? "items-start" : "items-end"}`}
                    >
                      <div className="flex items-center gap-1.5 mb-1 px-1">
                        <span className="text-[10px] font-medium text-neutral-400 dark:text-neutral-500">
                          {isCustomer
                            ? "Customer"
                            : isAi
                            ? "🤖 Omnichat AI"
                            : isHuman
                            ? "👤 Store Agent"
                            : "System"}
                        </span>
                        <span className="text-[9px] text-neutral-400 dark:text-neutral-500">
                          {new Date(m.createdAt).toLocaleTimeString([], {
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </span>
                        {/* Single Message Delete Button (visible on hover or tap) */}
                        <button
                          onClick={() => setActiveDeleteAction({ type: "message", id: m.id })}
                          title="এই মেসেজটি মুছুন"
                          className="opacity-0 group-hover:opacity-100 transition-opacity p-0.5 text-neutral-400 hover:text-red-500 rounded text-[10px]"
                        >
                          🗑️
                        </button>
                      </div>

                      <div
                        className={`max-w-md rounded-2xl px-4 py-2.5 text-xs leading-relaxed shadow-xs ${
                          isCustomer
                            ? "bg-white dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100 border border-neutral-200 dark:border-neutral-700/60 rounded-tl-xs"
                            : isAi
                            ? "bg-neutral-900 dark:bg-neutral-100 text-white dark:text-neutral-900 rounded-tr-xs"
                            : "bg-blue-600 text-white rounded-tr-xs"
                        }`}
                      >
                        {m.content}
                      </div>
                    </div>
                  );
                })
              )}
              <div ref={messagesEndRef} />
            </div>

            {/* Reply Input Bar */}
            <form
              onSubmit={handleSendReply}
              className="p-3 border-t border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 flex items-center gap-2"
            >
              <input
                type="text"
                placeholder={
                  selectedConv.mode === "ai"
                    ? "মেসেজ লিখুন (পাঠালে এটি Human মোডে সুইচ হবে)…"
                    : "গ্রাহককে উত্তর লিখুন…"
                }
                value={replyText}
                onChange={(e) => setReplyText(e.target.value)}
                disabled={sending}
                className="flex-1 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 px-3.5 py-2.5 text-xs text-neutral-900 dark:text-neutral-100 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
              />
              <button
                type="submit"
                disabled={!replyText.trim() || sending}
                className="px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold disabled:opacity-40 shadow-xs transition cursor-pointer shrink-0"
              >
                {sending ? "পাঠানো হচ্ছে…" : "পাঠান (Send)"}
              </button>
            </form>
          </>
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center text-neutral-400 dark:text-neutral-500 text-xs p-6 text-center">
            <span className="text-3xl mb-2">👈</span>
            <p>চ্যাট হিস্ট্রি দেখতে বাম পাশের তালিকা থেকে একটি কনভারসেশন নির্বাচন করুন।</p>
          </div>
        )}
      </div>

      {/* Confirmation Modal for Deletion */}
      {activeDeleteAction && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in">
          <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 p-5 shadow-2xl space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-red-100 dark:bg-red-950/60 flex items-center justify-center text-lg text-red-600 shrink-0">
                🗑️
              </div>
              <div>
                <h3 className="text-sm font-bold text-neutral-900 dark:text-neutral-100">
                  {activeDeleteAction.type === "conversation"
                    ? "কনভারসেশন মুছে ফেলতে চান?"
                    : activeDeleteAction.type === "clear_history"
                    ? "সকল মেসেজ হিস্ট্রি ক্লিয়ার করবেন?"
                    : "এই মেসেজটি মুছে ফেলবেন?"}
                </h3>
                <p className="text-[11px] text-neutral-500 dark:text-neutral-400 mt-0.5">
                  {activeDeleteAction.type === "conversation"
                    ? `${activeDeleteAction.name}-এর সম্পূর্ণ কনভারসেশনটি চিরতরে মুছে ফেলা হবে।`
                    : activeDeleteAction.type === "clear_history"
                    ? "এই গ্রাহকের সাথে সকল মেসেজ মুছে যাবে, তবে কনভারসেশন লিস্টে থাকবে।"
                    : "নির্বাচিত মেসেজটি চ্যাট হিস্ট্রি থেকে স্থায়ীভাবে মুছে যাবে।"}
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-neutral-100 dark:border-neutral-800">
              <button
                type="button"
                onClick={() => setActiveDeleteAction(null)}
                disabled={isDeleting}
                className="px-3.5 py-2 rounded-xl text-xs font-medium text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition cursor-pointer"
              >
                বাতিল (Cancel)
              </button>
              <button
                type="button"
                onClick={handleExecuteDelete}
                disabled={isDeleting}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-white bg-red-600 hover:bg-red-700 disabled:opacity-50 transition cursor-pointer shadow-xs"
              >
                {isDeleting ? "মুছে ফেলা হচ্ছে…" : "হ্যাঁ, মুছে ফেলুন (Confirm)"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
