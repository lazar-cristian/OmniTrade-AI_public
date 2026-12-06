const {test}=require('node:test');const assert=require('node:assert/strict');const fs=require('fs');const app=fs.readFileSync(require('path').join(__dirname,'../app.js'),'utf8');
const code=app.slice(app.indexOf('function journalClosingValues'),app.indexOf('function chiudiTradeJournal'));
const close=new Function(code+';return journalClosingValues')();
test('journal close derives outcome from actual net pnl',()=>{assert.deepEqual(close(100,-8),{exit_price:100,pnl:-8,result:'loss'});assert.equal(close(100,0).result,'breakeven');assert.equal(close(100,1).result,'win');});
test('journal close rejects invalid prices and pnl',()=>{assert.throws(()=>close(0,1));assert.throws(()=>close(1,Infinity));assert.throws(()=>close(NaN,1));});
test('portfolio pagination reads full archive',async()=>{const rows=Array.from({length:1001},(_,id)=>({id}));const sb={from:()=>({select:()=>({eq:()=>({order:()=>({order:()=>({range:async(a,b)=>({data:rows.slice(a,b+1)})})})})})})};const code=app.slice(app.indexOf('async function loadPortfolioRows'),app.indexOf('let portfolioRequestId'));const load=new Function('sb',code+';return loadPortfolioRows')(sb);assert.equal((await load('wallet','date','demo')).length,1001);});

const helpers = app.slice(app.indexOf('function recordedNumber'), app.indexOf('function aggiornaDashboardPortfolio'));
const { portfolioPnl, portfolioUsdQuote, recordedNumber } = new Function(
    helpers + ';return {portfolioPnl,portfolioUsdQuote,recordedNumber};'
)();

test('portfolio P&L applies correct long/short signs and rejects corrupted records', () => {
    assert.equal(portfolioPnl('long', '110', '112', '2.5'), 5);
    assert.equal(portfolioPnl('short', '110', '112', '2.5'), -5);
    assert.equal(portfolioPnl('short', 100, 100, 1), 0);
    for (const bad of [null, '', '  ', '100 USD', Infinity, true, '0', '-1']) {
        assert.throws(() => portfolioPnl('long', bad, 20, 2));
    }
    assert.throws(() => portfolioPnl('unknown', 10, 20, 2));
    assert.throws(() => portfolioPnl('long', 1, Number.MAX_VALUE, 2));
});

test('portfolio refuses stale, unknown-currency and non-USD prices', () => {
    const quote = {price:100,freshness:'fresh',currency:'USD'};
    assert.equal(portfolioUsdQuote(quote), true);
    assert.equal(portfolioUsdQuote({...quote,freshness:'indicative'}), true);
    for (const invalid of [null, {...quote,currency:'EUR'}, {...quote,currency:undefined},
        {...quote,freshness:'stale'}, {...quote,freshness:undefined}, {...quote,price:0}]) {
        assert.equal(portfolioUsdQuote(invalid), false);
    }
});

const journalHelpers = app.slice(app.indexOf('function journalHasRealizedPnl'), app.indexOf('let journalRequestId'));
const loadJournal = sb => new Function('sb','recordedNumber', journalHelpers + ';return {loadJournalRows,journalHasRealizedPnl};')(sb,recordedNumber);
function journalClient(rows, failOffset) {
    return {from:table=>{
        assert.equal(table,'journals');
        return {select:()=>({order:(first,options)=>{
            assert.equal(first,'entry_time');
            assert.equal(options.ascending,false);
            return {order:second=>{
                assert.equal(second,'id');
                return {range:async(a,b)=>a===failOffset?{error:new Error('access denied')}:{data:rows.slice(a,b+1)}};
            }};
        }})};
    }};
}
test('journal loads all pages with a stable sort and rejects partial archives on error', async () => {
    const rows = Array.from({length:1100},(_,id)=>({id}));
    assert.deepEqual(await loadJournal(journalClient(rows)).loadJournalRows(), rows);
    await assert.rejects(loadJournal(journalClient(rows,500)).loadJournalRows(),/access denied/);
});
test('journal metrics count valid realized P&L, including genuine break-even', () => {
    const {journalHasRealizedPnl} = loadJournal(null);
    assert.equal(journalHasRealizedPnl({result:'breakeven',pnl:'0'}),true);
    assert.equal(journalHasRealizedPnl({result:'win',pnl:'12.3'}),true);
    for(const trade of [{result:'open',pnl:10},{pnl:10},{result:'loss',pnl:' '},{result:'loss',pnl:null}]) {
        assert.equal(journalHasRealizedPnl(trade),false);
    }
});
