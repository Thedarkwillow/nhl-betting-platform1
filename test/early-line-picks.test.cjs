"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const P=require("../src/early-line-picks.cjs"),R=require("../scripts/early-line-picks.cjs"),W=require("../scripts/early-line-watch.cjs"),K=require("../scripts/early-line-keeper.cjs"),D=require("../scripts/discord-bot-destinations.cjs");
const {COLUMNS}=require("../src/partner-prizepicks-board.cjs"),{fromPartner}=require("../scripts/morning-paper-research.cjs");
const iso=t=>new Date(t).toISOString(),H=3600000,M=60000;
// 2026-12-26 15:00 PT, outside both protected windows.
const T=Date.parse("2026-12-26T23:00:00Z"),START=iso(T+5*H),SEEN=iso(T-40*M);
function memArchive(){const m=new Map();return {m,async putIfAbsent(k,b){if(m.has(k))return false;m.set(k,Buffer.from(b));return true;},
 async read(k,{missingOk=false}={}){if(m.has(k))return m.get(k);if(missingOk)return null;throw Error("missing "+k);}};}
const put=(arc,k,x)=>arc.putIfAbsent(k,Buffer.from(JSON.stringify(x)));
const tuple=(id,{line=2.5,tier="standard",player="p"+id,game="g1",wager="under_or_over",start=START}={})=>{
 const r={projectionId:id,providerPlayerId:player,player:"Player "+player,team:"BOS",position:"C",providerGameId:game,gameExternalId:"x",eventStartsAt:start,opponent:"TOR",market:"Shots On Goal",line,tier,
  offeredWagerTypes:wager,boardTime:SEEN,lineUpdatedAt:SEEN,status:"pre_game",inGame:false,isLive:false,eventType:"team",period:"Full",groupKey:null,combo:false};return COLUMNS.map(k=>r[k]);};
const event=(id,o={})=>({type:"new_offer",newFamily:true,at:SEEN,observedAt:SEEN,platform:"PrizePicks",sport:"NHL",offerId:id,line:o.line??2.5,startAt:o.start??START,source:tuple(id,o)});
const row=(id,p,o={})=>({platform:"PrizePicks",sport:"NHL",market:"sog",tier:o.tier??"standard",offerId:id,playerId:"n"+(o.player??id),eventId:o.game??"e1",asOf:iso(T-10*M),startAt:o.start??START,line:o.line??2.5,firstSeenAt:SEEN,lineObservedAt:SEEN,newFamily:true,afterGapMinutes:null,pHigher:{v1:p},v5Abstain:false});
const offer=e=>fromPartner("NHL",[e.source],e.observedAt,{allTiers:true})[0];
const cand=(r,e=event(r.offerId),x={})=>P.candidate(r,e,x.offer??offer(e),{now:T,qualification:x.q});
const slice=(o={})=>({model:"v1",modelRevision:P.REVISION,platform:"PrizePicks",tier:"standard",sport:"NHL",market:"sog",frozen:true,qualified:true,qualifiedOnSettledSlates:true,beatsNeutral:true,offeredLean:{rows:363,hitRate:0.5565},independentCalibration:{calibratedProbabilityApproved:false},...o});
const report=(...slices)=>({kind:"public_model_qualification_v1",slices});

test("a pick is V1's side of an unchanged opening line with a lean of ten points or more",()=>{
 const {pick}=cand(row("1",0.38));
 a.equal(pick.side,"Lower");a.equal(pick.probability,0.62);a.equal(pick.multiplier,1);a.equal(pick.firstSeenAt,SEEN);a.equal(pick.line,2.5);a.equal(pick.gate,"not_passed");
 a.equal(cand(row("1",0.6)).pick.side,"Higher");
 a.equal(cand(row("1",0.59)).reason,"lean_too_small");
 a.equal(cand({...row("1",0.38),newFamily:false}).reason,"not_an_opening_line");
 a.equal(cand({...row("1",0.38),afterGapMinutes:90}).reason,"not_an_opening_line");
 a.equal(cand({...row("1",0.38),v5Abstain:true}).reason,"player_ruled_out");
 a.equal(cand({...row("1",0.38),line:3.5}).reason,"offer_mismatch");
 a.equal(cand({...row("1",0.38),startAt:iso(T+30*M)}).reason,"starts_soon");
 a.equal(cand({...row("1",0.38),firstSeenAt:iso(T-7*H)}).reason,"too_old");
 a.equal(cand({...row("1",0.38),pHigher:{v4:0.2}}).reason,"no_forecast");
});

