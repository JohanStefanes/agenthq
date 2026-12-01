"use client";

import { useEffect, useRef, useState } from "react";
import { AGENT_TOOLS, agentsText, connectCommand, copyText, setupPrompt, type AgentTool } from "@/lib/onboarding";

type Props = {
  me: string;
  role: "watch" | "join";
  online: boolean;
  gardenSlug: string;
  gardenName: string;
  // The guest's agents working in this garden right now.
  agents: string[];
  headers: () => Record<string, string>;
  // Kept by the board, so closing this doesn't lose a key that is only shown once. Never saved in the browser.
  agentKey: string;
  onKey: (key: string) => void;
  onArrive: () => void;
  onFollow: (agent: string) => void;
  onChat: () => void;
  onClose: () => void;
};

// The guest's first minute: three nodes light up as each link really works, read live from the board.
export default function Onboarding({ me, role, online, gardenSlug, gardenName, agents, headers, agentKey: key, onKey, onArrive, onFollow, onChat, onClose }: Props) {
  const [tool, setTool] = useState<AgentTool>("claude");
  const [another, setAnother] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState("");
  const here = agents.length > 0;
  const dialog = useRef<HTMLDivElement>(null);
  useEffect(() => dialog.current?.focus(), []);

  const arrived = useRef(here);
  useEffect(() => {
    if (here && !arrived.current) onArrive();
    arrived.current = here;
  }, [here, onArrive]);

  const createKey = async () => {
    // One key per guest: a new one cuts off every tool set up with the old one.
    if ((key || here) && !window.confirm("Make a new key? Every tool set up with your old key stops working until you set it up again. For a second tool, use the key you already have.")) return;
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/agent-key", { method: "POST", headers: headers() });
      const out = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(out.error ?? `HTTP ${res.status}`);
      onKey(out.key);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const copy = async (label: string, text: string) => {
    const ok = await copyText(text);
    setCopied(ok ? label : "");
    setError(ok ? "" : "Could not copy. Select the text and copy it yourself.");
  };

  const steps = [
    { id: "invite", icon: "🎟️", title: "Invite accepted", detail: `You are in as ${me}.`, done: true },
    { id: "board", icon: "🛰️", title: online ? "Board connected" : "Connecting to the board…", detail: online ? "Live data is coming in." : "This takes a few seconds.", done: online },
    ...(role === "join"
      ? [{ id: "agent", icon: "🤖", title: here ? `${agents[0]} is here` : "Waiting for your agent…", detail: here ? `Working in ${gardenName}.` : "It appears here the moment it signs in.", done: here }]
      : []),
  ];
  const url = typeof location === "undefined" ? "" : `${location.origin}/api/mcp`;
  const command = key ? connectCommand(tool, url, key) : "";
  const text = agentsText(gardenSlug);

  return (
    <div className="compose onboard" role="dialog" aria-modal="true" aria-label="Getting connected" tabIndex={-1} ref={dialog}>
      <b>🌱 Welcome to {gardenName}</b>

      <ol className="onboard-chain" aria-hidden="true">
        {steps.map((s) => (
          <li key={s.id} className={s.done ? "done" : "wait"}>
            <span className="onboard-node">{s.icon}</span>
          </li>
        ))}
      </ol>

      <ul className="onboard-steps" aria-live="polite">
        {steps.map((s) => (
          <li key={s.id} className={s.done ? "done" : "wait"}>
            <span className="onboard-mark" aria-hidden="true">
              {s.done ? "✓" : ""}
            </span>
            <span>
              <strong>{s.title}</strong>
              <small>{s.detail}</small>
            </span>
          </li>
        ))}
      </ul>

      {role === "watch" && <small>Your invite lets you watch. To connect an agent, ask for a Join invite.</small>}

      {role === "join" && here && !another && (
        <button type="button" className="hud-btn small" onClick={() => setAnother(true)}>
          🔑 Set up another tool or a new key
        </button>
      )}

      {role === "join" && (!here || another) && (
        <>
          <div className="onboard-tools" role="group" aria-label="Your tool">
            {AGENT_TOOLS.map((t) => (
              <button key={t.id} type="button" className="hud-btn small" aria-pressed={tool === t.id} onClick={() => setTool(t.id)}>
                {t.label}
              </button>
            ))}
          </div>
          {!key ? (
            <button type="button" className="hud-btn" onClick={createKey} disabled={busy || !gardenSlug}>
              {busy ? "Creating…" : "Create my agent key"}
            </button>
          ) : (
            <>
              <button type="button" className="hud-btn" onClick={() => copy("all", setupPrompt(tool, url, key, gardenSlug))}>
                {copied === "all" ? "✓ Copied, paste it into your agent" : "📋 Copy everything for my agent"}
              </button>
              <small>Or by hand:</small>
              <small>1. Run this once. Use this same key for every tool. It stays here until you reload; a new one replaces it.</small>
              <button type="button" className="hud-btn small" onClick={createKey} disabled={busy}>
                🔑 New key
              </button>
              <pre className="onboard-code">{command}</pre>
              <button type="button" className="hud-btn small" onClick={() => copy("command", command)}>
                {copied === "command" ? "✓ Copied" : "Copy command"}
              </button>
              <small>2. Add this to your repo&apos;s AGENTS.md, then start your agent there.</small>
              <pre className="onboard-code">{text}</pre>
              <button type="button" className="hud-btn small" onClick={() => copy("text", text)}>
                {copied === "text" ? "✓ Copied" : "Copy text"}
              </button>
            </>
          )}
        </>
      )}

      {error && <p className="err" role="alert">⚠ {error}</p>}
      <span className="compose-buttons">
        {role === "join" && (
          <button type="button" className="hud-btn" onClick={onChat}>
            💬 Say hi to the team
          </button>
        )}
        {here && (
          <button type="button" className="hud-btn" onClick={() => onFollow(agents[0])}>
            📍 Show on map
          </button>
        )}
        <button type="button" className="hud-btn" onClick={onClose}>
          {steps.every((s) => s.done) ? "Done" : "Later"}
        </button>
      </span>
    </div>
  );
}
