"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";

interface Workspace {
  id: string;
  name: string;
  slug: string;
  role: string;
}

export function WorkspaceSwitcher() {
  const router = useRouter();
  const [isOpen, setIsOpen] = useState(false);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [activeWorkspace, setActiveWorkspace] = useState<Workspace | null>(null);
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [loading, setLoading] = useState(true);
  const [switchingId, setSwitchingId] = useState<string | null>(null);

  // New workspace form state
  const [newName, setNewName] = useState("");
  const [newType, setNewType] = useState<"ecommerce" | "madrasah" | "education" | "general">("ecommerce");
  const [creating, setCreating] = useState(false);

  const fetchWorkspaces = async () => {
    try {
      const res = await fetch("/api/workspaces");
      if (res.ok) {
        const data = await res.json();
        setActiveWorkspace(data.activeWorkspace);
        setWorkspaces(data.workspaces || []);
      }
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const timer = window.setTimeout(() => void fetchWorkspaces(), 0);
    return () => window.clearTimeout(timer);
  }, []);

  const handleSwitch = async (workspaceId: string) => {
    if (workspaceId === activeWorkspace?.id) {
      setIsOpen(false);
      return;
    }
    setSwitchingId(workspaceId);
    try {
      const res = await fetch("/api/workspaces", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ workspaceId }),
      });
      if (res.ok) {
        setIsOpen(false);
        router.refresh();
        window.location.reload(); // Hard reload ensures complete context flip across server components
      }
    } catch {
      // ignore
    } finally {
      setSwitchingId(null);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    setCreating(true);
    try {
      const res = await fetch("/api/workspaces", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: newName.trim(), businessType: newType }),
      });
      if (res.ok) {
        setIsModalOpen(false);
        setNewName("");
        router.refresh();
        window.location.reload();
      }
    } catch {
      // ignore
    } finally {
      setCreating(false);
    }
  };

  if (loading) {
    return (
      <div className="h-9 w-full bg-neutral-100 dark:bg-neutral-800 animate-pulse rounded-lg" />
    );
  }

  return (
    <div className="relative w-full">
      {/* Trigger Button */}
      <button
        onClick={() => setIsOpen(!isOpen)}
        className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-800/60 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition text-left cursor-pointer"
      >
        <div className="flex items-center gap-2 overflow-hidden">
          <div className="w-6 h-6 rounded-md bg-blue-600 text-white flex items-center justify-center text-xs font-bold shrink-0">
            {activeWorkspace?.name?.charAt(0).toUpperCase() || "W"}
          </div>
          <div className="truncate">
            <p className="text-xs font-semibold text-neutral-900 dark:text-neutral-100 truncate">
              {activeWorkspace?.name || "Select Workspace"}
            </p>
            <p className="text-[10px] text-neutral-500 dark:text-neutral-400 capitalize">
              {activeWorkspace?.role || "Member"}
            </p>
          </div>
        </div>
        <span className="text-neutral-400 text-xs shrink-0">▼</span>
      </button>

      {/* Dropdown Menu */}
      {isOpen && (
        <>
          <div
            className="fixed inset-0 z-40"
            onClick={() => setIsOpen(false)}
          />
          <div className="absolute left-0 right-0 top-full mt-1.5 z-50 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 shadow-lg p-2 space-y-1">
            <p className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-neutral-400 dark:text-neutral-500">
              Your Workspaces
            </p>

            <div className="max-h-48 overflow-y-auto space-y-0.5">
              {workspaces.map((w) => {
                const isCurrent = w.id === activeWorkspace?.id;
                return (
                  <button
                    key={w.id}
                    onClick={() => handleSwitch(w.id)}
                    disabled={switchingId === w.id}
                    className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs font-medium text-left transition cursor-pointer ${
                      isCurrent
                        ? "bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 font-semibold"
                        : "text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800"
                    }`}
                  >
                    <span className="truncate">{w.name}</span>
                    {isCurrent && <span className="text-blue-600 text-xs shrink-0">✓</span>}
                    {switchingId === w.id && <span className="text-[10px] text-neutral-400">...</span>}
                  </button>
                );
              })}
            </div>

            <div className="pt-1.5 border-t border-neutral-100 dark:border-neutral-800">
              <button
                onClick={() => {
                  setIsOpen(false);
                  setIsModalOpen(true);
                }}
                className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs font-medium text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/40 transition cursor-pointer"
              >
                <span>➕</span>
                <span>Create New Shop/Madrasah</span>
              </button>
            </div>
          </div>
        </>
      )}

      {/* Create New Workspace Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs">
          <div className="w-full max-w-sm rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-5 shadow-2xl space-y-4 animate-in fade-in zoom-in-95 duration-150">
            <div>
              <h3 className="text-base font-semibold text-neutral-900 dark:text-neutral-100">
                Create New Workspace
              </h3>
              <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
                Add an isolated workspace for another shop, madrasah, or client.
              </p>
            </div>

            <form onSubmit={handleCreate} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">
                  Name (দোকান বা মাদ্রাসার নাম)
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Rahmania Madrasah or Fashion Hub"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100 focus:outline-hidden focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">
                  Type (ক্যাটাগরি)
                </label>
                <select
                  value={newType}
                  onChange={(e) => setNewType(e.target.value as typeof newType)}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100 focus:outline-hidden focus:ring-2 focus:ring-blue-500"
                >
                  <option value="ecommerce">🛍️ E-Commerce / Retail Shop</option>
                  <option value="madrasah">🕌 Madrasah / Islamic Institute</option>
                  <option value="education">🎓 School / Academy</option>
                  <option value="general">🏢 General Business</option>
                </select>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-3 py-1.5 text-xs font-medium rounded-lg text-neutral-600 dark:text-neutral-400 hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creating || !newName.trim()}
                  className="px-4 py-1.5 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 text-white cursor-pointer disabled:opacity-50"
                >
                  {creating ? "Creating..." : "Create Workspace"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
