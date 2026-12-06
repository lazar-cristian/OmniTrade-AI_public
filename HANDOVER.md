# OmniTrade AI: consegna a Codex

**Stato: baseline GitHub verificata; consolidamento delle modifiche locali ancora aperto.** Il codice verificato è `853a1a2d7338c8a2323af28a8b06672e50a65205` su `omnitrade-rebuild`. Questo documento non certifica la presenza delle modifiche rimaste nel workspace della sessione Codex precedente. Non iniziare da `main`, non sostituire la versione pubblica e non passare alla grafica prima del collaudo funzionale.

## Architettura

- Frontend statico: `index.html`, `auth.js` (Supabase Auth e avvio del workspace), `app.js` (dati, viste, simulazione, Journal e Copilot), `tokens.css`, `sw.js` e manifest. Il sito pubblico è su GitHub Pages; il branch di sviluppo non è una seconda istanza Supabase.
- Backend: Supabase Auth, Postgres/RLS, funzioni Deno in `supabase/functions/`; schema e migrazioni versionati sotto `supabase/`. Portfolio in `wallet_movimenti` e `wallet_posizioni`; Journal in `journals` e, in alcuni flussi, `diario_trading`; briefing/debrief sincronizzati in `copilot_daily_reports`. Verificare RLS, grant e schema dell'ambiente prima di un test con scritture.
- `external-data-rebuild` fa da gateway per prezzi e pubblicazioni ufficiali. `chat-ai-rebuild` porta contesto e dati a OpenRouter. Le funzioni sperimentali sono distinte da `external-data` e `chat-ai`, usate dal sito pubblico. Gli script Python nel repository sono strumenti separati dal frontend statico.

## Funzionalità e modifiche effettivamente su GitHub

| Area | Stato verificato nel codice |
| --- | --- |
| Quotazioni | Timestamp della fonte e freschezza; Coinbase spot per cripto supportate e Yahoo per prezzi indicativi e storico. Timeout e fallback senza proxy CORS pubblici. |
| Briefing | Regime, variazioni della watchlist, eventi a 72 ore e comunicati ufficiali; resa deterministica se l'AI non risponde. Eventi Fed, BCE, BEA e BLS con stato di disponibilità. Il parser BLS riconosce `US-Eastern` e il gateway tenta il calendario mensile ufficiale se l'ICS non funziona. |
| Copilot | Contesto del workspace; backend con JWT, limiti applicativi e modelli gratuiti. Nessun collaudo con utente reale per la versione consegnata. |
| Paper Trading | Conto simulato locale legato all'account, con margine, costi, slippage, P&L e rifiuto delle quotazioni non utilizzabili. Non è un'esecuzione reale. Gli eseguiti basati esplicitamente su bid/ask della sessione precedente non sono confermati sul branch remoto. |
| Backtest e Builder | Regole effettive, segnali separati dal prezzo di apertura successivo, gestione prudente di stop/target e gap. Escluse candele incomplete o OHLC non valide. Il modello non ricostruisce la sequenza tick per tick. |
| Portfolio e Journal | P&L long/short coerente, esclusione delle quote obsolete o non USD, archivi paginati, chiusure ed esiti validati. Da testare su Postgres/RLS con utenti di prova. |

Il commit `853a1a2` consolida il lavoro pubblicato su BLS, backtest, Portfolio e Journal. I 21 commit di sviluppo precedenti contengono il lavoro su motore dati, briefing, fonti ufficiali, Copilot, simulazione e integrazione delle funzioni sperimentali. Il file [COLLAUDO_REBUILD.md](COLLAUDO_REBUILD.md) contiene la checklist operativa; [OMNITRADE_REBUILD_AUDIT.md](OMNITRADE_REBUILD_AUDIT.md) è l'audit iniziale, non lo stato corrente.

### Modifiche locali da recuperare

