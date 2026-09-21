"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);

    const res = await fetch("/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email, password }),
    });
    setLoading(false);

    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      setError(data.error ?? "Sign in failed");
      return;
    }
    router.push("/dashboard");
    router.refresh();
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-neutral-50 dark:bg-neutral-950 px-4">
      <form onSubmit={handleSubmit} className="w-full max-w-sm bg-white dark:bg-neutral-900 rounded-2xl shadow-sm border border-neutral-200 dark:border-neutral-800 p-8 space-y-5">
        <div>
          <h1 className="text-xl font-semibold text-neutral-900 dark:text-neutral-100">Sign in</h1>
          <p className="text-sm text-neutral-500 dark:text-neutral-400 mt-1">Access your omnichannel workspace.</p>
        </div>
        <div className="space-y-3">
          <input type="email" required placeholder="you@business.com" value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="w-full rounded-lg border border-neutral-300 dark:border-neutral-700 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-neutral-900" />
          <input type="password" required placeholder="Password" value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="w-full rounded-lg border border-neutral-300 dark:border-neutral-700 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-neutral-900" />
        </div>
        {error && <p className="text-sm text-red-600">{error}</p>}
        <button type="submit" disabled={loading}
          className="w-full rounded-lg bg-neutral-900 text-white text-sm font-medium py-2.5 disabled:opacity-50 hover:bg-neutral-800 transition">
          {loading ? "Signing in…" : "Sign in"}
        </button>

        <div className="relative my-4">
          <div className="absolute inset-0 flex items-center">
            <div className="w-full border-t border-neutral-200 dark:border-neutral-800" />
          </div>
          <div className="relative flex justify-center text-xs uppercase">
            <span className="bg-white dark:bg-neutral-900 px-2 text-neutral-400">বা সরাসরি</span>
          </div>
        </div>

        <button
          type="button"
          disabled={loading}
          onClick={async () => {
            setLoading(true);
            setError(null);
            try {
              const res = await fetch("/api/auth/login", {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({ quickDemo: true }),
              });
              if (res.ok) {
                router.push("/dashboard");
                router.refresh();
              } else {
                const data = await res.json().catch(() => ({}));
                setError(data.error ?? "Quick demo login failed");
              }
            } catch {
              setError("Network error during quick login");
            } finally {
              setLoading(false);
            }
          }}
          className="w-full rounded-lg border border-emerald-500/30 bg-emerald-50 text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-400 dark:border-emerald-800 text-sm font-semibold py-2.5 hover:bg-emerald-100 dark:hover:bg-emerald-900/40 transition flex items-center justify-center gap-2"
        >
          <span>⚡</span>
          <span>এক ক্লিকে ডেমো লগইন (Quick Demo)</span>
        </button>

        <div className="text-center">
          <p className="text-xs text-neutral-400">
            ডেমো অ্যাকাউন্ট: <code className="text-neutral-600 dark:text-neutral-300 font-mono">test@omnichat.com</code> | পাসওয়ার্ড: <code className="text-neutral-600 dark:text-neutral-300 font-mono">admin123456</code>
          </p>
        </div>
      </form>
    </div>
  );
}
