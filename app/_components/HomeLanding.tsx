"use client";

import Link from "next/link";
import { useTheme } from "next-themes";
import { useState, useSyncExternalStore } from "react";
import { useLocale } from "@/app/providers";
import type { Locale } from "@/lib/i18n/dictionary";

/**
 * Developer credit shown in the home page footer.
 * Fill in `name` and `portfolioUrl` (e.g. "https://your-portfolio.com") to
 * activate the live portfolio link badge in the footer.
 */
export const DEVELOPER_CREDIT = {
  name: "Rakibul Islam Arfan",
  nameBn: "রাকিবুল ইসলাম আরফান",
  portfolioUrl: "https://digital-survey-676b1.web.app/",
};

const LOCALE_STORAGE_KEY = "omnichat-locale";

const emptySubscribe = () => () => {};
const useIsClient = () => useSyncExternalStore(emptySubscribe, () => true, () => false);

const subscribeLocaleStorage = (cb: () => void) => {
  window.addEventListener("storage", cb);
  return () => window.removeEventListener("storage", cb);
};

function readInitialHomeLocale(): Locale {
  try {
    const stored = window.localStorage.getItem(LOCALE_STORAGE_KEY);
    return stored === "en" ? "en" : "bn";
  } catch {
    return "bn";
  }
}

function BrandLogo({ className = "w-8 h-8" }: { className?: string }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 512 512"
      className={className}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="omnichat-home-bg" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#0f172a" />
          <stop offset="50%" stopColor="#1e1b4b" />
          <stop offset="100%" stopColor="#064e3b" />
        </linearGradient>
        <linearGradient id="omnichat-home-bubble" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#10b981" />
          <stop offset="100%" stopColor="#06b6d4" />
        </linearGradient>
      </defs>
      <rect width="512" height="512" rx="128" fill="url(#omnichat-home-bg)" />
      <g transform="translate(106, 116)">
        <path
          d="M150 0 C67.157 0 0 62.68 0 140 C0 184.28 22.12 223.75 56.63 249.25 L38.2 304.5 C36.1 310.8 42.4 316.5 48.5 313.8 L114.6 284.4 C126.1 287.4 138 289 150 289 C232.843 289 300 226.32 300 140 C300 62.68 232.843 0 150 0 Z"
          fill="url(#omnichat-home-bubble)"
        />
        <circle cx="85" cy="140" r="18" fill="#ffffff" />
        <circle cx="150" cy="140" r="18" fill="#ffffff" />
        <circle cx="215" cy="140" r="18" fill="#ffffff" />
      </g>
    </svg>
  );
}

function FeatureIcon({
  name,
  className = "w-5 h-5",
}: {
  name: string;
  className?: string;
}) {
  const props = {
    className,
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.85,
    viewBox: "0 0 24 24",
    "aria-hidden": true as const,
  };
  switch (name) {
    case "inbox":
      return (
        <svg {...props}>
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M8 10h.01M12 10h.01M16 10h.01M9 16H5a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v8a2 2 0 01-2 2h-5l-5 5v-5z"
          />
        </svg>
      );
    case "bot":
      return (
        <svg {...props}>
          <rect x="4" y="8" width="16" height="11" rx="3" strokeLinecap="round" strokeLinejoin="round" />
          <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v4M9 13h.01M15 13h.01M9.5 16h5M2 13h2M20 13h2" />
        </svg>
      );
    case "orders":
      return (
        <svg {...props}>
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4"
          />
        </svg>
      );
    case "voice":
      return (
        <svg {...props}>
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M19 11a7 7 0 01-7 7m0 0a7 7 0 01-7-7m7 7v4m0 0H8m4 0h4m-4-8a3 3 0 01-3-3V5a3 3 0 116 0v6a3 3 0 01-3 3z"
          />
        </svg>
      );
    case "video":
      return (
        <svg {...props}>
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M15.75 10.5l4.72-4.72a.75.75 0 011.28.53v11.38a.75.75 0 01-1.28.53l-4.72-4.72M4.5 18.75h9a2.25 2.25 0 002.25-2.25v-9a2.25 2.25 0 00-2.25-2.25h-9A2.25 2.25 0 002.25 7.5v9a2.25 2.25 0 002.25 2.25z"
          />
        </svg>
      );
    case "globe":
      return (
        <svg {...props}>
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M12 21a9.004 9.004 0 008.716-6.747M12 21a9.004 9.004 0 01-8.716-6.747M12 21c2.485 0 4.5-4.03 4.5-9S14.485 3 12 3m0 18c-2.485 0-4.5-4.03-4.5-9S9.515 3 12 3m0 0a8.997 8.997 0 017.843 4.582M12 3a8.997 8.997 0 00-7.843 4.582m15.686 0A11.953 11.953 0 0112 10.5c-2.998 0-5.74-1.1-7.843-2.918m15.686 0A8.959 8.959 0 0121 12c0 .778-.099 1.533-.284 2.253m0 0A17.919 17.919 0 0112 16.5c-3.162 0-6.133-.815-8.716-2.247m0 0A9.015 9.015 0 013 12c0-1.605.42-3.113 1.157-4.418"
          />
        </svg>
      );
    case "shield":
      return (
        <svg {...props}>
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M9 12.75L11.25 15 15 9.75m-3-7.036A11.959 11.959 0 013.598 6 11.99 11.99 0 003 9.749c0 5.592 3.824 10.29 9 11.623 5.176-1.332 9-6.03 9-11.622 0-1.31-.21-2.571-.598-3.751h-.152c-3.196 0-6.1-1.248-8.25-3.285z"
          />
        </svg>
      );
    case "arrow":
      return (
        <svg {...props}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M13.5 4.5L21 12m0 0l-7.5 7.5M21 12H3" />
        </svg>
      );
    case "external":
      return (
        <svg {...props}>
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M13.5 6H5.25A2.25 2.25 0 003 8.25v10.5A2.25 2.25 0 005.25 21h10.5A2.25 2.25 0 0018 18.75V10.5m-10.5 6L21 3m0 0h-5.25M21 3v5.25"
          />
        </svg>
      );
    case "check":
      return (
        <svg {...props}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" />
        </svg>
      );
    case "sun":
      return (
        <svg {...props}>
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M12 3v2.25m6.364.386l-1.591 1.591M21 12h-2.25m-.386 6.364l-1.591-1.591M12 18.75V21m-4.773-4.227l-1.591 1.591M5.25 12H3m4.227-4.773L5.636 5.636M15.75 12a3.75 3.75 0 11-7.5 0 3.75 3.75 0 017.5 0z"
          />
        </svg>
      );
    case "moon":
      return (
        <svg {...props}>
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M21.752 15.002A9.718 9.718 0 0118 15.75c-5.385 0-9.75-4.365-9.75-9.75 0-1.33.266-2.597.748-3.752A9.753 9.753 0 003 11.25C3 16.635 7.365 21 12.75 21a9.753 9.753 0 009.002-5.998z"
          />
        </svg>
      );
    default:
      return null;
  }
}

