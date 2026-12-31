"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const {classify,canon}=require("../scripts/resolve-pending-participation.cjs");
const nba={players:[{playerId:"1"}],absences:[{team:"BOS",nameKey:canon("Al Horford"),reason:"DNP-REST"},{team:"BOS",nameKey:canon("Twin A"),reason:"x"},{team:"BOS",nameKey:canon("Twin A"),reason:"y"}],espnEventId:"401",responseSha256:"a".repeat(64)};
const skaters=(team,n)=>Array.from({length:n},(_,i)=>({playerId:9000+i+(team==="BOS"?0:100),team,group:i<12?"forwards":"defense"}));
const nhlFull={rows:[...skaters("BOS",18),{playerId:1,team:"BOS",group:"goalies"},...skaters("TOR",18),{playerId:2,team:"TOR",group:"goalies"}],sourceUrl:"u"};
const past="2026-12-01T00:00:00Z";
const ev={now:Date.parse("2026-12-08T00:00:00Z"),names:new Map([["80","Al Horford"]]),nbaGame:id=>id==="g1"?nba:null,nhlGame:id=>id==="n1"?nhlFull:id==="n2"?{rows:skaters("BOS",13)}:null};
test("NBA: void only with official-box absence plus a unique did-not-play listing",()=>{
 a.deepEqual(classify({startAt:past,sport:"NBA",eventId:"g1",playerId:"77",identity:{player:"Al Horford",team:"BOS"}},ev).status,"void");
 a.equal(classify({startAt:past,sport:"NBA",eventId:"g1",playerId:"1",identity:{player:"X",team:"BOS"}},ev).reason,"nba_played_market_not_settled");
 a.equal(classify({startAt:past,sport:"NBA",eventId:"g1",playerId:"78",identity:{player:"Twin A",team:"BOS"}},ev).reason,"nba_absence_ambiguous");
 a.equal(classify({startAt:past,sport:"NBA",eventId:"g1",playerId:"79",identity:{player:"Nobody",team:"BOS"}},ev).reason,"nba_not_in_box_or_absence_list");
 a.equal(classify({startAt:past,sport:"NBA",eventId:"g9",playerId:"1"},ev).reason,"nba_reconciled_game_not_collected");
});
test("unstarted events stay pending; NBA name comes from verified official identity when the row has none",()=>{
 a.equal(classify({startAt:"2026-12-09T00:00:00Z",sport:"NHL",eventId:"n1",playerId:5555,identity:{team:"BOS"}},ev).reason,"event_not_started");
 a.equal(classify({startAt:past,sport:"NBA",eventId:"g1",playerId:"80",team:"BOS"},ev).status,"void");
 a.equal(classify({startAt:past,sport:"NBA",eventId:"g1",playerId:"81",team:"BOS"},ev).reason,"nba_player_name_unverified");
});
test("NHL: void only against a complete dressed list; NFL never voided without inactives",()=>{
 const v=classify({startAt:past,sport:"NHL",eventId:"n1",playerId:5555,identity:{team:"BOS"}},ev);a.equal(v.status,"void");a.equal(v.reason,"did_not_dress");
 a.equal(classify({startAt:past,sport:"NHL",eventId:"n1",playerId:9003,identity:{team:"BOS"}},ev).reason,"nhl_dressed_market_not_settled");
 a.equal(classify({startAt:past,sport:"NHL",eventId:"n2",playerId:5555,identity:{team:"BOS"}},ev).reason,"nhl_official_box_incomplete");
 a.equal(classify({startAt:past,sport:"NFL",eventId:"x",playerId:1},ev).status,"pending");
});