test("alternate sides: no Demon picks, and Goblin Lower uses the actual side tier gate",()=>{
 const g=event("1",{tier:"goblin"}),only=event("1",{tier:"goblin",wager:"over"});
 a.equal(cand(row("1",0.8,{tier:"goblin"}),g).pick.tier,"goblin");a.equal(cand(row("1",0.8,{tier:"goblin"}),g).pick.multiplier,null);
 a.equal(cand(row("1",0.3,{tier:"goblin"}),g).reason,"tier_not_enabled");
 a.equal(cand(row("1",0.3,{tier:"goblin"}),only).reason,"side_not_offered");
 const d=event("2",{tier:"demon"}),q=report(slice({tier:"goblin"}),slice({tier:"demon",qualified:false}));
 a.equal(cand(row("2",0.8,{tier:"demon"}),d).reason,"tier_not_enabled");
 const lower=cand(row("2",0.2,{tier:"demon"}),d,{q}).pick;
 a.equal(lower.tier,"goblin");a.equal(lower.gate,"record_passed");
});

test("an Underdog price must be covered by V1's own number",()=>{
 const r={...row("1",0.38),platform:"Underdog",tier:"native_variant"},e=event("1");
 const o=m=>({...offer(e),tier:"native_variant",nativeOffer:{selections:[{side:"lower",payoutMultiplier:m},{side:"higher",payoutMultiplier:1}]}});
 a.equal(cand(r,e,{offer:o(0.75)}).reason,"below_break_even");
 a.equal(cand(r,e,{offer:o(0.9)}).pick.multiplier,0.9);
 a.equal(cand(r,e,{offer:o(undefined)}).reason,"payout_unverified");
});

test("gate label: missing, unsettled, coin-flip or uncalibrated evidence is never called qualified",()=>{
 const g=(...s)=>P.gate(report(...s),slice()).status;
 a.equal(P.gate(null,slice()).status,"not_passed");
 a.equal(g(slice({qualified:false})),"not_passed");a.equal(g(slice({qualifiedOnSettledSlates:null})),"not_passed");a.equal(g(slice({beatsNeutral:false})),"not_passed");
 a.equal(g(slice({modelRevision:"0".repeat(16)})),"not_passed");a.equal(g(slice({model:"v5"})),"not_passed");
 a.equal(g(slice()),"record_passed");
 a.equal(g(slice({independentCalibration:{calibratedProbabilityApproved:true}})),"qualified");
 a.equal(P.gate(report(slice({offeredLean:{rows:35,hitRate:0.4}})),slice()).record,null);
});

test("limits: per game and tier, one pick per player, five per message, never the same offer twice",()=>{
 const p=(id,o={})=>({...cand(row(id,0.35)).pick,...o});
 const one=P.select([p("1"),p("2"),p("3"),p("4",{boardTier:"goblin",tier:"goblin"}),p("5",{boardTier:"goblin",tier:"goblin"}),p("6",{boardTier:"demon",tier:"demon",playerId:"n1"})]);
 a.deepEqual(one[0].map(x=>x.offerId),["1","4","2"]);
 const goblins=Array.from({length:8},(_,i)=>p("g"+i,{eventId:"e"+i,boardTier:"goblin",tier:"goblin",probability:0.85}));
 a.deepEqual(P.select([...goblins,p("s"),p("t",{eventId:"e2"})])[0].map(x=>x.boardTier),["standard","goblin","standard","goblin","goblin"]);
 const many=P.select(Array.from({length:9},(_,i)=>p(String(i),{eventId:"e"+i})));a.equal(many[0].length,5);
 a.equal(P.select([p("1"),p("3")],{offers:[p("1")],open:[p("1"),p("2")]}).length,0);
 const sports=P.select([p("1"),{...p("2"),sport:"NBA"},{...p("3"),platform:"Underdog"}]);a.equal(sports.length,3);
 a.equal(P.select([p("1",{probability:0.9}),p("2",{gate:"record_passed"})])[0][0].offerId,"2");
 a.deepEqual(P.select([p("1",{tier:"demon",boardTier:"goblin"}),p("2",{tier:"goblin",boardTier:"demon"}),p("3",{tier:"goblin",boardTier:"goblin"})])[0].map(x=>x.offerId),["2"]);
});

test("messages say research, show payout beside every rate and stay under Discord's limit",()=>{
 const long=Array.from({length:5},(_,i)=>({...cand(row(String(i),0.35)).pick,player:"A".repeat(30),market:"pra",record:{rows:12345,hitRate:0.55}}));
 const m=P.message(long,iso(T));a.ok(m.length<=1900,String(m.length));
 a.match(m,/Research only, not a recommendation/);a.match(m,/pays 1x, needs 54%/);a.match(m,/first seen Sat 2:20 PM PT/);
 const r=P.results("PrizePicks","2026-12-26",[{tier:"goblin",multiplier:null,outcome:"hit"},{tier:"standard",multiplier:1,outcome:"miss"},{tier:"standard",multiplier:1,outcome:"pending",pendingKind:"awaiting_final"}],{});
 a.match(r,/so far/);a.match(r,/Goblin: 1-0 \(100%, payout unknown\)/);a.match(r,/Standard: 0-1 \(0%, 0% after payout, needs 54%\)/);a.match(r,/1 waiting for official stats/);
});

