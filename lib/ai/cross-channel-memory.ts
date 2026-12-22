import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { customerProfiles } from "@/db/schema.v4";

const FEMALE_NAME_HINTS = ["fatema", "ayesha", "aisha", "nusrat", "jahan", "sumaiya", "tania", "sadia", "mim", "farhana", "sabina", "tasnim", "rubina", "nasrin", "রিনা", "ফাতেমা", "আয়েশা", "নুসরাত", "সাদিয়া", "তানিয়া", "সুমাইয়া", "জাহান", "বেগম", "খাতুন", "আক্তার"];
const MALE_NAME_HINTS = ["rahim", "karim", "arfan", "rakib", "sakib", "shakib", "tanvir", "hasan", "hossain", "ahmed", "islam", "mahmud", "fahim", "sohel", "রহিম", "করিম", "রাকিব", "সাকিব", "তানভীর", "হাসান", "হোসেন", "আহমেদ", "ইসলাম", "মাহমুদ"];

/** Infers respectful salutation ("স্যার" / "ম্যাম") from a customer's name when confidence is high. */
export function inferGenderHint(name?: string | null): "male" | "female" | "unknown" {
  if (!name) return "unknown";
  const lower = name.toLowerCase();
  if (FEMALE_NAME_HINTS.some((h) => lower.includes(h))) return "female";
  if (MALE_NAME_HINTS.some((h) => lower.includes(h))) return "male";
  return "unknown";
}

export function salutationForGender(gender: string): string {
  if (gender === "female") return "ম্যাম";
  if (gender === "male") return "স্যার";
  return "স্যার/ম্যাম";
}

/**
 * Loads or creates a unified cross-channel customer profile by phone number
 * so Messenger, Instagram, WhatsApp, Telegram & Web share one customer memory.
 */
export async function upsertCustomerProfile(params: {
  workspaceId: string;
  phone?: string | null;
  displayName?: string | null;
  appendSummary?: string | null;
}) {
  const cleanPhone = (params.phone || "").replace(/\D/g, "");
  if (cleanPhone.length < 8) return null;

  const [existing] = await db
    .select()
    .from(customerProfiles)
    .where(and(eq(customerProfiles.workspaceId, params.workspaceId), eq(customerProfiles.primaryPhone, cleanPhone)))
    .limit(1);

  const detectedGender = inferGenderHint(params.displayName);

  if (existing) {
    const nextSummary = params.appendSummary
      ? [existing.memorySummary, params.appendSummary].filter(Boolean).join(" | ").slice(-1500)
      : existing.memorySummary;

    const [updated] = await db
      .update(customerProfiles)
      .set({
        displayName: existing.displayName || params.displayName || null,
        genderHint: existing.genderHint === "unknown" ? detectedGender : existing.genderHint,
        memorySummary: nextSummary,
        updatedAt: new Date(),
      })
      .where(and(eq(customerProfiles.id, existing.id), eq(customerProfiles.workspaceId, params.workspaceId)))
      .returning();
    return updated;
  }

  const [created] = await db
    .insert(customerProfiles)
    .values({
      workspaceId: params.workspaceId,
      primaryPhone: cleanPhone,
      displayName: params.displayName || null,
      genderHint: detectedGender,
      memorySummary: params.appendSummary || null,
    })
    .returning();
  return created;
}
