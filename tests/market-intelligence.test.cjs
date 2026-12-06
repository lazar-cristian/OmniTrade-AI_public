const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const app=fs.readFileSync(path.join(__dirname,'../app.js'),'utf8');
const quote=app.slice(app.indexOf('const marketQuoteCache'),app.indexOf('let vwapRealtimeInterval'));
const intelligence=app.slice(app.indexOf('const briefingWatchlist'),app.indexOf('async function generaBriefingGiornaliero'));
const {parseBlsCalendar, briefingMarketObservation, buildMarketBriefing}=new Function(quote+intelligence+';return {parseBlsCalendar,briefingMarketObservation,buildMarketBriefing};')();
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
