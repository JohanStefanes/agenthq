export type Owner = string; // a teammate's name, or "?" when unknown

// Whose HQ this is: the one player who signs in with HQ_PASSWORD. Everyone else needs an invite.
export const OWNER = "Johan";
export const isOwner = (name: string) => name.toLowerCase() === OWNER.toLowerCase();

// An owner tag in the task ("(Lena)", or "Dion's"/"Johan's") wins; a bare mention like "Johan coordination" does not.
// Otherwise the tool decides: Dion runs Codex, Johan runs Claude Code.
export function owner(agent: { program: string; task_description: string }): Owner {
  const tag = agent.task_description.match(/\(([A-ZÄÖÜ][a-zäöüé]+)\)/);
  if (tag) return tag[1];
  if (/\bdion'?s\b/i.test(agent.task_description)) return "Dion";
  if (/\bjohan'?s\b/i.test(agent.task_description)) return "Johan";
  if (/^codex/i.test(agent.program)) return "Dion"; // also "codex-cli" and "codex-cli via Smithers"
  if (/^claude/i.test(agent.program)) return "Johan";
  return "?";
}
