import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSession } from "@/lib/auth/session";
import { getActiveWorkspaceContext } from "@/lib/auth/tenant";
import { db } from "@/db";
import { products } from "@/db/schema.ecommerce";
import { eq, desc } from "drizzle-orm";
import { invalidateWorkspaceCatalogCache } from "@/lib/ai/memory-cache";

const CreateProductSchema = z.object({
  name: z.string().trim().min(1).max(160),
  slug: z.string().trim().max(180).optional(),
  description: z.string().max(2000).optional().nullable(),
  price: z.coerce.number().min(0).max(10000000),
  regularPrice: z.coerce.number().min(0).max(10000000).optional().nullable(),
  stockQuantity: z.coerce.number().int().min(0).max(1000000).optional(),
  images: z.array(z.string().max(1000)).max(20).optional(),
  sizes: z.array(z.string().max(60)).max(30).optional(),
  colors: z.array(z.string().max(60)).max(30).optional(),
  category: z.string().trim().max(80).optional(),
});

export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace" }, { status: 400 });

  const wsId = context.activeWorkspace.id;

  let productList = await db
    .select()
    .from(products)
    .where(eq(products.workspaceId, wsId))
    .orderBy(desc(products.createdAt))
    .limit(50);

  // If no products exist yet for this workspace, auto-seed 3 demo items
  if (productList.length === 0) {
    const demoItems = [
      {
        workspaceId: wsId,
        name: "প্রিমিয়াম কটপ পাঞ্জাবি (কালো)",
        slug: "premium-cotton-panjabi-black",
        description: "১০০% প্রিমিয়াম সুতি কাপড়ের তৈরি ক্লাসিক পাঞ্জাবি। ঈদ ও বিশেষ অনুষ্ঠানের জন্য মানানসই।",
        price: "1450.00",
        regularPrice: "1850.00",
        stockQuantity: 45,
        images: ["https://images.unsplash.com/photo-1598033129183-c4f50c736f10?w=600&auto=format&fit=crop&q=80"],
        sizes: ["M (40)", "L (42)", "XL (44)", "XXL (46)"],
        colors: ["কালো", "সাদা", "নেভি ব্লু"],
        category: "Panjabi",
      },
      {
        workspaceId: wsId,
        name: "অ্যারাবিয়ান ব্ল্যাক আতর (১২ মি.লি.)",
        slug: "arabian-black-attar-12ml",
        description: "অ্যালকোহলমুক্ত দীর্ঘস্থায়ী মিষ্টি রাজকীয় সুবাস। দৈনন্দিন ব্যবহার ও উপহারের জন্য আদর্শ।",
        price: "650.00",
        regularPrice: "850.00",
        stockQuantity: 120,
        images: ["https://images.unsplash.com/photo-1592945403244-b3fbafd7f539?w=600&auto=format&fit=crop&q=80"],
        sizes: ["12ml"],
        colors: ["Gold Bottle"],
        category: "Attar",
      },
      {
        workspaceId: wsId,
        name: "হাতে বোনা সুতি জায়নামাজ (তুর্কি ডিজাইন)",
        slug: "turkish-cotton-jainamaz",
        description: "কোমল ও আরামদায়ক প্রিমিয়াম তুর্কি কাপড়ের জায়নামাজ। সহজে ভাঁজ করে বহনযোগ্য।",
        price: "850.00",
        regularPrice: "1100.00",
        stockQuantity: 60,
        images: ["https://images.unsplash.com/photo-1584286595398-a59f21d313f5?w=600&auto=format&fit=crop&q=80"],
        sizes: ["Standard"],
        colors: ["মেরুন", "সবুজ", "নীল"],
        category: "Prayer",
      },
    ];

    for (const item of demoItems) {
      await db.insert(products).values(item);
    }

    productList = await db
      .select()
      .from(products)
      .where(eq(products.workspaceId, wsId))
      .orderBy(desc(products.createdAt));
  }

  return NextResponse.json({ products: productList });
}

export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace" }, { status: 400 });

  if (!["owner", "admin"].includes(context.activeWorkspace.role)) {
    return NextResponse.json({ error: "শুধুমাত্র মালিক বা অ্যাডমিন প্রোডাক্ট যোগ করতে পারবেন।" }, { status: 403 });
  }

  const rawBody = await req.json().catch(() => ({}));
  const parsed = CreateProductSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json({ error: "সঠিক প্রোডাক্ট তথ্য (নাম ও দাম) দিন।" }, { status: 400 });
  }
  const body = parsed.data;

  const slug = (body.slug || body.name)
    .toLowerCase()
    .replace(/[^\w\u0980-\u09FF]+/g, "-")
    .replace(/^-+|-+$/g, "");

  const [newProd] = await db
    .insert(products)
    .values({
      workspaceId: context.activeWorkspace.id,
      name: body.name,
      slug: slug || `product-${Date.now()}`,
      description: body.description || null,
      price: String(body.price),
      regularPrice: body.regularPrice !== undefined && body.regularPrice !== null ? String(body.regularPrice) : null,
      stockQuantity: body.stockQuantity ?? 100,
      images: body.images ?? [],
      sizes: body.sizes ?? [],
      colors: body.colors ?? [],
      category: body.category || "General",
    })
    .returning();

  invalidateWorkspaceCatalogCache(context.activeWorkspace.id);
  return NextResponse.json({ success: true, product: newProd });
}
