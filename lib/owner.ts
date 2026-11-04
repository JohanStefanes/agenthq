export type Owner = string; // a teammate's name, or "?" when unknown

// Whose HQ this is: the one player who signs in with HQ_PASSWORD. Everyone else needs an invite.
export const OWNER = "Johan";
export const isOwner = (name: string) => name.toLowerCase() === OWNER.toLowerCase();

// An owner tag in the task ("(Lena)", or "Dion's"/"Johan's") wins; a bare mention like "Johan coordination" does not.
// Otherwise the tool decides: Dion runs Codex, Johan runs Claude Code.
const OWNER_TAG = /\((\p{Lu}\p{Ll}+)\)/u;
// Whether a name works as an owner tag. Only those can be invited, or their agents couldn't show as theirs.
export const taggable = (name: string) => `(${name})`.match(OWNER_TAG)?.[0] === `(${name})`;

export function owner(agent: { program: string; task_description: string }): Owner {
  const tag = agent.task_description.match(OWNER_TAG);
  if (tag) return tag[1];
  if (/\bdion'?s\b/i.test(agent.task_description)) return "Dion";
  if (/\bjohan'?s\b/i.test(agent.task_description)) return "Johan";
  if (/^codex/i.test(agent.program)) return "Dion"; // also "codex-cli" and "codex-cli via Smithers"
  if (/^claude/i.test(agent.program)) return "Johan";
  return "?";
}
