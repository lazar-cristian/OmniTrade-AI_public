interface Policy {
  timeoutMs: number;
  ttlMs: number;
  attempts?: 1 | 2;
}

interface Payload {
  body: string;
  status: number;
  failure?: "timeout" | "transport" | "upstream-http" | "circuit-open";
}

const cache = new Map<string, { payload: Payload; expiresAt: number }>();
const pending = new Map<string, Promise<Payload>>();
const health = new Map<string, { failures: number; retryAt: number; status: number }>();
const retryable = new Set([408, 500, 502, 503, 504]);

// Per warm Edge isolate. No credentials or per-user payloads are cached.
export async function readProvider(
  provider: string,
  url: string,
  userAgent: string,
  policy: Policy,
  fetcher = fetch,
): Promise<Payload> {
  const cached = cache.get(url);
  if (cached && cached.expiresAt > Date.now()) return cached.payload;

  const underway = pending.get(url);
  if (underway) return underway;

  const cooldown = health.get(provider);
  if (cooldown && cooldown.retryAt > Date.now()) {
    return { body: "", status: cooldown.status === 429 ? 429 : 503, failure: "circuit-open" };
  }

  const operation = (async () => {
    let payload: Payload = { body: "", status: 504, failure: "timeout" };
    const attempts = policy.attempts ?? 2;
    for (let attempt = 0; attempt < attempts; attempt++) {
      const start = performance.now();
      try {
        const response = await fetcher(url, {
          headers: { "User-Agent": userAgent },
          signal: AbortSignal.timeout(policy.timeoutMs),
        });
        if (response.ok) {
          payload = { status: response.status, body: await response.text() };
        } else {
          await response.body?.cancel();
          payload = { status: response.status, body: "", failure: "upstream-http" };
        }
      } catch (error) {
        const timeout = error instanceof DOMException && ["TimeoutError", "AbortError"].includes(error.name);
        payload = { body: "", status: timeout ? 504 : 502, failure: timeout ? "timeout" : "transport" };
      }
      console.log(JSON.stringify({
        provider, attempt: attempt + 1, status: payload.status, failure: payload.failure,
        latencyMs: Math.round(performance.now() - start),
      }));
      if (!retryable.has(payload.status) || attempt + 1 === attempts) break;
      const backoffMs = 180 * 2 ** attempt;
      await new Promise(resolve => setTimeout(resolve, backoffMs + Math.random() * 120));
    }

    if (payload.status >= 200 && payload.status < 300) {
      health.delete(provider);
      if (payload.body.length <= 2_000_000) {
        cache.set(url, { payload, expiresAt: Date.now() + policy.ttlMs });
      }
    } else if (retryable.has(payload.status) || payload.status === 429) {
      const failures = (health.get(provider)?.failures ?? 0) + 1;
      health.set(provider, {
        failures,
        status: payload.status,
        retryAt: failures >= 3 || payload.status === 429 ? Date.now() + 15_000 : 0,
      });
    }
    return payload;
  })().finally(() => pending.delete(url));
  pending.set(url, operation);
  return operation;
}
