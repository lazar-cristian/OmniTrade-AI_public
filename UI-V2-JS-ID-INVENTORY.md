# UI v2 JavaScript ID inventory

Baseline inventory captured before the redesign. Preserve these IDs or update every
dependent JavaScript reference when moving their elements.

There are 163 literal IDs referenced through `getElementById` or ID selectors in
`index.html`, `app.js`, and `auth.js`. `modaleAnnulla` and `modaleConferma` are
created dynamically by the modal helper and are not present in the initial HTML.

```text
academyGlossary, academyStrategies, academyStrategiesGrid, accountEmail, accountExperienceLevel, accountLevelHint, accountNewPassword, aiBuilderPrompt, analysisJournalWrap, authBtnText, authEmail, authExperienceLevel, authExperienceWrap, authGate, authMessaggio, authPassword, authPasswordWrap, authSubmitBtn, authTabs, backtestHorizon, backtestRiskPerTrade, btnDailyDebrief, btnGeneraStrategiaAI, btnMarketAIAnalysis, btnPushDeviceToggle, btnPushTest, btnSalva, btnTodayBriefing, builderLibraryStatus, chatBox, chatInput, copilotDialog, copilotResponseLevel, costiOperativi, customSessionEnd, customSessionFields, customSessionStart, dailyDebriefOutput, dailyDebriefPanel, diarioWrap, equityCanvas, esameCoscienza, flowScoreOutput, glossarioGrid, homeFocusActions, homeFocusGoal, homeFocusProfileHint, homePortfolioStatus, homeRegimeScore, homeRegimeStatus, homeRegimeTitle, investingNewsWrap, investingUltimoAggiornamento, journalDirection, journalEntryPrice, journalEntryTime, journalExitPrice, journalPnl, journalResult, journalRiskReward, journalSaveButton, journalStopLoss, journalTakeProfit, journalTradeForm, kpiDeviazione, kpiDisciplina, kpiErroreFrequente, kpiExpectancy, kpiMaxDrawdown, kpiPnl, kpiPnlDisciplinato, kpiPnlPersoErrori, kpiPrezzo, kpiProfitFactor, kpiRR, kpiRecoveryFactor, kpiVolume, marketAIAnalysisOutput, marketAnalysisAsset, marketRegimeBanner, marketplaceListWrap, modaleAnnulla, modaleConferma, movImporto, movNota, movTipo, newsUltimoAggiornamento, notificheKeywords, notificheSoloKeywords, notificheSuono, orderBookAssenteMsg, orderBookAssenteTicker, orderBookPanel, orderBookSymbolLabel, orderBookWrap, outputConsole, paperAperteCount, paperLeverage, paperPnlRealizzato, paperPosizioniWrap, paperQty, paperQuoteStatus, paperSaldo, paperTicker, particleCanvas, posDirezione, posNota, posPrezzo, posQuantita, posRR, posTicker, posizioniAperteWrap, pushDevicesList, pushPermissionStatus, regimeAllocazione, regimeAzione, regimeBtc, regimeDescrizione, regimeDxy, regimeSp500, regimeTitolo, regimeVix, regimeYield, rr, savedStrategiesSelect, savedStrategyVersionSelect, segAcademy, segmentedModalita, sessionAnalysisResults, sessionFilter, sidebarEl, sidebarOverlay, soglia, storicoWrap, stratAsset, stratCategoria, stratChangelog, stratDescrizione, stratNome, stratPublic, stratTimeframe, thenDirezione, thenStopLoss, thenTakeProfit, ticker, tickerTapeInner, timeframe, timeframeCustom, toastContainer, todayBriefingOutput, togglePwBtn, traderMemoryOutput, traderMemoryPanel, tvNewsTimeline, tvSymbolInfo, tvTechAnalysis, tvVolumeChart, view-dashboard, view-news, visualRulesContainer, volTicker, volumeStatsWrap, vwapDataStatus
```

The view wrappers are resolved dynamically as `view-${viewId}` by `switchView`.
Baseline view IDs: `dashboardHome`, `portafoglio`, `market-analysis`, `volumetrica`,
`news`, `dashboard`, `builder`, `diario`, `regime`, `marketplace`, `papertrading`,
`integrations`, `glossario`, and `account`.

Phase 2 adds market-bar and feature-control IDs without changing the baseline IDs:
`marketBar`, `marketBarRegime`, `marketBarVix`, `marketBarVixChange`,
`marketBarDxy`, `marketBarDxyChange`, `marketBarYield`, `marketBarYieldChange`,
`marketBarBtc`, `marketBarBtcChange`, `marketBarTime`, `marketBarRegimeStatus`,
`flowScorePanel`, `navMarketplace`, `navIntegrations`, and `marketplaceShareOption`.

Hidden features remain reversible in `FEATURES` in `app.js`:
`flowScore: false`, `marketplace: false`, and `integrations: false`.

The Oggi view adds `todayHeading`, `homeKpiOpenPositions`, `homeOpenPositionsWrap`,
and `homeNextSteps`; the open-positions table is rendered in both Oggi and Diario.

The Diario views add tab/panel IDs `diaryTabPositions`, `diaryTabHistory`,
`diaryTabJournal`, `diaryTabStatistics`, `diaryPanelPositions`, `diaryPanelHistory`,
`diaryPanelStatistics`, and `diaryDemoBanner`; `positionEntryDetails` contains the
existing wallet-position inputs without changing their storage or IDs.

The Strategie view adds `savedStrategiesList` for the existing personal strategy
archive; strategy records and version history continue using the existing Supabase tables.
