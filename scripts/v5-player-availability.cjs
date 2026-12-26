"use strict";
// Pregame availability for any offer, straight from the injury reports the context-hold runs already archive. Held
// decisions exist only for frozen Standard offers, so a player with only Goblin, Demon, alternate or newly posted props
// had no check at all. Same reports, same status rules, exact roster identity; nothing is requested or written, and a
// report read after the clock or older than 12 hours is not used.
const {dayClock}=require("./public-morning-readiness.cjs");
const dt=Date.parse,MAX_AGE=12*3600000,norm=x=>String(x??"").normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase().replace(/[^\p{L}\p{N}]/gu,"");
const eastern=t=>new Intl.DateTimeFormat("en-CA",{timeZone:"America/New_York",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date(t));
// The official NBA report has no game date per row, so it applies only to games on the report's own Eastern date.
const reportDate=s=>/Injury-Report_(\d{4}-\d{2}-\d{2})_/.exec(String(s?.report??""))?.[1]??null;
// Not a check: no report, or the player could not be told apart in it.
const UNCHECKED=new Set(["no_report","ambiguous","team_mismatch"]);
async function reports(a,at,read){
 const t=dt(at),out={};
 for(const date of [dayClock(t).date,dayClock(t-86400000).date])
  for(const [source,doc] of Object.entries(await read(a,date,t)))if(!out[source]&&dt(doc.observedAt)<=t&&t-dt(doc.observedAt)<=MAX_AGE)out[source]=doc;
 return out;
}
async function lookup(a,offers,at,{read=null,events=null}={}){
 const H=require("./context-holds.cjs"),T=require("../src/teammate-absence.cjs"),snaps=await reports(a,at,read??H.latestSnapshots);
 const list=events??(await require("./current-independent-identity.cjs").asOfIdentity(a,at)).events,diagnostics={reports:Object.fromEntries(Object.entries(snaps).map(([k,v])=>[k,v.observedAt])),reasons:{}};
 const byEvent=new Map(list.map(e=>[e.sport+"|"+e.eventId,e])),teams=new Map(),cache=new Map(),skip=k=>{diagnostics.reasons[k]=(diagnostics.reasons[k]??0)+1;return null;};
 const usable=g=>{const o=snaps.NBAOfficial;return g.sport==="NBA"&&o&&reportDate(o)!==eastern(g.startAt)?{...snaps,NBAOfficial:undefined}:snaps;};
 const statuses=(g,event,code,opponent)=>{
  const k=[g.sport,g.eventId,code].join("|");
  if(!teams.has(k)){const team=event.teams?.find(x=>x.code===code),aliases=team?[team.code,...(team.aliases??[])].map(norm):[],s=usable(g);
   teams.set(k,new Map((event.roster??[]).filter(p=>p.team===code).map(p=>[String(p.playerId),H.statusFor(s,g.sport,p.name,code,aliases,{since:new Date(dt(at)-2*86400000).toISOString(),opponent,startAt:g.startAt})])));}
  return teams.get(k);
 };
 function forOffer(g){
  const k=JSON.stringify([g.sport,String(g.eventId),String(g.playerId),g.team]);
  if(cache.has(k))return cache.get(k);
  const event=byEvent.get(g.sport+"|"+g.eventId);let d=null;
  if(!event||dt(event.startAt)!==dt(g.startAt))d=skip("no_current_game_roster");
  else{
   const own=statuses(g,event,g.team,g.opponent),s=own.get(String(g.playerId));
   if(!s)d=skip("player_not_on_current_roster");
   else if(UNCHECKED.has(s.status))d=skip(s.status);
   else{
    const ids=(m,re)=>[...m].filter(([id,x])=>id!==String(g.playerId)&&re.test(x.status)),opp=statuses(g,event,g.opponent,g.team);
    d={at:s.observedAt??snaps[g.sport]?.observedAt??null,injuryStatus:s.status,injuryObservedAt:s.observedAt??null,injurySource:s.source??"report",startAt:g.startAt,
     availabilityIds:{teammatesOut:ids(own,T.OUT).map(([id])=>id),teammatesQuestionable:ids(own,T.UNSURE).map(([id,x])=>({id,status:x.status})),opponentOut:ids(opp,T.OUT).map(([id])=>id)}};
   }
  }
  cache.set(k,d);return d;
 }
 return {forOffer,diagnostics};
}
module.exports={lookup,reports};
