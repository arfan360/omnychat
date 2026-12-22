"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import ImageMarkerModal, { type MarkedRegionBox } from "./ImageMarkerModal";

export interface StudioFileItem {
  path: string;
  name: string;
  size: number;
  ext: string;
  mimeType: string;
  category: string;
  isText: boolean;
  updatedAt: string;
}

function fmtSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function categoryIcon(cat: string): string {
  switch (cat) {
    case "video":
      return "🎬";
    case "image":
      return "🖼️";
    case "audio":
      return "🎵";
    case "code":
      return "💻";
    case "data":
      return "📊";
    case "document":
      return "📄";
    default:
      return "📎";
  }
}

interface Props {
  initialSelectedPath?: string | null;
  refreshSignal?: number;
  onAttachToChat?: (file: StudioFileItem) => void;
  onAskAgentToEdit?: (file: StudioFileItem) => void;
  onSendMarkedImageToAgent?: (payload: {
    annotatedDataUrl: string;
    regions: MarkedRegionBox[];
    instruction: string;
    studioPath?: string;
    imageName: string;
  }) => void;
}

export default function FileStudioPanel({
  initialSelectedPath,
  refreshSignal = 0,
  onAttachToChat,
  onAskAgentToEdit,
  onSendMarkedImageToAgent,
}: Props) {
  const [files, setFiles] = useState<StudioFileItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [selected, setSelected] = useState<StudioFileItem | null>(null);
  const [editorContent, setEditorContent] = useState("");
  const [dirty, setDirty] = useState(false);
  const [previewMode, setPreviewMode] = useState(false);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);

  const [newPath, setNewPath] = useState("");
  const [showNewForm, setShowNewForm] = useState(false);
  const [renameValue, setRenameValue] = useState("");
  const [showRename, setShowRename] = useState(false);
  const [filterQuery, setFilterQuery] = useState("");
  const [markerOpen, setMarkerOpen] = useState(false);

  const uploadRef = useRef<HTMLInputElement | null>(null);

  const loadFiles = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/agent-studio/files");
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.message || "ফাইল তালিকা লোড করা যায়নি।");
        return;
      }
      setFiles(Array.isArray(data.files) ? data.files : []);
    } catch {
      setError("নেটওয়ার্ক ত্রুটির কারণে ফাইল তালিকা লোড হয়নি।");
    } finally {
      setLoading(false);
    }
  }, []);

  const openFile = useCallback(async (item: StudioFileItem) => {
    setSelected(item);
    setRenameValue(item.path);
    setShowRename(false);
    setDirty(false);
    setPreviewMode(item.ext === ".html" || item.ext === ".htm");
    setError(null);
    setNotice(null);

    if (!item.isText) {
      setEditorContent("");
      return;
    }

    try {
      const res = await fetch(`/api/agent-studio/files?path=${encodeURIComponent(item.path)}`);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.message || "ফাইল পড়া যায়নি।");
        return;
      }
      setEditorContent(data.content ?? "");
    } catch {
      setError("ফাইলের ভেতরের লেখা লোড করা যায়নি।");
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/agent-studio/files")
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (cancelled) return;
        if (!res.ok) {
          setError(data.message || "ফাইল তালিকা লোড করা যায়নি।");
          return;
        }
        setFiles(Array.isArray(data.files) ? data.files : []);
        setError(null);
      })
      .catch(() => {
        if (!cancelled) setError("নেটওয়ার্ক ত্রুটির কারণে ফাইল তালিকা লোড হয়নি।");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [refreshSignal]);

  useEffect(() => {
    if (!initialSelectedPath) return;
    const match = files.find((f) => f.path === initialSelectedPath);
    if (!match) return;
    let cancelled = false;
    Promise.resolve()
      .then(async () => {
        if (cancelled) return;
        await openFile(match);
      });
    return () => {
      cancelled = true;
    };
  }, [initialSelectedPath, files, openFile]);

  const handleUpload = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setUploading(true);
    setError(null);
    setNotice(null);
    try {
      const fd = new FormData();
      for (const f of Array.from(fileList)) {
        fd.append("files", f);
      }
      const res = await fetch("/api/agent-studio/files", { method: "POST", body: fd });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.message || "আপলোড ব্যর্থ হয়েছে।");
        return;
      }
      setNotice(`${(data.files?.length ?? fileList.length)}টি ফাইল স্টুডিওতে যুক্ত হয়েছে।`);
      await loadFiles();
    } catch {
      setError("আপলোডের সময় নেটওয়ার্ক ত্রুটি হয়েছে।");
    } finally {
      setUploading(false);
    }
  };

  const handleCreateFile = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = newPath.trim();
    if (!cleaned) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/agent-studio/files", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ path: cleaned, content: "" }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.message || "ফাইল তৈরি করা যায়নি।");
        return;
      }
      setNewPath("");
      setShowNewForm(false);
      await loadFiles();
      if (data.file) await openFile(data.file);
    } catch {
      setError("ফাইল তৈরি ব্যর্থ হয়েছে।");
    } finally {
      setSaving(false);
    }
  };

  const handleSaveContent = async () => {
    if (!selected || !selected.isText) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/agent-studio/files", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ path: selected.path, content: editorContent }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.message || "সেভ ব্যর্থ হয়েছে।");
        return;
      }
      setDirty(false);
      setNotice("পরিবর্তন সেভ হয়েছে!");
      if (data.file) setSelected(data.file);
      await loadFiles();
    } catch {
      setError("সেভ করার সময় ত্রুটি হয়েছে।");
    } finally {
      setSaving(false);
    }
  };

  const handleRename = async () => {
    if (!selected || !renameValue.trim() || renameValue.trim() === selected.path) return;
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/agent-studio/files", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ path: selected.path, newPath: renameValue.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.message || "রিনেম ব্যর্থ হয়েছে।");
        return;
      }
      setShowRename(false);
      setNotice("ফাইলের নাম পরিবর্তন হয়েছে।");
      if (data.file) setSelected(data.file);
      await loadFiles();
    } catch {
      setError("রিনেম ব্যর্থ হয়েছে।");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (item: StudioFileItem) => {
    if (!confirm(`"${item.path}" ফাইলটি মুছে ফেলতে চান?`)) return;
    setError(null);
    try {
      const res = await fetch(`/api/agent-studio/files?path=${encodeURIComponent(item.path)}`, {
        method: "DELETE",
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.message || "মুছা যায়নি।");
        return;
      }
      if (selected?.path === item.path) {
        setSelected(null);
        setEditorContent("");
      }
      setNotice("ফাইলটি মুছে ফেলা হয়েছে।");
      await loadFiles();
    } catch {
      setError("ফাইল মুছতে সমস্যা হয়েছে।");
    }
  };

  const visibleFiles = filterQuery.trim()
    ? files.filter((f) => f.path.toLowerCase().includes(filterQuery.trim().toLowerCase()))
    : files;

  return (
    <div className="flex flex-col h-full gap-3 min-h-0">
      {/* Top Toolbar */}
      <div className="flex flex-wrap items-center gap-2 shrink-0">
        <input
          ref={uploadRef}
          type="file"
          multiple
          className="hidden"
          onChange={(e) => {
            void handleUpload(e.target.files);
            e.target.value = "";
          }}
        />
        <button
          type="button"
          onClick={() => uploadRef.current?.click()}
          disabled={uploading}
          className="px-3 py-1.5 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-semibold hover:opacity-90 disabled:opacity-50 cursor-pointer"
        >
          {uploading ? "আপলোড হচ্ছে…" : "⬆️ ফাইল আপলোড (যেকোনো)"}
        </button>
        <button
          type="button"
          onClick={() => setShowNewForm((v) => !v)}
          className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs font-semibold text-slate-700 dark:text-neutral-200 hover:bg-slate-50 dark:hover:bg-neutral-800 cursor-pointer"
        >
          ➕ নতুন ফাইল
        </button>
        <button
          type="button"
          onClick={() => void loadFiles()}
          className="px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-neutral-700 text-xs text-slate-600 dark:text-neutral-300 hover:bg-slate-50 dark:hover:bg-neutral-800 cursor-pointer"
        >
          🔄 রিফ্রেশ
        </button>
        <input
          type="text"
          value={filterQuery}
          onChange={(e) => setFilterQuery(e.target.value)}
          placeholder="ফাইল খুঁজুন..."
          className="flex-1 min-w-[140px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs text-slate-800 dark:text-neutral-100 focus:outline-none focus:border-blue-500"
        />
      </div>

      {showNewForm && (
        <form onSubmit={handleCreateFile} className="flex items-center gap-2 shrink-0">
          <input
            type="text"
            value={newPath}
            onChange={(e) => setNewPath(e.target.value)}
            placeholder="যেমন: projects/my-app/index.html বা notes/caption.txt"
            className="flex-1 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs focus:outline-none focus:border-blue-500"
          />
          <button
            type="submit"
            disabled={saving || !newPath.trim()}
            className="px-3 py-1.5 rounded-xl bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700 disabled:opacity-50 cursor-pointer"
          >
            তৈরি করুন
          </button>
        </form>
      )}

      {error && (
        <div className="px-3 py-2 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-xs text-red-700 dark:text-red-300 shrink-0">
          {error}
        </div>
      )}
      {notice && (
        <div className="px-3 py-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-700 dark:text-emerald-300 shrink-0">
          {notice}
        </div>
      )}

      {/* Split View: File List + Editor/Preview */}
      <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 gap-3 min-h-0">
        {/* File List */}
        <div className="lg:col-span-4 rounded-2xl border border-slate-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-2 overflow-y-auto min-h-[180px]">
          {loading ? (
            <p className="text-xs text-slate-400 p-3">ফাইল লোড হচ্ছে…</p>
          ) : visibleFiles.length === 0 ? (
            <div className="p-4 text-center space-y-1.5">
              <p className="text-xs font-semibold text-slate-600 dark:text-neutral-300">
                স্টুডিওতে এখনো কোনো ফাইল নেই
              </p>
              <p className="text-[11px] text-slate-400">
                যেকোনো ভিডিও/কোড/ডকুমেন্ট আপলোড করুন অথবা চ্যাটে বলুন &quot;আমার জন্য একটি সফটওয়্যার বানিয়ে দাও&quot;।
              </p>
            </div>
          ) : (
            <div className="space-y-1">
              {visibleFiles.map((f) => {
                const active = selected?.path === f.path;
                return (
                  <button
                    key={f.path}
                    type="button"
                    onClick={() => void openFile(f)}
                    className={`w-full text-left px-2.5 py-2 rounded-xl transition flex items-center justify-between gap-2 cursor-pointer ${
                      active
                        ? "bg-slate-900 dark:bg-white text-white dark:text-slate-900"
                        : "hover:bg-slate-100 dark:hover:bg-neutral-800 text-slate-700 dark:text-neutral-200"
                    }`}
                  >
                    <div className="min-w-0 flex items-center gap-2">
                      <span className="shrink-0">{categoryIcon(f.category)}</span>
                      <div className="min-w-0">
                        <p className="text-xs font-semibold truncate">{f.name}</p>
                        <p className="text-[10px] opacity-65 truncate">{f.path}</p>
                      </div>
                    </div>
                    <span className="text-[10px] opacity-70 shrink-0">{fmtSize(f.size)}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Editor / Preview Pane */}
        <div className="lg:col-span-8 rounded-2xl border border-slate-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 flex flex-col min-h-[260px] overflow-hidden">
          {!selected ? (
            <div className="flex-1 flex items-center justify-center p-6 text-center text-xs text-slate-400">
              বাম পাশ থেকে যেকোনো ফাইল সিলেক্ট করে দেখুন, কাস্টমাইজ করুন, লাইভ প্রিভিউ দেখুন বা ডাউনলোড করুন।
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-b border-slate-200 dark:border-neutral-800 shrink-0">
                <div className="min-w-0">
                  <p className="text-xs font-bold text-slate-900 dark:text-white truncate">
                    {categoryIcon(selected.category)} {selected.path}
                    {dirty ? <span className="ml-1.5 text-amber-500">●</span> : null}
                  </p>
                  <p className="text-[10px] text-slate-400">
                    {fmtSize(selected.size)} · {selected.mimeType}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {onAttachToChat && (
                    <button
                      type="button"
                      onClick={() => onAttachToChat(selected)}
                      className="text-[11px] font-medium px-2.5 py-1 rounded-lg bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800 cursor-pointer"
                    >
                      চ্যাটে অ্যাটাচ
                    </button>
                  )}
                  {selected.category === "image" && onSendMarkedImageToAgent && (
                    <button
                      type="button"
                      onClick={() => setMarkerOpen(true)}
                      className="text-[11px] font-semibold px-2.5 py-1 rounded-lg bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800 cursor-pointer"
                    >
                      ✏️ মার্ক করে এডিট
                    </button>
                  )}
                  {onAskAgentToEdit && (
                    <button
                      type="button"
                      onClick={() => onAskAgentToEdit(selected)}
                      className="text-[11px] font-medium px-2.5 py-1 rounded-lg bg-violet-50 dark:bg-violet-950/50 text-violet-700 dark:text-violet-300 border border-violet-200 dark:border-violet-800 cursor-pointer"
                    >
                      AI দিয়ে কাস্টমাইজ
                    </button>
                  )}
                  {(selected.ext === ".html" || selected.ext === ".htm") && (
                    <button
                      type="button"
                      onClick={() => setPreviewMode((p) => !p)}
                      className="text-[11px] font-medium px-2.5 py-1 rounded-lg border border-slate-200 dark:border-neutral-700 cursor-pointer"
                    >
                      {previewMode ? "কোড দেখুন" : "লাইভ প্রিভিউ"}
                    </button>
                  )}
                  {selected.isText && !previewMode && (
                    <button
                      type="button"
                      disabled={saving || !dirty}
                      onClick={() => void handleSaveContent()}
                      className="text-[11px] font-semibold px-2.5 py-1 rounded-lg bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-40 cursor-pointer"
                    >
                      {saving ? "সেভ হচ্ছে…" : "সেভ"}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setShowRename((v) => !v)}
                    className="text-[11px] px-2 py-1 rounded-lg border border-slate-200 dark:border-neutral-700 cursor-pointer"
                  >
                    রিনেম
                  </button>
                  <a
                    href={`/api/agent-studio/files/download?path=${encodeURIComponent(selected.path)}`}
                    className="text-[11px] px-2 py-1 rounded-lg border border-slate-200 dark:border-neutral-700 hover:bg-slate-50 dark:hover:bg-neutral-800"
                  >
                    ডাউনলোড
                  </a>
                  <button
                    type="button"
                    onClick={() => void handleDelete(selected)}
                    className="text-[11px] px-2 py-1 rounded-lg border border-red-200 dark:border-red-900 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                  >
                    মুছুন
                  </button>
                </div>
              </div>

              {showRename && (
                <div className="px-3 py-2 border-b border-slate-200 dark:border-neutral-800 flex items-center gap-2 shrink-0 bg-slate-50 dark:bg-neutral-950/50">
                  <input
                    type="text"
                    value={renameValue}
                    onChange={(e) => setRenameValue(e.target.value)}
                    className="flex-1 px-2.5 py-1 rounded-lg border border-slate-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => void handleRename()}
                    className="px-2.5 py-1 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-semibold cursor-pointer"
                  >
                    আপডেট
                  </button>
                </div>
              )}

              <div className="flex-1 min-h-0 overflow-auto">
                {previewMode && (selected.ext === ".html" || selected.ext === ".htm") ? (
                  <iframe
                    key={selected.updatedAt}
                    title={selected.name}
                    sandbox="allow-scripts allow-forms allow-modals"
                    src={`/api/agent-studio/files/download?path=${encodeURIComponent(selected.path)}&preview=1`}
                    className="w-full h-full min-h-[360px] bg-white border-0"
                  />
                ) : selected.category === "video" ? (
                  <div className="p-4 flex flex-col items-center justify-center h-full gap-3">
                    <video
                      controls
                      src={`/api/agent-studio/files/download?path=${encodeURIComponent(selected.path)}&preview=1`}
                      className="max-h-[360px] w-full rounded-xl bg-black"
                    />
                  </div>
                ) : selected.category === "image" ? (
                  <div className="p-4 flex items-center justify-center h-full">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={`/api/agent-studio/files/download?path=${encodeURIComponent(selected.path)}&preview=1`}
                      alt={selected.name}
                      className="max-h-[380px] rounded-xl object-contain"
                    />
                  </div>
                ) : selected.category === "audio" ? (
                  <div className="p-6 flex items-center justify-center h-full">
                    <audio
                      controls
                      src={`/api/agent-studio/files/download?path=${encodeURIComponent(selected.path)}&preview=1`}
                      className="w-full max-w-md"
                    />
                  </div>
                ) : selected.isText ? (
                  <textarea
                    value={editorContent}
                    onChange={(e) => {
                      setEditorContent(e.target.value);
                      setDirty(true);
                    }}
                    spellCheck={false}
                    className="w-full h-full min-h-[340px] p-3 font-mono text-xs leading-relaxed bg-slate-50 dark:bg-neutral-950 text-slate-900 dark:text-neutral-100 focus:outline-none resize-none"
                  />
                ) : (
                  <div className="p-6 text-center text-xs text-slate-500">
                    এই বাইনারি ফাইলটি সরাসরি প্রিভিউ করা যাচ্ছে না। ডাউনলোড বাটনে ক্লিক করে ওপেন করুন।
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>

      {markerOpen && selected && selected.category === "image" && onSendMarkedImageToAgent && (
        <ImageMarkerModal
          imageSrc={`/api/agent-studio/files/download?path=${encodeURIComponent(selected.path)}&preview=1`}
          imageName={selected.name}
          studioPath={selected.path}
          onClose={() => setMarkerOpen(false)}
          onSubmitToAgent={onSendMarkedImageToAgent}
          onQuickEditDone={() => {
            setNotice("মার্ক করা অংশটি এডিট করে saved হয়েছে!");
            void loadFiles();
          }}
        />
      )}
    </div>
  );
}
