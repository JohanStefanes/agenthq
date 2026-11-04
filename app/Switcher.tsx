"use client";

import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { movedOrder, type Garden, type Pulse } from "@/lib/gardens";

type Change = { slug: string; name: string } | { slug: string; hidden: boolean } | { order: string[] };
type Props = {
  gardens: Garden[];
  here: string | undefined;
  pulses: Record<string, Pulse>;
  // Only the owner can add and arrange gardens.
  owner: boolean;
  ago: (ts: string) => string;
  arrange: (change: Change) => Promise<void>;
  onAdd: () => void;
  onClose: () => void;
};

// A fresh page per garden, so no agent "walks" from one garden's map to the other's.
const hrefOf = (g: Garden) => (g.home ? "/" : `/?garden=${encodeURIComponent(g.slug)}`);

function status(pulse: Pulse | undefined, ago: Props["ago"]) {
  if (!pulse) return "no status";
  const parts = [];
  if (pulse.asks) parts.push(`⚠ ${pulse.asks} need${pulse.asks === 1 ? "s" : ""} you`);
  if (pulse.active) parts.push(`● ${pulse.active} working`);
  if (parts.length) return parts.join(" · ");
  return pulse.last ? `quiet · seen ${ago(pulse.last)}` : "no agents yet";
}

export default function Switcher({ gardens, here, pulses, owner, ago, arrange, onAdd, onClose }: Props) {
  const [query, setQuery] = useState("");
  const [managing, setManaging] = useState(false);
  const [renaming, setRenaming] = useState<{ slug: string; name: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const panel = useRef<HTMLDivElement>(null);

  // Read while rendering, so the dev double run of the effect below can't mistake the search box for the opener.
  const [opener] = useState(() => document.activeElement as HTMLElement | null);
  const focusSearch = () => panel.current?.querySelector<HTMLElement>(".switcher-search")?.focus();
  // Takes focus for the search box, and hands it back to the opener unless a follow-up dialog already took it.
  useEffect(() => {
    focusSearch();
    return () => {
      if (document.activeElement === document.body) opener?.focus();
    };
  }, [opener]);
  // A row or button that vanished under the keyboard drops focus to the page, where keys would walk the player behind the panel.
  useEffect(() => {
    if (document.activeElement === document.body) focusSearch();
  }, [gardens, renaming]);

  const q = query.trim().toLowerCase();
  const found = q ? gardens.filter((g) => g.name.toLowerCase().includes(q) || g.slug.includes(q)) : gardens.filter((g) => !g.hidden);
  const hidden = q || !managing ? [] : gardens.filter((g) => g.hidden);
  const hiddenCount = gardens.filter((g) => g.hidden).length;
  const movable = gardens.filter((g) => !g.home && !g.hidden);

  const change = async (c: Change) => {
    if (busy) return false; // each change rewrites all the prefs, so one at a time
    setBusy(true);
    setError("");
    try {
      await arrange(c);
      return true;
    } catch (err) {
      setError((err as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  };
  const rename = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (renaming && (await change(renaming))) setRenaming(null);
  };

  // Up and down walk the search box and the projects, so switching works without the mouse.
  const walk = (e: KeyboardEvent) => {
    if ((e.key !== "ArrowDown" && e.key !== "ArrowUp") || (e.target as HTMLElement).closest(".garden-rename")) return;
    const stops = [...(panel.current?.querySelectorAll<HTMLElement>(".switcher-search, .garden-go") ?? [])];
    if (!stops.length) return;
    e.preventDefault();
    const at = stops.indexOf(document.activeElement as HTMLElement);
    stops[(at + (e.key === "ArrowDown" ? 1 : -1) + stops.length) % stops.length].focus();
  };

  const row = (g: Garden) => {
    const pulse = pulses[g.slug];
    const place = movable.indexOf(g);
    return (
      <li key={g.slug} className={`garden-row${pulse?.asks ? " asks" : ""}`}>
        {renaming?.slug === g.slug ? (
          <form className="garden-rename" onSubmit={rename}>
            <input
              autoFocus
              onFocus={(e) => e.target.select()}
              // Esc leaves the rename, not the whole panel: stopping it here keeps it from HQ's window listener.
              onKeyDown={(e) => {
                if (e.key !== "Escape") return;
                e.stopPropagation();
                setRenaming(null);
              }}
              value={renaming.name} onChange={(e) => setRenaming({ ...renaming, name: e.target.value })} maxLength={40} placeholder="Empty: the folder's name" aria-label={`New name for ${g.name}`} />
            <button type="submit" className="hud-btn small" disabled={busy}>Save</button>
            <button type="button" className="hud-btn small" onClick={() => setRenaming(null)}>Cancel</button>
          </form>
        ) : (
          <>
            <a className="garden-go" href={hrefOf(g)} aria-current={g.slug === here ? "page" : undefined}>
              <span className="garden-name">{g.slug === here ? "📍" : "🌱"} {g.name}</span>
              <small className={pulse?.asks ? "garden-status asks" : pulse?.active ? "garden-status on" : "garden-status"}>{g.hidden ? "hidden · " : ""}{status(pulse, ago)}</small>
            </a>
            {managing && (
              <span className="garden-tools">
                {!g.home && !g.hidden && (
                  <>
                    <button type="button" className="hud-btn small" disabled={place === 0} onClick={() => change({ order: movedOrder(gardens, g.slug, -1) })} aria-label={`Move ${g.name} up`} title="Move up">↑</button>
                    <button type="button" className="hud-btn small" disabled={place === movable.length - 1} onClick={() => change({ order: movedOrder(gardens, g.slug, 1) })} aria-label={`Move ${g.name} down`} title="Move down">↓</button>
                  </>
                )}
                <button type="button" className="hud-btn small" onClick={() => setRenaming({ slug: g.slug, name: g.name })} aria-label={`Rename ${g.name}`} title="Rename">✏️</button>
                {!g.home && (
                  <button type="button" className="hud-btn small" onClick={() => change({ slug: g.slug, hidden: !g.hidden })} aria-label={`${g.hidden ? "Show" : "Hide"} ${g.name}`} title={g.hidden ? "Show again" : "Hide from this list"}>
                    {g.hidden ? "👁" : "🙈"}
                  </button>
                )}
              </span>
            )}
          </>
        )}
      </li>
    );
  };

  return (
    <div ref={panel} className="compose switcher" role="dialog" aria-label="Projects" onKeyDown={walk}>
      <span className="switcher-head">
        <b>🌱 Projects</b>
        <button type="button" className="hud-btn small" onClick={onClose} aria-label="Close">✕</button>
      </span>
      <input
        className="switcher-search"
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && q && found[0] && !e.nativeEvent.isComposing) location.assign(hrefOf(found[0]));
        }}
        placeholder="Search…"
        spellCheck={false}
        aria-label="Search projects"
      />
      <ul className="garden-list">
        {found.map(row)}
        {!found.length && <li className="garden-none">No project called that.</li>}
        {hidden.length > 0 && <li className="garden-none">Hidden</li>}
        {hidden.map(row)}
      </ul>
      {error && <p className="err" role="alert">⚠ {error}</p>}
      {owner && (
        <span className="compose-buttons">
          <button type="button" className="hud-btn small" onClick={onAdd}>＋ Add a project</button>
          <button type="button" className="hud-btn small" aria-pressed={managing} onClick={() => { setManaging(!managing); setRenaming(null); }}>
            {managing ? "Done" : hiddenCount ? `Manage (${hiddenCount} hidden)` : "Manage"}
          </button>
        </span>
      )}
    </div>
  );
}
