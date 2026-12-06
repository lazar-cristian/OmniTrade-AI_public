const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const app=fs.readFileSync(require('node:path').join(__dirname,'../app.js'),'utf8');
const normal=app.slice(app.indexOf('function normalizzaCandeleStoriche'),app.indexOf('async function ottieniSerieMercato'));
const core=app.slice(app.indexOf('function validateBuilderStrategy'),app.indexOf('function calcolaMetricheBacktest'));
const {normalizzaCandeleStoriche,calcolaBacktestVWAP,matchesBuilderRule,builderSignals,validateBuilderStrategy}=new Function('const candelaNellaSessione=()=>true;'+normal+core+';return {normalizzaCandeleStoriche,calcolaBacktestVWAP,matchesBuilderRule,builderSignals,validateBuilderStrategy};')();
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
