import { getSession } from "./session";

/**
 * Super Admin authorization utility.
 * The primary Super Admin is configured via SUPER_ADMIN_EMAIL environment variable
 * (comma-separated list of authorized email addresses).
 */
export function isSuperAdminEmail(email?: string | null): boolean {
  if (!email) return false;
  const configuredRaw = process.env.SUPER_ADMIN_EMAIL || "test@omnichat.com,jahanbushra978@gmail.com";
  const configuredList = configuredRaw
    .toLowerCase()
    .split(",")
    .map((e) => e.trim())
    .filter(Boolean);
  const current = email.toLowerCase().trim();
  return configuredList.includes(current);
}

/**
 * Checks if the request comes from the designated Super Admin domain (e.g. superadmin.com).
 * In development, localhost is permitted for testing unless strictly in production.
 */
export function isSuperAdminDomain(host?: string | null): boolean {
  if (!host) return true; // fallback if host header is not provided
  const cleanHost = host.toLowerCase().split(":")[0].trim();
  const configuredDomain = (process.env.SUPER_ADMIN_DOMAIN || "superadmin.com").toLowerCase().trim();

  // Exact match to configured domain (e.g. superadmin.com) or subdomain (e.g. superadmin.localhost)
  if (cleanHost === configuredDomain || cleanHost.startsWith("superadmin.")) {
    return true;
  }

  // Development convenience
  if (
    process.env.NODE_ENV !== "production" &&
    (cleanHost === "localhost" ||
      cleanHost === "127.0.0.1" ||
      cleanHost.startsWith("192.168.") ||
      cleanHost.startsWith("10.") ||
      cleanHost.endsWith(".local"))
  ) {
    return true;
  }

  return false;
}

/**
 * Verifies if the currently logged-in user is a Super Admin.
 */
export async function requireSuperAdmin(host?: string | null): Promise<{ userId: string; email: string }> {
  if (host && !isSuperAdminDomain(host)) {
    throw new Error("Unauthorized: Super Admin panel is strictly restricted to superadmin.com");
  }

  const session = await getSession();
  if (!session || !isSuperAdminEmail(session.email)) {
    throw new Error("Unauthorized: Super Admin access required.");
  }
  return { userId: session.userId, email: session.email };
}

