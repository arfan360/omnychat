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
    throw new Error("Education platform connection has no stored credentials.");
  }
  if (!app.baseUrl) throw new Error("Education platform connection is missing a base URL.");

  const apiKey = decryptSecret({ ciphertext: app.encryptedCredentials, iv: app.credentialsIv, tag: app.credentialsTag });
  return { baseUrl: app.baseUrl, apiKey };
}

async function callEducationApi<T>(connectedAppId: string, path: string): Promise<T> {
  const { baseUrl, apiKey } = await getCredentials(connectedAppId);
  const response = await fetch(`${baseUrl.replace(/\/$/, "")}${path}`, {
    headers: { "content-type": "application/json", authorization: `Bearer ${apiKey}` },
  });
  if (!response.ok) {
    const body = await response.text().catch(() => "");
    throw new Error(`Education platform API request failed (${response.status}): ${body || response.statusText}`);
  }
  return response.json() as Promise<T>;
}

export interface CourseLookupResult {
  id: string;
  title: string;
  instructor: string;
  price: number;
  currency: string;
  seatsAvailable?: number;
}

/** courses.read */
export async function lookupCourse(ctx: ToolContext, connectedAppId: string, query: { courseId?: string; courseName?: string }) {
  return executeTool<CourseLookupResult>(ctx, {
    connectedAppId,
    toolName: "education.lookup_course",
    requiredScope: "courses.read",
    actionSummary: `Looked up course ${query.courseId ?? query.courseName}`,
    payload: query,
    run: () =>
      callEducationApi<CourseLookupResult>(
        connectedAppId,
        query.courseId
          ? `/api/courses/${encodeURIComponent(query.courseId)}`
          : `/api/courses/search?q=${encodeURIComponent(query.courseName ?? "")}`
      ),
  });
}

export interface EnrollmentStatusResult {
  studentId: string;
  courseId: string;
  status: "enrolled" | "waitlisted" | "completed" | "not_enrolled";
  progressPercent?: number;
}

/** enrollment.read */
export async function checkEnrollmentStatus(ctx: ToolContext, connectedAppId: string, studentId: string, courseId: string) {
  return executeTool<EnrollmentStatusResult>(ctx, {
    connectedAppId,
    toolName: "education.check_enrollment",
    requiredScope: "enrollment.read",
    actionSummary: `Checked enrollment status for student ${studentId} in course ${courseId}`,
    payload: { studentId, courseId },
    run: () =>
      callEducationApi<EnrollmentStatusResult>(
        connectedAppId,
        `/api/students/${encodeURIComponent(studentId)}/enrollments/${encodeURIComponent(courseId)}`
      ),
  });
}

export interface ClassScheduleResult {
  courseId: string;
  sessions: Array<{ dayOfWeek: string; startTime: string; endTime: string }>;
}

/** schedule.read */
export async function getClassSchedule(ctx: ToolContext, connectedAppId: string, courseId: string) {
  return executeTool<ClassScheduleResult>(ctx, {
    connectedAppId,
    toolName: "education.get_schedule",
    requiredScope: "schedule.read",
    actionSummary: `Retrieved class schedule for course ${courseId}`,
    payload: { courseId },
    run: () => callEducationApi<ClassScheduleResult>(connectedAppId, `/api/courses/${encodeURIComponent(courseId)}/schedule`),
  });
}
