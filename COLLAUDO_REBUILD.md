# Collaudo funzionale di `omnitrade-rebuild`

Prima della grafica, verificare la versione esatta del branch e il backend di sviluppo. Il progetto Supabase configurato nella versione pubblica non va usato per scritture di prova o deploy di sviluppo. Un branch Git non isola né i dati né le Edge Functions.

## Verifiche ripetibili

```sh
node --check app.js
node --test tests/*.test.cjs
deno test supabase/functions/_shared/*_test.ts supabase/functions/external-data-rebuild/*_test.ts
deno check supabase/functions/external-data-rebuild/index.ts supabase/functions/chat-ai-rebuild/index.ts
```

- **BLS:** il feed ufficiale usa `US-Eastern`. Se il feed è indisponibile o non copre la finestra, il gateway prova le viste mensili ufficiali. Il briefing distingue il fallback, la fonte non disponibile e un intervallo leggibile senza eventi. Con le due risposte ufficiali di dicembre 2026 si è verificata la conversione del CPI da 08:30 Eastern a 14:30 in Italia. Il test di HTTP 403 è simulato.
- **Backtest:** i test coprono prezzi di apertura, candele incomplete o non valide, buchi nello storico e costi per eseguito. I risultati restano una simulazione OHLC, non un replay delle esecuzioni.
- **Portfolio e Journal:** i test coprono P&L long/short, quotazioni non utilizzabili, storico paginato ed esiti a pareggio. I test locali non verificano le policy di accesso del database remoto.

## Verifica su ambiente isolato prima di passare alla grafica

1. Configurare una preview e un progetto Supabase separati, con budget zero, un account di test e le due funzioni sperimentali. Tenere segreti e credenziali fuori dal repository. Non distribuire su produzione.
2. Verificare nel browser login e logout; con due utenti di test verificare che portfolio e journal siano privati e persistano dopo un nuovo accesso.
3. Controllare che il briefing riporti fonti, orari italiani, eventi della finestra e indisponibilità; verificare BLS e Coinbase dalla stessa Edge Function che userà la preview. Confrontare le osservazioni con le fonti originali e non classificare dati ritardati come realtime.
4. Provare Copilot con un modello gratuito, misurare la latenza su richieste riuscite e provare il fallback fattuale in caso di quota esaurita o errore.
5. Concludere il collaudo di paper trading e backtest con feed reali. Confermare che la preview non carichi widget TradingView e che gli eventi macro compaiano nel briefing. Non considerare verificati i flussi che sono passati soltanto con fixture.

## Registro del 6 dicembre 2026

- Gateway sperimentale aggiornato tramite Management API a `external-data-rebuild` v8 e `chat-ai-rebuild` v2. Conservati bundle e metadati precedenti. Il download dei sorgenti dopo il deploy ha confermato parità byte per byte e verifica JWT attiva. Le richieste senza JWT hanno restituito HTTP 401 per entrambe le funzioni.
- Il gateway usa richieste condivise e cache per istanza Edge per Coinbase e feed ufficiali, timeout per fonte, un retry limitato e una sospensione dopo errori ripetuti o HTTP 429. I retry non si applicano ai 429. Il timestamp del provider resta invariato. La cache del calendario nel browser conserva per massimo 24 ore gli eventi precedentemente verificati e ancora in finestra, mostrando la data della verifica quando la fonte non risponde.
- Smoke remoto in sola lettura dopo il deploy. Coinbase, Yahoo e BCE hanno risposto HTTP 200 in due campioni. Coinbase ha impiegato circa 0,31–0,39 s con trade di 1,1–1,2 s prima della verifica, Yahoo 0,46–0,51 s e BCE circa 0,99 s. BLS e SEC hanno restituito 502 dal gateway, pur risultando raggiungibili dal Cloud. Il campione è troppo piccolo per attribuire un miglioramento prestazionale.
- Backtest su storico Yahoo effettivo, con elaborazione VWAP dell'app e due segmenti cronologici a parametri fissi. BTC-USD 15m (458 candele), ETH-USD 1h (720), SPY 15m (131) e NVDA 5m (391). Verificati prezzo d'ingresso all'apertura e P&L in R finito. SPY è un ETF. Questa prova non include ottimizzazione, benchmark, verifica statistica della strategia o simulazione tick per tick.
- Suite locale dopo gli interventi: 46 test Node e 10 test Deno. Il controllo dei tipi delle due Edge Functions è riuscito. Il caricamento del frontend sulla porta 3000 è stato verificato all'interno del Cloud. L'anteprima privata richiede l'aggiunta della porta 3000 in **Modifica ambiente → Anteprime HTTP**.
- Restano da verificare su un backend isolato i flussi autenticati, la separazione RLS per due utenti, il Copilot con un modello gratuito, gli ordini paper end-to-end e la copertura di eventi e trimestrali. Verificare anche la disponibilità dello schema del Portfolio nel backend di collaudo, poiché le tabelle wallet non sono definite nelle migrazioni versionate.

### Backend isolato leggero

L'immagine Postgres dello stack Supabase completo ha esaurito lo storage Docker `vfs` anche dopo la pulizia selettiva e l'esclusione dei servizi opzionali. Per il collaudo è stato avviato uno stack locale composto da PostgreSQL 17 Alpine, GoTrue e PostgREST, con schema base e migrazioni del repository. Il frontend di prova usa questo backend sullo stesso origin. Il gateway dati è eseguito separatamente in Deno e valida la sessione con GoTrue.

- Verificati due account temporanei. In Chromium sono riusciti login, apertura del workspace e logout. Via REST sono riusciti persistenza dopo un nuovo login e CRUD del proprietario. Il secondo account non vede, modifica o cancella le righe del primo. INSERT con proprietario altrui e trasferimento della proprietà tramite UPDATE sono respinti.
- RLS verificata su `journals` e `copilot_daily_reports` con le migrazioni pubblicate. Il Portfolio è stato verificato solo contro [lo schema isolato di collaudo](tests/fixtures/local-wallet.sql), perché il repository non include lo schema Wallet distribuito. Questa fixture è fuori dalle migrazioni e va applicata esclusivamente a database di test nuovi.
- La preview locale autenticata ha ottenuto HTTP 200 da Yahoo e BLS con payload effettivi. Coinbase e SEC hanno restituito 502 in quel campione. Una richiesta al gateway senza sessione ha restituito 401. Il modello Copilot e il flusso Paper Trading con quotazioni fresche devono ancora essere collaudati end-to-end.
