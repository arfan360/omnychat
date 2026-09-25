import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth/session";
import { isSuperAdminEmail } from "@/lib/auth/super-admin";
import AdminClientView from "./AdminClientView";

export default async function SuperAdminPage() {
  const session = await getSession();
  if (!session) redirect("/login");

  if (!isSuperAdminEmail(session.email)) {
    redirect("/dashboard");
  }

  return (
    <div className="p-4 sm:p-6 md:p-8 max-w-7xl mx-auto space-y-6 font-sans">
      <AdminClientView currentAdminEmail={session.email} />
    </div>
  );
}
