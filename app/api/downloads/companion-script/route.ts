import fs from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";

/**
 * GET /api/downloads/companion-script
 * Serves the latest lightweight `desktop-helper/companion.mjs` directly from our own
 * domain so Windows one-click installers never need to visit GitHub.
 */
export async function GET() {
  try {
    const filePath = path.join(/*turbopackIgnore: true*/ process.cwd(), "desktop-helper", "companion.mjs");
    const content = await fs.readFile(filePath, "utf8");
    return new NextResponse(content, {
      status: 200,
      headers: {
        "Content-Type": "text/javascript; charset=utf-8",
        "Content-Disposition": 'attachment; filename="companion.mjs"',
        "Cache-Control": "no-store",
      },
    });
  } catch {
    return NextResponse.json({ error: "COMPANION_SCRIPT_NOT_FOUND" }, { status: 404 });
  }
}
