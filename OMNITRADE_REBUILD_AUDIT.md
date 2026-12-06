# OmniTrade AI — audit iniziale e piano di ricostruzione

## Obiettivo

OmniTrade deve diventare un centro autonomo di market intelligence e supporto operativo al trading: dati verificabili, lettura del regime, briefing macro e di mercato, analisi degli asset, scenari/set-up e paper trading con risultati tracciabili. L'AI interpreta dati strutturati della piattaforma; non sostituisce il motore dati e non deve inventare valori.

## Vincoli del progetto

- Sviluppo soltanto sul branch `omnitrade-rebuild`; `main` resta intatto.
- Nessun servizio dati a pagamento e nessun nuovo abbonamento.
- Supabase e Deno esistenti sono la base backend.
- Nessun widget o grafico TradingView. I grafici, quando necessari, sono nativi dell'applicazione.
- Gli eventi macro devono entrare nel briefing e nella lettura del mercato, non richiedere un calendario separato.
- Ogni valore deve mostrare fonte, istante del dato, istante di ricezione e stato di freschezza.
- Nessuna migration o Edge Function viene distribuita sul progetto Supabase di produzione durante lo sviluppo del branch.

## Inventario verificato nel repository

- Frontend statico con `index.html` (~149 KB), `app.js` (~270 KB), `auth.js` e `tokens.css`; gran parte della logica UI e dei servizi è concentrata in un unico `app.js`.
- Supabase contiene Edge Functions per `chat-ai`, `external-data`, promemoria macro, notifiche push e funzioni collegate.
- `external-data` inoltra richieste a Yahoo Finance e al feed RSS di Investing.com.
- `app.js` prova la Edge Function Supabase, poi Yahoo diretto e diversi proxy CORS pubblici. La catena di proxy è fragile, non controllabile e va eliminata.
- Il Market Regime usa cinque serie Yahoo (`^GSPC`, `DX-Y.NYB`, `^VIX`, `^TNX`, `BTC-USD`), intervallo giornaliero e un confronto tra chiusure distanti circa cinque sedute. Richiede almeno tre serie, ma non valida in modo robusto il timestamp della singola osservazione prima di aggiornare il punteggio.
- Il contesto del Copilot legge snapshot già caricati dall'interfaccia, il portafoglio, il Market Regime, il journal, l'order book Binance e i promemoria macro. Per il calendario TradingView dichiara che gli eventi non sono disponibili per estrazione automatica.
- Il briefing giornaliero viene salvato per utente e data in `copilot_daily_reports`; se esiste già, viene riutilizzato senza ricostruire automaticamente il contesto.
- Il servizio AI usa OpenRouter tramite secret Supabase; il modello predefinito nel codice è `meta-llama/llama-3.1-8b-instruct:free`. Il servizio ha un rate limit applicativo di 10 richieste al minuto per utente.
- Il Paper Trading salva lo stato in `localStorage`, usa prezzi Yahoo con intervallo giornaliero e accetta quotazioni fino a 24 ore. Applica slippage e commissioni fissi, ma le posizioni aperte non hanno un mark-to-market continuo né un ledger persistente condiviso via Supabase.
- L'order book è uno snapshot Binance limitato a coppie quotate su Binance; non è un book universale né una prova di esecuzione.
- Le feature flag `flowScore`, `marketplace` e `integrations` risultano disattivate.
- Nel markup sono ancora presenti sezioni/widget TradingView e una sezione Calendario Economico separata, in contrasto con i requisiti del prodotto.

## Architettura dati proposta — solo servizi gratuiti

### Crypto

- Binance Spot public WebSocket per ticker, trades, candele e book delle coppie supportate. È un feed pubblico senza API key; i dati restano specifici dell'exchange.
- Non presentare il book Binance come liquidità aggregata di tutto il mercato.
- Separare prezzi crypto spot, futures e dati di altri exchange; indicare sempre il mercato di provenienza.

### Azioni, indici, Forex e materie prime

- Yahoo Finance può restare soltanto come fonte secondaria/indicativa e per serie storiche laddove disponibili. Non è un feed ufficiale con SLA e non va usato per dichiarare quotazioni live garantite.
- Per le attività senza un feed pubblico gratuito affidabile, mostrare l'ultima osservazione disponibile con data/ora e badge ritardato o EOD. Se la fonte manca, mostrare "dato non disponibile", non una stima spacciata per prezzo.
- Non promettere quotazioni real-time generalizzate su azioni USA, futures, Forex e materie prime senza una licenza dati appropriata.

### Macro e calendario

- Treasury USA: curve dei rendimenti ufficiali a frequenza giornaliera.
- FRED: dati storici e macro tramite API gratuita con chiave; verificare i termini d'uso e l'attribuzione richiesti, non assumere che ogni serie possa essere redistribuita liberamente.
- ECB Data Portal/SDMX: statistiche e cambi ufficiali europei.
- BLS e BEA: serie statistiche e date di pubblicazione ufficiali. Per FOMC e BCE, usare le pagine/calendari ufficiali delle rispettive istituzioni.
- Costruire nel briefing una timeline degli eventi con fonte originale, orario Europe/Rome, impatto e stato di verifica. Gli eventi non disponibili o non confermati devono essere dichiarati, mai generati dall'AI.

### News

- Preferire feed RSS e comunicati ufficiali (Fed, ECB, BLS, BEA, Tesoro, SEC e società quotate) con fonte, data di pubblicazione e link originale.
- L'AI riassume i contenuti acquisiti; non inventa titoli né usa la propria memoria come fonte di notizie correnti.

