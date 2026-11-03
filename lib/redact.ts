import type { HQState, Past } from "./state";

// Agents paste things into messages, and the board shows them. Best effort: this catches common formats, not every secret.
const SECRETS: [RegExp, string][] = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g, "[redacted]"],
  [/\b(?:sk|pk|rk)[-_][A-Za-z0-9_-]{16,}/g, "[redacted]"],
  [/\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})/g, "[redacted]"],
  [/\bAKIA[0-9A-Z]{16}\b/g, "[redacted]"],
  [/\b(?:AIza[A-Za-z0-9_-]{30,}|npm_[A-Za-z0-9]{20,}|whsec_[A-Za-z0-9]{16,}|glpat-[A-Za-z0-9_-]{16,}|hf_[A-Za-z0-9]{20,})/g, "[redacted]"],
  [/\bxox[abprs]-[A-Za-z0-9-]{10,}/g, "[redacted]"],
  [/\beyJ[\w-]{10,}\.[\w-]{10,}\.[\w-]{10,}/g, "[redacted]"],
  [/\b((?:Bearer|Basic)\s+)[A-Za-z0-9._~+/-]{12,}=*/gi, "$1[redacted]"],
  [/\b([a-z][a-z0-9+.-]*:\/\/[^\s:/@]+:)[^\s/@]+(?=@)/gi, "$1[redacted]"],
  [/((?:api[_-]?key|token|secret|password|passwd|pwd)["']?\s*[:=]\s*["']?)[^\s"',;]{6,}/gi, "$1[redacted]"],
];

export const redact = (text: string) => SECRETS.reduce((out, [pattern, to]) => out.replace(pattern, to), text);

// What people without the HQ password see: who talks to whom about what, but not the message texts.
export const publicState = (state: HQState): HQState => ({ ...state, chat: state.chat.map((c) => ({ ...c, body: "" })) });
export const publicHistory = (past: Past[]): Past[] => past.map((p) => ({ ...p, excerpt: "" }));
