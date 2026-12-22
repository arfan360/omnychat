/**
 * /sms-accounting/review — Review Queue
 *
 * Displays transactions that need human review (needsReview = true or status = "needs_review").
 * Users can Approve, Edit & Approve, or Ignore/Reject transactions.
 */

import { getSession } from "@/lib/auth/session";
import { redirect } from "next/navigation";
import { db } from "@/db";
import { getActiveWorkspaceContext } from "@/lib/auth/tenant";
import { smsTransactions, smsTransactionSources } from "@/db/schema.sms";
import { and, desc, eq, or } from "drizzle-orm";
import Link from "next/link";
import ReviewQueueClient, { ReviewItem } from "./ReviewQueueClient";

export default async function ReviewQueuePage() {
  const session = await getSession();
  if (!session) redirect("/login");

  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) redirect("/login");

  const wsId = context.activeWorkspace.id;

  // Fetch pending review items
  const rows = await db
    .select({
      id: smsTransactions.id,
      transactionType: smsTransactions.transactionType,
      confidenceScore: smsTransactions.confidenceScore,
      customerName: smsTransactions.customerName,
      productName: smsTransactions.productName,
      quantity: smsTransactions.quantity,
      totalAmount: smsTransactions.totalAmount,
      paidAmount: smsTransactions.paidAmount,
      dueAmount: smsTransactions.dueAmount,
      notes: smsTransactions.notes,
      smsDate: smsTransactions.smsDate,
      sourceSender: smsTransactionSources.sender,
      sourceBody: smsTransactionSources.smsBody,
      sourceDirection: smsTransactionSources.direction,
    })
    .from(smsTransactions)
    .leftJoin(
      smsTransactionSources,
      eq(smsTransactionSources.transactionId, smsTransactions.id)
    )
    .where(
      and(
        eq(smsTransactions.workspaceId, wsId),
        or(
          eq(smsTransactions.needsReview, true),
          eq(smsTransactions.status, "needs_review")
        )
      )
    )
    .orderBy(desc(smsTransactions.smsDate))
    .limit(50);

  const formattedItems: ReviewItem[] = rows.map((r) => ({
    id: r.id,
    transactionType: r.transactionType,
    confidenceScore: r.confidenceScore,
    customerName: r.customerName,
    productName: r.productName,
    quantity: r.quantity,
    totalAmount: r.totalAmount,
    paidAmount: r.paidAmount,
    dueAmount: r.dueAmount,
    notes: r.notes,
    smsDate: r.smsDate ? r.smsDate.toISOString() : new Date().toISOString(),
    sourceSender: r.sourceSender,
    sourceBody: r.sourceBody,
    sourceDirection: r.sourceDirection,
  }));

  return (
    <div className="space-y-6 p-6">
      {/* Top Breadcrumb & Header */}
      <div>
        <Link
          href="/sms-accounting"
          className="text-xs font-semibold text-neutral-600 dark:text-neutral-400 hover:underline"
        >
          ← SMS Accounting ড্যাশবোর্ড
        </Link>
        <div className="mt-2 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-neutral-900 dark:text-neutral-100">
              পর্যালোচনা কিউ (Review Queue)
            </h1>
            <p className="mt-1 text-sm text-neutral-500 dark:text-neutral-400">
              যেসব SMS-এর তথ্য নিশ্চিতভাবে শনাক্ত করা যায়নি বা যার নির্ভুলতা যাচাই প্রয়োজন, সেগুলোকে এখানে অনুমোদন বা সংশোধন করুন।
            </p>
          </div>
          <div className="flex items-center gap-2">
            <span className="rounded-full bg-amber-100 dark:bg-amber-950/60 px-3 py-1 text-xs font-bold text-amber-800 dark:text-amber-300">
              পেন্ডিং আইটেম: {formattedItems.length}
            </span>
          </div>
        </div>
      </div>

      <ReviewQueueClient workspaceId={wsId} initialItems={formattedItems} />
    </div>
  );
}