test("NFL: inactive and no-snap void, participation without the stat settles at zero, unknown stays pending",()=>{
 const g={week:14,team:"BUF",teamSnapRows:45,roster:new Map([["a",{status:"INA"}],["b",{status:"ACT"}],["c",{status:"ACT",espnId:"77"}],["d",{status:"RES"}]]),snaps:new Map([["c",{offense:12,defense:0,st:3,total:15}]]),marketFinals:new Set(["receptions"]),zeroCheck:(r,id)=>r.market==="receptions"?{ok:true,teamTotal:20,officialTotal:20}:{ok:false,reason:"nfl_zero_market_unsupported"}};
 const base={startAt:past,sport:"NFL",eventId:"2026_14_BUF_NYJ",team:"BUF"},o={...ev,nflGame:()=>g};
 a.equal(classify({...base,playerId:"a"},o).reason,"officially_inactive");
 a.equal(classify({...base,playerId:"b"},o).reason,"active_no_snap");
 a.equal(classify({...base,playerId:"c",market:"receptions"},o).status,"settled_zero");
 a.equal(classify({...base,playerId:"c",market:"rushing_yards"},o).reason,"nfl_participated_market_final_not_archived");
 // Reserve / practice squad for the week with no snap on a populated team snap list: did not take part, void.
 a.equal(classify({...base,playerId:"d"},o).reason,"not_on_game_day_roster_no_snap");
 a.equal(classify({...base,playerId:"d"},{...ev,nflGame:()=>({...g,teamSnapRows:5})}).status,"pending");
 a.equal(classify({...base,playerId:"e"},{...ev,nflGame:()=>({...g,roster:new Map([["e",{status:"DEV"}]])})}).reason,"not_on_game_day_roster_no_snap");
 a.equal(classify({...base,playerId:"f"},{...ev,nflGame:()=>({...g,roster:new Map([["f",{status:"CUT"}]])})}).reason,"nfl_status_cut_unresolved");
 a.equal(classify({...base,playerId:"f"},{...ev,nflGame:()=>({...g,roster:new Map([["f",{status:"EXE"}]])})}).reason,"nfl_status_exe_unresolved");
 a.equal(classify({...base,playerId:"z"},o).reason,"nfl_player_not_on_weekly_roster");
 a.equal(classify({...base,playerId:"b"},{...ev,nflGame:()=>({...g,teamSnapRows:5})}).status,"pending");
 a.equal(classify({...base,playerId:"a"},{...ev,nflGame:()=>null}).reason,"nfl_participation_not_published");
});

