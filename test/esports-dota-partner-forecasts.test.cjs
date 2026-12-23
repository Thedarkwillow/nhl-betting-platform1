"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const P=require("../scripts/esports-dota-partner-forecasts.cjs");
const NOW=Date.parse("2026-12-23T12:00:00Z"),H=3600000,key="morning/esports-partner-offers-v1/2026-12-23/0400-DOTA2.json";
// Team 1 is accounts 101-105, team 2 is 201-205. 60 maps in 30 series, all finished well before the clock.
const lineup=(ids,teamId,opp,g)=>ids.map((id,i)=>({accountId:id,teamId,opponentTeamId:opp,kills:3+(g+i)%6,deaths:3,assists:6,lastHits:150}));
const map=(g,t1=[101,102,103,104,105],t2=[201,202,203,204,205],o={})=>{const s=NOW-40*24*H+g*12*H;return {kind:"opendota_pro_match_v1",matchId:g+1,startTime:new Date(s).toISOString(),durationSeconds:2400,observedAt:new Date(s+2*H).toISOString(),
 leagueId:7,seriesId:Math.floor(g/2)+1,radiantTeamId:1,direTeamId:2,radiantWin:true,players:[...lineup(t1,1,2,g),...lineup(t2,2,1,g+1)],...o};};
const history=()=>Array.from({length:60},(_,g)=>map(g));
const pros=[101,102,103,104,105,201,202,203,204,205].map(id=>({account_id:id,name:"P"+id,team_id:999,team_name:"Old team",team_tag:"OLD"}));
const offer=(id,o={})=>({projectionId:"pp"+id,providerPlayerId:"x"+id,player:"P"+id,team:id<200?"AAA":"BBB",opponent:id<200?"BBB":"AAA",providerGameId:"g1",eventStartsAt:"2026-12-23T16:00:00Z",market:"MAPS 1-2 Kills",stat:"kills",maps:[1,2],line:10.5,tier:"standard",offeredWagerTypes:["over","under"],lineUpdatedAt:"2026-12-23T11:00:00Z",...o});
const board=()=>[101,102,103,201,202,203].map(id=>offer(id));
const bind=(rows,docs=history(),dir=pros)=>P.bindGames(rows,dir,P.cleanHistory(docs,NOW).docs,NOW);
function store(rows,over={}){
 const m=new Map(),raw=Buffer.from(JSON.stringify({kind:"restricted_partner_esports_offer_capture_v1",title:"DOTA2",originalPlatformOffers:true,capturedAt:"2026-12-23T11:59:00Z",rows,...over}));
 return {m,raw,read:async k=>m.get(k)??null,putIfAbsent:async(k,b)=>{if(m.has(k))return false;m.set(k,Buffer.from(b));return true;}};}
const run=(s,o={})=>P.freeze(s,{raw:s.raw,captureKey:key,pros,readHistory:async()=>history(),now:()=>new Date(NOW),...o});

