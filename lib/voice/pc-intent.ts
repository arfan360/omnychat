/**
 * Multilingual Speech-Language Detection & Strict PC Intent Verification
 *
 * Prevents wrong/hallucinated desktop actions (e.g. opening Facebook when the user
 * asked for Instagram or a Google search) and enables automatic language matching
 * across Bengali, Banglish, English, Hindi, Urdu, Arabic, and other languages.
 */

export interface PcQuickAction {
  taskType: "screenshot" | "open_url" | "browser_task";
  command: string;
  replyBn: string;
  replyEn: string;
  siteLabel?: string;
}

export interface SiteEntry {
  url: string;
  label: string;
  domainKeywords: string[];
  pattern: RegExp;
}

export const SITE_MAP: readonly SiteEntry[] = [
  {
    url: "https://www.instagram.com",
    label: "Instagram",
    domainKeywords: ["instagram", "insta", "ইনস্টাগ্রাম", "ইন্সটাগ্রাম", "ইনস্টা", "ইন্সটা", "इंस्टाग्राम", "इंस्टा", "انستقرام", "انستغرام"],
    pattern: /(instagram|ইনস্টাগ্রাম|ইন্সটাগ্রাম|ইনস্টা|ইন্সটা|\binsta\b|इंस्टाग्राम|इंस्टा|انستقرام|انستغرام)/i,
  },
  {
    url: "https://www.youtube.com",
    label: "YouTube",
    domainKeywords: ["youtube", "yt", "ইউটিউব", "ইউটুব", "ইয়ুটিউব", "ইয়ুটিউব", "यूट्यूब", "يوتيوب"],
    pattern: /(youtube|ইউটিউব|ইউটুব|ইউ\s*টিউব|ইয়ুটিউব|ইয়ুটিউব|\byt\b|यूट्यूब|يوتيوب)/i,
  },
  {
    url: "https://www.facebook.com",
    label: "Facebook",
    domainKeywords: ["facebook", "fb", "ফেসবুক", "ফেচবুক", "ফেইসবুক", "ফেশবুক", "এফবি", "फेसबुक", "فيسبوك", "فيس بوك"],
    pattern: /(facebook|ফেসবুক|ফেচবুক|ফেইসবুক|ফেশবুক|ফেস\s*বুক|এফবি|\bfb\b|फेसबुक|فيسبوك|فيس\s*بوك)/i,
  },
  {
    url: "https://mail.google.com",
    label: "Gmail",
    domainKeywords: ["gmail", "জিমেইল", "जीमेल", "جيميل"],
    pattern: /(gmail|জিমেইল|জি\s*মেইল|जीमेल|جيميل)/i,
  },
  {
    url: "https://web.whatsapp.com",
    label: "WhatsApp Web",
    domainKeywords: ["whatsapp", "হোয়াটসঅ্যাপ", "হোয়াটসঅ্যাপ", "व्हाट्सएप", "واتساب"],
    pattern: /(whatsapp|হোয়াটসঅ্যাপ|হোয়াটসঅ্যাপ|হোয়াটস\s*অ্যাপ|হোয়াটস\s*অ্যাপ|व्हाट्सएप|واتساب)/i,
  },
  {
    url: "https://x.com",
    label: "X (Twitter)",
    domainKeywords: ["twitter", "টুইটার", "ट्विटर", "تويتر"],
    pattern: /(twitter|টুইটার|ट्विटर|تويتر|\bopen\s+x\b|\bx\.com\b)/i,
  },
  {
    url: "https://www.tiktok.com",
    label: "TikTok",
    domainKeywords: ["tiktok", "tik tok", "টিকটক", "টিক টক", "टिकटॉक", "تيك توك"],
    pattern: /(tiktok|tik\s*tok|টিকটক|টিক\s*টক|टिकटॉक|تيك\s*توك)/i,
  },
  {
    url: "https://www.linkedin.com",
    label: "LinkedIn",
    domainKeywords: ["linkedin", "লিংকডইন", "लिंक्डइन", "لينكدإن"],
    pattern: /(linkedin|লিংকডইন|লিঙ্কডইন|लिंक्डइन|لينكدإن)/i,
  },
  {
    url: "https://github.com",
    label: "GitHub",
    domainKeywords: ["github", "গিটহাব", "गिटहब", "جيت هب"],
    pattern: /(github|গিটহাব|গিট\s*হাব|गिटहब|جيت\s*هب)/i,
  },
  {
    url: "https://www.reddit.com",
    label: "Reddit",
    domainKeywords: ["reddit", "রেডিট", "रेडिट", "ريديت"],
    pattern: /(reddit|রেডিট|रेडिट|ريديت)/i,
  },
  {
    url: "https://www.daraz.com.bd",
    label: "Daraz",
    domainKeywords: ["daraz", "দারাজ"],
    pattern: /(daraz|দারাজ)/i,
  },
  {
    url: "https://www.amazon.com",
    label: "Amazon",
    domainKeywords: ["amazon", "অ্যামাজন", "আমাজন", "अमेज़न", "अमेजन", "أمازون"],
    pattern: /(amazon|অ্যামাজন|আমাজন|अमेज़न|अमेजन|أمازون)/i,
  },
  {
    url: "https://maps.google.com",
    label: "Google Maps",
    domainKeywords: ["google maps", "গুগল ম্যাপ", "ম্যাপস", "मैप्स", "خرائط"],
    pattern: /(google\s*maps?|গুগল\s*ম্যাপ|ম্যাপস|गूगल\s*मैप|خرائط\s*جوجل)/i,
  },
  {
    url: "https://translate.google.com",
    label: "Google Translate",
    domainKeywords: ["google translate", "ট্রান্সলেট", "গুগল ট্রান্সলেট", "ट्रांसलेट", "ترجمة"],
    pattern: /(google\s*translate|গুগল\s*ট্রান্সলেট|गूगल\s*ट्रांसलेट|ترجمة\s*جوجل)/i,
  },
  {
    url: "https://chatgpt.com",
    label: "ChatGPT",
    domainKeywords: ["chatgpt", "চ্যাটজিপিটি", "चैटजीपीटी"],
    pattern: /(chatgpt|chat\s*gpt|চ্যাটজিপিটি|চ্যাট\s*জিপিটি|चैटजीपीटी)/i,
  },
  {
    url: "https://www.google.com",
    label: "Google",
    domainKeywords: ["google", "গুগল", "গুগোল", "গুগুল", "गूगल", "جوجل", "غوغل"],
    pattern: /(google|গুগল|গুগোল|গুগুল|गूगल|جوجل|غوغل)/i,
  },
];