const {verifyZero,standing}=require("../scripts/resolve-pending-participation.cjs");
test("NFL zero needs ESPN absence, known identity, full game and reconciled team total",()=>{
 const box=(ids,vals)=>({header:{competitions:[{status:{type:{completed:true}}}]},boxscore:{players:[{team:{abbreviation:"BUF"},statistics:[{name:"receiving",keys:["receptions","receivingYards"],athletes:ids.map((id,i)=>({athlete:{id},stats:[String(vals[i]),"10"]}))}]}]}});
 const o={market:"receptions",team:"BUF",espnId:"77",officialTotal:9,period:"full_game"};
 a.equal(verifyZero(box(["1","2"],[4,5]),o).ok,true);
 a.equal(verifyZero(box(["1","77"],[4,5]),o).reason,"nfl_zero_espn_lists_player_coverage_gap");
 a.equal(verifyZero(box(["1","2"],[4,6]),o).reason,"nfl_zero_team_total_mismatch");
 a.equal(verifyZero(box(["1","2"],[4,5]),{...o,espnId:null}).reason,"nfl_zero_espn_identity_missing");
 a.equal(verifyZero(box(["1","2"],[4,5]),{...o,market:"passing_yards"}).reason,"nfl_zero_market_unsupported");
 a.equal(verifyZero(box(["1","2"],[4,5]),{...o,period:"first_half"}).reason,"nfl_zero_period_not_full_game");
 a.equal(verifyZero({header:{competitions:[{status:{type:{completed:false}}}]}},o).reason,"nfl_zero_espn_not_final");
 a.equal(standing({outcome:"lower",settlement:{}}),false);a.equal(standing({outcome:"void"}),true);
});
test("NFL zero is refused when an ESPN value or athlete id is not exact, and signed yards still reconcile",()=>{
 const box=(ids,vals,key="receptions")=>({header:{competitions:[{status:{type:{completed:true}}}]},boxscore:{players:[{team:{abbreviation:"BUF"},statistics:[{name:"receiving",keys:[key],athletes:ids.map((id,i)=>({athlete:{id},stats:[vals[i]]}))}]}]}});
 const o={market:"receptions",team:"BUF",espnId:"77",officialTotal:4,period:"full_game"};
 a.equal(verifyZero(box(["1","2"],["4","0"]),o).ok,true);a.equal(verifyZero(box([1,2],[4,0]),{...o,espnId:77}).ok,true);
 for(const v of [null,undefined,""," ",false,[],"--","0.0",0.5,"0x0"])a.equal(verifyZero(box(["1","2"],["4",v]),o).reason,"nfl_zero_espn_values_unreadable",String(v));
 for(const id of [null,undefined,"","0","x","1"])a.equal(verifyZero(box(["1",id],["4","0"]),o).reason,"nfl_zero_espn_athlete_ids_unreadable",String(id));
 a.equal(verifyZero(box(["1","77"],["4","0"]),o).reason,"nfl_zero_espn_lists_player_coverage_gap");
 a.equal(verifyZero(box(["1","2"],["4","0"]),{...o,espnId:"n/a"}).reason,"nfl_zero_espn_identity_missing");
 a.equal(verifyZero(box(["1","2"],["12","-3"],"receivingYards"),{...o,market:"receiving_yards",officialTotal:9}).ok,true);
});
test("NBA: official injury report Out + absent from the official box is a void; other statuses stay pending",()=>{
 const r={sport:"NBA",eventId:"0022600300",playerId:"1",player:"Two Way",team:"HOU",startAt:"2026-12-08T00:00:00Z"};
 const g={players:[{playerId:"2"}],absences:[]};
 const v=classify(r,{nbaGame:()=>g,nhlGame:()=>null,now:Date.parse("2026-12-09T00:00:00Z"),nbaOfficial:()=>({status:"Out",report:"Injury-Report_x.pdf",sha256:"a".repeat(64)})});
 a.equal(v.status,"void");a.equal(v.evidence.source,"official_nba_injury_report_out_and_absent_from_official_box");
 const q=classify(r,{nbaGame:()=>g,nhlGame:()=>null,now:Date.parse("2026-12-09T00:00:00Z"),nbaOfficial:()=>({status:"Questionable"})});
 a.equal(q.status,"pending");a.equal(q.reason,"nba_official_report_not_out:questionable");
 a.equal(classify(r,{nbaGame:()=>g,nhlGame:()=>null,now:Date.parse("2026-12-09T00:00:00Z")}).reason,"nba_not_in_box_or_absence_list");
});

test("NBA without ESPN reconciliation: official box plus official report Out voids; otherwise pending",()=>{
 const box=id=>id==="g9"?{playerIds:new Set(["1"])}:null,off=(st)=>(r,nm)=>nm==="Al Horford"?{status:st,report:"r.pdf",sha256:"b".repeat(64)}:null;
 const base={startAt:past,sport:"NBA",eventId:"g9",identity:{player:"Al Horford",team:"BOS"}};
 const v=classify({...base,playerId:"77"},{...ev,nbaOfficialBox:box,nbaOfficial:off("Out")});a.equal(v.status,"void");a.equal(v.evidence.espnReconciliation,"unavailable");
 a.equal(classify({...base,playerId:"77"},{...ev,nbaOfficialBox:box,nbaOfficial:off("Questionable")}).reason,"nba_official_report_not_out:questionable");
 a.equal(classify({...base,playerId:"77"},{...ev,nbaOfficialBox:box,nbaOfficial:()=>null}).reason,"nba_espn_unavailable_not_on_official_report");
 a.equal(classify({...base,playerId:"1"},{...ev,nbaOfficialBox:box,nbaOfficial:off("Out")}).reason,"nba_played_market_not_settled");
 a.equal(classify({...base,eventId:"g8",playerId:"77"},{...ev,nbaOfficialBox:box,nbaOfficial:off("Out")}).reason,"nba_reconciled_game_not_collected");
});

