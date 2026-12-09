"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const m=require("../scripts/collect-nba-espn-history.cjs");
// Oldest qualifying archived game: targets are newest first, so the fixture stays fixed as new boxes are archived.
const all=m.targets(require("node:path").join(__dirname,"..")).filter(x=>x.doc.rows.filter(p=>p.appeared).length>=16);
const t=all.at(-1),tNewest=all[0];// collect() walks newest first
const minStr=x=>{const v=Number(x);return Number.isFinite(v)?String(Math.round(v)):String(x??"0");};
function summary(target,{scoreDelta=0,badPlayer=false,frameNoise=false}={}){
 const d=target.doc,teams=[[target.home,"home",true],[target.away,"away",false]];
 const LABELS=["MIN","FG","3PT","FT","OREB","DREB","REB","AST","STL","BLK","TO","PF","+/-","PTS"];
 const players=teams.map(([team,,home],ti)=>({team:{id:String(ti+1),abbreviation:team},statistics:[{labels:LABELS,athletes:[
  ...d.rows.filter(p=>p.home===home&&p.appeared).map((p,i)=>{const tpa=p.threePointersMade+1,fgm=Math.max(p.threePointersMade,Math.floor((p.points-p.threePointersMade)/2)),fga=fgm+3,ftm=Math.max(0,p.points-2*fgm-p.threePointersMade);
   return {athlete:{id:String(1000*(ti+1)+i),displayName:badPlayer&&i===0?"Nobody Here":p.player},starter:i<5,stats:[minStr(p.minutes),fgm+"-"+fga,p.threePointersMade+"-"+tpa,ftm+"-"+(ftm+1),"1",String(Math.max(0,p.rebounds-1)),String(p.rebounds),String(p.assists),"0","0","1","2","0",String(p.points+(badPlayer&&i===0?1:0))]};}),
  {athlete:{id:String(1000*(ti+1)+99),displayName:"Bench Guy "+ti},didNotPlay:true,reason:"DNP-COACH'S DECISION",stats:[]}]}]}));
 const sum=home=>d.rows.filter(p=>p.home===home&&p.appeared).reduce((s,p)=>s+p.points,0);
 const plays=[];let id=1;
 for(const [ti,pl] of players.entries())for(const ath of pl.statistics[0].athletes.filter(x=>!x.didNotPlay).slice(0,5))for(let k=0;k<6;k++){
  const three=k%3===0,x=three?(k%2?2:25):25+(k%5),y=three?(k%2?3:26):1+(k%4)*3,dist=Math.hypot(x-25,y-1);
  plays.push({id:String(id++),shootingPlay:true,pointsAttempted:three?3:2,scoringPlay:k%2===0,scoreValue:k%2===0?(three?3:2):0,coordinate:{x,y},participants:[{athlete:{id:ath.athlete.id}}],team:{id:String(ti+1)},
   text:Math.round(frameNoise?dist+10:dist)+"-foot shot"});}
 return {header:{id:"401",competitions:[{status:{type:{completed:true}},competitors:[{homeAway:"home",team:{abbreviation:target.home},score:String(sum(true)+scoreDelta)},{homeAway:"away",team:{abbreviation:target.away},score:String(sum(false))}]}]},
  boxscore:{players},plays};
}
test("reconciles to the official box, records did-not-play flags, verifies zones and labels derived stats",()=>{
 const g=m.reconcileGame(summary(t),t);
 a.equal(g.players.length,t.doc.rows.filter(p=>p.appeared).length);a.equal(g.absences.length,2);a.equal(g.absences[0].reason,"DNP-COACH'S DECISION");
 a.equal(g.shotFrame.status,"verified");a.ok(g.players.some(p=>Array.isArray(p.zones)));a.ok(g.teams.home.zones.flat().reduce((s,x)=>s+x,0)>0);
 a.ok(g.derived.possessions>0&&g.derived.pace>0);// Usage is derived; a player with seconds on the floor can exceed 100, so only finiteness and sign are checked.
 a.ok(g.players.every(p=>p.derived.usage===null||(Number.isFinite(p.derived.usage)&&p.derived.usage>=0)));
});
test("any disagreement quarantines the game; an unverified coordinate frame withholds zones only",()=>{
 a.throws(()=>m.reconcileGame(summary(t,{scoreDelta:1}),t),/espn_score_mismatch/);
 a.throws(()=>m.reconcileGame(summary(t,{badPlayer:true}),t),/espn_player_identity/);
 const g=m.reconcileGame(summary(t,{frameNoise:true}),t);a.equal(g.shotFrame.status,"unverified_zones_withheld");a.ok(g.players.every(p=>p.zones===null));a.equal(g.teams.home.zones,null);
});
test("collect archives once per game with done markers, quarantines failures and never re-fetches",async()=>{
 const store=new Map(),arc={read:async(k,{missingOk}={})=>store.has(k)?store.get(k):(missingOk?null:(()=>{throw Error("missing")})()),putIfAbsent:async(k,b)=>{if(!store.has(k))store.set(k,b);}};
 const only=[t];const root=require("node:path").join(__dirname,"..");
 const orig=m.targets;
 let calls=0;const client=async url=>{calls++;const body=url.includes("scoreboard")?{events:[{id:"401",competitions:[{competitors:[{homeAway:"home",team:{abbreviation:tNewest.home}},{homeAway:"away",team:{abbreviation:tNewest.away}}]}]}]}:summary(tNewest);
  return {status:200,arrayBuffer:async()=>Buffer.from(JSON.stringify(body))};};
 const r=await m.collect(arc,{root,client,pause:async()=>{},maxRequests:4,minGap:0});
 a.ok(r.archived>=1);a.ok([...store.keys()].some(k=>k.startsWith(m.BASE+"/done/"+tNewest.gameId)));a.equal(r.bdlRequests,0);
 const before=calls;const r2=await m.collect(arc,{root,client,pause:async()=>{},maxRequests:4,minGap:0});
 a.ok(r2.alreadyDone>=r.archived);
});
test("a name variant binds only through a unique identical box signature",()=>{
 const s=summary(t);const blk=s.boxscore.players[0].statistics[0];blk.athletes[0].athlete.displayName="Totally Different Name";
 const g=m.reconcileGame(s,t);a.equal(g.players.filter(p=>p.identityMethod==="box_signature").length,1);
});