const COPY = {
  bn: {
    brandSub: "AI Business & Creator OS",
    navFeatures: "ফিচারসমূহ",
    navHowItWorks: "কীভাবে কাজ করে",
    navStudios: "সব মডিউল",
    signIn: "লগইন",
    getStarted: "ফ্রি শুরু করুন",
    getStartedShort: "শুরু করুন",
    goToDashboard: "ড্যাশবোর্ডে যান",
    goToDashboardShort: "ড্যাশবোর্ড",
    heroBadge: "আপনার ব্যবসার অল-ইন-ওয়ান AI অপারেটিং সিস্টেম",
    heroTitleTop: "সব চ্যানেল, একটি ইনবক্স,",
    heroTitleAccent: "একটি স্মার্ট AI সহকারী",
    heroSubtitle:
      "ফেসবুক, হোয়াটসঅ্যাপ, ইনস্টাগ্রাম, টেলিগ্রাম ও ওয়েবসাইটের সব মেসেজ আর কমেন্টের উত্তর দিন এক জায়গা থেকে। সাথে থাকছে AI সেলস এজেন্ট, অর্ডার ও কুরিয়ার ম্যানেজমেন্ট, ফ্রড চেক, ভয়েস কল, ভিডিও ও ওয়েবসাইট স্টুডিও।",
    heroPrimaryCta: "ফ্রি ওয়ার্কস্পেস খুলুন",
    heroSecondaryCta: "কীভাবে কাজ করে দেখুন",
    heroNote: "কোনো জটিল সেটআপ নেই • নিজের AI API কী (BYOK) ব্যবহার করুন • বাংলা ও ইংরেজি সাপোর্ট",
    trustPoints: [
      "২৪/৭ অটো রিপ্লাই ও কমেন্ট হ্যান্ডলিং",
      "চ্যাট থেকেই অর্ডার ও কুরিয়ার এন্ট্রি",
      "মাল্টি-টেন্যান্ট নিরাপদ ওয়ার্কস্পেস",
      "লোকাল-ফার্স্ট ভিডিও এডিটিং (জিরো ক্লাউড)",
    ],
    previewLabel: "এক নজরে Omnichat",
    previewTitle: "ইউনিফাইড AI ইনবক্স ও সেলস ফ্লো",
    previewLive: "লাইভ প্রিভিউ",
    previewCustomer: "কাস্টমার • Messenger",
    previewCustomerMsg: "ভাই, এই ব্ল্যাক হুডিটার প্রাইস কত? ঢাকায় ডেলিভারি কবে পাবো?",
    previewAi: "Omnichat AI Sales Agent",
    previewAiMsg:
      "স্যার, প্রিমিয়াম ব্ল্যাক হুডিটির দাম ১,২৯০ টাকা (সাইজ M, L, XL স্টকে আছে)। ঢাকার ভেতরে ২৪–৪৮ ঘণ্টায় ক্যাশ অন ডেলিভারি পাবেন। অর্ডার করতে আপনার নাম, ঠিকানা ও ফোন নম্বর দিন।",
    previewActionTitle: "স্বয়ংক্রিয় কাজ সম্পন্ন",
    previewAction1: "ফ্রড স্কোর চেক করা হয়েছে",
    previewAction2: "ক্যাটালগ থেকে স্টক ও দাম মিলানো হয়েছে",
    previewAction3: "কুরিয়ার ও অর্ডার লিংক রেডি",
    channelsHeading: "যেসব প্ল্যাটফর্ম ও চ্যানেল এক জায়গায় যুক্ত করা যায়",
    channelLive: "রেডি",
    channelPartial: "OAuth / আপলোড",
    channelPlanned: "পরিকল্পিত",
    featuresEyebrow: "কেন Omnichat ব্যবহার করবেন?",
    featuresHeading: "ব্যবসা চালানোর সব প্রয়োজনীয় কাজ, এক ছাদের নিচে",
    featuresSub:
      "আলাদা আলাদা ৫–৬টি সফটওয়্যার বা পেজ বদলাতে হবে না। সহজ ভাষায় নিচে দেখুন Omnichat আপনার জন্য কী কী করতে পারে—",
    features: [
      {
        icon: "inbox",
        title: "একক ইনবক্স (Omnichannel Inbox)",
        desc: "Facebook Messenger, WhatsApp, Instagram, Telegram ও ওয়েবসাইট লাইভ চ্যাটের সব মেসেজ এক পর্দায় দেখুন এবং সহজে উত্তর দিন।",
        tag: "মেসেজিং",
        accent: "from-emerald-500/15 to-teal-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20",
      },
      {
        icon: "bot",
        title: "AI সেলস ও কমেন্ট এজেন্ট",
        desc: "বাংলা ও ইংরেজিতে কাস্টমারের প্রশ্নের স্বাভাবিক উত্তর, ছবি চিনে প্রোডাক্ট খোঁজা এবং ফেসবুক/ইনস্টাগ্রাম কমেন্টে অটো রিপ্লাই।",
        tag: "AI এজেন্ট",
        accent: "from-cyan-500/15 to-blue-500/10 text-cyan-600 dark:text-cyan-400 border-cyan-500/20",
      },
      {
        icon: "orders",
        title: "অর্ডার, ফ্রড চেক ও কুরিয়ার",
        desc: "চ্যাট থেকেই অর্ডার তৈরি, রিটার্ন বা ফ্রড ঝুঁকি যাচাই এবং Steadfast, Pathao ও RedX কুরিয়ার সমন্বয়।",
        tag: "ই-কমার্স OMS",
        accent: "from-blue-500/15 to-indigo-500/10 text-blue-600 dark:text-blue-400 border-blue-500/20",
      },
      {
        icon: "voice",
        title: "রিয়েল-টাইম ভয়েস AI কলিং",
        desc: "ব্রাউজার ও অ্যান্ড্রয়েড ফোন গেটওয়ের মাধ্যমে অটো অর্ডার কনফার্মেশন কল এবং প্রয়োজনে লাইভ প্রতিনিধির কাছে কল ট্রান্সফার।",
        tag: "ভয়েস AI",
        accent: "from-violet-500/15 to-purple-500/10 text-violet-600 dark:text-violet-400 border-violet-500/20",
      },
      {
        icon: "video",
        title: "লোকাল-ফার্স্ট ভিডিও স্টুডিও",
        desc: "কোনো ক্লাউডে আপলোড ছাড়াই আপনার নিজের ডিভাইসে ভিডিও ট্রিম, সাবটাইটেল, স্ক্রিপ্ট ও SEO তৈরি করে সেভ করুন।",
        tag: "ক্রিয়েটর স্টুডিও",
        accent: "from-amber-500/15 to-orange-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20",
      },
      {
        icon: "globe",
        title: "AI ওয়েবসাইট ও ল্যান্ডিং বিল্ডার",
        desc: "সহজ প্রম্পট লিখেই আপনার প্রোডাক্ট ক্যাটালগ-সিঙ্কড ল্যান্ডিং পেজ তৈরি, লাইভ এডিট ও সরাসরি পাবলিশ করুন।",
        tag: "ওয়েব স্টুডিও",
        accent: "from-rose-500/15 to-pink-500/10 text-rose-600 dark:text-rose-400 border-rose-500/20",
      },
    ],
    howEyebrow: "শুরু করা একদম সহজ",
    howHeading: "মাত্র ৩ ধাপে আপনার স্মার্ট ওয়ার্কস্পেস চালু করুন",
    howSub: "কোনো টেকনিক্যাল ঝামেলা ছাড়াই কয়েক মিনিটের মধ্যে কাজ শুরু করতে পারবেন।",
    steps: [
      {
        num: "০১",
        title: "অ্যাকাউন্ট ও ওয়ার্কস্পেস খুলুন",
        desc: "আপনার ব্যবসার নাম ও ইমেইল দিয়ে কয়েক সেকেন্ডেই নিজস্ব নিরাপদ ওয়ার্কস্পেস তৈরি করুন।",
      },
      {
        num: "০২",
        title: "চ্যানেল ও AI কী কানেক্ট করুন",
        desc: "Messenger, WhatsApp বা Telegram যুক্ত করুন এবং Settings-এ আপনার নিজের AI API কী (Gemini / OpenAI / Claude ইত্যাদি) বসান।",
      },
      {
        num: "০৩",
        title: "অটোমেশন উপভোগ করুন",
        desc: "AI এজেন্ট নিজেই রিপ্লাই, অর্ডার ও ফলো-আপ সামলাবে — আর আপনি ড্যাশবোর্ড থেকে পুরো ব্যবসা এক নজরে নিয়ন্ত্রণ করবেন।",
      },
    ],
    studiosEyebrow: "অতিরিক্ত মডিউল ও টুলস",
    studiosHeading: "ছোট অনলাইন শপ থেকে বড় টিম — সবার জন্য তৈরি",
    studiosSub:
      "একটি লগইন, একটি কাস্টমার ডাটাবেস ও একটি শেয়ার্ড AI ব্রেইনের ভেতরেই আরও যা যা থাকছে:",
    studios: [
      { title: "লিড ও ফলো-আপ", desc: "আগ্রহী কাস্টমারদের ট্র্যাক ও রিমাইন্ডার" },
      { title: "সাপোর্ট টিকিট ও রিটার্ন", desc: "রিটার্ন রিকোয়েস্ট ও ভেরিফায়েড রিভিউ" },
      { title: "নেট প্রফিট হিসাব", desc: "COGS, অ্যাড খরচ ও রিটার্ন বাদে আসল লাভ" },
      { title: "সাপ্লায়ার ও স্টক অ্যালার্ট", desc: "স্টক কমে এলেই অটো রিস্টক সতর্কবার্তা" },
      { title: "B2B রিসেলার প্যানেল", desc: "রিসেলার অর্ডার ও কমিশন এসক্রো হিসাব" },
      { title: "সার্ভিস বুকিং", desc: "অ্যাপয়েন্টমেন্ট ও স্লট ম্যানেজমেন্ট" },
      { title: "বাল্ক ব্রডকাস্ট", desc: "গ্রাহকদের কাছে একসাথে আপডেট ও অফার" },
      { title: "SMS হিসাব ও ইমপোর্ট", desc: "লেনদেন ও কাস্টমার রেকর্ড সংরক্ষণ" },
    ],
    principlesTitle: "নিরাপত্তা ও স্বচ্ছতার প্রতিশ্রুতি",
    principles: [
      { code: "No Permission = No Access", label: "অনুমতি ছাড়া কোনো ডেটা অ্যাক্সেস নয়" },
      { code: "No Data = No Guessing", label: "তথ্য না থাকলে AI আন্দাজে কিছু বলবে না" },
      { code: "Wrong Tenant = No Access", label: "প্রতিটি ব্যবসার ডেটা সম্পূর্ণ আলাদা ও সুরক্ষিত" },
      { code: "Single BYOK Key", label: "একটি API কী দিয়েই সব বিশেষজ্ঞ AI এজেন্ট চলবে" },
    ],
    bottomEyebrow: "আর দেরি কেন?",
    bottomHeading: "কাস্টমার সামলানোর ঝামেলা কমিয়ে, ব্যবসায় মন দিন",
    bottomText:
      "একই সাথে মেসেজ রিপ্লাই, অর্ডার কনফার্ম, কুরিয়ার ও কনটেন্ট তৈরির কাজ সহজ করতে আজই আপনার Omnichat ওয়ার্কস্পেস তৈরি করুন। ছোট শুরু করুন, ব্যবসার সাথে সাথে বড় করুন।",
    bottomPrimaryCta: "এখনই ফ্রি শুরু করুন",
    bottomSecondaryCta: "ইতিমধ্যে অ্যাকাউন্ট আছে? লগইন করুন",
    footerTagline:
      "ব্যবসা ও ক্রিয়েটরদের জন্য একক AI অপারেটিং সিস্টেম — সহজ, দ্রুত ও সম্পূর্ণ নিয়ন্ত্রণযোগ্য।",
    footerNavTitle: "প্রয়োজনীয় লিংক",
    footerLinks: {
      home: "হোম",
      features: "ফিচারসমূহ",
      how: "কীভাবে কাজ করে",
      studios: "সব মডিউল",
      login: "লগইন",
      signup: "অ্যাকাউন্ট খুলুন",
      dashboard: "ড্যাশবোর্ড",
    },
    footerDevTitle: "ডেভেলপার",
    footerDevSubtitle: "ডিজাইন ও ডেভেলপমেন্ট",
    footerDevVisit: "পোর্টফোলিও দেখুন",
    footerRights: "সর্বস্বত্ব সংরক্ষিত।",
    footerBuiltNote: "যত্ন ও ভালোবাসা দিয়ে তৈরি।",
  },
  en: {
    brandSub: "AI Business & Creator OS",
    navFeatures: "Features",
    navHowItWorks: "How it works",
    navStudios: "Modules",
    signIn: "Sign in",
    getStarted: "Get started",
    getStartedShort: "Start",
    goToDashboard: "Go to Dashboard",
    goToDashboardShort: "Dashboard",
    heroBadge: "All-in-one AI Operating System for Business & Creators",
    heroTitleTop: "Every channel. One inbox.",
    heroTitleAccent: "One smart AI assistant.",
    heroSubtitle:
      "Manage Facebook Messenger, WhatsApp, Instagram, Telegram, and website chats from a single workspace — powered by an AI sales agent, order & courier OMS, fraud check, voice calling, video studio, and web builder.",
    heroPrimaryCta: "Create free workspace",
    heroSecondaryCta: "See how it works",
    heroNote: "Quick setup • Bring your own AI API key (BYOK) • Bangla & English support",
    trustPoints: [
      "24/7 auto replies & comment sales",
      "Chat-to-order & courier workflow",
      "Multi-tenant isolated workspaces",
      "Local-first video editing (zero cloud)",
    ],
    previewLabel: "Omnichat at a glance",
    previewTitle: "Unified AI Inbox & Sales Flow",
    previewLive: "Live Preview",
    previewCustomer: "Customer • Messenger",
    previewCustomerMsg: "Hi, how much is the black hoodie and when can I get delivery in Dhaka?",
    previewAi: "Omnichat AI Sales Agent",
    previewAiMsg:
      "The premium black hoodie is ৳1,290 (sizes M, L, XL in stock). Cash-on-delivery inside Dhaka takes 24–48 hours. Share your name, address, and phone number to confirm your order!",
    previewActionTitle: "Automated actions completed",
    previewAction1: "Fraud risk score checked",
    previewAction2: "Stock & pricing matched from catalog",
    previewAction3: "Order & courier entry ready",
    channelsHeading: "Connect all your messaging & social channels in one hub",
    channelLive: "Ready",
    channelPartial: "OAuth / Upload",
    channelPlanned: "Planned",
    featuresEyebrow: "Why Omnichat?",
    featuresHeading: "Everything you need to run and grow your business",
    featuresSub:
      "No more juggling 5 different apps or switching tabs all day. Here is what Omnichat handles for you in plain terms:",
    features: [
      {
        icon: "inbox",
        title: "Omnichannel Inbox",
        desc: "View and reply to Facebook Messenger, WhatsApp, Instagram, Telegram, and website live chat messages from one clean screen.",
        tag: "Messaging",
        accent: "from-emerald-500/15 to-teal-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20",
      },
      {
        icon: "bot",
        title: "AI Sales & Comment Agent",
        desc: "Natural Bangla & English replies, image-based product matching, and automated comment responses backed by your catalog.",
        tag: "AI Agent",
        accent: "from-cyan-500/15 to-blue-500/10 text-cyan-600 dark:text-cyan-400 border-cyan-500/20",
      },
      {
        icon: "orders",
        title: "Orders, Fraud Check & Couriers",
        desc: "Turn conversations into orders, run delivery/fraud checks, and coordinate Steadfast, Pathao, and RedX shipments.",
        tag: "Commerce OMS",
        accent: "from-blue-500/15 to-indigo-500/10 text-blue-600 dark:text-blue-400 border-blue-500/20",
      },
      {
        icon: "voice",
        title: "Real-Time Voice AI Calling",
        desc: "Run browser and Android SIM gateway confirmation calls with smooth handoff to a live human agent whenever needed.",
        tag: "Voice AI",
        accent: "from-violet-500/15 to-purple-500/10 text-violet-600 dark:text-violet-400 border-violet-500/20",
      },
      {
        icon: "video",
        title: "Local-First Video Studio",
        desc: "Trim videos, burn subtitles, and generate scripts & SEO directly on your device without uploading raw video to the cloud.",
        tag: "Creator Studio",
        accent: "from-amber-500/15 to-orange-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20",
      },
      {
        icon: "globe",
        title: "AI Website & Landing Builder",
        desc: "Generate catalog-synced landing pages from prompts, tweak them in a split-pane editor, and publish right away.",
        tag: "Web Studio",
        accent: "from-rose-500/15 to-pink-500/10 text-rose-600 dark:text-rose-400 border-rose-500/20",
      },
    ],
    howEyebrow: "Simple setup",
    howHeading: "Launch your smart workspace in 3 simple steps",
    howSub: "Go from zero to an organized, AI-assisted business hub in minutes.",
    steps: [
      {
        num: "01",
        title: "Create your workspace",
        desc: "Sign up with your business name and email to spin up your own isolated, secure workspace.",
      },
      {
        num: "02",
        title: "Connect channels & AI key",
        desc: "Link Messenger, WhatsApp, or Telegram and add your own AI API key (Gemini, OpenAI, Claude, and more) in Settings.",
      },
      {
        num: "03",
        title: "Let automation help you scale",
        desc: "Your AI assistant handles replies, orders, and follow-ups while you stay in full control from one dashboard.",
      },
    ],
    studiosEyebrow: "Modular ecosystem",
    studiosHeading: "Built for solo sellers and growing teams alike",
    studiosSub:
      "Inside one login, one customer database, and one shared AI brain, you also get:",
    studios: [
      { title: "Leads & Follow-Up", desc: "Track prospects and schedule timely follow-ups" },
      { title: "Tickets & Returns", desc: "Handle returns, support tickets & reviews" },
      { title: "Net Profit Tracker", desc: "Real profit after COGS, ads & returns" },
      { title: "Suppliers & Restock", desc: "Manage vendors and low-stock alerts" },
      { title: "B2B Resellers", desc: "Reseller panel & commission escrow ledger" },
      { title: "Service Bookings", desc: "Appointment slots and booking management" },
      { title: "Broadcast", desc: "Send updates and campaigns at scale" },
      { title: "SMS Accounting", desc: "Transaction imports & customer ledger" },
    ],
    principlesTitle: "Built on clear, honest principles",
    principles: [
      { code: "No Permission = No Access", label: "Strict role and permission boundaries" },
      { code: "No Data = No Guessing", label: "Grounded replies without fabricating facts" },
      { code: "Wrong Tenant = No Access", label: "Isolated data per business workspace" },
      { code: "Single BYOK Key", label: "One API key powers all specialist agents" },
    ],
    bottomEyebrow: "Ready to start?",
    bottomHeading: "Spend less time chasing messages and more time growing",
    bottomText:
      "Bring replies, orders, couriers, calling, and creator tools together under one roof. Start small today and expand as your business grows.",
    bottomPrimaryCta: "Start for free now",
    bottomSecondaryCta: "Already have an account? Sign in",
    footerTagline:
      "One AI operating system for businesses and creators — clear, fast, and fully under your control.",
    footerNavTitle: "Quick links",
    footerLinks: {
      home: "Home",
      features: "Features",
      how: "How it works",
      studios: "Modules",
      login: "Sign in",
      signup: "Create account",
      dashboard: "Dashboard",
    },
    footerDevTitle: "Developer",
    footerDevSubtitle: "Designed & Built by",
    footerDevVisit: "View portfolio",
    footerRights: "All rights reserved.",
    footerBuiltNote: "Crafted with care.",
  },
} as const;

