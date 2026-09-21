import { getWorkspaceProviderKey } from "../lib/ai/provider";

async function main() {
  const workspaceId = "4bb93f24-1d36-4f7c-a2bc-a13d57cdba85";
  const keyRecord = await getWorkspaceProviderKey(workspaceId);
  if (!keyRecord) {
    console.log("No key");
    process.exit(1);
  }

  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?key=${keyRecord.apiKey}`);
  const data = await res.json();
  if (data.models) {
    console.log("AVAILABLE MODELS:");
    data.models.forEach((m: { name: string; supportedGenerationMethods: string[] }) => {
      if (m.supportedGenerationMethods?.includes("generateContent")) {
        console.log("-", m.name.replace("models/", ""));
      }
    });
  } else {
    console.log("ERROR LISTING MODELS:", data);
  }

  process.exit(0);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
