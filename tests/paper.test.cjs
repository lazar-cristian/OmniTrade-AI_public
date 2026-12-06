const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const app=fs.readFileSync(require('node:path').join(__dirname,'../app.js'),'utf8');
const code=app.slice(app.indexOf('const PAPER_FEE'),app.indexOf('let paperState=newPaperState'));
const {paperFill,paperCloseCalc,paperFunds,newPaperState}=new Function('const quotaUtilizzabilePaper=q=>q.fresh===true;'+code+';return {paperFill,paperCloseCalc,paperFunds,newPaperState};')();
test('long and short slippage is adverse at both ends',()=>{
  assert.ok(paperFill(100,'long')>100);assert.ok(paperFill(100,'short')<100);
  assert.ok(paperFill(100,'long',true)<100);assert.ok(paperFill(100,'short',true)>100);
});
test('closed P&L includes both fees and leveraged quantity',()=>{
  const p={prezzoIngresso:100,quantita:2,leva:5,direzione:'long',commissione:0.5};
  const c=paperCloseCalc(p,110);
  assert.ok(Math.abs(c.gross-(c.exit-100)*10)<1e-9);
  assert.ok(Math.abs(c.net-(c.gross-c.exitFee-0.5))<1e-9);
});
test('margin reserved and missing quotes never produce false equity',()=>{
  const state=newPaperState();state.posizioni=[{ticker:'BTC-USD',prezzoIngresso:100,quantita:2,leva:5,direzione:'long',commissione:0.5}];
  assert.equal(paperFunds(state,new Map()).margin,200);
  assert.equal(paperFunds(state,new Map()).equity,null);
  assert.ok(paperFunds(state,new Map([['BTC-USD',{price:100,fresh:true}]])).available<99800);
});
