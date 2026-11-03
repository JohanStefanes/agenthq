import type { Chat } from "./state";

// The messages an agent sent or received up to time t, keeping the chat's newest-first order.
export function feedOf(chat: Chat[], name: string, t = Infinity) {
  return chat.filter((m) => (m.sender === name || m.to.includes(name)) && Date.parse(m.ts) <= t);
}

// When a file lock runs out: "12m left", "3h left", or "expired".
export function until(ts: string, now: number) {
  const s = Math.round((Date.parse(ts) - now) / 1000);
  if (s <= 0) return "expired";
  if (s < 60) return "<1m left";
  if (Math.round(s / 60) < 60) return `${Math.round(s / 60)}m left`;
  return `${Math.round(s / 3600)}h left`;
}
