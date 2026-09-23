/**
 * Text Cleaner & Normalizer for Human-like Bengali Chat & Voice AI.
 * 
 * Rules enforced:
 * 1. STRICTLY ZERO ASTERISKS: Removes all '*' and '**' markdown symbols.
 * 2. Short, natural, conversational SMS style.
 * 3. Voice TTS normalization: Strips emojis, brackets, URLs, markdown formatting
 *    so text-to-speech / cellular phone call audio sounds natural, fluent, and human.
 */

/**
 * Cleans text for customer-facing chat across all channels (Messenger, WhatsApp, IG, Telegram, Web).
 * Ensures zero asterisks, converts markdown headers and bullets to natural plain text.
 */
export function cleanHumanReply(text: string): string {
  if (!text) return "";

  let cleaned = text;

  // 1. Remove all asterisks (* and **) completely
  cleaned = cleaned.replace(/\*+/g, "");

  // 2. Clean markdown headers like "### " or "## " at line starts
  cleaned = cleaned.replace(/^#{1,6}\s+/gm, "");

  // 3. Convert markdown bullet lines like "- Item" or "+ Item" into natural clean lines
  cleaned = cleaned.replace(/^[\s]*[-+]\s+/gm, "• ");

  // 4. Remove markdown bold/italic underscores like _text_ or __text__
  cleaned = cleaned.replace(/_{1,2}(.*?)_{1,2}/g, "$1");

  // 5. Clean markdown link syntax: [Title](url) -> Title (or Title: url)
  cleaned = cleaned.replace(/\[([^\]]+)\]\(([^)]+)\)/g, "$1: $2");

  // 6. Clean backticks (code formatting)
  cleaned = cleaned.replace(/`{1,3}([\s\S]*?)`{1,3}/g, "$1");

  // 7. Remove any leftover isolated asterisks or double spaces
  cleaned = cleaned.replace(/\s*\*\s*/g, " ");
  cleaned = cleaned.replace(/[ \t]{2,}/g, " ");

  // 8. Normalize multiple blank lines to at most one blank line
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
