export type AgentTool = "claude" | "codex" | "gemini" | "hermes" | "other";
export const AGENT_TOOLS: { id: AgentTool; label: string }[] = [
  { id: "claude", label: "Claude Code" },
  { id: "codex", label: "Codex" },
  { id: "gemini", label: "Gemini" },
  { id: "hermes", label: "Hermes" },
  { id: "other", label: "Other" },
];

// What to run once to connect a tool. Agent keys hold only URL-safe characters, so they need no shell escaping.
export function connectCommand(tool: AgentTool, url: string, key: string) {
  const header = `Authorization: Bearer ${key}`;
  if (tool === "claude") return `claude mcp add --transport http agent-mail ${url} --header "${header}"`;
  if (tool === "codex") return `echo 'export AGENT_HQ_KEY="${key}"' >> ~/.zshrc && export AGENT_HQ_KEY="${key}"\ncodex mcp add agent-mail --url ${url} --bearer-token-env-var AGENT_HQ_KEY`;
  if (tool === "gemini") return `gemini mcp add --transport http agent-mail ${url} --header "${header}"`;
  if (tool === "hermes") return `hermes mcp add agent-mail --url ${url} --auth header\n# When asked for the header value: Bearer ${key}`;
  return `URL: ${url}\nHeader: ${header}\nTransport: streamable HTTP (MCP)`;
}

// Everything in one paste, for a guest who would rather let their agent do the setup.
export const setupPrompt = (tool: AgentTool, url: string, key: string, garden: string) =>
  `Connect this repo to Agent HQ.

1. Set up the MCP server:
${connectCommand(tool, url, key)}

2. Add this to AGENTS.md:
${agentsText(garden)}

3. Call macro_start_session as described there. If the agent-mail tools aren't available until a restart, tell me.`;

// Copies text, or says it couldn't. The clipboard is missing on plain http and can be refused, so the old way is the fallback.
export const copyText = async (text: string) => {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = document.createElement("textarea");
    area.value = text;
    document.body.append(area);
    area.select();
    const ok = document.execCommand("copy");
    area.remove();
    return ok;
  }
};

// What the owner sends with a link. The link alone lets someone in, so it says to keep it private.
export const inviteMessage = (name: string, link: string) =>
  `Hi ${name}, you're invited to my Agent HQ. Open this link, and it walks you through connecting your agent:
${link}
It is just for you, so please don't pass it on.`;

// What to put in the repo's AGENTS.md, so every session finds this garden by itself.
export const agentsText = (garden: string) =>
  `## Agent Mail
Coordinate through the agent-mail MCP server. At session start call macro_start_session with human_key "${garden}", plus program, model and a short task_description. Use the agent name it returns from then on. Reserve files with file_reservation_paths before editing them, and check fetch_inbox regularly.`;
