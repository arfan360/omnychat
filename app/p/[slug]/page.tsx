import { db } from "@/db";
import { products } from "@/db/schema.ecommerce";
import { workspaces } from "@/db/schema.core";
import { eq } from "drizzle-orm";
import { notFound } from "next/navigation";
import ProductCheckoutClient from "./ProductCheckoutClient";

export default async function ProductDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;

  const [product] = await db
    .select()
    .from(products)
    .where(eq(products.slug, slug))
    .limit(1);

  if (!product) notFound();

  const [ws] = await db
    .select({ name: workspaces.name })
    .from(workspaces)
    .where(eq(workspaces.id, product.workspaceId))
    .limit(1);

  const formattedProduct = {
    id: product.id,
    name: product.name,
    slug: product.slug,
    description: product.description,
    price: product.price,
    regularPrice: product.regularPrice,
    stockQuantity: product.stockQuantity,
    images: product.images,
    sizes: product.sizes,
    colors: product.colors,
    category: product.category,
  };

  return (
    <div className="min-h-screen bg-neutral-50 dark:bg-neutral-950 py-6 px-4 sm:px-6">
      <div className="max-w-xl mx-auto space-y-5">
        <ProductCheckoutClient
          product={formattedProduct}
          storeName={ws?.name || "Omnichat Store"}
        />
      </div>
    </div>
  );
}
