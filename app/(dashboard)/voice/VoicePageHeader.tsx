"use client";

import { useLocale } from "@/app/providers";
import { VoicePersonaModal } from "./VoicePersonaModal";

export default function VoicePageHeader() {
  const { t } = useLocale();
  return (
    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-6">
      <div>
        <h1 className="text-lg font-semibold text-neutral-900 dark:text-neutral-100 mb-1">{t("voice_title")}</h1>
        <p className="text-xs text-neutral-500 dark:text-neutral-400">{t("voice_subtitle")}</p>
      </div>
      <div>
        <VoicePersonaModal />
      </div>
    </div>
  );
}
