/**
 * Async event queue for webhook processing, per the spec's requirement
 * to never do full AI processing synchronously inside the webhook
 * request handler.
 *
 * Real implementation target: Upstash QStash (HTTP-based, fits
 * Vercel's serverless functions — no persistent worker process needed).
 * When UPSTASH_QSTASH_TOKEN is set, enqueueMessageProcessing() publishes
 * a job that QStash will POST to /api/queue/process-message on this
 * deployment's public URL.
 *
 * WITHOUT that token (which is the case in this build — no live Upstash
 * account exists here), this falls back to calling the processor
 * in-process, immediately, inside the webhook request. That fallback is
 * explicitly logged and reported — it is the same synchronous-processing
 * behavior the spec says to avoid, kept only so the feature is exercisable
 * end-to-end without a live queue provider. It must be switched to real
 * QStash (or an equivalent) before production.
 */
export interface MessageAttachment {
  type: "image" | "audio" | "file";
  url: string;
  mimeType?: string;
}

export interface MessageProcessingJob {
  workspaceId: string;
  conversationId: string;
  agentId: string;
  customerMessage: string;
  attachments?: MessageAttachment[];
}

export async function enqueueMessageProcessing(job: MessageProcessingJob): Promise<void> {
  const qstashToken = process.env.UPSTASH_QSTASH_TOKEN;
  const publicUrl = process.env.NEXT_PUBLIC_APP_URL;

  if (qstashToken && publicUrl) {
    const response = await fetch("https://qstash.upstash.io/v2/publish/" + `${publicUrl}/api/queue/process-message`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${qstashToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(job),
    });
    if (!response.ok) {
      const body = await response.text().catch(() => "");
      throw new Error(`Failed to enqueue via QStash (${response.status}): ${body}`);
    }
    return;
  }

  // Fallback path — no live queue provider configured in this environment.
  console.warn(
    "[queue] UPSTASH_QSTASH_TOKEN/NEXT_PUBLIC_APP_URL not set — processing message " +
      "inline instead of via a real queue. Configure Upstash QStash before production."
  );
  const { processMessageJob } = await import("@/lib/ai/process-message-job");
  await processMessageJob(job);
}
