"use strict";
const t=require("node:test"),a=require("node:assert/strict"),R=require("../scripts/read-propline-consensus.cjs"),V=require("../scripts/v5-propline-context.cjs"),C=require("../src/propline-consensus.cjs"),{createHash}=require("node:crypto");
const sha=b=>createHash("sha256").update(b).digest("hex"),enc=x=>Buffer.from(JSON.stringify(x)),at="2026-12-20T22:45:00Z",game="2026-12-21T02:00:00Z",fresh="2026-12-20T22:42:00Z",h="a".repeat(64),j="b".repeat(64);
const o={sport:"NHL",eventId:"2026020584",startAt:game,market:"powerPlayPoints",line:.5,team:"SEA",playerId:"12345",period:"full_game",asOf:at};
function fixture(sourceAt=fresh){
 const e={sport:"NHL",eventId:o.eventId,startAt:game,observedAt:sourceAt,identityProofs:[h,j],teams:[{homeAway:"home",code:"COL",aliases:["Colorado Avalanche"]},{homeAway:"away",code:"SEA",aliases:["Seattle Kraken"]}],roster:[{playerId:"12345",name:"Test Skater",team:"SEA",position:"C"}]};
 const outcomes=[["Over",-120],["Under",110]].map(([name,price])=>({name,price,point:.5,description:"Test Skater",player_id:"nhl:12345",player_team:"Seattle Kraken",last_seen_at:sourceAt}));
 const g={id:"provider-game",sport_key:"hockey_nhl",commence_time:game,live:false,home_team:"Colorado Avalanche",away_team:"Seattle Kraken",bookmakers:["draftkings","fanduel"].map(key=>({key,markets:[{key:"player_power_play_points",period:null,line_type:"alternate",last_update:sourceAt,suspended_at:null,outcomes:structuredClone(outcomes)}]}))};
 const rows=C.normalize([g],"NHL",[e],[],at).rows,m=new Map(),archive={read:async k=>m.get(k)??null};
 function put(slot,retainedAt,rowsOverride=rows,observedAt=sourceAt){
  const k=R.path("NHL",slot),raw=enc([g]),sourceDigest=sha(raw),doc=enc({kind:"restricted_propline_sportsbook_odds_v1",sport:"NHL",sourceUrl:C.endpoint("NHL"),sourceDigest,sourceRights:"internal_modeling_only",observedAt,rows:rowsOverride}),digest=sha(doc);
  m.set(k+"/receipt.json",enc({kind:"restricted_propline_sportsbook_odds_receipt_v1",digest,retainedAt}));m.set(k+"/"+digest+".json",doc);m.set(k+"/raw-"+sourceDigest+".json",raw);
  return {k,sourceDigest};
 }
 return {m,archive,rows,put};
}
t("missing, future, stale and invalid historical receipt clocks are distinguishable without retroactive admission",async()=>{
 const f=fixture(),clock="2026-12-20T22:45:00Z";
 const missing=await V.lookup(f.archive,[o]);a.equal(missing.diagnostics.unavailable,1);a.equal(missing.diagnostics.receiptChecks.NHL.slot_missing,4);
 f.put(at,"2026-12-20T22:46:00Z");f.put("2026-12-20T22:30:00Z","2026-12-20T22:00:00Z");
 const bad=await V.lookup(f.archive,[o]);a.equal(bad.diagnostics.retained,0);a.equal(bad.diagnostics.receiptChecks.NHL.receipt_after_cutoff,1);a.equal(bad.diagnostics.receiptChecks.NHL.receipt_stale,1);a.equal(bad.diagnostics.receiptChecks.NHL.slot_missing,2);a.equal(bad.forOffer(o),null);
});
t("valid prior slot still admitted after late newest; row identity and stale data cannot be accepted",async()=>{
 const f=fixture();f.put(at,"2026-12-20T22:46:00Z");f.put("2026-12-20T22:30:00Z",at);
 const result=await V.lookup(f.archive,[o]);a.equal(result.diagnostics.retained,1);a.equal(result.diagnostics.receiptChecks.NHL.receipt_after_cutoff,1);a.equal(result.diagnostics.receiptChecks.NHL.rows_retained,2);a.equal(result.forOffer(o).bookCount,2);a.equal(result.forOffer({...o,line:1.5}),null);a.equal(result.diagnostics.offerChecks.NHL.exact_quote_matched,1);a.equal(result.diagnostics.offerChecks.NHL.exact_quote_unmatched,1);
 f.put(at,at,f.rows.map(x=>({...x,sourceUpdatedAt:"2026-12-20T22:00:00Z"})));const stale=await V.lookup(f.archive,[o]);a.equal(stale.diagnostics.retained,0);a.equal(stale.diagnostics.receiptChecks.NHL.row_quote_stale,2);
});
t("corrupt raw or normalized receipt fails closed and exposes only fixed reason codes",async()=>{
 const f=fixture(),{k,sourceDigest}=f.put(at,at);f.m.set(k+"/raw-"+sourceDigest+".json",Buffer.from("restricted test data"));const bad=await V.lookup(f.archive,[o]);
 a.equal(bad.forOffer(o),null);a.equal(bad.diagnostics.receiptChecks.NHL.raw_digest_invalid,1);a.ok(!JSON.stringify(bad.diagnostics).includes("restricted test data"));
 const m=fixture();m.m.set(R.path("NHL",at)+"/receipt.json",Buffer.from("private invalid JSON"));const invalid=await V.lookup(m.archive,[o]);a.equal(invalid.diagnostics.receiptChecks.NHL.invalid_json,1);a.equal(invalid.diagnostics.retained,0);a.ok(!JSON.stringify(invalid.diagnostics).includes("private invalid JSON"));
});

