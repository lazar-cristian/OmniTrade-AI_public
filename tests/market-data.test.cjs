// Run: node --test tests/market-data.test.cjs
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const source = fs.readFileSync(path.join(__dirname, '../app.js'), 'utf8');
const code = source.slice(source.indexOf('const marketQuoteCache'), source.indexOf('let vwapRealtimeInterval'));
const { normalizzaQuota, quotaYahoo, quotaCoinbase, quotaUtilizzabilePaper } = new Function(code + ';return {normalizzaQuota,quotaYahoo,quotaCoinbase,quotaUtilizzabilePaper};')();
test('spot quote expires after 60 seconds', () => {
  const now = Date.now();
  const q = quotaCoinbase({price:'100.5',bid:'100',ask:'101',time:new Date(now-1000).toISOString()});
  assert.equal(q.price,100.5);
  assert.equal(q.source,'Coinbase Exchange');
  assert.equal(quotaUtilizzabilePaper(q,now),true);
  assert.equal(quotaUtilizzabilePaper(q,now+61000),false);
});
test('Yahoo quote remains indicative, not executable', () => {
  const q = quotaYahoo({chart:{result:[{meta:{regularMarketPrice:100,regularMarketTime:Date.now()/1000,currency:'USD'}}]}});
  assert.equal(q.freshness,'indicative');
  assert.equal(quotaUtilizzabilePaper(q),false);
});
test('invalid future, zero and negative timestamps rejected', () => {
  const now = Date.now();
  for(const quotedAt of [NaN,0,-1,now+10000]) assert.throws(()=>normalizzaQuota({price:100,quotedAt},now));
});
test('daily candle without market quote cannot become executable', () => {
  assert.throws(()=>quotaYahoo({chart:{result:[{timestamp:[Date.now()/1000],indicators:{quote:[{close:[100]}]}}]}}));
});
test('old quote retains original observation time', () => {
  const now = Date.now();
  const q = normalizzaQuota({price:100,quotedAt:now-3600000,kind:'indicative'},now);
  assert.equal(q.freshness,'stale');
  assert.equal(q.quotedAt,now-3600000);
});
test('paper requires valid bid and ask, including after quote cache normalization', () => {
  const now = Date.now();
  const ticker = {price:'100',time:new Date(now).toISOString()};
  for (const spread of [{}, {bid:101,ask:99}, {bid:0,ask:101}, {bid:99,ask:Infinity}]) {
    assert.equal(quotaUtilizzabilePaper(quotaCoinbase({...ticker,...spread}), now), false);
  }
  const cached = normalizzaQuota(quotaCoinbase({...ticker,bid:'99',ask:'101'}),now);
  assert.equal(cached.bid,99);
  assert.equal(cached.ask,101);
  assert.equal(quotaUtilizzabilePaper(cached,now),true);
});
test('historical data shares an in-flight request and preserves force refresh', async () => {
  const historical = source.slice(source.indexOf('const historicalChartCache'), source.indexOf('async function requestYahooChart'));
  let count = 0;
  const load = new Function('requestYahooChart', historical + '; return fetchYahooChart;')(async () => {
    count++;
    return {chart:{result:[{timestamp:[123]}]}};
  });
  const a = load('SPX', '1d', '3mo');
  const b = load('SPX', '1d', '3mo');
  assert.deepEqual(await a, await b);
  await load('SPX', '1d', '3mo');
  assert.equal(count, 1);
  await load('SPX', '1d', '3mo', {force:true});
  assert.equal(count, 2);
});
test('quote cache preserves source timestamps and labels only declared delay', () => {
  const now = Date.now();
  const q = normalizzaQuota({
    price:100, quotedAt:now-1000, fetchedAt:now-500, kind:'indicative',
    symbol:'GC=F', instrumentType:'FUTURE', declaredDelayMinutes:15
  },now);
  assert.equal(q.dataStatus,'DELAYED');
  assert.equal(q.instrumentType,'FUTURE');
  assert.equal(normalizzaQuota(q,now+200).fetchedAt,now-500);
  assert.equal(normalizzaQuota(q,now+900001).dataStatus,'STALE');
  assert.equal(normalizzaQuota({...q,marketState:'CLOSED'},now).dataStatus,'MARKET_CLOSED');
  assert.equal(normalizzaQuota({...q,declaredDelayMinutes:null},now).dataStatus,'INDICATIVE');
});

test('Yahoo history rejects a mismatched symbol or interval and never maps spot gold to a proxy', () => {
  const block = source.slice(source.indexOf('function yahooMarketSymbol'), source.indexOf('async function requestYahooChart'));
  const { yahooMarketSymbol, verifyYahooChart } = new Function(block + ';return {yahooMarketSymbol,verifyYahooChart};')();
  assert.throws(() => yahooMarketSymbol('GOLD-USD'), /Oro spot/);
  assert.throws(() => yahooMarketSymbol(''), /simbolo/);
  assert.equal(yahooMarketSymbol('gc=f'), 'GC=F');
  const response = {chart:{result:[{meta:{symbol:'BTC-USD', dataGranularity:'60m'}}]}};
  assert.throws(() => verifyYahooChart(response,'GC=F','1h'), /Simbolo/);
  assert.throws(() => verifyYahooChart(response,'BTC-USD','15m'), /Timeframe/);
  assert.equal(verifyYahooChart(response,'BTC-USD','1h'),response);
});

test('custom bars aggregate OHLCV only from complete contiguous source bars', () => {
  const block = source.slice(source.indexOf('function aggregateCryptoCandles'),source.indexOf('async function ottieniSerieMercato'));
  const aggregate = new Function(block + ';return aggregateCryptoCandles;')();
  const bars = Array.from({length:6}, (_, i) =>
    ({time:86400+i*60,open:10+i,close:11+i,high:12+i,low:9+i,volume:2,hasVolume:true}));
  const result = aggregate(bars,60,180,86700);
  assert.deepEqual(result,[{time:86400,open:10,close:13,high:14,low:9,volume:6}]);
  assert.deepEqual(aggregate(bars.filter((_,i)=>i!==1),60,180,86700),[]);
  bars[1].hasVolume = false;
  assert.deepEqual(aggregate(bars,60,180,86700),[]);
});

test('late chart-library failure leaves the current symbol error intact', async () => {
  const block = source.slice(source.indexOf('const vwapChartUpdates'),source.indexOf('function renderVwapMarketData'));
  const elements = new Map([
    ['vwapPriceChart',{isConnected:true}],
    ['vwapDataStatus',{textContent:'Oro spot non disponibile'}]
  ]);
  let rejectLibrary;
  const library = new Promise((_,reject) => { rejectLibrary=reject; });
  const {renderVwapChart,svuotaGraficoMercato} = new Function('document','caricaChartJs','vwapChartInstances',
    block.replace('    vwapBacktestConfigKey = null;','') + ';return {renderVwapChart,svuotaGraficoMercato};')(
    {getElementById:id=>elements.get(id)},()=>library,{});
  renderVwapChart('vwapPriceChart','line',[],[]);
  svuotaGraficoMercato();
  rejectLibrary(Error('CDN unavailable'));
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(elements.get('vwapDataStatus').textContent,'Oro spot non disponibile');
});
