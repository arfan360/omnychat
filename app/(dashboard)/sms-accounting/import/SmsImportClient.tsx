"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

export default function SmsImportClient({
  isRunning = false,
}: {
  isRunning?: boolean;
}) {
  const router = useRouter();

  useEffect(() => {
    if (!isRunning) return;

    const interval = setInterval(() => {
      router.refresh();
    }, 4000);

    return () => clearInterval(interval);
  }, [isRunning, router]);

  return null;
}
