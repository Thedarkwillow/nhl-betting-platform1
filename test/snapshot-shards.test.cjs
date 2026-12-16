"use strict";
// Row shards for the pregame snapshot workers: a shard scored with the first row of every market must give V3/V4
// values bit-identical to scoring every row at once (frozen scorers, synthetic history).
const {test}=require("node:test"),a=require("node:assert/strict");
const frozen=require("../src/model-challenger-evaluation.cjs"),X=require("../src/tier-challenger-evaluation.cjs");
const S=require("../scripts/challenger-pregame-snapshot.cjs");
test("shard labels, keys and membership",()=>{
 a.deepEqual(S.shardOf("2/4"),{index:2,count:4});a.equal(S.shardOf("4/4"),null);a.equal(S.shardOf("0/1"),null);a.equal(S.shardOf(""),null);a.equal(S.shardOf(undefined),null);
 const t0=Date.parse("2026-12-15T15:45:00Z");
 a.equal(S.workKey(["v2","v4"],t0,{index:1,count:4}),"morning/challenger-pregame-v1/work/2026-12-15/2026-12-15T15-45-00-000Z/v2-v4-s1of4.json");
 a.equal(S.workKey(["v2","v4"],t0,null),"morning/challenger-pregame-v1/work/2026-12-15/2026-12-15T15-45-00-000Z/v2-v4.json");
 const rows=["a","a","b","a","c","b","a"].map(market=>({sport:"NBA",market}));
 // shard 1 of 3 = rows 1, 4 plus the first row of each market (0 = a, 2 = b, 4 = c), in the original order.
 a.deepEqual(S.shardRows(rows,{index:1,count:3}),[rows[0],rows[1],rows[2],rows[4]]);
});
test("shard results are accepted one by one",()=>{
 const keys=["a","b","c"],mine={v1:[0.1,0.2,null],v2:[0.3,null,0.4]},own=m=>mine[m],n=2;
 const w=(i,base,m,s,vals)=>({keys,shard:{index:s,count:n},values:{[base]:mine[base],[m]:vals}});
 const got=[[w(0,"v1","v3",0,[0.5,null,0.6]),w(0,"v1","v3",1,[null,0.7,null])],[w(1,"v2","v4",0,[0.8,null,null]),null]];
 a.deepEqual(S.acceptWorkers(got,keys,own,n),[{i:0,m:"v3",shard:0},{i:0,m:"v3",shard:1},{i:1,m:"v4",shard:0}]);
 // A value outside the shard, a wrong label or a differing check model rejects only that shard.
 got[0][1]=w(0,"v1","v3",1,[0.9,0.7,null]);got[1][0]={...got[1][0],shard:{index:1,count:n}};
 a.deepEqual(S.acceptWorkers(got,keys,own,n),[{i:0,m:"v3",shard:0}]);
 got[0][0]={...got[0][0],values:{...got[0][0].values,v1:[0.1,0.2000001,null]}};a.deepEqual(S.acceptWorkers(got,keys,own,n),[]);
});
test("sharded V3/V4 scoring is bit-identical to scoring every row",()=>{
 let s=7;const rnd=()=>{s=(s*1103515245+12345)%2147483648;return s/2147483648;};
 const teams=["BOS","NYK","MIA","LAL"],markets=["points","rebounds","assists"],finals=[],players=[];
 for(const t of teams)for(let k=0;k<3;k++)players.push({id:t+k,team:t,skill:5+rnd()*20});
 for(let d=0;d<45;d++){const day=new Date(Date.UTC(2026,9,1+d,0)).toISOString();
  for(const [h,w] of [[teams[d%4],teams[(d+1)%4]],[teams[(d+2)%4],teams[(d+3)%4]]]){const ev="e"+d+h;
   for(const p of players.filter(p=>p.team===h||p.team===w)){const mins=20+Math.floor(rnd()*18);
    for(const [mi,m] of markets.entries())finals.push({sport:"NBA",market:m,playerId:p.id,eventId:ev,startAt:day,availableAt:new Date(Date.parse(day)+4*3600e3).toISOString(),officialFinal:true,
     value:Math.max(0,Math.round(p.skill/(mi+1)*mins/30+(rnd()-0.5)*6)),team:p.team,opponent:p.team===h?w:h,venue:p.team===h?"home":"away",workload:{unit:"minutes",value:mins}});}}}
 const asOf="2026-11-24T16:00:00Z",open=[];let n=0;
 // assists is offered once only, so most shards hold no assists row of their own.
 for(const p of players)for(const m of markets)for(const line of m==="assists"?(p===players[5]?[2.5]:[]):[3.5,8.5,14.5])
  open.push({platform:"pp",offerId:"o"+(n++),asOf,startAt:"2026-11-25T03:00:00Z",sport:"NBA",market:m,playerId:p.id,eventId:"F"+p.team,team:p.team,opponent:teams[(teams.indexOf(p.team)+1)%4],line,tier:"standard",venue:"home"});
 const idx=frozen.indexHistory(finals),cut=frozen.slateOf("2026-11-24T16:30:00Z"),K=X.KEYS;
 const mk=()=>open.map(r=>({sport:r.sport,market:r.market,platform:r.platform,tier:r.tier,slate:cut,t:Date.parse(r.asOf),y:NaN,g:r,c:{...frozen.challengers(r,idx)}}));
 const ctx={nba:null,nhl:require("../src/nhl-context-v4.cjs").buildNhlContext(finals),nfl:null};
 const full=mk();for(const m of ["v3","v4"])X.scoreModel(m,full,[],finals,idx,cut,ctx);
 a.ok(full.every(r=>Number.isFinite(r.c[K.v3])&&Number.isFinite(r.c[K.v4])),"synthetic history fits every row");
 const count=4,sh=mk();
 for(const m of ["v3","v4"])for(let i=0;i<count;i++){const keep=sh.map((r,j)=>j%count===i?undefined:[r.c[K[m]]]);
  X.scoreModel(m,S.shardRows(sh,{index:i,count}),[],finals,idx,cut,ctx);sh.forEach((r,j)=>{if(keep[j]){if(keep[j][0]===undefined)delete r.c[K[m]];else r.c[K[m]]=keep[j][0];}});}
 for(let j=0;j<full.length;j++)for(const m of ["v3","v4"])a.ok(Object.is(full[j].c[K[m]],sh[j].c[K[m]]),"row "+j+" "+m);
});
test("sequential fallback stops at SNAPSHOT_FALLBACK_LAST_MIN",()=>{
 const t0=Date.parse("2026-12-16T15:45:00Z"),min=60000;
 a.equal(S.fallbackAllowed(t0+400*min,t0,undefined),true);a.equal(S.fallbackAllowed(t0+400*min,t0,""),true);a.equal(S.fallbackAllowed(t0+400*min,t0,"x"),true);
 a.equal(S.fallbackAllowed(t0+200*min,t0,"200"),true);a.equal(S.fallbackAllowed(t0+200*min+1,t0,"200"),false);a.equal(S.fallbackAllowed(t0,t0,"0"),true);
});
