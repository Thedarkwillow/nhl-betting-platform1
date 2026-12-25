"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const W=require("../scripts/esports-new-prop-watch.cjs");
function store(){const m=new Map();return {m,read:async(k,o)=>m.has(k)?m.get(k):(o?.missingOk?null:(()=>{throw Error("missing")})()),putIfAbsent:async(k,b)=>{if(m.has(k)&&!m.get(k).equals(b))throw Error("exists");m.set(k,b);}};}
const board=lines=>({data:Object.entries(lines).map(([id,line])=>({id,type:"projection",attributes:{status:"pre_game",line_score:line,stat_type:"MAPS 1-2 Kills",start_time:"2026-12-15T20:00:00Z",odds_type:"standard",game_id:"g1"},relationships:{new_player:{data:{id:"p"+id}},game:{data:{id:"g1"}}}})),
 included:Object.keys(lines).map(id=>({type:"new_player",id:"p"+id,attributes:{display_name:"P"+id,team:"AAA"}}))});
const client=b=>async()=>({ok:true,status:200,arrayBuffer:async()=>Buffer.from(JSON.stringify(b))});
const leagues=[{title:"VALORANT",leagueId:159}];
test("baseline, unchanged, first-seen and line movement; capture keys match the freeze layout",async()=>{
 const s=store();const t0=Date.parse("2026-12-14T21:00:00Z");// 13:00 PT, outside windows
 let r=await W.watch(s,{client:client(board({1:30.5,2:28.5})),now:()=>new Date(t0),pause:async()=>{},leagues});
 a.equal(r.results[0].status,"changed_captured");a.equal(r.results[0].baseline,true);
 a.match(r.results[0].key,/^morning\/esports-partner-offers-v1\/\d{4}-\d{2}-\d{2}\/\d{4}-VALORANT\.json$/);
 r=await W.watch(s,{client:client(board({1:30.5,2:28.5})),now:()=>new Date(t0+30*60000),pause:async()=>{},leagues});
 a.equal(r.results[0].status,"unchanged");
 r=await W.watch(s,{client:client(board({1:31.5,3:25.5})),now:()=>new Date(t0+60*60000),pause:async()=>{},leagues});
 a.deepEqual({f:r.results[0].firstSeen,c:r.results[0].lineChanges,x:r.results[0].removed},{f:1,c:1,x:1});
 const sum=await W.movementSummary(s,"VALORANT");a.equal(sum.observations,2);a.equal(sum.up,1);a.equal(sum.firstSeen,1);
});
test("skips protected windows and stops on 429",async()=>{
 const s=store();
 let r=await W.watch(s,{client:client(board({1:1})),now:()=>new Date("2026-12-14T14:30:00Z"),pause:async()=>{},leagues});// 06:30 PT
 a.equal(r.status,"skipped_protected_morning_window");a.equal(s.m.size,0);
 r=await W.watch(s,{client:async()=>({ok:false,status:429}),now:()=>new Date("2026-12-14T21:00:00Z"),pause:async()=>{},leagues:[...leagues,{title:"COD",leagueId:145}]});
 a.equal(r.status,"stopped_http_429");a.equal(r.requests,3);a.equal(r.retries,2);
});
test("a 429 is retried up to twice per league and three times per run",async()=>{
 const s=store();let calls=0;const ok={ok:true,status:200,arrayBuffer:async()=>Buffer.from(JSON.stringify(board({1:30.5})))};
 const c=async()=>(++calls<=2||calls===4||calls===5?{ok:false,status:429,headers:{get:()=>null}}:ok);
 const L=[{title:"VALORANT",leagueId:159},{title:"COD",leagueId:145}];
 const r=await W.watch(s,{client:c,now:()=>new Date("2026-12-14T21:00:00Z"),pause:async()=>{},leagues:L});
 // VALORANT: 429, 429, ok (2 retries). COD: 429, then the run budget (3) allows one retry, which is 429 again: stop.
 a.equal(r.status,"stopped_http_429");a.equal(r.retries,3);a.equal(r.requests,5);
 a.deepEqual(r.results.map(x=>x.status),["changed_captured","http_429"]);
});
test("a 429 is retried once after Retry-After, then the poll continues; order rotates by half-hour slot",async()=>{
 const s=store();let calls=0;const waits=[];
 const c=async()=>(++calls===1?{ok:false,status:429,headers:{get:()=>"5"}}:{ok:true,status:200,arrayBuffer:async()=>Buffer.from(JSON.stringify(board({1:30.5})))});
 const L=[{title:"VALORANT",leagueId:159},{title:"COD",leagueId:145}];
 const r=await W.watch(s,{client:c,now:()=>new Date("2026-12-14T21:00:00Z"),pause:async ms=>{waits.push(ms);},leagues:L});
 a.equal(r.status,"completed");a.equal(r.requests,3);a.equal(r.retries,1);a.equal(waits[0],60000);
 a.deepEqual(r.results.map(x=>x.status),["changed_captured","changed_captured"]);
 const five=[1,2,3,4,5].map(n=>({title:"T"+n}));
 const seen=new Set([0,1,2,3,4].map(k=>W.rotate(five,new Date(Date.UTC(2026,11,14,0,0)+k*1800000))[0].title));
 a.equal(seen.size,5);
});
test("pull request checks never share a concurrency group with scheduled esports runs",()=>{
 for(const f of ["esports-new-prop-watch","esports-cod-offers","esports-valorant-offers","esports-cs2-offers","kaggle-cs2-history","opendota-pro-history","golgg-lol-collection","partner-esports-collection"]){
  const t=require("node:fs").readFileSync(require("node:path").join(__dirname,"../.github/workflows",f+".yml"),"utf8"),group=t.match(/^  group: (.+)$/m)?.[1];
  require("node:assert/strict").ok(group?.startsWith(f+"${{ github.event_name == 'pull_request' && format('-pr-{0}', github.event.pull_request.number) || "),f);
 }
});
