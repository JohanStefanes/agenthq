export type Activity =
  | "building" | "fixing" | "reviewing" | "shipping" | "planning" | "waiting"
  | "testing" | "research" | "docs" | "deploying" | "security" | "design" | "meeting";

// First rule that matches wins, so the order is the priority: "ready for review" is waiting, not reviewing.
const RULES: [Activity, RegExp][] = [
  ["waiting", /\b(wait(s|ing)?|blocked|awaiting|on hold|ready for review|needs? (a )?review|pending)\b/i],
  ["security", /\b(security|audit(s|ed|ing)?|vulnerabilit(y|ies)|cves?|xss|csrf)\b/i],
  ["fixing", /\b(fix(es|ed|ing)?|bugs?|broken|regression|hotfix|errors?|fail(s|ed|ing|ure)?|crash(es|ed)?)\b/i],
  ["shipping", /\b(merg(e|ed|ing)|squash(ed)?)\b/i],
  ["reviewing", /\b(review(s|ed|ing)?|approv(e|ed|al))\b/i], // reviewing the docs or the tests is still reviewing
  ["docs", /\b(docs?|documentation|readme|changelog|release notes)\b/i],
  ["deploying", /\b(deploy(s|ed|ing|ment)?|release[ds]?|rollouts?|ship(ped|ping)?)\b/i],
  ["testing", /\b(tests?|tested|testing|qa|ci|e2e)\b/i],
  ["reviewing", /\b(checks?|checked|checking|verif(y|ied)|evidence)\b/i],
  ["meeting", /\b(meeting|hand-?offs?|coordinat\w*|standup|discuss\w*)\b/i],
  ["planning", /\b(plan(s|ning)?|next task|new task|task list|assign(ed)?|spec|done|finished|completed?)\b/i],
  ["research", /\b(research\w*|investigat\w*|analy[sz]\w*|explor\w*)\b/i],
  ["design", /\b(design\w*|ui|css|sprites?|animat\w*|(re)?styl(e|es|ed|ing))\b/i],
  ["building", /\b(implement\w*|add(s|ed|ing)?|build(s|ing)?|feature|visual pass|refactor\w*|improv\w*|pushed|branch(es)?)\b/i],
];

// Texts in order of trust: latest message subject, then its excerpt, then the agent's registered task.
export function activity(...texts: string[]): Activity {
  for (const text of texts) for (const [a, re] of RULES) if (re.test(text)) return a;
  return "building";
}
