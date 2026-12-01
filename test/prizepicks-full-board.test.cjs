'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { capture, approvedOneTimeContext, approvedUncappedContext, approvedPinContext, planPinned } = require('../scripts/prizepicks-full-board.cjs');
const AT = '2026-12-02T14:00:00.000Z', SOURCE = '2026-12-02T13:59:00.000Z';
const makeRow = (league, id, tier) => ({ league, id, tier, status: 'active', source: 'prizepicks', private: 'never_public' });
function fixture({ change, counts = [2, 1, 0], balance = 180, unit = 'requests', creditBalance = null, locked = false, approve = true, once = false, allowanceOnly = false, pinned = false, at = AT, source = SOURCE } = {}) {
  const calls = [];
  return { calls, async run() { return capture({
    key: 'test-secret', approveRequests: approve, oneTimeApproved: once, providerAllowanceOnly: allowanceOnly, pinnedReplay: pinned, clock: () => at, unlocked: () => !locked, pause: async () => {},
    coverage: async () => ({ status: 'authenticated_independent_metadata', chargedCredits: null,
      quota: { remainingRequests: balance, remainingCredits: creditBalance, usageUnit: unit, resetAt: '2027-01-01T00:00:00Z' },
      traditionalSportRows: ['NBA','NHL','NFL'].map((code, i) =>
        ({ code, freshnessVerified: true, offers: counts[i], sourceStatus: 'fresh', observedAt: source })) }),
    client: async (path, options) => {
      const url = new URL(path), league = url.searchParams.get('league'), cursor = url.searchParams.get('cursor');
      calls.push({ url, options });
      const doc = { meta: { mode: 'live', source_status: 'fresh', observed_at: source, next_cursor: null },
        data: league === 'NFL' ? [] : [makeRow(league, cursor ? 'next' : 'first', cursor ? 'demon' : 'standard')] };
      if (league === 'NHL') doc.data[0].tier = 'goblin';
      if (league === 'NBA' && cursor === null) doc.meta.next_cursor = 'next';
      const headers = { 'X-Usage-Unit': 'requests', 'X-Requests-Remaining': String(balance - calls.length), 'X-Credits-Cost': '0' };
      if (pinned) { doc.meta.as_of = url.searchParams.get('as_of'); for (const row of doc.data) row.observed_at = source; }
      if (creditBalance!==null && unit==='credits') {
        const cost=Math.ceil(Number(url.searchParams.get('limit'))/100);
        headers['X-Usage-Unit']='credits';
        headers['X-Credits-Cost']=String(cost);
        headers['X-Credits-Remaining']=String(creditBalance-calls.reduce((n,x)=>n+Math.ceil(Number(x.url.searchParams.get('limit'))/100),0));
      }
      change?.({ doc, league, cursor, headers });
      return new Response(JSON.stringify(doc), { headers });
    }
  }); } };
}
test('walks all three leagues with identical filters and no market, tier or time exclusions', async () => {
  const f = fixture(), { receipt, boards } = await f.run();
  assert.equal(receipt.status, 'complete_provider_boards');
  assert.deepEqual(f.calls.map(x => [...x.url.searchParams.values()]), [
    ['NBA','compact','1000','active'], ['NBA','compact','1000','active','next'],
    ['NHL','compact','1000','active'], ['NFL','compact','1000','active']]);
  assert.deepEqual(boards.NBA.map(r => r.id), ['first','next']);
  assert.equal(receipt.boards[0].tierCounts.demon, 1);
  assert.equal(receipt.boards[1].tierCounts.goblin, 1);
  assert.equal(receipt.boards[2].status, 'verified_empty_provider_board');
  assert.doesNotMatch(JSON.stringify(receipt), /never_public|test-secret/);
  assert.equal(receipt.remainingRequestsAfter, 176);
});
test('no projections on coverage-only, the November lock, unverified plan, or protected reserve', async () => {
  for (const [input, status] of [[{approve:false}, 'coverage_only'], [{locked:true}, 'november_quota_lock'],
    [{unit:'credits'}, 'request_quota_unverified'], [{balance:102}, 'protected_reserve']]) {
    const f = fixture(input), { receipt, boards } = await f.run();
    assert.equal(receipt.status, status); assert.equal(f.calls.length, 0); assert.deepEqual(boards, {});
  }
});
test('invalid NBA traversals release no NBA rows and leave other leagues independently checkable', async () => {
  for (const [mutate, expected] of [
    [d => { d.meta.observed_at = AT; }, 'provider_refresh_during_pagination'],
    [d => { d.meta.next_cursor = 'next'; }, 'invalid_or_repeated_cursor'],
    [d => { delete d.meta.next_cursor; }, 'invalid_or_repeated_cursor'],
    [d => { d.data[0].id = 'first'; }, 'invalid_scope_or_duplicate_offer'],
    [d => { d.data[0].league = 'NFL'; }, 'invalid_scope_or_duplicate_offer'],
    [d => { d.meta.source_status = 'partial'; }, 'source_not_fresh_or_invalid'],
    [d => { d.data.push(makeRow('NBA','unexpected','standard')); }, 'same_snapshot_coverage_count_mismatch']
  ]) {
    const { receipt, boards } = await fixture({
      change: ({ doc, league, cursor }) => { if (league === 'NBA' && cursor) mutate(doc); }
    }).run();
    assert.equal(receipt.status, 'incomplete_provider_boards'); assert.equal(receipt.boards[0].status, expected);
    assert.equal(boards.NBA, undefined); assert.equal(boards.NHL.length, 1);
  }
});
test('nonzero charge or unverified request consumption stops all further requests', async () => {
  const f = fixture({change: ({ headers }) => { headers['X-Credits-Cost'] = '10'; }});
  const { receipt, boards } = await f.run();
  assert.equal(f.calls.length, 1); assert.deepEqual(boards, {});
  assert.deepEqual(receipt.boards.map(b => b.status), [
    'projection_quota_unverified','stopped_after_provider_error','stopped_after_provider_error']);
});
test('unbounded cursors cannot exhaust the protected allowance', async () => {
  let id = 0;
  const f = fixture({change: ({ doc, league }) => {
    if (league === 'NBA') { doc.meta.next_cursor = 'page_' + (++id); doc.data[0].id = doc.meta.next_cursor; }
  }});
  const { receipt, boards } = await f.run();
  assert.equal(receipt.boards[0].status, 'pagination_cap');
  assert.equal(receipt.boards[0].attempts, 12);
  assert.equal(boards.NBA, undefined);
  assert.equal(f.calls.length, 14);
});
const nov = { once: true, at: '2026-11-27T15:00:00Z', source: '2026-11-27T14:59:00Z', balance: 100, locked: true };
test('one-time exception is confined to the approved Pacific date and push workflow', async () => {
  const env = { PRIZEPICKS_ONCE: '2026-11-27-20-80', GITHUB_EVENT_NAME: 'push',
    GITHUB_REF: 'refs/heads/main', GITHUB_RUN_ATTEMPT: '1',
    GITHUB_WORKFLOW_REF: 'Thedarkwillow/nhl-betting-platform1/.github/workflows/prizepicks-full-board-once-20261127.yml@refs/heads/main' };
  assert.equal(approvedOneTimeContext(env, nov.at), true);
  assert.equal(approvedOneTimeContext(env, '2026-11-28T07:59:59Z'), true);
  assert.equal(approvedOneTimeContext(env, '2026-11-28T08:00:00Z'), false);
  for (const key of Object.keys(env)) assert.equal(approvedOneTimeContext({ ...env, [key]: '' }, nov.at), false);
  const good = await fixture(nov).run();
  assert.equal(good.receipt.status, 'complete_provider_boards');
  assert.equal(good.receipt.protectedRequestReserve, 80);
  assert.equal(good.receipt.maxProjectionRequests, 20);
  assert.equal((await fixture({ ...nov, balance: 82 }).run()).receipt.status, 'protected_reserve');
  assert.equal((await fixture({ ...nov, counts: [11000,10000,0] }).run()).receipt.status, 'estimated_requests_above_cap');
  assert.equal((await fixture({once:true}).run()).receipt.status, 'one_time_authorization_expired');
});
test('one-time request accounting never proceeds past 20 requests or below its 80 reserve', async () => {
  let id = 0;
  const f = fixture({ ...nov, change: ({doc}) => {
    doc.meta.next_cursor = 'page_' + (++id); doc.data[0] ??= makeRow('NFL','next','standard');
    doc.data[0].id = doc.meta.next_cursor;
  }});
  const {receipt, boards} = await f.run();
  assert.equal(receipt.projectionAttempts, 20);
  assert.equal(f.calls.length, 20);
  assert.equal(receipt.remainingRequestsAfter, 80);
  assert.deepEqual(boards, {});
});
test('the dated allowance-only mode has no project cap, reserve or league page ceiling', async () => {
  const env = { PRIZEPICKS_ONCE: '2026-11-27-provider-quota', GITHUB_EVENT_NAME: 'push',
    GITHUB_REF: 'refs/heads/main', GITHUB_RUN_ATTEMPT: '1',
    GITHUB_WORKFLOW_REF: 'Thedarkwillow/nhl-betting-platform1/.github/workflows/prizepicks-full-board-provider-quota-20261127.yml@refs/heads/main' };
  assert.equal(approvedUncappedContext(env, nov.at), true);
  assert.equal(approvedUncappedContext({ ...env, GITHUB_RUN_ATTEMPT: '2' }, nov.at), false);
  assert.equal(approvedUncappedContext({ ...env, GITHUB_WORKFLOW_REF: env.GITHUB_WORKFLOW_REF.replace('provider-quota', 'once') }, nov.at), false);
  assert.equal(approvedUncappedContext(env, '2026-11-28T08:00:00Z'), false);
  let n = 0;
  const f = fixture({ ...nov, once:false, allowanceOnly:true, balance:23, counts:[23,0,0], change:({doc,league}) => {
    if (league === 'NBA') {
      doc.meta.next_cursor = ++n < 21 ? 'p' + n : null;
      doc.data[0].id = 'row' + n;
    } else if (league === 'NHL') doc.data = [];
  }});
  const result = await f.run();
  assert.equal(result.receipt.maxProjectionRequests, null);
  assert.equal(result.receipt.protectedRequestReserve, 0);
  assert.equal(result.receipt.projectionAttempts, 23);
  assert.equal(result.receipt.remainingRequestsAfter, 0);
  // The matched coverage count guard still prevents claiming the NBA board.
  assert.equal(result.receipt.boards[0].status, 'same_snapshot_coverage_count_mismatch');
  assert.deepEqual(Object.keys(result.boards), ['NHL', 'NFL']);
});
test('a source refresh discards the earlier pages and retries that league after the others', async () => {
  let n = 0;
  const f = fixture({ ...nov, once:false, allowanceOnly:true, change:({doc,league}) => {
    if (league === 'NBA' && ++n >= 2) doc.meta.observed_at = nov.at;
  }});
  const {boards,receipt} = await f.run();
  assert.equal(receipt.status, 'complete_provider_boards');
  assert.equal(receipt.boards[0].restarts, 1);
  assert.equal(f.calls.map(x => x.url.searchParams.get('league')).join(','), 'NBA,NBA,NHL,NFL,NBA,NBA');
  assert.equal(boards.NBA.length, 2);
});
test('allowance-only mode does not call projections on a credit plan or at zero balance', async () => {
  for (const change of [{unit:'credits'}, {balance:0}]) {
    const f = fixture({ ...nov, once:false, allowanceOnly:true, ...change });
    const { receipt } = await f.run();
    assert.equal(receipt.projectionAttempts, 0);
    assert.equal(f.calls.length, 0);
  }
});
test('pinned recovery holds one cutoff for all pages even as the live timestamp advances', async () => {
  const env = { PRIZEPICKS_ONCE: '2026-11-27-pinned-quota', GITHUB_EVENT_NAME: 'push', GITHUB_REF: 'refs/heads/main',
    GITHUB_RUN_ATTEMPT: '1',
    GITHUB_WORKFLOW_REF: 'Thedarkwillow/nhl-betting-platform1/.github/workflows/prizepicks-full-board-pinned-20261127.yml@refs/heads/main' };
  assert.equal(approvedPinContext(env,nov.at),true);
  assert.equal(approvedPinContext({...env,GITHUB_RUN_ATTEMPT:'2'},nov.at),false);
  const f=fixture({...nov, once:false, allowanceOnly:true, pinned:true, change:({doc,cursor})=>{
    if(cursor) doc.meta.observed_at=nov.at;
    for(const row of doc.data) row.selections=[{available:true,tier:row.tier}];
  }});
  const {receipt,boards}=await f.run();
  assert.equal(receipt.status,'complete_provider_boards');
  assert.equal(receipt.captureMode,'fixed_time_provider_board');
  assert.equal(receipt.boards[0].tierCounts.demon,1);
  for(const {url} of f.calls){
    assert.equal(url.pathname,'/api/v1/board');
    assert.equal(url.searchParams.get('as_of'),receipt.boardAsOf);
    assert.equal(url.searchParams.get('limit'),'200');
    assert.equal(url.searchParams.has('status'),false);
    assert.equal(url.searchParams.has('view'),false);
  }
  assert.equal(boards.NBA.length,2);
});
test('pinned mode favors complete league coverage within provider quota and rejects bad pins',async()=>{
  const [a,b,c]=[{estimatedPages:47,coverageCount:9200},{estimatedPages:20,coverageCount:3900},{estimatedPages:30,coverageCount:5800}];
  assert.deepEqual(planPinned([a,b,c],81),[a,c,b]);
  assert.deepEqual(planPinned([a,b,c],97),[a,b,c]);
  const f=fixture({...nov, once:false, allowanceOnly:true, pinned:true, change:({doc,league,cursor})=>{
    if(league==='NBA'&&cursor) doc.meta.as_of=nov.at;
  }});
  const {receipt,boards}=await f.run();
  assert.equal(receipt.boards[0].status,'source_not_fresh_or_invalid');
  assert.equal(boards.NBA,undefined);
});

