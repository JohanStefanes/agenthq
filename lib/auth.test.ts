import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { agentOf, askerOf, forgetGuest, ipOf, kickKey, lockoutKey, MAX_FAILS, MAX_GUEST_WRITES, memberOf, readerOf, refuse, throttled } from "./auth.ts";
import { addAgent, countAgents, createAgentKey, createInvite, listInvites, ownsAgent, revokeInvite, toInvite, type Invite, type Role } from "./invites.ts";

const SECRET = "right-password";
let nextIp = 0;
// Every test gets its own address, so the all-clear of one cannot leak into the next.
const request = () => new Request("http://hq.test", { headers: { "x-forwarded-for": `10.0.0.${++nextIp}, 1.1.1.1` } });

// Just enough Redis for refuse.
function fakeRedis() {
  const store = new Map<string, number>();
  const hash = new Map<string, string>();
  const sets = new Set<string>();
  const calls: (string | number)[][] = [];
  const run = async (commands: (string | number)[][]) => {
    calls.push(...commands);
    return commands.map(([cmd, key, field, value]) => {
      if (cmd === "GET") return store.get(String(key)) ?? null;
      if (cmd === "INCR") {
        store.set(String(key), (store.get(String(key)) ?? 0) + 1);
        return store.get(String(key));
      }
      const h = `${key}|${field}`;
      if (cmd === "HSET") hash.set(h, String(value));
      if (cmd === "HGET") return hash.get(h) ?? null;
      if (cmd === "HDEL") hash.delete(h);
      if (cmd === "HGETALL") return [...hash].filter(([k]) => k.startsWith(`${key}|`)).flatMap(([k, v]) => [k.slice(String(key).length + 1), v]);
      if (cmd === "SADD") sets.add(`${key}|${field}`);
      if (cmd === "SISMEMBER") return sets.has(`${key}|${field}`) ? 1 : 0;
      if (cmd === "SCARD") return [...sets].filter((s) => s.startsWith(`${key}|`)).length;
      if (cmd === "DEL") for (const s of sets) if (s.startsWith(`${key}|`)) sets.delete(s);
      return 1;
    });
  };
  return { run, calls };
}

beforeEach(() => {
  process.env.HQ_PASSWORD = SECRET;
  for (const name of ["Lena", "Mara", "Zoë", "Johan"]) forgetGuest(name);
});

test("ipOf takes the client's address", () => {
  assert.equal(ipOf(new Request("http://hq.test", { headers: { "x-forwarded-for": "1.2.3.4, 5.6.7.8" } })), "1.2.3.4");
  assert.equal(ipOf(new Request("http://hq.test")), "local");
});

test("all of an IPv6 /64 shares one lockout", () => {
  assert.equal(lockoutKey("2001:db8:1:2:aaaa::1"), lockoutKey("2001:db8:1:2:bbbb::2"));
  assert.notEqual(lockoutKey("2001:db8:1:2::1"), lockoutKey("2001:db8:1:3::1"));
  assert.notEqual(lockoutKey("1.2.3.4"), lockoutKey("1.2.3.5"));
});

test("the right password passes", async () => {
  assert.equal(await refuse(request(), SECRET, fakeRedis().run), null);
});

test("a wrong password is refused and counted, with the counter set to expire", async () => {
  const { run, calls } = fakeRedis();
  assert.equal((await refuse(request(), "nope", run))?.status, 401);
  assert.equal(calls[0][0], "INCR");
  assert.deepEqual(calls[1].slice(0, 1).concat(calls[1].slice(3)), ["EXPIRE", "NX"]);
});

test("no password is refused without counting as a guess", async () => {
  const { run, calls } = fakeRedis();
  for (const password of ["", null, undefined, 42]) assert.equal((await refuse(request(), password, run))?.status, 401);
  assert.equal(calls.length, 0);
});

test("too many wrong passwords lock the address, even for the right one", async () => {
  const { run } = fakeRedis();
  const req = request();
  for (let i = 1; i < MAX_FAILS; i++) assert.equal((await refuse(req, "nope", run))?.status, 401);
  assert.equal((await refuse(req, "nope", run))?.status, 429);
  assert.equal((await refuse(req, SECRET, run))?.status, 429);
  assert.equal(await refuse(request(), SECRET, run), null, "other addresses stay open");
});

