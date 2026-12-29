"use client";

import { useCallback, type MutableRefObject } from "react";
import {
  detectHideCommand,
  detectPcQuickAction,
  detectSilentModeCommand,
  detectSpeechLocale,
  parseWakeWord,
  stopAssistantSpeech,
  type AssistantSpeechRefs,
} from "@/lib/voice/assistant-speech";
import type { ComposerAttachment } from "@/lib/ai/composer-attachments";
import type { CornerMessage } from "./types";

interface UseCornerCommandsOptions {
  localeRef: MutableRefObject<"bn" | "en">;
  voiceReplyRef: MutableRefObject<boolean>;
  busyRef: MutableRefObject<boolean>;
  messagesRef: MutableRefObject<CornerMessage[]>;
  speechRefs: MutableRefObject<AssistantSpeechRefs>;
  setHandsFree: (v: boolean) => void;
  setUseAudioLoop: (v: boolean) => void;
  setVoiceReply: (v: boolean) => void;
  setSpeaking: (v: boolean) => void;
  setBusy: (v: boolean) => void;
  setAbortCtrl: (c: AbortController | null) => void;
  setHidden: (v: boolean) => void;
  setPanelOpen: (v: boolean) => void;
  setStatusNote: (v: string | null) => void;
  clearArmedWindow: () => void;
  armCommandWindow: (ms?: number) => void;
  stopRecognition: () => void;
  pushMessage: (msg: Omit<CornerMessage, "id">) => void;
  speakIfAllowed: (text: string, forceSpeak?: boolean, langOverride?: string) => Promise<void>;
}

