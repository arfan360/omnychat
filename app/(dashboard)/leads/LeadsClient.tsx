"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export interface LeadItem {
  id: string;
  name: string;
  phone: string | null;
  stage: "interested" | "negotiating" | "follow_up" | "won" | "lost";
  dealValue: string | null;
  followUpDate: string | null;
  lostReason: string | null;
  notes: string | null;
  createdAt: string;
}

interface Props {
  initialLeads: LeadItem[];
}

export default function LeadsClient({ initialLeads }: Props) {
  const router = useRouter();
  const [leadList, setLeadList] = useState<LeadItem[]>(initialLeads);
  const [activeTab, setActiveTab] = useState<"pipeline" | "analytics">("pipeline");
  const [showAddModal, setShowAddModal] = useState(false);

  // Add Lead form state
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [dealValue, setDealValue] = useState("");
  const [followUpDate, setFollowUpDate] = useState("");
  const [stage, setStage] = useState<LeadItem["stage"]>("interested");
  const [notes, setNotes] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  const stages: Array<{ id: LeadItem["stage"]; label: string; icon: string }> = [
    { id: "interested", label: "আগ্রহী (Interested)", icon: "🎯" },
    { id: "negotiating", label: "দরকষাকষি (Negotiating)", icon: "💬" },
    { id: "follow_up", label: "ফলো-আপ (Follow-Up)", icon: "⏰" },
    { id: "won", label: "অর্ডার সম্পন্ন (Won)", icon: "🏆" },
    { id: "lost", label: "সেল হারিয়েছে (Lost)", icon: "❌" },
  ];

  const handleCreateLead = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setIsSubmitting(true);
    try {
      const res = await fetch("/api/leads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          phone,
          dealValue,
          followUpDate: followUpDate || undefined,
          stage,
          notes,
        }),
      });
      const data = await res.json();
      if (data.success && data.lead) {
        setLeadList((prev) => [data.lead, ...prev]);
        setShowAddModal(false);
        setName("");
        setPhone("");
        setDealValue("");
        setFollowUpDate("");
        setNotes("");
        router.refresh();
      }
    } catch {
      alert("লিড তৈরিতে সমস্যা হয়েছে।");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleUpdateStage = async (id: string, nextStage: LeadItem["stage"], reason?: string) => {
    try {
      const res = await fetch("/api/leads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id,
          stage: nextStage,
          lostReason: reason,
        }),
      });
      if (res.ok) {
        setLeadList((prev) =>
          prev.map((l) => (l.id === id ? { ...l, stage: nextStage, lostReason: reason || null } : l))
        );
        router.refresh();
      }
    } catch {
      alert("স্ট্যাটাস আপডেট ব্যর্থ");
    }
  };

  // Lost reasons calculation
  const lostLeads = leadList.filter((l) => l.stage === "lost");
  const reasonsMap: Record<string, number> = {};
  for (const l of lostLeads) {
    const r = l.lostReason || "অজ্ঞাত কারণ";
    reasonsMap[r] = (reasonsMap[r] || 0) + 1;
  }

  return (
    <div className="space-y-6">
      {/* Tab Switcher & Action */}
      <div className="flex flex-col sm:flex-row items-center justify-between gap-3 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-4 shadow-xs">
        <div className="flex items-center gap-2">
          <button
            onClick={() => setActiveTab("pipeline")}
            className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition cursor-pointer ${
              activeTab === "pipeline"
                ? "bg-blue-600 text-white"
                : "bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400"
            }`}
          >
            📊 পাইপলাইন ভিউ
          </button>
          <button
            onClick={() => setActiveTab("analytics")}
            className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition cursor-pointer ${
              activeTab === "analytics"
                ? "bg-blue-600 text-white"
                : "bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400"
            }`}
          >
            📉 সেল হারানোর কারণ বিশ্লেষণ
          </button>
        </div>

        <button
          onClick={() => setShowAddModal(true)}
          className="w-full sm:w-auto px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold shadow-xs transition flex items-center justify-center gap-1.5 cursor-pointer"
        >
          <span>➕</span>
          <span>নতুন লিড যুক্ত করুন</span>
        </button>
      </div>

      {activeTab === "pipeline" ? (
        /* Kanban Pipeline Board */
        <div className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-5 gap-3.5 items-start">
          {stages.map((st) => {
            const items = leadList.filter((l) => l.stage === st.id);
            return (
              <div
                key={st.id}
                className="bg-neutral-100/70 dark:bg-neutral-900/60 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-3 space-y-3 min-h-[400px]"
              >
                <div className="flex items-center justify-between px-1">
                  <div className="flex items-center gap-1.5">
                    <span>{st.icon}</span>
                    <h3 className="font-bold text-xs text-neutral-900 dark:text-neutral-100">{st.label}</h3>
                  </div>
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-white dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400 border border-neutral-200 dark:border-neutral-700">
                    {items.length}
                  </span>
                </div>

                <div className="space-y-2">
                  {items.length === 0 ? (
                    <div className="py-8 text-center text-[11px] text-neutral-400">খালি</div>
                  ) : (
                    items.map((lead) => (
                      <div
                        key={lead.id}
                        className="bg-white dark:bg-neutral-850 border border-neutral-200 dark:border-neutral-750 p-3 rounded-xl shadow-2xs space-y-2 text-xs"
                      >
                        <div className="flex items-start justify-between">
                          <p className="font-bold text-neutral-900 dark:text-neutral-100">{lead.name}</p>
                          {lead.dealValue && (
                            <span className="font-bold font-mono text-[11px] text-blue-600 dark:text-blue-400">
                              ৳{lead.dealValue}
                            </span>
                          )}
                        </div>

                        {lead.phone && (
                          <p className="text-[11px] text-neutral-500 font-mono">{lead.phone}</p>
                        )}

                        {lead.notes && (
                          <p className="text-[11px] text-neutral-600 dark:text-neutral-400 bg-neutral-50 dark:bg-neutral-800 p-2 rounded-lg">
                            {lead.notes}
                          </p>
                        )}

                        {lead.followUpDate && (
                          <div className="text-[10px] text-amber-600 dark:text-amber-400 font-semibold flex items-center gap-1">
                            <span>⏰ ফলো-আপ:</span>
                            <span>{new Date(lead.followUpDate).toLocaleDateString("bn-BD")}</span>
                          </div>
                        )}

                        {/* Move Actions */}
                        <div className="pt-2 border-t border-neutral-100 dark:border-neutral-800 flex items-center justify-between text-[10px]">
                          {st.id !== "won" && (
                            <button
                              onClick={() => handleUpdateStage(lead.id, "won")}
                              className="text-emerald-600 font-bold hover:underline"
                            >
                              ✓ সেল সম্পন্ন
                            </button>
                          )}

                          {st.id !== "lost" && (
                            <button
                              onClick={() => {
                                const r = prompt("সেল হারানোর কারণ লিখুন (যেমন: দাম বেশি, সাইজ নেই):");
                                if (r) handleUpdateStage(lead.id, "lost", r);
                              }}
                              className="text-red-500 hover:underline"
                            >
                              ✕ হারিয়েছে
                            </button>
                          )}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        /* Analytics of Lost Reasons */
        <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 shadow-xs space-y-5">
          <div>
            <h3 className="font-bold text-sm text-neutral-900 dark:text-neutral-100">
              📉 সেল হারানোর শীর্ষ কারণসমূহ (Lost Reasons Analysis)
            </h3>
            <p className="text-xs text-neutral-400 mt-0.5">
              কাস্টমার দাম শুনে চলে যাওয়ার বা অর্ডার বাতিল করার কারণ বিশ্লেষণ করে প্রাইজ ও অফার অপটিমাইজ করুন।
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {Object.entries(reasonsMap).length === 0 ? (
              <p className="text-xs text-neutral-400 py-6">এখনো কোনো সেল হারানোর রেকর্ড নেই।</p>
            ) : (
              Object.entries(reasonsMap).map(([reason, count]) => (
                <div
                  key={reason}
                  className="p-4 rounded-xl border border-red-200 dark:border-red-900/40 bg-red-50/40 dark:bg-red-950/20 space-y-1"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-neutral-900 dark:text-neutral-100">{reason}</span>
                    <span className="text-sm font-bold text-red-600 dark:text-red-400 font-mono">{count} বার</span>
                  </div>
                  <p className="text-[11px] text-neutral-500">মোট বাতিলের {Math.round((count / (lostLeads.length || 1)) * 100)}%</p>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* Add Lead Modal */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in">
          <form
            onSubmit={handleCreateLead}
            className="w-full max-w-md rounded-2xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 p-6 shadow-2xl space-y-3.5 text-xs"
          >
            <div className="flex items-center justify-between border-b border-neutral-100 dark:border-neutral-800 pb-2">
              <h3 className="font-bold text-sm text-neutral-900 dark:text-neutral-100">নতুন আগ্রহী লিড যুক্ত করুন</h3>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="text-neutral-400 hover:text-neutral-600 text-lg cursor-pointer"
              >
                ✕
              </button>
            </div>

            <div>
              <label className="font-semibold block mb-1">গ্রাহকের নাম *</label>
              <input
                type="text"
                required
                placeholder="যেমন: তানভীর আহমেদ"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 p-2.5"
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="font-semibold block mb-1">ফোন নম্বর</label>
                <input
                  type="tel"
                  placeholder="017XXXXXXXX"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="w-full rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 p-2.5 font-mono"
                />
              </div>

              <div>
                <label className="font-semibold block mb-1">সম্ভাব্য মূল্য (৳)</label>
                <input
                  type="number"
                  placeholder="1500"
                  value={dealValue}
                  onChange={(e) => setDealValue(e.target.value)}
                  className="w-full rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 p-2.5 font-mono"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="font-semibold block mb-1">ধাপ (Stage)</label>
                <select
                  value={stage}
                  onChange={(e) => setStage(e.target.value as LeadItem["stage"])}
                  className="w-full rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 p-2.5"
                >
                  <option value="interested">আগ্রহী</option>
                  <option value="negotiating">দরকষাকষি</option>
                  <option value="follow_up">ফলো-আপ</option>
                  <option value="won">অর্ডার সম্পন্ন</option>
                </select>
              </div>

              <div>
                <label className="font-semibold block mb-1">ফলো-আপ তারিখ</label>
                <input
                  type="date"
                  value={followUpDate}
                  onChange={(e) => setFollowUpDate(e.target.value)}
                  className="w-full rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 p-2.5"
                />
              </div>
            </div>

            <div>
              <label className="font-semibold block mb-1">নোট বা পণ্যের চাহিদা</label>
              <textarea
                rows={2}
                placeholder="কোন পণ্য পছন্দ করেছে, কী কথা হয়েছিল..."
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="w-full rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 p-2.5"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-neutral-100 dark:border-neutral-800">
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="px-4 py-2 rounded-xl text-neutral-600 dark:text-neutral-400 hover:bg-neutral-100"
              >
                বাতিল
              </button>
              <button
                type="submit"
                disabled={isSubmitting}
                className="px-4 py-2 rounded-xl bg-blue-600 text-white font-semibold hover:bg-blue-700 shadow-xs cursor-pointer"
              >
                {isSubmitting ? "সংরক্ষণ হচ্ছে…" : "লিড সেভ করুন"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
