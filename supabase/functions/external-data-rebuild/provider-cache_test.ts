import { strict as assert } from "node:assert";
import { readProvider } from "./provider-cache.ts";

const policy = { timeoutMs: 1000, ttlMs: 1000 };

Deno.test("coalesces reads and caches the original payload", async () => {
  let count = 0;
  const fetcher: typeof fetch = async () => {
    count++;
    await Promise.resolve();
    return new Response('{"time":"2026-12-06T10:00:00Z"}');
  };
  const load = () => readProvider("test-cache", "https://cache.invalid/quote", "test", policy, fetcher);
  const [first, second] = await Promise.all([load(), load()]);
  assert.deepEqual(first, second);
  assert.deepEqual(first, await load());
  assert.equal(count, 1);
});

Deno.test("retries transient errors once and gates a rate-limited provider", async () => {
  let attempts = 0;
  const fetcher: typeof fetch = async () => new Response(null, { status: ++attempts === 1 ? 502 : 429 });
  const load = () => readProvider("test-retry", "https://retry.invalid/feed", "test", policy, fetcher);
  assert.equal((await load()).status, 429);
  assert.equal((await load()).status, 429);
  assert.equal(attempts, 2);
});

Deno.test("keeps upstream rejection distinct from transport errors", async () => {
  let deniedCalls = 0;
  const denied = await readProvider("test-http", "https://http.invalid/", "test", policy, async () => {
    deniedCalls++;
    return new Response(null, {status:403});
  });
  assert.equal(denied.failure, "upstream-http");
  assert.equal(denied.status, 403);
  assert.equal(deniedCalls, 1);
  const transport = await readProvider("test-network", "https://network.invalid/", "test", policy, async () => {
    throw new TypeError("network disconnected");
  });
  assert.equal(transport.failure, "transport");
  assert.equal(transport.status, 502);
});
