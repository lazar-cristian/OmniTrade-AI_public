const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const app=fs.readFileSync(path.join(__dirname,'../app.js'),'utf8');
const quote=app.slice(app.indexOf('const marketQuoteCache'),app.indexOf('let vwapRealtimeInterval'));
const intelligence=app.slice(app.indexOf('const briefingWatchlist'),app.indexOf('async function generaBriefingGiornaliero'));
const {parseBlsCalendar, briefingMarketObservation, buildMarketBriefing, briefingDailyMetrics, briefingCorrelation, parseNvidiaFilings, previousCalendarSnapshot}=new Function(quote+intelligence+';return {parseBlsCalendar,briefingMarketObservation,buildMarketBriefing,briefingDailyMetrics,briefingCorrelation,parseNvidiaFilings,previousCalendarSnapshot};')();
const ics=(date, title='Consumer Price Index')=>'BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nSUMMARY:'+title+'\r\nDTSTART;TZID=America/New_York:'+date+'\r\nEND:VEVENT\r\nEND:VCALENDAR';
test('BLS UTC conversion in winter and summer',()=>{
  for(const [date,expected] of [['20261210T083000','2026-12-10T13:30:00.000Z'],['20260710T083000','2026-07-10T12:30:00.000Z']]){
    const time=Date.parse(expected); assert.equal(parseBlsCalendar(ics(date),time-1000)[0].time,time);
  }
});
test('BLS excludes past events and events beyond 72h',()=>{
  const time=Date.parse('2026-12-10T13:30:00Z');
  assert.equal(parseBlsCalendar(ics('20261210T083000'),time+1000).length,0);
  assert.equal(parseBlsCalendar(ics('20261210T083000'),time-73*3600000).length,0);
  assert.throws(()=>parseBlsCalendar('<html>failure</html>'));
});
test('watchlist uses previous session not same-day close',()=>{
  const now=Date.now();
  const data={chart:{result:[{meta:{regularMarketPrice:110,regularMarketTime:now/1000,currency:'USD',exchangeTimezoneName:'UTC'},timestamp:[(now-86400000)/1000,now/1000],indicators:{quote:[{close:[100,108]}]}}]}};
  assert.ok(Math.abs(briefingMarketObservation(data,'SPX',now).change-10)<1e-8);
});
test('complete factual briefing with no AI and unavailable sources',()=>{
  const out=buildMarketBriefing({assets:[{label:'SPX',unavailable:true}],results:[{source:'BLS',ok:false,items:[]},{source:'BCE',ok:false,items:[]}]},null);
  for(const expected of ['MARKET REGIME','WATCHLIST','EVENTI CRITICI','COMUNICATI UFFICIALI','RISCHI','SPX: dato non disponibile','Calendario BLS non disponibile','BCE: fonte non disponibile'])assert.ok(out.includes(expected));
});
test('BLS real timezone identifier and alternate official provenance reach briefing', () => {
  const now=Date.parse('2026-12-09T12:00:00Z');
  const raw=ics('20261210T083000').replace('America/New_York','US-Eastern')
    .replace('BEGIN:VEVENT','X-OMNITRADE-SOURCE:BLS-MONTHLY-LIST\r\nBEGIN:VEVENT');
  const items=parseBlsCalendar(raw,now);
  assert.deepEqual(items,[{title:'Consumer Price Index',time:Date.parse('2026-12-10T13:30:00Z'),source:'BLS, calendario mensile'}]);
  assert.match(buildMarketBriefing({assets:[],results:[{source:'BLS',ok:true,items}]},null,now),
    /14:30.*Consumer Price Index.*BLS, calendario mensile/);
});
test('calendar with unreadable timezone is not labeled as an empty schedule', () => {
  assert.throws(()=>parseBlsCalendar(ics('20261210T083000').replace('America/New_York','Unknown-zone')), /senza date leggibili/);
});
test('calendar rejects invalid dates and unreadable payloads', () => {
  const now = Date.parse('2026-03-01T00:00:00Z');
  assert.throws(() => parseBlsCalendar(ics('20260230T083000'), now));
  assert.throws(() => parseBlsCalendar(ics('malformed'), now));
});
test('calendar treats a valid cancelled release as absent', () => {
  const now = Date.parse('2026-12-10T00:00:00Z');
  const cancelled = ics('20261210T083000').replace('END:VEVENT', 'STATUS:CANCELLED\r\nEND:VEVENT');
  assert.deepEqual(parseBlsCalendar(cancelled, now), []);
});
test('daily metrics require recent completed closes and report sample volatility', () => {
  const day = 86400000;
  const start = Date.UTC(2026, 9, 1);
  const sessions = Array.from({length:21}, (_, i) => ({
    day:new Date(start + i * day).toISOString().slice(0, 10),
    time:start + i * day,
    close:100 + i
  }));
  const now = start + 21 * day;
  const metrics = briefingDailyMetrics(sessions, now);
  assert.ok(Math.abs(metrics.momentum - 20) < 1e-10);
  assert.equal(metrics.returns.size, 20);
  assert.ok(metrics.volatility > 0);
  assert.equal(briefingDailyMetrics(sessions.slice(1), now), null);
  assert.equal(briefingDailyMetrics(sessions, now + 8 * day), null);
});
test('correlation uses shared return intervals and rejects insufficient alignment', () => {
  const first = new Map(Array.from({length:12}, (_, i) => ['interval-' + i, i]));
  const second = new Map([...first].map(([interval, value]) => [interval, -value]));
  second.set('unmatched-weekend', 999);
  assert.deepEqual(briefingCorrelation(first, second), {value:-1,count:12});
  assert.equal(briefingCorrelation(first, new Map([...second].slice(0, 9))), null);
  assert.equal(briefingCorrelation(first, new Map([...first].map(([interval]) => [interval, 0]))), null);
});
test('SEC filings link to the original and exclude future or irrelevant records', () => {
  const now = Date.parse('2026-12-06T14:00:00Z');
  const recent = {
    form: ['8-K', '4', '10-Q', '8-K'],
    acceptanceDateTime: ['2026-12-05T13:00:00Z', '2026-12-05T13:00:00Z',
      '2026-12-07T13:00:00Z', '2026-12-01T13:00:00Z'],
    accessionNumber: ['0001045810-26-000001','0001045810-26-000002',
      '0001045810-26-000003','0001045810-26-000004']
  };
  const filings = parseNvidiaFilings(JSON.stringify({filings:{recent}}), now);
  assert.equal(filings.length, 1);
  assert.equal(filings[0].url, 'https://www.sec.gov/Archives/edgar/data/1045810/000104581026000001/0001045810-26-000001-index.htm');
  assert.throws(() => parseNvidiaFilings('{}', now));
});
test('calendar outage retains only previously verified upcoming events', () => {
  const now = Date.parse('2026-12-09T12:00:00Z');
  const hour = 3600000;
  const items = [
    {source:'BLS', title:'Expired', time:now-hour},
    {source:'BLS', title:'CPI', time:now+hour},
    {source:'BLS', title:'Outside window', time:now+73*hour}
  ];
  const storage = verifiedAt => ({getItem: () => JSON.stringify({verifiedAt, items})});
  const saved = previousCalendarSnapshot(storage(now-hour), 'bls', now);
  assert.deepEqual(saved.items, [items[1]]);
  assert.equal(previousCalendarSnapshot(storage(now-25*hour), 'bls', now), null);
  const briefing = buildMarketBriefing({assets:[],results:[{source:'BLS',ok:true,cached:true,...saved}]},null,now);
  assert.match(briefing, /Eventi conservati dalla verifica/);
  assert.match(briefing, /CPI/);
  assert.doesNotMatch(briefing, /Outside window|Expired/);
});
test('briefing classifies intermarket direction only with recent observations', () => {
  const now = Date.parse('2026-12-09T12:00:00Z');
  const assets = [['SPX', 1], ['NDX', 2], ['DXY', -0.5]].map(([label, change]) =>
    ({label, change, price:100, currency:'USD', source:'Yahoo Finance', quotedAt:now-1000}));
  const briefing = buildMarketBriefing({assets,results:[]}, null, now);
  assert.match(briefing, /coerente con lo scenario rialzista/);
  assert.match(briefing, /Ribassista:/);
  assert.match(briefing, /Neutrale:/);
  assets[0].quotedAt = now - 3600000;
  assert.match(buildMarketBriefing({assets,results:[]}, null, now), /Scenario corrente non classificabile/);
});
test('deterministic Copilot ranks only recent observations and cites sources', () => {
  const block = app.slice(app.indexOf('function riepilogoForzaRelativa'),app.indexOf('async function inviaInChat'));
  const summary = new Function('briefingTime',block+'; return riepilogoForzaRelativa;')(()=>'12:00');
  const now=Date.parse('2026-12-07T12:00:00Z');
  const assets = [
    {label:'SPX',change:1,source:'Yahoo Finance',quotedAt:now-1000},
    {label:'NDX',change:2,source:'Yahoo Finance',quotedAt:now-1000},
    {label:'Vecchio',change:50,quotedAt:now-960000}
  ];
  const text=summary({assets},now);
  assert.match(text,/NDX: \+2\.00% · Yahoo Finance · 12:00/);
  assert.ok(text.indexOf('NDX')<text.indexOf('SPX'));
  assert.doesNotMatch(text,/Vecchio/);
  assert.match(summary({assets:assets.slice(0,1)},now),/non disponibile/);
});
