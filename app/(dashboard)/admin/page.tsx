import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { getSession } from "@/lib/auth/session";
import { isSuperAdminEmail, isSuperAdminDomain } from "@/lib/auth/super-admin";
import AdminClientView from "./AdminClientView";

export default async function SuperAdminPage() {
  const session = await getSession();
  if (!session) redirect("/login");

  // 1. Check if user email is authorized as super admin
  if (!isSuperAdminEmail(session.email)) {
    redirect("/dashboard");
  }

  // 2. Enforce superadmin.com domain requirement
  const headersList = await headers();
  const host = headersList.get("host") || "";
  if (!isSuperAdminDomain(host)) {
    // If accessed from regular merchant dashboard domain, redirect to /dashboard
    redirect("/dashboard");
  }

  return (
    <div className="p-4 sm:p-6 md:p-8 max-w-7xl mx-auto space-y-6 font-sans">
      <AdminClientView currentAdminEmail={session.email} />
    </div>
  );
}