t("quarter-hour crossed odds capture still exposes an exact same-clock two-sided quote before the unchanged 30-minute cutoff",async()=>{
 const sourceAt="2026-12-20T22:15:01Z",f=fixture(sourceAt),slot="2026-12-20T22:00:00Z";
 f.put(slot,"2026-12-20T22:15:03Z");
 const result=await V.lookup(f.archive,[o]);
 a.equal(result.forOffer(o)?.bookCount,2);a.equal(result.diagnostics.retained,1);
 const stale=fixture("2026-12-20T22:14:59Z");
 stale.put(slot,"2026-12-20T22:15:03Z");
 const held=await V.lookup(stale.archive,[o]);a.equal(held.forOffer(o),null);
 const late=fixture(sourceAt);late.put(slot,"2026-12-20T22:45:01Z");
 a.equal((await V.lookup(late.archive,[o])).forOffer(o),null);
});

t("a verified newer empty odds snapshot cannot revive the boundary quote",async()=>{
 const f=fixture("2026-12-20T22:15:01Z");
 f.put("2026-12-20T22:00:00Z","2026-12-20T22:15:03Z");
 f.put(at,at,[],at);
 a.equal((await V.lookup(f.archive,[o])).forOffer(o),null);
});

t("equivalent offer clocks consume one capped archive lookup and retain the next distinct cutoff",async()=>{
 const f=fixture();f.put("2026-12-20T22:30:00Z","2026-12-20T22:43:00Z");
 const equivalent={...o,asOf:"2026-12-20T14:45:00-08:00"},older={...o,asOf:"2026-12-20T22:44:00Z"};
 const result=await V.lookup(f.archive,[o,equivalent,older],g=>g.asOf,{limit:2});
 a.equal(result.diagnostics.candidateClocks,2);a.equal(result.diagnostics.omittedByLimit,0);a.equal(result.diagnostics.requested,2);
 for(const offer of [o,equivalent,older])a.equal(result.forOffer(offer)?.bookCount,2);
 a.equal(result.forOffer(equivalent).observedAt,equivalent.asOf);
});

