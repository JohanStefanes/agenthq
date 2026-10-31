export type Owner = "Johan" | "Dion" | "?";

// An owner tag in the task ("(Dion)" or "Dion's") wins; a bare mention like "Johan coordination" does not.
// Otherwise the tool decides: Dion runs Codex, Johan runs Claude Code.
export function owner(agent: { program: string; task_description: string }): Owner {
  if (/\(dion\)|\bdion'?s\b/i.test(agent.task_description)) return "Dion";
  if (/\(johan\)|\bjohan'?s\b/i.test(agent.task_description)) return "Johan";
  if (agent.program === "codex") return "Dion";
  if (agent.program === "claude-code") return "Johan";
  return "?";
}