const APP_MAP: readonly { re: RegExp; cmd: string; name: string; keywords: string[] }[] = [
  { re: /(ক্যাপ\s*কাট|cap\s*cut|कैपकट|كاب\s*كات)/i, cmd: "open_app:capcut", name: "CapCut", keywords: ["capcut", "cap cut", "ক্যাপকাট", "ক্যাপ কাট"] },
  { re: /(নোটপ্যাড|notepad|नोटपैड|المفكرة)/i, cmd: "open_app:notepad", name: "Notepad", keywords: ["notepad", "নোটপ্যাড", "नोटपैड"] },
  { re: /(ক্যালকুলেটর|calculator|\bcalc\b|कैलकुलेटर|الآلة\s*الحاسبة)/i, cmd: "open_app:calc", name: "Calculator", keywords: ["calculator", "calc", "ক্যালকুলেটর", "कैलकुलेटर"] },
  { re: /(ক্রোম|chrome|क्रोम|كروم)/i, cmd: "open_app:chrome", name: "Chrome", keywords: ["chrome", "ক্রোম", "क्रोम"] },
  { re: /(এজ|\bedge\b|एज)/i, cmd: "open_app:edge", name: "Edge", keywords: ["edge", "এজ", "एज"] },
  { re: /(ফাইল\s*এক্সপ্লোরার|এক্সপ্লোরার|explorer|file\s*manager|फ़ाइल\s*एक्सप्लोरर)/i, cmd: "open_app:explorer", name: "File Explorer", keywords: ["explorer", "এক্সপ্লোরার", "ফাইল", "file", "folder"] },
  { re: /(ভিএস\s*কোড|vs\s*code|vscode)/i, cmd: "open_app:vscode", name: "VS Code", keywords: ["vscode", "vs code", "ভিএস কোড"] },
  { re: /(পেইন্ট|mspaint|\bpaint\b)/i, cmd: "open_app:paint", name: "Paint", keywords: ["paint", "mspaint", "পেইন্ট"] },
  { re: /(মাইক্রোসফট\s*ওয়ার্ড|মাইক্রোসফট\s*ওয়ার্ড|winword|\bms\s*word\b|\bword\b)/i, cmd: "open_app:word", name: "Microsoft Word", keywords: ["word", "winword", "ওয়ার্ড"] },
  { re: /(এক্সেল|\bexcel\b)/i, cmd: "open_app:excel", name: "Microsoft Excel", keywords: ["excel", "এক্সেল"] },
  { re: /(পাওয়ার\s*পয়েন্ট|পাওয়ার\s*পয়েন্ট|পাওয়ার\s*পয়েন্ট|power\s*point)/i, cmd: "open_app:powerpoint", name: "PowerPoint", keywords: ["powerpoint", "পাওয়ারপয়েন্ট"] },
  { re: /(টেলিগ্রাম|telegram|टेलीग्राम|تيليجرام)/i, cmd: "open_app:telegram", name: "Telegram", keywords: ["telegram", "টেলিগ্রাম"] },
  { re: /(ডিসকর্ড|discord)/i, cmd: "open_app:discord", name: "Discord", keywords: ["discord", "ডিসকর্ড"] },
  { re: /(স্পটিফাই|spotify)/i, cmd: "open_app:spotify", name: "Spotify", keywords: ["spotify", "স্পটিফাই"] },
  { re: /(ভিএলসি|\bvlc\b)/i, cmd: "open_app:vlc", name: "VLC", keywords: ["vlc", "ভিএলসি"] },
  { re: /(ওবিএস|\bobs(?:\s*studio)?\b)/i, cmd: "open_app:obs", name: "OBS Studio", keywords: ["obs", "ওবিএস"] },
  { re: /(ক্যামেরা|camera|कैमरा|كاميرا)/i, cmd: "open_app:camera", name: "Camera", keywords: ["camera", "ক্যামেরা"] },
  { re: /(টাস্ক\s*ম্যানেজার|task\s*manager|taskmgr)/i, cmd: "open_app:taskmgr", name: "Task Manager", keywords: ["task manager", "taskmgr", "টাস্ক ম্যানেজার"] },
  { re: /(পিসি\s*সেটিংস|উইন্ডোজ\s*সেটিংস|windows\s*settings|system\s*settings)/i, cmd: "open_app:settings", name: "Windows Settings", keywords: ["settings", "সেটিংস"] },
  { re: /(স্নাইপিং\s*টুল|snipping\s*tool)/i, cmd: "open_app:snippingtool", name: "Snipping Tool", keywords: ["snipping tool", "স্নাইপিং টুল"] },
  { re: /(ক্যানভা|canva)/i, cmd: "open_app:canva", name: "Canva", keywords: ["canva", "ক্যানভা"] },
  { re: /(ফিগমা|figma)/i, cmd: "open_app:figma", name: "Figma", keywords: ["figma", "ফিগমা"] },
  { re: /(ফটোশপ|photoshop)/i, cmd: "open_app:photoshop", name: "Photoshop", keywords: ["photoshop", "ফটোশপ"] },
];

