import type { MethodKey } from "./outreach";

/** One-off jobs to finish before a sales method starts. Ticks are stored per key. */
export const SETUP: Partial<Record<MethodKey, { key: string; label: string; why?: string }[]>> = {
  dream100: [
    { key: "d100_shared", label: "Film the shared part of your video", why: "Just under 2 minutes, used for everyone" },
    { key: "d100_practice", label: "Send one page to yourself and open it on your phone" },
    { key: "d100_alert", label: "Connect Slack, so you hear the moment someone opens their page" },
  ],
  linkedin: [
    { key: "li_profile", label: "Update your headline, photo, banner and About" },
    { key: "li_link", label: "Add your link and one Featured piece" },
    { key: "li_posts", label: "Post a few times, so there's something to see" },
    { key: "li_id", label: "Verify your ID if LinkedIn offers it" },
  ],
  calls: [
    { key: "call_rules", label: "Check the US calling rules for the states you'll call", why: "Rules differ by state. Not something the app can decide for you" },
    { key: "call_dialler", label: "Choose a dialler with one US number", why: "One line at a time. Recording off" },
    { key: "call_list", label: "Get 300 to 500 checked mobile numbers", why: "Screened against Do Not Call lists" },
    { key: "call_practice", label: "Ten clean openers in a row, three days running" },
  ],
  email: [
    { key: "em_address", label: "Choose a postal address", why: "US law asks for one on every email" },
    { key: "em_warm", label: "Inboxes warmed for two weeks, scoring 95% or more" },
    { key: "em_words", label: "Approve the four emails" },
    { key: "em_list", label: "Check the first 20 rows by hand" },
  ],
};
export const SETUP_KEYS = new Set(Object.values(SETUP).flatMap((l) => l!.map((i) => i.key)));