## Contratto comune dei dati

Ogni provider deve restituire un record normalizzato con almeno:

- `symbol`, `assetClass`, `price`, `currency`
- `provider`, `sourceUrl`, `exchange` quando applicabile
- `observedAt` (timestamp della fonte), `receivedAt` (timestamp di acquisizione)
- `dataKind`: `stream`, `snapshot`, `delayed`, `eod`, `macro_release`
- `freshness`: `live`, `fresh`, `stale`, `unavailable`
- `quality`/coverage ed eventuale errore provider

Soglie di freschezza diverse per classe e tipo di dato. La data di ricezione non deve mai essere usata al posto della data effettiva dell'osservazione.

## Moduli applicativi

1. **Market Data Engine:** provider adapter, cache, normalizzazione, timestamp, controlli qualità e fallback espliciti.
2. **Market Regime Engine:** punteggio deterministico e trasparente, componenti, copertura e confidenza; nessun punteggio se i dati essenziali sono obsoleti o insufficienti.
3. **Briefing Engine:** raccoglie dati, notizie ed eventi; crea un payload verificabile; l'AI lo trasforma in un briefing strutturato. Se il modello gratuito è indisponibile, generare comunque una versione deterministica.
4. **Asset Analysis:** chart nativi, dati OHLCV, trend, volatilità, indicatori e scenari condizionali; separare dati osservati e interpretazioni.
5. **Trading Setups:** condizioni di ingresso/invalidazione, rischio, stop e target calcolati da regole dichiarate; nessuna operazione quando i dati non bastano.
6. **Paper Trading:** posizioni e movimenti persistiti in Supabase con RLS, ledger verificabile, prezzi marcati con timestamp, costi/slippage configurabili e P&L latente aggiornato. Distinguere simulazione da esecuzione reale.
7. **AI Copilot:** usa esclusivamente il contesto dati di OmniTrade con riferimenti a provider e timestamp; risposte contestuali alle singole sezioni e ai dati del portafoglio/journal.

## Sicurezza e isolamento sviluppo

- Il branch Git non crea automaticamente un ambiente Supabase separato: Edge Functions distribuite e database remoto restano quelli del progetto configurato finché non viene scelto un altro ambiente.
- Testare migration e funzioni su Supabase locale oppure su un progetto Supabase di sviluppo separato. Non eseguire `supabase db push` sul progetto di produzione durante la fase di ricostruzione.
- Il repository contiene file temporanei Supabase sotto `supabase/.temp/`; aggiungerli al `.gitignore` e rimuoverli dal versionamento nel branch di sviluppo. Non sono necessari alla build del sito.
- La Edge Function `external-data` è documentata come pubblica e accetta ticker/parametri dalla richiesta: introdurre whitelist provider/simboli, cache, limiti di richiesta e timeout prima di usarla come gateway generale.

## Sequenza di lavoro

1. Completare l'audit dei moduli e delle policy RLS, senza toccare il database remoto.
2. Realizzare il Market Data Engine e i test degli adapter.
3. Rifare Market Regime e Briefing su dati con timestamp/qualità verificati.
4. Integrare le viste asset e i grafici nativi, rimuovendo dipendenze dai widget TradingView.
5. Ricostruire Paper Trading e le metriche con persistenza e test.
6. Rifinire UI responsive, accessibilità, error states e performance.
7. Eseguire test funzionali e revisione sicurezza; preparare una preview separata e una checklist di rilascio.

## Limiti specifici dei servizi gratuiti

- OpenRouter indica per i modelli gratuiti `:free` un limite standard di 50 richieste al giorno e 20 al minuto; i provider a monte possono imporre ulteriori limiti e le richieste fallite possono consumare quota. Il limite applicativo corrente di OmniTrade (10/minuto) non elimina il tetto giornaliero. Briefing, chat e analisi devono quindi condividere una quota e avere un fallback non-LLM.
- Il modello gratuito configurato nel codice è presente nel catalogo OpenRouter, ma l'accesso, il routing geografico e la capacità del provider non equivalgono a uno SLA. Il modello non deve essere un requisito per visualizzare dati o calcolare indicatori.

## Riferimenti tecnici dei provider

- Binance public market streams: https://developers.binance.com/docs/binance-spot-api-docs/web-socket-streams
- Binance market-data-only endpoints: https://github.com/binance/binance-spot-api-docs/blob/master/faqs/market_data_only.md
- U.S. Treasury Daily Rates: https://home.treasury.gov/resource-center/data-chart-center/interest-rates/TextView?type=daily_treasury_yield_curve
- FRED API docs: https://fred.stlouisfed.org/docs/api/fred/
- FRED API terms: https://fred.stlouisfed.org/docs/api/terms_of_use.html
- ECB Data Portal API: https://data.ecb.europa.eu/help/api/overview
- BLS Public Data API: https://www.bls.gov/developers/
- OpenRouter free models and quotas: https://openrouter.ai/collections/free-models/

## Limiti non negoziabili

- "Gratuito" non significa "real-time": indicare la frequenza e la freschezza reale.
- Nessun dato simulato nei pannelli live.
- Nessun fallback silenzioso verso proxy non affidabili.
- Nessuna generazione AI di prezzi, calendari, risultati o segnali non supportati.
- Nessuna modifica al branch `main` né deploy sul Supabase di produzione durante lo sviluppo.