test("teams come from recent shared lineups, not from the partner label or a stale directory team",()=>{
 const r=bind(board());a.equal(r.status.bound,1);a.equal(r.bound.length,6);
 const x=r.bound.find(b=>b.accountId===101);a.equal(x.teamId,1);a.equal(x.opponentTeamId,2);a.deepEqual(x.lineupPlayers,[3,3]);
});
test("a side with fewer than three matched players, or only one offered side, leaves the whole game unbound",()=>{
 a.equal(bind([101,102,103,201,202].map(i=>offer(i))).status.lineup_below_three_players,1);
 a.equal(bind([101,102,103].map(i=>offer(i))).status.one_side_offered,1);
 a.equal(bind(board().map((o,i)=>i?o:{...o,opponent:"CCC"})).status.conflicting_opponent_label,1);
 a.equal(bind(board().map(o=>o.team==="AAA"?{...o,opponent:"AAA"}:o)).status.conflicting_opponent_label,1);
 a.equal(bind(board().map((o,i)=>i?o:{...o,team:"CCC"})).status.more_than_two_team_labels,1);a.equal(bind(board().map((o,i)=>i?o:{...o,team:"-"})).status.missing_team_label,1);
 a.equal(bind(board().map((o,i)=>i?o:{...o,eventStartsAt:"2026-12-23T17:00:00Z"})).status.conflicting_event_start,1);
 a.equal(bind(board().map((o,i)=>i<3?o:{...o,player:"P"+(101+i-3)})).status.same_team_on_both_sides,1);
});
test("an opponent spelled differently from the other side's label is counted; both lineups still decide",()=>{
 const spelled=rows=>rows.map(o=>({...o,opponent:o.team==="AAA"?"Team Bravo":"Team Alpha"})),r=bind(spelled(board()));
 a.equal(r.status.bound,1);a.equal(r.status.opponent_label_spelled_differently,1);a.equal(r.bound[0].opponentTeamId,2);
 a.equal(bind(spelled([101,102,103,201,202].map(i=>offer(i)))).bound.length,0);
});
test("players who never shared a map for the team, or who split across two teams, are not a lineup",()=>{
 const f=n=>900+n,apart=[map(0,[101,f(1),f(2),f(3),f(4)]),map(1,[102,f(1),f(2),f(3),f(4)]),map(2,[103,f(1),f(2),f(3),f(4)])];
 a.equal(bind(board(),apart).status.lineup_never_played_together,1);
 const five=[101,102,103,104,105,201,202,203].map(i=>offer(i)),docs=[...history(),map(70,[104,105,f(1),f(2),f(3)],undefined,{radiantTeamId:3})].map(d=>d.radiantTeamId===3?{...d,players:d.players.map(p=>p.teamId===1?{...p,teamId:3}:p)}:d);
 a.equal(bind(five,docs.map(d=>d.matchId===71?{...d,startTime:"2026-12-22T00:00:00.000Z",observedAt:"2026-12-22T02:00:00Z"}:d)).status.lineup_matches_two_teams,1);
});
test("an offered player outside the lineup stays unbound with a reason",()=>{
 const dir=[...pros,{account_id:777,name:"Sub"},{account_id:104,name:"Twin"},{account_id:205,name:"Twin"}];
 const r=bind([...board(),offer(101,{projectionId:"s",player:"Sub"}),offer(101,{projectionId:"n",player:"Nobody"})],history(),dir);
 a.equal(r.bound.length,6);a.deepEqual(r.unbound,{no_map_in_90_days:1,no_pro_player_with_exact_name:1});
 a.equal(bind([...board(),offer(101,{projectionId:"t",player:"Twin"})],history(),dir).bound.find(b=>b.row.projectionId==="t").accountId,104);
});
test("history needs a positive duration, a finish and observation before the clock, full lineups and one document per match",()=>{
 const d=map(0),t=NOW,n=x=>P.cleanHistory(x,t).docs.length;
 a.equal(n([d]),1);for(const durationSeconds of [0,-5,undefined,null])a.equal(n([{...d,durationSeconds}]),0);
 a.equal(n([{...d,startTime:"bad"}]),0);a.equal(n([{...d,startTime:new Date(t-1000).toISOString()}]),0);
 a.equal(n([{...d,observedAt:new Date(t+1000).toISOString()}]),0);a.equal(n([{...d,players:d.players.slice(1)}]),0);
 a.equal(n([d,d]),1);a.equal(n([d,{...d,radiantWin:false}]),0);
});
test("freeze keeps the original offer, marks the event unproven and stays out of the forecast archive",async()=>{
 const s=store([...board(),offer(104,{stat:"assists"}),offer(105,{line:null}),offer(105,{projectionId:"late",eventStartsAt:"2026-12-23T12:10:00Z"})]);
 const r=await run(s);a.equal(r.status,"frozen_immutable_readback_verified");a.equal(r.estimates,6);a.equal(r.prospective,6);a.deepEqual(r.offers,{offers:9,unsupportedStat:1,invalidOffer:1,startedOrTooClose:1});
 const ix=JSON.parse(s.m.get(P.BASE+"/index/1.json")),d=JSON.parse(s.m.get(ix.key));
 a.equal(d.kind,P.KIND);a.notEqual(d.kind,"restricted_esports_pregame_forecast_v1");a.equal(d.eventProof.status,"pending");a.equal(d.platform,"PrizePicks");
 const x=d.rows.find(q=>q.accountId===101);a.equal(x.offerId,"pp101");a.equal(x.line,10.5);a.equal(x.tier,"standard");a.deepEqual(x.maps,[1,2]);a.deepEqual(x.offeredWagerTypes,["over","under"]);a.equal(x.observedAt,"2026-12-23T11:59:00Z");
 a.ok(Math.abs(x.pHigher+x.pLower+x.pPush-1)<1e-6);a.ok([...s.m.keys()].every(k=>k.startsWith(P.BASE+"/")));a.ok(!JSON.stringify(r).includes("P101"));
});
test("an unchanged offer is estimated once and skips the history read; a moved line is a new estimate",async()=>{
 const s=store(board());await run(s);let reads=0;const again=await run(s,{readHistory:async()=>{reads++;return history();}});
 a.equal(again.alreadyFrozen,6);a.equal(again.status,"nothing_to_freeze");a.equal(reads,0);
 const moved=store(board().map((o,i)=>i?o:{...o,line:11.5}));for(const [k,v] of s.m)moved.m.set(k,v);
 const r=await run(moved);a.equal(r.alreadyFrozen,5);a.equal(r.estimates,1);a.equal(r.indexPart,2);
});
test("a stale or future capture and a wrong contract are refused; a slow readback is counted late",async()=>{
 a.equal((await run(store(board(),{capturedAt:"2026-12-23T11:00:00Z"}))).status,"capture_not_current");
 a.equal((await run(store(board(),{capturedAt:"2026-12-23T12:01:00Z"}))).status,"capture_not_current");
 await a.rejects(run(store(board(),{title:"CS2"})),/capture_contract/);await a.rejects(run(store(board()),{captureKey:"other"}),/invalid_capture_key/);
 let n=0;const r=await run(store(board()),{now:()=>new Date(++n<3?NOW:NOW+4*H)});a.equal(r.prospective,0);a.equal(r.late,6);
});
test("audit replays at the capture clock, writes nothing and prints no names",async()=>{
 const s=store(board());s.m.set(key,s.raw);const before=s.m.size;
 const later=map(0,undefined,undefined,{matchId:500,startTime:"2026-12-23T16:10:00Z",observedAt:"2026-12-23T20:00:00Z"});
 const r=await P.audit(s,[key],pros,{readHistory:async()=>[...history(),later]});
 a.equal(r.captures[0].estimates,6);a.equal(r.captures[0].laterSeries,1);a.equal(r.captures[0].historyMaps,60);a.equal(s.m.size,before);a.ok(!JSON.stringify(r).includes("P101"));
});