test("a right password skips Redis for a while", async () => {
  const { run, calls } = fakeRedis();
  const req = request();
  await refuse(req, SECRET, run);
  await refuse(req, SECRET, run);
  assert.equal(calls.length, 1);
});

test("without Redis nothing opens", async () => {
  const down = async () => {
    throw new Error("Redis: down");
  };
  assert.equal((await refuse(request(), SECRET, down))?.status, 503);
  assert.equal((await refuse(request(), "nope", down))?.status, 503);
});

test("no password is right when HQ_PASSWORD is not set", async () => {
  delete process.env.HQ_PASSWORD;
  assert.equal((await refuse(request(), SECRET, fakeRedis().run))?.status, 401);
});

const reading = (headers: Record<string, string>) => new Request("http://hq.test", { headers: { "x-forwarded-for": `10.0.1.${++nextIp}`, ...headers } });

test("reading without a password or invite is refused and doesn't count as a guess", async () => {
  const { run, calls } = fakeRedis();
  const out = await readerOf(reading({}), run);
  assert.equal((out as Response).status, 401);
  assert.equal(calls.length, 0);
});

test("the password reads everything, a wrong one is refused", async () => {
  const { run } = fakeRedis();
  assert.equal(await readerOf(reading({ "x-hq-password": SECRET }), run), "full");
  assert.equal(((await readerOf(reading({ "x-hq-password": "nope" }), run)) as Response).status, 401);
});

const invited = async (run: ReturnType<typeof fakeRedis>["run"], name: string, role: Role = "watch", gardens = ["home"]) => {
  const token = await createInvite({ name, role, gardens }, 1, run);
  return { "x-hq-name": encodeURIComponent(name), "x-hq-invite": token };
};

test("an invite reads as that guest, for the name it was made for only", async () => {
  const { run } = fakeRedis();
  const headers = await invited(run, "Zoë", "join", ["a", "b"]);
  assert.deepEqual(await readerOf(reading(headers), run), { name: "Zoë", role: "join", gardens: ["a", "b"], at: 1 });
  assert.equal(((await readerOf(reading({ ...headers, "x-hq-name": "Lena" }), run)) as Response).status, 401);
  assert.equal(((await readerOf(reading({ ...headers, "x-hq-name": "%E0%A4%A" }), run)) as Response).status, 401);
  assert.equal(((await readerOf(reading({ ...headers, "x-hq-invite": "wrong" }), run)) as Response).status, 401);
});

test("an invite never reads as the owner", async () => {
  const { run } = fakeRedis();
  const out = await readerOf(reading(await invited(run, "Johan")), run);
  assert.equal((out as Response).status, 401);
  assert.equal(toInvite({ name: "johan", role: "join", gardens: ["home"] }, ["home"]), "Say who to invite.");
});

test("a revoked invite stops reading, and inviting again voids the old link", async () => {
  const { run } = fakeRedis();
  const old = await invited(run, "Lena");
  const fresh = await invited(run, "Lena");
  assert.equal(((await readerOf(reading(old), run)) as Response).status, 401);
  assert.equal(((await readerOf(reading(fresh), run)) as Invite).name, "Lena");
  await revokeInvite("lena", run);
  forgetGuest("lena");
  assert.equal(((await readerOf(reading(fresh), run)) as Response).status, 401);
  assert.deepEqual(await listInvites(run), []);
});

test("the invite list holds no tokens or hashes", async () => {
  const { run } = fakeRedis();
  await invited(run, "Lena");
  assert.deepEqual(await listInvites(run), [{ name: "Lena", role: "watch", gardens: ["home"], at: 1, agent: false }]);
});

test("a kicked guest's invite stops reading, and a Redis failure doesn't let it through", async () => {
  const { run } = fakeRedis();
  const headers = await invited(run, "Lena");
  await run([["INCR", kickKey("lena")]]);
  forgetGuest("lena");
  assert.equal(((await readerOf(reading(headers), run)) as Response).status, 401);
  const down = async () => {
    throw new Error("down");
  };
  forgetGuest("lena");
  assert.equal(((await readerOf(reading(headers), down)) as Response).status, 503);
});

