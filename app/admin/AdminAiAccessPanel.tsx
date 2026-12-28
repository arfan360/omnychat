"use client";

import { useCallback, useEffect, useRef, useState } from "react";

interface AiAccessWorkspace {
  id: string;
  name: string;
  slug: string;
  status: string;
  plan: string;
  ownerEmail: string | null;
  allowAdminApi: boolean;
  dailyAiQuota: number;
  byokKeyCount: number;
  usedToday: number;
}

export default function AdminAiAccessPanel({
  onToast,
}: {
  onToast: (type: "ok" | "err", text: string) => void;
}) {
  const [rows, setRows] = useState<AiAccessWorkspace[]>([]);
  const [hasSystemEnvKey, setHasSystemEnvKey] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [draftQuotas, setDraftQuotas] = useState<Record<string, string>>({});
  const onToastRef = useRef(onToast);

  useEffect(() => {
    onToastRef.current = onToast;
  }, [onToast]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/admin/ai-access", { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to load AI access list");
      const list = Array.isArray(data.workspaces) ? (data.workspaces as AiAccessWorkspace[]) : [];
      setRows(list);
      setHasSystemEnvKey(Boolean(data.hasSystemEnvKey));
      setDraftQuotas(
        Object.fromEntries(list.map((w) => [w.id, String(w.dailyAiQuota)]))
      );
    } catch (err) {
      onToastRef.current("err", err instanceof Error ? err.message : "লোড করা যায়নি");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/admin/ai-access", { cache: "no-store" })
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Failed to load AI access list");
        return data;
      })
      .then((data) => {
        if (cancelled) return;
        const list = Array.isArray(data.workspaces) ? (data.workspaces as AiAccessWorkspace[]) : [];
        setRows(list);
        setHasSystemEnvKey(Boolean(data.hasSystemEnvKey));
        setDraftQuotas(
          Object.fromEntries(list.map((w) => [w.id, String(w.dailyAiQuota)]))
        );
      })
      .catch((err) => {
        if (cancelled) return;
        onToastRef.current("err", err instanceof Error ? err.message : "লোড করা যায়নি");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function patchWorkspace(
    id: string,
    payload: { allowAdminApi?: boolean; dailyAiQuota?: number }
  ) {
    setBusyId(id);
    try {
      const res = await fetch(`/api/admin/workspaces/${id}/ai-access`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Update failed");
      setRows((prev) =>
        prev.map((w) =>
          w.id === id
            ? {
                ...w,
                allowAdminApi: data.workspace.allowAdminApi,
                dailyAiQuota: data.workspace.dailyAiQuota,
              }
            : w
        )
      );
      setDraftQuotas((prev) => ({
        ...prev,
        [id]: String(data.workspace.dailyAiQuota),
      }));
      onToast(
        "ok",
        payload.allowAdminApi === false
          ? "allowAdminApi সাথে সাথে OFF করা হয়েছে (কোনো ক্যাশ নেই)।"
          : payload.allowAdminApi === true
            ? "allowAdminApi ON করা হয়েছে।"
            : "ডেইলি কোটা আপডেট হয়েছে।"
      );
    } catch (err) {
      onToast("err", err instanceof Error ? err.message : "আপডেট ব্যর্থ হয়েছে");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70 p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-slate-900 dark:text-white">
            ডুয়াল AI API কন্ট্রোল (BYOK + allowAdminApi)
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            টগল OFF করলে কোনো ক্যাশ ছাড়াই পরের রিকোয়েস্টেই সিস্টেম API অ্যাক্সেস সাথে সাথে বন্ধ হয়ে যায়।
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span
            className={`text-xs font-semibold px-3 py-1 rounded-full border ${
              hasSystemEnvKey
                ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30"
                : "bg-amber-500/10 text-amber-800 dark:text-amber-300 border-amber-500/30"
            }`}
          >
            {hasSystemEnvKey ? "System API Key: সেট আছে" : "System API Key: .env-এ নেই"}
          </span>
          <button
            type="button"
            onClick={() => void load()}
            className="text-xs px-3 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 font-semibold cursor-pointer"
          >
            রিফ্রেশ
          </button>
        </div>
      </div>

      {loading ? (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 p-8 text-center text-sm text-slate-500">
          লোড হচ্ছে...
        </div>
      ) : rows.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 p-8 text-center text-sm text-slate-500">
          কোনো ওয়ার্কস্পেস পাওয়া যায়নি।
        </div>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 text-slate-500 dark:text-slate-400">
              <tr>
                <th className="px-4 py-3 font-semibold">স্টোর / ইউজার</th>
                <th className="px-4 py-3 font-semibold">নিজস্ব BYOK Key</th>
                <th className="px-4 py-3 font-semibold">allowAdminApi</th>
                <th className="px-4 py-3 font-semibold">দৈনিক কোটা (আজকের ব্যবহার)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800/80">
              {rows.map((ws) => {
                const isBusy = busyId === ws.id;
                const pct =
                  ws.dailyAiQuota > 0
                    ? Math.min(100, Math.round((ws.usedToday / ws.dailyAiQuota) * 100))
                    : 0;
                return (
                  <tr key={ws.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="px-4 py-3">
                      <p className="font-bold text-slate-900 dark:text-white">{ws.name}</p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        {ws.ownerEmail || "—"} • {ws.plan}
                      </p>
                    </td>
                    <td className="px-4 py-3">
                      {ws.byokKeyCount > 0 ? (
                        <span className="inline-flex rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25 px-2.5 py-0.5 font-semibold">
                          {ws.byokKeyCount} টি Key (অগ্রাধিকার)
                        </span>
                      ) : (
                        <span className="inline-flex rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 px-2.5 py-0.5 font-semibold">
                          নেই
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() =>
                          void patchWorkspace(ws.id, { allowAdminApi: !ws.allowAdminApi })
                        }
                        aria-pressed={ws.allowAdminApi}
                        className={`inline-flex items-center gap-2 rounded-full px-3 py-1 font-bold text-[11px] border transition cursor-pointer disabled:opacity-50 ${
                          ws.allowAdminApi
                            ? "bg-emerald-600 text-white border-emerald-600 hover:bg-emerald-500"
                            : "bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700 hover:bg-slate-300 dark:hover:bg-slate-700"
                        }`}
                      >
                        <span
                          className={`h-2 w-2 rounded-full ${
                            ws.allowAdminApi ? "bg-white" : "bg-slate-500"
                          }`}
                        />
                        {ws.allowAdminApi ? "ON (অনুমোদিত)" : "OFF (বন্ধ)"}
                      </button>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        <input
                          type="number"
                          min={1}
                          max={100000}
                          value={draftQuotas[ws.id] ?? String(ws.dailyAiQuota)}
                          onChange={(e) =>
                            setDraftQuotas((prev) => ({ ...prev, [ws.id]: e.target.value }))
                          }
                          className="w-20 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 text-xs"
                        />
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => {
                            const val = Number.parseInt(draftQuotas[ws.id] ?? "", 10);
                            if (Number.isFinite(val) && val >= 1 && val <= 100000) {
                              void patchWorkspace(ws.id, { dailyAiQuota: val });
                            }
                          }}
                          className="rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-900 px-2.5 py-1 text-[11px] font-semibold cursor-pointer disabled:opacity-50"
                        >
                          সেভ
                        </button>
                        <span className="text-[11px] text-slate-500 dark:text-slate-400 whitespace-nowrap">
                          আজ: {ws.usedToday}/{ws.dailyAiQuota} ({pct}%)
                        </span>
                      </div>
                      <div className="mt-1.5 h-1.5 w-44 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                        <div
                          className={`h-full rounded-full ${
                            pct >= 90 ? "bg-rose-500" : "bg-emerald-500"
                          }`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
