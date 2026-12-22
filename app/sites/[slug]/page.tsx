import { notFound } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { webProjects } from "@/db/schema.v5";

export default async function PublishedSitePage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;

  const [site] = await db
    .select({ name: webProjects.name, htmlCode: webProjects.htmlCode, status: webProjects.status })
    .from(webProjects)
    .where(and(eq(webProjects.slug, slug.toLowerCase()), eq(webProjects.status, "published")))
    .limit(1);

  if (!site) notFound();

  // Sandboxed iframe rendering ensures tenant-authored HTML cannot steal session cookies
  return (
    <iframe
      title={site.name}
      srcDoc={site.htmlCode}
      sandbox="allow-scripts allow-forms allow-popups"
      className="w-full h-screen border-0 block"
    />
  );
}
