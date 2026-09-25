import { getSession } from "./session";

/**
 * Super Admin authorization utility.
 * The primary Super Admin is configured via SUPER_ADMIN_EMAIL environment variable,
 * with fallback to the project administrator email.
 */
export function isSuperAdminEmail(email?: string | null): boolean {
  if (!email) return false;
  const configured = (process.env.SUPER_ADMIN_EMAIL || "jahanbushra978@gmail.com").toLowerCase().trim();
  const current = email.toLowerCase().trim();
  return current === configured;
}

/**
 * Verifies if the currently logged-in user is a Super Admin.
 */
export async function requireSuperAdmin(): Promise<{ userId: string; email: string }> {
  const session = await getSession();
  if (!session || !isSuperAdminEmail(session.email)) {
    throw new Error("Unauthorized: Super Admin access required.");
  }
  return { userId: session.userId, email: session.email };
}
