export type Locale = "en" | "bn";

/**
 * Lightweight dictionary-based i18n instead of full next-intl routing.
 *
 * Why: next-intl's standard setup expects locale-prefixed routes
 * (/en/dashboard, /bn/dashboard) via a [locale] segment, which would mean
 * restructuring every existing route under app/(dashboard)/ — a
 * significant, risk-bearing change to a codebase that already has many
 * working pages, for a UI-only feature. This dictionary + React context
 * approach (see app/providers.tsx) gives real, working bn/en toggling for
 * the strings wired into it, without moving a single existing route.
 * next-intl remains installed if a future pass decides the full
 * route-based approach is worth the migration.
 *
 * Coverage is real but partial: navigation labels and the pages updated
 * in this pass (see AGENT.md) read from this dictionary via useLocale().
 * Older pages built before this pass still render English-only text
 * hard-coded in JSX — that is accurately listed as remaining work in
 * AGENT.md, not silently claimed as done.
 */
export const dictionaries = {
  en: {
    nav_dashboard: "Dashboard",
    nav_assistant: "AI Assistant",
    nav_automatic: "Automatic",
    nav_command_agent: "Command Agent",
    nav_inbox: "Inbox",
    nav_messages: "Messages",
    nav_orders: "Orders & OMS",
    nav_leads: "Leads & Follow-Up",
    nav_agents: "AI Agents",
    nav_voice: "Voice",
    nav_phone_numbers: "Phone Numbers",
    nav_channels: "Channels",
    nav_permissions: "Permissions",
    nav_connected_apps: "Connected Apps",
    nav_knowledge: "Knowledge",
    nav_analytics: "Analytics",
    nav_approvals: "Approvals",
    nav_broadcast: "Broadcast",
    nav_automations: "Automations",
    nav_branding: "Branding",
    nav_billing: "Billing & Plans",
    nav_activity: "Activity",
    nav_sms_accounting: "SMS Accounting",
    nav_tickets: "Tickets & Returns",
    nav_agent_desk: "Agent Desk",
    nav_supervisor: "AI Team (Supervisor)",
    nav_smart_ops: "Smart Ops (Approvals)",
    nav_profit: "Net Profit",
    nav_suppliers: "Suppliers",
    nav_resellers: "Resellers (B2B)",
    nav_bookings: "Service Bookings",
    nav_social_hub: "Social Hub",
    nav_video_studio: "Video Studio",
    nav_web_studio: "Web Studio",
    nav_feature_requests: "Feature Requests",
    nav_settings: "Settings",
    theme_light: "Light",
    theme_dark: "Dark",
    theme_system: "System",
    voice_title: "AI Calling & Voice Agent",
    voice_subtitle: "Multi-mode live AI calling platform supporting Computer, Android Phone, and Hybrid simultaneous calling.",
    voice_start: "Start Browser Test Call",
    voice_end: "End Call",
    voice_unsupported: "This browser doesn't support the Web Speech API needed for the browser voice tester. Try Chrome or Edge on desktop or Android.",
    voice_auto_calling: "Automatic Calling",
    voice_mode_computer: "Computer",
    voice_mode_android: "Android Phone",
    voice_mode_both: "Computer + Android",
    voice_devices: "Calling Devices",
    voice_status_online: "Online",
    voice_status_offline: "Offline",
    voice_status_busy: "Busy",
    voice_schedule_call: "Schedule AI Call",
    voice_upcoming: "Scheduled Call Jobs",
    voice_recent_history: "Call History & Logs",
  },
  bn: {
    nav_dashboard: "ড্যাশবোর্ড",
    nav_assistant: "AI সহকারী",
    nav_automatic: "অটোমেটিক",
    nav_command_agent: "কমান্ড এজেন্ট",
    nav_inbox: "ইনবক্স",
    nav_messages: "বার্তা",
    nav_orders: "অর্ডার ও কুরিয়ার",
    nav_leads: "লিড ও ফলো-আপ",
    nav_agents: "AI এজেন্ট",
    nav_voice: "ভয়েস কলিং",
    nav_phone_numbers: "ফোন নম্বর",
    nav_channels: "চ্যানেল সংযোগ",
    nav_permissions: "প্ল্যাটফর্ম অনুমতি",
    nav_connected_apps: "সংযুক্ত অ্যাপস",
    nav_knowledge: "নলেজ ব্রেইন",
    nav_analytics: "রিপোর্ট ও অ্যানালিটিক্স",
    nav_approvals: "অনুমোদন",
    nav_broadcast: "বাল্ক মেসেজ",
    nav_automations: "অটোমেশন ও ফ্রড চেক",
    nav_branding: "ব্র্যান্ডিং",
    nav_billing: "প্ল্যান ও বিলিং",
    nav_activity: "অ্যাক্টিভিটি লগ",
    nav_sms_accounting: "SMS হিসাব",
    nav_tickets: "টিকিট ও রিটার্ন",
    nav_agent_desk: "এজেন্ট ডেস্ক",
    nav_supervisor: "AI টিম (সুপারভাইজার)",
    nav_smart_ops: "স্মার্ট অপস (অনুমোদন)",
    nav_profit: "নিট লাভ-ক্ষতি",
    nav_suppliers: "সাপ্লায়ার ও স্টক",
    nav_resellers: "রিসেলার (B2B)",
    nav_bookings: "সার্ভিস বুকিং",
    nav_social_hub: "সোশ্যাল হাব",
    nav_video_studio: "ভিডিও স্টুডিও",
    nav_web_studio: "ওয়েব স্টুডিও",
    nav_feature_requests: "ফিচার রিকোয়েস্ট",
    nav_settings: "সেটিংস",
    theme_light: "লাইট",
    theme_dark: "ডার্ক",
    theme_system: "সিস্টেম",
    voice_title: "এআই কলিং ও ভয়েস এজেন্ট",
    voice_subtitle: "কম্পিউটার, অ্যান্ড্রয়েড ফোন এবং হাইব্রিড মোডে স্বয়ংক্রিয় ৩-মোড লাইভ এআই ভয়েস কলিং প্ল্যাটফর্ম।",
    voice_start: "ব্রাউজারে ভয়েস টেস্ট শুরু করুন",
    voice_end: "কল শেষ করুন",
    voice_unsupported: "এই ব্রাউজারে ভয়েস টেস্টের জন্য প্রয়োজনীয় Web Speech API সাপোর্ট নেই। ডেস্কটপ বা অ্যান্ড্রয়েডে Chrome অথবা Edge ব্যবহার করে দেখুন।",
    voice_auto_calling: "স্বয়ংক্রিয় কলিং",
    voice_mode_computer: "কম্পিউটার",
    voice_mode_android: "অ্যান্ড্রয়েড ফোন",
    voice_mode_both: "কম্পিউটার + অ্যান্ড্রয়েড",
    voice_devices: "কলিং ডিভাইসসমূহ",
    voice_status_online: "অনলাইন",
    voice_status_offline: "অফলাইন",
    voice_status_busy: "ব্যস্ত",
    voice_schedule_call: "এআই কল শিডিউল করুন",
    voice_upcoming: "আসন্ন শিডিউলসমূহ",
    voice_recent_history: "কলের ইতিহাস ও লগ",
  },
} as const;

export type DictionaryKey = keyof typeof dictionaries.en;
