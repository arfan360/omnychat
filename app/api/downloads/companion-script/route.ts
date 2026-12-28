import fs from "node:fs/promises";
import path from "node:path";
import { NextRequest, NextResponse } from "next/server";

/**
 * GET /api/downloads/companion-script
 * Serves the latest `companion.mjs`. Checks `desktop-helper/companion.mjs` on local
 * servers and cleanly falls back to the static CDN copy at `/downloads/companion.mjs`
 * so Vercel serverless deployments never return 404.
 */
export async function GET(request: NextRequest) {
  for (const candidate of [
    path.join(/*turbopackIgnore: true*/ process.cwd(), "public", "downloads", "companion.mjs"),
    path.join(/*turbopackIgnore: true*/ process.cwd(), "desktop-helper", "companion.mjs"),
  ]) {
    try {
      const content = await fs.readFile(candidate, "utf8");
      return new NextResponse(content, {
        status: 200,
        headers: {
          "Content-Type": "text/javascript; charset=utf-8",
          "Content-Disposition": 'attachment; filename="companion.mjs"',
          "Cache-Control": "no-store",
        },
      });
    } catch {
      // Try next source
    }
  }

  return NextResponse.redirect(new URL("/downloads/companion.mjs", request.url));
}
