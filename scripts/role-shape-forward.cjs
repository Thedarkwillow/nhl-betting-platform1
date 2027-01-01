"use strict";
// Forward test of the fixed NFL role-shape rule. `freeze` scores today's frozen NFL Standard offers before their games and
// writes one immutable restricted document; `report` grades every archived forecast from official finals and logs counts and
// rates only. Research only: never a qualification input, never delivered.
const path=require("node:path"),dt=Date.parse,ROOT=path.join(__dirname,"..");
const M=require("../src/role-shape-model.cjs"),{ROLE_RULE,rulePicks}=require("../src/role-shape-rule.cjs");
const PREFIX="morning/role-shape-v1",LEAD=15*60000;
const ptDay=new Intl.DateTimeFormat("en-CA",{timeZone:"America/Los_Angeles",year:"numeric",month:"2-digit",day:"2-digit"});
const day=(d,n)=>new Date(dt(d+"T12:00:00Z")+n*86400000).toISOString().slice(0,10);
const log=x=>console.log(JSON.stringify(x));
const eligible=(r,t)=>r.sport===ROLE_RULE.sport&&(r.tier??"standard")==="standard"&&(r.period??"full_game")==="full_game"&&["PrizePicks","Underdog"].includes(r.platform)&&dt(r.startAt)>t+LEAD&&dt(r.asOf)<=t;
// Every forecast uses only finals available at the freeze clock `at`.
function forecasts(open,finals,at){
 const S=require("../src/model-challenger-evaluation.cjs"),idx=S.indexHistory(finals);
 const model=M.fit(finals,{cutMs:dt(at),markets:[...new Set(open.map(r=>r.sport+"|"+r.market))]}),out=[];
 for(const r of open){const x=M.score(model,{...r,playerId:String(r.playerId),asOf:at},idx,S.opponentFactor);if(!x)continue;
  out.push({platform:r.platform,sport:r.sport,market:r.market,tier:"standard",offerId:String(r.offerId),playerId:String(r.playerId),eventId:String(r.eventId),line:r.line,startAt:r.startAt,offerAsOf:r.asOf,asOf:at,
   p:x.p,anchored:M.anchor({b:ROLE_RULE.slope},x.p)});}
 return out;
}
async function freeze(a,{now=()=>Date.now(),history=require("./morning-paper-research.cjs").history}={}){
 const t=now(),at=new Date(t).toISOString(),date=ptDay.format(t),C=require("./challenger-pregame-snapshot.cjs");
 if(C.protectedWindow(t))return {status:"protected_window_skip"};
 const open=(await C.todaysRows(a,date)).filter(r=>eligible(r,t));if(!open.length)return {status:"no_open_nfl_offers",date};
 const rows=forecasts(open,history(ROOT,at,{context:true,sport:"NFL",retainFiles:false}),at);if(!rows.length)return {status:"no_scored_offers",open:open.length};
 // The write must land before the games: an offer whose game started while this ran is left out.
 const kept=rows.filter(r=>dt(r.startAt)>now()+LEAD),body=Buffer.from(JSON.stringify({kind:"restricted_role_shape_forecast_v1",researchOnly:true,rule:ROLE_RULE.id,asOf:at,rows:kept}));
 await require("./morning-board-identity-join.cjs").immutable(a,PREFIX+"/"+date+"/"+at.replace(/[:.]/g,"-")+".json",body);
 // Listing is not available to this key, so the day index is a numbered, write-once chain.
 for(let i=0;i<50;i++){const k=PREFIX+"/"+date+"/index/"+i+".json";if(await a.read(k,{missingOk:true}))continue;
  await require("./morning-board-identity-join.cjs").immutable(a,k,Buffer.from(JSON.stringify({key:PREFIX+"/"+date+"/"+at.replace(/[:.]/g,"-")+".json"})));break;}
 return {status:"frozen",date,open:open.length,scored:kept.length,picks:kept.filter(r=>Math.abs(r.p-0.5)>=ROLE_RULE.strength).length};
}
async function readForecasts(a,from,to){
 const rows=[];for(let d=from;d<=to;d=day(d,1))for(let i=0;i<50;i++){const b=await a.read(PREFIX+"/"+d+"/index/"+i+".json",{missingOk:true});if(!b)break;
  const doc=JSON.parse(await a.read(JSON.parse(b).key));if(doc.rule===ROLE_RULE.id)rows.push(...doc.rows);}
 return rows;
}
const outcome=(v,l)=>v>l?"higher":v<l?"lower":"push";
async function report(a,{now=()=>Date.now(),history=require("./morning-paper-research.cjs").history}={}){
 const t=now(),{clustered,judge}=require("./preview/early-line-edge.cjs"),{isPostseasonEvent}=require("../src/nfl-postseason.cjs");
 const all=await readForecasts(a,day(ROLE_RULE.from,-7),ptDay.format(t)),finals=new Map();
 for(const v of history(ROOT,new Date(t).toISOString(),{sport:"NFL"}))finals.set(JSON.stringify([v.market,v.playerId,v.eventId]),v.value);
 const graded=[];let waiting=0;
 for(const r of all){const v=finals.get(JSON.stringify([r.market,r.playerId,r.eventId]));if(v===undefined){waiting++;continue;}
  graded.push({...r,slate:ptDay.format(dt(r.startAt)),result:outcome(v,r.line)});}
 const regular=rulePicks(graded.filter(r=>!isPostseasonEvent(r.eventId))),post=rulePicks(graded.filter(r=>isPostseasonEvent(r.eventId))),n=regular.length;
 return {kind:"nfl_role_shape_rule",at:new Date(t).toISOString(),rule:ROLE_RULE,forecasts:all.length,withoutFinal:waiting,judgement:judge(regular,ROLE_RULE),soFar:clustered(regular,x=>x.hit),playoffs:clustered(post,x=>x.hit),
  brier:n?Object.fromEntries(["p","anchored"].map(k=>[k,Math.round(regular.reduce((s,x)=>s+(x[k]-Number((x.side==="higher")===(x.hit===1)))**2,0)/n*1e4)/1e4])):null};
}
module.exports={PREFIX,eligible,forecasts,freeze,readForecasts,report};
if(require.main===module)(async()=>{const a=require("./morning-board-identity-join.cjs").archiveFrom(process.env),mode=process.argv[2];
 if(!["freeze","report"].includes(mode))throw Error("mode");log(await (mode==="freeze"?freeze:report)(a));
})().catch(e=>{console.error(JSON.stringify({status:"role_shape_forward_failed",reason:String(e?.message??"").replace(/[^A-Za-z0-9 _.:-]/g,"").slice(0,160)}));process.exitCode=1;});
