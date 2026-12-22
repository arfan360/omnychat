/**
 * POST /api/sms/import/batch
 *
 * Receives a batch of pre-parsed SMS items from the Android app and
 * persists them to the database. Called repeatedly during import;
 * each call processes up to 500 SMS.
 *
 * The Android app:
 * 1. Reads SMS from ContentProvider
 * 2. Runs classifier on-device (personal SMS never leave the device)
 * 3. Runs parser on-device
 * 4. POSTs only the parsed results here (no raw personal SMS)
 *
 * Body: {
 *   workspaceId: string,
 *   importSessionId: string,
 *   batchLastTimestamp: number,  ← Android DATE of last SMS in batch (ms)
 *   items: BatchSmsItem[]
 * }
 */

import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { requireWorkspaceRole } from "@/lib/auth/tenant";
import { processBatch } from "@/lib/sms/batch-processor";
import { z } from "zod";

const parsedSchema = z.object({
  transactionType: z.enum([
    "SALE", "PAYMENT", "RETURN", "CANCEL", "DUE", "DELIVERY",
    "ORDER", "EXPENSE", "OTHER", "PERSONAL", "UNKNOWN",
  ]),
  confidence: z.enum(["HIGH", "MEDIUM", "LOW"]),
  confidenceScore: z.number().min(0).max(1),
  customerName: z.string().nullable(),
  productName: z.string().nullable(),
  quantity: z.number().int().nullable(),
  unitPrice: z.number().nullable(),
  totalAmount: z.number().nullable(),
  paidAmount: z.number().nullable(),
  dueAmount: z.number().nullable(),
  returnAmount: z.number().nullable(),
  needsAiFallback: z.boolean(),
});

const itemSchema = z.object({
  sender: z.string(),
  receiver: z.string(),
  smsTimestamp: z.number(),
  direction: z.enum(["INBOX", "SENT"]),
  body: z.string().max(4000),
  parsed: parsedSchema,
});

import { authenticateCallingDevice } from "@/lib/voice/device-auth";

const bodySchema = z.object({
  workspaceId: z.string().uuid().optional(),
  importSessionId: z.string().uuid(),
  batchLastTimestamp: z.number(),
  items: z.array(itemSchema).max(500),
});

export async function POST(req: NextRequest) {
  try {
    const raw = await req.json();
    const parsed = bodySchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid request body", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    let resolvedWorkspaceId: string | null = null;
    const session = await getSession();
    if (session) {
      if (!parsed.data.workspaceId) {
        return NextResponse.json({ error: "workspaceId is required" }, { status: 400 });
      }
      resolvedWorkspaceId = parsed.data.workspaceId;
      await requireWorkspaceRole(session.userId, resolvedWorkspaceId, ["owner", "admin", "agent"]);
    } else {
      try {
        const device = await authenticateCallingDevice(req);
        resolvedWorkspaceId = device.workspaceId;
      } catch {
        return NextResponse.json({ error: "Unauthorized: session or device token required" }, { status: 401 });
      }
    }

    const { importSessionId, batchLastTimestamp, items } = parsed.data;

    const result = await processBatch({
      workspaceId: resolvedWorkspaceId!,
      importSessionId,
      items,
      batchLastTimestamp,
    });

    return NextResponse.json(result, { status: 200 });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Internal error";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
