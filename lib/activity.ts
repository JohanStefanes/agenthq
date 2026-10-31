export type Activity = "building" | "fixing" | "reviewing" | "shipping" | "planning" | "waiting";

// First rule that matches wins, so the order is the priority: "ready for review" is waiting, not reviewing.
const RULES: [Activity, RegExp][] = [
  ["waiting", /\b(wait(s|ing)?|blocked|awaiting|on hold|ready for review|needs? (a )?review|pending)\b/i],
  ["fixing", /\b(fix(es|ed|ing)?|bugs?|broken|regression|hotfix|errors?|fail(s|ed|ing|ure)?|crash(es|ed)?)\b/i],
  ["shipping", /\b(merg(e|ed|ing)|ship(ped|ping)?|deploy(s|ed|ing)?|release[ds]?|squash(ed)?)\b/i],
  ["reviewing", /\b(review(s|ed|ing)?|approv(e|ed|al)|checks?|checked|checking|verif(y|ied)|tests?|testing|evidence|qa|ci)\b/i],
  ["planning", /\b(plan(s|ning)?|next task|new task|task list|assign(ed)?|coordinat\w*|spec|done|finished|completed?)\b/i],
  ["building", /\b(implement\w*|add(s|ed|ing)?|build(s|ing)?|feature|visual pass|refactor\w*|improv\w*|styl(e|ing)|pushed|branch(es)?)\b/i],
];

// Texts in order of trust: latest message subject, then its excerpt, then the agent's registered task.
export function activity(...texts: string[]): Activity {
  for (const text of texts) for (const [a, re] of RULES) if (re.test(text)) return a;
  return "building";
}
