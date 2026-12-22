import crypto from "node:crypto";

/**
 * Signed Cloudinary Upload Client (zero external dependencies).
 * Reads credentials from CLOUDINARY_CLOUD_NAME / CLOUDINARY_API_KEY /
 * CLOUDINARY_API_SECRET (or parses CLOUDINARY_URL as fallback).
 */
export interface CloudinaryConfig {
  cloudName: string;
  apiKey: string;
  apiSecret: string;
}

export function getCloudinaryConfig(): CloudinaryConfig | null {
  let cloudName = process.env.CLOUDINARY_CLOUD_NAME?.trim() || "";
  let apiKey = process.env.CLOUDINARY_API_KEY?.trim() || "";
  let apiSecret = process.env.CLOUDINARY_API_SECRET?.trim() || "";

  if ((!cloudName || !apiKey || !apiSecret) && process.env.CLOUDINARY_URL) {
    try {
      const u = new URL(process.env.CLOUDINARY_URL);
      if (u.protocol === "cloudinary:") {
        apiKey = apiKey || decodeURIComponent(u.username);
        apiSecret = apiSecret || decodeURIComponent(u.password);
        cloudName = cloudName || u.hostname;
      }
    } catch {
      return null;
    }
  }

  if (!cloudName || !apiKey || !apiSecret) return null;
  return { cloudName, apiKey, apiSecret };
}

export interface CloudinaryUploadResult {
  publicId: string;
  secureUrl: string;
  resourceType: "image" | "video" | "raw";
  format?: string;
  width?: number;
  height?: number;
  bytes?: number;
}

export async function uploadToCloudinary(params: {
  file: Blob;
  filename: string;
  folder: string;
  resourceType?: "auto" | "image" | "video" | "raw";
}): Promise<CloudinaryUploadResult> {
  const cfg = getCloudinaryConfig();
  if (!cfg) {
    throw new Error("Cloudinary credentials are not configured.");
  }

  const timestamp = Math.floor(Date.now() / 1000);
  const resourceType = params.resourceType || "auto";
  const signString = `folder=${params.folder}&timestamp=${timestamp}${cfg.apiSecret}`;
  const signature = crypto.createHash("sha1").update(signString).digest("hex");

  const form = new FormData();
  form.append("file", params.file, params.filename);
  form.append("api_key", cfg.apiKey);
  form.append("timestamp", String(timestamp));
  form.append("folder", params.folder);
  form.append("signature", signature);

  const res = await fetch(
    `https://api.cloudinary.com/v1_1/${encodeURIComponent(cfg.cloudName)}/${resourceType}/upload`,
    {
      method: "POST",
      body: form,
      signal: AbortSignal.timeout(30_000),
    }
  );

  const data = (await res.json().catch(() => ({}))) as {
    public_id?: string;
    secure_url?: string;
    resource_type?: string;
    format?: string;
    width?: number;
    height?: number;
    bytes?: number;
    error?: { message?: string };
  };

  if (!res.ok || !data.secure_url || !data.public_id) {
    throw new Error(data.error?.message || `Cloudinary upload failed (${res.status})`);
  }

  const rt: "image" | "video" | "raw" =
    data.resource_type === "video" ? "video" : data.resource_type === "raw" ? "raw" : "image";

  return {
    publicId: data.public_id,
    secureUrl: data.secure_url,
    resourceType: rt,
    format: data.format,
    width: data.width,
    height: data.height,
    bytes: data.bytes,
  };
}