test("NFL kicking zero only when ESPN shows the team scored under 3 and the official kicking total is 0",()=>{
 const sum=(score,completed=true)=>({header:{competitions:[{status:{type:{completed}},competitors:[{team:{abbreviation:"PHI"},score},{team:{abbreviation:"IND"},score:"27"}]}]}});
 const o={market:"kicking_points",team:"PHI",espnId:null,officialTotal:undefined,period:"full_game"};
 const ok=verifyZero(sum("0"),o);a.equal(ok.ok,true);a.equal(ok.verification,"espn_team_score_below_three_official_total_zero");
 a.equal(verifyZero(sum("2"),{...o,market:"fg_made",officialTotal:0}).ok,true);
 a.equal(verifyZero(sum("3"),o).reason,"nfl_zero_kicking_team_scored");
 a.equal(verifyZero(sum("0"),{...o,officialTotal:3}).reason,"nfl_zero_team_total_mismatch");
 a.equal(verifyZero(sum("0"),{...o,officialTotal:NaN}).reason,"nfl_zero_official_team_total_missing");
 for(const v of [""," ",null,undefined,false,[],"-1"])a.equal(verifyZero(sum(v),o).reason,"nfl_zero_espn_score_unreadable",String(v));
 a.equal(verifyZero(sum("0",false),o).reason,"nfl_zero_espn_not_final");
 a.equal(verifyZero(sum("0"),{...o,team:"KC"}).reason,"nfl_zero_espn_team_missing");
 a.equal(verifyZero(sum("0"),{...o,period:"first_half"}).reason,"nfl_zero_period_not_full_game");
 a.equal(standing({outcome:"lower",settlement:{verification:"espn_team_score_below_three_official_total_zero"}}),true);
});

