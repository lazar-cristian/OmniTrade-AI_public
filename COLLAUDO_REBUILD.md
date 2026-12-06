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
