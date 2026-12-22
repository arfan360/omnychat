"use client";

import { useState, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";

export interface ConversationItem {
  id: string;
  status?: "open" | "pending" | "resolved";
  mode: "ai" | "human" | "ai_and_human" | "paused";
  lastMessageAt: string;
  assignedAgentUserId?: string | null;
  snoozeUntil?: string | null;
  channelType: string;
  channelName: string;
  contactName: string | null;
  contactExternalId: string;
}

export interface TeamMemberOption {
  userId: string;
  displayName: string;
  email: string;
  role: string;
}

interface MessageAttachment {
  type?: string;
  url?: string;
  title?: string;
  subtitle?: string;
}

interface MessageItem {
  id: string;
  senderType: "customer" | "ai" | "human" | "system";
  content: string;
  attachments?: MessageAttachment[];
  deliveryStatus: string;
  createdAt: string;
}

interface CustomerOrderSummary {
  id: string;
  orderNumber: string;
  totalAmount: string;
  status: string;
  createdAt: string | Date;
}

interface CustomerNoteSummary {
  id: string;
  noteText: string;
  createdAt: string | Date;
}

interface CustomerStatsSummary {
  successRate: number;
  riskLabel: string;
  totalOrders: number;
  deliveredCount: number;
  returnedCount: number;
}

interface CustomerProfileData {
  contact?: {
    id: string;
    displayName?: string | null;
    externalContactId?: string;
  } | null;
  orders?: CustomerOrderSummary[];
  stats?: CustomerStatsSummary;
  notes?: CustomerNoteSummary[];
  assignedAgentUserId?: string | null;
  snoozeUntil?: string | Date | null;
}

interface Props {
  conversations: ConversationItem[];
  currentUserId: string;
  teamMembers: TeamMemberOption[];
  initialSelectedId?: string | null;
}

type DeleteAction =
  | { type: "conversation"; id: string; name: string }
  | { type: "clear_history"; id: string; name: string }
  | { type: "message"; id: string };

export default function InboxClient({
  conversations: initialConversations,
  currentUserId,
  teamMembers,
  initialSelectedId = null,
}: Props) {
  const router = useRouter();
  const [convList, setConvList] = useState<ConversationItem[]>(initialConversations);
  const [selectedId, setSelectedId] = useState<string | null>(initialSelectedId);
  const [listFilter, setListFilter] = useState<"all" | "mine" | "unassigned" | "later" | "done">("all");
  const [togglingStatus, setTogglingStatus] = useState(false);
  const [serverSearchResults, setServerSearchResults] = useState<ConversationItem[] | null>(null);
  const [assignMenuOpen, setAssignMenuOpen] = useState(false);
  const [shareMenuOpen, setShareMenuOpen] = useState(false);
  const [followUpText, setFollowUpText] = useState("");
  const [followUpToast, setFollowUpToast] = useState<string | null>(null);
  const [copiedShare, setCopiedShare] = useState(false);
  const [messages, setMessages] = useState<MessageItem[]>([]);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [replyText, setReplyText] = useState("");
  const [sending, setSending] = useState(false);
  const [togglingMode, setTogglingMode] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [deleteMenuOpen, setDeleteMenuOpen] = useState(false);
  const [activeDeleteAction, setActiveDeleteAction] = useState<DeleteAction | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [showProfile, setShowProfile] = useState(false);
  const [profileData, setProfileData] = useState<CustomerProfileData | null>(null);
  const [loadingProfile, setLoadingProfile] = useState(false);
  const [snoozeMenuOpen, setSnoozeMenuOpen] = useState(false);
  const [copilotSummary, setCopilotSummary] = useState<string | null>(null);
  const [generatingDraft, setGeneratingDraft] = useState(false);
  const [newNote, setNewNote] = useState("");
  const [addingNote, setAddingNote] = useState(false);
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

  // Fetch Customer Profile (Khata) when selectedId changes
  useEffect(() => {
    if (!selectedId) {
      const resetTimer = window.setTimeout(() => setProfileData(null), 0);
      return () => window.clearTimeout(resetTimer);
    }
    let isMounted = true;
    const loadTimer = window.setTimeout(() => setLoadingProfile(true), 0);

    fetch(`/api/inbox/customer-profile?conversationId=${selectedId}`)
      .then((res) => res.json())
      .then((data: CustomerProfileData) => {
        if (!isMounted) return;
        setProfileData(data);
        setLoadingProfile(false);
      })
      .catch(() => {
        if (isMounted) setLoadingProfile(false);
      });

    return () => {
      isMounted = false;
      window.clearTimeout(loadTimer);
    };
  }, [selectedId]);

  const handleSnooze = async (hours: number) => {
    if (!selectedId) return;
    try {
      const trimmedMsg = followUpText.trim();
      if (hours > 0 && trimmedMsg) {
        const res = await fetch("/api/inbox/follow-up", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "schedule",
            conversationId: selectedId,
            hours,
            messageText: trimmedMsg,
          }),
        });
        if (res.ok) {
          const data = await res.json();
          setConvList((curr) =>
            curr.map((c) => (c.id === selectedId ? { ...c, snoozeUntil: data.snoozeUntil } : c))
          );
          setFollowUpText("");
          setFollowUpToast(`শিডিউলড (${hours} ঘণ্টা) ✓`);
          setSnoozeMenuOpen(false);
          setTimeout(() => setFollowUpToast(null), 2500);
        }
        return;
      }

      const res = await fetch("/api/inbox/snooze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ conversationId: selectedId, hours }),
      });
      if (res.ok) {
        const data = await res.json();
        setConvList((curr) =>
          curr.map((c) => (c.id === selectedId ? { ...c, snoozeUntil: data.snoozeUntil || null } : c))
        );
        setFollowUpToast(hours > 0 ? `Later: ${hours} ঘণ্টা ✓` : "Later বাতিল ✓");
        setSnoozeMenuOpen(false);
        setTimeout(() => setFollowUpToast(null), 2500);
      }
    } catch {
      setFollowUpToast("স্নুজ ব্যর্থ");
    }
  };

  const handleDispatchDueFollowUps = async () => {
    const res = await fetch("/api/inbox/follow-up", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "dispatch_due" }),
    });
    if (res.ok) {
      const data = await res.json();
      setFollowUpToast(`পাঠানো হয়েছে: ${data.sentCount || 0}`);
      setTimeout(() => setFollowUpToast(null), 3000);
      router.refresh();
    }
  };

  const handleAssignAgent = async (agentUserId: string | null) => {
    if (!selectedId) return;
    const res = await fetch("/api/inbox/assign", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        conversationId: selectedId,
        assignedAgentUserId: agentUserId,
        switchToHuman: Boolean(agentUserId),
      }),
    });
    if (res.ok) {
      const data = await res.json();
      setConvList((curr) =>
        curr.map((c) =>
          c.id === selectedId
            ? { ...c, assignedAgentUserId: agentUserId, mode: data.mode || c.mode }
            : c
        )
      );
      setAssignMenuOpen(false);
      setFollowUpToast(agentUserId ? `ট্রান্সফার: ${data.assigneeName} ✓` : "অ্যাসাইন বাতিল ✓");
      setTimeout(() => setFollowUpToast(null), 2500);
    }
  };

  const buildShareText = () => {
    if (!selectedConv) return "";
    const customer = selectedConv.contactName || selectedConv.contactExternalId;
    const link = typeof window !== "undefined" ? `${window.location.origin}/inbox?c=${selectedConv.id}` : `/inbox?c=${selectedConv.id}`;
    const lastMsgs = messages.slice(-2).map((m) => `${m.senderType === "customer" ? "গ্রাহক" : "উত্তর"}: ${m.content.slice(0, 120)}`).join("\n");
    return `কাস্টমার: ${customer} (${selectedConv.channelType})\n${copilotSummary ? `সারাংশ: ${copilotSummary}\n` : ""}${lastMsgs ? `${lastMsgs}\n` : ""}চ্যাট লিংক: ${link}`;
  };

  const handleCopyShare = async () => {
    try {
      await navigator.clipboard.writeText(buildShareText());
      setCopiedShare(true);
      setTimeout(() => setCopiedShare(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleCopilotDraft = async () => {
    if (!selectedId || generatingDraft) return;
    setGeneratingDraft(true);
    try {
      const res = await fetch("/api/inbox/copilot", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ conversationId: selectedId, action: "draft_reply" }),
      });
      const data = await res.json();
      if (data.result) {
        setReplyText(data.result);
      }
    } catch {
      alert("ড্রাফট তৈরি সম্ভব হয়নি।");
    } finally {
      setGeneratingDraft(false);
    }
  };

  const handleCopilotSummarize = async () => {
    if (!selectedId) return;
    try {
      const res = await fetch("/api/inbox/copilot", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ conversationId: selectedId, action: "summarize" }),
      });
      const data = await res.json();
      if (data.result) {
        setCopilotSummary(data.result);
      }
    } catch {
      alert("সারাংশ তৈরি করা যায়নি।");
    }
  };

  const handleAddNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newNote.trim() || !profileData?.contact?.id || addingNote) return;
    setAddingNote(true);
    try {
      const res = await fetch("/api/inbox/customer-profile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ contactId: profileData.contact.id, noteText: newNote.trim() }),
      });
      const data = await res.json();
      if (data.success && data.note) {
        setProfileData((prev) => (prev ? {
          ...prev,
          notes: [data.note, ...(prev.notes || [])],
        } : null));
        setNewNote("");
      }
    } catch {
      alert("নোট সেভ করতে সমস্যা হয়েছে।");
    } finally {
      setAddingNote(false);
    }
  };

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
    const tempId = `temp-${Date.now()}`;
    const optimisticMsg: MessageItem = {
      id: tempId,
      senderType: "human",
      content: textToSend,
      deliveryStatus: "queued",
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

      const data = await res.json().catch(() => ({}));
      if (res.ok && data.message) {
        setMessages((prev) => prev.map((m) => (m.id === tempId ? data.message : m)));
        if (data.delivered === false) {
          setFollowUpToast(`⚠️ আউটবাউন্ড ব্যর্থ: ${String(data.sendError || "").slice(0, 60)}`);
          setTimeout(() => setFollowUpToast(null), 4500);
        }
        router.refresh();
      } else {
        setMessages((prev) => prev.map((m) => (m.id === tempId ? { ...m, deliveryStatus: "failed" } : m)));
      }
    } catch {
      setMessages((prev) => prev.map((m) => (m.id === tempId ? { ...m, deliveryStatus: "failed" } : m)));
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

  // Debounced server-side search across contact name, phone, order number, and message body
  useEffect(() => {
    const q = searchQuery.trim();
    if (q.length < 2) {
      return;
    }
    const timer = window.setTimeout(async () => {
      try {
        const res = await fetch(`/api/inbox/conversations?q=${encodeURIComponent(q)}&status=all`);
        const data = await res.json();
        if (res.ok && Array.isArray(data.conversations)) {
          setServerSearchResults(
            data.conversations.map((c: ConversationItem) => ({
              ...c,
              lastMessageAt: typeof c.lastMessageAt === "string" ? c.lastMessageAt : new Date(c.lastMessageAt).toISOString(),
            }))
          );
        }
      } catch {
        // Fallback to local filter cleanly
      }
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchQuery]);

  const handleToggleResolved = async () => {
    if (!selectedConv) return;
    const nextStatus = selectedConv.status === "resolved" ? "open" : "resolved";
    setTogglingStatus(true);
    try {
      const res = await fetch("/api/inbox/mode", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ conversationId: selectedConv.id, status: nextStatus }),
      });
      if (res.ok) {
        setConvList((prev) =>
          prev.map((c) => (c.id === selectedConv.id ? { ...c, status: nextStatus } : c))
        );
      }
    } finally {
      setTogglingStatus(false);
    }
  };

  const openList = convList.filter((c) => c.status !== "resolved");
  const doneCount = convList.filter((c) => c.status === "resolved").length;
  const mineCount = openList.filter((c) => c.assignedAgentUserId === currentUserId).length;
  const unassignedCount = openList.filter((c) => !c.assignedAgentUserId).length;
  const laterCount = openList.filter((c) => Boolean(c.snoozeUntil)).length;

  const baseList = serverSearchResults !== null ? serverSearchResults : convList;
  const filteredConversations = baseList.filter((c) => {
    if (serverSearchResults === null) {
      if (listFilter === "done") return c.status === "resolved";
      if (c.status === "resolved") return false;
      if (listFilter === "mine" && c.assignedAgentUserId !== currentUserId) return false;
      if (listFilter === "unassigned" && c.assignedAgentUserId) return false;
      if (listFilter === "later" && !c.snoozeUntil) return false;
    }
    if (serverSearchResults !== null) return true;
    const query = searchQuery.toLowerCase().trim();
    if (!query) return true;
    const name = (c.contactName || c.contactExternalId).toLowerCase();
    const channel = (c.channelName || c.channelType).toLowerCase();
    return name.includes(query) || channel.includes(query);
  });

  const getAssigneeLabel = (userId?: string | null) => {
    if (!userId) return null;
    return teamMembers.find((m) => m.userId === userId)?.displayName || "Agent";
  };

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
        {/* Search header & compact filter tabs */}
        <div className="p-3 border-b border-neutral-200 dark:border-neutral-800 space-y-2">
          <input
            type="text"
            placeholder="নাম, ফোন, অর্ডার নং বা মেসেজ খুঁজুন..."
            value={searchQuery}
            onChange={(e) => {
              const val = e.target.value;
              setSearchQuery(val);
              if (val.trim().length < 2) setServerSearchResults(null);
            }}
            className="w-full rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500/30"
          />
          <div className="flex items-center gap-1 overflow-x-auto text-[10px]">
            {(
              [
                { id: "all", label: `সব (${openList.length})` },
                { id: "mine", label: `আমার (${mineCount})` },
                { id: "unassigned", label: `খালি (${unassignedCount})` },
                { id: "later", label: `⏰ (${laterCount})` },
                { id: "done", label: `✓ Done (${doneCount})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setListFilter(tab.id)}
                className={`px-2 py-1 rounded-full font-semibold whitespace-nowrap cursor-pointer transition ${
                  listFilter === tab.id
                    ? "bg-neutral-900 dark:bg-white text-white dark:text-neutral-900"
                    : "bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400 hover:bg-neutral-200"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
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
                      {getAssigneeLabel(c.assignedAgentUserId) ? ` • @${getAssigneeLabel(c.assignedAgentUserId)}` : ""}
                    </p>
                    <div className="flex items-center gap-1 shrink-0">
                      {c.snoozeUntil && (
                        <span className="text-[9px] font-semibold px-1.5 py-0.5 rounded-full bg-indigo-100 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
                          ⏰
                        </span>
                      )}
                      <span
                        className={`text-[9px] font-semibold px-2 py-0.5 rounded-full ${
                          c.mode === "ai"
                            ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300"
                            : c.mode === "paused"
                            ? "bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300"
                            : "bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300"
                        }`}
                      >
                        {c.mode === "ai" ? "AI" : c.mode === "paused" ? "Paused" : "Human"}
                      </span>
                    </div>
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

              {/* Action Controls: Done / Mode Switch & Delete Actions */}
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  onClick={handleToggleResolved}
                  disabled={togglingStatus}
                  title={selectedConv.status === "resolved" ? "Reopen chat" : "Mark as Done"}
                  className={`text-[11px] px-2 py-1.5 rounded-lg font-medium border transition cursor-pointer flex items-center gap-1 ${
                    selectedConv.status === "resolved"
                      ? "bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-800"
                      : "bg-neutral-50 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300 border-neutral-200 dark:border-neutral-700 hover:bg-emerald-50 hover:text-emerald-700"
                  }`}
                >
                  <span>{selectedConv.status === "resolved" ? "↩️" : "✓"}</span>
                  <span className="hidden sm:inline">{selectedConv.status === "resolved" ? "Reopen" : "Done"}</span>
                </button>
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

                {/* Assign / Transfer to Team Member */}
                <div className="relative">
                  <button
                    onClick={() => {
                      setAssignMenuOpen((prev) => !prev);
                      setShareMenuOpen(false);
                      setSnoozeMenuOpen(false);
                    }}
                    className="p-1.5 rounded-lg border border-neutral-200 dark:border-neutral-700 hover:bg-neutral-100 dark:hover:bg-neutral-800 text-neutral-700 dark:text-neutral-200 text-xs transition cursor-pointer flex items-center gap-1"
                    title="টিম মেম্বারের কাছে ট্রান্সফার করুন"
                  >
                    <span>👤</span>
                    <span className="hidden lg:inline text-[11px] font-medium max-w-20 truncate">
                      {getAssigneeLabel(selectedConv.assignedAgentUserId) || "Assign"}
                    </span>
                  </button>
                  {assignMenuOpen && (
                    <>
                      <div className="fixed inset-0 z-20" onClick={() => setAssignMenuOpen(false)} />
                      <div className="absolute right-0 mt-1.5 w-52 bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl shadow-lg z-30 py-1 text-xs">
                        <p className="px-3 py-1 text-[10px] font-bold text-neutral-400">এজেন্ট নির্বাচন করুন</p>
                        {teamMembers.map((m) => (
                          <button
                            key={m.userId}
                            type="button"
                            onClick={() => void handleAssignAgent(m.userId)}
                            className={`w-full text-left px-3 py-1.5 hover:bg-neutral-100 dark:hover:bg-neutral-700 flex items-center justify-between ${
                              selectedConv.assignedAgentUserId === m.userId ? "font-bold text-blue-600" : ""
                            }`}
                          >
                            <span className="truncate">{m.displayName}</span>
                            <span className="text-[9px] text-neutral-400 uppercase">{m.role}</span>
                          </button>
                        ))}
                        <button
                          type="button"
                          onClick={() => void handleAssignAgent(null)}
                          className="w-full text-left px-3 py-1.5 text-neutral-500 hover:bg-neutral-100 dark:hover:bg-neutral-700 border-t border-neutral-100 dark:border-neutral-700"
                        >
                          ✕ অনির্ধারিত রাখুন
                        </button>
                      </div>
                    </>
                  )}
                </div>

                {/* External Forward / Share Handoff */}
                <div className="relative">
                  <button
                    onClick={() => {
                      setShareMenuOpen((prev) => !prev);
                      setAssignMenuOpen(false);
                      setSnoozeMenuOpen(false);
                    }}
                    className="p-1.5 rounded-lg border border-neutral-200 dark:border-neutral-700 hover:bg-neutral-100 dark:hover:bg-neutral-800 text-neutral-600 dark:text-neutral-300 text-xs transition cursor-pointer"
                    title="WhatsApp/Telegram বা লিংকে শেয়ার করুন"
                  >
                    ↗️
                  </button>
                  {shareMenuOpen && (
                    <>
                      <div className="fixed inset-0 z-20" onClick={() => setShareMenuOpen(false)} />
                      <div className="absolute right-0 mt-1.5 w-60 bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl shadow-lg z-30 p-2 space-y-1.5 text-xs">
                        <p className="px-1 text-[10px] font-bold text-neutral-400">বাইরে ফরোয়ার্ড / শেয়ার</p>
                        <button
                          type="button"
                          onClick={() => void handleCopyShare()}
                          className="w-full text-left px-2.5 py-1.5 rounded-lg bg-neutral-100 dark:bg-neutral-700 hover:bg-neutral-200 font-semibold cursor-pointer"
                        >
                          {copiedShare ? "✅ কপি হয়েছে!" : "📋 সারাংশ ও লিংক কপি"}
                        </button>
                        <a
                          href={`https://wa.me/?text=${encodeURIComponent(buildShareText())}`}
                          target="_blank"
                          rel="noreferrer"
                          className="block px-2.5 py-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 font-semibold"
                        >
                          🟢 WhatsApp-এ পাঠান
                        </a>
                        <a
                          href={`https://t.me/share/url?text=${encodeURIComponent(buildShareText())}`}
                          target="_blank"
                          rel="noreferrer"
                          className="block px-2.5 py-1.5 rounded-lg bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300 font-semibold"
                        >
                          ✈️ Telegram-এ পাঠান
                        </a>
                        <p className="text-[9px] text-neutral-400 px-1 leading-tight">
                          Meta ব্যক্তিগত FB আইডিতে অটো-DM অনুমোদন করে না; লিংক কপি করে Messenger-এ দিন।
                        </p>
                      </div>
                    </>
                  )}
                </div>

                {/* Later (Snooze + Scheduled Follow-up Message) Dropdown */}
                <div className="relative">
                  <button
                    onClick={() => {
                      setSnoozeMenuOpen((prev) => !prev);
                      setAssignMenuOpen(false);
                      setShareMenuOpen(false);
                    }}
                    className={`p-1.5 rounded-lg border text-xs transition cursor-pointer flex items-center gap-1 ${
                      selectedConv.snoozeUntil
                        ? "border-indigo-300 bg-indigo-50 text-indigo-700 dark:bg-indigo-950/40 dark:text-indigo-300 dark:border-indigo-800"
                        : "border-neutral-200 dark:border-neutral-700 hover:bg-neutral-100 dark:hover:bg-neutral-800 text-neutral-600 dark:text-neutral-300"
                    }`}
                    title="Later / ফলো-আপ মেসেজ শিডিউল"
                  >
                    <span>⏰</span>
                    <span className="hidden sm:inline text-[11px] font-medium">Later</span>
                  </button>

                  {snoozeMenuOpen && (
                    <>
                      <div className="fixed inset-0 z-20" onClick={() => setSnoozeMenuOpen(false)} />
                      <div className="absolute right-0 mt-1.5 w-64 bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl shadow-lg z-30 p-2.5 text-xs space-y-2">
                        <p className="text-[10px] font-bold text-neutral-400">পরে ফলো-আপ / শিডিউল মেসেজ</p>
                        <input
                          type="text"
                          value={followUpText}
                          onChange={(e) => setFollowUpText(e.target.value)}
                          placeholder="ঐচ্ছিক মেসেজ (সময় হলে যাবে)…"
                          className="w-full rounded-lg border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-900 px-2.5 py-1.5 text-[11px]"
                        />
                        <div className="grid grid-cols-3 gap-1">
                          <button onClick={() => void handleSnooze(1)} className="px-2 py-1.5 rounded-lg bg-neutral-100 dark:bg-neutral-700 hover:bg-blue-50 text-[10px] font-semibold cursor-pointer">
                            ১ ঘণ্টা
                          </button>
                          <button onClick={() => void handleSnooze(3)} className="px-2 py-1.5 rounded-lg bg-neutral-100 dark:bg-neutral-700 hover:bg-blue-50 text-[10px] font-semibold cursor-pointer">
                            ৩ ঘণ্টা
                          </button>
                          <button onClick={() => void handleSnooze(24)} className="px-2 py-1.5 rounded-lg bg-neutral-100 dark:bg-neutral-700 hover:bg-blue-50 text-[10px] font-semibold cursor-pointer">
                            আগামীকাল
                          </button>
                        </div>
                        <div className="flex items-center justify-between pt-1.5 border-t border-neutral-100 dark:border-neutral-700">
                          <button onClick={() => void handleDispatchDueFollowUps()} className="text-[10px] font-semibold text-blue-600 hover:underline cursor-pointer">
                            📤 সময় হওয়াগুলো পাঠান
                          </button>
                          <button onClick={() => void handleSnooze(0)} className="text-[10px] text-red-500 hover:underline cursor-pointer">
                            বাতিল
                          </button>
                        </div>
                      </div>
                    </>
                  )}
                </div>

                {/* Customer 360 Khata Sidebar Toggle */}
                <button
                  onClick={() => setShowProfile((prev) => !prev)}
                  className={`p-1.5 rounded-lg border transition cursor-pointer flex items-center gap-1 ${
                    showProfile
                      ? "bg-blue-50 dark:bg-blue-950/40 text-blue-600 border-blue-200 dark:border-blue-800 font-bold"
                      : "border-neutral-200 dark:border-neutral-700 hover:bg-neutral-100 dark:hover:bg-neutral-800 text-neutral-600 dark:text-neutral-300"
                  }`}
                  title="গ্রাহকের খাতা (অর্ডার, নোট ও কুরিয়ার ট্র্যাকিং)"
                >
                  <span>📋</span>
                  <span className="hidden sm:inline text-[11px]">খাতা</span>
                </button>
              </div>
            </div>

            {followUpToast && (
              <div className="px-3 py-1.5 bg-blue-50 dark:bg-blue-950/50 border-b border-blue-200 dark:border-blue-800 text-[11px] font-semibold text-blue-700 dark:text-blue-200 text-center">
                {followUpToast}
              </div>
            )}

            {/* Main Chat + Customer 360 Container */}
            <div className="flex-1 flex overflow-hidden">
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
                          className={`max-w-md rounded-2xl px-4 py-2.5 text-xs leading-relaxed shadow-xs space-y-2 ${
                            isCustomer
                              ? "bg-white dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100 border border-neutral-200 dark:border-neutral-700/60 rounded-tl-xs"
                              : isAi
                              ? "bg-neutral-900 dark:bg-neutral-100 text-white dark:text-neutral-900 rounded-tr-xs"
                              : "bg-blue-600 text-white rounded-tr-xs"
                          }`}
                        >
                          {Array.isArray(m.attachments) && m.attachments.some((a) => a.type === "image" && a.url && /^https?:|^data:/i.test(a.url)) && (
                            <div className="grid grid-cols-2 gap-1.5">
                              {m.attachments
                                .filter((a) => a.type === "image" && a.url && /^https?:|^data:/i.test(a.url))
                                .slice(0, 6)
                                .map((a, idx) => (
                                  <div key={idx} className="rounded-lg overflow-hidden bg-black/10">
                                    {/* eslint-disable-next-line @next/next/no-img-element */}
                                    <img src={a.url} alt={a.title || "Attachment"} className="w-full h-24 object-cover" />
                                    {a.title && <p className="text-[9px] px-1.5 py-0.5 truncate opacity-90">{a.title}</p>}
                                  </div>
                                ))}
                            </div>
                          )}
                          <p className="whitespace-pre-wrap">{m.content}</p>
                          {!isCustomer && m.deliveryStatus === "failed" && (
                            <span className="inline-block text-[9px] px-1.5 py-0.5 rounded bg-red-500/20 text-red-100 font-semibold">
                              ⚠️ চ্যানেলে পাঠানো যায়নি
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
                <div ref={messagesEndRef} />
              </div>

              {/* Customer 360 Khata Sidebar Panel */}
              {showProfile && (
                <div className="w-72 lg:w-80 border-l border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 overflow-y-auto space-y-4 text-xs animate-in slide-in-from-right-2">
                  <div className="flex items-center justify-between border-b border-neutral-100 dark:border-neutral-800 pb-2">
                    <h4 className="font-bold text-neutral-900 dark:text-neutral-100 flex items-center gap-1.5">
                      <span>📋</span>
                      <span>গ্রাহকের খাতা (Profile)</span>
                    </h4>
                    <button onClick={() => setShowProfile(false)} className="text-neutral-400 hover:text-neutral-700 cursor-pointer">✕</button>
                  </div>

                  {loadingProfile ? (
                    <p className="text-neutral-400 text-center py-6">লোড হচ্ছে…</p>
                  ) : (
                    <>
                      {/* Delivery Success Rate & Fraud Score */}
                      {profileData?.stats && (
                        <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-800/40 p-3 space-y-1.5">
                          <div className="flex items-center justify-between">
                            <span className="font-bold text-neutral-700 dark:text-neutral-300">ডেলিভারি সাকসেস রেট</span>
                            <span className={`font-bold font-mono text-sm ${profileData.stats.successRate >= 80 ? "text-emerald-600" : "text-amber-600"}`}>
                              {profileData.stats.successRate}%
                            </span>
                          </div>
                          <p className="text-[11px] text-neutral-500 leading-tight">{profileData.stats.riskLabel}</p>
                          <div className="flex justify-between text-[10px] text-neutral-400 pt-1.5 border-t border-neutral-200 dark:border-neutral-700">
                            <span>অর্ডার: {profileData.stats.totalOrders}</span>
                            <span>সফল: {profileData.stats.deliveredCount}</span>
                            <span>রিটার্ন: {profileData.stats.returnedCount}</span>
                          </div>
                        </div>
                      )}

                      {/* Past Orders */}
                      <div className="space-y-2">
                        <p className="font-bold text-neutral-700 dark:text-neutral-300">অর্ডার হিস্ট্রি ({profileData?.orders?.length || 0})</p>
                        {profileData?.orders?.length === 0 ? (
                          <p className="text-neutral-400 text-[11px]">কোনো পূর্ববর্তী অর্ডার নেই।</p>
                        ) : (
                          <div className="space-y-1.5 max-h-40 overflow-y-auto">
                            {profileData?.orders?.map((ord: CustomerOrderSummary) => (
                              <div key={ord.id} className="p-2 rounded-lg border border-neutral-200 dark:border-neutral-700/60 bg-neutral-50 dark:bg-neutral-800/60 space-y-0.5">
                                <div className="flex items-center justify-between font-mono">
                                  <span className="font-bold text-[11px] text-blue-600 dark:text-blue-400">{ord.orderNumber}</span>
                                  <span className="font-bold text-neutral-900 dark:text-neutral-100">৳{ord.totalAmount}</span>
                                </div>
                                <div className="flex items-center justify-between text-[10px] text-neutral-400">
                                  <span>{new Date(ord.createdAt).toLocaleDateString("bn-BD")}</span>
                                  <span className="capitalize">{ord.status}</span>
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>

                      {/* Team Internal Notes */}
                      <div className="space-y-2 border-t border-neutral-100 dark:border-neutral-800 pt-3">
                        <p className="font-bold text-neutral-700 dark:text-neutral-300">টিমের অভ্যন্তরীণ নোট</p>
                        <form onSubmit={handleAddNote} className="flex gap-1.5">
                          <input
                            type="text"
                            placeholder="নোট লিখুন..."
                            value={newNote}
                            onChange={(e) => setNewNote(e.target.value)}
                            className="flex-1 rounded-lg border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 px-2.5 py-1.5 text-[11px]"
                          />
                          <button
                            type="submit"
                            disabled={addingNote || !newNote.trim()}
                            className="px-2.5 py-1.5 rounded-lg bg-blue-600 text-white font-bold text-[11px] disabled:opacity-40 cursor-pointer"
                          >
                            যোগ
                          </button>
                        </form>

                        <div className="space-y-1 max-h-32 overflow-y-auto">
                          {profileData?.notes?.map((n: CustomerNoteSummary) => (
                            <div key={n.id} className="p-2 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/40 text-[11px] text-amber-900 dark:text-amber-200">
                              <p>{n.noteText}</p>
                              <span className="text-[9px] text-neutral-400 block mt-0.5">{new Date(n.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    </>
                  )}
                </div>
              )}
            </div>

            {/* AI Copilot & Summary Bar */}
            {copilotSummary && (
              <div className="mx-3 my-1 p-2.5 rounded-xl bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 flex items-start justify-between text-xs text-blue-900 dark:text-blue-200 animate-in fade-in">
                <div className="flex items-start gap-2">
                  <span className="text-sm">📝</span>
                  <div>
                    <span className="font-bold">সারাংশ: </span>
                    <span>{copilotSummary}</span>
                  </div>
                </div>
                <button onClick={() => setCopilotSummary(null)} className="text-neutral-400 hover:text-neutral-700 ml-2 cursor-pointer">✕</button>
              </div>
            )}

            {/* Copilot Action Toolbar */}
            <div className="px-3 pt-2 bg-white dark:bg-neutral-900 flex items-center gap-2 border-t border-neutral-100 dark:border-neutral-800">
              <button
                type="button"
                onClick={handleCopilotDraft}
                disabled={generatingDraft}
                className="px-2.5 py-1 rounded-lg bg-neutral-100 dark:bg-neutral-800 hover:bg-blue-50 dark:hover:bg-blue-950/50 text-[11px] font-semibold text-neutral-700 dark:text-neutral-300 hover:text-blue-600 transition flex items-center gap-1 cursor-pointer disabled:opacity-50"
              >
                <svg className="w-3.5 h-3.5 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" /></svg>
                <span>{generatingDraft ? "তৈরি হচ্ছে…" : "AI ড্রাফট রিপ্লাই"}</span>
              </button>

              <button
                type="button"
                onClick={handleCopilotSummarize}
                className="px-2.5 py-1 rounded-lg bg-neutral-100 dark:bg-neutral-800 hover:bg-neutral-200 text-[11px] font-semibold text-neutral-600 dark:text-neutral-400 transition flex items-center gap-1 cursor-pointer"
              >
                <span>📝</span>
                <span>সারাংশ</span>
              </button>

              <span className="text-[10px] text-neutral-400 ml-auto hidden sm:inline">
                টিপস: চ্যাটে শুধু ডট (.) দিলে এআই বন্ধ হয়
              </span>
            </div>

            {/* Reply Input Bar */}
            <form
              onSubmit={handleSendReply}
              className="p-3 bg-white dark:bg-neutral-900 flex items-center gap-2"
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
