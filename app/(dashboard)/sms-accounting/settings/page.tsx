/**
 * /sms-accounting/settings — SMS Accounting Configuration
 *
 * Manage:
 * - Trusted Senders (bKash, Nagad, Banks, Couriers)
 * - Ignored Senders (Personal, Spam)
 * - Custom Keywords
 * - Auto-confirm threshold
 * - Custom learned parser rules
 */

import { getSession } from "@/lib/auth/session";
import { redirect } from "next/navigation";
import { db } from "@/db";
import { getActiveWorkspaceContext } from "@/lib/auth/tenant";
import { smsFilterConfig, smsParserRules } from "@/db/schema.sms";
import { desc, eq } from "drizzle-orm";
import Link from "next/link";
import SettingsClient from "./SettingsClient";

export default async function SettingsPage() {
  const session = await getSession();
  if (!session) redirect("/login");

  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) redirect("/login");

  const wsId = context.activeWorkspace.id;

  // 1. Fetch current filter config
  const [configRow] = await db
    .select()
    .from(smsFilterConfig)
    .where(eq(smsFilterConfig.workspaceId, wsId))
    .limit(1);

  const initialConfig = {
    trustedSenders: (configRow?.trustedSenders as string[]) ?? [
      "BKASH",
      "NAGAD",
      "ROCKET",
      "UPAY",
      "STEADFAST",
      "REDX",
      "PATHAO",
      "PAPERFLY",
    ],
    ignoredSenders: (configRow?.ignoredSenders as string[]) ?? [],
    customKeywords: (configRow?.customKeywords as string[]) ?? [],
    autoConfirmThreshold: parseFloat(configRow?.autoConfirmThreshold ?? "0.80"),
  };

  // 2. Fetch learned rules
  const rules = await db
    .select()
    .from(smsParserRules)
    .where(eq(smsParserRules.workspaceId, wsId))
    .orderBy(desc(smsParserRules.createdAt));

  const initialRules = rules.map((r) => ({
    id: r.id,
    senderPattern: r.senderPattern,
    bodyPattern: r.bodyPattern,
    transactionType: r.transactionType,
    fieldMappings: (r.fieldMappings as Record<string, string>) ?? {},
    exampleSmsBody: r.exampleSmsBody,
    createdAt: r.createdAt.toISOString(),
  }));

  return (
    <div className="space-y-6 p-6">
      {/* Top Header */}
      <div>
        <Link
          href="/sms-accounting"
          className="text-xs font-semibold text-neutral-600 dark:text-neutral-400 hover:underline"
        >
          ← SMS Accounting ড্যাশবোর্ড
        </Link>
        <div className="mt-2">
          <h1 className="text-2xl font-bold tracking-tight text-neutral-900 dark:text-neutral-100">
            SMS সেটিংস ও ফিল্টারিং
          </h1>
          <p className="mt-1 text-sm text-neutral-500 dark:text-neutral-400">
            বিশ্বস্ত প্রেরক, ব্যক্তিগত নম্বর ফিল্টার এবং স্বয়ংক্রিয় শনাক্তকরণ কনফিগারেশন।
          </p>
        </div>
      </div>

      <SettingsClient
        workspaceId={wsId}
        initialConfig={initialConfig}
        initialRules={initialRules}
      />
    </div>
  );
}
