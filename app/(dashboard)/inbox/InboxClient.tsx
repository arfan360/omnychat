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

export default function InboxClient({ conversations }: Props) {
  const router = useRouter();
  const [selectedId, setSelectedId] = useState<string | null>(conversations[0]?.id ?? null);
  const [messages, setMessages] = useState<MessageItem[]>([]);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [replyText, setReplyText] = useState("");
  const [sending, setSending] = useState(false);
  const [togglingMode, setTogglingMode] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const selectedConv = conversations.find((c) => c.id === selectedId) ?? null;

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  };

  // Fetch messages when selectedId changes
  useEffect(() => {
    if (!selectedId) {
      setMessages([]);
      return;
    }

    let isMounted = true;
    setLoadingMessages(true);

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
        selectedConv.mode = nextMode;
        router.refresh();
      }
    } catch {
      // ignore
    } finally {
      setTogglingMode(false);
    }
  };

  const filteredConversations = conversations.filter((c) => {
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

  if (conversations.length === 0) {
    return (
      <div className="text-center py-16 px-4">
        <span className="text-4xl">💬</span>
        <h3 className="text-base font-semibold text-neutral-900 dark:text-neutral-100 mt-3">
          Inbox is empty
        </h3>
        <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-1 max-w-sm mx-auto">
          Once you connect a channel or test the Website Chat widget, customer conversations will appear here automatically.
        </p>
      </div>
    );
  }

  return (
    <div className="flex h-[calc(100vh-5rem)] md:h-[calc(100vh-4rem)] border border-neutral-200 dark:border-neutral-800 rounded-2xl overflow-hidden bg-white dark:bg-neutral-900 shadow-xs">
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
            placeholder="Search conversations..."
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
            <div className="p-3.5 border-b border-neutral-200 dark:border-neutral-800 flex items-center justify-between bg-white dark:bg-neutral-900">
              <div className="flex items-center gap-3">
                <button
                  onClick={() => setSelectedId(null)}
                  className="md:hidden text-neutral-500 hover:text-neutral-700 text-sm p-1"
                >
                  ←
                </button>
                <div className="w-8 h-8 rounded-full bg-neutral-100 dark:bg-neutral-800 flex items-center justify-center text-sm">
                  {getChannelIcon(selectedConv.channelType)}
                </div>
                <div>
                  <h4 className="text-xs font-semibold text-neutral-900 dark:text-neutral-100">
                    {selectedConv.contactName || selectedConv.contactExternalId}
                  </h4>
                  <p className="text-[10px] text-neutral-500 dark:text-neutral-400 capitalize">
                    {selectedConv.channelName || selectedConv.channelType} · {selectedConv.contactExternalId}
                  </p>
                </div>
              </div>

              {/* Take over / Return to AI toggle */}
              <div className="flex items-center gap-2">
                <span
                  className={`text-[10px] font-semibold px-2.5 py-1 rounded-full ${
                    selectedConv.mode === "ai"
                      ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300"
                      : "bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300"
                  }`}
                >
                  {selectedConv.mode === "ai" ? "🤖 AI Responding" : "👤 Human Agent Active"}
                </span>
                <button
                  onClick={handleToggleMode}
                  disabled={togglingMode}
                  className="text-xs px-3 py-1 rounded-lg border border-neutral-200 dark:border-neutral-700 hover:bg-neutral-50 dark:hover:bg-neutral-800 text-neutral-700 dark:text-neutral-200 font-medium transition cursor-pointer"
                >
                  {selectedConv.mode === "ai" ? "Take over (হাতে নিন)" : "Return to AI (AI-কে দিন)"}
                </button>
              </div>
            </div>

            {/* Messages Body */}
            <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-neutral-50/50 dark:bg-neutral-950/40">
              {loadingMessages ? (
                <div className="flex items-center justify-center h-full text-xs text-neutral-400">
                  Loading conversation history…
                </div>
              ) : messages.length === 0 ? (
                <div className="flex items-center justify-center h-full text-xs text-neutral-400">
                  No messages recorded in this conversation yet.
                </div>
              ) : (
                messages.map((m) => {
                  const isCustomer = m.senderType === "customer";
                  const isAi = m.senderType === "ai";
                  const isHuman = m.senderType === "human";

                  return (
                    <div
                      key={m.id}
                      className={`flex flex-col ${isCustomer ? "items-start" : "items-end"}`}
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
                    ? "Type a message (will switch conversation to Human mode)…"
                    : "Type your reply to customer…"
                }
                value={replyText}
                onChange={(e) => setReplyText(e.target.value)}
                disabled={sending}
                className="flex-1 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 px-3.5 py-2.5 text-xs text-neutral-900 dark:text-neutral-100 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
              />
              <button
                type="submit"
                disabled={!replyText.trim() || sending}
                className="px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold disabled:opacity-40 shadow-xs transition cursor-pointer"
              >
                {sending ? "Sending…" : "Send (পাঠান)"}
              </button>
            </form>
          </>
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center text-neutral-400 dark:text-neutral-500 text-xs">
            <span className="text-3xl mb-2">👈</span>
            Select a conversation from the list to view the chat history.
          </div>
        )}
      </div>
    </div>
  );
}
