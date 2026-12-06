import { readProvider } from "./provider-cache.ts";

const userAgent = "OmniTradeAI/1.0";
const root = "https://api.exchange.coinbase.com/products/";

function normalizeQuote(body: unknown, fromBook: boolean, now: number) {
  if (typeof body !== "object" || body === null) return null;
  const data = body as Record<string, unknown>;
  if (fromBook && data.auction_mode === true) return null;
  const bid = Number(fromBook ? (data.bids as unknown[][] | undefined)?.[0]?.[0] : data.bid);
  const ask = Number(fromBook ? (data.asks as unknown[][] | undefined)?.[0]?.[0] : data.ask);
  const price = fromBook ? bid + (ask - bid) / 2 : Number(data.price);
  const time = typeof data.time === "string" ? Date.parse(data.time) : NaN;
  if (![bid, ask, price].every(value => Number.isFinite(value) && value > 0) ||
      bid > ask || !Number.isFinite(time) || time > now + 5000 || now - time > 60_000) {
    return null;
  }
  return { bid, ask, price, time: data.time, priceBasis: fromBook ? "midpoint" : "last-trade" };
}

export async function fetchCoinbaseQuote(ticker: string, fetcher = fetch, now = Date.now) {
  const product = root + encodeURIComponent(ticker);
  const primary = await readProvider("Coinbase ticker", product + "/ticker", userAgent, {
    timeoutMs: 2000, ttlMs: 1500, attempts: 1,
  }, fetcher);
  if (primary.status === 200) {
    try {
      const quote = normalizeQuote(JSON.parse(primary.body), false, now());
      if (quote) return { quote };
    } catch { /* Try the official book if the ticker payload is malformed. */ }
  }
  if ([401, 403, 429].includes(primary.status)) {
    return { reason: primary.failure + " " + primary.status };
  }

  const book = await readProvider("Coinbase book", product + "/book?level=1", userAgent, {
    timeoutMs: 1700, ttlMs: 1500, attempts: 2,
  }, fetcher);
  if (book.status !== 200) return { reason: book.failure + " " + book.status };
  try {
    const quote = normalizeQuote(JSON.parse(book.body), true, now());
    return quote ? { quote } : { reason: "book incompleto, in asta o scaduto" };
  } catch {
    return { reason: "book non leggibile" };
  }
}
