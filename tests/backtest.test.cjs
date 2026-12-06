const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const app=fs.readFileSync(require('node:path').join(__dirname,'../app.js'),'utf8');
const normal=app.slice(app.indexOf('function normalizzaCandeleStoriche'),app.indexOf('async function ottieniSerieMercato'));
const core=app.slice(app.indexOf('function validateBuilderStrategy'),app.indexOf('function calcolaMetricheBacktest'));
const {normalizzaCandeleStoriche,calcolaBacktestVWAP,matchesBuilderRule,builderSignals,validateBuilderStrategy}=new Function('const candelaNellaSessione=()=>true;'+normal+core+';return {normalizzaCandeleStoriche,calcolaBacktestVWAP,matchesBuilderRule,builderSignals,validateBuilderStrategy};')();
const metricsBlock = app.slice(app.indexOf('function calcolaMetricheBacktest'), app.indexOf('function stimaRiskOfRuin'));
const { confrontoBenchmarkBacktest, calcolaMetricheBacktest } = new Function(
  metricsBlock + ';return {confrontoBenchmarkBacktest,calcolaMetricheBacktest};'
)();
const settings={soglia:1,rr:2,sessione:'ALL',commissione:0};
const candle=(time,open,high,low,close,vwap=100)=>({time,open,high,low,close,vwap,volume:10,session:'a'});
test('reject invalid and duplicate OHLC and never fabricate open',()=>{
 const x=normalizzaCandeleStoriche([3,1,1,2,4],{open:[10,10,10,null,10],high:[11,11,11,11,9],low:[9,9,9,9,9],close:[10,10,10,10,10],volume:[1,1,1,1,1]});
 assert.deepEqual(x.candles.map(c=>c.time),[1,3]);assert.equal(x.discarded,3);
});
test('entry at next open, not signal close, conservative stop',()=>{
 const c=[candle(1,95,96,94,95),candle(2,96,101,93,98),candle(3,98,99,97,98)];
 const r=calcolaBacktestVWAP(c,settings);
 assert.equal(r.trades[0].entry,96);assert.equal(r.trades[0].entryTime,2);
 assert.match(r.trades[0].reason,/stop conservativo/);assert.equal(r.trades[0].netR,-1);
});
test('gap beyond target cancels pending mean reversion entry',()=>{
 const r=calcolaBacktestVWAP([candle(1,95,96,94,95),candle(2,101,103,100,101)],settings);
 assert.equal(r.trades.length,0);
});
test('builder honors both operators, crossings and all rules',()=>{
 const strategy={regole_if:[{indicatore:'VWAP_DEV',operatore:'GREATER',valore:1,sessione:'ALL'},{indicatore:'VWAP_DEV',operatore:'LESS',valore:2,sessione:'ALL'}],gestione_then:{direzione:'contrarian',take_profit:'VWAP',stop_loss:'1R'}};
 const c=[candle(1,95,96,94,95),candle(2,96,101,93,98),candle(3,98,99,97,98)];
 assert.equal(calcolaBacktestVWAP(c,{...settings,strategy}).trades.length,0);
 assert.equal(matchesBuilderRule({indicatore:'VWAP_DEV',operatore:'CROSSES',valore:2},{VWAP_DEV:3},{VWAP_DEV:1}),true);
 assert.equal(matchesBuilderRule({indicatore:'VWAP_DEV',operatore:'CROSSES',valore:2},{VWAP_DEV:3},{VWAP_DEV:null}),false);
});
test('volume ratio uses only twenty prior candles',()=>{
 const c=Array.from({length:21},(_,i)=>candle(i+1,100,101,99,100));c[20].volume=30;
 const x=builderSignals(c);assert.equal(x[19].VOLUME_TICK,null);assert.equal(x[20].VOLUME_TICK,3);
});
test('unsupported combinations are not silently substituted',()=>{
 assert.throws(()=>validateBuilderStrategy({regole_if:[{indicatore:'VWAP_DEV',operatore:'GREATER',valore:1,sessione:'ALL'}],gestione_then:{direzione:'trend',take_profit:'VWAP',stop_loss:'1R'}}));
});
test('a known opening target takes precedence over a later stop in that bar',()=>{
 const r=calcolaBacktestVWAP([candle(60,95,96,94,95),candle(120,96,98,95,96),candle(180,101,103,92,95)],{...settings,intervalSeconds:60});
 assert.equal(r.trades[0].exit,100);
 assert.equal(r.trades[0].reason,'target in apertura');
 assert.equal(r.trades[0].netR,2);
});
test('a stop gapped in the opening fills at the worse opening price',()=>{
 const r=calcolaBacktestVWAP([candle(60,95,96,94,95),candle(120,96,98,95,96),candle(180,92,102,91,96)],{...settings,intervalSeconds:60,commissione:.1});
 assert.equal(r.trades[0].exit,92);
 assert.equal(r.trades[0].reason,'stop in apertura');
 assert.ok(Math.abs(r.trades[0].netR-(-2-(96+92)*.001/2))<1e-10);
});
test('a missing intraday candle cancels the entry and resets the indicator lookback',()=>{
 const c=[candle(60,95,96,94,95),candle(180,96,101,95,96)];
 const r=calcolaBacktestVWAP(c,{...settings,intervalSeconds:60});
 assert.equal(r.trades.length,0);
 assert.equal(r.gapCount,1);
 const lookback=Array.from({length:21},(_,i)=>candle((i+1+(i===20?1:0))*60,100,101,99,100));
 assert.equal(builderSignals(lookback,60).at(-1).VOLUME_TICK,null);
});
test('a position carried through a data hole is liquidated at the first observed opening',()=>{
 const r=calcolaBacktestVWAP([candle(60,95,96,94,95),candle(120,96,98,95,96),candle(240,97,103,92,95)],{...settings,intervalSeconds:60});
 assert.equal(r.trades[0].exit,97);
 assert.match(r.trades[0].reason,/buco nei dati/);
});
test('engine rejects duplicate or out-of-order input before running indicators',()=>{
 const a=candle(60,95,96,94,95),b=candle(120,96,98,95,96);
 for(const rows of [[b,a],[a,a]]) assert.throws(()=>calcolaBacktestVWAP(rows,settings),/ordine temporale/);
});
const barCutoff=app.slice(app.indexOf('function intervalloBacktestSecondi'),app.indexOf('async function eseguiBacktestDaDati'));
const {intervalloBacktestSecondi,candeleCompletateBacktest}=new Function(barCutoff+';return {intervalloBacktestSecondi,candeleCompletateBacktest};')();
test('a completed final bar is included only with a provider timestamp or later bar as proof',()=>{
 const tf=intervalloBacktestSecondi('1m');
 const series={fetchedAt:300000,candles:[{time:60},{time:120},{time:180}],meta:{observedThrough:239}};
 assert.deepEqual(candeleCompletateBacktest(series,tf).map(x=>x.time),[60,120]);
 assert.deepEqual(candeleCompletateBacktest({...series,meta:{observedThrough:240}},tf).map(x=>x.time),[60,120,180]);
 assert.deepEqual(candeleCompletateBacktest({...series,meta:{}},tf).map(x=>x.time),[60,120]);
 assert.deepEqual(candeleCompletateBacktest({...series,fetchedAt:179000,meta:{observedThrough:240}},tf).map(x=>x.time),[60]);
 assert.equal(intervalloBacktestSecondi('1h'),3600);
 assert.equal(intervalloBacktestSecondi('1d'),0);
});
test('dashboard runs the engine on closed historical data and exposes assumptions',async()=>{
 const entry=app.slice(app.indexOf('async function eseguiBacktestDaDati('),app.indexOf('async function lanciaAzione('));
 const consoleBox={innerHTML:'',textContent:''};
 let result;
 const dependencies={
  document:{getElementById:()=>consoleBox},UI_COLORS:{accent:'#000'},intervalloBacktestSecondi,candeleCompletateBacktest,
  leggiParametri:()=>({...settings,rischioPerTrade:1,orizzonteMonteCarlo:25,sessionePersonalizzata:{}}),
  ottieniSerieMercato:async()=>({candles:[candle(60,95,96,94,95),candle(120,96,98,95,96),candle(180,101,103,92,95)],fetchedAt:250000,meta:{timezone:'UTC',observedThrough:239}}),
  renderVwapMarketData:()=>{},renderGraficiBacktest:(_series,r)=>{result=r},
  chiaveConfigurazioneBacktest:()=>'test',escapeHtml:String,calcolaBacktestVWAP,
  calcolaMetricheBacktest,confrontoBenchmarkBacktest,stimaRiskOfRuin:()=>null,
  formattaOraMercato:String,analizzaSessioniBacktest:()=>[],analizzaOreBacktest:()=>[],aggiornaStepperStrategie:()=>{}
 };
 const run=new Function(...Object.keys(dependencies),'let vwapCurrentSeries,vwapBacktestConfigKey;'+entry+';return eseguiBacktestDaDati;')(...Object.values(dependencies));
 await run('BTC-USD','1m',1,2);
 assert.equal(result.trades[0].reason,'fine storico');
 assert.equal(result.trades[0].exitTime,120);
 assert.match(consoleBox.innerHTML,/2 candele considerate chiuse/);
 assert.match(consoleBox.innerHTML,/interruzioni intraday: 0/);
 assert.match(consoleBox.innerHTML,/spread storico, slippage variabile/);
 assert.match(consoleBox.innerHTML,/Buy and hold sullo stesso strumento/);
 await run('BTC-USD','1d',1,2);
 assert.match(consoleBox.textContent,/solo su timeframe intraday/);
});
test('backtest comparison applies fees and compounds trade risk, with a zero equity floor', () => {
  const prices = [{open:100,close:102},{open:102,close:110}];
  const trades = [{netR:2},{netR:-1}];
  const result = confrontoBenchmarkBacktest(prices,trades,1,1);
  assert.ok(Math.abs(result.strategy - 0.98) < 1e-10);
  assert.ok(Math.abs(result.benchmark - (110 * 0.99 / 101 - 1) * 100) < 1e-10);
  assert.equal(confrontoBenchmarkBacktest(prices,[{netR:-15},{netR:2}],10,0).strategy,-100);
  assert.equal(calcolaMetricheBacktest(trades,0).sharpe,null);
  assert.ok(Number.isFinite(calcolaMetricheBacktest(Array.from({length:20},(_,i)=>trades[i%2]),0).sharpe));
});

