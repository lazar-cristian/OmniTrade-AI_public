interface Policy {
  timeoutMs: number;
  ttlMs: number;
}

interface Payload {
  body: string;
  status: number;
}

const cache = new Map<string, { payload: Payload; expiresAt: number }>();
const pending = new Map<string, Promise<Payload>>();
const health = new Map<string, { failures: number; retryAt: number }>();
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

  if ((health.get(provider)?.retryAt ?? 0) > Date.now()) {
    return { body: "", status: 503 };
  }

  const operation = (async () => {
    let payload: Payload = { body: "", status: 504 };
    for (let attempt = 0; attempt < 2; attempt++) {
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
          payload = { status: response.status, body: "" };
        }
      } catch {
        payload = { body: "", status: 504 };
      }
      console.log(JSON.stringify({
        provider, attempt: attempt + 1, status: payload.status,
        latencyMs: Math.round(performance.now() - start),
      }));
      if (!retryable.has(payload.status) || attempt === 1) break;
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
        retryAt: failures >= 3 || payload.status === 429 ? Date.now() + 15_000 : 0,
      });
    }
    return payload;
  })().finally(() => pending.delete(url));
  pending.set(url, operation);
  return operation;
}
