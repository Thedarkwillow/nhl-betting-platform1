"use strict";
// Restricted independent role challenger. No new board pulls, no paid APIs,
// no changes to frozen snapshots, qualification or Discord.
const path=require("node:path");
const D=require("../src/nfl-depth-chart-context.cjs");
const dt=Date.parse,MIN_LEAD=15*60000,MAX_BODY=2*1024*1024;
const keyOf=x=>JSON.stringify([x.platform,x.offerId,x.asOf,x.sport,x.market,x.tier,x.line,dt(x.startAt)]);
const bytes=x=>Buffer.from(JSON.stringify(x)+"\n");
const PREFIX="morning/nfl-depth-chart-research-v1";
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function collect(team,{fetcher=fetch,clock=()=>Date.now()}={}){
 const host=D.HOSTS[team];if(!host)throw Error("depth_team_unknown");
 const url="https://www."+host+"/team/depth-chart";
 const res=await fetcher(url,{redirect:"error",signal:AbortSignal.timeout(15000),headers:{accept:"text/html","user-agent":"PropNexus public depth-chart research (one request per eligible team)"}});
 if(!res.ok||!/^text\/html\b/i.test(res.headers.get("content-type")??""))throw Error("depth_source_unavailable");
 if(!res.body)throw Error("depth_body_missing");
 const chunks=[];let size=0;
 for await(const chunk of res.body){size+=chunk.length;if(size>MAX_BODY)throw Error("depth_body_too_large");chunks.push(Buffer.from(chunk));}
 const body=Buffer.concat(chunks),html=body.toString("utf8"),rows=D.parse(html,{allowRepeatedPlayerHeader:team==="DET"});
 return {team,url,readAt:new Date(clock()).toISOString(),sha256:D.hash(body),httpStatus:res.status,bytes:size,kind:"team_published_unconfirmed_depth_chart",rows};
}
async function audit(){
 // One fresh request per team; no secrets or archive writes in PR checks.
 const teams=["WAS","NE","MIN","DET"],out=[],failures=[];
 for(const team of teams){try{const c=await collect(team);out.push({team,rows:c.rows.length,players:c.rows.reduce((n,r)=>n+r.slots.flatMap(s=>s.names).length,0),readAt:c.readAt,sha256:c.sha256,httpStatus:c.httpStatus});}catch{failures.push(team);}await pause(750);}
 console.log(JSON.stringify({status:failures.length?"source_readback_incomplete":"source_readback_verified",sources:out,failures,paidRequests:0}));
 if(failures.length||out.length!==teams.length)process.exitCode=1;
}
function rosterRole(offer,event,chart){
 if(!event||event.sport!=="NFL"||String(event.eventId)!==String(offer.eventId)||dt(event.startAt)!==dt(offer.startAt)||!event.teams?.some(t=>D.canon(t.code)===D.canon(offer.team))||!event.teams?.some(t=>D.canon(t.code)===D.canon(offer.opponent)))return {status:"event_identity_unverified"};
 const own=event.roster.filter(r=>String(r.playerId)===String(offer.playerId)&&D.canon(r.team)===D.canon(offer.team));
 if(own.length!==1||!own[0].name||!own[0].position)return {status:"player_identity_unverified"};
 const role=D.lookup(chart,own[0].name,own[0].position);
 if(role.status!=="verified_listed_role")return role;
 // All higher-listed teammates resolve against the exact current event roster.
 const peerIds=[];
 for(const assignment of role.assignments)for(const name of assignment.higher){
  const matches=event.roster.filter(r=>D.canon(r.team)===D.canon(offer.team)&&D.norm(r.name)===D.norm(name));
  if(matches.length!==1)return {status:"higher_role_identity_unverified",rank:role.rank,assignments:role.assignments};
  peerIds.push(String(matches[0].playerId));
 }
 return {...role,higherPeerIds:[...new Set(peerIds)]};
}
async function run(a,{clock=()=>Date.now(),root=path.join(__dirname,".."),readSource=collect}={}){
 const S=require("./challenger-pregame-snapshot.cjs"),V=require("./v5-pregame-rescore.cjs"),I=require("./current-independent-identity.cjs");
 const {immutable}=require("./morning-board-identity-join.cjs"),{dayClock}=require("./public-morning-readiness.cjs");
 const now=clock();if(S.protectedWindow(now))return {status:"protected_window_skip"};
 const date=dayClock(now).date,at=new Date(now).toISOString();
 const selected=V.select(await S.readSnapshots(a,date),now).filter(x=>x.row.sport==="NFL");
 if(!selected.length)return {status:"no_nfl_rows_in_horizon",date};
 const freeze=new Map(),duplicate=new Set();
 for(const r of (await S.todaysRows(a,date)).filter(r=>r.sport==="NFL")){
  const k=keyOf(r);if(freeze.has(k)){const old=freeze.get(k);if(["playerId","eventId","team","opponent"].some(f=>String(old[f])!==String(r[f])))duplicate.add(k);}
  else freeze.set(k,r);
 }
 const {events,digests}=await I.read(a,at);
 if(!digests.length)return {status:"identity_receipts_missing",date};
 const {hold}=V.decisionsFrom(await require("./context-holds.cjs").readHolds(a,date),now);
 const pairs=selected.map(p=>({p,offer:duplicate.has(keyOf(p.row))?null:freeze.get(keyOf(p.row))})).filter(x=>x.offer);
 const teams=[...new Set(pairs.map(x=>D.canon(x.offer.team)))].filter(t=>D.HOSTS[t]);
 const charts=new Map(),failed=[];
 // One bounded request per exact upcoming team; no retry loops.
 for(const team of teams){
  if(S.protectedWindow(clock()))return {status:"protected_window_skip",date};
  try{const c=await readSource(team,{clock});if(c.team!==team||!D.digest(c.sha256)||!(dt(c.readAt)>=now&&dt(c.readAt)<=clock()))throw Error("source_scope");
   const raw=bytes({kind:"restricted_team_depth_chart_v1",...c});const digest=D.hash(raw),sourceKey=PREFIX+"/"+date+"/sources/"+team+"/"+digest+".json";
   await immutable(a,sourceKey,raw);charts.set(team,{...c,sourceKey,sourceDigest:digest,readbackAt:new Date(clock()).toISOString()});
  }catch{failed.push(team);}await pause(750);
 }
 const scoreAt=new Date(clock()).toISOString();
 if(S.protectedWindow(dt(scoreAt)))return {status:"protected_window_skip",date};
 const history=require("./morning-paper-research.cjs").history(root,scoreAt,{context:true,sport:"NFL"});
 const output=[],counts={selected:selected.length,exactOffers:pairs.length,sourceTeams:charts.size,failedTeams:failed.length,ranked:0,reserve:0,shared:0,roleUnverified:0,compared:0,changedFromEmpirical:0,changedFromV4:0,hold:0};
 for(const {p,offer} of pairs){
  if(!(dt(offer.startAt)>clock()+MIN_LEAD))continue;
  const chart=charts.get(D.canon(offer.team)),event=events.find(e=>e.sport==="NFL"&&String(e.eventId)===String(offer.eventId)&&dt(e.startAt)===dt(offer.startAt));
  const role=rosterRole(offer,event,chart),candidate=D.score(history,offer,scoreAt,role);
  const decision=hold.get(JSON.stringify([offer.platform,offer.offerId,offer.asOf]))??null;
  const status=decision?.injuryStatus??null;
  const availabilityRisk=decision?.hold===true||!status||/out|inactive|doubtful|questionable|unknown|unconfirmed/i.test(status);
  const peerOut=role.higherPeerIds?.filter(id=>decision?.availabilityIds?.teammatesOut?.includes(id))??[];
  if(role.status==="verified_listed_role"){counts.ranked++;if(role.rank>1)counts.reserve++;if(role.coRank)counts.shared++;}else counts.roleUnverified++;
  // An injury to a higher-listed teammate changes the scenario, not the player's confirmed promotion.
  // No score becomes approved: depth-conditioned historical weights require prospective validation.
  if(candidate.context){counts.compared++;if(Math.abs(candidate.deltaHigher)>1e-9)counts.changedFromEmpirical++;
   if(Math.abs(candidate.context.higher-p.row.pHigher.v4)>1e-9)counts.changedFromV4++;}
  counts.hold++;
  output.push({platform:offer.platform,sport:"NFL",offerId:offer.offerId,tier:offer.tier,market:offer.market,line:offer.line,asOf:offer.asOf,startAt:offer.startAt,
   playerId:offer.playerId,eventId:offer.eventId,team:offer.team,source:chart?{key:chart.sourceKey,digest:chart.sourceDigest,readbackAt:chart.readbackAt}:null,
   availability:{status,availabilityRisk,decisionAt:decision?.at??null,higherPeerOut:peerOut},
   depth:role,candidate,archivedModels:p.row.pHigher,snapshotReadbackAt:p.readbackAt,
   disposition:"hold_research_only",approved:false,qualificationEligible:false});
 }
 const done=clock(),rows=output.filter(r=>dt(r.startAt)>done+MIN_LEAD);
 if(S.protectedWindow(done))return {status:"protected_window_skip",date};
 if(!rows.length)return {status:"no_eligible_rows",date,...counts};
 const doc=bytes({kind:"restricted_nfl_depth_chart_research_v1",date,startedAt:at,completedAt:new Date(done).toISOString(),identityDigests:digests,
   researchOnly:true,approved:false,paidRequests:0,counts,rows});
 const d=D.hash(doc),k=PREFIX+"/"+date+"/predictions/"+d+".json";
 await immutable(a,k,doc);const readbackAt=new Date(clock()).toISOString();
 const timely=rows.filter(r=>dt(r.startAt)>dt(readbackAt)+MIN_LEAD);
 const receiptKey=PREFIX+"/"+date+"/receipts/"+d+".json",receipt=bytes({kind:"restricted_nfl_depth_chart_research_receipt_v1",key:k,digest:d,readbackAt,rows:rows.length,timelyRows:timely.length});
 await immutable(a,receiptKey,receipt);
 let indexed=false;
 for(let i=0;i<200;i++){
  const indexKey=PREFIX+"/"+date+"/index/"+i+".json",pointer=bytes({receiptKey,receiptDigest:D.hash(receipt),digest:d});
  if(await a.putIfAbsent(indexKey,pointer)){const check=await a.read(indexKey);if(!check||D.hash(check)!==D.hash(pointer))throw Error("depth_index_readback");indexed=true;break;}
 }
 if(!indexed)throw Error("depth_index_capacity");
 return {status:!charts.size?"sources_unavailable_held":failed.length?"partial_depth_chart_readback_held":"depth_chart_research_readback_verified",date,readbackAt,archiveDigest:d,...counts,archived:rows.length,timelyRows:timely.length,paidRequests:0};
}
if(require.main===module){
 if(process.argv.includes("--audit"))audit().catch(()=>{console.error("depth source audit failed");process.exitCode=1;});
 else run(require("./morning-board-identity-join.cjs").archiveFrom(process.env)).then(r=>console.log(JSON.stringify(r))).catch(e=>{console.error(JSON.stringify({status:"depth_context_failed",reason:/^[a-z_]+$/.test(e?.message??"")?e.message:"unclassified"}));process.exitCode=1;});
}
module.exports={collect,audit,rosterRole,run};
