"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),crypto=require("node:crypto");
const {collect}=require("../scripts/odds-dfs-independent-identity.cjs");
// Upcoming week-15 game whose nflverse weekly roster is not yet published; week 13 is the latest roster week.
function setup(rosterWeeks){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"nflid-")),dir=path.join(root,"research/pickfinder-public-nfl-v1/season");fs.mkdirSync(dir,{recursive:true});
 const rosters=[];for(const w of rosterWeeks){rosters.push({week:w,team:"KC",espnId:"11",gsisId:"00-0000011",name:"Alpha One",position:"WR"},{week:w,team:"DEN",espnId:"22",gsisId:"00-0000022",name:"Beta Two",position:"RB"},
  {week:w,team:"KC",espnId:"33",gsisId:"00-0000033",name:"Gamma Traded",position:"TE"});}
 const doc={kind:"nflverse_public_native_history_v1",season:2026,observedAt:"2026-12-08T11:00:00Z",attribution:{url:"https://github.com/nflverse/nflverse-data",licenseUrl:"https://creativecommons.org/licenses/by/4.0/"},
  games:[{gameId:"2026_15_DEN_KC",week:15,home:"KC",away:"DEN",startAt:"2026-12-11T01:15:00Z",espnEventId:"401",completedScoreObserved:false}],playerRows:[],rosters};
 const b=Buffer.from(JSON.stringify(doc));fs.writeFileSync(path.join(dir,crypto.createHash("sha256").update(b).digest("hex")+".json"),b);
 return root;
}
const espn={"football/nfl/scoreboard":{events:[{id:"401",date:"2026-12-11T01:15Z",status:{type:{state:"pre",completed:false}},competitions:[{competitors:[{homeAway:"home",team:{id:"12",displayName:"Kansas City Chiefs",abbreviation:"KC"}},{homeAway:"away",team:{id:"7",displayName:"Denver Broncos",abbreviation:"DEN"}}]}]}]},
 "teams/12/roster":{team:{id:"12"},athletes:[{items:[{id:"11",fullName:"Alpha One",position:{abbreviation:"WR"}}]}]},
 "teams/7/roster":{team:{id:"7"},athletes:[{items:[{id:"22",fullName:"Beta Two",position:{abbreviation:"RB"}},{id:"33",fullName:"Gamma Traded",position:{abbreviation:"TE"}}]}]}};
const client=async url=>{const hit=Object.entries(espn).find(([k])=>url.includes(k)&&(!k.includes("scoreboard")||url.includes("dates=20261210")));
 const body=hit?JSON.stringify(hit[1]):url.includes("scoreboard")?JSON.stringify({events:[]}):null;
 return body?{ok:true,status:200,arrayBuffer:async()=>Buffer.from(body)}:{ok:false,status:404,arrayBuffer:async()=>Buffer.alloc(0)};};
test("an unpublished target-week roster falls back to the latest week within two, keeping team and one-to-one id checks",async()=>{
 const r=await collect([],{root:setup([12,13]),client,discover:true,clock:()=>"2026-12-08T14:00:00Z"});
 const nfl=r.events.filter(e=>e.sport==="NFL");
 a.equal(nfl.length,1);a.equal(r.byStage.nfl_roster_week_fallback_2,1);
 const ids=nfl[0].roster.map(p=>p.playerId).sort();
 // Alpha One stays KC; Beta Two is DEN in both sources; Gamma Traded is DEN on ESPN but KC in the earlier week: dropped.
 a.deepEqual(ids,["00-0000011","00-0000022"]);
});
test("no fallback beyond two weeks and no roster-only additions from an earlier week",async()=>{
 const r=await collect([],{root:setup([11,12]),client,discover:true,clock:()=>"2026-12-08T14:00:00Z"});
 const nfl=r.events.filter(e=>e.sport==="NFL");
 const roster=nfl.flatMap(e=>e.roster);a.ok(!roster.some(p=>p.playerId==="00-0000033"));
 a.equal(r.byStage.nfl_roster_week_fallback_3,undefined);
});
