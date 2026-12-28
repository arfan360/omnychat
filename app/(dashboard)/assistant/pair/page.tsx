import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth/session";
import { getActiveWorkspaceContext } from "@/lib/auth/tenant";
import { PairDeviceClient } from "./PairDeviceClient";

export default async function PairDevicePage({
  searchParams,
}: {
  searchParams: Promise<{ code?: string }>;
}) {
  const params = await searchParams;
  const code = typeof params.code === "string" ? params.code : "";
  const session = await getSession();
  if (!session) {
    const suffix = code ? `?code=${encodeURIComponent(code)}` : "";
    redirect(`/login?redirect=${encodeURIComponent(`/assistant/pair${suffix}`)}`);
  }

  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) redirect("/dashboard");

  return (
    <PairDeviceClient
      initialCode={code}
      workspaceName={context.activeWorkspace.name}
    />
  );
}