for(const status of ["CUT","EXE"])test("NFL: a player "+(status==="CUT"?"cut":"on the exempt list")+" that week voids only when he is on no other roster and has no snap in any game that week",async()=>{
 const {nflEvidence}=require("../scripts/resolve-pending-participation.cjs");
 const rh="week,team,status,full_name,gsis_id,espn_id,pfr_id",sh="game_id,week,player,pfr_player_id,team,offense_snaps,defense_snaps,st_snaps";
 const list=Array.from({length:40},(_,i)=>`2026_15_BUF_NYJ,15,Player ${i},P${i},BUF,10,0,0`);
 const run=async({roster=[],snaps=[],team=list,pfr="KickCu00"}={})=>{
  const files={roster:[rh,`15,BUF,${status},Cut Kicker,00-1,9,${pfr}`,...roster].join("\n")+"\n",snap:[sh,...team,...snaps].join("\n")+"\n"};
  const row={startAt:past,sport:"NFL",eventId:"2026_15_BUF_NYJ",team:"BUF",playerId:"00-1",market:"fg_made"};
  const e=await nflEvidence([row],async u=>({status:200,arrayBuffer:async()=>Buffer.from(u.includes("snap_counts")?files.snap:files.roster)}));
  return classify(row,{...ev,nflGame:e.game});};
 const ok=await run();a.equal(ok.status,"void");a.equal(ok.reason,"not_on_game_day_roster_no_snap");a.equal(ok.evidence.status,status);
 const pending={"signed elsewhere the same week":{roster:["15,NYJ,ACT,Cut Kicker,00-1,9,KickCu00"]},
  "snap for another team":{snaps:["2026_15_MIA_NE,15,Someone,KickCu00,MIA,0,0,4"]},
  "snap under the same name with another id":{snaps:["2026_15_MIA_NE,15,Cut Kicker,OtherId0,MIA,0,0,4"]},
  "no snap-count identity":{pfr:""},"team snap list not populated":{team:list.slice(0,5)}};
 for(const [k,v] of Object.entries(pending))a.equal((await run(v)).reason,"nfl_status_"+status.toLowerCase()+"_unresolved",k);
 // A roster row or snap from another week changes nothing.
 a.equal((await run({roster:["14,NYJ,ACT,Cut Kicker,00-1,9,KickCu00"],snaps:["2026_14_MIA_NE,14,Cut Kicker,KickCu00,MIA,0,0,4"]})).status,"void");
});
test("posted watchlist picks without a forecast are examined only when overdue, exact and not covered yet",async()=>{
 const W=require("../scripts/goblin-watchlist-record.cjs"),{postedRows,PART}=require("../scripts/resolve-pending-participation.cjs");
 const t=Date.parse("2026-12-30T20:00:00Z"),start="2026-12-29T01:15:00Z",store=new Map(),reads=[];
 const ar={read:async(k,o)=>{reads.push(k);if(!store.has(k)){if(o?.missingOk)return null;throw Error("missing");}return store.get(k);},putIfAbsent:async(k,b)=>{if(store.has(k))return false;store.set(k,Buffer.from(b));return true;}};
 let n=0;const pick=(x={})=>({tier:"standard",offerId:"o"+(++n),sport:"NFL",observedAt:"2026-12-28T17:00:00Z",player:"P",team:"BUF",market:"receptions",line:1.5,side:"Higher",gameStartAt:start,researchContext:"incomplete",
  candidateId:String(n).padStart(64,"0"),playerId:"00-1",eventId:"2026_16_BUF_NYJ",...x});
 const members=[pick(),pick({side:"Lower"}),pick({market:"receiving_yards",line:9.5}),
  pick({playerId:"final"}),pick({playerId:"voided"}),pick({playerId:"zero"}),pick({playerId:"zero",market:"receiving_targets"}),
  pick({playerId:"noid",candidateId:undefined}),pick({playerId:"later",gameStartAt:"2026-12-31T01:15:00Z"}),pick({playerId:"recent",gameStartAt:"2026-12-30T18:00:00Z"})];
 await W.recordPosts(ar,"2026-12-28",members,Date.parse("2026-12-28T17:05:00Z"));
 const receipt=(playerId,x)=>({sport:"NFL",playerId,eventId:"2026_16_BUF_NYJ",startAt:start,market:"receptions",...x});
 store.set(PART+"2026-12-30-1.json",Buffer.from(JSON.stringify({kind:"restricted_participation_settlement_v1",grades:[
  receipt("voided",{outcome:"void",settlement:{rule:"r",reason:"officially_inactive"}}),
  receipt("zero",{outcome:"lower",actual:0,settlement:{rule:"r",reason:"participated_no_stat_recorded",verification:"espn_category_absent_team_total_reconciled",period:"full_game"}})]})));
 const history=()=>[{sport:"NFL",market:"receptions",playerId:"final",eventId:"2026_16_BUF_NYJ",startAt:start,availableAt:"2026-12-29T12:00:00Z",value:3,officialFinal:true}];
 // Two open dates still read each sport's finals once: holding or repeating them ran the job out of memory (run 52901386352).
 await W.recordPosts(ar,"2026-12-27",[pick({playerId:"00-2",eventId:"2026_16_KC_LV"}),pick({playerId:"final"})],Date.parse("2026-12-27T17:05:00Z"));
 const loads=[],both=await postedRows(ar,t,7,sport=>{loads.push(sport);return history();});
 a.deepEqual([loads,both.map(r=>r.playerId).sort()],[["NFL"],["00-1","00-1","00-2","zero"]]);
 for(const k of [...store.keys()])if(k.includes("2026-12-27"))store.delete(k);
 const rows=await postedRows(ar,t,7,history);
 // Both sides of one line are one fact; a verified zero for receptions does not cover targets.
 a.deepEqual(rows.map(r=>[r.playerId,r.market]),[["00-1","receptions"],["00-1","receiving_yards"],["zero","receiving_targets"]]);
 a.ok(rows.every(r=>r.slot==="watchlist"&&r.platform==="PrizePicks"&&r.outcome==="pending"&&r.period==="full_game"&&r.team==="BUF"));
 // A receipt written from such a row closes the pick in the next record.
 store.set(PART+"2026-12-30-2.json",Buffer.from(JSON.stringify({kind:"restricted_participation_settlement_v1",grades:rows.map(r=>({...r,outcome:"lower",actual:0,settlement:{rule:"r",reason:"participated_no_stat_recorded",verification:"espn_category_absent_team_total_reconciled",period:"full_game"}}))})));
 a.deepEqual(await postedRows(ar,t,7,history),[]);
 // A date whose record is final for both tiers is not read again.
 store.delete(PART+"2026-12-30-2.json");
 for(const tier of ["goblin","standard"]){await W.savePlan(ar,"2026-12-28",tier,0,{mode:"final",fresh:[]},[],t);await W.markDone(ar,"2026-12-28",tier,0,t);}
 a.deepEqual(await postedRows(ar,t,7,history),[]);
});
