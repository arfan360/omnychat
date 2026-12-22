"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

interface ProductProps {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  price: string;
  regularPrice: string | null;
  stockQuantity: number;
  images: string[];
  sizes: string[];
  colors: string[];
  category: string | null;
}

interface Props {
  product: ProductProps;
  storeName: string;
}

export default function ProductCheckoutClient({ product, storeName }: Props) {
  const router = useRouter();
  const [selectedSize, setSelectedSize] = useState<string>(product.sizes[0] || "");
  const [selectedColor, setSelectedColor] = useState<string>(product.colors[0] || "");
  const [quantity, setQuantity] = useState<number>(1);
  const [showOrderForm, setShowOrderForm] = useState<boolean>(false);

  // Form Fields
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [deliveryAddress, setDeliveryAddress] = useState("");
  const [deliveryCity, setDeliveryCity] = useState("Dhaka");
  const [couponCode, setCouponCode] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [activeImage, setActiveImage] = useState<string>(product.images[0] || "");
  const [couponError, setCouponError] = useState<string>("");
  const isOutOfStock = product.stockQuantity <= 0;

  const priceNum = Number(product.price);
  const regularPriceNum = product.regularPrice ? Number(product.regularPrice) : null;
  const deliveryFee = deliveryCity === "Dhaka" ? 70 : 130;
  const totalBill = priceNum * quantity + deliveryFee;

  const handleConfirmOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isOutOfStock) {
      alert("দুঃখিত, পণ্যটি বর্তমানে স্টকে নেই।");
      return;
    }
    if (!customerName || !customerPhone || !deliveryAddress) {
      alert("অনুগ্রহ করে আপনার নাম, মোবাইল নম্বর এবং সম্পূর্ণ ঠিকানা লিখুন।");
      return;
    }

    setCouponError("");
    setIsSubmitting(true);
    try {
      const res = await fetch("/api/public/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          productId: product.id,
          productSlug: product.slug,
          customerName,
          customerPhone,
          deliveryAddress,
          deliveryCity,
          quantity,
          size: selectedSize || undefined,
          color: selectedColor || undefined,
          couponCode: couponCode.trim() || undefined,
        }),
      });

      const data = await res.json();
      if (data.success) {
        if (data.couponError) setCouponError(data.couponError);
        router.push(data.trackingUrl || `/orders/track/${data.orderNumber}`);
      } else {
        alert(data.error || "অর্ডার সম্পন্ন হতে ব্যর্থ হয়েছে।");
      }
    } catch {
      alert("সার্ভার সমস্যা, অনুগ্রহ করে আবার চেষ্টা করুন।");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-3xl overflow-hidden shadow-xs space-y-6 pb-6">
      {/* Product Image Banner */}
      <div className="space-y-2">
      <div className="relative aspect-square sm:aspect-4/3 bg-neutral-100 dark:bg-neutral-800 flex items-center justify-center overflow-hidden">
        {(activeImage || product.images[0]) ? (
          /* eslint-disable-next-line @next/next/no-img-element */
          <img
            src={activeImage || product.images[0]}
            alt={product.name}
            className="w-full h-full object-cover"
          />
        ) : (
          <span className="text-6xl">🛍️</span>
        )}

        <div className="absolute top-4 left-4 bg-white/90 dark:bg-neutral-900/90 backdrop-blur-xs px-3 py-1 rounded-full text-xs font-bold text-neutral-800 dark:text-neutral-200 shadow-xs">
          {storeName}
        </div>

        {regularPriceNum && regularPriceNum > priceNum && (
          <div className="absolute top-4 right-4 bg-red-600 text-white font-bold text-xs px-2.5 py-1 rounded-full shadow-xs">
            ছাড় ৳{(regularPriceNum - priceNum).toLocaleString()}
          </div>
        )}
      </div>
      {product.images.length > 1 && (
        <div className="flex gap-2 px-6 overflow-x-auto pb-1">
          {product.images.map((imgUrl, idx) => (
            <button
              key={idx}
              type="button"
              onClick={() => setActiveImage(imgUrl)}
              className={`w-14 h-14 rounded-xl overflow-hidden shrink-0 border-2 transition cursor-pointer ${
                (activeImage || product.images[0]) === imgUrl
                  ? "border-blue-600"
                  : "border-transparent opacity-70 hover:opacity-100"
              }`}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={imgUrl} alt={`${product.name} ${idx + 1}`} className="w-full h-full object-cover" />
            </button>
          ))}
        </div>
      )}
      </div>

      <div className="px-6 space-y-5">
        {/* Title & Price */}
        <div>
          <span className="text-[11px] font-semibold text-neutral-400 uppercase tracking-wider block">
            {product.category || "General"}
          </span>
          <h1 className="text-xl font-bold text-neutral-900 dark:text-neutral-100 mt-0.5">
            {product.name}
          </h1>

          <div className="flex items-baseline gap-2.5 mt-2">
            <span className="text-2xl font-black text-blue-600 dark:text-blue-400">
              ৳{priceNum.toLocaleString()}
            </span>
            {regularPriceNum && (
              <span className="text-sm line-through text-neutral-400">
                ৳{regularPriceNum.toLocaleString()}
              </span>
            )}
            <span className={`text-xs font-semibold ml-auto px-2.5 py-0.5 rounded-full ${
              isOutOfStock
                ? "text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/40"
                : "text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40"
            }`}>
              {isOutOfStock ? "স্টক আউট" : `স্টকে আছে (${product.stockQuantity} পিস)`}
            </span>
          </div>
        </div>

        {/* Description */}
        {product.description && (
          <p className="text-xs text-neutral-600 dark:text-neutral-400 leading-relaxed border-t border-neutral-100 dark:border-neutral-800 pt-3">
            {product.description}
          </p>
        )}

        {/* Size Selection */}
        {product.sizes.length > 0 && (
          <div className="space-y-1.5 border-t border-neutral-100 dark:border-neutral-800 pt-3">
            <label className="text-xs font-bold text-neutral-800 dark:text-neutral-200 block">
              সাইজ নির্বাচন করুন:
            </label>
            <div className="flex flex-wrap gap-2">
              {product.sizes.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setSelectedSize(s)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition cursor-pointer ${
                    selectedSize === s
                      ? "bg-blue-600 text-white shadow-xs"
                      : "bg-neutral-100 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300 hover:bg-neutral-200"
                  }`}
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Color Selection */}
        {product.colors.length > 0 && (
          <div className="space-y-1.5 border-t border-neutral-100 dark:border-neutral-800 pt-3">
            <label className="text-xs font-bold text-neutral-800 dark:text-neutral-200 block">
              কালার নির্বাচন করুন:
            </label>
            <div className="flex flex-wrap gap-2">
              {product.colors.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setSelectedColor(c)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition cursor-pointer ${
                    selectedColor === c
                      ? "bg-neutral-900 text-white dark:bg-neutral-100 dark:text-neutral-900 shadow-xs"
                      : "bg-neutral-100 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300 hover:bg-neutral-200"
                  }`}
                >
                  {c}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Quantity */}
        <div className="flex items-center justify-between border-t border-neutral-100 dark:border-neutral-800 pt-3 text-xs">
          <span className="font-bold text-neutral-800 dark:text-neutral-200">পরিমাণ:</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setQuantity((q) => Math.max(1, q - 1))}
              className="w-7 h-7 rounded-lg bg-neutral-100 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300 font-bold flex items-center justify-center hover:bg-neutral-200"
            >
              -
            </button>
            <span className="font-bold w-6 text-center text-sm">{quantity}</span>
            <button
              type="button"
              onClick={() => setQuantity((q) => q + 1)}
              className="w-7 h-7 rounded-lg bg-neutral-100 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300 font-bold flex items-center justify-center hover:bg-neutral-200"
            >
              +
            </button>
          </div>
        </div>

        {/* 1-Tap Buy Now CTA Button */}
        {!showOrderForm ? (
          <button
            type="button"
            disabled={isOutOfStock}
            onClick={() => setShowOrderForm(true)}
            className="w-full py-3.5 rounded-2xl bg-blue-600 hover:bg-blue-700 disabled:bg-neutral-400 disabled:cursor-not-allowed text-white font-bold text-sm shadow-md transition cursor-pointer flex items-center justify-center gap-2"
          >
            <span>{isOutOfStock ? "স্টক শেষ (Out of Stock)" : "⚡ Buy Now (এখনই অর্ডার করুন)"}</span>
          </button>
        ) : (
          /* Instant 1-Tap Checkout Form */
          <form
            onSubmit={handleConfirmOrder}
            className="border-t-2 border-dashed border-blue-200 dark:border-blue-900/60 pt-5 space-y-4 animate-in fade-in text-xs"
          >
            <div className="bg-blue-50/60 dark:bg-blue-950/30 p-3 rounded-xl border border-blue-100 dark:border-blue-900/40">
              <p className="font-bold text-blue-900 dark:text-blue-300">
                📝 ক্যাশ অন ডেলিভারি অর্ডার ফরম
              </p>
              <p className="text-[11px] text-blue-700 dark:text-blue-400 mt-0.5">
                কোনো অগ্রিম টাকা ছাড়াই পণ্য হাতে পেয়ে মূল্য পরিশোধ করুন।
              </p>
            </div>

            <div className="space-y-3">
              <div>
                <label className="font-semibold text-neutral-700 dark:text-neutral-300 block mb-1">
                  আপনার পূর্ণ নাম *
                </label>
                <input
                  type="text"
                  required
                  placeholder="যেমন: আরফান আহমেদ"
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  className="w-full rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 p-2.5 text-xs"
                />
              </div>

              <div>
                <label className="font-semibold text-neutral-700 dark:text-neutral-300 block mb-1">
                  মোবাইল নম্বর * (১১ ডিজিট)
                </label>
                <input
                  type="tel"
                  required
                  placeholder="017XXXXXXXX"
                  value={customerPhone}
                  onChange={(e) => setCustomerPhone(e.target.value)}
                  className="w-full rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 p-2.5 text-xs font-mono"
                />
              </div>

              <div>
                <label className="font-semibold text-neutral-700 dark:text-neutral-300 block mb-1">
                  সম্পূর্ণ ডেলিভারি ঠিকানা *
                </label>
                <textarea
                  required
                  rows={2}
                  placeholder="বাসা/হোল্ডিং নম্বর, রোড, এলাকা, থানা ও জেলা"
                  value={deliveryAddress}
                  onChange={(e) => setDeliveryAddress(e.target.value)}
                  className="w-full rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 p-2.5 text-xs"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="font-semibold text-neutral-700 dark:text-neutral-300 block mb-1">
                    ডেলিভারি এলাকা
                  </label>
                  <select
                    value={deliveryCity}
                    onChange={(e) => setDeliveryCity(e.target.value)}
                    className="w-full rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 p-2.5 text-xs"
                  >
                    <option value="Dhaka">ঢাকার ভেতরে (৳৭০)</option>
                    <option value="Outside Dhaka">ঢাকার বাইরে (৳১৩০)</option>
                  </select>
                </div>

                <div>
                  <label className="font-semibold text-neutral-700 dark:text-neutral-300 block mb-1">
                    কুপন কোড (যদি থাকে)
                  </label>
                  <input
                    type="text"
                    placeholder="COUPON"
                    value={couponCode}
                    onChange={(e) => setCouponCode(e.target.value)}
                    className="w-full rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 p-2.5 text-xs font-mono uppercase"
                  />
                </div>
              </div>
            </div>

            {/* Bill Summary */}
            <div className="bg-neutral-50 dark:bg-neutral-800/40 p-3 rounded-xl space-y-1 text-xs">
              <div className="flex justify-between text-neutral-500">
                <span>পণ্য মূল্য:</span>
                <span>৳{(priceNum * quantity).toLocaleString()}</span>
              </div>
              <div className="flex justify-between text-neutral-500">
                <span>ডেলিভারি চার্জ:</span>
                <span>৳{deliveryFee}</span>
              </div>
              <div className="flex justify-between font-bold text-neutral-900 dark:text-neutral-100 pt-1 border-t border-neutral-200 dark:border-neutral-700">
                <span>সর্বমোট (ক্যাশ অন ডেলিভারি):</span>
                <span className="text-sm text-blue-600 dark:text-blue-400">৳{totalBill.toLocaleString()}</span>
              </div>
            </div>

            {couponError && (
              <p className="text-[11px] text-amber-600 dark:text-amber-400 font-medium">{couponError}</p>
            )}
            <button
              type="submit"
              disabled={isSubmitting || isOutOfStock}
              className="w-full py-3.5 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-sm shadow-md transition cursor-pointer disabled:opacity-50"
            >
              {isSubmitting ? "অর্ডার বুকিং হচ্ছে…" : "✅ অর্ডার কনফার্ম করুন (Confirm Order)"}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
