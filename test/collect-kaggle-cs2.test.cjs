"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {parseCsv,mapRecords,collect,readLatest,BASE}=require("../scripts/collect-kaggle-cs2.cjs");
const STATS=["kills","deaths","assists","adr","kast","kddiff"];
const head=["match_id","game_id","tournament","team1_id","team1","team2_id","team2","score1_match","score2_match","is_total","bestOf","score1_game","score2_game","map_id","map_name","datetime","team1_win","games_played"];
for(const s of [1,2])for(let p=1;p<=5;p++)head.push(`team${s}_player${p}_id`);
for(const s of [1,2])for(let p=1;p<=5;p++)head.push(`team${s}_player${p}`);
for(const s of [1,2])for(let p=1;p<=5;p++)for(const k of STATS)head.push(`team${s}_player${p}_${k}`);
function row(m,g,{total=false,missing=false}={}){
 const v={match_id:m,game_id:g,tournament:'"Cup, Season 1"',team1_id:"10",team1:"A",team2_id:"20",team2:"B",score1_match:2,score2_match:0,is_total:total?"True":"False",bestOf:3,score1_game:13,score2_game:9,map_id:1,map_name:"de_mirage",datetime:"2026-11-30 18:00:00",team1_win:1,games_played:2};
 for(const s of [1,2])for(let p=1;p<=5;p++){v[`team${s}_player${p}_id`]=missing&&s===2&&p===5?"":String(s*100+p)+".0";v[`team${s}_player${p}`]="n";for(const k of STATS)v[`team${s}_player${p}_${k}`]=k==="kast"?"71.4":"15";}
 return head.map(h=>v[h]).join(",");
}
const csv=n=>[head.join(","),...Array.from({length:n},(_,i)=>row(1000+i,5000+i)),row(1,1,{total:true}),row(2,2,{missing:true})].join("\n")+"\n";
test("CSV parser keeps quoted commas",()=>{assert.deepEqual(parseCsv('a,b\n"x, y",2\n'),[["a","b"],["x, y","2"]]);});
test("map records keep 10 identified players and reject aggregates and gaps",()=>{
 const r=mapRecords(csv(3),{version:14});
 assert.equal(r.records.length,3);assert.equal(r.rejected.aggregate_row,1);assert.equal(r.rejected.players_incomplete,1);
 const m=r.records[0];assert.equal(m.tournament,"Cup, Season 1");assert.equal(m.rounds,22);assert.equal(m.startAt,"2026-11-30T18:00:00.000Z");
 assert.equal(m.players.length,10);assert.equal(m.players[0].playerId,"101");assert.equal(m.players[0].kills,15);assert.equal(m.players[9].teamId,"20");
 assert.ok(!("name" in m.players[0]));
});
function memArchive(){const s=new Map();return {s,read:async(k,{missingOk}={})=>{if(!s.has(k)){if(missingOk)return null;throw Error("missing");}return s.get(k);},putIfAbsent:async(k,b)=>{if(s.has(k))return false;s.set(k,Buffer.from(b));return true;}};}
test("collect archives each version once with license, digest and clock; readLatest round-trips",async()=>{
 const a=memArchive(),body=Buffer.from(csv(1200));let downloads=0;
 const client=async(url,{headers})=>{assert.equal(headers.Authorization,"Bearer k");
  if(url.includes("/datasets/view/"))return {ok:true,status:200,json:async()=>({currentVersionNumber:14,lastUpdated:"2026-12-05T23:31:55Z",licenseName:"CC BY-SA 4.0"})};
  downloads++;return {ok:true,status:200,arrayBuffer:async()=>body};};
 const r=await collect(a,{KAGGLE_KEY:"k"},{client,now:()=>new Date("2026-12-12T07:00:00Z")});
 assert.equal(r.status,"archived_immutable_readback_verified");assert.equal(r.maps,1200);assert.equal(r.indexPart,1);
 const again=await collect(a,{KAGGLE_KEY:"k"},{client});assert.equal(again.status,"version_already_archived");assert.equal(downloads,1);
 const m=JSON.parse(a.s.get(BASE+"/versions/14.json").toString());assert.equal(m.license,"CC BY-SA 4.0");assert.equal(m.upstreamSource,"unstated_by_uploader");assert.equal(m.responseSha256.length,64);
 const latest=await readLatest(a);assert.equal(latest.records.length,1200);assert.equal(latest.manifest.datasetVersion,14);
});
test("collect stops on a license change or missing key",async()=>{
 assert.equal((await collect(memArchive(),{})).status,"missing_credential");
 const client=async()=>({ok:true,status:200,json:async()=>({currentVersionNumber:15,licenseName:"Other (specified in description)"})});
 assert.equal((await collect(memArchive(),{KAGGLE_KEY:"k"},{client})).status,"license_changed");
});

test("maps with 8 or 9 players are handed over separately, marked partial, and never counted as complete",()=>{
 const K=require("../scripts/collect-kaggle-cs2.cjs"),head=["match_id","game_id","team1_id","team2_id","map_name","datetime","is_total","score1_game","score2_game"];
 for(const s of [1,2])for(let p=1;p<=5;p++)head.push(`team${s}_player${p}_id`,`team${s}_player${p}_kills`);
 const row=(g,missing)=>["5",g,"1","2","m","2026-12-01 12:00:00","False","13","7",...Array.from({length:10},(_,i)=>i<missing?["",""]:[String(100+i),"15"]).flat()],text=[head,row("1",0),row("2",1),row("3",3)].map(x=>x.join(",")).join("\n");
 const partial=[],r=K.mapRecords(text,{partial});assert.equal(r.records.length,1);assert.equal(r.records[0].partial,undefined);assert.deepEqual(partial.map(x=>[x.gameId,x.partial,x.players.length]),[["2",true,9]]);
 assert.equal(K.mapRecords(text).records.length,1);assert.equal(r.rejected.players_incomplete,2);
});
