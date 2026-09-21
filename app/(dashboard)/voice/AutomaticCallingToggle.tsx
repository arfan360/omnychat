"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";

interface Props {
  initialEnabled: boolean;
}

export default function AutomaticCallingToggle({ initialEnabled }: Props) {
  const [enabled, setEnabled] = useState(initialEnabled);
  const [isPending, startTransition] = useTransition();
  const router = useRouter();

  const handleToggle = async () => {
    const nextState = !enabled;
    setEnabled(nextState);

    try {
      const res = await fetch("/api/voice/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ autoCallingEnabled: nextState }),
      });
      if (res.ok) {
        startTransition(() => {
          router.refresh();
        });
      } else {
        // Rollback on failure
        setEnabled(!nextState);
      }
    } catch {
      setEnabled(!nextState);
    }
  };

  return (
    <div className="flex flex-col sm:flex-row sm:items-center justify-between p-4 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 shadow-xs gap-3">
      <div>
        <div className="flex items-center gap-2">
          <h3 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">Automatic Calling</h3>
          <span
            className={`text-[11px] font-medium px-2 py-0.5 rounded-full ${
              enabled
                ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300"
                : "bg-neutral-100 text-neutral-600 dark:bg-neutral-800 dark:text-neutral-400"
            }`}
          >
            {enabled ? "ACTIVE" : "PAUSED"}
          </span>
        </div>
        <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
          {enabled
            ? "Scheduled automatic calls will execute on their assigned devices at designated times."
            : "Automatic calls are paused. Scheduled jobs remain saved and will not be lost."}
        </p>
      </div>

      <button
        onClick={handleToggle}
        disabled={isPending}
        className={`px-4 py-2 rounded-lg text-xs font-semibold transition-all duration-200 cursor-pointer ${
          enabled
            ? "bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs"
            : "bg-neutral-200 dark:bg-neutral-800 hover:bg-neutral-300 dark:hover:bg-neutral-700 text-neutral-800 dark:text-neutral-200"
        }`}
      >
        {isPending ? "Updating..." : enabled ? "[ ON ] Click to Pause" : "[ OFF ] Click to Enable"}
      </button>
    </div>
  );
}
