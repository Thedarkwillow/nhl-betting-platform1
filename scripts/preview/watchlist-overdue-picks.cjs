"use strict";
// Temporary, read-only: why posted NFL picks of a date have no final. Prints counts and reasons only (no names or ids).
const W=require("../goblin-watchlist-record.cjs"),R=require("../resolve-pending-participation.cjs"),M=require("../morning-paper-research.cjs");
const {readSettlement}=require("../../src/settlement-archive.cjs"),{archiveFrom}=require("../morning-board-identity-join.cjs");
const real=archiveFrom(process.env),root=require("node:path").resolve(__dirname,"../.."),now=Date.now(),log=x=>console.log(JSON.stringify(x));
const mem=new Map();
const a=new Proxy(real,{get(t,k){
 if(k==="read")return async(key,o)=>mem.has(key)?mem.get(key):t.read(key,o);
 if(k==="putIfAbsent")return async(key,b)=>{if(mem.has(key))return false;mem.set(key,Buffer.from(b));return true;};
 if(/put|write|delete/i.test(String(k)))return ()=>{throw Error("read_only_preview");};
 const v=t[k];return typeof v==="function"?v.bind(t):v;}});
(async()=>{
 const finals=M.history(root,new Date(now).toISOString(),{sport:"NFL"}),part=await R.readParticipation(a,now,9);
 const inFinal=new Set(finals.filter(v=>v.officialFinal===true).map(v=>v.playerId+"|"+v.eventId));
 const C=require("../current-independent-identity.cjs"),deps={discover:require("../multisport-board-model-intake.cjs").discover,convert:M.fromPartner,exactOffers:M.exactOffers,
  asOfIdentity:(x,at,{fileCache=null}={})=>C.asOfIdentity(x,at,{local:()=>require("../build-current-prop-identity-context.cjs").build(require("../build-current-prop-nfl-rush-context.cjs").ROOT,at,{cache:fileCache}).events})};
 const todo=[];
 for(const date of ["2026-12-26","2026-12-28"]){
  const picks=(await W.readPosts(a,date)).filter(p=>p.sport==="NFL"),ids=await W.resolveIdentities(a,picks,deps,date,now);
  const kid=p=>{const c=W.pickKey(p);return ids.get(c)??ids.get(p.offerId);};
  const graded=W.gradePicks(picks,ids,finals,now,part).filter(g=>g.outcome==="pending");
  log({date,nflPicks:picks.length,pending:graded.length});
  for(const g of graded){const id=kid(g);todo.push({date,g,id});}
 }
 const label=new Map(),who=id=>{const k=id?.playerId+"|"+id?.eventId;if(!label.has(k))label.set(k,"P"+(label.size+1));return label.get(k);};
 const seen=new Map(),keys=new Set(todo.map(x=>x.id?.playerId+"|"+x.id?.eventId));
 for(let i=0;i<=6;i++){const d=new Date(now-8*3600000-i*86400000).toISOString().slice(0,10);
  for(const s of ["","-recovery"]){let got=null;try{got=await readSettlement(a,"morning/paper-cal-v1/assessments/"+d+s+".json");}catch(e){log({settlement:d+s,error:String(e.message).slice(0,60)});}
   for(const r of got?.doc?.grades??[]){const k=r.playerId+"|"+r.eventId;if(!keys.has(k))continue;const m=seen.get(k)??seen.set(k,{}).get(k),n=[r.platform,r.market,r.outcome].join("|");m[n]=(m[n]??0)+1;}}}
 const S=await R.nflEvidence(todo.filter(x=>x.id).map(x=>({eventId:x.id.eventId})),fetch);
 for(const {date,g,id} of todo){const m=/^(\d{4})_(\d{2})_/.exec(String(id?.eventId)),k=id?.playerId+"|"+id?.eventId,team=m?S.rosterTeam(m[1],Number(m[2]),String(id.playerId)):null;
  const receipts={};for(const r of part)if(r.playerId+"|"+r.eventId===k){const n=[r.outcome,r.market,r.settlement?.reason,r.settlement?.verification??"-",Date.parse(r.startAt??r.identity?.startAt)===Date.parse(g.gameStartAt)].join("|");receipts[n]=(receipts[n]??0)+1;}
  let res=null;
  if(id){mem.clear();const row={sport:"NFL",slot:"watchlist",platform:"PrizePicks",offerId:g.offerId,asOf:g.observedAt,playerId:id.playerId,eventId:id.eventId,startAt:id.startAt,team,market:g.market,line:g.line,period:"full_game",outcome:"pending"};
   const out=await R.run(a,{rowsOf:async()=>[row]});res={counts:out.counts,zero:out.diagnostics.nflZero};}
  log({date,tier:g.tier??"goblin",market:g.market,side:g.side,reason:g.reason,finalStage:g.finalStage,player:who(id),onWeeklyRoster:!!team,anyFinal:inFinal.has(k),context:g.researchContext??null,receipts,frozenRows:seen.get(k)??null,resolver:res});
 }
})().catch(e=>{console.error(String(e.stack).slice(0,800));process.exitCode=1;});
