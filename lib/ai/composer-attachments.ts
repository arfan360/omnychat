export interface ComposerAttachment {
  id: string;
  kind: "image" | "text_file";
  name: string;
  mimeType: string;
  /** Compressed data URL (`data:image/jpeg;base64,...`) for image attachments. */
  dataUrl?: string;
  /** Plain text contents (capped) for text/code/data file attachments. */
  textContent?: string;
  sizeLabel?: string;
}

export const MAX_COMPOSER_ATTACHMENTS = 4;
const MAX_IMAGE_DIM = 1280;
const JPEG_QUALITY = 0.78;
const MAX_TEXT_CHARS = 12_000;
const MAX_RAW_FILE_BYTES = 12 * 1024 * 1024; // 12MB raw upload ceiling

const TEXT_EXTENSIONS =
  /\.(txt|md|json|csv|js|mjs|cjs|ts|tsx|jsx|py|html|htm|css|scss|sql|log|xml|yaml|yml|env|ini|sh|bat|ps1)$/i;

function makeId() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function readBlobAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("READ_FAILED"));
    reader.readAsDataURL(blob);
  });
}

async function compressImageBlob(blob: Blob): Promise<{ dataUrl: string; mimeType: string; sizeLabel: string }> {
  const originalUrl = await readBlobAsDataUrl(blob);

  if (typeof document === "undefined" || typeof Image === "undefined") {
    return {
      dataUrl: originalUrl,
      mimeType: blob.type || "image/png",
      sizeLabel: formatBytes(blob.size),
    };
  }

  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        let { width, height } = img;
        if (width > MAX_IMAGE_DIM || height > MAX_IMAGE_DIM) {
          const ratio = Math.min(MAX_IMAGE_DIM / width, MAX_IMAGE_DIM / height);
          width = Math.max(1, Math.round(width * ratio));
          height = Math.max(1, Math.round(height * ratio));
        }
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          resolve({
            dataUrl: originalUrl,
            mimeType: blob.type || "image/png",
            sizeLabel: formatBytes(blob.size),
          });
          return;
        }
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);
        const compressed = canvas.toDataURL("image/jpeg", JPEG_QUALITY);
        const approxBytes = Math.round((compressed.length * 3) / 4);
        resolve({
          dataUrl: compressed,
          mimeType: "image/jpeg",
          sizeLabel: formatBytes(approxBytes),
        });
      } catch {
        resolve({
          dataUrl: originalUrl,
          mimeType: blob.type || "image/png",
          sizeLabel: formatBytes(blob.size),
        });
      }
    };
    img.onerror = () => {
      resolve({
        dataUrl: originalUrl,
        mimeType: blob.type || "image/png",
        sizeLabel: formatBytes(blob.size),
      });
    };
    img.src = originalUrl;
  });
}

export async function processComposerFiles(
  files: File[],
  isBn: boolean,
  existingCount = 0
): Promise<{ attachments: ComposerAttachment[]; error: string | null }> {
  const remaining = MAX_COMPOSER_ATTACHMENTS - existingCount;
  if (remaining <= 0) {
    return {
      attachments: [],
      error: isBn
        ? `সর্বোচ্চ ${MAX_COMPOSER_ATTACHMENTS}টি ছবি বা ফাইল একসাথে দেওয়া যাবে।`
        : `You can attach up to ${MAX_COMPOSER_ATTACHMENTS} items at once.`,
    };
  }

  const picked = files.slice(0, remaining);
  const attachments: ComposerAttachment[] = [];
  let error: string | null = null;

  for (const file of picked) {
    if (file.size > MAX_RAW_FILE_BYTES) {
      error = isBn
        ? `"${file.name}" ফাইলটি অনেক বড় (সর্বোচ্চ 12MB)।`
        : `"${file.name}" is too large (max 12MB).`;
      continue;
    }

    const isImage = file.type.startsWith("image/") || /\.(png|jpe?g|webp|gif|bmp)$/i.test(file.name);
    if (isImage) {
      try {
        const compressed = await compressImageBlob(file);
        attachments.push({
          id: makeId(),
          kind: "image",
          name: file.name || "screenshot.jpg",
          mimeType: compressed.mimeType,
          dataUrl: compressed.dataUrl,
          sizeLabel: compressed.sizeLabel,
        });
      } catch {
        error = isBn ? `"${file.name}" ছবিটি পড়া যায়নি।` : `Could not read "${file.name}".`;
      }
      continue;
    }

    const isText =
      file.type.startsWith("text/") ||
      file.type === "application/json" ||
      file.type === "application/javascript" ||
      file.type === "application/xml" ||
      TEXT_EXTENSIONS.test(file.name);

    if (isText) {
      try {
        const rawText = await file.text();
        attachments.push({
          id: makeId(),
          kind: "text_file",
          name: file.name,
          mimeType: file.type || "text/plain",
          textContent: rawText.slice(0, MAX_TEXT_CHARS),
          sizeLabel: formatBytes(file.size),
        });
      } catch {
        error = isBn ? `"${file.name}" ফাইলটি পড়া যায়নি।` : `Could not read "${file.name}".`;
      }
      continue;
    }

    error = isBn
      ? `"${file.name}" সমর্থিত নয়। ছবি (PNG/JPG/WebP) অথবা টেক্সট/কোড ফাইল দিন।`
      : `"${file.name}" is unsupported. Please attach an image or text/code file.`;
  }

  return { attachments, error };
}