Il riepilogo della sessione Codex precedente riporta: rimozione dei widget TradingView con grafico nativo e sostituzione di notizie/calendario; NVDA e XLK nel briefing; scenari condizionali, correlazioni, momentum e volatilità a 20 rendimenti; depositi NVIDIA da SEC EDGAR; contesto del Copilot e gestione HTTP 429; acquisti all'ask e vendite al bid Coinbase, spread validato e salvato. Queste sono **modifiche dichiarate in quella sessione**, non una patch verificata. Il ramo remoto conserva ancora il codice dei widget TradingView: non dichiarare completata la rimozione.

Un esperimento distinto con calendario FRED come riserva ha passato test locali, ma il gateway su Supabase ha continuato a rispondere 502 per il calendario BLS. È stato ritirato; non fa parte delle funzioni distribuite né di questa consegna.

## Fonti e limiti

- **[Coinbase Exchange](https://docs.cdp.coinbase.com/exchange/reference/exchangerestapi_getproductticker)**: quotazioni spot sulla singola sede, non prezzo consolidato; scadenza breve. Il ramo include anche snapshot del book Binance per le coppie supportate, da non confondere con liquidità aggregata.
- **Yahoo Finance**: prezzi e storico indicativi, senza SLA; possibili ritardi, rate limit e simboli proxy per oro, WTI e rame. Non usare dati storici o ritardati come prezzi eseguibili. SPX, NDX, DJI, BTC/USD, XRP/USD, oro, DXY, EUR/USD, WTI e rame sono la watchlist prioritaria.
- **[Fed](https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm)**, **[BCE](https://www.ecb.europa.eu/press/calendars/mgcgc/html/index.en.html)**, **[BEA](https://www.bea.gov/news/schedule)** e **[BLS](https://www.bls.gov/schedule/news_release/)**: fonti ufficiali per comunicati o date. Non inventare orari quando non pubblicati; mostrare il fuso italiano. BLS rispondeva in recupero diretto dal container di lavoro ma non dal gateway Supabase. Il ramo lo segnala come indisponibile, non come calendario vuoto.
- **[OpenRouter](https://openrouter.ai/collections/free-models/)**: solo modelli gratuiti; limiti, latenza e disponibilità del provider non garantiti. Il briefing fattuale non dipende dal modello. Non aggiungere widget o calendari esterni incorporati.

## Backend e parità

Verifica del 6 dicembre 2026, confronto **byte per byte** dei pacchetti distribuiti con la baseline:

| Funzione sperimentale | Versione | File verificati |
| --- | --- | --- |
| `external-data-rebuild` | 6, attiva, JWT abilitato | `index.ts` e `bls-calendar.ts` |
| `chat-ai-rebuild` | 1, attiva, JWT abilitato | `index.ts` |

Le versioni delle due funzioni usate dal sito pubblico sono rimaste inalterate. I nomi delle variabili rilevanti sono `OPENROUTER_API_KEY` e, facoltativamente, `OPENROUTER_MODEL`, `OPENROUTER_QUICK_MODEL`, `OPENROUTER_ANALYSIS_MODEL`, `OPENROUTER_DEEP_MODEL`. Il gateway AI usa configurazione Supabase lato server e il limite definito dalla migrazione `20261205124528_chat_ai_rate_limit.sql`. Non inserire mai valori dei secret, password, token o service-role key nel repository o nel frontend; la configurazione pubblicabile del client resta distinta.

Con richieste di sola lettura al gateway sperimentale, con chiave pubblicabile legacy: Coinbase, Yahoo, Fed, BCE e BEA hanno restituito HTTP 200; BLS HTTP 502. Una richiesta senza JWT è stata respinta con 401. Queste prove non equivalgono a un login utente né a una prova di RLS o Copilot.

## Test e limiti del collaudo

- Node `v24.22.3`: **34/34** test nei 5 file di `tests/`. Sintassi di `app.js`, `auth.js` e `sw.js` verificata.
- Deno `2.9.6`: **8/8** test nei 3 file `*_test.ts`; controllo dei tipi riuscito per entrambe le funzioni sperimentali. I test coprono anche Fallback BLS 403 simulato, fuso orario e mancanza di copertura.
- In una verifica precedente della stessa baseline, il briefing in Chromium con sessione simulata ha riportato un CPI del calendario ufficiale come 14:30 in Italia. Non è un test del login reale.
- Checkout pulito prima di scrivere il documento; nessun marcatore di conflitto nei file applicativi. `git diff --check` passa considerando CRLF esistente. Nessuna garanzia di assenza di regressioni per comportamenti non coperti o per la patch non disponibile.

```sh
node --test tests/*.test.cjs
deno test supabase/functions/_shared/*_test.ts supabase/functions/external-data-rebuild/*_test.ts
deno check supabase/functions/external-data-rebuild/index.ts supabase/functions/chat-ai-rebuild/index.ts
git -c core.whitespace=cr-at-eol diff --check origin/main...HEAD
```

## Ordine di lavoro per Codex

1. **Recuperare prima la patch originale** dalla sessione Codex precedente, con il commit di partenza e la lista dei file. Includere diff non committati, commit non pubblicati e nuovi file pertinenti. Escludere segreti, artefatti, cache e dipendenze. Non usare i riepiloghi per ricreare il codice a memoria.
2. Integrare in un checkout di lavoro a partire da `origin/omnitrade-rebuild`. Verificare la base della patch; se non coincide, fare il confronto a tre versioni e risolvere i conflitti preservando in particolare backtest, calcoli di Portfolio/Journal e parser BLS già pubblicati. Rilanciare tutte le suite e aggiornare i risultati. Non fare merge in `main` e non fare force push.
3. Ricontrollare byte per byte GitHub e le funzioni sperimentali dopo l'integrazione. Se cambia una funzione, considerare la parità aperta finché non è stata verificata dopo un deploy autorizzato; non sostituire le funzioni del sito pubblico.
4. Collaudare con account di prova separati, senza usare i dati dell'utente: login/logout, isolamento RLS, Portfolio e Journal dopo un nuovo accesso, briefing con feed effettivi, Copilot gratuito inclusi quota/timeout/degrado, Paper Trading e backtest con dati reali. Confermare dal browser che non partano richieste a TradingView dopo l'integrazione e che il calendario sia nel briefing.
5. Restano aperti: accesso live al calendario BLS, copertura delle prossime trimestrali, affidabilità live dei feed e dell'AI, collaudo di tutti i flussi autenticati e integrazione della patch. **Design e produzione sono fuori da questa consegna.**

## Aggiornamento del 7 dicembre 2026

Il backend di collaudo isolato usa PostgreSQL Alpine, GoTrue e PostgREST. In Chromium sono riusciti login, workspace e logout per due account, insieme al briefing deterministico con dati reali. I test REST hanno verificato CRUD e RLS di Journal e report del Copilot e, con una fixture locale, del Portfolio. Nessuna scrittura di test è stata inviata al progetto gestito.

- **Wallet:** la cronologia di tutti i branch GitHub contiene solo la fixture locale. La Management API consente la lettura delle funzioni, ma ha restituito HTTP 403 per lo schema e per i metadati dei segreti. La fixture Wallet non attesta la parità con il database gestito.
- **Esportazione dello schema Wallet:** un operatore autorizzato può usare una connessione Postgres in sola lettura e un client `pg_dump` compatibile con la versione del server. Configurare host, utente e password con i meccanismi sicuri di libpq. Eseguire `pg_dump --schema-only --no-owner --table=public.wallet_movimenti --table=public.wallet_posizioni --file=wallet-ddl.sql`. Conservare i grant nel dump. Esportare separatamente il DDL delle funzioni, dei tipi e delle altre dipendenze richiamate da default, trigger e policy. Controllare che l'export contenga solo DDL prima di condividerlo.
- **Paper Trading:** verificati in Chromium ingresso e uscita BTC-USD con spread Coinbase effettivo, aggiornamento della quotazione, P&L latente e realizzato, costi e storico dopo reload. Le prove d'errore hanno riutilizzato un payload reale, interrompendo la richiesta o alterando disponibilità e orologio soltanto nel test. Una ripetizione dopo la modifica ha registrato timeout sia sul ticker sia sul book nel gateway locale. Il simulatore ha rifiutato la quota indicativa Yahoo senza spread. Stop loss e take profit automatici restano fuori dal flusso attuale.
- **Gateway:** il ticker Coinbase resta la prima scelta. Il fallback usa il book Coinbase di livello 1 e richiede bid, ask e timestamp della stessa fotografia. Il prezzo medio è etichettato esplicitamente; il simulatore usa i lati eseguibili. Il fallback ha ricevuto un book reale dopo un guasto del ticker indotto dal test. Kraken e Nvidia Investor Relations risultano bloccati dal proxy Cloud nel controllo diretto. SEC EDGAR risponde direttamente dal Cloud, mentre la funzione remota v8 ha ricevuto HTTP 403 dal percorso upstream e ha restituito 502. La nuova funzione supporta `SEC_CONTACT_EMAIL` per identificare l'operatore secondo le indicazioni SEC.
- **Copilot:** per un modello esplicito gratuito, il ramo prova una sola alternativa, `openrouter/free`, su errore transitorio o risposta incompleta. HTTP 429 conserva `Retry-After` senza un secondo tentativo. La classifica semplice di forza relativa è deterministica e resta disponibile a dati insufficienti con un messaggio esplicito. Il catalogo pubblico mostra 12 modelli con suffisso `:free` a costo token zero. L'inferenza resta da verificare con un binding OpenRouter autorizzato nel backend isolato.
- **Deploy:** la Management API ha confermato `external-data-rebuild` v8 e `chat-ai-rebuild` v2, entrambe con JWT attivo. Gli aggiornamenti citati in questa sezione sono sul branch di sviluppo e nella preview locale. Le funzioni distribuite richiedono un aggiornamento separato per acquisirli.
- **Preview:** il server locale sulla porta 3000 usa il backend isolato. Il portale Cloud elenca soltanto SSH. L'accesso HTTP privato richiede la porta 3000 in **Modifica ambiente → Anteprime HTTP → Applica a questa chat**.

## Correzioni Backtest Lab e primo formato del Builder

- Il proxy Cloud blocca GitHub Pages con CONNECT 403. Il checkout di sviluppo è stato verificato separatamente dal ramo principale. Il service worker del checkout gestisce le notifiche e non intercetta le richieste HTTP. Il frontend di sviluppo usa una nuova versione degli URL di auth.js e app.js per evitare di riutilizzare i vecchi URL degli script.
- Il Backtest Lab richiede il simbolo esatto restituito da Yahoo, ne controlla la granularità e distingue l'oro spot dal future COMEX GC=F e dall'ETF GLD. Ora c'è un solo campo timeframe. Alla modifica o all'errore si azzerano le quotazioni e i grafici precedenti. Gli errori dello storico distinguono il gateway external-data-rebuild dalla richiesta Yahoo diretta.
- L'aggregazione intraday personalizzata usa barre più granulari complete e una griglia giornaliera UTC per le criptovalute 24/7. Gli intervalli di strumenti con orari discontinui richiedono ancora una granularità nativa. Chromium isolato ha verificato BTC-USD aggregato a 7m con dati reali, il rifiuto di GOLD-USD senza lasciare il prezzo BTC e il prezzo separato di GC=F sullo storico 15m.
- Il JSON v1 alimenta il motore esistente per AND, OR e sequenze su barre distinte. Le strategie precedenti conservano la modalità AND. L'importazione rifiuta campi di esecuzione sconosciuti. Il Copilot può proporre una bozza nel campo JSON, che l’utente deve caricare esplicitamente. Una guida con esempio importabile è in [STRATEGIE.md](STRATEGIE.md) e in Account → Informazioni.
- Nell’ambiente isolato sono stati verificati isolamento tra due account, rinomina, archiviazione, riattivazione, conservazione dei backtest dopo cancellazione della strategia e rimozione delle revisioni associate. La migrazione di archiviazione è stata provata esclusivamente in locale.
- Rimangono da sviluppare le espressioni annidate e le formule fra indicatori, il multi-timeframe, il dimensionamento completo, le uscite dinamiche e la conversione assistita da altri linguaggi. Il Copilot classifica esplicitamente i timeout del controllo Supabase. L'inferenza reale resta da verificare con credenziale autorizzata. Le Edge Functions remote e la pubblicazione del sito non sono state modificate.
