import { NextRequest, NextResponse } from "next/server";

function escapeXml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function buildApprovalTwiml(taskId: string | null) {
  const shortRef = taskId ? ` Task reference ${taskId.slice(0, 8)}.` : "";
  const message =
    `Attention. Your Omnichat AI assistant needs your approval before running a sensitive task.${shortRef} ` +
    `Please open the Omnichat app to approve or deny it. For your safety, the task will never auto approve.`;

  return `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Say language="en-US">${escapeXml(message)}</Say>
  <Pause length="1"/>
  <Say language="en-US">Repeating. Please open Omnichat to review your pending approval. Goodbye.</Say>
</Response>`;
}

/**
 * TwiML webhook for Step 3 Twilio Backup Approval Calls.
 * Read-only safety notice — NEVER auto-approves via unverified DTMF/call.
 */
export async function POST(request: NextRequest) {
  const taskId = new URL(request.url).searchParams.get("taskId");
  return new NextResponse(buildApprovalTwiml(taskId), {
    status: 200,
    headers: { "Content-Type": "text/xml; charset=utf-8" },
  });
}

export async function GET(request: NextRequest) {
  const taskId = new URL(request.url).searchParams.get("taskId");
  return new NextResponse(buildApprovalTwiml(taskId), {
    status: 200,
    headers: { "Content-Type": "text/xml; charset=utf-8" },
  });
}