test("only joining guests and the password holder take part", async () => {
  const { run } = fakeRedis();
  assert.equal(((await memberOf(reading(await invited(run, "Lena", "watch")), "", run)) as Response).status, 403);
  assert.equal(((await memberOf(reading(await invited(run, "Mara", "join")), "", run)) as Invite).name, "Mara");
  assert.equal(await memberOf(reading({}), SECRET, run), "full");
  assert.equal(((await memberOf(reading({}), "", run)) as Response).status, 401);
  assert.equal(((await askerOf(reading({}), "nope", run)) as Response).status, 401);
});

test("a guest's invite is read from Redis once, until it is forgotten", async () => {
  const { run, calls } = fakeRedis();
  const headers = await invited(run, "Lena");
  const hgets = () => calls.filter(([cmd, key]) => cmd === "HGET" && key === "invites").length;
  await readerOf(reading(headers), run);
  await readerOf(reading(headers), run);
  assert.equal(hgets(), 1);
  // Still checks the token every time, not just the name.
  assert.equal(((await readerOf(reading({ ...headers, "x-hq-invite": "wrong" }), run)) as Response).status, 401);
  forgetGuest("Lena");
  await readerOf(reading(headers), run);
  assert.equal(hgets(), 2);
});

test("a read under way can't undo a revoke", async () => {
  const { run, calls } = fakeRedis();
  const headers = await invited(run, "Lena");
  await readerOf(reading(headers), async (commands) => {
    forgetGuest("Lena"); // the owner revokes while this read waits for Redis
    return run(commands);
  });
  await readerOf(reading(headers), run);
  assert.equal(calls.filter(([cmd, key]) => cmd === "HGET" && key === "invites").length, 2);
});

test("a name without an invite is not remembered", async () => {
  const { run, calls } = fakeRedis();
  const headers = { "x-hq-name": "Mara", "x-hq-invite": "wrong" };
  await readerOf(reading(headers), run);
  await readerOf(reading(headers), run);
  assert.equal(calls.filter(([cmd, key]) => cmd === "HGET" && key === "invites").length, 2);
});

test("guests are limited per name and kind, the owner is not, and a Redis failure refuses", async () => {
  const { run } = fakeRedis();
  const lena = { name: "Lena", role: "join", gardens: ["home"], at: 1 } as Invite;
  for (let i = 0; i < MAX_GUEST_WRITES; i++) assert.equal(await throttled(lena, "send", run), null);
  assert.equal((await throttled(lena, "send", run))?.status, 429);
  assert.equal(await throttled(lena, "talk", run), null);
  assert.equal(await throttled({ ...lena, name: "Mara" }, "send", run), null);
  assert.equal(await throttled("full", "send", run), null);
  const down = async () => {
    throw new Error("down");
  };
  assert.equal((await throttled(lena, "send", down))?.status, 503);
});

const withKey = (key: string) => new Request("http://hq.test", { headers: { authorization: `Bearer ${key}` } });

test("an agent key works for a joining guest until it is replaced or revoked", async () => {
  const { run } = fakeRedis();
  await invited(run, "Zoë", "join");
  const key = (await createAgentKey("Zoë", run))!;
  forgetGuest("Zoë");
  assert.equal(((await agentOf(withKey(key), run)) as Invite).name, "Zoë");
  assert.equal(((await agentOf(withKey(key.slice(0, -1) + "x"), run)) as Response).status, 401);
  assert.equal(((await agentOf(withKey(key.replace("Zo", "Lena")), run)) as Response).status, 401);

  const newer = (await createAgentKey("Zoë", run))!;
  forgetGuest("Zoë");
  assert.equal(((await agentOf(withKey(key), run)) as Response).status, 401);
  assert.equal(((await agentOf(withKey(newer), run)) as Invite).name, "Zoë");

  await revokeInvite("Zoë", run);
  forgetGuest("Zoë");
  assert.equal(((await agentOf(withKey(newer), run)) as Response).status, 401);
  assert.equal(await createAgentKey("Zoë", run), null);
});

test("an agent key is not an invite and an invite token is not an agent key", async () => {
  const { run } = fakeRedis();
  const headers = await invited(run, "Lena", "join");
  const key = (await createAgentKey("Lena", run))!;
  forgetGuest("Lena");
  assert.equal(((await readerOf(reading({ ...headers, "x-hq-invite": key.split(".")[1] }), run)) as Response).status, 401);
  assert.equal(((await agentOf(withKey(`Lena.${headers["x-hq-invite"]}`), run)) as Response).status, 401);
});

