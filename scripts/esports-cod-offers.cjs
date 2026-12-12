"use strict";
// COD original-offer pipeline (restricted archive only; counts and aggregate scores printed, never names or ids).
//  freeze <captureKey> [--dry]: bind one PrizePicks partner COD capture to BreakingPoint matches and players, forecast each
//         bound offer that starts 15+ minutes after the clock, write one immutable forecast document, read it back, and
//         append it to the forecast index. An offer (projection id, line, tier) is frozen once only; later captures of the
//         same unchanged offer are counted as already frozen. Rows whose readback is not 15+ minutes before the start are
//         kept in the document but marked retrospective and never scored as prospective.
//  grade: settle every indexed forecast from the BreakingPoint match's own per-map rows, write one immutable grade per
//         forecast document once all its rows are terminal, and print scores by tier for the model and the baselines.
// Owner-reported BreakingPoint permission (2026-12-07); courtesy limits: identifying agent, 3 s pacing, stop on 401/403/429.
const crypto=require("node:crypto"),fs=require("node:fs"),path=require("node:path");
const {archiveFrom,immutable,sha}=require("./morning-board-identity-join.cjs");
const BP=require("./collect-breakingpoint-cod.cjs");
const C=require("../src/esports-cod-offers.cjs");
const ORIGIN="https://www.breakingpoint.gg",BASE="morning/esports-cod-forecast-v1";
const UA="nhl-betting-platform1-research/1.0 (owner-permitted statistics research; github.com/Thedarkwillow/nhl-betting-platform1)";
const dt=Date.parse,MIN_LEAD=15*60000;
const revision=()=>crypto.createHash("sha256").update(Buffer.concat(["src/esports-cod-offers.cjs","src/esports-kill-model.cjs","scripts/esports-cod-offers.cjs"].map(f=>fs.readFileSync(path.join(__dirname,"..",f))))).digest("hex").slice(0,16);
const offerKey=o=>sha(Buffer.from([o.projectionId,o.line,o.tier??""].join("|"))).slice(0,32);

function http({client,pause,report,maxRequests}){
 return async(p,accept)=>{
  if(report.stopped)return null;if(report.requests>=maxRequests){report.stopped="request_budget";return null;}
  if(report.requests)await pause(3000);report.requests++;
  const r=await client(ORIGIN+p,{headers:{"User-Agent":UA,Accept:accept},signal:AbortSignal.timeout(30000)});
  const text=Buffer.from(await r.arrayBuffer()).toString("utf8");
  if([401,403,429].includes(r.status)){report.stopped="http_"+r.status;return null;}
  if(r.status!==200){report.failures["http_"+r.status]=(report.failures["http_"+r.status]??0)+1;return null;}
  return text;
 };
}
async function appendIndex(a,key,at){const n=await require("./collect-vlr-valorant.cjs").nextIndex(a,BASE+"/index/");await immutable(a,BASE+"/index/"+n+".json",Buffer.from(JSON.stringify({key,at})+"\n"));return n;}
async function readIndex(a,max=5000){const out=[];for(let n=1;n<=max;n++){const b=await a.read(BASE+"/index/"+n+".json",{missingOk:true});if(!b)break;out.push(JSON.parse(b.toString()));}return out;}

