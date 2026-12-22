"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export interface ReviewItem {
  id: string;
  transactionType: string;
  confidenceScore: string | null;
  customerName: string | null;
  productName: string | null;
  quantity: number | null;
  totalAmount: string | null;
  paidAmount: string | null;
  dueAmount: string | null;
  notes: string | null;
  smsDate: string;
  sourceSender: string | null;
  sourceBody: string | null;
  sourceDirection: string | null;
}

interface Props {
  workspaceId: string;
  initialItems: ReviewItem[];
}

const TX_TYPES = [
  "SALE",
  "PAYMENT",
  "RETURN",
  "CANCEL",
  "DUE",
  "DELIVERY",
  "ORDER",
  "EXPENSE",
  "OTHER",
  "PERSONAL",
  "UNKNOWN",
] as const;

export default function ReviewQueueClient({ workspaceId, initialItems }: Props) {
  const router = useRouter();
  const [items, setItems] = useState<ReviewItem[]>(initialItems);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editForm, setEditForm] = useState<Partial<ReviewItem>>({});
  const [processingId, setProcessingId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  async function handleAction(
    transactionId: string,
    action: "approve" | "reject" | "ignore",
    updates?: Record<string, unknown>
  ) {
    setProcessingId(transactionId);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/sms/review", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          workspaceId,
          transactionId,
          action,
          updates,
        }),
      });

      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || "Failed to process item");
      }

      setItems((prev) => prev.filter((i) => i.id !== transactionId));
      if (editingId === transactionId) {
        setEditingId(null);
      }
      router.refresh();
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : "Action failed");
    } finally {
      setProcessingId(null);
    }
  }

  function startEdit(item: ReviewItem) {
    setEditingId(item.id);
    setEditForm({
      transactionType: item.transactionType,
      customerName: item.customerName ?? "",
      productName: item.productName ?? "",
      totalAmount: item.totalAmount ?? "",
      paidAmount: item.paidAmount ?? "",
      dueAmount: item.dueAmount ?? "",
    });
  }

  function handleSaveEdit(transactionId: string) {
    handleAction(transactionId, "approve", {
      transactionType: editForm.transactionType,
      customerName: editForm.customerName || null,
      productName: editForm.productName || null,
      totalAmount: editForm.totalAmount || null,
      paidAmount: editForm.paidAmount || null,
      dueAmount: editForm.dueAmount || null,
    });
  }

  if (items.length === 0) {
    return (
      <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-12 text-center">
        <div className="text-4xl mb-3">🎉</div>
        <h3 className="text-base font-semibold text-neutral-900 dark:text-neutral-100">
          রিভিউ কিউ খালি!
        </h3>
        <p className="mt-1 text-sm text-neutral-500 dark:text-neutral-400">
          কোনো পেন্ডিং বা সন্দেহজনক SMS লেনদেন নেই। সব লেনদেন স্বয়ংক্রিয়ভাবে বা ম্যানুয়ালি যাচাই করা হয়েছে।
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {errorMsg && (
        <div className="rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 p-3 text-sm text-red-700 dark:text-red-300">
          {errorMsg}
        </div>
      )}

      <div className="space-y-4">
        {items.map((item) => {
          const isEditing = editingId === item.id;
          const isBusy = processingId === item.id;
          const conf = parseFloat(item.confidenceScore ?? "0");

          return (
            <div
              key={item.id}
              className="rounded-xl border border-amber-200 dark:border-amber-900/50 bg-amber-50/20 dark:bg-amber-950/10 p-5 shadow-sm space-y-4"
            >
              {/* Header */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-neutral-200 dark:border-neutral-800 pb-3">
                <div className="flex items-center gap-3">
                  <span
                    className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-bold ${
                      conf >= 0.7
                        ? "bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300"
                        : "bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-300"
                    }`}
                  >
                    আস্থা: {Math.round(conf * 100)}%
                  </span>
                  <span className="text-xs font-medium text-neutral-500 dark:text-neutral-400">
                    {item.sourceSender ? `প্রেরক: ${item.sourceSender}` : "অজানা প্রেরক"} •{" "}
                    {new Date(item.smsDate).toLocaleString("bn-BD")}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-xs font-mono uppercase bg-neutral-100 dark:bg-neutral-800 px-2 py-0.5 rounded text-neutral-700 dark:text-neutral-300">
                    {item.sourceDirection || "INBOX"}
                  </span>
                </div>
              </div>

              {/* Source SMS body */}
              <div className="bg-neutral-100 dark:bg-neutral-800/60 rounded-lg p-3 text-xs font-mono text-neutral-800 dark:text-neutral-200 whitespace-pre-wrap break-words border border-neutral-200 dark:border-neutral-700">
                <div className="text-[10px] text-neutral-500 uppercase font-bold mb-1">মূল SMS বার্তা:</div>
                {item.sourceBody || "(বার্তার কনটেন্ট পাওয়া যায়নি)"}
              </div>

              {/* Extracted Fields / Editing form */}
              {isEditing ? (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3 bg-white dark:bg-neutral-900 rounded-lg border border-neutral-300 dark:border-neutral-700">
                  <div>
                    <label className="text-[11px] font-semibold text-neutral-600 dark:text-neutral-300">ধরন</label>
                    <select
                      value={editForm.transactionType}
                      onChange={(e) => setEditForm((f) => ({ ...f, transactionType: e.target.value }))}
                      className="mt-1 w-full rounded border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-800 px-2 py-1 text-xs"
                    >
                      {TX_TYPES.map((t) => (
                        <option key={t} value={t}>
                          {t}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="text-[11px] font-semibold text-neutral-600 dark:text-neutral-300">কাস্টমার নাম</label>
                    <input
                      type="text"
                      value={editForm.customerName ?? ""}
                      onChange={(e) => setEditForm((f) => ({ ...f, customerName: e.target.value }))}
                      className="mt-1 w-full rounded border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-800 px-2 py-1 text-xs"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-semibold text-neutral-600 dark:text-neutral-300">পণ্য</label>
                    <input
                      type="text"
                      value={editForm.productName ?? ""}
                      onChange={(e) => setEditForm((f) => ({ ...f, productName: e.target.value }))}
                      className="mt-1 w-full rounded border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-800 px-2 py-1 text-xs"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-semibold text-neutral-600 dark:text-neutral-300">মোট টাকা</label>
                    <input
                      type="number"
                      value={editForm.totalAmount ?? ""}
                      onChange={(e) => setEditForm((f) => ({ ...f, totalAmount: e.target.value }))}
                      className="mt-1 w-full rounded border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-800 px-2 py-1 text-xs"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-semibold text-neutral-600 dark:text-neutral-300">পরিশোধিত</label>
                    <input
                      type="number"
                      value={editForm.paidAmount ?? ""}
                      onChange={(e) => setEditForm((f) => ({ ...f, paidAmount: e.target.value }))}
                      className="mt-1 w-full rounded border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-800 px-2 py-1 text-xs"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-semibold text-neutral-600 dark:text-neutral-300">বাকি</label>
                    <input
                      type="number"
                      value={editForm.dueAmount ?? ""}
                      onChange={(e) => setEditForm((f) => ({ ...f, dueAmount: e.target.value }))}
                      className="mt-1 w-full rounded border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-800 px-2 py-1 text-xs"
                    />
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                  <div className="p-2 rounded bg-neutral-50 dark:bg-neutral-800/50">
                    <span className="text-neutral-500 dark:text-neutral-400 block text-[10px]">চিহ্নিত ধরন:</span>
                    <span className="font-semibold text-neutral-900 dark:text-neutral-100">{item.transactionType}</span>
                  </div>
                  <div className="p-2 rounded bg-neutral-50 dark:bg-neutral-800/50">
                    <span className="text-neutral-500 dark:text-neutral-400 block text-[10px]">কাস্টমার:</span>
                    <span className="font-semibold text-neutral-900 dark:text-neutral-100">
                      {item.customerName || "—"}
                    </span>
                  </div>
                  <div className="p-2 rounded bg-neutral-50 dark:bg-neutral-800/50">
                    <span className="text-neutral-500 dark:text-neutral-400 block text-[10px]">মোট টাকা:</span>
                    <span className="font-bold text-emerald-600 dark:text-emerald-400">
                      {item.totalAmount ? `৳${parseFloat(item.totalAmount).toLocaleString()}` : "—"}
                    </span>
                  </div>
                  <div className="p-2 rounded bg-neutral-50 dark:bg-neutral-800/50">
                    <span className="text-neutral-500 dark:text-neutral-400 block text-[10px]">বাকি:</span>
                    <span className="font-bold text-amber-600 dark:text-amber-400">
                      {item.dueAmount ? `৳${parseFloat(item.dueAmount).toLocaleString()}` : "—"}
                    </span>
                  </div>
                </div>
              )}

              {/* Action Buttons */}
              <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
                {isEditing ? (
                  <>
                    <button
                      type="button"
                      onClick={() => setEditingId(null)}
                      disabled={isBusy}
                      className="px-3 py-1.5 text-xs font-medium text-neutral-600 dark:text-neutral-400 hover:bg-neutral-200 dark:hover:bg-neutral-800 rounded-lg"
                    >
                      বাতিল
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSaveEdit(item.id)}
                      disabled={isBusy}
                      className="px-4 py-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition disabled:opacity-50"
                    >
                      {isBusy ? "সংরক্ষণ হচ্ছে..." : "সংশোধন ও অনুমোদন ✓"}
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => handleAction(item.id, "ignore")}
                      disabled={isBusy}
                      className="px-3 py-1.5 text-xs font-medium text-neutral-600 dark:text-neutral-400 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-lg transition"
                    >
                      উপেক্ষা (Ignore)
                    </button>
                    <button
                      type="button"
                      onClick={() => handleAction(item.id, "reject")}
                      disabled={isBusy}
                      className="px-3 py-1.5 text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 rounded-lg transition"
                    >
                      বাতিল (Reject)
                    </button>
                    <button
                      type="button"
                      onClick={() => startEdit(item)}
                      disabled={isBusy}
                      className="px-3 py-1.5 text-xs font-medium text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/30 rounded-lg transition"
                    >
                      সম্পাদনা করুন ✏️
                    </button>
                    <button
                      type="button"
                      onClick={() => handleAction(item.id, "approve")}
                      disabled={isBusy}
                      className="px-4 py-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg shadow-sm transition disabled:opacity-50"
                    >
                      {isBusy ? "অনুমোদন হচ্ছে..." : "অনুমোদন করুন ✓"}
                    </button>
                  </>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
