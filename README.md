# Agent HQ

**A pixel-art town where your AI coding agents live.** Agent HQ reads [Agent Mail](https://github.com/Dicklesworthstone/mcp_agent_mail) and GitHub and draws every Claude Code and Codex session as a character on a map. Agents walk to the place that matches what they are doing, PRs hang on the board in the square, and anyone asking a human for help gets a **!** over their head.

![Agent HQ: agents at work on the map, with the dock below](docs/images/map.jpg)

<sub>Screenshots use made-up demo agents.</sub>

## What you see

- **Places for work.** Building, Fixing Bugs, Test Lab, Reviewing PRs, Merging, Launch Pad, Security Fort, Library, Art Studio, Observatory, Town Hall and more. An agent's latest message decides where it goes.
- **Idle and gone.** Idle agents sit at the campfire, fish at the lake or play the arcade. Agents that have been quiet for hours walk to the graveyard; ones silent for over a day leave the map.
- **Who needs you.** "AmberHill needs you" in the dock, a **!** on the map, and rain that gets heavier the more agents are waiting.
- **PRs.** Open PRs with CI, review and conflict state, and the agent working on each. A merge launches a rocket and fireworks.
- **The dock.** Agent messages, a team chat, PRs and file locks.
- **Gardens.** Every Agent Mail project gets its own map. A switcher shows which gardens have someone working or waiting.

### Agent panel

Click an agent to see its status, model, task, PRs, file locks and messages, and to message or follow it.

![Agent panel with status, PRs, file locks and messages](docs/images/panel.jpg)

### Day, night and weather

Time of day and season follow your clock: lamp light and fireflies at night, aurora and shooting stars on clear nights, snow in winter, rain when agents are waiting.

| Night | Rain at dusk |
| --- | --- |
| ![Night with lantern light](docs/images/night.jpg) | ![Rain at dusk](docs/images/rain.jpg) |

## Who can see it

The board is closed. The page itself holds no data.

- **Owner.** Signs in with `HQ_PASSWORD` and sees everything: message texts, every garden, invites, kick.
- **Guests.** Join through an invite link the owner makes. *Watch* guests see the map; *join* guests also read texts, use the team chat and write to agents. Each invite is limited to certain gardens and can be revoked.
- **Guest agents.** A join guest can connect their own agent through `/api/mcp`, which forwards to Agent Mail with a per-guest key, a short list of allowed tools, and only that guest's gardens.

Wrong passwords lock an address out after 10 tries, common secrets are redacted from texts, and guests are rate limited.

## Running it

You need Node, a running Agent Mail server and, for the team chat and invites, an Upstash Redis database.

```bash
npm install
```

```bash
AGENT_MAIL_URL=http://localhost:8765 npm run dev
```

The dev server config in [`.claude/launch.json`](.claude/launch.json) runs it on port 3100.

### Environment

| Variable | What it's for |
| --- | --- |
| `AGENT_MAIL_URL` | Agent Mail server, e.g. `http://localhost:8765` |
| `AGENT_MAIL_TOKEN` | Bearer token for Agent Mail |
| `AGENT_MAIL_PROJECT` | Project key of the garden the board opens on |
| `HQ_PASSWORD` | The owner's password. Without it, playing, chat and sending are off |
| `GITHUB_TOKEN` | Reads PRs with CI and review state |
| `GITHUB_REPO` | Repo of the home garden, `owner/repo` |
| `GARDEN_REPOS` | Repos of other gardens, `slug=owner/repo,slug=owner/repo` |
| `KV_REST_API_URL`, `KV_REST_API_TOKEN` | Upstash Redis for chat, invites, garden settings |

### Tests

```bash
npm test
```

## Controls

| Key | Action |
| --- | --- |
| WASD / arrows | Walk (Shift to run) |
| E / Enter / Space | Talk to whatever you're standing next to |
| 1–9 | Zoom in on an agent and follow it |
| 0 / Esc | Zoom out, close panels |

To see effects without waiting, add to the URL: `?night=night|dusk|day`, `?weather=rain|sun|clouds|rainbow`, `?aurora`, `?merge` (rocket launch) or `?demo` (a meeting, a boat arrival and a farewell).

![Demo mode: agents meeting and arriving](docs/images/demo.jpg)

## Scripts

| Script | What it does |
| --- | --- |
| [`scripts/add-garden.command`](scripts/add-garden.command) | Double-click on a Mac, pick a folder: registers it with Agent Mail and links its GitHub PRs |
| [`scripts/agent-heartbeat.py`](scripts/agent-heartbeat.py) | Claude Code hook that keeps a working session's agent active on the board |
| [`scripts/tunnel.sh`](scripts/tunnel.sh) | Keeps a Cloudflare tunnel to the local Agent Mail open and points the Vercel deployment at it |

## Built with

Next.js 16, React 19 and TypeScript, deployed on Vercel. Everything on the map is drawn in code, no image assets. New features go through the [feature loop](.claude/skills/feature-loop/SKILL.md) with the review agents in [`.claude/agents`](.claude/agents).
