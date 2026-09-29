import { db } from "@/db";
import { aiCalls, aiCallMessages } from "@/db/schema.voice";
import { and, desc, eq, isNull } from "drizzle-orm";

/**
 * Deterministic phase model for a live call.
 *
 * The database keeps the existing `call_status` enum untouched (no migration),
 * and human-connected is expressed through `transferred_to` — the same column
 * the rest of the product already reads. `deriveCallPhase` is the single place
 * that maps those two fields onto the state machine:
 *
 *   RINGING/ACTIVE (AI)  -> ai_active      (status = active | connecting)
 *   TRANSFER_REQUESTED   -> transferring   (status = transferring, transferredTo = null)
 *   HUMAN_CONNECTED      -> human_connected (transferredTo set)
 *   COMPLETED            -> ended          (status = completed | failed | missed)
 */
export type CallPhase =
  | "connecting"
  | "ai_active"
  | "transferring"
  | "human_connected"
  | "ended";

/** Nobody picked up the transfer within this window -> revert to AI. */
export const TRANSFER_TIMEOUT_MS = 5 * 60 * 1000;

export function deriveCallPhase(
  status: string | null | undefined,
  transferredTo: string | null | undefined
): CallPhase {
  if (status === "completed" || status === "failed" || status === "missed") return "ended";
  if (transferredTo) return "human_connected";
  if (status === "transferring") return "transferring";
  if (status === "connecting") return "connecting";
  return "ai_active";
}

export function isTerminalStatus(status: string | null | undefined): boolean {
  return status === "completed" || status === "failed" || status === "missed";
}

/**
 * Reverts a call that is still 'transferring' with nobody on the other end back
 * to the AI phase, so the customer never sits in hold music forever.
 *
 * `ai_calls` has no `updated_at` column, so the transfer timestamp is derived
 * from the system message written when the transfer was requested. While a call
 * is in 'transferring' with no `transferred_to`, the only system rows are that
 * transfer message (accept/decline/end all move the status off 'transferring').
 * No schema migration required.
 *
 * Returns true when a revert actually happened.
 */
export async function reclaimStaleTransfer(callId: string, workspaceId: string): Promise<boolean> {
  const [call] = await db
    .select({ status: aiCalls.status, transferredTo: aiCalls.transferredTo })
    .from(aiCalls)
    .where(and(eq(aiCalls.id, callId), eq(aiCalls.workspaceId, workspaceId)))
    .limit(1);

  if (!call || call.status !== "transferring" || call.transferredTo) return false;

  const [transferMsg] = await db
    .select({ createdAt: aiCallMessages.createdAt })
    .from(aiCallMessages)
    .where(and(eq(aiCallMessages.callId, callId), eq(aiCallMessages.speaker, "system")))
    .orderBy(desc(aiCallMessages.createdAt))
    .limit(1);

  const requestedAt = transferMsg?.createdAt;
  if (!requestedAt || Date.now() - requestedAt.getTime() < TRANSFER_TIMEOUT_MS) return false;

  const [reverted] = await db
    .update(aiCalls)
    .set({ status: "active" })
    .where(
      and(
        eq(aiCalls.id, callId),
        eq(aiCalls.workspaceId, workspaceId),
        eq(aiCalls.status, "transferring"),
        isNull(aiCalls.transferredTo)
      )
    )
    .returning({ id: aiCalls.id });

  if (!reverted) return false;

  await db.insert(aiCallMessages).values({
    callId,
    workspaceId,
    speaker: "system",
    transcriptText: "কোনো প্রতিনিধি রিসিভ করেননি — এআই সহকারী পুনরায় কথোপকথন চালাচ্ছে।",
  });
  return true;
}