const CHANNELS: Array<{ name: string; status: "live" | "partial" | "planned" }> = [
  { name: "Facebook Messenger", status: "live" },
  { name: "WhatsApp Business", status: "live" },
  { name: "Instagram DM", status: "live" },
  { name: "Telegram Bot", status: "live" },
  { name: "Website Live Chat", status: "live" },
  { name: "YouTube", status: "partial" },
  { name: "TikTok", status: "partial" },
  { name: "LinkedIn", status: "planned" },
  { name: "X (Twitter)", status: "planned" },
  { name: "Threads / Pinterest", status: "planned" },
];

export function HomeLanding({ isLoggedIn }: { isLoggedIn: boolean }) {
  const { setLocale } = useLocale();
  const { resolvedTheme, setTheme } = useTheme();
  const isClient = useIsClient();
  const storedLocale = useSyncExternalStore<Locale>(
    subscribeLocaleStorage,
    readInitialHomeLocale,
    () => "bn"
  );
  const [pickedLocale, setPickedLocale] = useState<Locale | null>(null);
  const activeLocale: Locale = pickedLocale ?? storedLocale;
  const copy = COPY[activeLocale];

  function handleLocaleChange(next: Locale) {
    setPickedLocale(next);
    setLocale(next);
  }

  function handleToggleTheme() {
    setTheme(resolvedTheme === "dark" ? "light" : "dark");
  }

  const hasPortfolioLink =
    Boolean(DEVELOPER_CREDIT.portfolioUrl) &&
    /^https?:\/\//i.test(DEVELOPER_CREDIT.portfolioUrl);
  const developerDisplayName =
    activeLocale === "bn"
      ? DEVELOPER_CREDIT.nameBn || DEVELOPER_CREDIT.name || "Developer"
      : DEVELOPER_CREDIT.name || DEVELOPER_CREDIT.nameBn || "Developer";

  const currentYear = new Date().getFullYear();

  return (
    <div className="min-h-screen w-full overflow-x-clip flex flex-col bg-slate-50 text-slate-900 dark:bg-neutral-950 dark:text-neutral-100 selection:bg-emerald-500/20 selection:text-emerald-900 dark:selection:text-emerald-200">
      {/* Ambient top glow + soft dotted grid */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-x-0 top-0 -z-10 h-[640px] overflow-hidden"
      >
        <div className="hero-dot-grid absolute inset-0 [mask-image:radial-gradient(ellipse_75%_60%_at_50%_0%,#000_55%,transparent_100%)]" />
        <div className="absolute -top-44 left-1/2 -translate-x-1/2 h-[500px] w-[1000px] rounded-full bg-gradient-to-tr from-emerald-400/22 via-cyan-400/16 to-indigo-500/22 blur-3xl dark:from-emerald-500/16 dark:via-cyan-500/12 dark:to-indigo-500/20" />
      </div>

      {/* Navbar */}
      <header className="sticky top-0 z-40 border-b border-slate-200/70 dark:border-neutral-800/70 bg-white/80 dark:bg-neutral-950/80 backdrop-blur-xl">
        <div className="mx-auto max-w-6xl px-3 sm:px-6 h-16 flex items-center justify-between gap-2 sm:gap-3">
          <Link href="/" className="flex items-center gap-2 sm:gap-2.5 min-w-0 shrink group">
            <BrandLogo className="w-7 h-7 sm:w-8 sm:h-8 shrink-0 rounded-lg shadow-sm transition group-hover:scale-105" />
            <div className="leading-tight min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="font-bold tracking-tight text-sm sm:text-base text-slate-900 dark:text-white truncate">
                  Omnichat
                </span>
                <span className="hidden min-[420px]:inline-flex text-[10px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/20 shrink-0">
                  v5
                </span>
              </div>
              <p className="hidden sm:block text-[11px] text-slate-500 dark:text-neutral-400">
                {copy.brandSub}
              </p>
            </div>
          </Link>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600 dark:text-neutral-300">
            <a href="#features" className="hover:text-slate-900 dark:hover:text-white transition">
              {copy.navFeatures}
            </a>
            <a href="#how-it-works" className="hover:text-slate-900 dark:hover:text-white transition">
              {copy.navHowItWorks}
            </a>
            <a href="#studios" className="hover:text-slate-900 dark:hover:text-white transition">
              {copy.navStudios}
            </a>
            <Link href="/download" className="text-emerald-700 dark:text-emerald-400 font-semibold hover:opacity-80 transition">
              {activeLocale === "bn" ? "অ্যাপ ডাউনলোড" : "Download App"}
            </Link>
          </nav>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {/* Language toggle */}
            <div
              className="flex rounded-lg border border-slate-200 dark:border-neutral-800 bg-slate-100/80 dark:bg-neutral-900 p-0.5 text-[11px] sm:text-xs font-medium shrink-0"
              role="group"
              aria-label="Language"
            >
              <button
                type="button"
                onClick={() => handleLocaleChange("bn")}
                className={`px-1.5 sm:px-2 py-1 rounded-md transition cursor-pointer whitespace-nowrap ${
                  activeLocale === "bn"
                    ? "bg-white dark:bg-neutral-800 text-slate-900 dark:text-white shadow-xs"
                    : "text-slate-500 dark:text-neutral-400 hover:text-slate-800 dark:hover:text-neutral-200"
                }`}
              >
                বাং
              </button>
              <button
                type="button"
                onClick={() => handleLocaleChange("en")}
                className={`px-1.5 sm:px-2 py-1 rounded-md transition cursor-pointer whitespace-nowrap ${
                  activeLocale === "en"
                    ? "bg-white dark:bg-neutral-800 text-slate-900 dark:text-white shadow-xs"
                    : "text-slate-500 dark:text-neutral-400 hover:text-slate-800 dark:hover:text-neutral-200"
                }`}
              >
                EN
              </button>
            </div>

            {/* Theme button */}
            <button
              type="button"
              onClick={handleToggleTheme}
              aria-label={isClient && resolvedTheme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
              className="h-7 w-7 sm:h-8 sm:w-8 shrink-0 rounded-lg border border-slate-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 text-slate-600 dark:text-neutral-300 flex items-center justify-center hover:bg-slate-100 dark:hover:bg-neutral-800 transition cursor-pointer"
            >
              {isClient && resolvedTheme === "dark" ? (
                <FeatureIcon name="sun" className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
              ) : (
                <FeatureIcon name="moon" className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
              )}
            </button>

            {isLoggedIn ? (
              <Link
                href="/dashboard"
                className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl bg-gradient-to-r from-emerald-600 to-cyan-600 hover:from-emerald-500 hover:to-cyan-500 text-white text-[11px] sm:text-sm font-semibold px-2.5 sm:px-4 py-1.5 sm:py-2 shadow-sm shadow-emerald-600/20 ring-1 ring-inset ring-white/20 hover:-translate-y-0.5 active:translate-y-0 transition-all duration-200"
              >
                <span className="sm:hidden">{copy.goToDashboardShort}</span>
                <span className="hidden sm:inline">{copy.goToDashboard}</span>
              </Link>
            ) : (
              <>
                <Link
                  href="/login"
                  className="hidden sm:inline-flex items-center whitespace-nowrap shrink-0 rounded-xl px-3.5 py-2 text-sm font-semibold text-slate-700 dark:text-neutral-200 hover:bg-slate-100/90 dark:hover:bg-neutral-800/90 transition"
                >
                  {copy.signIn}
                </Link>
                <Link
                  href="/signup"
                  className="inline-flex items-center whitespace-nowrap shrink-0 rounded-xl bg-gradient-to-r from-slate-900 to-slate-800 dark:from-white dark:to-neutral-200 text-white dark:text-neutral-950 text-[11px] sm:text-sm font-semibold px-2.5 sm:px-4 py-1.5 sm:py-2 shadow-sm shadow-slate-900/15 hover:shadow-md hover:-translate-y-0.5 active:translate-y-0 transition-all duration-200"
                >
                  <span className="sm:hidden">{copy.getStartedShort}</span>
                  <span className="hidden sm:inline">{copy.getStarted}</span>
                </Link>
              </>
            )}
          </div>
        </div>
      </header>

      <main className="flex-1">
        {/* Hero Section */}
        <section className="relative mx-auto max-w-6xl px-4 sm:px-6 pt-14 pb-16 sm:pt-24 sm:pb-24">
          <div className="max-w-3xl mx-auto text-center">
            <div className="inline-flex items-center gap-2 rounded-full border border-emerald-500/30 bg-white/80 dark:bg-emerald-500/10 backdrop-blur-md px-4 py-1.5 text-xs font-semibold text-emerald-800 dark:text-emerald-300 shadow-sm shadow-emerald-600/5 mb-7">
              <span className="relative flex h-2 w-2">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500" />
              </span>
              {copy.heroBadge}
            </div>

            <h1
              className={`text-3xl sm:text-5xl lg:text-[3.75rem] font-extrabold text-slate-900 dark:text-white ${
                activeLocale === "bn"
                  ? "leading-[1.3] tracking-[-0.01em]"
                  : "leading-[1.12] tracking-[-0.03em]"
              }`}
            >
              {copy.heroTitleTop}
              <br />
              <span className="bg-gradient-to-r from-emerald-600 via-cyan-600 to-blue-600 dark:from-emerald-400 dark:via-cyan-400 dark:to-blue-400 bg-clip-text text-transparent">
                {copy.heroTitleAccent}
              </span>
            </h1>

            <p className="mt-6 text-base sm:text-[1.1rem] text-slate-600 dark:text-neutral-300 leading-[1.75] max-w-2xl mx-auto font-normal">
              {copy.heroSubtitle}
            </p>

            <div className="mt-9 flex flex-col sm:flex-row items-center justify-center gap-3.5">
              {isLoggedIn ? (
                <Link
                  href="/dashboard"
                  className="group w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-emerald-600 via-teal-600 to-cyan-600 hover:from-emerald-500 hover:via-teal-500 hover:to-cyan-500 text-white font-semibold text-sm sm:text-base px-7 py-3.5 shadow-lg shadow-emerald-600/25 hover:shadow-xl hover:shadow-emerald-600/35 ring-1 ring-inset ring-white/20 hover:-translate-y-0.5 active:translate-y-0 transition-all duration-200"
                >
                  {copy.goToDashboard}
                  <FeatureIcon name="arrow" className="w-4 h-4 transition-transform duration-200 group-hover:translate-x-1" />
                </Link>
              ) : (
                <Link
                  href="/signup"
                  className="group w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-emerald-600 via-teal-600 to-cyan-600 hover:from-emerald-500 hover:via-teal-500 hover:to-cyan-500 text-white font-semibold text-sm sm:text-base px-7 py-3.5 shadow-lg shadow-emerald-600/25 hover:shadow-xl hover:shadow-emerald-600/35 ring-1 ring-inset ring-white/20 hover:-translate-y-0.5 active:translate-y-0 transition-all duration-200"
                >
                  {copy.heroPrimaryCta}
                  <FeatureIcon name="arrow" className="w-4 h-4 transition-transform duration-200 group-hover:translate-x-1" />
                </Link>
              )}
              <a
                href="#how-it-works"
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-2xl border border-slate-300/90 dark:border-neutral-700 bg-white/90 dark:bg-neutral-900/90 backdrop-blur-sm hover:bg-white dark:hover:bg-neutral-800 hover:border-emerald-500/40 text-slate-800 dark:text-neutral-100 font-semibold text-sm sm:text-base px-6 py-3.5 shadow-sm hover:shadow-md hover:-translate-y-0.5 active:translate-y-0 transition-all duration-200"
              >
                {copy.heroSecondaryCta}
              </a>
            </div>

            <p className="mt-5 text-xs sm:text-sm font-medium text-slate-500 dark:text-neutral-400">
              {copy.heroNote}
            </p>
          </div>

          {/* Trust pills */}
          <div className="mt-10 flex flex-wrap items-center justify-center gap-2.5 sm:gap-3 text-xs sm:text-sm text-slate-600 dark:text-neutral-300">
            {copy.trustPoints.map((point) => (
              <span
                key={point}
                className="inline-flex items-center gap-2 rounded-full bg-white/75 dark:bg-neutral-900/60 border border-slate-200/80 dark:border-neutral-800 px-3 py-1.5 backdrop-blur-sm"
              >
                <span className="inline-flex h-4 w-4 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                  <FeatureIcon name="check" className="w-3 h-3" />
                </span>
                <span className="font-medium">{point}</span>
              </span>
            ))}
          </div>

          {/* Visual Product Preview Card */}
          <div className="mt-14 max-w-4xl mx-auto">
            <div className="rounded-[22px] p-px bg-gradient-to-b from-emerald-500/35 via-slate-200/90 to-slate-200/60 dark:from-emerald-400/30 dark:via-neutral-800 dark:to-neutral-800/60 shadow-2xl shadow-slate-900/8 dark:shadow-black/50">
            <div className="rounded-[21px] bg-white/95 dark:bg-neutral-900/95 overflow-hidden">
              <div className="flex items-center justify-between px-4 sm:px-6 py-3 border-b border-slate-200 dark:border-neutral-800 bg-slate-50/90 dark:bg-neutral-950/60">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="h-2.5 w-2.5 rounded-full bg-rose-400/85 shrink-0" />
                  <span className="h-2.5 w-2.5 rounded-full bg-amber-400/85 shrink-0" />
                  <span className="h-2.5 w-2.5 rounded-full bg-emerald-400/85 shrink-0" />
                  <span className="ml-2 text-xs font-medium text-slate-500 dark:text-neutral-400 truncate">
                    {copy.previewLabel} • {copy.previewTitle}
                  </span>
                </div>
                <span className="shrink-0 inline-flex items-center gap-1.5 text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/20">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                  {copy.previewLive}
                </span>
              </div>

              <div className="grid md:grid-cols-5 gap-0">
                {/* Chat side */}
                <div className="md:col-span-3 p-5 sm:p-7 space-y-5 border-b md:border-b-0 md:border-r border-slate-200 dark:border-neutral-800">
                  <div className="space-y-1.5">
                    <p className="text-[11px] font-semibold text-slate-500 dark:text-neutral-400">
                      {copy.previewCustomer}
                    </p>
                    <div className="inline-block max-w-[92%] rounded-2xl rounded-tl-sm bg-slate-100 dark:bg-neutral-800 px-4 py-3 text-sm text-slate-800 dark:text-neutral-100 leading-[1.7] shadow-2xs">
                      {copy.previewCustomerMsg}
                    </div>
                  </div>

                  <div className="space-y-1.5 text-right">
                    <p className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                      <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                      {copy.previewAi}
                    </p>
                    <div>
                      <div className="inline-block max-w-[94%] text-left rounded-2xl rounded-tr-sm bg-gradient-to-br from-emerald-600 via-teal-600 to-cyan-600 px-4 py-3 text-sm text-white leading-[1.7] shadow-md shadow-emerald-600/15 ring-1 ring-inset ring-white/15">
                        {copy.previewAiMsg}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Automated workflow side */}
                <div className="md:col-span-2 p-5 sm:p-7 bg-slate-50/70 dark:bg-neutral-950/40 flex flex-col justify-center">
                  <p className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-neutral-400 mb-3.5">
                    {copy.previewActionTitle}
                  </p>
                  <ul className="space-y-3">
                    {[copy.previewAction1, copy.previewAction2, copy.previewAction3].map(
                      (item) => (
                        <li
                          key={item}
                          className="flex items-start gap-2.5 rounded-xl border border-slate-200/80 dark:border-neutral-800 bg-white dark:bg-neutral-900 px-3.5 py-3 text-xs sm:text-sm font-medium text-slate-700 dark:text-neutral-200 shadow-2xs"
                        >
                          <span className="mt-0.5 inline-flex h-4.5 w-4.5 shrink-0 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                            <FeatureIcon name="check" className="w-3 h-3" />
                          </span>
                          <span className="leading-snug">{item}</span>
                        </li>
                      )
                    )}
                  </ul>
                </div>
              </div>
            </div>
            </div>
          </div>
        </section>

        {/* Supported Channels Strip */}
        <section className="border-y border-slate-200/80 dark:border-neutral-800/80 bg-white/70 dark:bg-neutral-900/40 py-10">
          <div className="mx-auto max-w-6xl px-4 sm:px-6 text-center">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-neutral-400 mb-5">
              {copy.channelsHeading}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2.5">
              {CHANNELS.map((ch) => (
                <div
                  key={ch.name}
                  className="inline-flex items-center gap-2 rounded-full border border-slate-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 px-3.5 py-1.5 text-xs sm:text-sm font-medium text-slate-700 dark:text-neutral-200 shadow-2xs"
                >
                  <span>{ch.name}</span>
                  <span
                    className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-full ${
                      ch.status === "live"
                        ? "bg-emerald-500/15 text-emerald-800 dark:text-emerald-300"
                        : ch.status === "partial"
                          ? "bg-amber-500/15 text-amber-800 dark:text-amber-300"
                          : "bg-slate-200/90 dark:bg-neutral-800 text-slate-600 dark:text-neutral-400"
                    }`}
                  >
                    {ch.status === "live"
                      ? copy.channelLive
                      : ch.status === "partial"
                        ? copy.channelPartial
                        : copy.channelPlanned}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Core Features Section */}
        <section id="features" className="mx-auto max-w-6xl px-4 sm:px-6 py-20 sm:py-24 scroll-mt-16">
          <div className="max-w-2xl mx-auto text-center mb-14">
            <p className="text-xs font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400 mb-2">
              {copy.featuresEyebrow}
            </p>
            <h2 className="text-2xl sm:text-4xl font-bold tracking-tight text-slate-900 dark:text-white leading-snug">
              {copy.featuresHeading}
            </h2>
            <p className="mt-4 text-sm sm:text-base text-slate-600 dark:text-neutral-400 leading-relaxed">
              {copy.featuresSub}
            </p>
          </div>

          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5 sm:gap-6">
            {copy.features.map((feat) => (
              <article
                key={feat.title}
                className="group relative overflow-hidden rounded-2xl border border-slate-200/90 dark:border-neutral-800 bg-white dark:bg-neutral-900/85 p-6 shadow-xs hover:shadow-xl hover:shadow-emerald-950/5 dark:hover:shadow-black/40 hover:border-emerald-500/40 dark:hover:border-emerald-500/40 hover:-translate-y-1 transition-all duration-200 flex flex-col"
              >
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-0 top-0 h-0.5 bg-gradient-to-r from-emerald-500 via-cyan-500 to-blue-500 opacity-0 group-hover:opacity-100 transition-opacity duration-200"
                />
                <div className="flex items-center justify-between gap-3 mb-5">
                  <div
                    className={`h-12 w-12 rounded-2xl bg-gradient-to-br border flex items-center justify-center shadow-sm transition-transform duration-200 group-hover:scale-105 ${feat.accent}`}
                  >
                    <FeatureIcon name={feat.icon} className="w-5.5 h-5.5" />
                  </div>
                  <span className="text-[11px] font-semibold px-2.5 py-1 rounded-full bg-slate-100 dark:bg-neutral-800 text-slate-600 dark:text-neutral-300 border border-slate-200/60 dark:border-neutral-700/60">
                    {feat.tag}
                  </span>
                </div>
                <h3 className="text-[1.125rem] font-bold text-slate-900 dark:text-white leading-snug tracking-[-0.01em]">
                  {feat.title}
                </h3>
                <p className="mt-2.5 text-sm text-slate-600 dark:text-neutral-400 leading-[1.75]">
                  {feat.desc}
                </p>
              </article>
            ))}
          </div>
        </section>

        {/* How It Works */}
        <section
          id="how-it-works"
          className="border-y border-slate-200/80 dark:border-neutral-800/80 bg-white dark:bg-neutral-900/40 py-20 sm:py-24 scroll-mt-16"
        >
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <div className="max-w-2xl mx-auto text-center mb-14">
              <p className="text-xs font-bold uppercase tracking-wider text-cyan-600 dark:text-cyan-400 mb-2">
                {copy.howEyebrow}
              </p>
              <h2 className="text-2xl sm:text-4xl font-bold tracking-tight text-slate-900 dark:text-white leading-snug">
                {copy.howHeading}
              </h2>
              <p className="mt-4 text-sm sm:text-base text-slate-600 dark:text-neutral-400">
                {copy.howSub}
              </p>
            </div>

            <div className="relative grid md:grid-cols-3 gap-6">
              <div
                aria-hidden="true"
                className="hidden md:block pointer-events-none absolute top-12 left-[16.6%] right-[16.6%] h-px bg-gradient-to-r from-emerald-500/40 via-cyan-500/40 to-blue-500/40"
              />
              {copy.steps.map((step) => (
                <div
                  key={step.num}
                  className="relative rounded-2xl border border-slate-200/90 dark:border-neutral-800 bg-slate-50/85 dark:bg-neutral-950/70 p-6 sm:p-7 hover:border-cyan-500/40 hover:-translate-y-0.5 hover:shadow-md transition-all duration-200"
                >
                  <span className="relative inline-flex items-center justify-center h-11 w-11 rounded-2xl bg-gradient-to-br from-emerald-600 to-cyan-600 text-white text-sm font-bold shadow-md shadow-emerald-600/20 ring-4 ring-white dark:ring-neutral-900 mb-5">
                    {step.num}
                  </span>
                  <h3 className="text-[1.125rem] font-bold text-slate-900 dark:text-white tracking-[-0.01em]">
                    {step.title}
                  </h3>
                  <p className="mt-2.5 text-sm text-slate-600 dark:text-neutral-400 leading-[1.75]">
                    {step.desc}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Modular Studios & Extra Tools */}
        <section id="studios" className="mx-auto max-w-6xl px-4 sm:px-6 py-20 sm:py-24 scroll-mt-16">
          <div className="max-w-2xl mx-auto text-center mb-12">
            <p className="text-xs font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-400 mb-2">
              {copy.studiosEyebrow}
            </p>
            <h2 className="text-2xl sm:text-4xl font-bold tracking-tight text-slate-900 dark:text-white leading-snug">
              {copy.studiosHeading}
            </h2>
            <p className="mt-4 text-sm sm:text-base text-slate-600 dark:text-neutral-400">
              {copy.studiosSub}
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {copy.studios.map((st) => (
              <div
                key={st.title}
                className="group rounded-2xl border border-slate-200/90 dark:border-neutral-800 bg-white dark:bg-neutral-900/75 p-4.5 hover:border-cyan-500/40 hover:-translate-y-0.5 hover:shadow-md transition-all duration-200"
              >
                <div className="flex items-center gap-2">
                  <span className="h-2 w-2 rounded-full bg-gradient-to-r from-emerald-500 to-cyan-500 shrink-0" />
                  <h3 className="font-bold text-sm text-slate-900 dark:text-white">
                    {st.title}
                  </h3>
                </div>
                <p className="mt-1.5 pl-4 text-xs text-slate-600 dark:text-neutral-400 leading-[1.65]">
                  {st.desc}
                </p>
              </div>
            ))}
          </div>

          {/* Core Principles */}
          <div className="mt-14 rounded-2xl border border-slate-200 dark:border-neutral-800 bg-gradient-to-br from-slate-900 via-slate-900 to-emerald-950 text-white p-6 sm:p-8 shadow-lg">
            <div className="flex items-center gap-2.5 mb-6">
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-500/20 text-emerald-300 border border-emerald-400/30">
                <FeatureIcon name="shield" className="w-4 h-4" />
              </span>
              <h3 className="text-base sm:text-lg font-bold">{copy.principlesTitle}</h3>
            </div>
            <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {copy.principles.map((p) => (
                <div
                  key={p.code}
                  className="rounded-xl bg-white/5 border border-white/10 p-4"
                >
                  <p className="font-mono text-xs font-semibold text-emerald-300 break-words">
                    {p.code}
                  </p>
                  <p className="mt-1.5 text-xs text-slate-300 leading-relaxed">
                    {p.label}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Bottom Open CTA Section */}
        <section className="mx-auto max-w-6xl px-4 sm:px-6 pb-20 sm:pb-24">
          <div className="relative overflow-hidden rounded-3xl border border-emerald-500/30 bg-gradient-to-br from-emerald-50 via-cyan-50 to-indigo-50 dark:from-emerald-950/55 dark:via-slate-900 dark:to-indigo-950/55 px-6 py-14 sm:px-12 sm:py-18 text-center shadow-lg shadow-emerald-950/5">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -top-24 left-1/2 -translate-x-1/2 h-64 w-[540px] rounded-full bg-gradient-to-r from-emerald-400/20 via-cyan-400/20 to-blue-400/20 blur-3xl"
            />
            <div className="relative">
              <p className="text-xs font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-300 mb-3">
                {copy.bottomEyebrow}
              </p>
              <h2
                className={`text-2xl sm:text-4xl font-extrabold text-slate-900 dark:text-white max-w-2xl mx-auto ${
                  activeLocale === "bn" ? "leading-[1.35]" : "leading-[1.2] tracking-[-0.025em]"
                }`}
              >
                {copy.bottomHeading}
              </h2>
              <p className="mt-4 text-sm sm:text-base text-slate-600 dark:text-neutral-300 max-w-xl mx-auto leading-[1.75]">
                {copy.bottomText}
              </p>
              <div className="mt-9 flex flex-col sm:flex-row items-center justify-center gap-3.5">
                <Link
                  href={isLoggedIn ? "/dashboard" : "/signup"}
                  className="group w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-slate-900 to-slate-800 dark:from-white dark:to-neutral-200 hover:from-emerald-700 hover:to-cyan-700 dark:hover:from-emerald-200 dark:hover:to-cyan-200 text-white dark:text-neutral-950 font-semibold text-sm sm:text-base px-8 py-3.5 shadow-lg shadow-slate-900/15 hover:shadow-xl hover:-translate-y-0.5 active:translate-y-0 transition-all duration-200"
                >
                  {isLoggedIn ? copy.goToDashboard : copy.bottomPrimaryCta}
                  <FeatureIcon name="arrow" className="w-4 h-4 transition-transform duration-200 group-hover:translate-x-1" />
                </Link>
                {!isLoggedIn && (
                  <Link
                    href="/login"
                    className="w-full sm:w-auto inline-flex items-center justify-center rounded-2xl border border-slate-300 dark:border-neutral-700 bg-white/95 dark:bg-neutral-900/95 hover:bg-white dark:hover:bg-neutral-800 hover:border-emerald-500/40 text-slate-800 dark:text-neutral-100 font-semibold text-sm sm:text-base px-6 py-3.5 shadow-sm hover:shadow-md hover:-translate-y-0.5 active:translate-y-0 transition-all duration-200"
                  >
                    {copy.bottomSecondaryCta}
                  </Link>
                )}
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* Footer */}
      <footer className="border-t border-slate-200 dark:border-neutral-800 bg-white dark:bg-neutral-950">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 py-12">
          <div className="grid gap-10 md:grid-cols-12">
            {/* Brand column */}
            <div className="md:col-span-5 space-y-3">
              <Link href="/" className="inline-flex items-center gap-2.5">
                <BrandLogo className="w-8 h-8 rounded-lg shadow-xs" />
                <div>
                  <span className="font-bold text-base text-slate-900 dark:text-white">
                    Omnichat
                  </span>
                  <p className="text-[11px] text-slate-500 dark:text-neutral-400">
                    {copy.brandSub}
                  </p>
                </div>
              </Link>
              <p className="text-sm text-slate-600 dark:text-neutral-400 leading-relaxed max-w-sm">
                {copy.footerTagline}
              </p>
            </div>

            {/* Links column */}
            <div className="md:col-span-3 space-y-3">
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-neutral-400">
                {copy.footerNavTitle}
              </h4>
              <ul className="space-y-2 text-sm text-slate-600 dark:text-neutral-300">
                <li>
                  <a href="#features" className="hover:text-emerald-600 dark:hover:text-emerald-400 transition">
                    {copy.footerLinks.features}
                  </a>
                </li>
                <li>
                  <a href="#how-it-works" className="hover:text-emerald-600 dark:hover:text-emerald-400 transition">
                    {copy.footerLinks.how}
                  </a>
                </li>
                <li>
                  <a href="#studios" className="hover:text-emerald-600 dark:hover:text-emerald-400 transition">
                    {copy.footerLinks.studios}
                  </a>
                </li>
                <li>
                  <Link href="/download" className="hover:text-emerald-600 dark:hover:text-emerald-400 transition font-medium">
                    {activeLocale === "bn" ? "অ্যাপ ডাউনলোড (PC ও মোবাইল)" : "Download App (PC & Mobile)"}
                  </Link>
                </li>
                {isLoggedIn ? (
                  <li>
                    <Link href="/dashboard" className="hover:text-emerald-600 dark:hover:text-emerald-400 transition">
                      {copy.footerLinks.dashboard}
                    </Link>
                  </li>
                ) : (
                  <>
                    <li>
                      <Link href="/login" className="hover:text-emerald-600 dark:hover:text-emerald-400 transition">
                        {copy.footerLinks.login}
                      </Link>
                    </li>
                    <li>
                      <Link href="/signup" className="hover:text-emerald-600 dark:hover:text-emerald-400 transition">
                        {copy.footerLinks.signup}
                      </Link>
                    </li>
                  </>
                )}
              </ul>
            </div>

            {/* Developer Credit Column */}
            <div className="md:col-span-4 space-y-3">
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-neutral-400">
                {copy.footerDevTitle}
              </h4>
              <div className="rounded-2xl border border-slate-200 dark:border-neutral-800 bg-slate-50/90 dark:bg-neutral-900/75 p-4.5 space-y-3 hover:border-emerald-500/40 transition-colors">
                {hasPortfolioLink ? (
                  <>
                    <div className="flex items-center gap-3">
                      <span
                        aria-hidden="true"
                        className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-600 to-cyan-600 text-white text-xs font-extrabold tracking-wide shadow-sm shadow-emerald-600/20"
                      >
                        RA
                      </span>
                      <div className="min-w-0">
                        <p className="text-[11px] font-medium text-slate-500 dark:text-neutral-400">
                          {copy.footerDevSubtitle}
                        </p>
                        <p className="text-sm font-bold text-slate-900 dark:text-white truncate">
                          {developerDisplayName}
                        </p>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        href="/developer"
                        className="group inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-emerald-600 to-cyan-600 hover:from-emerald-500 hover:to-cyan-500 text-white text-xs font-semibold px-4 py-2 shadow-sm shadow-emerald-600/20 ring-1 ring-inset ring-white/20 hover:-translate-y-0.5 active:translate-y-0 transition-all duration-200"
                      >
                        {copy.footerDevVisit}
                        <FeatureIcon name="arrow" className="w-3.5 h-3.5 transition-transform duration-200 group-hover:translate-x-0.5" />
                      </Link>
                      <a
                        href={DEVELOPER_CREDIT.portfolioUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        title={activeLocale === "bn" ? "নতুন ট্যাবে খুলুন" : "Open in new tab"}
                        aria-label={activeLocale === "bn" ? "নতুন ট্যাবে খুলুন" : "Open in new tab"}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-slate-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-slate-600 dark:text-neutral-300 hover:border-emerald-500/40 hover:text-emerald-600 dark:hover:text-emerald-400 transition"
                      >
                        <FeatureIcon name="external" className="w-3.5 h-3.5" />
                      </a>
                    </div>
                  </>
                ) : (
                  <>
                    <p className="text-xs text-slate-500 dark:text-neutral-400">
                      {copy.footerDevSubtitle}
                    </p>
                    <p className="text-sm font-medium text-slate-700 dark:text-neutral-300">
                      {developerDisplayName || copy.footerBuiltNote}
                    </p>
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="mt-10 pt-6 border-t border-slate-200/80 dark:border-neutral-800/80 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-500 dark:text-neutral-400">
            <p>
              © {currentYear} Omnichat. {copy.footerRights}
            </p>
            <p>
              {hasPortfolioLink ? (
                <Link
                  href="/developer"
                  className="hover:text-emerald-600 dark:hover:text-emerald-400 transition font-medium"
                >
                  {copy.footerDevSubtitle} {developerDisplayName} →
                </Link>
              ) : (
                <span>{copy.footerBuiltNote}</span>
              )}
            </p>
          </div>
        </div>
      </footer>
    </div>
  );
}
