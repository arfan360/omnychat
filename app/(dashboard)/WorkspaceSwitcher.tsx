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
  const [activeWorkspace, setActiveWorkspace] = useState<Workspace | null>(null);
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [loading, setLoading] = useState(true);
  const [switchingId, setSwitchingId] = useState<string | null>(null);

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

  if (loading) {
    return (
      <div className="h-10 w-full bg-neutral-100 dark:bg-neutral-800/80 animate-pulse rounded-xl" />
    );
  }

  // If user only belongs to 1 workspace (or none), show static badge with zero dropdown or leakage
  if (workspaces.length <= 1) {
    return (
      <div className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50/80 dark:bg-neutral-800/50 select-none">
        <div className="w-7 h-7 rounded-lg bg-blue-600 text-white flex items-center justify-center text-xs font-bold shrink-0 shadow-xs">
          {activeWorkspace?.name?.charAt(0).toUpperCase() || "W"}
        </div>
        <div className="truncate flex-1">
          <p className="text-xs font-semibold text-neutral-900 dark:text-neutral-100 truncate">
            {activeWorkspace?.name || "আমার দোকান"}
          </p>
          <p className="text-[10px] text-neutral-500 dark:text-neutral-400 capitalize">
            {activeWorkspace?.role || "Owner"}
          </p>
        </div>
      </div>
    );
  }

  // For users who legitimately own/belong to multiple workspaces
  return (
    <div className="relative w-full">
      {/* Trigger Button */}
      <button
        onClick={() => setIsOpen(!isOpen)}
        className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-800/60 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition text-left cursor-pointer"
      >
        <div className="flex items-center gap-2 overflow-hidden">
          <div className="w-7 h-7 rounded-lg bg-blue-600 text-white flex items-center justify-center text-xs font-bold shrink-0 shadow-xs">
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

      {/* Dropdown Menu - strictly limited to user's assigned workspaces */}
      {isOpen && (
        <>
          <div
            className="fixed inset-0 z-40"
            onClick={() => setIsOpen(false)}
          />
          <div className="absolute left-0 right-0 top-full mt-1.5 z-50 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 shadow-xl p-2 space-y-1">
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
          </div>
        </>
      )}
    </div>
  );
}
