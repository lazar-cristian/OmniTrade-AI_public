import { strict as assert } from "node:assert";
import { completeFree } from "./free-completion.ts";

const payload = { model: "target:free", messages: [], max_tokens: 300, temperature: 0 };
const complete = () => Response.json({
  choices: [{ finish_reason: "stop", message: { content: "Contesto verificato" } }],
});

Deno.test("fallback after truncation uses the free router only", async () => {
  const models: string[] = [];
  const result = await completeFree(payload, "fixture", 1000, async (_, options) => {
    models.push(JSON.parse(String(options?.body)).model);
    return models.length === 1
      ? Response.json({ choices: [{ finish_reason: "length", message: { content: "Partial" } }] })
      : complete();
  });
  assert.deepEqual(models, ["target:free", "openrouter/free"]);
  assert.deepEqual(result, { kind: "ok", text: "Contesto verificato" });
});

Deno.test("a quota error is returned without requesting another model", async () => {
  let calls = 0;
  const result = await completeFree(payload, "fixture", 1000, async () => {
    calls++;
    return new Response(null, { status: 429, headers: { "Retry-After": "30" } });
  });
  assert.equal(calls, 1);
  assert.deepEqual(result, { kind: "quota", retryAfter: "30" });
});

Deno.test("paid model configuration is replaced and never requested", async () => {
  const result = await completeFree({ ...payload, model: "vendor/paid" }, "fixture", 1000, async (_, options) => {
    assert.equal(JSON.parse(String(options?.body)).model, "openrouter/free");
    return complete();
  });
  assert.equal(result.kind, "ok");
});
