# Strategie OmniTrade

Compila i campi nel Builder oppure incolla un oggetto JSON in **Configurazione JSON**. Puoi anche aprire un file .json. Seleziona **Carica nel Builder**, rivedi i parametri e poi esegui il backtest. Una proposta AI compare nell’editor e non cambia la strategia corrente finché non la carichi.

Le bozze importate partono come copie private. Usa **Salva** per aggiungere una revisione ed **Esporta** per scaricare il JSON. Caricare una versione e salvare crea una nuova revisione. L’archiviazione conserva revisioni e collegamenti. L’eliminazione richiede conferma, rimuove le revisioni e lascia i risultati dei backtest esistenti senza il riferimento alla strategia.

## Esempio caricabile

```json
{
  "schema_version": 1,
  "nome": "Deviazione e rientro BTC",
  "categoria": "Mean Reversion",
  "asset": "BTC-USD",
  "timeframe": "15m",
  "condition_mode": "SEQUENCE",
  "sequence_bars": 10,
  "regole_if": [
    { "indicatore": "VWAP_DEV", "operatore": "GREATER", "valore": 1.5, "sessione": "ALL" },
    { "indicatore": "VWAP_DEV", "operatore": "LESS", "valore": 0.5, "sessione": "ALL" }
  ],
  "gestione_then": { "direzione": "long", "take_profit": "RR_2", "stop_loss": "1R" }
}
```

La sequenza richiede una deviazione assoluta superiore all’1,5% e poi un rientro sotto lo 0,5% su una candela successiva entro la finestra. Il segnale pianifica l’ingresso all’apertura successiva, se sessione e livelli di rischio lo consentono.

| Campo | Valori e comportamento |
| --- | --- |
| Versione | 1. I documenti legacy senza versione usano AND per impostazione predefinita. |
| Combinazione | AND richiede tutte le condizioni sulla stessa candela. OR ne richiede almeno una. SEQUENCE le verifica nell’ordine, su candele distinte, e ricomincia dopo un salto intraday o un cambio di sessione della serie. |
| Finestra sequenziale | Finestra inclusiva dalla prima condizione, fino a 100 candele. |
| Indicatori | VWAP_DEV misura la deviazione assoluta dal VWAP. VOLUME_TICK misura il rapporto rispetto alle 20 candele precedenti. LIQUIDITY_SWEEP misura superamento e rientro rispetto agli estremi delle 10 candele precedenti. |
| Operatori | GREATER, LESS, CROSSES rispetto a una soglia numerica. |
| Sessioni | ALL, TOKYO, LONDON, NEW_YORK, LONDON_NY_OVERLAP. |
| Direzioni | long, short, contrarian secondo la posizione rispetto al VWAP, oppure trend alla rottura di un estremo precedente. |
| Stop e target | Stop 1R o SWING. Target VWAP, RR_2, RR_3. La direzione trend richiede un target a rapporto rischio/rendimento. |

L’aggregazione degli intervalli intraday personalizzati è limitata a serie crypto 24/7. Usa l’allineamento UTC e scarta barre incomplete, con buchi o senza dati volumetrici. Gli altri asset richiedono un intervallo nativo.

I dati storici sono indicativi. Il motore simula una posizione per volta, applica commissioni configurate e risolve i doppi tocchi OHLC dando precedenza allo stop. Pine Script, Python, formule arbitrarie, confronti fra serie, condizioni annidate, multi-timeframe, trailing, break-even e chiusure parziali restano da implementare.
