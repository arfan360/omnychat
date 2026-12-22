import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth/session";
import AutomaticClient from "./AutomaticClient";

export default async function AutomaticPage() {
  const session = await getSession();
  if (!session) redirect("/login");

  return <AutomaticClient />;
}