/**
 * Auto-detect spoken/written language code from Unicode script (with optional fallback).
 * Supports bn, hi, ar, ur, zh, ja, ko, ru, ta, th, es, fr, de, en.
 */
export function detectSpeechLocale(text: string, fallback: string = "en"): string {
  const s = (text || "").trim();
  if (!s) return fallback;
  if (/[\u0980-\u09FF]/.test(s)) return "bn";
  if (/[\u0900-\u097F]/.test(s)) return "hi";
  if (/[\u0600-\u06FF]/.test(s)) {
    // Distinguish Urdu-specific characters from Arabic
    if (/[ٹڈڑںےپچژگھ]/.test(s)) return "ur";
    return "ar";
  }
  if (/[\u0B80-\u0BFF]/.test(s)) return "ta";
  if (/[\u0E00-\u0E7F]/.test(s)) return "th";
  if (/[\u0400-\u04FF]/.test(s)) return "ru";
  if (/[\u3040-\u30FF]/.test(s)) return "ja";
  if (/[\uAC00-\uD7AF]/.test(s)) return "ko";
  if (/[\u4E00-\u9FFF]/.test(s)) return "zh";
  // Banglish detection (only when fallback wasn't explicitly a different non-bn language)
  if (
    /\b(kholo|kolo|khulun|khulen|jao|dao|koro|korun|koren|amake|tumi|apni|bhai|shunchho|shuno|bhalo|ache|hobe|ekhon|ki|keno|parba|parbe)\b/i.test(
      s
    )
  ) {
    return "bn";
  }
  return fallback.startsWith("bn") && !/[a-zA-Z]{4,}/.test(s) ? "bn" : "en";
}