test("a watching guest's agent key stops working, and re-inviting voids it", async () => {
  const { run } = fakeRedis();
  await invited(run, "Lena", "join");
  const key = (await createAgentKey("Lena", run))!;
  await invited(run, "Lena", "join");
  forgetGuest("Lena");
  assert.equal(((await agentOf(withKey(key), run)) as Response).status, 401);
  await invited(run, "Mara", "watch");
  const watching = (await createAgentKey("Mara", run))!;
  forgetGuest("Mara");
  assert.equal(((await agentOf(withKey(watching), run)) as Response).status, 401);
});

test("the owner has no agent key, broken headers are refused, and a kicked guest's key stops", async () => {
  const { run } = fakeRedis();
  for (const bad of ["", "nodot", ".x", "%E0%A4%A.x", "Johan.x"]) assert.equal(((await agentOf(withKey(bad), run)) as Response).status, 401);
  await invited(run, "Lena", "join");
  const key = (await createAgentKey("Lena", run))!;
  await run([["INCR", kickKey("Lena")]]);
  forgetGuest("Lena");
  assert.equal(((await agentOf(withKey(key), run)) as Response).status, 401);
});

test("the list says who has an agent key, and a stale key doesn't count", async () => {
  const { run } = fakeRedis();
  await invited(run, "Lena", "join");
  await createAgentKey("Lena", run);
  assert.equal((await listInvites(run))[0].agent, true);
  await invited(run, "Lena", "join");
  assert.equal((await listInvites(run))[0].agent, false);
});

test("a key written just after a revoke or re-invite can't bring anything back", async () => {
  const { run } = fakeRedis();
  await invited(run, "Lena", "join");
  // The owner re-invites while a new key is on its way: the key was made for the old invite.
  const racing = async (commands: (string | number)[][]) => {
    if (commands[0][0] === "HSET") await invited(run, "Lena", "join");
    return run(commands);
  };
  const key = (await createAgentKey("Lena", racing))!;
  forgetGuest("Lena");
  assert.equal(((await agentOf(withKey(key), run)) as Response).status, 401);
  assert.equal((await listInvites(run))[0].name, "Lena");
});

test("a guest owns only the agents their key made, per garden, until re-invited or revoked", async () => {
  const { run } = fakeRedis();
  await addAgent("Lena", "a", "RedFox", run);
  assert.equal(await ownsAgent("lena", "a", "RedFox", run), true);
  assert.equal(await ownsAgent("Lena", "b", "RedFox", run), false);
  assert.equal(await ownsAgent("Lena", "a", "BlueLake", run), false);
  assert.equal(await ownsAgent("Mara", "a", "RedFox", run), false);
  assert.equal(await countAgents("Lena", run), 1);
  await invited(run, "Lena", "join");
  assert.equal(await ownsAgent("Lena", "a", "RedFox", run), false);
  await addAgent("Lena", "a", "RedFox", run);
  await revokeInvite("Lena", run);
  assert.equal(await ownsAgent("Lena", "a", "RedFox", run), false);
});

test("toInvite", () => {
  const known = ["home", "a", "b"];
  assert.deepEqual(toInvite({ name: " Lena ", role: "join", gardens: ["b", "home"] }, known), { name: "Lena", role: "join", gardens: ["home", "b"] }); // home first, where a guest lands
  assert.equal(toInvite({ name: "", role: "join", gardens: ["a"] }, known), "Say who to invite.");
  assert.equal(toInvite({ name: "watch", role: "join", gardens: ["a"] }, known), "Say who to invite.");
  assert.equal(toInvite({ name: "Anna Maria", role: "join", gardens: ["a"] }, known), "Use one capitalized word as the name.");
  assert.equal(toInvite({ name: "lena", role: "join", gardens: ["a"] }, known), "Use one capitalized word as the name.");
  assert.deepEqual(toInvite({ name: "François", role: "join", gardens: ["a"] }, known), { name: "François", role: "join", gardens: ["a"] });
  assert.equal(toInvite({ name: "Lena", role: "admin", gardens: ["a"] }, known), "Pick watch or join.");
  assert.equal(toInvite({ name: "Lena", role: "join", gardens: [] }, known), "Pick at least one garden.");
  assert.equal(toInvite({ name: "Lena", role: "join", gardens: ["secret"] }, known), "No such garden.");
});
