import type { Metadata } from "next";
import "./globals.css";
import { Providers } from "./providers";

// Uses system font stack rather than next/font/google — this sandbox's
// network egress does not allow fonts.googleapis.com, and pinning to a
// self-hosted/system stack avoids taking a network dependency on Google
// Fonts in production at all, which is a reasonable default regardless.
export const metadata: Metadata = {
  title: "Omnichat — Omnichannel AI Chatbot Platform",
  description: "One inbox. All channels. One AI. Complete control.",
  manifest: "/manifest.json",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "Omnichat",
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    // suppressHydrationWarning: next-themes sets the `dark`/`light` class
    // on <html> before React hydrates (via an inline script) to avoid a
    // flash of the wrong theme — that necessarily makes the server-
    // rendered class attribute differ from the client's first paint,
    // which is the one, intentional exception to normal hydration
    // matching. This is next-themes' documented, required setup.
    <html lang="en" className="h-full antialiased" suppressHydrationWarning>
      <body className="min-h-full flex flex-col font-sans bg-white text-neutral-900 dark:bg-neutral-950 dark:text-neutral-100">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
