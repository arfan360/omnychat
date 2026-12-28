import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth/session";
import { getActiveWorkspaceContext } from "@/lib/auth/tenant";
import { getWorkspaceAiAccessLive } from "@/lib/ai/admin-api-access";
import { AssistantClient } from "./AssistantClient";

export default async function AssistantPage() {
  const session = await getSession();
  if (!session) redirect("/login?redirect=%2Fassistant");

  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) redirect("/dashboard");

  const access = await getWorkspaceAiAccessLive(context.activeWorkspace.id);

  return (
    <AssistantClient
      workspaceName={context.activeWorkspace.name}
      hasWorkspaceApiKey={access.byokKeyCount > 0}
      configuredProviderCount={access.byokKeyCount}
      initialAllowAdminApi={access.allowAdminApi}
      initialDailyQuota={access.dailyAiQuota}
      initialUsedToday={access.usedToday}
      hasSystemEnvKey={access.hasSystemEnvKey}
    />
  );
}
