import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { ipOf, lockoutKey, MAX_FAILS, refuse } from "./auth.ts";

const SECRET = "right-password";
let nextIp = 0;
// Every test gets its own address, so the all-clear of one cannot leak into the next.
const request = () => new Request("http://hq.test", { headers: { "x-forwarded-for": `10.0.0.${++nextIp}, 1.1.1.1` } });

// Just enough Redis for refuse.
function fakeRedis() {
  const store = new Map<string, number>();
  const calls: (string | number)[][] = [];
  const run = async (commands: (string | number)[][]) => {
    calls.push(...commands);
    return commands.map(([cmd, key]) => {
      if (cmd === "GET") return store.get(String(key)) ?? null;
      if (cmd === "INCR") {
        store.set(String(key), (store.get(String(key)) ?? 0) + 1);
        return store.get(String(key));
      }
      return 1;
    });
  };
  return { run, calls };
}

beforeEach(() => {
  process.env.HQ_PASSWORD = SECRET;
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
