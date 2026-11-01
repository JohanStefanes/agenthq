// Weather, hats and the crown: how the world shows the team's mood and its busiest agents.
type Agent = { name: string; active: boolean; activity: string; asks: string | null; level: number };

export type Weather = "rainbow" | "rain" | "sun" | "clouds";

// A rainbow stays this long after a PR merges.
export const RAINBOW_MS = 10 * 60 * 1000;

// Rainbow after a merge, rain while someone needs you or most of the team is stuck, sun while most work, clouds when it's quiet.
export function weather(agents: Agent[], msSinceMerge = Infinity): Weather {
  if (msSinceMerge < RAINBOW_MS) return "rainbow";
  const working = agents.filter((a) => a.active).length;
  const waiting = agents.filter((a) => a.activity === "waiting").length;
  if (agents.some((a) => a.asks) || (waiting > 0 && waiting * 2 >= working)) return "rain";
  const around = agents.filter((a) => a.activity !== "retired").length;
  return working > 0 && working * 2 >= around ? "sun" : "clouds";
}

// A hat for every few levels (one level per recent message).
export function hat(level: number) {
  return level >= 10 ? "🎩" : level >= 6 ? "🎓" : level >= 3 ? "🧢" : null;
}

// The agent with the highest level wears the crown; nobody does on a tie or before anyone has spoken.
export function champ(agents: Agent[]) {
  const [first, second] = [...agents].sort((a, b) => b.level - a.level);
  return first && first.level > 1 && first.level !== second?.level ? first.name : null;
}

// Decorations by date, scattered among the trees; snow falls in winter.
export function season(date: Date) {
  const m = date.getMonth() + 1;
  const d = date.getDate();
  if ((m === 10 && d >= 15) || (m === 11 && d <= 2)) return { decor: ["🎃", "🦇", "👻"], snow: false };
  if (m === 12) return { decor: ["🎄", "⛄", "🎁"], snow: true };
  if (m <= 2) return { decor: ["⛄"], snow: true };
  if (m <= 5) return { decor: ["🌸", "🐣"], snow: false };
  if (m <= 8) return { decor: ["🌻", "🦋"], snow: false };
  return { decor: ["🍂", "🍄"], snow: false };
}

// An agent's face: worried while stuck or asking, happy after something landed, sleepy after an hour's break.
export function feeling(a: { asks: string | null; stale?: boolean; activity: string; doing: string; lastActive: string }, now: number) {
  if (a.asks || a.stale || /\b(fail(s|ed|ing)?|blocked|errors?|conflict(s|ing)?|broken)\b/i.test(a.doing)) return "sad";
  if (/\b(merged|shipped|done|passe[sd]|fixed|approved|green)\b/i.test(a.doing)) return "happy";
  if (a.activity === "resting" && now - Date.parse(a.lastActive) > 3_600_000) return "sleepy";
  return "ok";
}
