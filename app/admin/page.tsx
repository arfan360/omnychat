import { getSession } from "@/lib/auth/session";
import AdminClientView from "./AdminClientView";
import AdminBillingPanel from "./AdminBillingPanel";
import AdminMeteringPanel from "./AdminMeteringPanel";

export default async function SuperAdminPage() {
  const session = await getSession();
  return (
    <div className="space-y-8">
      <AdminClientView currentAdminEmail={session?.email || ""} />
      <AdminMeteringPanel />
      <AdminBillingPanel />
    </div>
  );
}
