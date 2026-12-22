"use client";

import { useCallback, useEffect, useState } from "react";

interface WebProjectRow {
  id: string;
  name: string;
  slug: string;
  prompt: string;
  htmlCode: string;
  customDomain: string | null;
  catalogSynced: boolean;
  status: string;
  deployedUrl: string | null;
  updatedAt: string;
}

export default function WebStudioPage() {
  const [projects, setProjects] = useState<WebProjectRow[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editorCode, setEditorCode] = useState("");
  const [customDomain, setCustomDomain] = useState("");
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState("");
  const [error, setError] = useState("");

  // Create form
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [prompt, setPrompt] = useState("");

  const selectedProject = projects.find((p) => p.id === selectedId) || null;

  const loadProjects = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/studio/web-projects");
      if (res.ok) {
        const data = await res.json();
        const rows = (data.projects || []) as WebProjectRow[];
        setProjects(rows);
        if (rows.length > 0) {
          setSelectedId((prev) => {
            const match = prev ? rows.find((r) => r.id === prev) : null;
            const target = match || rows[0];
            setEditorCode(target.htmlCode || "");
            setCustomDomain(target.customDomain || "");
            return target.id;
          });
        } else {
          setSelectedId(null);
          setEditorCode("");
          setCustomDomain("");
        }
      } else {
        setError("ওয়েব প্রজেক্ট লোড করা যায়নি।");
      }
    } catch {
      setError("নেটওয়ার্ক সমস্যা হয়েছে।");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const id = window.setTimeout(() => void loadProjects(), 0);
    return () => window.clearTimeout(id);
  }, [loadProjects]);

  const selectProject = (p: WebProjectRow) => {
    setSelectedId(p.id);
    setEditorCode(p.htmlCode || "");
    setCustomDomain(p.customDomain || "");
    setToast("");
    setError("");
  };

  const generateProject = async (e: React.FormEvent) => {
    e.preventDefault();
    setGenerating(true);
    setError("");
    setToast("");
    try {
      const res = await fetch("/api/studio/web-projects", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          prompt,
          slug: slug.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "ওয়েবসাইট জেনারেশন ব্যর্থ হয়েছে (Settings → AI Provider কী চেক করুন)।");
      } else {
        const proj = data.project as WebProjectRow;
        setName("");
        setSlug("");
        setPrompt("");
        setToast(`✅ "${proj.name}" তৈরি হয়েছে (${data.productsSynced || 0}টি ক্যাটালগ প্রোডাক্ট সিঙ্কড)!`);
        setProjects((prev) => [proj, ...prev]);
        selectProject(proj);
      }
    } catch {
      setError("নেটওয়ার্ক সমস্যা হয়েছে।");
    } finally {
      setGenerating(false);
    }
  };

  const saveProject = async (nextStatus?: "draft" | "published") => {
    if (!selectedProject) return;
    setSaving(true);
    setError("");
    setToast("");
    try {
      const res = await fetch("/api/studio/web-projects", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: selectedProject.id,
          htmlCode: editorCode,
          customDomain: customDomain.trim() || null,
          status: nextStatus ?? selectedProject.status,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "সেভ ব্যর্থ হয়েছে।");
      } else {
        const updated = data.project as WebProjectRow;
        setProjects((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
        setToast(
          nextStatus === "published"
            ? `🚀 লাইভ পাবলিশ হয়েছে! URL: /sites/${updated.slug}`
            : nextStatus === "draft"
            ? "📝 ড্রাফটে নামিয়ে আনা হয়েছে।"
            : "💾 কোড ও সেটিংস সেভ হয়েছে!"
        );
      }
    } catch {
      setError("নেটওয়ার্ক সমস্যা হয়েছে।");
    } finally {
      setSaving(false);
    }
  };

  const deleteProject = async (id: string) => {
    const res = await fetch(`/api/studio/web-projects?id=${encodeURIComponent(id)}`, { method: "DELETE" });
    if (res.ok) {
      setToast("🗑️ প্রজেক্ট মুছে ফেলা হয়েছে।");
      await loadProjects();
    } else {
      setError("মুছে ফেলা যায়নি।");
    }
  };

  const copyLiveUrl = async (siteSlug: string) => {
    const url = `${window.location.origin}/sites/${siteSlug}`;
    try {
      await navigator.clipboard.writeText(url);
      setToast(`📋 লিংক কপি হয়েছে: ${url}`);
    } catch {
      setError("কপি করা যায়নি।");
    }
  };

  return (
    <div className="p-4 md:p-6 max-w-[1440px] mx-auto space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl md:text-2xl font-bold text-neutral-900 dark:text-neutral-100">
            💻 AI ওয়েবসাইট বিল্ডার ও ইন-ব্রাউজার কোডিং স্টুডিও
          </h1>
          <p className="text-xs text-neutral-500 mt-1">
            বাংলা/ইংরেজি প্রম্পট লিখলেই লাইভ ক্যাটালগ সিঙ্কড ল্যান্ডিং পেজ তৈরি, স্প্লিট-পেন কোড এডিটর, লাইভ স্যান্ডবক্স প্রিভিউ এবং ১ ক্লিকে <code>/sites/[slug]</code>-এ পাবলিশ।
          </p>
        </div>
        <div className="text-[11px] px-3 py-1.5 rounded-xl border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 text-amber-800 dark:text-amber-200 max-w-md">
          ℹ️ <strong>সৎ স্ট্যাটাস:</strong> এই এডিটরটি হালকা নেটিভ স্প্লিট-পেন HTML/Tailwind এডিটর + স্যান্ডবক্সড iframe প্রিভিউ (অতিরিক্ত Monaco/Sandpack প্যাকেজ ছাড়াই)। Custom Domain-এর DNS অটো-ভেরিফিকেশন পরের ধাপে।
        </div>
      </div>

      {toast && (
        <div className="text-xs font-semibold px-3 py-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300">
          {toast}
        </div>
      )}
      {error && (
        <div className="text-xs font-semibold px-3 py-2 rounded-xl bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300">
          {error}
        </div>
      )}

      {/* Prompt-to-Website Bar */}
      <form
        onSubmit={generateProject}
        className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 grid grid-cols-1 md:grid-cols-12 gap-2.5 text-xs items-end"
      >
        <div className="md:col-span-2">
          <label className="block font-semibold mb-1">সাইটের নাম *</label>
          <input
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="ঈদ পাঞ্জাবি শপ"
            className="w-full rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 p-2.5"
          />
        </div>
        <div className="md:col-span-2">
          <label className="block font-semibold mb-1">Slug (ঐচ্ছিক)</label>
          <input
            value={slug}
            onChange={(e) => setSlug(e.target.value)}
            placeholder="eid-panjabi"
            className="w-full rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 p-2.5"
          />
        </div>
        <div className="md:col-span-6">
          <label className="block font-semibold mb-1">AI প্রম্পট *</label>
          <input
            required
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="আমার পাঞ্জাবির দোকানের জন্য আধুনিক ডার্ক ও গোল্ড ল্যান্ডিং পেজ বানাও, অর্ডার বাটনসহ..."
            className="w-full rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 p-2.5"
          />
        </div>
        <div className="md:col-span-2">
          <button
            type="submit"
            disabled={generating}
            className="w-full py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold disabled:opacity-50 cursor-pointer"
          >
            {generating ? "তৈরি হচ্ছে…" : "✨ AI দিয়ে বানান"}
          </button>
        </div>
      </form>

      {/* Project Selector Strip */}
      <div className="flex flex-wrap items-center gap-2 text-xs">
        {loading ? (
          <span className="text-neutral-500">প্রজেক্ট লোড হচ্ছে…</span>
        ) : projects.length === 0 ? (
          <span className="text-neutral-500">কোনো প্রজেক্ট নেই। উপরে প্রম্পট লিখে প্রথম ওয়েবসাইট তৈরি করুন।</span>
        ) : (
          projects.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => selectProject(p)}
              className={`px-3 py-1.5 rounded-xl border font-semibold cursor-pointer flex items-center gap-1.5 ${
                selectedId === p.id
                  ? "bg-neutral-900 text-white border-neutral-900 dark:bg-white dark:text-neutral-900"
                  : "bg-white dark:bg-neutral-900 border-neutral-200 dark:border-neutral-800"
              }`}
            >
              <span>{p.status === "published" ? "🟢" : "📝"}</span>
              <span>{p.name}</span>
              <span className="text-[10px] opacity-70">/{p.slug}</span>
            </button>
          ))
        )}
      </div>

      {/* Split-Pane Editor & Sandboxed Live Preview */}
      {selectedProject && (
        <div className="space-y-3">
          <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-bold">{selectedProject.name}</span>
              <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                selectedProject.status === "published"
                  ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300"
                  : "bg-neutral-100 text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300"
              }`}>
                {selectedProject.status === "published" ? "PUBLISHED" : "DRAFT"}
              </span>
              {selectedProject.catalogSynced && (
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-100 text-blue-700 dark:bg-blue-950/50 dark:text-blue-300">
                  Catalog Synced
                </span>
              )}
              <input
                value={customDomain}
                onChange={(e) => setCustomDomain(e.target.value)}
                placeholder="custom-domain.com (ঐচ্ছিক)"
                className="rounded-lg border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 px-2.5 py-1 text-[11px]"
              />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={saving}
                onClick={() => void saveProject()}
                className="px-3 py-1.5 rounded-lg bg-neutral-800 hover:bg-neutral-900 dark:bg-neutral-700 text-white font-semibold cursor-pointer disabled:opacity-50"
              >
                💾 সেভ
              </button>
              {selectedProject.status === "published" ? (
                <>
                  <a
                    href={`/sites/${selectedProject.slug}`}
                    target="_blank"
                    rel="noreferrer"
                    className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold"
                  >
                    🌐 লাইভ দেখুন
                  </a>
                  <button
                    type="button"
                    onClick={() => void copyLiveUrl(selectedProject.slug)}
                    className="px-3 py-1.5 rounded-lg border border-neutral-200 dark:border-neutral-700 font-semibold cursor-pointer"
                  >
                    📋 লিংক
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void saveProject("draft")}
                    className="px-3 py-1.5 rounded-lg bg-amber-100 text-amber-800 font-semibold cursor-pointer"
                  >
                    আনপাবলিশ
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void saveProject("published")}
                  className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold cursor-pointer disabled:opacity-50"
                >
                  🚀 পাবলিশ করুন
                </button>
              )}
              <button
                type="button"
                onClick={() => void deleteProject(selectedProject.id)}
                className="px-2.5 py-1.5 rounded-lg bg-rose-50 dark:bg-rose-950/40 text-rose-600 font-semibold cursor-pointer"
              >
                মুছুন
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 min-h-[520px]">
            <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-neutral-950 text-neutral-100 overflow-hidden flex flex-col">
              <div className="px-3 py-2 text-[11px] font-mono bg-neutral-900 border-b border-neutral-800 flex items-center justify-between">
                <span>index.html (HTML / Tailwind)</span>
                <span className="text-neutral-400">{editorCode.length} chars</span>
              </div>
              <textarea
                value={editorCode}
                onChange={(e) => setEditorCode(e.target.value)}
                spellCheck={false}
                className="flex-1 w-full p-3 font-mono text-[12px] leading-relaxed bg-neutral-950 text-emerald-100 focus:outline-none resize-none min-h-[480px]"
              />
            </div>

            <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white overflow-hidden flex flex-col">
              <div className="px-3 py-2 text-[11px] font-semibold bg-neutral-100 text-neutral-700 border-b border-neutral-200 flex items-center justify-between">
                <span>লাইভ প্রিভিউ (Sandboxed iframe)</span>
                <span className="text-neutral-500">/sites/{selectedProject.slug}</span>
              </div>
              <iframe
                title={`Preview ${selectedProject.name}`}
                srcDoc={editorCode}
                sandbox="allow-scripts allow-forms allow-popups"
                className="flex-1 w-full min-h-[480px] border-0 bg-white"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
