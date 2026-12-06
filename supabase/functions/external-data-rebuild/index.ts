// Gateway dei dati di mercato per il branch sperimentale.
// Distribuire external-data-rebuild soltanto su un progetto Supabase di sviluppo.

import { fetchBlsCalendar } from "./bls-calendar.ts";
import { fetchCoinbaseQuote } from "./coinbase-quote.ts";
import { readProvider } from "./provider-cache.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
};

const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";
const INVESTING_NEWS_FEED = "https://www.investing.com/rss/news.rss";

function rispostaErrore(messaggio: string, status = 400) {
  return new Response(JSON.stringify({ errore: messaggio }), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== 'GET') return rispostaErrore('Metodo non supportato', 405);
  try {
    const url = new URL(req.url);
    const tipo = url.searchParams.get("tipo");

    if (tipo === "yahoo") {
      const ticker = url.searchParams.get("ticker");
      const interval = url.searchParams.get("interval") || "1d";
      const range = url.searchParams.get("range") || "1mo";
      if (!ticker || !/^[A-Za-z0-9.^=\-]{1,40}$/.test(ticker)) return rispostaErrore("Ticker non valido.");
      if (!/^(1m|2m|5m|15m|30m|60m|1h|90m|1d|5d|1wk|1mo|3mo)$/.test(interval) || !/^(1d|5d|10d|1mo|3mo|6mo|1y|2y|5y|10y|ytd|max)$/.test(range)) return rispostaErrore("Intervallo o range non valido.");

      const yahooUrl =
        `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(ticker)}` +
        `?interval=${encodeURIComponent(interval)}&range=${encodeURIComponent(range)}`;

      const r = await fetch(yahooUrl, { headers: { "User-Agent": USER_AGENT }, signal: AbortSignal.timeout(6000) });
      const testo = await r.text();
      return new Response(testo, {
        status: r.status,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (tipo === "coinbase-quote") {
      const ticker = url.searchParams.get("ticker") || "";
      if (!["BTC-USD","ETH-USD","XRP-USD","SOL-USD","ADA-USD","DOGE-USD","LTC-USD"].includes(ticker)) return rispostaErrore("Coppia non supportata");
      const result = await fetchCoinbaseQuote(ticker);
      if (!result.quote) return rispostaErrore(`Coinbase non disponibile (${result.reason})`, 502);
      return new Response(JSON.stringify(result.quote), {
        headers:{...corsHeaders,"Content-Type":"application/json","Cache-Control":"no-store"}
      });
    }

    if (tipo === "bls-calendar") {
      try {
        const body = await fetchBlsCalendar(USER_AGENT);
        return new Response(body, {
          headers: { ...corsHeaders, "Content-Type": "text/calendar", "Cache-Control": "public, max-age=300" },
        });
      } catch {
        return rispostaErrore("Calendario ufficiale BLS non disponibile", 502);
      }
    }

    // Allowlist: nessun URL arbitrario dal client.
    const secContact = Deno.env.get("SEC_CONTACT_EMAIL")?.trim();
    const secUserAgent = secContact && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(secContact)
      ? "OmniTrade AI " + secContact
      : "OmniTradeAI/1.0 (+https://github.com/lazar-cristian/OmniTrade-AI_public)";
    const officialFeeds: Record<string, { url: string; contentType: string; userAgent?: string }> = {
      "nvidia-filings": {
        url: "https://data.sec.gov/submissions/CIK0001045810.json",
        contentType: "application/json",
        userAgent: secUserAgent,
      },
      "bea-calendar": { url: "https://www.bea.gov/news/schedule/ics/online-calendar-subscription.ics", contentType: "text/calendar" },
      "fed-calendar": { url: "https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm", contentType: "text/html" },
      "ecb-calendar": { url: "https://www.ecb.europa.eu/press/calendars/mgcgc/html/index.en.html", contentType: "text/html" },
      "fed-news": { url: "https://www.federalreserve.gov/feeds/press_monetary.xml", contentType: "application/xml" },
      "ecb-news": { url: "https://www.ecb.europa.eu/rss/press.html", contentType: "application/xml" },
    };
    if (tipo && Object.hasOwn(officialFeeds, tipo)) {
      const feed = officialFeeds[tipo];
      const isEcb = tipo.startsWith("ecb-");
      const result = await readProvider(tipo, feed.url, feed.userAgent || USER_AGENT, {
        timeoutMs: tipo === "nvidia-filings" ? 2800 : isEcb ? 2600 : 2400,
        ttlMs: 300_000,
      });
      if (result.status !== 200) {
        return rispostaErrore(`Fonte ufficiale non disponibile (${result.failure ?? "HTTP"} ${result.status})`, 502);
      }
      const body = result.body;
      if (body.length > 2000000) return rispostaErrore("Feed troppo grande", 502);
      return new Response(body, { headers: { ...corsHeaders, "Content-Type": feed.contentType, "Cache-Control": "public, max-age=300" } });
    }

    if (tipo === "investing-news") {
      const r = await fetch(INVESTING_NEWS_FEED, {
        headers: { "User-Agent": USER_AGENT },
        redirect: "error",
        signal: AbortSignal.timeout(6000),
      });
      const testo = await r.text();
      return new Response(testo, {
        status: r.status,
        headers: { ...corsHeaders, "Content-Type": "application/xml" },
      });
    }

    return rispostaErrore("Parametro 'tipo' mancante o non valido (usa 'yahoo' oppure 'investing-news').");
  } catch (e) {
    return rispostaErrore(String(e), 500);
  }
});
