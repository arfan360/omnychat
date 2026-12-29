/**
 * Text Cleaner & Normalizer for Human-like Bengali Chat & Voice AI.
 * 
 * Rules enforced:
 * 1. STRICTLY ZERO ASTERISKS: Removes all '*' and '**' markdown symbols.
 * 2. Short, natural, conversational SMS style.
 * 3. Strips AI Thinking / Internal Deliberation / Reasoning leaks:
 *    Removes tags like <think>, "Let's refine:", "The input was cut off...", etc.
 * 4. Deduplicates repeated sentences so AI never repeats itself.
 * 5. Voice TTS normalization: Strips emojis, brackets, URLs, markdown formatting
 *    so text-to-speech / cellular phone call audio sounds natural, fluent, and human.
 */

/**
 * Strips internal AI thinking, reasoning monologue, meta-refinements, and deliberation.
 */
export function stripAIThinkingAndMeta(text: string): string {
  if (!text) return "";

  let cleaned = text;

  // 1. Remove XML/markdown style thinking tags
  cleaned = cleaned.replace(/<think>[\s\S]*?<\/think>/gi, "");
  cleaned = cleaned.replace(/\[(?:thinking|thought)[\s\S]*?\]/gi, "");

  // 2. If the model restarts after a deliberation or "refine" keyword, keep the refined portion!
  // e.g., "Draft text... Let's refine: Final text" -> "Final text"
  const refineMatch = cleaned.match(
    /(?:let'?s\s+refine|refined\s+response|here\s+is\s+a\s+concise\s+response|so\s+i\s+will\s+say|final\s+answer)\s*:\s*["'“]?([\s\S]+)/i
  );
  if (refineMatch && refineMatch[1]) {
    cleaned = refineMatch[1];
  }

  // 3. Remove leaked English meta-deliberation ONLY when it precedes Bengali text
  //    (never delete normal English customer replies like "Let me check your order status!").
  if (/[\u0980-\u09FF]/.test(cleaned)) {
    cleaned = cleaned.replace(
      /^(?:the\s+input\s+was|wait[,.]?|i\s+need\s+to\s+keep|i\s+should\s+respond|let\s+me\s+respond|thinking:|let'?s\s+refine)[\s\S]*?(?=[\u0980-\u09FF])/i,
      " "
    );
  }

  // 4. Clean leading/trailing quotes and colons left by quotation or self-prompting
  cleaned = cleaned.replace(/^[\s"':”’]+/, "");
  cleaned = cleaned.replace(/[\s"':”’]+$/, "");

  // 5. Remove quotes around phrases
  cleaned = cleaned.replace(/["'“”‘’]/g, "");

  return cleaned.trim();
}

/**
 * Deduplicates repeated sentences (consecutive or identical sentences in response).
 * Preserves URLs (including `?ws=...` query params!) and line breaks cleanly.
 */
export function deduplicateSentences(text: string): string {
  if (!text) return "";

  // Protect URLs so `?`, `.`, `&` inside query strings are never split or mangled!
  const protectedUrls: string[] = [];
  const shielded = text.replace(/https?:\/\/[^\s<>)]+/gi, (url) => {
    const idx = protectedUrls.length;
    protectedUrls.push(url);
    return `__OMNICHAT_URL_${idx}__`;
  });

  const lines = shielded.split(/\n+/);
  const seen = new Set<string>();
  const keptLines: string[] = [];

  for (const rawLine of lines) {
    const trimmedLine = rawLine.trim();
    if (!trimmedLine) continue;

    // Split inside a line by sentence terminators only
    const parts = trimmedLine.split(/([।?!]+)/);
    const lineOut: string[] = [];

    for (let i = 0; i < parts.length; i += 2) {
      const sentence = parts[i]?.trim();
      const punct = parts[i + 1] ?? "";
      if (!sentence) continue;

      const norm = sentence.replace(/[\u0964\u0965.?!,"'“”‘’:\s]/g, "").toLowerCase();
      if (norm.length > 4) {
        if (seen.has(norm)) continue;
        seen.add(norm);
      }

      const endsWithColonOrStop = /[:;,।?!]$/.test(sentence);
      const finalPunct = punct ? (punct.includes("?") ? "?" : punct.includes("!") ? "!" : "।") : endsWithColonOrStop ? "" : "";
      lineOut.push(sentence + finalPunct);
    }

    if (lineOut.length > 0) {
      keptLines.push(lineOut.join(" ").replace(/\s+([।?!])/g, "$1").trim());
    }
  }

  let restored = keptLines.join("\n").replace(/[ \t]{2,}/g, " ").trim();
  restored = restored.replace(/__OMNICHAT_URL_(\d+)__/g, (_, i) => protectedUrls[Number(i)] ?? "");
  return restored;
}

/**
 * Cleans text for customer-facing chat across all channels (Messenger, WhatsApp, IG, Telegram, Web).
 * Ensures zero asterisks, converts markdown headers and bullets to natural plain text, strips thinking.
 */
export function cleanHumanReply(text: string): string {
  if (!text) return "";

  // 1. Strip any AI internal deliberation or thinking
  let cleaned = stripAIThinkingAndMeta(text);

  // 2. Remove all asterisks (* and **) completely
  cleaned = cleaned.replace(/\*+/g, "");

  // 3. Clean markdown headers like "### " or "## " at line starts
  cleaned = cleaned.replace(/^#{1,6}\s+/gm, "");

  // 4. Convert markdown bullet lines like "- Item" or "+ Item" into natural clean lines
  cleaned = cleaned.replace(/^[\s]*[-+]\s+/gm, "• ");

  // 5. Remove markdown bold/italic underscores like _text_ or __text__
  cleaned = cleaned.replace(/_{1,2}(.*?)_{1,2}/g, "$1");

  // 6. Clean markdown link syntax: [Title](url) -> Title (or Title: url)
  cleaned = cleaned.replace(/\[([^\]]+)\]\(([^)]+)\)/g, "$1: $2");

  // 7. Clean backticks (code formatting)
  cleaned = cleaned.replace(/`{1,3}([\s\S]*?)`{1,3}/g, "$1");

  // 8. Remove any leftover isolated asterisks or double spaces
  cleaned = cleaned.replace(/\s*\*\s*/g, " ");
  cleaned = cleaned.replace(/[ \t]{2,}/g, " ");

  // 9. Deduplicate repetitive sentences
  cleaned = deduplicateSentences(cleaned);

  // 10. Normalize multiple blank lines to at most one blank line
  cleaned = cleaned.replace(/\n{3,}/g, "\n\n");

  return cleaned.trim();
}

/**
 * Cleans text specifically for Voice Synthesis / Cellular Phone Calls (STT/TTS).
 * Removes emojis, punctuation clusters, asterisks, brackets, and URLs so the voice engine
 * speaks smoothly without pronouncing symbols or stumbling.
 */
export function cleanVoiceText(text: string): string {
  if (!text) return "";

  let cleaned = cleanHumanReply(text);

  // Remove URLs
  cleaned = cleaned.replace(/https?:\/\/\S+/gi, "");

  // Remove emojis and miscellaneous surrogate pairs
  cleaned = cleaned.replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]/g, "");
  cleaned = cleaned.replace(/[\u2600-\u27BF]/g, "");

  // Remove brackets, parentheses, angle brackets, quotes that disrupt TTS cadence
  cleaned = cleaned.replace(/[[\]{}<>~^#|\\/]/g, "");

  // Replace multiple exclamation/question marks with a single appropriate mark
  cleaned = cleaned.replace(/!{2,}/g, "!");
  cleaned = cleaned.replace(/\?{2,}/g, "?");
  cleaned = cleaned.replace(/।{2,}/g, "।");

  // Remove bullet points
  cleaned = cleaned.replace(/•\s*/g, "");

  // Normalize spaces
  cleaned = cleaned.replace(/\s+/g, " ");

  return cleaned.trim();
}
