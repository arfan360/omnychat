import type { Metadata } from "next";
import { DownloadClient } from "./DownloadClient";

export const metadata: Metadata = {
  title: "Download Omnichat — Mobile & PC App",
  description:
    "এক ক্লিকে মোবাইল (Android APK / PWA) এবং কম্পিউটারে (Windows PC Companion) Omnichat অ্যাপ ডাউনলোড ও ইনস্টল করুন।",
  openGraph: {
    type: "website",
    siteName: "Omnichat AI",
    title: "Download Omnichat — Mobile & PC App",
    description:
      "এক ক্লিকে মোবাইল (Android APK / PWA) এবং কম্পিউটারে (Windows PC Companion) Omnichat অ্যাপ ডাউনলোড ও ইনস্টল করুন।",
    url: "/download",
    images: [
      {
        url: "/og-image.png",
        width: 1200,
        height: 630,
        alt: "Omnichat AI Logo",
        type: "image/png",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "Download Omnichat — Mobile & PC App",
    description:
      "এক ক্লিকে মোবাইল (Android APK / PWA) এবং কম্পিউটারে (Windows PC Companion) Omnichat অ্যাপ ডাউনলোড ও ইনস্টল করুন।",
    images: ["/og-image.png"],
  },
};

export default function DownloadPage() {
  return <DownloadClient />;
}
