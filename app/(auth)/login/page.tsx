"use client";

import { useState, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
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

    const data = await res.json().catch(() => ({}));
    setLoading(false);

    if (!res.ok) {
      setError(data.error ?? "Sign in failed");
      return;
    }
    const requestedRedirect = searchParams.get("redirect");
    const defaultRedirect = typeof data.redirectTo === "string" ? data.redirectTo : "/dashboard";
    // Prevent non-super-admins from bouncing through /admin
    const safeTarget =
      requestedRedirect && requestedRedirect.startsWith("/") && !requestedRedirect.startsWith("//")
        ? requestedRedirect.startsWith("/admin") && defaultRedirect !== "/admin"
          ? "/dashboard"
          : requestedRedirect
        : defaultRedirect;
    router.push(safeTarget);
    router.refresh();
  }

  return (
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
      <div className="text-center pt-2">
        <p className="text-xs text-neutral-500 dark:text-neutral-400">
          Don&apos;t have a workspace?{" "}
          <Link href="/signup" className="text-neutral-900 dark:text-neutral-100 font-semibold hover:underline">
            Create account
          </Link>
        </p>
      </div>
    </form>
  );
}

export default function LoginPage() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-neutral-50 dark:bg-neutral-950 px-4">
      <Suspense fallback={<div className="w-full max-w-sm h-72 bg-white dark:bg-neutral-900 rounded-2xl animate-pulse" />}>
        <LoginForm />
      </Suspense>
    </div>
  );
}
