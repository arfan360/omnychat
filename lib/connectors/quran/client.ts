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
    throw new Error("Quran Learning platform connection has no stored credentials.");
  }
  if (!app.baseUrl) throw new Error("Quran Learning platform connection is missing a base URL.");

  const apiKey = decryptSecret({ ciphertext: app.encryptedCredentials, iv: app.credentialsIv, tag: app.credentialsTag });
  return { baseUrl: app.baseUrl, apiKey };
}

async function callQuranPlatformApi<T>(connectedAppId: string, path: string): Promise<T> {
  const { baseUrl, apiKey } = await getCredentials(connectedAppId);
  const response = await fetch(`${baseUrl.replace(/\/$/, "")}${path}`, {
    headers: { "content-type": "application/json", authorization: `Bearer ${apiKey}` },
  });
  if (!response.ok) {
    const body = await response.text().catch(() => "");
    throw new Error(`Quran Learning platform API request failed (${response.status}): ${body || response.statusText}`);
  }
  return response.json() as Promise<T>;
}

export interface StudentProgressResult {
  studentId: string;
  currentSurah: string;
  currentAyah: number;
  memorizationLevel: string; // e.g. "Juz 5 in progress"
  lastSessionDate?: string;
}

/** progress.read */
export async function checkStudentProgress(ctx: ToolContext, connectedAppId: string, studentId: string) {
  return executeTool<StudentProgressResult>(ctx, {
    connectedAppId,
    toolName: "quran.check_progress",
    requiredScope: "progress.read",
    actionSummary: `Checked memorization progress for student ${studentId}`,
    payload: { studentId },
    run: () => callQuranPlatformApi<StudentProgressResult>(connectedAppId, `/api/students/${encodeURIComponent(studentId)}/progress`),
  });
}

export interface TeacherAvailabilityResult {
  teacherId: string;
  availableSlots: Array<{ dayOfWeek: string; startTime: string; endTime: string }>;
}

/** teachers.read */
export async function checkTeacherAvailability(ctx: ToolContext, connectedAppId: string, teacherId: string) {
  return executeTool<TeacherAvailabilityResult>(ctx, {
    connectedAppId,
    toolName: "quran.check_teacher_availability",
    requiredScope: "teachers.read",
    actionSummary: `Checked availability for teacher ${teacherId}`,
    payload: { teacherId },
    run: () => callQuranPlatformApi<TeacherAvailabilityResult>(connectedAppId, `/api/teachers/${encodeURIComponent(teacherId)}/availability`),
  });
}

export interface NextSessionResult {
  studentId: string;
  scheduledAt: string; // ISO timestamp
  teacherName: string;
  sessionType: "recitation" | "memorization" | "tajweed";
}

/** sessions.read */
export async function getNextSession(ctx: ToolContext, connectedAppId: string, studentId: string) {
  return executeTool<NextSessionResult>(ctx, {
    connectedAppId,
    toolName: "quran.get_next_session",
    requiredScope: "sessions.read",
    actionSummary: `Retrieved next scheduled session for student ${studentId}`,
    payload: { studentId },
    run: () => callQuranPlatformApi<NextSessionResult>(connectedAppId, `/api/students/${encodeURIComponent(studentId)}/next-session`),
  });
}