async function seeded(rows,events,extra=[]){
 const arc=memArchive();await put(arc,W.eventKey("2026-12-26",0),{at:SEEN,okScopes:["PrizePicks|NHL"],events});
 await put(arc,W.eventKey("2026-12-26",1),{at:iso(T-5*M),okScopes:["PrizePicks|NHL"],events:extra});
 await put(arc,"morning/early-line-v1/2026-12-26/scores/index/0.json",{key:"morning/early-line-v1/2026-12-26/scores/x.json"});
 await put(arc,"morning/early-line-v1/2026-12-26/scores/x.json",{rows});return arc;
}
const at=t=>({now:()=>t}),frozen=arc=>JSON.parse(arc.m.get(R.frozenKey("2026-12-26",0)));

test("freeze writes picks before sending, once per offer, and drops moved lines",async()=>{
 const arc=await seeded([row("1",0.35),row("2",0.3,{game:"e2"})],[event("1"),event("2")],[{type:"line_change",platform:"PrizePicks",sport:"NHL",offerId:"2",line:3.5}]);
 const before=new Map(arc.m),r=await R.freeze(arc,at(T));
 a.equal(r.status,"picks_frozen");a.equal(r.picks,1);a.equal(r.notPicked.line_moved_or_removed,1);
 for(const [k,v] of before)a.ok(arc.m.get(k).equals(v),"never rewrites "+k);
 a.ok(!/Player/.test(JSON.stringify(r)));
 a.equal((await R.freeze(arc,at(T+M))).status,"no_new_picks");
 a.equal((await R.freeze(arc,at(Date.parse("2026-12-26T14:00:00Z")))).status,"protected_window_skip");
 a.equal((await R.freeze(arc,at(T+2*H))).notPicked.board_not_checked_recently,1);
});

test("delivery re-checks the line, fixes the message once, and grading covers exactly the confirmed picks",async()=>{
 const arc=await seeded([row("1",0.35),row("2",0.3,{game:"e2"})],[event("1"),event("2")]);await R.freeze(arc,at(T));
 await put(arc,W.eventKey("2026-12-26",2),{at:iso(T+7*M),okScopes:["PrizePicks|NHL"],events:[{type:"removed",platform:"PrizePicks",sport:"NHL",offerId:"2"}]});
 const one=await R.prepare(arc,at(T+10*M));a.equal(one.items.length,1);a.equal(one.stats.dropped,1);
 const it=one.items[0];a.equal(it.dest,"newProps");a.match(it.content,/Player p1/);a.doesNotMatch(it.content,/Player p2/);
 // A later move blocks new delivery attempts without rewriting the immutable message plan.
 await put(arc,W.eventKey("2026-12-26",3),{at:iso(T+12*M),okScopes:["PrizePicks|NHL"],events:[{type:"removed",platform:"PrizePicks",sport:"NHL",offerId:"1"}]});
 a.equal((await R.prepare(arc,at(T+20*M))).items.length,0);
 a.equal(JSON.parse(arc.m.get(R.postKey(it.id,"plan"))).content,it.content);
 a.equal((await R.prepare(arc,at(T+40*M))).items.length,0);
 const final=v=>({sport:"NHL",market:"sog",playerId:"n1",eventId:"e1",startAt:START,availableAt:iso(T+8*H),value:v,officialFinal:true});
 const deps={history:()=>[final(2)],participation:async()=>[]},later=T+9*H;
 a.equal((await R.grade(arc,{...at(later),deps})).status,"nothing_to_grade");
 await R.confirm(arc,it,T+11*M);a.equal((await R.prepare(arc,at(T+20*M))).items.length,0);
 const g=await R.grade(arc,{...at(later),deps});a.equal(g.status,"results_written");a.deepEqual(g.outcomes,{hit:1});a.deepEqual(Object.values(g.byTier).map(x=>[x.hit,x.miss]),[[1,0]]);
 a.equal((await R.grade(arc,{...at(later+H),deps})).status,"no_change");
 const res=await R.prepare(arc,at(later));a.equal(res.items.length,1);a.equal(res.items[0].deliveryType,"earlyLineRecord");a.match(res.items[0].content,/final/);a.match(res.items[0].content,/Standard: 1-0/);
});

