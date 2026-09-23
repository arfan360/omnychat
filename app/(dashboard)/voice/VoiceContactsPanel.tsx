"use client";

import { useState, useEffect, useTransition } from "react";
import { useRouter } from "next/navigation";

export interface VoiceContact {
  id: string;
  name: string;
  phoneNumber: string;
  aliases: string[];
  relationship?: string | null;
  notes?: string | null;
  preferredCallingMode: "computer" | "android" | "both";
  preferredDeviceId?: string | null;
  deviceName?: string | null;
  callCount: number;
  lastCalledAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

interface Props {
  initialContacts?: VoiceContact[];
}

export default function VoiceContactsPanel({ initialContacts = [] }: Props) {
  const [contacts, setContacts] = useState<VoiceContact[]>(initialContacts);
  const [searchQuery, setSearchQuery] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [showModal, setShowModal] = useState(false);
  const [editingContact, setEditingContact] = useState<VoiceContact | null>(null);

  // Form State
  const [formName, setFormName] = useState("");
  const [formPhone, setFormPhone] = useState("");
  const [formAliases, setFormAliases] = useState("");
  const [formRelationship, setFormRelationship] = useState("");
  const [formNotes, setFormNotes] = useState("");
  const [formCallingMode, setFormCallingMode] = useState<"android" | "computer" | "both">("android");
  const [isSaving, setIsSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Calling feedback state
  const [callingId, setCallingId] = useState<string | null>(null);
  const [callStatusMessage, setCallStatusMessage] = useState<{ text: string; type: "success" | "error" } | null>(null);

  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  const fetchContacts = async (query = "") => {
    setIsLoading(true);
    try {
      const res = await fetch(`/api/voice/contacts${query ? `?q=${encodeURIComponent(query)}` : ""}`);
      if (res.ok) {
        const data = await res.json();
        setContacts(data.contacts || []);
      }
    } catch (err) {
      console.error("Failed to load contacts:", err);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchContacts(searchQuery);

    const handleUpdated = () => {
      fetchContacts(searchQuery);
    };

    if (typeof window !== "undefined") {
      window.addEventListener("voice-contacts-updated", handleUpdated);
    }
    return () => {
      if (typeof window !== "undefined") {
        window.removeEventListener("voice-contacts-updated", handleUpdated);
      }
    };
  }, [searchQuery]);

  const openAddModal = () => {
    setEditingContact(null);
    setFormName("");
    setFormPhone("");
    setFormAliases("");
    setFormRelationship("");
    setFormNotes("");
    setFormCallingMode("android");
    setFormError(null);
    setShowModal(true);
  };

  const openEditModal = (contact: VoiceContact) => {
    setEditingContact(contact);
    setFormName(contact.name);
    setFormPhone(contact.phoneNumber);
    setFormAliases(contact.aliases?.join(", ") || "");
    setFormRelationship(contact.relationship || "");
    setFormNotes(contact.notes || "");
    setFormCallingMode(contact.preferredCallingMode || "android");
    setFormError(null);
    setShowModal(true);
  };

  const handleSaveContact = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!formName.trim()) {
      setFormError("কন্টাক্টের নাম লিখুন");
      return;
    }
    if (!formPhone.trim()) {
      setFormError("ফোন নম্বর লিখুন");
      return;
    }

    const aliasesArray = formAliases
      .split(/[,،]+/)
      .map((a) => a.trim())
      .filter((a) => a.length > 0);

    setIsSaving(true);
    try {
      const url = "/api/voice/contacts";
      const method = editingContact ? "PATCH" : "POST";
      const payload = {
        ...(editingContact ? { id: editingContact.id } : {}),
        name: formName.trim(),
        phoneNumber: formPhone.trim(),
        aliases: aliasesArray,
        relationship: formRelationship.trim() || null,
        notes: formNotes.trim() || null,
        preferredCallingMode: formCallingMode,
      };

      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || "সংরক্ষণ করতে ব্যর্থ হয়েছে");
      }

