// supabase/functions/external-data/index.ts
//
// Intermediario server-side per dati esterni (Yahoo Finance, RSS di
// Investing.com) che il browser non può chiamare direttamente per via
// del CORS. Un fetch fatto da qui (server-to-server) non è mai soggetto
// alle restrizioni CORS del browser, quindi sostituisce in modo affidabile
// i proxy pubblici di terzi (allorigins.win ecc.) usati in precedenza.
//
// Deploy pubblico (nessun login richiesto, sono solo dati di mercato):
//   supabase functions deploy external-data --no-verify-jwt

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
      const r = await fetch("https://api.exchange.coinbase.com/products/" + ticker + "/ticker", {signal:AbortSignal.timeout(5000),headers:{"User-Agent":"OmniTradeAI/1.0"}});
      if (!r.ok) return rispostaErrore("Coinbase non disponibile",502);
      const body=await r.json();
      return new Response(JSON.stringify({price:body.price,time:body.time,bid:body.bid,ask:body.ask}), {headers:{...corsHeaders,"Content-Type":"application/json","Cache-Control":"no-store"}});
    }

    // Allowlist: nessun URL arbitrario dal client.
    const officialFeeds: Record<string, { url: string; contentType: string }> = {
      "bls-calendar": { url: "https://www.bls.gov/schedule/news_release/bls.ics", contentType: "text/calendar" },
      "bea-calendar": { url: "https://www.bea.gov/news/schedule/ics/online-calendar-subscription.ics", contentType: "text/calendar" },
      "fed-calendar": { url: "https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm", contentType: "text/html" },
      "ecb-calendar": { url: "https://www.ecb.europa.eu/press/calendars/mgcgc/html/index.en.html", contentType: "text/html" },
      "fed-news": { url: "https://www.federalreserve.gov/feeds/press_monetary.xml", contentType: "application/xml" },
      "ecb-news": { url: "https://www.ecb.europa.eu/rss/press.html", contentType: "application/xml" },
    };
    if (tipo && Object.hasOwn(officialFeeds, tipo)) {
      const feed = officialFeeds[tipo];
      const response = await fetch(feed.url, { signal: AbortSignal.timeout(6000), headers: { "User-Agent": USER_AGENT } });
      if (!response.ok) return rispostaErrore("Fonte ufficiale non disponibile", 502);
      const body = await response.text();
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