test("Underdog picks need the authorized Underdog channels; two messages per sport and platform per run",async()=>{
 const arc=memArchive(),pick=cand(row("1",0.35)).pick,items=["a","b","c"].map(x=>({id:x.repeat(64),platform:"PrizePicks",sport:"NHL",checkedAt:iso(T),picks:[{...pick,offerId:x}]}));
 items.push({id:"d".repeat(64),platform:"Underdog",sport:"NHL",checkedAt:iso(T),picks:[{...pick,platform:"Underdog"}]});
 await put(arc,R.frozenKey("2026-12-26",0),{at:iso(T),cursor:{date:"2026-12-26",next:0},items});
 a.deepEqual((await R.prepare(arc,at(T+M))).items.map(x=>x.id[0]),["a","b"]);
 a.deepEqual((await R.prepare(arc,{...at(T+M),underdogAllowed:true})).items.map(x=>x.id[0]),["a","b","d"]);
});

test("delivery filters disabled tiers from archived freezes and blocks old disabled-tier plans",async()=>{
 const arc=memArchive(),p=cand(row("1",0.35)).pick,items=[{id:"a".repeat(64),platform:p.platform,sport:p.sport,checkedAt:iso(T),picks:[{...p,tier:"demon"}]},{id:"b".repeat(64),platform:p.platform,sport:p.sport,checkedAt:iso(T),picks:[p]}];
 await put(arc,R.frozenKey("2026-12-26",0),{at:iso(T),cursor:{date:"2026-12-26",next:0},items});
 await put(arc,R.postKey(items[1].id,"plan"),{at:iso(T),picks:[{...p,tier:"demon"}],content:"old disabled pick"});
 a.equal((await R.prepare(arc,at(T+M))).items.length,0);
});

test("a freeze retains the actual board receipt time, and stale or absent receipts cannot prepare a message",async()=>{
 const arc=await seeded([row("1",0.35)],[event("1")]);await R.freeze(arc,at(T));
 const f=frozen(arc);a.equal(f.items[0].checkedAt,iso(T-5*M));
 const t=T+36*M;a.equal((await R.prepare(arc,at(t))).items.length,0);
 delete f.items[0].checkedAt;arc.m.set(R.frozenKey("2026-12-26",0),Buffer.from(JSON.stringify(f)));
 a.equal((await R.prepare(arc,at(T+M))).items.length,0);
});

const ids=n=>String(n).repeat(18),routes={guildId:ids(1),ownerConfirmed:true,channels:{"new-props":ids(2),"line-changes":ids(3),recommendations:ids(4)}};
const env={ELITE_STRIKERS_DISCORD_ROUTES:JSON.stringify(routes),PROJECT_DISCORD_GUILD_ID:ids(5),DISCORD_BOT_TOKEN:"fixture"};
const client=async(u,o)=>({status:200,json:async()=>({id:ids(9),channel_id:u.split("/channels/")[1].split("/")[0],author:{id:ids(6)},content:JSON.parse(o.body).content})});
const item=(n,o={})=>({id:String(n).repeat(64),dest:"newProps",platform:"PrizePicks",deliveryType:"earlyLineResearch",content:"m"+n,...o});

test("delivery: early-line messages keep the shared four-message limit free and are confirmed after the receipt",async()=>{
 const arc=memArchive(),marked=[],opts={now:()=>T,botId:ids(6),production:true,earlyConfirm:async(_,it)=>{marked.push(it.id[0]);}};
 const list=[...[1,2,3,4,5].map(n=>item(n)),...["a","b","c","d","e"].map(n=>item(n,{deliveryType:"namedObservation"}))];
 const out=await D.deliver(arc,env,D.config(env),list,client,opts);
 a.equal(out.byRoute["legacy.newProps.earlyLineResearch"],5);a.equal(out.byRoute["legacy.newProps.namedObservation"],4);a.deepEqual(marked,["1","2","3","4","5"]);
 const again=await D.deliver(arc,env,D.config(env),[item(1)],client,opts);a.equal(again.sent,0);a.equal(again.alreadyClaimed,1);
 const stop=await D.deliver(memArchive(),env,D.config(env),[item(1),item(2)],client,{...opts,earlyConfirm:async()=>{throw Error("x");}});a.equal(stop.failed,1);a.equal(stop.sent,0);
 await a.rejects(D.deliver(memArchive(),env,D.config(env),[item(1,{dest:"recommendations"})],client,opts),/early_line_contract/);
 await a.rejects(D.deliver(memArchive(),env,D.config(env),[item(1)],client,{...opts,earlyConfirm:null}),/early_line_contract/);
});

test("the keeper dispatches grading once at 04:57, 12:57 and 20:57 Pacific",async()=>{
 let t=Date.parse("2026-12-26T12:40:00Z");const sent=[];
 const gh={runs:async()=>[],dispatch:async f=>{sent.push(f);return true;}};
 await K.keep({}, {gh,self:7,now:()=>t,sleep:async ms=>{t+=ms;},lifetime:50*M,log:()=>{},watch:async()=>({status:"recorded",newOffers:0})});
 a.equal(sent.filter(f=>f==="early-line-picks.yml").length,1);
});

