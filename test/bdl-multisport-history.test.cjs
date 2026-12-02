"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const {scope,urlFor,validate,planSport,dateGroups,finalGame,finalMap}=require("../src/bdl-multisport-history.cjs");
const {collect,scan}=require("../scripts/bdl-history-archive.cjs");
test("four-year native scopes and documented map parameter differences",()=>{
 a.equal(dateGroups(2024).flat().length,366);a.equal(dateGroups(2026).flat().length,335);
 a.equal(urlFor(scope("CS2","maps",2026,[4]),null).searchParams.get("match_ids[]"),"4");
 a.equal(urlFor(scope("DOTA2","maps",2026,[4]),null).searchParams.get("match_id"),"4");
 a.equal(urlFor(scope("NHL","periods",2024,[1,2]),null).searchParams.getAll("game_ids[]").length,2);
 a.equal(urlFor(scope("NFL","snaps",2023,[1]),null).searchParams.get("season_type"),"2");
 a.throws(()=>scope("COD","maps",2026,[1]));
});
test("reject cross-game, cross-date and provisional map data",()=>{
 a.throws(()=>validate(scope("NHL","periods",2024,[1]),{data:[{id:1,game_id:2,player:{id:1}}],meta:{}},null),/game_scope/);
 a.throws(()=>validate(scope("CS2","matches",2026,["2026-12-01"]),{data:[{id:1,start_time:"2026-11-30T20:00:00Z"}],meta:{}},null),/match_date/);
 a.throws(()=>validate(scope("VALORANT","map_stats",2026,[1]),{data:[{id:1,match_map_id:1,player:{id:2},is_final:false}],meta:{}},null),/map_scope/);
 a.equal(validate(scope("LOL","maps",2026,[1]),{data:[{id:2,match_id:1}]},null),null);
 a.equal(finalGame("NHL",{status_state:"in_progress",postseason:false}),false);
 a.equal(finalMap("CS2",{winner:{id:1},duration_seconds:20,team1_score:13,team2_score:5}),true);
});
test("one paced budget archives separate lanes and preserves verified resume",async()=>{
 const m=new Map(),archive={read:async k=>m.get(k)??null,putIfAbsent:async(k,v)=>{if(m.has(k))return false;m.set(k,Buffer.from(v));return true;}};
 const clock=()=>Date.parse("2026-12-02T04:00:00Z"),p=scope("NHL","games",2026),q=scope("NFL","games",2026),calls=[];
 const opts={archive,key:"fixture",clock,wait:async()=>{},ownerTrialWindow:true,maxRequests:4,laneCaps:{NHL:1,NFL:1},partitions:[p,q],client:async u=>{calls.push(u.pathname);return Response.json(u.pathname.includes("account")?{data:[{sport:"all_access_v3",tier:"paid_plus",status:"trialing",trial_conversion_status:null,cancel_at_period_end:false,trial_end:"2026-12-09T00:00:00Z"}]}:{data:[{id:1,season:2026,postseason:false}],meta:{next_cursor:1}});}};
 const result=await collect(opts);a.equal(result.status,"archive_checkpoint_verified");a.equal(result.requests,3);a.deepEqual(calls,["/account/v1/subscriptions","/nhl/v1/games","/nfl/v1/games"]);a.equal((await scan(archive,p)).rows,1);a.equal((await scan(archive,q)).rows,1);
});
test("esports planning never advances to maps from unverified match status",async()=>{
 const plan=await planSport("LOL",async(p,{visit})=>{if(p.kind==="matches"){if(p.values.includes("2026-12-01")){visit({data:[{id:1,status_state:"scheduled"}]});return {rows:1,complete:true};}return {rows:0,complete:false};}throw Error("unexpected child");});
 a.equal(plan.pending[0].kind,"matches");a.equal(plan.coverage.unverifiedParents,1);a.equal(plan.coverage.independentFinalsVerified,false);
});

test("NFL regular-season selection and CS2 native row identity follow documented response",()=>{
 const p=scope("NFL","games",2026);a.equal(urlFor(p,null).searchParams.get("season_types[]"),"2");a.equal(finalGame("NFL",{status_state:"final",postseason:false}),true);a.equal(finalGame("NFL",{status_state:"final",postseason:true}),false);
 const q=scope("CS2","map_stats",2026,[5]);const doc={data:[{match_map_id:5,player:{id:8},kills:20},{match_map_id:5,player:{id:9},kills:10}]};a.equal(validate(q,doc,null),null);a.throws(()=>validate(q,{data:[doc.data[0],doc.data[0]]},null),/row_id/);a.equal(urlFor(q,null).searchParams.has("per_page"),false);
});

test("NHL full-game boxes have native composite identity and must match final regular-season scope",()=>{const p=scope("NHL","boxes",2025,[1]);const row={player:{id:3},team:{id:5},game:{id:1,season:2025,status_state:"final",postseason:false,home_team:{id:5},away_team:{id:6}},time_on_ice:"16:00",shots_on_goal:4};a.equal(urlFor(p,null).pathname,"/nhl/v1/box_scores");a.equal(validate(p,{data:[row],meta:{}},null),null);a.throws(()=>validate(p,{data:[row,row],meta:{}},null),/row_id/);a.throws(()=>validate(p,{data:[{...row,game:{...row.game,status_state:"in_progress"}}],meta:{}},null),/game_scope_mismatch/);});


test("NFL stats documented id-less game/player identity, scope and duplicate validation",()=>{
 const p=scope("NFL","stats",2024,[7001,7002]);
 const row={player:{id:33},team:{id:6},game:{id:7001,season:2024,postseason:false,status_state:"final",home_team:{id:14},visitor_team:{id:6}},passing_yards:273};
 a.equal(validate(p,{data:[row,{...row,game:{...row.game,id:7002}}],meta:{}},null),null);
 a.throws(()=>validate(p,{data:[row,{...row,id:55}] ,meta:{}},null),/row_id/);
 a.throws(()=>validate(p,{data:[{...row,game:{...row.game,season:2025}}],meta:{}},null),/game_scope/);
 a.throws(()=>validate(p,{data:[{...row,game:{...row.game,status_state:"in_progress"}}],meta:{}},null),/game_scope/);
 a.throws(()=>validate(p,{data:[{...row,team:{id:77}}],meta:{}},null),/game_scope/);
 a.throws(()=>validate(p,{data:[{...row,player_id:77}],meta:{}},null),/game_scope/);
});
