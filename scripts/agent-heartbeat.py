#!/usr/bin/python3 -I
# Claude Code hook: keeps a working session's agent "active" on the board. Agent Mail only sees an agent when it calls a tool,
# and sessions register once and then just code, so without this they look idle after 15 minutes.
# Installed as ~/.claude/hooks/agent-heartbeat.py, on PostToolUse and UserPromptSubmit. It runs on every tool call, so it must stay quick and never fail the session.
import json
import os
import re
import sys
import time

STATE = os.path.expanduser("~/.agenthq/heartbeat")
EVERY_S = 60
KEEP_S = 7 * 24 * 60 * 60


# The (project, agent) a finished Agent Mail registration names, if this event is one.
def registered(event):
    tool = event.get("tool_name", "")
    if not re.fullmatch(r"mcp__mcp-agent-mail__(macro_start_session|register_agent)", tool):
        return None
    out = event.get("tool_response")
    if isinstance(out, list):
        out = out[0]["text"]
    if isinstance(out, str):
        out = json.loads(out)
    agent = out.get("agent", out)["name"]
    args = event.get("tool_input", {})
    return out.get("project", {}).get("human_key") or args.get("human_key") or args["project_key"], agent


def save(path, state):
    os.makedirs(STATE, mode=0o700, exist_ok=True)
    with open(path + ".tmp", "w") as f:
        json.dump(state, f)
    os.replace(path + ".tmp", path)


def prune(now):
    for name in os.listdir(STATE):
        path = os.path.join(STATE, name)
        if now - os.path.getmtime(path) > KEEP_S:
            os.remove(path)


# A peek at the inbox: Agent Mail counts it as activity, and it leaves every message unread.
def beat(state):
    import urllib.request  # slow to load, and most calls never get here

    with open(os.path.expanduser("~/.claude.json")) as f:
        server = json.load(f)["mcpServers"]["mcp-agent-mail"]
    args = {"project_key": state["project"], "agent_name": state["agent"], "mark_read": False, "limit": 1}
    call = {"jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": {"name": "fetch_inbox", "arguments": args}}
    headers = {**server["headers"], "Content-Type": "application/json", "Accept": "application/json"}
    req = urllib.request.Request(server["url"], json.dumps(call).encode(), headers)
    # No proxy: the token must only ever go to the configured server.
    urllib.request.build_opener(urllib.request.ProxyHandler({})).open(req, timeout=5).read()


def main():
    event = json.load(sys.stdin)
    session = event["session_id"]
    if not re.fullmatch(r"[\w-]+", session):
        return
    path = os.path.join(STATE, session + ".json")
    now = time.time()
    found = registered(event)
    if found:
        save(path, {"project": found[0], "agent": found[1], "last": now})
        prune(now)
        return
    try:
        with open(path) as f:
            state = json.load(f)
    except FileNotFoundError:
        return  # this session never registered, so there is no agent to keep alive
    if now - state["last"] < EVERY_S:
        return
    save(path, {**state, "last": now})
    # In a detached child, so a slow tunnel can't hold up the session. Claude Code waits for stdout to close, so the child lets go of it.
    if os.fork():
        return
    os.setsid()
    devnull = os.open(os.devnull, os.O_RDWR)
    for fd in (0, 1, 2):
        os.dup2(devnull, fd)
    try:
        beat(state)
    finally:
        os._exit(0)


try:
    main()
except Exception:
    pass  # a missed heartbeat only makes an agent look idle; a failed hook would bother the session
