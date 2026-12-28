import type { Metadata } from "next";
import { DownloadClient } from "./DownloadClient";

export const metadata: Metadata = {
  title: "Download Omnichat — Mobile & PC App",
  description:
    "এক ক্লিকে মোবাইল (Android APK / PWA) এবং কম্পিউটারে (Windows PC Companion) Omnichat অ্যাপ ডাউনলোড ও ইনস্টল করুন।",
};

export default function DownloadPage() {
  return <DownloadClient />;
}
