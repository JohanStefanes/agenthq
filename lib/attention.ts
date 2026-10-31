// Does an agent's latest message ask a human for something? Plain wording, so it errs on the side of quiet.
const ASKS =
  /\b(needs? (your|a human'?s?|human|johan'?s|dion'?s) (ok|okay|approval|go|go-ahead|decision|input|answer)|approv(al|e) (needed|required)|(waiting|blocked) (for|on) (you|your|a human|human|johan|dion|approval|the user)|please (approve|confirm|decide)|your call|should i (merge|push|deploy|ship)|needs? (user|human) (approval|input))\b/i;

// An ask older than this is treated as answered or abandoned.
const FRESH_MS = 2 * 60 * 60 * 1000;

type Msg = { sender: string; subject: string; excerpt: string; created_ts: string; recipient_names?: string[] };

// Returns what the agent is asking, or null. Messages come newest first. An Overseer reply after the ask clears it.
export function asking(agent: string, messages: Msg[], now = Date.now()): string | null {
  const last = messages.find((m) => m.sender === agent);
  if (!last || now - Date.parse(last.created_ts) > FRESH_MS) return null;
  const toHuman = (last.recipient_names ?? []).some((r) => /overseer/i.test(r));
  if (!toHuman && !ASKS.test(`${last.subject} ${last.excerpt}`)) return null;
  const answered = messages.some(
    (m) => /overseer/i.test(m.sender) && m.created_ts > last.created_ts && (m.recipient_names ?? []).includes(agent),
  );
  return answered ? null : last.subject.replace(/^(re:\s*)+/i, "");
}
