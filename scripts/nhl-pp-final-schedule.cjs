"use strict";
// Discover completed games from the same official public NHL schedule endpoint
// used by existing identity collection. Full Event Summary + box + landing
// independently reconcile every accepted skater; the schedule is not a grade.
const {createHash}=require("node:crypto"),dt=Date.parse,H=3600000,sha=b=>createHash("sha256").update(b).digest("hex"),hash=x=>/^[a-f0-9]{64}$/.test(x??""),bytes=x=>Buffer.from(JSON.stringify(x)+"\n");
const prefix="morning/nhl-pp-workload-v1/schedules/";
const day=t=>new Date(t).toISOString().slice(0,10);
const url=d=>"https://api-web.nhle.com/v1/schedule/"+d;
function anchors(at){const t=new Date(dt(at));t.setUTCHours(0,0,0,0);t.setUTCDate(t.getUTCDate()-t.getUTCDay());return [0,1,2,3,4,5,6].map(n=>day(t.getTime()-n*7*24*H));}
// Compare the same instant and canonical pair, never a string formatting difference.
const sameGame=(a,b)=>!!a&&!!b&&dt(a.startAt)===dt(b.startAt)&&a.teams[0]===b.teams[0]&&a.teams[1]===b.teams[1];
function parseMap(doc,at){
 if(!Array.isArray(doc?.gameWeek)||doc.gameWeek.length>8)throw Error("nhl_pp_schedule_schema");
 const m=new Map();
 for(const d of doc.gameWeek)for(const g of d.games??[]){
  const id=String(g.id),startAt=g.startTimeUTC,teams=[g.awayTeam?.abbrev,g.homeTeam?.abbrev].sort();
  if(!/^\d{4}02\d{4}$/.test(id)||!["OFF","FINAL"].includes(g.gameState)||!(dt(startAt)<dt(at)-4*H&&dt(startAt)>dt(at)-45*24*H)||!teams.every(t=>/^[A-Z]{2,3}$/.test(t??""))||teams[0]===teams[1])continue;
  const v={eventId:id,startAt,teams,roster:[]};
  if(m.has(id)&&!sameGame(m.get(id),v))m.set(id,null);else if(!m.has(id))m.set(id,v);
 }
 return m;
}
function parse(doc,at){return [...parseMap(doc,at).values()].filter(Boolean);}
async function read(a,events,at,{lookaheadHours=6,identityEvidence=null}={}){
 if(![6,24].includes(lookaheadHours))throw Error("nhl_profile_lookahead");
 const clubs=new Set(events.filter(e=>e.sport==="NHL"&&dt(e.observedAt)<=dt(at)&&dt(at)+900000<dt(e.startAt)&&dt(e.startAt)<=dt(at)+lookaheadHours*H).flatMap(e=>e.teams.map(t=>t.code))),out=new Map();
 if(!clubs.size)return [];
 for(const d of anchors(at)){
  const k=prefix+d,rb=await a.read(k+"/receipt.json",{missingOk:true});if(!rb)continue;
  const r=JSON.parse(rb);if(r.kind!=="nhl_pp_official_schedule_receipt_v1"||!hash(r.digest)||!(dt(r.observedAt)<=dt(r.readbackAt)&&dt(r.readbackAt)<=dt(at)))continue;
  const raw=await a.read(k+"/"+r.digest+".json");if(!raw||sha(raw)!==r.digest)throw Error("nhl_pp_schedule_digest");
  // Keep conflict markers across anchors, even when one competing team pair
  // lies outside today's clubs. A later matching claim cannot resurrect an ID.
  for(const [id,g] of parseMap(JSON.parse(raw),r.observedAt)){
   if(!g||out.has(id)&&!sameGame(out.get(id),g))out.set(id,null);
   else if(!out.has(id))out.set(id,{...g,scheduleDigest:r.digest,scheduleAnchor:d});
  }
 }
 // Expose only to internal candidate reconciliation, not public logs. A
 // quarantined identity may not reappear through another retained source.
 if(identityEvidence)for(const [id,g] of out)if(!g||dt(g.startAt)>dt(at)-45*24*H)identityEvidence.set(id,g);
 return [...out.values()].filter(g=>g&&dt(g.startAt)>dt(at)-45*24*H&&g.teams.some(t=>clubs.has(t))).sort((a,b)=>dt(b.startAt)-dt(a.startAt));
}
async function collect(a,at,{clock,client,store,protectedWindow}){
 // Prior weeks are immutable complete schedule snapshots; avoid freezing the
 // present unfinished week: anchor by seven days preceding today's UTC date.
 // Each run fetches at most two previously unseen anchors, then reuses.
 let requests=0;const failures={};
 for(const d of anchors(at).slice(1)){
  if(requests>=2||protectedWindow(dt(clock())))break;const k=prefix+d;
  if(await a.read(k+"/receipt.json",{missingOk:true}))continue;
  // NHL schedule calendar days can end after UTC midnight. A Saturday
  // start in the last Pacific local hour can be Sunday 07:59Z; allow the
  // existing four-hour final-age minimum before making even a daily claim.
  // Do not freeze a partial prior week just because the UTC anchor changed.
  if(dt(clock())<dt(d+"T00:00:00Z")+7*24*H+12*H){
   failures.nhl_pp_schedule_week_open=(failures.nhl_pp_schedule_week_open??0)+1;continue;
  }
  if(!await a.putIfAbsent(k+"/attempts/"+day(dt(at))+".json",bytes({date:d,observedAt:clock()})))continue;
  try{requests++;const r=await client(url(d),{redirect:"error",signal:AbortSignal.timeout(10000)});if(!r.ok)throw Error("http_"+r.status);
   const b=Buffer.from(await r.arrayBuffer());if(!b.length||b.length>3e6)throw Error("nhl_pp_schedule_size");
   const observedAt=clock(),doc=JSON.parse(b),games=parse(doc,observedAt);
   // A delayed live game or a recently started final may still be excluded
   // by parseMap's four-hour gate, even after nominal calendar closure.
   // A held response is not a complete weekly locator; preserve the daily
   // attempt and allow only a normal later eligible day to reconsider it.
   if(doc.gameWeek.some(w=>(w.games??[]).some(g=>/^\d{4}02\d{4}$/.test(String(g.id))&&
      (["PRE","LIVE","CRIT"].includes(g.gameState)||
       Number.isFinite(dt(g.startTimeUTC))&&dt(g.startTimeUTC)<=dt(observedAt)&&dt(g.startTimeUTC)>=dt(observedAt)-4*H))))
    throw Error("nhl_pp_schedule_in_progress");
   if(!games.length)throw Error("nhl_pp_schedule_no_completed_games");
   const digest=sha(b);await store(a,k+"/"+digest+".json",b);
   const readbackAt=clock();if(protectedWindow(dt(readbackAt)))break;
   await store(a,k+"/receipt.json",bytes({kind:"nhl_pp_official_schedule_receipt_v1",digest,observedAt,readbackAt}));
  }catch(e){const reason=/^[a-z_0-9]+$/.test(e.message)?e.message:"unclassified";failures[reason]=(failures[reason]??0)+1;if(reason==="http_403"||reason==="http_429")break;}
 }
 return {requests,failures};
}
module.exports={collect,read,parse,anchors};