      setShowModal(false);
      fetchContacts(searchQuery);
      startTransition(() => {
        router.refresh();
      });
    } catch (err: unknown) {
      setFormError(err instanceof Error ? err.message : "সংরক্ষণ করতে ব্যর্থ হয়েছে");
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteContact = async (id: string, name: string) => {
    if (!confirm(`আপনি কি "${name}" কন্টাক্টটি মুছে ফেলতে চান?`)) return;

    try {
      const res = await fetch(`/api/voice/contacts?id=${id}`, { method: "DELETE" });
      if (res.ok) {
        setContacts((prev) => prev.filter((c) => c.id !== id));
        startTransition(() => router.refresh());
      } else {
        alert("কন্টাক্ট ডিলিট করা যায়নি");
      }
    } catch {
      alert("নেটওয়ার্ক ত্রুটি");
    }
  };

  const handleQuickCall = async (contact: VoiceContact) => {
    setCallingId(contact.id);
    setCallStatusMessage(null);

    try {
      const res = await fetch("/api/voice/dispatcher", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          query: `${contact.name} কে কল দাও`,
          autoExecute: true,
          callingMode: contact.preferredCallingMode || "android",
        }),
      });

      const data = await res.json();

      if (res.ok && data.status === "scheduled") {
        setCallStatusMessage({
          text: `📞 কল শিডিউল করা হয়েছে: ${contact.name} (${contact.phoneNumber})। আপনার অ্যান্ড্রয়েড ডিভাইস কল শুরু করছে!`,
          type: "success",
        });
        fetchContacts(searchQuery);
        startTransition(() => router.refresh());
      } else {
        setCallStatusMessage({
          text: data.message || "কল শুরু করা যায়নি",
          type: "error",
        });
      }
    } catch {
      setCallStatusMessage({
        text: "সার্ভারের সাথে সংযোগ বিচ্ছিন্ন হয়েছে।",
        type: "error",
      });
    } finally {
      setCallingId(null);
      setTimeout(() => setCallStatusMessage(null), 8000);
    }
  };

  return (
    <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-5 shadow-xs space-y-4">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-neutral-100 dark:border-neutral-800">
        <div>
          <div className="flex items-center gap-2">
            <span className="text-xl">📇</span>
            <h3 className="text-base font-bold text-neutral-900 dark:text-neutral-100">
              ভয়েস কন্টাক্ট বুক (AI Voice Contacts)
            </h3>
            <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 border border-blue-200 dark:border-blue-900">
              {contacts.length} টি কন্টাক্ট
            </span>
          </div>
          <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-1">
            মুখে বলুন <strong className="text-neutral-700 dark:text-neutral-300">&ldquo;রাকিব ভাইকে কল দাও&rdquo;</strong> — এআই এখান থেকে নাম ও ডাকনাম মিলিয়ে ফোন নম্বর বের করে কল করবে।
          </p>
        </div>

        <button
          onClick={openAddModal}
          className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 active:scale-95 rounded-xl transition shadow-xs cursor-pointer shrink-0"
        >
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
          </svg>
          নতুন কন্টাক্ট যোগ করুন
        </button>
      </div>

      {/* Call Status Feedback Toast */}
      {callStatusMessage && (
        <div
          className={`p-3 text-xs rounded-xl border flex items-center justify-between gap-2 animate-in fade-in duration-200 ${
            callStatusMessage.type === "success"
              ? "bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300"
              : "bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-800 text-red-800 dark:text-red-300"
          }`}
        >
          <div className="flex items-center gap-2">
            <span>{callStatusMessage.type === "success" ? "✅" : "⚠️"}</span>
            <span>{callStatusMessage.text}</span>
          </div>
          <button
            onClick={() => setCallStatusMessage(null)}
            className="text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-200"
          >
            ✕
          </button>
        </div>
      )}

      {/* Search Bar */}
      <div className="relative">
        <span className="absolute inset-y-0 left-0 flex items-center pl-3 pointer-events-none text-neutral-400 text-xs">
          🔍
        </span>
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="নাম, ডাকনাম, ফোন নম্বর বা সম্পর্ক লিখে খুঁজুন (যেমন: রাকিব, মামা, 017...)"
          className="w-full pl-8 pr-4 py-2 text-xs rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100 placeholder-neutral-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
        />
        {searchQuery && (
          <button
            onClick={() => setSearchQuery("")}
            className="absolute inset-y-0 right-0 pr-3 flex items-center text-xs text-neutral-400 hover:text-neutral-600"
          >
            ✕
          </button>
        )}
      </div>

      {/* Contacts List Grid */}
      {contacts.length === 0 ? (
        <div className="text-center py-8 px-4 rounded-xl border border-dashed border-neutral-200 dark:border-neutral-800 bg-neutral-50/50 dark:bg-neutral-800/30">
          <div className="text-3xl mb-2">👤</div>
          <h4 className="text-sm font-semibold text-neutral-800 dark:text-neutral-200">
            {searchQuery ? "কোনো কন্টাক্ট পাওয়া যায়নি" : "এখনো কোনো কন্টাক্ট সেভ করা নেই"}
          </h4>
          <p className="text-xs text-neutral-500 dark:text-neutral-400 max-w-sm mx-auto mt-1 mb-4">
            {searchQuery
              ? `"${searchQuery}" এর সাথে মিলে এমন কোনো নাম বা নম্বর খুঁজে পাওয়া যায়নি।`
              : 'AI ভয়েস ডিসপ্যাচার ব্যবহার করতে আপনার পরিচিতদের নাম ও নম্বর এখানে যোগ করে রাখুন (যেমন: "রাকিব ভাই", "মামা")।'}
          </p>
          <button
            onClick={openAddModal}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-950/50 hover:bg-blue-100 rounded-lg border border-blue-200 dark:border-blue-900 transition"
          >
            + কন্টাক্ট যোগ করুন
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 max-h-96 overflow-y-auto pr-1">
          {contacts.map((contact) => {
            const isCalling = callingId === contact.id;

            return (
              <div
                key={contact.id}
                className="group relative flex flex-col justify-between p-3.5 rounded-xl border border-neutral-200/80 dark:border-neutral-800 bg-neutral-50/40 dark:bg-neutral-850 hover:border-blue-300 dark:hover:border-blue-800 hover:shadow-xs transition"
              >
                <div>
                  {/* Name and Quick Actions */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <div className="w-8 h-8 rounded-full bg-gradient-to-tr from-blue-500 to-indigo-600 text-white font-bold text-xs flex items-center justify-center shadow-xs shrink-0">
                        {contact.name.slice(0, 2).toUpperCase()}
                      </div>
                      <div>
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <h4 className="text-xs font-bold text-neutral-900 dark:text-neutral-100">
                            {contact.name}
                          </h4>
                          {contact.relationship && (
                            <span className="text-[10px] px-1.5 py-0.5 rounded-md bg-purple-50 dark:bg-purple-950/60 text-purple-700 dark:text-purple-300 border border-purple-200 dark:border-purple-800 font-medium">
                              {contact.relationship}
                            </span>
                          )}
                        </div>
                        <p className="text-xs font-mono text-neutral-600 dark:text-neutral-400 select-all">
                          📞 {contact.phoneNumber}
                        </p>
                      </div>
                    </div>

                    {/* Edit / Delete Buttons */}
                    <div className="flex items-center gap-1 opacity-70 group-hover:opacity-100 transition">
                      <button
                        onClick={() => openEditModal(contact)}
                        title="সম্পাদনা করুন"
                        className="p-1 text-neutral-400 hover:text-blue-600 rounded-md hover:bg-neutral-200 dark:hover:bg-neutral-700 transition"
                      >
                        ✏️
                      </button>
                      <button
                        onClick={() => handleDeleteContact(contact.id, contact.name)}
                        title="মুছে ফেলুন"
                        className="p-1 text-neutral-400 hover:text-red-600 rounded-md hover:bg-neutral-200 dark:hover:bg-neutral-700 transition"
                      >
                        🗑️
                      </button>
                    </div>
                  </div>

                  {/* Aliases & Call stats */}
                  <div className="mt-2.5 space-y-1.5">
                    {contact.aliases && contact.aliases.length > 0 && (
                      <div className="flex items-center gap-1 flex-wrap">
                        <span className="text-[10px] text-neutral-400">ডাকনাম:</span>
                        {contact.aliases.map((alias, i) => (
                          <span
                            key={i}
                            className="text-[10px] px-1.5 py-0.5 rounded bg-neutral-200/60 dark:bg-neutral-700/60 text-neutral-700 dark:text-neutral-300 font-medium"
                          >
                            🏷️ {alias}
                          </span>
                        ))}
                      </div>
                    )}

                    {contact.notes && (
                      <p className="text-[11px] text-neutral-500 dark:text-neutral-400 italic line-clamp-1">
                        📝 {contact.notes}
                      </p>
                    )}
                  </div>
                </div>

                {/* Bottom Row: Call info & Instant Call Button */}
                <div className="mt-3 pt-2.5 border-t border-neutral-200/50 dark:border-neutral-800 flex items-center justify-between text-[11px]">
                  <span className="text-neutral-400 dark:text-neutral-500">
                    {contact.callCount > 0
                      ? `${contact.callCount} বার কল হয়েছে`
                      : "এখনো কল করা হয়নি"}
                  </span>

                  <button
                    onClick={() => handleQuickCall(contact)}
                    disabled={isCalling}
                    className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 active:scale-95 disabled:opacity-50 text-white font-semibold text-xs shadow-xs transition cursor-pointer"
                  >
                    {isCalling ? (
                      <>
                        <span className="animate-spin inline-block">⏳</span>
                        কল করা হচ্ছে...
                      </>
                    ) : (
                      <>
                        <span>📞</span>
                        সরাসরি কল দিন
                      </>
                    )}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Add / Edit Contact Modal */}
      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 shadow-xl p-5 space-y-4">
            <div className="flex items-center justify-between pb-2 border-b border-neutral-100 dark:border-neutral-800">
              <h3 className="text-sm font-bold text-neutral-900 dark:text-neutral-100">
                {editingContact ? "কন্টাক্ট সম্পাদনা করুন" : "নতুন ভয়েস কন্টাক্ট যোগ করুন"}
              </h3>
              <button
                onClick={() => setShowModal(false)}
                className="text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-200 text-sm"
              >
                ✕
              </button>
            </div>

            {formError && (
              <div className="p-2.5 text-xs rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-red-700 dark:text-red-300">
                {formError}
              </div>
            )}

            <form onSubmit={handleSaveContact} className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-neutral-700 dark:text-neutral-300 mb-1">
                  কন্টাক্টের নাম (Name) *
                </label>
                <input
                  type="text"
                  required
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  placeholder="যেমন: রাকিব ভাই, আরিফ সাহেব, করিম মামা"
                  className="w-full px-3 py-2 text-xs rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-neutral-700 dark:text-neutral-300 mb-1">
                  ফোন নম্বর (Phone Number) *
                </label>
                <input
                  type="text"
                  required
                  value={formPhone}
                  onChange={(e) => setFormPhone(e.target.value)}
                  placeholder="যেমন: +8801712345678 বা 01712345678"
                  className="w-full px-3 py-2 text-xs font-mono rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-neutral-700 dark:text-neutral-300 mb-1">
                  ডাকনাম বা বিকল্প উচ্চারণ (Aliases / Nicknames)
                </label>
                <input
                  type="text"
                  value={formAliases}
                  onChange={(e) => setFormAliases(e.target.value)}
                  placeholder="কমা দিয়ে আলাদা করুন, যেমন: রাকিব, rakib, rakib vai"
                  className="w-full px-3 py-2 text-xs rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                />
                <p className="text-[10px] text-neutral-400 mt-0.5">
                  মুখে ডাকার যেকোনো বিকল্প নাম লিখে দিন, যাতে সহজে শনাক্ত হয়।
                </p>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-semibold text-neutral-700 dark:text-neutral-300 mb-1">
                    সম্পর্ক (Relationship)
                  </label>
                  <input
                    type="text"
                    value={formRelationship}
                    onChange={(e) => setFormRelationship(e.target.value)}
                    placeholder="যেমন: ভাই, বন্ধু, ক্লায়েন্ট"
                    className="w-full px-3 py-2 text-xs rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-neutral-700 dark:text-neutral-300 mb-1">
                    কলিং মাধ্যম (Preferred Mode)
                  </label>
                  <select
                    value={formCallingMode}
                    onChange={(e) => setFormCallingMode(e.target.value as "android" | "computer" | "both")}
                    className="w-full px-3 py-2 text-xs rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                  >
                    <option value="android">📱 Android Phone (SIM)</option>
                    <option value="computer">💻 Computer Live Audio</option>
                    <option value="both">🔄 Smart Balance (Both)</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-neutral-700 dark:text-neutral-300 mb-1">
                  নোট / পরিচয় (Notes)
                </label>
                <textarea
                  rows={2}
                  value={formNotes}
                  onChange={(e) => setFormNotes(e.target.value)}
                  placeholder="এআই কথা বলার সময় এই তথ্য ব্যবহার করতে পারবে..."
                  className="w-full px-3 py-2 text-xs rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-neutral-100 dark:border-neutral-800">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="px-3 py-1.5 text-xs text-neutral-600 dark:text-neutral-400 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-lg transition"
                >
                  বাতিল
                </button>
                <button
                  type="submit"
                  disabled={isSaving}
                  className="px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 active:scale-95 disabled:opacity-50 rounded-xl transition cursor-pointer"
                >
                  {isSaving ? "সংরক্ষণ হচ্ছে..." : editingContact ? "আপডেট করুন" : "সংরক্ষণ করুন"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