export async function readClipboardAttachments(
  isBn: boolean,
  existingCount = 0
): Promise<{ attachments: ComposerAttachment[]; pastedText?: string; error: string | null }> {
  if (typeof navigator === "undefined" || !navigator.clipboard) {
    return {
      attachments: [],
      error: isBn
        ? "এই ব্রাউজারে বাটন পেস্ট বন্ধ — টেক্সট বক্সে সরাসরি Ctrl+V চাপুন।"
        : "Clipboard button unavailable — press Ctrl+V inside the box.",
    };
  }

  try {
    if (typeof navigator.clipboard.read === "function") {
      const items = await navigator.clipboard.read();
      const files: File[] = [];
      let pastedText = "";
      for (const item of items) {
        const imgType = item.types.find((t) => t.startsWith("image/"));
        if (imgType) {
          const blob = await item.getType(imgType);
          const ext = imgType.split("/")[1] || "png";
          files.push(new File([blob], `pasted-image.${ext}`, { type: imgType }));
        } else if (item.types.includes("text/plain")) {
          const blob = await item.getType("text/plain");
          const txt = await blob.text();
          if (txt.trim()) pastedText += (pastedText ? "\n" : "") + txt;
        }
      }
      if (files.length > 0) {
        const res = await processComposerFiles(files, isBn, existingCount);
        return { ...res, pastedText: pastedText || undefined };
      }
      if (pastedText) {
        return { attachments: [], pastedText, error: null };
      }
    }
    if (typeof navigator.clipboard.readText === "function") {
      const txt = await navigator.clipboard.readText();
      if (txt.trim()) {
        return { attachments: [], pastedText: txt, error: null };
      }
    }
    return {
      attachments: [],
      error: isBn
        ? "ক্লিপবোর্ডে কোনো ছবি বা লেখা পাওয়া যায়নি। স্ক্রিনশট কপি (Win+Shift+S) করে Ctrl+V চাপুন।"
        : "Clipboard is empty. Copy a screenshot or text and press Ctrl+V.",
    };
  } catch {
    return {
      attachments: [],
      error: isBn
        ? "ব্রাউজার অনুমতি দেয়নি — সরাসরি টেক্সট বক্সে ক্লিক করে Ctrl+V চাপুন।"
        : "Permission blocked — click inside the box and press Ctrl+V.",
    };
  }
}

export function extractFilesFromDataTransfer(dt: DataTransfer | null): File[] {
  if (!dt) return [];
  const files: File[] = [];
  if (dt.items && dt.items.length > 0) {
    for (let i = 0; i < dt.items.length; i += 1) {
      const item = dt.items[i];
      if (item.kind === "file") {
        const f = item.getAsFile();
        if (f) files.push(f);
      }
    }
  } else if (dt.files && dt.files.length > 0) {
    for (let i = 0; i < dt.files.length; i += 1) {
      files.push(dt.files[i]);
    }
  }
  return files;
}
