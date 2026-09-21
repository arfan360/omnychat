import { db } from "@/db";
import { connectedApps } from "@/db/schema.connected-apps";
import { eq } from "drizzle-orm";
import { decryptSecret } from "@/lib/security/encryption";
import { executeTool, type ToolContext } from "@/lib/ai/tools/registry";

async function getCredentials(connectedAppId: string) {
  const [app] = await db
    .select({
      baseUrl: connectedApps.baseUrl,
      encryptedCredentials: connectedApps.encryptedCredentials,
      credentialsIv: connectedApps.credentialsIv,
      credentialsTag: connectedApps.credentialsTag,
    })
    .from(connectedApps)
    .where(eq(connectedApps.id, connectedAppId))
    .limit(1);

  if (!app?.encryptedCredentials || !app.credentialsIv || !app.credentialsTag) {
    throw new Error(
      "Rahmania Institute connection has no stored credentials. Complete setup under " +
        "Connected Apps → Rahmania Institute before enabling this tool."
    );
  }
  if (!app.baseUrl) throw new Error("Rahmania Institute connection is missing a base URL.");

  const apiKey = decryptSecret({
    ciphertext: app.encryptedCredentials,
    iv: app.credentialsIv,
    tag: app.credentialsTag,
  });

  return { baseUrl: app.baseUrl, apiKey };
}

async function callInstituteApi<T>(connectedAppId: string, path: string): Promise<T> {
  const { baseUrl, apiKey } = await getCredentials(connectedAppId);
  const response = await fetch(`${baseUrl.replace(/\/$/, "")}${path}`, {
    headers: { "content-type": "application/json", authorization: `Bearer ${apiKey}` },
  });
  if (!response.ok) {
    const body = await response.text().catch(() => "");
    throw new Error(`Rahmania Institute API request failed (${response.status}): ${body || response.statusText}`);
  }
  return response.json() as Promise<T>;
}

export interface StudentLookupResult {
  id: string;
  name: string;
  class: string;
  guardianContact?: string;
}

/** students.read */
export async function lookupStudent(ctx: ToolContext, connectedAppId: string, query: { studentId?: string; studentName?: string }) {
  return executeTool<StudentLookupResult>(ctx, {
    connectedAppId,
    toolName: "rahmania.lookup_student",
    requiredScope: "students.read",
    actionSummary: `Looked up student ${query.studentId ?? query.studentName}`,
    payload: query,
    run: () =>
      callInstituteApi<StudentLookupResult>(
        connectedAppId,
        query.studentId
          ? `/api/students/${encodeURIComponent(query.studentId)}`
          : `/api/students/search?q=${encodeURIComponent(query.studentName ?? "")}`
      ),
  });
}

export interface AttendanceResult {
  studentId: string;
  presentDays: number;
  totalDays: number;
  period: string;
}

/** attendance.read */
export async function checkAttendance(ctx: ToolContext, connectedAppId: string, studentId: string) {
  return executeTool<AttendanceResult>(ctx, {
    connectedAppId,
    toolName: "rahmania.check_attendance",
    requiredScope: "attendance.read",
    actionSummary: `Checked attendance for student ${studentId}`,
    payload: { studentId },
    run: () => callInstituteApi<AttendanceResult>(connectedAppId, `/api/students/${encodeURIComponent(studentId)}/attendance`),
  });
}

export interface FeeStatusResult {
  studentId: string;
  totalDue: number;
  currency: string;
  status: "paid" | "partial" | "overdue";
}

/** fees.read */
export async function checkFeeStatus(ctx: ToolContext, connectedAppId: string, studentId: string) {
  return executeTool<FeeStatusResult>(ctx, {
    connectedAppId,
    toolName: "rahmania.check_fees",
    requiredScope: "fees.read",
    actionSummary: `Checked fee status for student ${studentId}`,
    payload: { studentId },
    run: () => callInstituteApi<FeeStatusResult>(connectedAppId, `/api/students/${encodeURIComponent(studentId)}/fees`),
  });
}

/**
 * salary.read — deliberately the most access-restricted scope in this
 * connector; a workspace should set connected_app_permissions.requiresApproval
 * = true for this scope if salary data is sensitive enough to need a
 * human sign-off before the AI discloses it, even to an authorized asker.
 */
export interface SalaryLookupResult {
  teacherId: string;
  monthlySalary: number;
  currency: string;
}

export async function lookupTeacherSalary(ctx: ToolContext, connectedAppId: string, teacherId: string) {
  return executeTool<SalaryLookupResult>(ctx, {
    connectedAppId,
    toolName: "rahmania.lookup_salary",
    requiredScope: "salary.read",
    actionSummary: `Looked up salary for teacher ${teacherId}`,
    payload: { teacherId },
    run: () => callInstituteApi<SalaryLookupResult>(connectedAppId, `/api/teachers/${encodeURIComponent(teacherId)}/salary`),
  });
}
