import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

const SCRIPT = join(import.meta.dirname, "../scripts/add-garden.command");
const macOnly = { skip: process.platform !== "darwin" }; // it needs plutil and zsh

// A fake home, with curl and vercel replaced by stubs that log how they were called.
function setup(reply: string, vercelFailsOn = "nothing") {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "garden-")));
  after(() => rmSync(home, { recursive: true, force: true }));
  const bin = join(home, "bin");
  mkdirSync(bin);
  writeFileSync(join(home, ".claude.json"), JSON.stringify({ mcpServers: { "mcp-agent-mail": { url: "http://mail/mcp/", headers: { Authorization: "Bearer t0ken" } } } }));
  const stub = (name: string, body: string) => {
    writeFileSync(join(bin, name), `#!/bin/zsh\n${body}\n`);
    chmodSync(join(bin, name), 0o755);
  };
  // -K is the fifth argument: the config holding the token.
  stub("curl", `print -r -- "$*" >> ${home}/curl.log\n[[ $(cat "$5") == *"Bearer t0ken"* ]] && print auth-sent >> ${home}/curl.log\nprint -r -- '${reply}'`);
  stub("vercel", `print -r -- "$* | $([[ $1 == env && $2 == add ]] && cat)" >> ${home}/vercel.log\n[[ $1 == ${vercelFailsOn} ]] && exit 1\nexit 0`);
  const run = (folder: string) =>
    spawnSync(SCRIPT, [folder], { encoding: "utf8", timeout: 20_000, env: { ...process.env, HOME: home, PATH: `${bin}:${process.env.PATH}` } });
  return { home, run };
}
const ok = (slug: string) => JSON.stringify({ result: { content: [{ text: JSON.stringify({ slug }) }] } });
function repo(home: string, remote?: string) {
  const dir = join(home, 'my "repo"');
  mkdirSync(join(dir, "sub"), { recursive: true });
  spawnSync("git", ["init", "-q", dir]);
  if (remote) spawnSync("git", ["-C", dir, "remote", "add", "origin", remote]);
  return dir;
}
const read = (path: string) => {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return "";
  }
};

test("adds the repo root and links its PRs once", macOnly, () => {
  const { home, run } = setup(ok("my-repo"));
  const dir = repo(home, "git@github.com:me/my-repo.git");
  const out = run(join(dir, "sub")); // a subfolder still means the whole repo
  assert.equal(out.status, 0, out.stdout + out.stderr);
  assert.ok(read(`${home}/curl.log`).includes(`"human_key":"${dir.replace(/"/g, '\\"')}"`));
  assert.ok(read(`${home}/curl.log`).includes("auth-sent"));
  assert.ok(!read(`${home}/curl.log`).includes("t0ken")); // the token stays out of the arguments
  assert.match(read(`${home}/vercel.log`), /redeploy .* --target production/);
  assert.ok(read(`${home}/vercel.log`).includes("env add GARDEN_REPOS production | my-repo=me/my-repo"));
  assert.equal(read(`${home}/.agenthq/garden-repos`), "my-repo=me/my-repo\n");
  const deploys = read(`${home}/vercel.log`);
  assert.equal(run(dir).status, 0);
  assert.equal(read(`${home}/vercel.log`), deploys); // nothing new, no redeploy
});

test("keeps other gardens' links", macOnly, () => {
  const { home, run } = setup(ok("b"));
  mkdirSync(`${home}/.agenthq`);
  writeFileSync(`${home}/.agenthq/garden-repos`, "a=me/a\nb=me/old\n");
  assert.equal(run(repo(home, "https://github.com/me/b")).status, 0);
  assert.equal(read(`${home}/.agenthq/garden-repos`), "a=me/a\nb=me/b\n");
  assert.ok(read(`${home}/vercel.log`).includes("| a=me/a,b=me/b"));
});

test("no GitHub remote: a garden without PRs and no deploy", macOnly, () => {
  const { home, run } = setup(ok("x"));
  assert.equal(run(repo(home, "https://gitlab.com/me/x.git")).status, 0);
  assert.equal(read(`${home}/vercel.log`), "");
});

test("only real GitHub remotes count", macOnly, () => {
  for (const remote of ["https://notgithub.com/me/x", "https://evil.com/github.com/me/x"]) {
    const { home, run } = setup(ok("x"));
    assert.equal(run(repo(home, remote)).status, 0);
    assert.equal(read(`${home}/vercel.log`), "", remote);
  }
  for (const remote of ["https://github.com/me/x/", "ssh://git@github.com/me/x.git", "https://token@github.com/me/x"]) {
    const { home, run } = setup(ok("x"));
    assert.equal(run(repo(home, remote)).status, 0);
    assert.ok(read(`${home}/vercel.log`).includes("| x=me/x"), remote);
  }
});

test("failures say so and record nothing", macOnly, () => {
  const refused = setup(`{"error":{"message":"nope"}}`);
  const out = refused.run(repo(refused.home, "https://github.com/me/x"));
  assert.equal(out.status, 1);
  assert.match(out.stdout, /refused/);
  assert.equal(read(`${refused.home}/vercel.log`), "");

  const odd = setup(ok("../x"));
  assert.equal(odd.run(repo(odd.home, "https://github.com/me/x")).status, 1);
  assert.equal(read(`${odd.home}/vercel.log`), "");

  const down = setup(ok("x"), "redeploy");
  assert.equal(down.run(repo(down.home, "https://github.com/me/x")).status, 1);
  assert.equal(read(`${down.home}/.agenthq/garden-repos`), ""); // so the next run tries again

  assert.equal(refused.run("/does/not/exist").status, 1);
});