test('OR and sequence change real engine entries without evaluating both events on the same candle', () => {
  const candles=[
    candle(1,94,96,93,95), candle(2,98,100,97,99), candle(3,101,103,100,102),
    candle(4,101,105,100,104), candle(5,104,106,103,105)
  ];
  const strategy={
    regole_if:[
      {indicatore:'VWAP_DEV',operatore:'GREATER',valore:4,sessione:'ALL'},
      {indicatore:'VWAP_DEV',operatore:'LESS',valore:1.5,sessione:'ALL'}
    ],
    gestione_then:{direzione:'long',take_profit:'RR_2',stop_loss:'1R'}
  };
  const run = mode => calcolaBacktestVWAP(candles,{...settings,strategy:{...strategy,condition_mode:mode,sequence_bars:3}});
  assert.equal(run('AND').trades.length,0);
  assert.equal(run('OR').trades[0].entryTime,2);
  assert.equal(run('SEQUENCE').trades[0].entryTime,3);
  assert.equal(run('SEQUENCE').trades[0].entry,101);
});

test('versioned JSON round trip preserves execution and rejects unsupported rules', () => {
  const block = app.slice(app.indexOf('function parseStrategyDocument'),app.indexOf('async function caricaFileStrategia'));
  const ticker = app.slice(app.indexOf('function yahooMarketSymbol'),app.indexOf('function verifyYahooChart'));
  const parse = new Function('validateBuilderStrategy','intervalloBacktestSecondi',
    ticker + block + ';return parseStrategyDocument;')(validateBuilderStrategy,intervalloBacktestSecondi);
  const strategy = {
    schema_version:1,nome:'Sequenza',categoria:'Custom',asset:'BTC-USD',timeframe:'7m',condition_mode:'SEQUENCE',sequence_bars:3,
    regole_if:[
      {indicatore:'VWAP_DEV',operatore:'GREATER',valore:4,sessione:'ALL'},
      {indicatore:'VWAP_DEV',operatore:'LESS',valore:1.5,sessione:'ALL'}
    ],
    gestione_then:{direzione:'long',take_profit:'RR_2',stop_loss:'1R'}
  };
  const candles=[
    candle(1,94,96,93,95), candle(2,98,100,97,99), candle(3,101,103,100,102),
    candle(4,101,105,100,104), candle(5,104,106,103,105)
  ];
  const imported = parse(JSON.stringify(strategy));
  assert.deepEqual(calcolaBacktestVWAP(candles,{...settings,strategy:imported}),
    calcolaBacktestVWAP(candles,{...settings,strategy}));
  assert.throws(() => parse(JSON.stringify({...strategy, schema_version:2})),/Versione/);
  assert.throws(() => parse(JSON.stringify({...strategy, trailing_stop:1})),/Campo non supportato/);
});
