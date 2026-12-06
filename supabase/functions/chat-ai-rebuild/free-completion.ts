interface CompletionPayload {
  model: string;
  messages: { role: string; content: string }[];
  max_tokens: number;
  temperature: number;
}

export type CompletionResult =
  | { kind: "ok"; text: string }
  | { kind: "quota"; retryAfter: string | null }
  | { kind: "provider"; status: number }
  | { kind: "incomplete" }
  | { kind: "timeout" };

export async function completeFree(
  payload: CompletionPayload,
  apiKey: string,
  overallTimeout: number,
  fetcher = fetch,
): Promise<CompletionResult> {
  const fallback = "openrouter/free";
  const model = payload.model.endsWith(":free") ? payload.model : fallback;
  const models = model === fallback ? [fallback] : [model, fallback];
  const deadline = performance.now() + overallTimeout;

  let result: CompletionResult = { kind: "incomplete" };
  for (const [index, selected] of models.entries()) {
    const remaining = Math.floor(deadline - performance.now());
    if (remaining <= 0) return { kind: "timeout" };
    const timeout = index === 0 && models.length === 2 ? Math.floor(remaining * 0.6) : remaining;
    try {
      const response = await fetcher("https://openrouter.ai/api/v1/chat/completions", {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({ ...payload, model: selected }),
        signal: AbortSignal.timeout(timeout),
      });
      if (response.status === 429) {
        await response.body?.cancel();
        return { kind: "quota", retryAfter: response.headers.get("Retry-After") };
      }
      if (!response.ok) {
        await response.body?.cancel();
        result = { kind: "provider", status: response.status };
        if (![404, 408, 500, 502, 503, 504].includes(response.status)) return result;
        continue;
      }

      const data = await response.json();
      const choice = data?.choices?.[0];
      const text = choice?.message?.content;
      if (choice?.finish_reason === "stop" && typeof text === "string" && text.trim()) {
        return { kind: "ok", text };
      }
      result = { kind: "incomplete" };
      // A filtered answer must not be retried on another provider.
      if (choice?.finish_reason === "content_filter") return result;
    } catch (error) {
      result = error instanceof DOMException && error.name === "TimeoutError"
        ? { kind: "timeout" }
        : { kind: "provider", status: 502 };
    }
  }
  return result;
}
