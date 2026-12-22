import { getSession } from "@/lib/auth/session";
import AdminClientView from "./AdminClientView";

export default async function SuperAdminPage() {
  const session = await getSession();
  return <AdminClientView currentAdminEmail={session?.email || ""} />;
}
