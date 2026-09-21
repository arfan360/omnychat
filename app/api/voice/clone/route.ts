import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { getActiveWorkspaceContext } from "@/lib/auth/tenant";
import { db } from "@/db";
import { aiAgents } from "@/db/schema.ai";
import { eq, and } from "drizzle-orm";
import { cloneOwnerVoice } from "@/lib/voice/cloning";

export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) {
    return NextResponse.json({ error: "No active workspace" }, { status: 400 });
  }

  try {
    const formData = await req.formData();
    const audioFile = formData.get("audio") as File | null;
    const voiceName = (formData.get("voiceName") as string) || `${context.activeWorkspace.name} Owner Voice`;
    const apiKey = (formData.get("apiKey") as string) || undefined;

    if (!audioFile) {
      return NextResponse.json({ error: "Audio sample is required for voice cloning." }, { status: 400 });
    }

    const arrayBuffer = await audioFile.arrayBuffer();
    const audioBuffer = Buffer.from(arrayBuffer);
    const mimeType = audioFile.type || "audio/webm";

    const result = await cloneOwnerVoice({
      audioBuffer,
      mimeType,
      voiceName,
      description: `Cloned voice of owner for workspace ${context.activeWorkspace.name}`,
      apiKey,
    });

    if (!result.success) {
      return NextResponse.json({ error: result.error || "Failed to clone voice." }, { status: 500 });
    }

    // Link cloned voiceId directly to the workspace's active AI agent
    const [existingAgent] = await db
      .select({ id: aiAgents.id })
      .from(aiAgents)
      .where(and(eq(aiAgents.workspaceId, context.activeWorkspace.id), eq(aiAgents.isActive, true)))
      .limit(1);

    if (existingAgent) {
      await db
        .update(aiAgents)
        .set({
          voiceId: result.voiceId,
          updatedAt: new Date(),
        })
        .where(eq(aiAgents.id, existingAgent.id));
    } else {
      await db.insert(aiAgents).values({
        workspaceId: context.activeWorkspace.id,
        name: `${context.activeWorkspace.name} AI`,
        voiceId: result.voiceId,
        greeting: "আসসালামু আলাইকুম! আমি আপনার এআই অ্যাসিস্ট্যান্ট। কীভাবে সহায়তা করতে পারি?",
      });
    }

    return NextResponse.json({
      success: true,
      voiceId: result.voiceId,
      voiceName: result.voiceName,
      isLocalProfile: !!result.isLocalProfile,
      message: result.isLocalProfile
        ? "✓ ভয়েস স্যাম্পল সফলভাবে বিশ্লেষণ করে লোকাল প্রোফাইল সক্রিয় করা হয়েছে।"
        : "✓ ElevenLabs Neural Voice সফলভাবে ক্লোন হয়েছে এবং এআই এজেন্টে যুক্ত হয়েছে!",
    });
  } catch (err) {
    console.error("Voice clone endpoint error:", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Internal error cloning voice" },
      { status: 500 }
    );
  }
}
