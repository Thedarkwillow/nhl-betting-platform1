"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const {scope,route,rows}=require("../src/bdl-auxiliary-history.cjs");
const {collect,scan,partition}=require("../scripts/bdl-history-archive.cjs");
const clock=()=>Date.parse("2026-12-02T04:00:00Z");
const entry={data:[{sport:"all_access_v3",tier:"paid_plus",status:"trialing",trial_conversion_status:null,cancel_at_period_end:false,trial_end:"2026-12-09T00:00:00Z"}]};
const store=()=>{const m=new Map();return {m,read:async k=>m.get(k)??null,putIfAbsent:async(k,v)=>{if(m.has(k))return false;m.set(k,Buffer.from(v));return true;}};};
test("StoryStats Bearer and Lab raw key; validate exact date, factor sport and story game",()=>{
 const p=scope("stories_games","NBA","2026-12-01"),l=scope("lab_factors","NBA"),s=scope("stories_postgame","NBA","2026-11-30",5);
 a.equal(route(p).bearer,true);a.equal(route(l).bearer,false);a.equal(route(s).url.pathname,"/stories/nba/games/5/postgame");
 const g={id:5,home_team:{id:1},away_team:{id:2},start_time:"2026-12-02T03:00:00Z"};a.equal(rows(p,{data:[g]}).length,1);
 a.throws(()=>rows(p,{data:[{...g,start_time:"2026-12-03T03:00:00Z"}]}),/aux_schema/);
 a.throws(()=>rows(l,{data:[{id:1,sport:"nfl",slug:"x",category:"player"}]}),/aux_schema/);
 a.throws(()=>rows(s,{game:{id:6},story:{id:1}}),/aux_schema/);
});
test("auxiliary pages archive raw responses; optional denial stays isolated and is not retried",async()=>{
 const archive=store(),l=scope("lab_factors","NBA"),s=scope("stories_postgame","NBA","2026-11-30",5),n=partition("games",2026);const seen=[];
 const client=async(u,o)=>{seen.push([u.pathname,o.headers.Authorization]);if(u.pathname.includes("account"))return Response.json(entry);if(u.pathname.includes("/lab/"))return new Response("",{status:403});if(u.pathname.includes("/stories/"))return Response.json({game:{id:5},story:{id:4,created_at:"2026-12-01T04:00:00Z",content:"fixture",entity_tags:{}}});return Response.json({data:[{id:1,season:2026}],meta:{}});};
 const opts={archive,key:"fixture",clock,client,wait:async()=>{},ownerTrialWindow:true,maxRequests:4,partitions:[l,s,n]};
 const r=await collect(opts);a.equal(r.status,"archive_checkpoint_verified");a.equal(r.requests,4);a.equal(r.auxSkipped[0].status,"source_http_403");a.equal((await scan(archive,s)).rows,1);a.equal((await scan(archive,n)).rows,1);a.equal(seen[2][1],"Bearer fixture");
 seen.length=0;const next=await collect(opts);a.equal(next.requests,1);a.equal(seen.length,1);
});
