"use client";

import Link from "next/link";

const AGENT_CONNECTED = [
  {
    href: "/inbox",
    icon: "💬",
    title: "ইউনিফাইড ইনবক্স",
    desc: "Messenger, IG, WhatsApp ও Website চ্যাট, ছবি/ভয়েস বোঝা, AI Copilot ও ডট (.) হ্যান্ডওভার।",
  },
  {
    href: "/command-agent",
    icon: "🤖",
    title: "কমান্ড এজেন্ট স্টুডিও",
    desc: "ভয়েস/টেক্সটে ভিডিও ও ছবি এডিট, মার্ক করে ছবি কাস্টমাইজ, পোস্ট/কমেন্ট উত্তর ও সফটওয়্যার তৈরি।",
  },
  {
    href: "/orders",
    icon: "📦",
    title: "অর্ডার ও OMS",
    desc: "চ্যাট থেকে অটো-অর্ডার নেওয়া, কুপন যাচাই, ট্র্যাকিং, ফ্রড চেক ও Steadfast কুরিয়ার বুকিং।",
  },
  {
    href: "/leads",
    icon: "🎯",
    title: "লিড ও ফলো-আপ",
    desc: "আগ্রহী কাস্টমারের তালিকা, ফলো-আপ সময় ও পাইপলাইন।",
  },
  {
    href: "/knowledge",
    icon: "📘",
    title: "নলেজবেস ও নিয়ম",
    desc: "প্রোডাক্ট তথ্য, FAQ, ওয়েবসাইট ডেটা ও ব্যবসায়িক নিয়ম যা AI পড়ে উত্তর দেয়।",
  },
];

const AUTOMATION_CONNECTED = [
  {
    href: "/automatic",
    icon: "⚡",
    title: "অটোমেটিক কন্ট্রোল প্লেন",
    desc: "LIVE/PRACTICE সুইচ, % AI ONLY চার্ট, ছবি ও ভয়েস টেস্ট সিমুলেটর এবং ১-ক্লিক ট্রেনিং।",
  },
  {
    href: "/automations",
    icon: "🔄",
    title: "অটোমেশন ফ্লো ও ফ্রড চেক",
    desc: "কমেন্ট কীওয়ার্ড রুল, দ্রুত রিপ্লাই ম্যাক্রো এবং ফোন নম্বর ফেক-অর্ডার যাচাই।",
  },
  {
    href: "/command-agent?tab=video",
    icon: "🎬",
    title: "ভিডিও অটো-পাবলিশ ও ডেস্কটপ হেল্পার",
    desc: "Facebook, YouTube v3, WhatsApp ও TikTok API সংযোগ এবং ব্যাকগ্রাউন্ড ফোল্ডার ওয়াচার।",
  },
  {
    href: "/command-agent?tab=ads",
    icon: "📢",
    title: "পেইড অ্যাড ও অনুমোদন কিউ",
    desc: "Facebook/TikTok/YouTube অ্যাড ড্রাফট (Approve না দিলে খরচ হয় না) ও অফিসিয়াল বিলিং লিংক।",
  },
  {
    href: "/broadcast",
    icon: "📣",
    title: "বাল্ক মেসেজ ও অফার ক্যাম্পেইন",
    desc: "আগ্রহী ও সাম্প্রতিক কাস্টমারদের একসাথে অফার/নোটিশ পাঠানো।",
  },
];

/**
 * Lightweight zero-query feature map showing clearly which options live directly
 * inside the existing Agent dashboard vs Automation hub so the app stays clean and fast.
 */
export default function SystemMapGuide() {
  return (
    <div className="rounded-2xl border border-slate-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 md:p-5 space-y-4">
      <div>
        <h2 className="text-sm font-bold text-slate-900 dark:text-white">
          কোন অপশনে কী আছে (এজেন্ট বনাম অটোমেশন)
        </h2>
        <p className="text-[11px] text-slate-500 dark:text-neutral-400 mt-0.5">
          কোনো ডুপ্লিকেট সিস্টেম নয় — প্রতিটি কাজ তার মূল ড্যাশবোর্ড পেজের সাথেই সরাসরি যুক্ত।
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="space-y-2">
          <p className="text-[11px] font-bold uppercase tracking-wider text-blue-600 dark:text-blue-400">
            🤖 এজেন্টের সাথে সরাসরি যুক্ত
          </p>
          <div className="space-y-1.5">
            {AGENT_CONNECTED.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className="flex items-start gap-2.5 p-2.5 rounded-xl border border-slate-200 dark:border-neutral-800 hover:border-blue-400 hover:bg-blue-50/40 dark:hover:bg-blue-950/20 transition"
              >
                <span className="text-base shrink-0 mt-0.5">{item.icon}</span>
                <div className="min-w-0">
                  <p className="text-xs font-bold text-slate-900 dark:text-white">{item.title} →</p>
                  <p className="text-[11px] text-slate-500 dark:text-neutral-400 leading-snug">{item.desc}</p>
                </div>
              </Link>
            ))}
          </div>
        </div>

        <div className="space-y-2">
          <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
            ⚙️ অটোমেশন ও ব্যাকগ্রাউন্ড সিস্টেম
          </p>
          <div className="space-y-1.5">
            {AUTOMATION_CONNECTED.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className="flex items-start gap-2.5 p-2.5 rounded-xl border border-slate-200 dark:border-neutral-800 hover:border-emerald-400 hover:bg-emerald-50/40 dark:hover:bg-emerald-950/20 transition"
              >
                <span className="text-base shrink-0 mt-0.5">{item.icon}</span>
                <div className="min-w-0">
                  <p className="text-xs font-bold text-slate-900 dark:text-white">{item.title} →</p>
                  <p className="text-[11px] text-slate-500 dark:text-neutral-400 leading-snug">{item.desc}</p>
                </div>
              </Link>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
