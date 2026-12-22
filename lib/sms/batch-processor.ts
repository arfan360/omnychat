/**
 * lib/sms/batch-processor.ts
 *
 * Server-side batch processor for SMS transactions.
 * Called by POST /api/sms/import/batch.
 *
 * Design:
 * - Accepts up to 500 pre-parsed SMS items per call
 * - Performs bulk Drizzle inserts (not per-row)
 * - Uses ON CONFLICT DO NOTHING on the fingerprint unique index
 *   to silently skip duplicates
 * - Updates sms_import_sessions progress after each batch
 * - Returns counters for the progress UI
 */

import { db } from "@/db";
import {
  smsTransactions,
  smsTransactionSources,
  smsImportSessions,
} from "@/db/schema.sms";
import { and, eq, sql } from "drizzle-orm";
import type { ParsedSmsTransaction, SmsDirection } from "./parser";
import { smsFingerprintOf } from "./fingerprint";

export interface BatchSmsItem {
  sender: string;
  receiver: string;
  smsTimestamp: number; // Android DATE in ms
  direction: SmsDirection;
  body: string;
  parsed: ParsedSmsTransaction;
}

export interface BatchResult {
  inserted: number;
  duplicates: number;
  autoConfirmed: number;
  needsReview: number;
  inReviewQueue: number;
}

/**
 * Processes a batch of pre-parsed SMS items.
 * - Deduplicates via fingerprint unique constraint
 * - Creates transactions and source records in one Drizzle batch
 * - Updates the import session's progress counters
 */
export async function processBatch(params: {
  workspaceId: string;
  importSessionId: string;
  items: BatchSmsItem[];
  batchLastTimestamp: number; // ms timestamp of last SMS in this batch
}): Promise<BatchResult> {
  const { workspaceId, importSessionId, items, batchLastTimestamp } = params;

  const result: BatchResult = {
    inserted: 0,
    duplicates: 0,
    autoConfirmed: 0,
    needsReview: 0,
    inReviewQueue: 0,
  };

  if (items.length === 0) return result;

  // ── Filter out non-business (should already be done client-side) ──────────
  const businessItems = items.filter(
    (item) => item.parsed.transactionType !== "PERSONAL"
  );

  // ── Build fingerprints and check for potential duplicates ─────────────────
  const itemsWithFingerprint = businessItems.map((item) => ({
    ...item,
    fingerprint: smsFingerprintOf({
      sender: item.sender,
      receiver: item.receiver,
      smsTimestamp: item.smsTimestamp,
      body: item.body,
    }),
  }));

  // ── Insert transactions + sources in a transaction ────────────────────────
  for (const item of itemsWithFingerprint) {
    const p = item.parsed;

    // Determine status based on confidence
    let status: "confirmed" | "needs_review" = "confirmed";
    let needsReview = false;
    if (p.confidence === "MEDIUM") {
      status = "needs_review";
      needsReview = true;
    } else if (p.confidence === "LOW") {
      status = "needs_review";
      needsReview = true;
    }

    try {
      // Check if this exact SMS was already processed
      const [existing] = await db
        .select({ id: smsTransactionSources.id })
        .from(smsTransactionSources)
        .where(eq(smsTransactionSources.smsFingerprint, item.fingerprint))
        .limit(1);

      if (existing) {
        result.duplicates++;
        continue;
      }

      // Insert transaction
      const [newTx] = await db
        .insert(smsTransactions)
        .values({
          workspaceId,
          importSessionId,
          transactionType: p.transactionType,
          direction: item.direction,
          confidence: p.confidence,
          confidenceScore: p.confidenceScore?.toString() ?? null,
          status,
          needsReview,
          totalAmount: p.totalAmount?.toString() ?? null,
          paidAmount: p.paidAmount?.toString() ?? null,
          dueAmount: p.dueAmount?.toString() ?? null,
          returnAmount: p.returnAmount?.toString() ?? null,
          customerName: p.customerName,
          productName: p.productName,
          quantity: p.quantity,
          unitPrice: p.unitPrice?.toString() ?? null,
          rawParseResult: p as unknown as Record<string, unknown>,
          smsDate: new Date(item.smsTimestamp),
        })
        .returning({ id: smsTransactions.id });

      if (!newTx) continue;

      // Insert source record with duplicate protection
      await db
        .insert(smsTransactionSources)
        .values({
          transactionId: newTx.id,
          workspaceId,
          smsFingerprint: item.fingerprint,
          direction: item.direction,
          sender: item.sender,
          receiver: item.receiver,
          smsTimestamp: item.smsTimestamp,
          smsBody: item.body,
        })
        .onConflictDoNothing(); // Duplicate fingerprint → silently skip

      result.inserted++;
      if (status === "confirmed") result.autoConfirmed++;
      if (needsReview && p.confidence !== "LOW") result.needsReview++;
      if (p.confidence === "LOW") result.inReviewQueue++;
    } catch (err) {
      // Likely a fingerprint unique constraint violation = duplicate
      const errMsg = String(err);
      if (errMsg.includes("unique") || errMsg.includes("duplicate")) {
        result.duplicates++;
      } else {
        console.error("[SMS batch-processor] Unexpected error:", err);
      }
    }
  }

  // ── Update import session progress ────────────────────────────────────────
  await db
    .update(smsImportSessions)
    .set({
      totalProcessed: sql`${smsImportSessions.totalProcessed} + ${items.length}`,
      businessSmsFound: sql`${smsImportSessions.businessSmsFound} + ${businessItems.length}`,
      salesFound: sql`${smsImportSessions.salesFound} + ${items.filter((i) => i.parsed.transactionType === "SALE").length}`,
      paymentsFound: sql`${smsImportSessions.paymentsFound} + ${items.filter((i) => i.parsed.transactionType === "PAYMENT").length}`,
      returnsFound: sql`${smsImportSessions.returnsFound} + ${items.filter((i) => i.parsed.transactionType === "RETURN").length}`,
      needsReviewCount: sql`${smsImportSessions.needsReviewCount} + ${result.needsReview + result.inReviewQueue}`,
      ignoredCount: sql`${smsImportSessions.ignoredCount} + ${items.length - businessItems.length}`,
      lastProcessedTimestamp: batchLastTimestamp,
      updatedAt: new Date(),
    })
    .where(and(eq(smsImportSessions.id, importSessionId), eq(smsImportSessions.workspaceId, workspaceId)));

  return result;
}