async function freeze(a,captureKey,{client=fetch,pause=ms=>new Promise(r=>setTimeout(r,ms)),now=()=>new Date(),dry=false,maxRequests=30,historyDocs}={}){
 const report={kind:"esports_cod_offer_freeze_v1",dry,capture:null,requests:0,stopped:null,failures:{},paidRequests:0,namesPrinted:0};
 if(!/^morning\/esports-partner-offers-v1\/\d{4}-\d{2}-\d{2}\/\d{4}-COD\.json$/.test(captureKey??""))throw Error("invalid_capture_key");
 const raw=await a.read(captureKey,{missingOk:true});if(!raw){report.status="capture_missing";return report;}
 const cap=JSON.parse(raw.toString());if(cap.kind!=="restricted_partner_esports_offer_capture_v1"||cap.title!=="COD")throw Error("capture_shape");
 const clock=now(),t=clock.getTime();
 const {counts,offers}=C.supportedOffers(cap.rows);report.capture={capturedAt:cap.capturedAt,...counts,games:new Set(offers.map(o=>o.providerGameId)).size,
  startsFrom:offers.length?new Date(Math.min(...offers.map(o=>dt(o.eventStartsAt)))).toISOString():null,startsTo:offers.length?new Date(Math.max(...offers.map(o=>dt(o.eventStartsAt)))).toISOString():null,
  tiers:offers.reduce((m,o)=>(m[o.tier??"unknown"]=(m[o.tier??"unknown"]??0)+1,m),{})};
 const get=http({client,pause,report,maxRequests});
 const listHtml=await get("/matches","text/html");if(!listHtml){report.status="breakingpoint_list_unavailable";return report;}
 const nd=BP.nextData(listHtml),list=BP.matchList(nd);report.breakingpoint={upcomingListed:list.upcoming.length,completedListed:list.completed.length,
  // Procedure names and list sizes on the page (no names), to see whether a live or delayed bucket exists.
  queries:(nd?.props?.pageProps?.trpcState?.json?.queries??[]).map(q=>{const k=JSON.stringify(q.queryKey).match(/[a-zA-Z.]+(?=")/g)?.filter(x=>/^[a-z]+\.[a-zA-Z.]+$/.test(x)).join("/")??"?";const d=q.state?.data,v=d&&!Array.isArray(d)&&Array.isArray(d.data)?d.data:d;return k+":"+(Array.isArray(v)?v.length:typeof v);}).slice(0,15),
  upcomingStatuses:list.upcoming.reduce((m,x)=>(m[String(x.status).slice(0,16)]=(m[String(x.status).slice(0,16)]??0)+1,m),{})};
 // Partner games -> candidate BreakingPoint matches; fetch each candidate page once.
 const games=new Map();for(const o of offers)(games.get(o.providerGameId)??games.set(o.providerGameId,[]).get(o.providerGameId)).push(o);
 const pages=new Map(),cands=new Map();
 for(const [g,os] of games){const s=dt(os[0].eventStartsAt);const c=list.upcoming.filter(m=>Math.abs(dt(m.datetime)-s)<=90*60000);cands.set(g,c);
  for(const m of c)if(!pages.has(m.matchId)){const h=await get("/match/"+m.matchId,"text/html");if(!h)continue;try{const x=BP.mapRows(BP.nextData(h));if(x.match.matchId===m.matchId){
   // Official per-match roster (owner-permitted BreakingPoint procedure); without it the page rows are used.
   if(Number.isSafeInteger(m.eventId)){const r=await get("/api/trpc/teams.fetchBothTeamsPlayersForMatch?input="+encodeURIComponent(JSON.stringify({json:{eventId:m.eventId,team1Id:x.match.team1Id,team2Id:x.match.team2Id}})),"application/json");
    try{const d=JSON.parse(r??"null")?.result?.data?.json;if(Array.isArray(d?.team1Players)&&Array.isArray(d?.team2Players))x.officialRoster={team1:d.team1Players.map(p=>({id:p?.id,tag:p?.tag,role:p?.role?.role??null})),team2:d.team2Players.map(p=>({id:p?.id,tag:p?.tag,role:p?.role?.role??null}))};}catch{}}
   pages.set(m.matchId,x);}}catch{report.failures.page_parse=(report.failures.page_parse??0)+1;}}}
 report.breakingpoint.pagesFetched=pages.size;report.breakingpoint.officialRosters=[...pages.values()].filter(p=>p.officialRoster).length;
 report.rosterChanges=[...pages.values()].map(C.rosterChanges).filter(Boolean).reduce((t,x)=>{for(const k in x)t[k]=(t[k]??0)+x[k];return t;},{});
 const bindings=[],gameStatus={};
 for(const [g,os] of games){const b=C.bindGame(os,cands.get(g).filter(m=>pages.has(m.matchId)),pages);gameStatus[b.status]=(gameStatus[b.status]??0)+1;
  if(b.status!=="bound"){const st=dt(os[0].eventStartsAt);(report.unbound??=[]).push({status:b.status,names:b.names,candidates:b.candidates??null,bestHits:b.bestHits??null,
   nearestUpcoming:C.nearestBucket(st,list.upcoming),nearestCompleted:C.nearestBucket(st,list.completed),startsInMinutes:Math.round((st-t)/60000),
   ...(()=>{const nc=[...list.completed].sort((x,y)=>Math.abs(dt(x.datetime)-st)-Math.abs(dt(y.datetime)-st))[0];if(!nc)return {};
    const labels=new Set(os.flatMap(o=>[o.team,o.opponent]).map(C.norm).filter(Boolean)),teams=[nc.team1,nc.team2].map(C.norm);
    return {nearestCompletedTeamLabelsMatched:teams.filter(x=>labels.has(x)).length,nearestCompletedStatus:typeof nc.status==="string"&&/^[a-z_ -]{1,20}$/i.test(nc.status)?nc.status:typeof nc.status,
     nearestCompletedScored:Number.isSafeInteger(nc.team1Score)&&Number.isSafeInteger(nc.team2Score)&&(nc.team1Score+nc.team2Score)>0,nearestCompletedMinutesBefore:Math.round((st-dt(nc.datetime))/60000)};})()});continue;}const page=pages.get(b.match.matchId);
  for(const o of os){const h=b.hit.get(C.norm(o.player));if(!h){gameStatus.offerPlayerNotOnRoster=(gameStatus.offerPlayerNotOnRoster??0)+1;continue;}
   const opp=h.side===page.match.team1Id?page.match.team2Id:page.match.team1Id;bindings.push({o,bp:{matchId:b.match.matchId,matchStartAt:b.match.datetime,playerId:h.playerId,teamId:h.side,opponentId:opp,role:h.role??null,rosterSource:page.officialRoster?"official_match_roster":"recent_match_rows"},page});}}
 report.binding={games:games.size,...gameStatus,boundOffers:bindings.length};
 // History strictly before the clock: archived full COD match documents plus recent rows embedded in the candidate pages.
 const docs=historyDocs??(await require("./evaluate-esports-kill-models.cjs").codDocs(a)).docs;
 const pageRows=[...pages.values()].flatMap(p=>p.rows);
 const matches=C.historyMatches(docs,pageRows,t),fit=C.fitState(matches);
 report.history={archivedDocs:docs.length,matches:fit.historyMatches,fullMatches:fit.fullMatches,alpha:fit.alpha};
 const rows=[],c={alreadyFrozen:0,startsTooSoon:0,modeUnknown:0,insufficientHistory:0,forecast:0};
 for(const {o,bp,page} of bindings){
  if(!(dt(o.eventStartsAt)>t+MIN_LEAD)){c.startsTooSoon++;continue;}
  if(await a.read(BASE+"/offers/"+offerKey(o)+".json",{missingOk:true})){c.alreadyFrozen++;continue;}
  const md=C.modesFor(o.maps,page.maps,matches,t);if(md.status!=="ok"){c.modeUnknown++;c[md.status]=(c[md.status]??0)+1;continue;}
  const f=C.forecastOffer(fit,matches,{playerId:bp.playerId,opponentId:bp.opponentId,maps:o.maps,modes:md.modes,line:o.line});
  if(f.status!=="forecast"){c.insufficientHistory++;continue;}
  rows.push({offerKey:offerKey(o),projectionId:o.projectionId,providerGameId:o.providerGameId,providerPlayerId:o.providerPlayerId,tier:o.tier??null,market:o.market,stat:"kills",maps:o.maps,line:o.line,
   startAt:o.eventStartsAt,lineUpdatedAt:o.lineUpdatedAt??null,capturedAt:cap.capturedAt,bp,modes:md.modes,modeSource:md.source,forecast:f});}
 c.forecast=rows.length;report.forecasts=c;
 if(dry||!rows.length){report.status=dry?"dry_run":"nothing_to_freeze";report.written=0;return report;}
 const doc={kind:"restricted_esports_pregame_forecast_v1",sport:"COD",platform:"PrizePicks",source:"partner-api.prizepicks.com",captureKey,captureSha256:sha(raw),
  forecastAt:clock.toISOString(),modelRevision:revision(),identitySource:"BreakingPoint upcoming match roster (exact player tag, one match, consistent sides)",
  history:report.history,rows};
 const bytes=Buffer.from(JSON.stringify(doc)+"\n"),key=BASE+"/"+cap.capturedAt.slice(0,10)+"/COD-"+sha(bytes).slice(0,24)+".json";
 await immutable(a,key,bytes);const readbackAt=now().getTime();
 report.prospective=rows.filter(r=>dt(r.startAt)-readbackAt>=MIN_LEAD).length;report.retrospective=rows.length-report.prospective;
 await appendIndex(a,key,new Date(readbackAt).toISOString());
 for(const r of rows)await immutable(a,BASE+"/offers/"+r.offerKey+".json",Buffer.from(JSON.stringify({forecastKey:key})+"\n"));
 Object.assign(report,{status:"frozen_immutable_readback_verified",key,digest:sha(bytes),readbackAt:new Date(readbackAt).toISOString(),written:1});
 return report;
}

async function grade(a,{client=fetch,pause=ms=>new Promise(r=>setTimeout(r,ms)),now=()=>new Date(),maxRequests=40}={}){
 const out={kind:"esports_cod_offer_grading_v1",at:now().toISOString(),forecastDocs:0,rows:0,prospective:0,retrospective:0,graded:{higher:0,lower:0,push:0},void:{},pending:{},written:0,
  alreadyGraded:0,requests:0,stopped:null,failures:{},paidRequests:0,namesPrinted:0};
 const T=dt(out.at),get=http({client,pause,report:out,maxRequests}),cache=new Map(),scored=[],seen=new Set();
 const match=async id=>{if(cache.has(id))return cache.get(id);const p="/api/trpc/matches.fetchMatchPageMatch?input="+encodeURIComponent(JSON.stringify({json:{matchId:id,slug:"cod"}}));
  const txt=await get(p,"application/json");let g=null;if(txt){try{g=BP.matchGames(JSON.parse(txt)?.result?.data?.json);}catch{out.failures.match_parse=(out.failures.match_parse??0)+1;}}
  if(txt||!out.stopped)cache.set(id,g);return g;};
 for(const ix of await readIndex(a)){
  const gkey=BASE+"/grades/"+sha(Buffer.from(ix.key)).slice(0,32)+".json";const prior=await a.read(gkey,{missingOk:true});
  const raw=await a.read(ix.key,{missingOk:true});if(!raw)continue;const doc=JSON.parse(raw.toString());out.forecastDocs++;
  const done=prior?new Map(JSON.parse(prior.toString()).results.map(r=>[r.offerKey,r])):null;if(done)out.alreadyGraded++;
  const results=[];
  for(const row of doc.rows){out.rows++;
   // Settlement dedupe: one record per offer (projection, line, tier), from its first frozen document.
   if(seen.has(row.offerKey)){results.push({offerKey:row.offerKey,status:"duplicate_excluded"});continue;}seen.add(row.offerKey);
   const prospective=dt(row.startAt)-dt(ix.at)>=MIN_LEAD;prospective?out.prospective++:out.retrospective++;
   let res=done?.get(row.offerKey);
   if(!res){
    if(dt(row.startAt)>T){res={offerKey:row.offerKey,status:"pending",reason:"not_started"};}
    else{const g=out.stopped?null:await match(row.bp.matchId);res={offerKey:row.offerKey,...C.settle(row,g,{now:T}),source:"breakingpoint_match_games",resolvedAt:out.at};}}
   results.push(res);
   if(res.status==="graded"){out.graded[res.outcome]++;scored.push({group:(prospective?"prospective":"retrospective")+":"+(row.tier??"unknown")+(res.modeMatch===false?":mode_mismatch":row.modeSource==="latest_completed_sequence_stale"?":stale_modes_confirmed":""),result:res,forecast:row.forecast});}
   else if(res.status==="void")out.void[res.reason]=(out.void[res.reason]??0)+1;else if(res.status==="pending")out.pending[res.reason]=(out.pending[res.reason]??0)+1;}
  if(!done&&results.every(r=>["graded","void","duplicate_excluded"].includes(r.status))){await immutable(a,gkey,Buffer.from(JSON.stringify({kind:"restricted_esports_grade_v1",sport:"COD",forecastKey:ix.key,gradedAt:out.at,results})+"\n"));out.written++;}
 }
 out.scores=C.score(scored);
 return out;
}
// Latest partner COD capture key at or before the clock (keys are Pacific date/HHMM; captures run about every 3 hours).
async function latestCapture(a,{now=()=>new Date(),hours=30}={}){
 const t=now().getTime();
 for(let m=0;m<=hours*60;m++){const p=Object.fromEntries(new Intl.DateTimeFormat("en-US",{timeZone:"America/Los_Angeles",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(new Date(t-m*60000)).map(x=>[x.type,x.value]));
  const key="morning/esports-partner-offers-v1/"+p.year+"-"+p.month+"-"+p.day+"/"+p.hour+p.minute+"-COD.json";if(await a.read(key,{missingOk:true}))return key;}
 return null;
}
// Shape-only probe of BreakingPoint's per-match roster procedure (names never printed): which input it takes and how
// many listed players carry ids and team ids, compared with the rows embedded in the match page.
function shape(v,d=3){if(v===null||typeof v!=="object")return typeof v;if(Array.isArray(v))return v.length?["array("+v.length+")",shape(v[0],d-1)]:"array(0)";if(d<0)return "object";return Object.fromEntries(Object.keys(v).slice(0,30).map(k=>[k,shape(v[k],d-1)]));}
async function rosterProbe({client=fetch,pause=ms=>new Promise(r=>setTimeout(r,ms))}={}){
 const report={kind:"breakingpoint_cod_roster_probe_v1",requests:0,stopped:null,failures:{},attempts:[]},get=http({client,pause,report,maxRequests:8});
 const h=await get("/matches","text/html");if(!h)return report;const up=BP.matchList(BP.nextData(h)).upcoming.sort((a,b)=>dt(a.datetime)-dt(b.datetime));
 const m=up[0];if(!m){report.status="no_upcoming";return report;}
 // Validation errors name the expected input fields (schema text only; no data). Status 400 is expected here.
 const raw=async p=>{if(report.requests)await pause(3000);report.requests++;const r=await client(ORIGIN+p,{headers:{"User-Agent":UA,Accept:"application/json"},signal:AbortSignal.timeout(30000)});return {status:r.status,text:Buffer.from(await r.arrayBuffer()).toString("utf8")};};
 const ids={team1Id:m.team1Id,team2Id:m.team2Id};
 for(const [proc,input] of [["teams.fetchBothTeamsPlayersForMatch",{eventId:m.eventId,...ids}],["teams.fetchBothTeamsPlayersForMatch",{eventId:m.eventId,matchId:m.matchId,...ids}],["teams.fetchTeamWithPlayers",{id:m.team1Id,slug:"cod"}]]){
  if(report.requests>=10)break;const r=await raw("/api/trpc/"+proc+"?input="+encodeURIComponent(JSON.stringify({json:input})));
  if([401,403,429].includes(r.status)){report.stopped="http_"+r.status;break;}
  let data=null,err=null;try{const j=JSON.parse(r.text);data=j?.result?.data?.json??null;err=j?.error?.json?.message??null;}catch{}
  report.attempts.push({proc,inputKeys:Object.keys(input),status:r.status,ok:Boolean(data),eventIdPresent:Number.isSafeInteger(m.eventId),error:err?String(err).replace(/"(?:[^"\\]|\\.){40,}"/g,'"…"').slice(0,600):null,shape:data?shape(data,3):null});}
 return report;
}
if(require.main===module&&process.argv[2]==="roster-probe"){rosterProbe().then(r=>console.log(JSON.stringify(r)));}
else if(require.main===module)(async()=>{
 let [mode,key]=process.argv.slice(2);const a=archiveFrom(process.env);
 if(mode==="freeze"&&key==="latest"){key=await latestCapture(a);if(!key){console.log(JSON.stringify({kind:"esports_cod_offer_freeze_v1",status:"no_recent_capture"}));return;}}
 if(mode==="freeze")console.log(JSON.stringify(await freeze(a,key,{dry:process.argv.includes("--dry")})));
 else if(mode==="grade")console.log(JSON.stringify(await grade(a)));
 else throw Error("invalid_mode");
})().catch(e=>{console.error(JSON.stringify({status:"esports_cod_offers_failed",reason:/^[a-z_]+$/.test(e?.message)?e.message:"unclassified"}));process.exitCode=1;});
module.exports={freeze,grade,latestCapture,revision,offerKey,BASE};