/**
 * Returns true if the user is asking about capability ("তুমি কি গুগলে প্রবেশ করতে পারবা?")
 * rather than commanding an immediate action ("গুগল খোলো").
 */
export function isCapabilityQuestion(text: string): boolean {
  const clean = text.trim();
  return /(তুমি\s*কি|আপনি\s*কি|পারবা|পারবে|পারবেন|পারো|সক্ষমতা|ক্ষমতা\s*আছে|can\s+you|are\s+you\s+able|do\s+you\s+have\s+access|kya\s+tum|kya\s+aap|क्या\s+तुम|क्या\s+आप|هل\s+يمكنك|هل\s+تستطيع)/i.test(
    clean
  );
}

/**
 * Detects explicit "open/launch/visit" intent across Bengali, Banglish, English, Hindi, Arabic.
 */
export function hasOpenIntent(text: string): boolean {
  const clean = text.trim();
  return /(খোলো|খুলো|খুলুন|খুলে\s*(?:দাও|দে|দিন)|ওপেন|প্রবেশ\s*(?:করো|করুন|করেন|কর)|ঢুকো|ঢোকো|ঢুকুন|যাও|যান|চালাও|চালু\s*(?:করো|করুন)|\bkholo\b|\bkolo\b|\bkhulun\b|\bkhulen\b|\bkhule\s*dao\b|\bopen\b|\blaunch\b|\bgo\s+to\b|\bvisit\b|\benter\b|\bbrowse\b|\bjao\b|\bchala(?:o)?\b|\bdhuko\b|\bkhol\s*do\b|खोलो|खोल\s*दो|खोलिए|ओपन|जाओ|चलाओ|افتح|اذهب|شغل|abre|abrir|ouvre)/i.test(
    clean
  );
}

/**
 * Detects an explicit web search command across Bengali, Banglish, English, Hindi, Arabic
 * and extracts the clean search query for `runLiveWebSearch()`.
 */
