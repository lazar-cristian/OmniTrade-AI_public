import { strict as assert } from "node:assert";
import { fetchCoinbaseQuote } from "./coinbase-quote.ts";

const now = Date.parse("2026-12-07T10:00:00Z");
Deno.test("Coinbase fallback gets valid bid, ask and time from one book snapshot", async () => {
  const urls: string[] = [];
  const result = await fetchCoinbaseQuote("BTC-USD", async input => {
    urls.push(String(input));
    return String(input).endsWith("/ticker")
      ? new Response(null, {status:503})
      : Response.json({bids:[["100","3","2"]],asks:[["102","1","1"]],time:new Date(now-500).toISOString()});
  }, () => now);
  assert.deepEqual(urls.map(url => url.split("BTC-USD")[1]), ["/ticker", "/book?level=1"]);
  assert.deepEqual(result.quote, {
    bid:100, ask:102, price:101, time:new Date(now-500).toISOString(), priceBasis:"midpoint",
  });
});

Deno.test("Coinbase does not route around rate limits or accept an aged book", async () => {
  let calls = 0;
  const refuse: typeof fetch = async () => {
    calls++;
    return new Response(null, {status:429});
  };
  let result = await fetchCoinbaseQuote("ETH-USD", refuse, () => now);
  assert.ok(!result.quote);
  assert.ok(!(await fetchCoinbaseQuote("ETH-USD", refuse, () => now)).quote);
  assert.equal(calls,1);
  result = await fetchCoinbaseQuote("XRP-USD", async input => String(input).endsWith("/ticker")
    ? new Response(null, {status:503})
    : Response.json({bids:[["1"]],asks:[["2"]],time:new Date(now-61_000).toISOString()}), () => now);
  assert.ok(!result.quote);
});