export function useCornerCommands(opts: UseCornerCommandsOptions) {
  const {
    localeRef, voiceReplyRef, busyRef, messagesRef, speechRefs,
    setHandsFree, setUseAudioLoop, setVoiceReply, setSpeaking, setBusy, setAbortCtrl,
    setHidden, setPanelOpen, setStatusNote, clearArmedWindow,
    armCommandWindow, stopRecognition, pushMessage, speakIfAllowed,
  } = opts;

  return useCallback(
    async (rawText: string, attachedItems: ComposerAttachment[] = []) => {
      const text = rawText.trim();
      const hasAttached = attachedItems.length > 0;
      if ((!text && !hasAttached) || busyRef.current) return;
      const curLocale = localeRef.current;

      if (!hasAttached && /(লাইভ\s*বন্ধ|মাইক\s*বন্ধ|কথা\s*শেষ|stop\s*live|end\s*live|close\s*mic)/i.test(text)) {
        setHandsFree(false);
        setUseAudioLoop(false);
        clearArmedWindow();
        stopRecognition();
        stopAssistantSpeech(speechRefs.current);
        setSpeaking(false);
        const bye = curLocale === "bn" ? "জি ভাই, লাইভ মাইক বন্ধ করেছি।" : "Live mic stopped.";
        pushMessage({ role: "user", text });
        pushMessage({ role: "assistant", text: bye });
        setStatusNote(curLocale === "bn" ? "লাইভ মোড বন্ধ" : "Live mode stopped");
        await speakIfAllowed(bye);
        return;
      }

      if (!hasAttached) {
        const wakeCheck = parseWakeWord(text);
        if (wakeCheck.wakeOnly) {
          armCommandWindow(20_000);
          const ack = curLocale === "bn" ? "জি ভাই, শুনছি! বলুন, কী কাজ করতে হবে?" : "Yes, I am listening!";
          pushMessage({ role: "user", text });
          pushMessage({ role: "assistant", text: ack });
          await speakIfAllowed(ack);
          return;
        }

        const silentCmd = detectSilentModeCommand(text);
        if (silentCmd === "mute") {
          setVoiceReply(false);
          stopAssistantSpeech(speechRefs.current);
          setSpeaking(false);
          pushMessage({ role: "user", text });
          pushMessage({ role: "assistant", text: curLocale === "bn" ? "জি ভাই, মুখে উত্তর দেওয়া বন্ধ — চুপচাপ শুধু কাজ করবো।" : "Voice replies muted." });
          setStatusNote(curLocale === "bn" ? "সাইলেন্ট মোড চালু" : "Silent mode ON");
          return;
        }
        if (silentCmd === "unmute") {
          setVoiceReply(true);
          const reply = curLocale === "bn" ? "জি ভাই, ভয়েস উত্তর আবার চালু করেছি।" : "Voice replies are back on.";
          pushMessage({ role: "user", text });
          pushMessage({ role: "assistant", text: reply });
          setStatusNote(curLocale === "bn" ? "ভয়েস উত্তর চালু" : "Voice reply ON");
          await speakIfAllowed(reply, true);
          return;
        }

        if (detectHideCommand(text)) {
          const reply = curLocale === "bn" ? "জি ভাই, লুকিয়ে যাচ্ছি। আবার আনতে Alt+A চাপবেন।" : "Hiding. Press Alt+A to restore.";
          pushMessage({ role: "user", text });
          pushMessage({ role: "assistant", text: reply });
          await speakIfAllowed(reply);
          setHidden(true);
          setPanelOpen(false);
          return;
        }

        const pcAction = detectPcQuickAction(text);
        if (pcAction) {
          const actionLang = detectSpeechLocale(text, curLocale);
          const actionLocale: "bn" | "en" = actionLang === "bn" ? "bn" : "en";
          pushMessage({ role: "user", text });
          setBusy(true);
          try {
            const res = await fetch("/api/assistant/tasks", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                command: pcAction.command,
                taskType: pcAction.taskType,
                targetDevice: "desktop",
                audioMode: "local",
                locale: actionLocale,
              }),
            });
            if (res.ok) {
              const td = (await res.json().catch(() => ({}))) as { task?: { status?: string }; pcDeviceOnline?: boolean; pcKillSwitchActive?: boolean };
              const awaiting = td.task?.status === "pending_approval";
              const base = awaiting
                ? actionLocale === "bn" ? "এই কাজের জন্য আপনার অনুমোদন প্রয়োজন।" : "Needs your approval."
                : actionLocale === "bn" ? pcAction.replyBn : pcAction.replyEn;
              const note = awaiting ? "" : td.pcKillSwitchActive
                ? actionLocale === "bn" ? " (পিসিতে Kill Switch চালু আছে।)" : " (PC Kill Switch active.)"
                : td.pcDeviceOnline === false
                  ? actionLocale === "bn" ? " (companion.mjs অফলাইন — চালু করলেই খুলবে!)" : " (PC companion offline.)"
                  : "";
              pushMessage({ role: "assistant", text: `${base}${note}`, pcQueued: true });
              await speakIfAllowed(`${base}${note}`, false, actionLocale);
            } else {
              const errText = actionLocale === "bn" ? "পিসিতে টাস্ক পাঠানো যায়নি।" : "Could not send task to PC.";
              pushMessage({ role: "assistant", text: errText });
              await speakIfAllowed(errText, false, actionLocale);
            }
          } catch {
            const errText = actionLocale === "bn" ? "নেটওয়ার্ক ত্রুটি।" : "Network error.";
            pushMessage({ role: "assistant", text: errText });
            await speakIfAllowed(errText, false, actionLocale);
          } finally {
            setBusy(false);
          }
          return;
        }
      }

      const displayLabel = text || (curLocale === "bn"
        ? attachedItems.some((a) => a.kind === "image") ? "📷 এই ছবিটি দেখো" : "📄 এই ফাইলটি দেখো"
        : attachedItems.some((a) => a.kind === "image") ? "📷 Check this image" : "📄 Check this file");
      const imagePreviews = attachedItems.filter((a) => a.kind === "image" && Boolean(a.dataUrl)).map((a) => a.dataUrl as string);
      const attachmentNames = attachedItems.map((a) => a.name);

      pushMessage({
        role: "user",
        text: displayLabel,
        ...(imagePreviews.length > 0 ? { imagePreviews } : {}),
        ...(attachmentNames.length > 0 ? { attachmentNames } : {}),
      });
      setBusy(true);
      setStatusNote(null);

      const historyPayload = messagesRef.current.slice(-10).filter((m) => !m.errorCode).map((m) => ({ role: m.role, content: m.text }));
      const controller = new AbortController();
      setAbortCtrl(controller);

      try {
        const res = await fetch("/api/assistant/command", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            command: text,
            mode: "local",
            locale: curLocale,
            voiceReply: voiceReplyRef.current,
            history: historyPayload,
            ...(hasAttached ? {
              attachments: attachedItems.map((a) => ({
                kind: a.kind,
                name: a.name,
                mimeType: a.mimeType,
                ...(a.dataUrl ? { dataUrl: a.dataUrl } : {}),
                ...(a.textContent ? { textContent: a.textContent } : {}),
              })),
            } : {}),
          }),
          signal: controller.signal,
        });
        const data = (await res.json().catch(() => ({}))) as { reply?: string; message?: string; error?: string; pcTask?: { id?: string } };
        if (!res.ok) {
          const errMsg = data.message || (curLocale === "bn" ? "AI উত্তর দিতে পারেনি।" : "AI could not respond.");
          pushMessage({ role: "assistant", text: errMsg, errorCode: data.error || "REQUEST_FAILED" });
          await speakIfAllowed(errMsg);
          return;
        }
        const replyText = (data.reply || data.message || "").trim() || (curLocale === "bn" ? "কাজটি গ্রহণ করা হয়েছে।" : "Done.");
        pushMessage({ role: "assistant", text: replyText, pcQueued: Boolean(data.pcTask?.id) });
        await speakIfAllowed(replyText);
      } catch (err) {
        if ((err as { name?: string })?.name !== "AbortError") {
          const netMsg = curLocale === "bn" ? "সার্ভারে যোগাযোগ করা যায়নি।" : "Could not reach server.";
          pushMessage({ role: "assistant", text: netMsg, errorCode: "NETWORK_ERROR" });
          await speakIfAllowed(netMsg);
        }
      } finally {
        setBusy(false);
        setAbortCtrl(null);
      }
    },
    [armCommandWindow, busyRef, clearArmedWindow, localeRef, messagesRef, pushMessage, setAbortCtrl, setBusy, setHandsFree, setHidden, setPanelOpen, setSpeaking, setStatusNote, setUseAudioLoop, setVoiceReply, speakIfAllowed, speechRefs, stopRecognition, voiceReplyRef]
  );
}