export function extractSearchQuery(text: string): string | null {
  const clean = text.trim();
  if (!clean || isCapabilityQuestion(clean)) return null;

  const isSearchIntent =
    /(সার্চ\s*(?:কর|দাও|দে|দিন|করে)|খোঁজ\s*কর|খুঁজে\s*(?:দাও|বের|বলো)|খুজে\s*(?:দাও|বের|বলো)|\bsearch\b|\bgoogle\s+(?:for|about)\b|\blook\s*up\b|\bfind\s+out\b|\bkhuje\s*(?:dao|de|ber)\b|\bkhojo\b|सर्च\s*(?:करो|करें|कर|दो)|खोजो|ढूंढो|ابحث|دور\s*على|buscar)/i.test(
      clean
    );
  if (!isSearchIntent) return null;

  // Distinguish "গুগল খোলো" (no search intent) vs "ক্রোমে গুগল ওপেন করে ফেসবুক সার্চ করো"
  const stripped = clean
    .replace(/(?:ভাই(?:য়া)?|প্লিজ|দয়া\s*করে|অনুগ্রহ\s*করে|please|bhai(?:ya)?|plz|bro|yaar|कृपया|من\s*فضلك)/gi, " ")
    .replace(
      /(?:গুগল-?এর?\s*(?:মধ্যে|ভিতরে)?|গুগলে|গুগল\s*এ|গুগোল-?এ|গুগুল-?এ|ইন্টারনেটে|ওয়েবে|ওয়েবে|google(?:\s*-\s*er)?\s*(?:e|te|me|mein|moddhe)?|on\s+google|in\s+google|on\s+the\s+web|the\s+web|गूगल\s*(?:पर|में)?|في\s*جوجل|على\s*جوجل)/gi,
      " "
    )
    .replace(
      /(?:সার্চ\s*(?:করে\s*(?:দাও|বলো|জানাও|দেখাও|দিন)|করো|করুন|করেন|কর|দাও|দিন|দে)|খুঁজে\s*(?:দাও|বলো|বের\s*করো|বের\s*করুন)|খুজে\s*(?:দাও|বলো|বের\s*করো|বের\s*করুন)|\bsearch\s*(?:koro|korun|koren|dao|de|din|for|about|on|in)?\b|\blook\s*up\b|\bkhuje\s*(?:dao|ber\s*koro)\b|\bkhojo\b|सर्च\s*(?:करो|करें|कर|दो)|खोजो|ढूंढो|ابحث\s*(?:عن)?|دور\s*على|buscar)/gi,
      " "
    )
    .replace(/[।?!,:"']+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  return stripped.length >= 2 ? stripped : null;
}

export function detectPcQuickAction(text: string): PcQuickAction | null {
  const clean = text.trim();
  if (!clean || isCapabilityQuestion(clean)) return null;

  const hasSearch = Boolean(extractSearchQuery(clean));
  const wantsOpen = hasOpenIntent(clean);

  // Explicit URL in command always wins when user wants to open it
  const urlMatch = wantsOpen ? clean.match(/https?:\/\/[^\s"'<>]+/i) : null;
  if (urlMatch) {
    return {
      taskType: "open_url",
      command: urlMatch[0],
      replyBn: `জি ভাই, পিসিতে ${urlMatch[0]} খোলার কমান্ড পাঠিয়েছি।`,
      replyEn: `Opening ${urlMatch[0]} on your PC.`,
    };
  }

  // If the user explicitly asks to SEARCH (e.g. "গুগলে আজকের খবর সার্চ দাও" or "search cats on google"),
  // ALWAYS let live web-search handle it — NEVER hijack into opening a homepage!
  if (hasSearch) return null;

  if (wantsOpen) {
    for (const site of SITE_MAP) {
      if (site.pattern.test(clean)) {
        return {
          taskType: "open_url",
          command: site.url,
          siteLabel: site.label,
          replyBn: `জি ভাই, পিসির ব্রাউজারে ${site.label} খোলার কমান্ড পাঠিয়ে দিয়েছি!`,
          replyEn: `Opening ${site.label} in your PC browser!`,
        };
      }
    }
  }

  if (/(স্ক্রিনশট|screenshot|screen\s*shot|পিসির\s*স্ক্রিন|स्क्रीनशॉट|لقطة\s*شاشة)/i.test(clean)) {
    return {
      taskType: "screenshot",
      command: "Capture 720p JPEG PC screenshot",
      replyBn: "জি ভাই, পিসি থেকে স্ক্রিনশট নেওয়ার কমান্ড পাঠিয়ে দিয়েছি।",
      replyEn: "Sending a screenshot command to your PC.",
    };
  }

  // Natural autonomous Vision + Mouse/Keyboard control ("স্ক্রিন দেখে ক্লিক করো", "মাউস দিয়ে ... ক্লিক করো")
  if (
    /(স্ক্রিন\s*দেখে|মাউস\s*দিয়ে|মাউস\s*দিয়ে|স্ক্রিনে\s*(?:ক্লিক|টাইপ|স্ক্রল)|নিজে\s*থেকে\s*(?:ক্লিক|টাইপ|করো)|on\s+screen\s+(?:click|type|scroll)|click\s+on\s+the|vision\s*act)/i.test(
      clean
    )
  ) {
    return {
      taskType: "browser_task",
      command: `vision_act:${clean.slice(0, 480)}`,
      replyBn: "জি ভাই, স্ক্রিন দেখে নিজে নিজে মাউস-কিবোর্ড চালানোর মিশন শুরু করেছি (জরুরি বন্ধে Ctrl+Alt+X চাপবেন)!",
      replyEn: "Starting autonomous screen-vision mouse & keyboard mission (press Ctrl+Alt+X anytime to stop)!",
    };
  }

  if (wantsOpen) {
    for (const app of APP_MAP) {
      if (app.re.test(clean)) {
        return {
          taskType: "browser_task",
          command: app.cmd,
          siteLabel: app.name,
          replyBn: `জি ভাই, পিসিতে ${app.name} খোলার কমান্ড পাঠিয়েছি।`,
          replyEn: `Launching ${app.name} on your PC.`,
        };
      }
    }
  }

  if (/(ভলিউম\s*বাড়া|সাউন্ড\s*বাড়া|volume\s*up|sound\s*up|আওয়াজ\s*বাড়া|आवाज़\s*बढ़ा|ارفع\s*الصوت)/i.test(clean)) {
    return {
      taskType: "browser_task",
      command: "volume:up",
      replyBn: "জি ভাই, পিসির সাউন্ড বাড়াচ্ছি।",
      replyEn: "Turning PC volume up.",
    };
  }
  if (/(ভলিউম\s*কমা|সাউন্ড\s*কমা|volume\s*down|sound\s*down|আওয়াজ\s*কমা|आवाज़\s*कम|اخفض\s*الصوت)/i.test(clean)) {
    return {
      taskType: "browser_task",
      command: "volume:down",
      replyBn: "জি ভাই, পিসির সাউন্ড কমাচ্ছি।",
      replyEn: "Turning PC volume down.",
    };
  }
  if (/(পিসি\s*মিউট|সাউন্ড\s*মিউট|mute\s*pc|volume\s*mute|اكتم\s*الصوت)/i.test(clean)) {
    return {
      taskType: "browser_task",
      command: "volume:mute",
      replyBn: "জি ভাই, পিসির সাউন্ড মিউট/আনমিউট করছি।",
      replyEn: "Toggling PC mute.",
    };
  }

  return null;
}

/**
 * STRICT Anti-Hallucination Guard for LLM-suggested `openUrl` / `openApp`.
 *
 * Blocks any URL/app the LLM copied from previous conversation history or prompt
 * examples! A suggested action is ONLY permitted if the user's CURRENT transcript:
 *   1. Explicitly has open/launch/visit intent,
 *   2. Is NOT a capability question or a web search query, AND
 *   3. Actually names that specific website/domain or app!
 */
export function verifyAiPcAction(
  transcript: string,
  aiOpenUrl: string,
  aiOpenApp: string
): PcQuickAction | null {
  const clean = transcript.trim();
  if (!clean) return null;
  if (isCapabilityQuestion(clean) || extractSearchQuery(clean) || !hasOpenIntent(clean)) {
    return null;
  }

  const lower = clean.toLowerCase();

  if (aiOpenUrl && /^https:\/\/[a-z0-9.-]+\.[a-z]{2,}/i.test(aiOpenUrl)) {
    let hostname = "";
    try {
      hostname = new URL(aiOpenUrl).hostname.replace(/^www\./i, "").toLowerCase();
    } catch {
      return null;
    }
    const baseDomain = hostname.split(".")[0] || "";
    const matchedSite = SITE_MAP.find((s) => {
      try {
        return new URL(s.url).hostname.replace(/^www\./i, "").toLowerCase() === hostname;
      } catch {
        return false;
      }
    });

    const explicitlyMentioned =
      (baseDomain.length >= 3 && lower.includes(baseDomain)) ||
      (matchedSite ? matchedSite.pattern.test(clean) : false);

    if (explicitlyMentioned) {
      const label = matchedSite?.label || hostname;
      return {
        taskType: "open_url",
        command: matchedSite ? matchedSite.url : aiOpenUrl,
        siteLabel: label,
        replyBn: `জি ভাই, পিসির ব্রাউজারে ${label} খোলার কমান্ড পাঠিয়ে দিয়েছি!`,
        replyEn: `Opening ${label} in your PC browser!`,
      };
    }
    // Blocked hallucinated / history-poisoned URL (e.g. facebook.com when user didn't say Facebook!)
    return null;
  }

  if (aiOpenApp && /^[a-z0-9_-]{2,24}$/i.test(aiOpenApp.trim())) {
    const appKey = aiOpenApp.trim().toLowerCase();
    const matchedApp = APP_MAP.find((a) => a.cmd === `open_app:${appKey}`);
    if (matchedApp && matchedApp.re.test(clean)) {
      return {
        taskType: "browser_task",
        command: matchedApp.cmd,
        siteLabel: matchedApp.name,
        replyBn: `জি ভাই, পিসিতে ${matchedApp.name} খোলার কমান্ড পাঠিয়েছি!`,
        replyEn: `Launching ${matchedApp.name} on your PC!`,
      };
    }
  }

  return null;
}