t("verified receipts distinguish exact offer rejection stages without changing matching",async()=>{
 const f=fixture();f.put(at,at);
 const result=await V.lookup(f.archive,[o]);
 a.equal(result.forOffer(o).bookCount,2);
 for(const change of [{eventId:"other"},{playerId:"wrong"},{market:"assists"},{line:1.5},{period:"first_period"},{startAt:"2026-12-21T03:00:00Z"}])a.equal(result.forOffer({...o,...change}),null);
 a.deepEqual(result.diagnostics.offerStages.NHL,{matched:1,event_unmatched:1,player_team_unmatched:1,market_unmatched:1,line_unmatched:1,offer_contract:1,clock_or_receipt_unverified:1});
 a.equal(result.diagnostics.offerChecks.NHL.exact_quote_unmatched,6);
});


t("distinct cutoffs in one archive quarter share the bounded read rather than starving nearby exact clocks",async()=>{
 const f=fixture();f.put("2026-12-20T22:30:00Z","2026-12-20T22:43:00Z");
 const clocks=["2026-12-20T22:44:59Z","2026-12-20T22:44:00Z","2026-12-20T22:43:30Z","2026-12-20T22:42:59Z"];
 const offers=clocks.map(asOf=>({...o,asOf}));
 const reads=new Map(),archive={read:async(k,...args)=>{reads.set(k,(reads.get(k)??0)+1);return f.archive.read(k,...args);}};
 const result=await V.lookup(archive,offers,g=>g.asOf,{limit:1});
 a.equal(result.diagnostics.candidateClocks,4);
 a.equal(result.diagnostics.candidateQuarterHours,1);
 a.equal(result.diagnostics.requested,4);
 a.equal(result.diagnostics.omittedByLimit,0);
 a.equal(result.forOffer(offers[0])?.bookCount,2);
 a.equal(result.forOffer(offers[1])?.bookCount,2);
 a.equal(result.forOffer(offers[2])?.bookCount,2);
 a.equal(result.forOffer(offers[3]),null); // receipt retained later than this exact cutoff
 a.ok([...reads.values()].every(n=>n===1));
 a.ok(result.diagnostics.reusedArchiveReads>0);
});

t("reuse never extends newest-empty supersession or 30-minute exact-cutoff freshness",async()=>{
 const f=fixture("2026-12-20T22:15:00Z");f.put("2026-12-20T22:15:00Z","2026-12-20T22:15:03Z");
 const offers=["2026-12-20T22:44:58Z","2026-12-20T22:44:59Z","2026-12-20T22:45:01Z"].map(asOf=>({...o,asOf}));
 const result=await V.lookup(f.archive,offers,g=>g.asOf,{limit:2});
 a.equal(result.forOffer(offers[0])?.bookCount,2);
 a.equal(result.forOffer(offers[1])?.bookCount,2);
 a.equal(result.forOffer(offers[2]),null);
 const empty=fixture("2026-12-20T22:15:00Z");empty.put("2026-12-20T22:15:00Z","2026-12-20T22:15:03Z");
 empty.put("2026-12-20T22:30:00Z","2026-12-20T22:43:00Z",[],"2026-12-20T22:42:00Z");
 const held=await V.lookup(empty.archive,offers,g=>g.asOf,{limit:2});
 a.equal(held.forOffer(offers[0]),null);
 a.equal(held.forOffer(offers[1]),null);
});

t("quarter budget and exact-clock budget remain bounded for dense and distinct clocks",async()=>{
 const f=fixture(),base=Date.parse("2026-12-20T22:44:00Z");
 const offers=Array.from({length:8},(_,i)=>({...o,asOf:new Date(base-i*1000).toISOString()}));
 offers.push({...o,asOf:"2026-12-20T22:29:00Z"});
 const result=await V.lookup(f.archive,offers,g=>g.asOf,{limit:1});
 a.equal(result.diagnostics.candidateClocks,9);
 a.equal(result.diagnostics.candidateQuarterHours,2);
 a.equal(result.diagnostics.requestedQuarterHours,1);
 a.equal(result.diagnostics.requested,4);
 a.equal(result.diagnostics.omittedByLimit,5);
 a.equal(result.diagnostics.physicalArchiveReads,4);
 a.equal(result.diagnostics.reusedArchiveReads,12);
});
