const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const app=fs.readFileSync(require('node:path').join(__dirname,'../app.js'),'utf8');
const code=app.slice(app.indexOf('const PAPER_FEE'),app.indexOf('let paperState=newPaperState'));
const {paperFill,paperCloseCalc,paperFunds,newPaperState}=new Function('const quotaUtilizzabilePaper=q=>q.fresh===true;'+code+';return {paperFill,paperCloseCalc,paperFunds,newPaperState};')();
test('long and short slippage is adverse at both ends',()=>{
  const quote = {bid:99,ask:101};
  assert.ok(paperFill(quote,'long')>101);
  assert.ok(paperFill(quote,'short')<99);
  assert.ok(paperFill(quote,'long',true)<99);
  assert.ok(paperFill(quote,'short',true)>101);
});
test('closed P&L includes both fees and leveraged quantity',()=>{
  const p={prezzoIngresso:100,quantita:2,leva:5,direzione:'long',commissione:0.5};
  const c=paperCloseCalc(p,{bid:110,ask:111});
  assert.ok(Math.abs(c.gross-(c.exit-100)*10)<1e-9);
  assert.ok(Math.abs(c.net-(c.gross-c.exitFee-0.5))<1e-9);
});
test('margin reserved and missing quotes never produce false equity',()=>{
  const state=newPaperState();state.posizioni=[{ticker:'BTC-USD',prezzoIngresso:100,quantita:2,leva:5,direzione:'long',commissione:0.5}];
  assert.equal(paperFunds(state,new Map()).margin,200);
  assert.equal(paperFunds(state,new Map()).equity,null);
  assert.ok(paperFunds(state,new Map([['BTC-USD',{price:100,bid:99,ask:101,fresh:true}]])).available<99800);
});

test('paper entry points execute against the spread and persist realized P&L', async () => {
  const quoteCode = app.slice(app.indexOf('const marketQuoteCache'), app.indexOf('let vwapRealtimeInterval'));
  const paperCode = app.slice(app.indexOf('const PAPER_FEE'), app.indexOf('function aggiornaStatoQuotaPaper'));
  const fixture = {price:'100',bid:'99',ask:'101',time:new Date().toISOString()};
  const storage = new Map();
  const inputs = {paperTicker:'BTC-USD',paperQty:'2',paperLeverage:'1'};
  const noOp = () => {};
  const run = new Function(
    'assert', 'fixture', 'localStorage', 'document', 'sb', 'crypto', 'toast',
    'aggiornaStatoQuotaPaper', 'aggiornaTabellaPaperTrading',
    `const fetchConFallback = async () => ({ok:true,json:async () => fixture});
    ${quoteCode}
    ${paperCode}
    return (async () => {
      await eseguiOrdinePaper('long');
      const position = paperState.posizioni[0];
      assert.equal(position.entryAsk, 101);
      assert.ok(position.prezzoIngresso > 101);
      await chiudiPosizionePaper(position.id);
      assert.equal(paperState.posizioni.length, 0);
      const closed = paperState.storico[0];
      assert.equal(closed.exitBid, 99);
      assert.ok(closed.prezzoUscita < 99);
      assert.ok(Math.abs((paperState.saldo - 100000) - closed.pnlNetto) < 1e-8);
      marketQuoteCache.clear();
      delete fixture.ask;
      await eseguiOrdinePaper('short');
      assert.equal(paperState.posizioni.length, 0);
    })();`
  );
  await run(
    assert, fixture,
    {getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value)},
    {getElementById: id => ({value:inputs[id]})},
    {auth:{getSession:async () => ({data:{session:{user:{id:'fixture'}}}})}},
    require('node:crypto'), noOp, noOp, noOp
  );
  const saved = JSON.parse(storage.get('omnitrade_paper_v2_fixture'));
  assert.equal(saved.storico.length, 1);
  assert.equal(saved.posizioni.length, 0);
});
