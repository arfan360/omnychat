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

  // 3. Remove inline English deliberation / meta-reasoning blocks:
  // e.g. "The input was cut off or wait, I need to keep it within 1-2 concise sentences..."
  cleaned = cleaned.replace(
    /\b(?:the\s+input\s+was|wait[,.]?|i\s+need\s+to|i\s+should|let\s+me|thinking|let'?s\s+refine)[\s\S]*?(?:(?=[ঁ-ঢ়])|$)/gi,
    " "
  );

  // 4. Clean leading/trailing quotes and colons left by quotation or self-prompting
  cleaned = cleaned.replace(/^[\s"':”’]+/, "");
  cleaned = cleaned.replace(/[\s"':”’]+$/, "");

  // 5. Remove quotes around phrases
  cleaned = cleaned.replace(/["'“”‘’]/g, "");

  return cleaned.trim();
}

/**
 * Deduplicates repeated sentences (consecutive or identical sentences in response).
 */
export function deduplicateSentences(text: string): string {
  if (!text) return "";

  // Split into sentences using common punctuation: । , ? , ! , \n
  const rawParts = text.split(/([।?!]+|\n+)/);
  const result: string[] = [];
  const seen = new Set<string>();

  for (let i = 0; i < rawParts.length; i += 2) {
    const sentence = rawParts[i]?.trim();
    const punct = rawParts[i + 1]?.trim() || "।";

    if (!sentence) continue;

    // Normalized sentence for fuzzy matching (remove all punctuation, spaces, quotes)
    const norm = sentence.replace(/[\u0964\u0965.?!,"'“”‘’\s]/g, "").toLowerCase();

    // If sentence is substantial (> 4 chars), skip if already spoken
    if (norm.length > 4) {
      if (seen.has(norm)) {
        continue;
      }
      seen.add(norm);
    }

    result.push(sentence + (punct.includes("?") ? "?" : punct.includes("!") ? "!" : "।"));
  }

  return result.join(" ").replace(/\s+([।?!])/g, "$1").replace(/\s{2,}/g, " ").trim();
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
