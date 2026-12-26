"use strict";
// League-published preview flags and projected lines, never active or workload confirmation.
const {spawn}=require("node:child_process");
const {ROOT}=require("./build-current-prop-nfl-rush-context.cjs");
const {build}=require("./build-current-prop-identity-context.cjs");
const {archiveFrom,immutable,sha}=require("./morning-board-identity-join.cjs");
const {dayClock}=require("./public-morning-readiness.cjs");
const dt=Date.parse,clock=()=>new Date().toISOString(),digest=x=>/^[a-f0-9]{64}$/.test(x??"");
const pinned="b2eb1f2a5e02b9c34890312f8a446acbd0605e79fc1c4b31f359c0d3325b4ae7";
const names={ANA:"Anaheim Ducks",BOS:"Boston Bruins",BUF:"Buffalo Sabres",CAR:"Carolina Hurricanes",CBJ:"Columbus Blue Jackets",CGY:"Calgary Flames",CHI:"Chicago Blackhawks",COL:"Colorado Avalanche",DAL:"Dallas Stars",DET:"Detroit Red Wings",EDM:"Edmonton Oilers",FLA:"Florida Panthers",LAK:"Los Angeles Kings",MIN:"Minnesota Wild",MTL:"Montreal Canadiens",NJD:"New Jersey Devils",NSH:"Nashville Predators",NYI:"New York Islanders",NYR:"New York Rangers",OTT:"Ottawa Senators",PHI:"Philadelphia Flyers",PIT:"Pittsburgh Penguins",SEA:"Seattle Kraken",SJS:"San Jose Sharks",STL:"St Louis Blues",TBL:"Tampa Bay Lightning",TOR:"Toronto Maple Leafs",UTA:"Utah Mammoth",VAN:"Vancouver Canucks",VGK:"Vegas Golden Knights",WPG:"Winnipeg Jets",WSH:"Washington Capitals"};
const bytes=x=>Buffer.from(JSON.stringify(x)+"\n"),slug=x=>x.toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"");
const slots=["early","midday","afternoon","manual","repair"],freshMs=2*3600000;
const base=(date,slot)=>"morning/nhl-official-preview-v1/"+date+"/"+slot;
async function pinnedEvents(a,at){
 const raw=await a.read("morning/2026-12-01/09/odds-dfs/replay-identity-"+pinned+".json",{missingOk:true});
 if(!raw||sha(raw)!==pinned)return [];
 const d=JSON.parse(raw);
 if(d.kind!=="independent_dfs_identity_replay_context_v1"||d.sourceRun!==46724091869||!Array.isArray(d.events))return [];
 return d.events.filter(e=>dt(e.observedAt)<=dt(at)&&dt(e.observedAt)<dt(e.startAt)-900000&&e.identityProofs?.length>=2&&e.identityProofs.every(digest));
}
function targets(events,at,packets=[]){
 const m=new Map(),bad=new Set();
 for(const e of events){
  if(e.sport!=="NHL"||!/^\d{4}02\d{4}$/.test(String(e.eventId))||!Array.isArray(e.roster)||e.teams?.length!==2||!(dt(e.observedAt)<=dt(at)&&dt(e.startAt)>dt(at)+900000&&dt(e.startAt)<=dt(at)+16*3600000))continue;
  const home=e.teams.find(t=>t.homeAway==="home")?.code,away=e.teams.find(t=>t.homeAway==="away")?.code;
  if(!names[home]||!names[away]||home===away)continue;
  const k=String(e.eventId),old=m.get(k);
  if(old&&(old.startAt!==e.startAt||old.home!==home||old.away!==away))bad.add(k);
  if(!old||dt(e.observedAt)>dt(old.observedAt))m.set(k,{...e,home,away});
 }
 const covered=e=>packets.some(p=>dt(p.readbackAt)<=dt(at)&&dt(at)-dt(p.readbackAt)<=freshMs&&p.sources.some(s=>String(s.gameId)===String(e.eventId)&&s.startAt===e.startAt&&s.home===e.home&&s.away===e.away)&&[...p.rows,...p.projectedRoles].some(r=>String(r.gameId)===String(e.eventId)&&r.eventStartsAt===e.startAt));
 return [...m].filter(([k])=>!bad.has(k)).map(([,e])=>e).sort((a,b)=>Number(covered(a))-Number(covered(b))||dt(a.startAt)-dt(b.startAt)).slice(0,8);
}
function url(e){
 const p=new Intl.DateTimeFormat("en-US",{timeZone:"America/New_York",month:"long",day:"numeric",year:"numeric"}).formatToParts(new Date(e.startAt)),get=k=>p.find(x=>x.type===k)?.value;
 return "https://www.nhl.com/news/"+slug(names[e.away])+"-"+slug(names[e.home])+"-game-preview-"+get("month").toLowerCase()+"-"+get("day")+"-"+get("year");
}
function decode(x){
 return new Promise((resolve,reject)=>{
  const p=spawn("python3",["scripts/independent-nhl-preview-parser.py"],{cwd:ROOT,stdio:["pipe","pipe","ignore"]});let out="";
  p.stdout.on("data",b=>{out+=b;if(out.length>1000000)p.kill();});
  p.on("error",reject);p.stdin.on("error",reject);p.on("close",code=>{if(code!==0)reject(Error("preview_scope_unverified"));else try{resolve(JSON.parse(out));}catch{reject(Error("preview_schema"));}});
  p.stdin.end(JSON.stringify(x));
 });
}
async function source(url){
 const r=await fetch(url,{headers:{Accept:"text/html"},signal:AbortSignal.timeout(15000),redirect:"error"});
 if(!r.ok)throw Error("source_http_"+r.status);
 const b=Buffer.from(await r.arrayBuffer());if(!b.length||b.length>4000000)throw Error("source_size");return b;
}
function validate(d){
 if(d?.kind!=="restricted_nhl_preview_context_v1"||!Number.isFinite(dt(d.capturedAt))||d.projectedLineupsNotFinal!==true||d.positiveParticipationVerified!==false||!Array.isArray(d.sources)||!d.sources.length||!Array.isArray(d.rows)||!Array.isArray(d.projectedRoles))throw Error("preview_packet");
 const sources=new Map();
 for(const s of d.sources){if(sources.has(s.gameId)||!/^\d{4}02\d{4}$/.test(String(s.gameId))||!/^https:\/\/www\.nhl\.com\/news\/[a-z0-9-]+$/.test(s.url)||!digest(s.sha256)||!names[s.home]||!names[s.away]||s.home===s.away||!(dt(s.reportedAt)<=dt(s.capturedAt)&&dt(s.capturedAt)<=dt(d.capturedAt)&&dt(d.capturedAt)<dt(s.startAt)-900000))throw Error("preview_source");sources.set(s.gameId,s);}
 for(const [rows,roles] of [[d.rows,false],[d.projectedRoles,true]]){
  const ids=new Set();
  for(const p of rows){const s=sources.get(p.gameId),k=JSON.stringify([p.gameId,p.team,p.playerId]);if(ids.has(k)||!s||!Number.isSafeInteger(p.playerId)||p.playerId<1||![s.home,s.away].includes(p.team)||p.eventStartsAt!==s.startAt||p.reportedAt!==s.reportedAt||!(roles?/^(F[1-4]|D[1-3]|G[12])$/.test(p.role):["injured","scratched","ambiguous"].includes(p.status)))throw Error("preview_row");ids.add(k);}
 }
 return d;
}
async function run(a,{now=clock,events=null,sourceRead=source,parse=decode,slot="manual"}={}){
 const at=now(),date=dayClock(dt(at)).date;if(!slots.includes(slot))throw Error("preview_slot");
 const k=base(date,slot);if(await a.read(k+"/receipt.json",{missingOk:true}))return {status:"already_archived",paidRequests:0};
 let ev=events?events(at):build(ROOT,at).events;
 if(!events){const fallback=await pinnedEvents(a,at),fresh=await require("./current-independent-identity.cjs").read(a,at);ev=[...ev,...require("./current-independent-identity.cjs").current([...fallback,...fresh.events],at)];}
 const packets=await read(a,at);
 const games=targets(ev,at,packets),sources=[],rows=[],projectedRoles=[],failures={};let requests=0,unmatchedNames=0;
 for(const g of games){
  try{const u=url(g);requests++;const raw=await sourceRead(u),capturedAt=now();if(!(dt(capturedAt)<dt(g.startAt)-900000))continue;
   const roster=g.roster.map(p=>({...p,playerId:Number(p.playerId)})).filter(p=>Number.isSafeInteger(p.playerId)&&[g.home,g.away].includes(p.team));
   const q=await parse({html:raw.toString("utf8"),game:{id:Number(g.eventId),away:g.away,home:g.home,startTimeUTC:g.startAt},roster,at:capturedAt});
   sources.push({gameId:Number(g.eventId),url:u,sha256:sha(raw),capturedAt,reportedAt:q.reportedAt,startAt:g.startAt,home:g.home,away:g.away});
   rows.push(...q.rows);projectedRoles.push(...q.projectedRoles);unmatchedNames+=q.unmatchedNames;
  }catch(e){const reason=/^source_http_\d+$/.test(e.message)?e.message:"preview_scope_unverified";failures[reason]=(failures[reason]??0)+1;if(/^source_http_(401|403|429)$/.test(reason))break;}
 }
 if(!sources.length)return {status:games.length?"no_verified_nhl_preview":"no_verified_upcoming_nhl_game",targetGames:games.length,sourceRequests:requests,failures,paidRequests:0};
 const capturedAt=now(),d=validate({kind:"restricted_nhl_preview_context_v1",capturedAt,sources,rows,projectedRoles,projectedLineupsNotFinal:true,positiveParticipationVerified:false});
 if(dayClock(dt(capturedAt)).date!==date)throw Error("preview_date_changed");
 const raw=bytes(d),h=sha(raw);await immutable(a,k+"/"+h+".json",raw);
 const readbackAt=now();if(sources.some(s=>!(dt(capturedAt)<=dt(readbackAt)&&dt(readbackAt)<dt(s.startAt)-900000)))throw Error("preview_readback_late");
 await immutable(a,k+"/receipt.json",bytes({kind:"restricted_nhl_preview_receipt_v1",sha256:h,readbackAt}));
 return {status:"nhl_preview_readback_verified",targetGames:games.length,games:sources.length,reportedStatuses:rows.length,projectedRoles:projectedRoles.length,unmatchedNames,sha256:h,readbackAt,sourceRequests:requests,failures,paidRequests:0,rawRowsPublished:0,positiveParticipationVerified:false,confirmedPregameWorkload:false};
}
async function read(a,at){
 const date=dayClock(dt(at)).date,earliest=dayClock(dt(at)-freshMs).date,packets=[];
 for(const storageDate of new Set([date,earliest]))for(const slot of slots){const k=base(storageDate,slot),b=await a.read(k+"/receipt.json",{missingOk:true});if(!b)continue;const r=JSON.parse(b);if(r.kind!=="restricted_nhl_preview_receipt_v1"||!digest(r.sha256)||!Number.isFinite(dt(r.readbackAt)))throw Error("preview_receipt");if(dt(r.readbackAt)>dt(at)||dt(at)-dt(r.readbackAt)>freshMs)continue;
  const raw=await a.read(k+"/"+r.sha256+".json");if(sha(raw)!==r.sha256)throw Error("preview_digest");const d=validate(JSON.parse(raw));if(dayClock(dt(d.capturedAt)).date!==storageDate||dt(d.capturedAt)>dt(r.readbackAt)||d.sources.some(s=>dt(r.readbackAt)>=dt(s.startAt)-900000))throw Error("preview_receipt_clock");packets.push({...d,receiptDigest:r.sha256,readbackAt:r.readbackAt});
 }return packets;
}
function lookup(packets,o,at){
 if(!(dt(o.startAt)>dt(at)+900000))return null;
 const candidates=packets.filter(p=>dt(p.readbackAt)<=dt(at)&&dt(at)-dt(p.readbackAt)<=2*3600000&&p.sources.some(s=>String(s.gameId)===String(o.eventId)&&s.startAt===o.startAt&&[s.home,s.away].includes(o.team)&&[s.home,s.away].includes(o.opponent)&&o.team!==o.opponent)).sort((a,b)=>dt(b.readbackAt)-dt(a.readbackAt));
 if(!candidates.length)return null;
 const p=candidates[0],match=x=>String(x.gameId)===String(o.eventId)&&String(x.playerId)===String(o.playerId)&&x.team===o.team&&x.eventStartsAt===o.startAt;
 const status=p.rows.find(match),role=p.projectedRoles.find(match);
 return {receiptDigest:p.receiptDigest,knownAt:p.readbackAt,status:status?.status??null,projectedRole:status?null:role?.role??null,positiveParticipationVerified:false,confirmedPregameWorkload:false};
}
if(require.main===module){const cron=process.env.GITHUB_EVENT_SCHEDULE??"",slot=cron.startsWith("50 4 ")?"early":cron.startsWith("50 11 ")?"midday":cron.startsWith("50 15 ")?"afternoon":"manual";run(archiveFrom(process.env),{slot}).then(x=>console.log(JSON.stringify(x))).catch(()=>{console.error("NHL preview evidence unavailable");process.exitCode=1;});}
module.exports={run,read,lookup,targets,pinnedEvents,decode,validate,url};
