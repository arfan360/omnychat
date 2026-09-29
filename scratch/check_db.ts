import { db } from "../db";
import { workspaces } from "../db/schema.core";
import { aiAgents, aiProviderKeys } from "../db/schema.ai";
import { aiCalls, aiCallMessages } from "../db/schema.voice";
import { eq } from "drizzle-orm";

async function main() {
  console.log("Checking DB records...");
  try {
    const wsList = await db.select({ id: workspaces.id, name: workspaces.name }).from(workspaces).limit(5);
    console.log("Workspaces:", wsList);

    if (wsList.length === 0) {
      console.log("No workspaces found.");
      return;
    }

    const ws = wsList[0];
    const keys = await db.select().from(aiProviderKeys).where(eq(aiProviderKeys.workspaceId, ws.id));
    console.log("Provider keys for ws:", keys.map(k => ({ provider: k.provider, label: k.label, isActive: k.isActive })));

    const agents = await db.select().from(aiAgents).where(eq(aiAgents.workspaceId, ws.id));
    console.log("Agents for ws:", agents.map(a => ({ id: a.id, name: a.name, isActive: a.isActive })));
  } catch (err) {
    console.error("DB connection error:", err);
  }
}

main().then(() => process.exit(0)).catch((err) => {
  console.error(err);
  process.exit(1);
});
