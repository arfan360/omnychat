import type { Metadata } from "next";
import { getSession } from "@/lib/auth/session";
import { HomeLanding } from "./_components/HomeLanding";

export const metadata: Metadata = {
  title: "Omnichat — AI Business & Creator Operating System",
  description:
    "সব চ্যানেল, একটি ইনবক্স, একটি স্মার্ট AI সহকারী। Facebook, WhatsApp, Instagram, Telegram ও ওয়েবসাইটের মেসেজ, অর্ডার, কুরিয়ার, ভয়েস কল, ভিডিও ও ওয়েবসাইট স্টুডিও এক জায়গায়।",
};

export default async function RootPage() {
  const session = await getSession();
  return <HomeLanding isLoggedIn={Boolean(session)} />;
}