test('credit plan uses remaining credits, explicit compact charges and reduced final page limits', async()=>{
 const f=fixture({unit:'credits',creditBalance:4});
 const {receipt,boards}=await f.run();
 assert.equal(receipt.status,'complete_provider_boards');
 assert.equal(receipt.creditsCharged,4);
 assert.equal(receipt.remainingCreditsAfter,0);
 assert.equal(receipt.remainingRequestsBefore,null);
 assert.deepEqual(f.calls.map(x=>x.url.searchParams.get('limit')),['100','100','100','100']);
 assert.equal(boards.NBA.length,2);
});
test('credit plan defers whole scopes that cannot fit the authenticated allowance', async()=>{
 const f=fixture({unit:'credits',creditBalance:2,counts:[6000,1,0]});
 const {receipt,boards}=await f.run();
 assert.equal(receipt.boards[0].status,'credit_budget_scope_deferred');
 assert.deepEqual(Object.keys(boards),['NHL','NFL']);
 assert.equal(receipt.creditsCharged,2);
 assert.equal(receipt.status,'incomplete_provider_boards');
});
test('credit accounting mismatch stops immediately without publishing offers', async()=>{
 const f=fixture({unit:'credits',creditBalance:5,change:({headers})=>{headers['X-Credits-Cost']='2';}});
 const {receipt,boards}=await f.run();
 assert.equal(receipt.boards[0].status,'projection_credit_quota_unverified');
 assert.equal(f.calls.length,1);
 assert.deepEqual(boards,{});
});
test('credit mode never starts projections without approval or verified spendable credit', async()=>{
 for(const input of [{approve:false,creditBalance:100},{creditBalance:0},{creditBalance:null}]){
  const f=fixture({unit:'credits',...input}); await f.run(); assert.equal(f.calls.length,0);
 }
});
