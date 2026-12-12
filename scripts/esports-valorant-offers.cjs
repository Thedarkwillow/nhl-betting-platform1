"use strict";
// Valorant original-offer pipeline (RP-VALORANT-MODEL-99): PrizePicks partner VALORANT offers ("MAPS 1-2 Kills") bound to
// VLR.gg matches and players without guessing, pregame forecasts frozen immutably, grading from the VLR.gg match page's
// own per-map rows once the series is final. Same rules as the COD pipeline (src/esports-cod-offers.cjs):
//  - a partner game binds to exactly one upcoming VLR.gg match starting within 90 minutes, when at least 3 partner names
//    (and at least half) equal exactly one player whose most recent archived VLR.gg map was for one of the two teams,
//    with consistent sides; otherwise it stays unbound with a counted reason;
//  - forecasts use the published per-round kill model (VALORANT config) with VLR.gg history strictly before the clock;
//  - one freeze per offer (projection, line, tier); rows read back less than 15 minutes before start are retrospective;
//  - grading only after the series is marked final; absent player or unplayed listed map is void; listed maps only.
// Counts and aggregate scores printed only. Owner-reported permission for VLR.gg (2026-12-10).
const crypto=require("node:crypto"),fs=require("node:fs"),path=require("node:path");
const {archiveFrom,immutable,sha}=require("./morning-board-identity-join.cjs");
const VLR=require("./collect-vlr-valorant.cjs");
const C=require("../src/esports-cod-offers.cjs");
const ORIGIN="https://www.vlr.gg",BASE="morning/esports-valorant-forecast-v1",SPORT="VALORANT";
const UA="nhl-betting-platform1-research/1.0 (owner-permitted statistics research; github.com/Thedarkwillow/nhl-betting-platform1)";
const dt=Date.parse,MIN_LEAD=15*60000,DAY=86400000;
const revision=()=>crypto.createHash("sha256").update(Buffer.concat(["src/esports-cod-offers.cjs","src/esports-kill-model.cjs","scripts/esports-valorant-offers.cjs","scripts/collect-vlr-valorant.cjs"].map(f=>fs.readFileSync(path.join(__dirname,"..",f))))).digest("hex").slice(0,16);
const offerKey=o=>sha(Buffer.from([SPORT,o.projectionId,o.line,o.tier??""].join("|"))).slice(0,32);
function http({client,pause,report,maxRequests}){
 return async p=>{if(report.stopped)return null;if(report.requests>=maxRequests){report.stopped="request_budget";return null;}
  if(report.requests)await pause(3000);report.requests++;
  const r=await client(ORIGIN+p,{headers:{"User-Agent":UA,Accept:"text/html"},signal:AbortSignal.timeout(30000)});const text=Buffer.from(await r.arrayBuffer()).toString("utf8");
  if([401,403,429].includes(r.status)){report.stopped="http_"+r.status;return null;}if(r.status!==200){report.failures["http_"+r.status]=(report.failures["http_"+r.status]??0)+1;return null;}return text;};
}
// Roster rows for one match: each player's most recent archived map (within 120 days) kept when it was for either team.
function rosterRows(docs,match,beforeMs){
 const last=new Map();
 for(const d of docs){const t=dt(d?.match?.datetime);if(!(t<beforeMs)||t<beforeMs-120*DAY)continue;
  for(const p of d.players??[]){const prev=last.get(p.playerId);if(!prev||prev.t<=t)last.set(p.playerId,{t,row:{matchId:d.match.matchId,matchDatetime:d.match.datetime,playerId:p.playerId,playerTag:p.playerTag,teamId:p.teamId}});}}
 return [...last.values()].map(x=>x.row).filter(r=>r.teamId===match.team1Id||r.teamId===match.team2Id);
}
// Current roster from a VLR.gg team page: the players section only (staff section and coach/manager/analyst/inactive
// tags dropped). Returns [{id,tag}] or [] when the page shape is not recognised.
function teamRoster(html){
 if(typeof html!=="string")return [];
 const cut=html.search(/class="[^"]*wf-module-label[^"]*"[^>]*>\s*staff\s*</i),body=cut>0?html.slice(0,cut):html,out=[],seen=new Set();
 for(const part of body.split(/class="[^"]*team-roster-item(?=[\s"])[^"]*"/).slice(1)){
  const id=Number(part.match(/href="\/player\/(\d+)\//)?.[1]);
  const alias=part.match(/team-roster-item-name-alias[^>]*>([\s\S]*?)<\/div>/)?.[1]?.replace(/<[^>]*>/g,"").replace(/&amp;/g,"&").trim();
  const role=part.match(/team-roster-item-name-role[^>]*>([\s\S]*?)<\/div>/)?.[1]?.replace(/<[^>]*>/g,"").trim()??"";
  if(!Number.isSafeInteger(id)||!alias||seen.has(id)||/coach|manager|analyst|staff|inactive/i.test(role))continue;seen.add(id);out.push({id,tag:alias});}
 return out;
}
async function freeze(a,captureKey,{client=fetch,pause=ms=>new Promise(r=>setTimeout(r,ms)),now=()=>new Date(),dry=false,maxRequests=70,historyDocs}={}){
 const report={kind:"esports_valorant_offer_freeze_v1",dry,capture:null,requests:0,stopped:null,failures:{},paidRequests:0,namesPrinted:0};
 if(!/^morning\/esports-partner-offers-v1\/\d{4}-\d{2}-\d{2}\/\d{4}-VALORANT\.json$/.test(captureKey??""))throw Error("invalid_capture_key");
 const raw=await a.read(captureKey,{missingOk:true});if(!raw){report.status="capture_missing";return report;}
 const cap=JSON.parse(raw.toString());if(cap.kind!=="restricted_partner_esports_offer_capture_v1"||cap.title!=="VALORANT")throw Error("capture_shape");
 const t=now().getTime(),{counts,offers}=C.supportedOffers(cap.rows);
 report.capture={capturedAt:cap.capturedAt,...counts,games:new Set(offers.map(o=>o.providerGameId)).size,tiers:offers.reduce((m,o)=>(m[o.tier??"unknown"]=(m[o.tier??"unknown"]??0)+1,m),{})};
 const live=offers.filter(o=>dt(o.eventStartsAt)>t+MIN_LEAD);report.capture.startsAfterLead=live.length;
 if(!live.length){report.status="nothing_upcoming";return report;}
 const docs=historyDocs??await VLR.readAll(a);report.history={vlrMatches:docs.length};
 const get=http({client,pause,report,maxRequests});
 const list=await get("/matches");if(!list){report.status="vlr_list_unavailable";return report;}
 // Upcoming pages in list order until past the latest partner start plus 2 hours.
 const latest=Math.max(...live.map(o=>dt(o.eventStartsAt))),upcoming=[];report.listSkips={};
 for(const id of VLR.resultIds(list)){const h=await get("/"+id+"/");if(!h)break;// Clock check (counts only): hours between the data-utc-ts attribute and the server-rendered time text in the same
  // element (with its zone label), to tell whether the attribute is UTC.
  {let m=null,tm=null;for(const x of h.matchAll(/<div\b[^>]*data-utc-ts="(\d{4}-\d{2}-\d{2}) (\d{2}):(\d{2}):\d{2}"[^>]*>([\s\S]*?)<\/div>/g)){m??=x;
     const t=/(\d{1,2}):(\d{2})\s*(AM|PM)\s*([A-Z]{2,4})?/i.exec(x[4].replace(/<[^>]*>/g," ").replace(/\s+/g," "));if(t){m=x;tm=t;break;}}
   const k=!m?"no_attr":!tm?"no_text_time":"diff:"+(((Number(tm[1])%12+(/pm/i.test(tm[3])?12:0))-Number(m[2])+24)%24)+"|zone:"+(tm[4]??"none");(report.clockCheck??={})[k]=(report.clockCheck[k]??0)+1;}
  let x;try{x=VLR.parseMatch(h,id);}catch{report.listSkips.parse=(report.listSkips.parse??0)+1;continue;}
  if(!Number.isFinite(dt(x.match.datetime))){report.listSkips.noTime=(report.listSkips.noTime??0)+1;continue;}
  if(!x.match.team1Id||!x.match.team2Id){report.listSkips.noTeamIds=(report.listSkips.noTeamIds??0)+1;
   // Page shape only (counts): header block present, /team/ links in header and page, header link anchors, start delta.
   const hd=/class="[^"]*match-header-vs"[\s\S]*?(?=class="[^"]*match-header-note|class="[^"]*vm-stats)/.exec(h)?.[0]??"";
   const k=["header:"+(hd?"yes":"no"),"hdrTeam:"+(hd.match(/href="\/team\/\d+\//g)??[]).length,"pageTeam:"+Math.min(9,(h.match(/href="\/team\/\d+\//g)??[]).length),
    "hdrLinks:"+(h.match(/class="[^"]*match-header-link\b/g)??[]).length,"start:"+(Number.isFinite(dt(x.match.datetime))?C.nearestBucket(dt(x.match.datetime),live.map(o=>({datetime:o.eventStartsAt}))):"none")].join("|");
   (report.noTeamIdShapes??={})[k]=(report.noTeamIdShapes[k]??0)+1;continue;}// The list is not strictly chronological (live and far-future entries appear among same-day ones), so a match
  // beyond the window is skipped, not treated as the end of the list.
  if(dt(x.match.datetime)>latest+2*3600000){report.skippedBeyondWindow=(report.skippedBeyondWindow??0)+1;continue;}upcoming.push(x.match);}
 report.vlr={upcomingPages:upcoming.length,listedIds:VLR.resultIds(list).length,upcomingSpanHours:upcoming.length?[Math.round((Math.min(...upcoming.map(m=>dt(m.datetime)))-t)/3600000),Math.round((Math.max(...upcoming.map(m=>dt(m.datetime)))-t)/3600000)]:null};
 const pages=new Map(upcoming.map(m=>[m.matchId,{match:m,maps:[],rows:rosterRows(docs,m,t)}]));
 const games=new Map();for(const o of live)(games.get(o.providerGameId)??games.set(o.providerGameId,[]).get(o.providerGameId)).push(o);
 // Current team-page rosters for candidate matches (within 90 minutes of a partner start); used only when both teams
 // list at least five players, otherwise the archived-history roster stays in place.
 const starts=[...games.values()].map(os=>dt(os[0].eventStartsAt)),teams=new Map();
 for(const m of upcoming){if(!starts.some(s=>Math.abs(dt(m.datetime)-s)<=90*60000))continue;const r=[];
  for(const id of [m.team1Id,m.team2Id]){if(!teams.has(id)){const h=await get("/team/"+id+"/");teams.set(id,h?teamRoster(h):[]);}r.push(teams.get(id));}
  if(r[0].length>=5&&r[1].length>=5)pages.get(m.matchId).officialRoster={team1:r[0],team2:r[1]};}
 // Diagnostics: team-page rosters for the remaining listed matches within 12 hours (request budget permitting), so an
 // unbound game can be compared with every nearby match. Binding still uses only the 90-minute candidates.
 for(const m of upcoming){if(pages.get(m.matchId).officialRoster||!starts.some(s=>Math.abs(dt(m.datetime)-s)<=12*3600000)||report.requests>=maxRequests-4)continue;const r=[];
  for(const id of [m.team1Id,m.team2Id]){if(!teams.has(id)){const h=await get("/team/"+id+"/");teams.set(id,h?teamRoster(h):[]);}r.push(teams.get(id));}
  if(r[0].length>=5&&r[1].length>=5)pages.get(m.matchId).officialRoster={team1:r[0],team2:r[1]};}
 report.vlr.teamPages=teams.size;report.vlr.teamRosters=[...pages.values()].filter(p=>p.officialRoster).length;
 const changes=[...pages.values()].map(C.rosterChanges).filter(Boolean);
 report.rosterChanges=changes.reduce((s,c)=>{for(const k in c)s[k]=(s[k]??0)+c[k];return s;},{});
 const bindings=[],status={};
 for(const os of games.values()){const s=dt(os[0].eventStartsAt),cands=upcoming.filter(m=>Math.abs(dt(m.datetime)-s)<=90*60000);
  const b=C.bindGame(os,cands,pages);status[b.status]=(status[b.status]??0)+1;
  if(b.status!=="bound"){
   // Evidence only (never binds): best exact-name hits against every listed upcoming match with a team-page roster.
   let bestAny=0,bestAnyDelta=null;for(const m of upcoming){const pg=pages.get(m.matchId);if(!pg?.officialRoster)continue;const r=C.rosterOf(pg),names=new Set(os.map(o=>C.norm(o.player)));
    const hits=r.filter(p=>names.has(p.key)).length;if(hits>bestAny){bestAny=hits;bestAnyDelta=Math.round((dt(m.datetime)-s)/60000);}}
   (report.unbound??=[]).push({bestAnyHits:bestAny,bestAnyDeltaMinutes:bestAnyDelta,status:b.status,names:b.names,candidates:b.candidates??null,bestHits:b.bestHits??null,rosterSizes:b.rosterSizes??null,
   teamPageRosters:cands.filter(m=>pages.get(m.matchId)?.officialRoster).length,nearestUpcoming:C.nearestBucket(s,upcoming),startsInHours:Math.round((s-t)/3600000)});continue;}const m=pages.get(b.match.matchId).match;
  for(const o of os){const h=b.hit.get(C.norm(o.player));if(!h){status.offerPlayerNotOnRoster=(status.offerPlayerNotOnRoster??0)+1;continue;}
   bindings.push({o,bp:{source:"vlr.gg",rosterSource:pages.get(b.match.matchId).officialRoster?"team_page_roster":"recent_match_rows",matchId:m.matchId,matchStartAt:m.datetime,playerId:h.playerId,teamId:h.side,opponentId:h.side===m.team1Id?m.team2Id:m.team1Id}});}}
 report.binding={games:games.size,...status,boundOffers:bindings.length};
 const matches=C.historyMatches(docs,[],t,SPORT),fit=C.fitState(matches,SPORT);report.history={...report.history,matches:fit.historyMatches,alpha:fit.alpha};
 const rows=[],c={alreadyFrozen:0,insufficientHistory:0,forecast:0};
 for(const {o,bp} of bindings){
  if(await a.read(BASE+"/offers/"+offerKey(o)+".json",{missingOk:true})){c.alreadyFrozen++;continue;}
  const modes=o.maps.map(()=>"valorant");
  const f=C.forecastOffer(fit,matches,{playerId:bp.playerId,opponentId:bp.opponentId,maps:o.maps,modes,line:o.line});if(f.status!=="forecast"){c.insufficientHistory++;continue;}
  rows.push({offerKey:offerKey(o),projectionId:o.projectionId,providerGameId:o.providerGameId,providerPlayerId:o.providerPlayerId,tier:o.tier??null,market:o.market,stat:"kills",maps:o.maps,line:o.line,
   startAt:o.eventStartsAt,lineUpdatedAt:o.lineUpdatedAt??null,capturedAt:cap.capturedAt,bp,modes,modeSource:"per_round_rate",forecast:f});}
 c.forecast=rows.length;report.forecasts=c;
 if(dry||!rows.length){report.status=dry?"dry_run":"nothing_to_freeze";report.written=0;return report;}
 const doc={kind:"restricted_esports_pregame_forecast_v1",sport:SPORT,platform:"PrizePicks",source:"partner-api.prizepicks.com",captureKey,captureSha256:sha(raw),forecastAt:new Date(t).toISOString(),
  modelRevision:revision(),vlrClock:"utc_from_eastern",identitySource:"VLR.gg upcoming match teams with current team-page rosters, else archived VLR.gg rosters (exact name, one match, consistent sides)",history:report.history,rows};
 const bytes=Buffer.from(JSON.stringify(doc)+"\n"),key=BASE+"/"+cap.capturedAt.slice(0,10)+"/VALORANT-"+sha(bytes).slice(0,24)+".json";
 await immutable(a,key,bytes);const readbackAt=now().getTime();
 report.prospective=rows.filter(r=>dt(r.startAt)-readbackAt>=MIN_LEAD).length;report.retrospective=rows.length-report.prospective;
 await immutable(a,BASE+"/index/"+(await VLR.nextIndex(a,BASE+"/index/"))+".json",Buffer.from(JSON.stringify({key,at:new Date(readbackAt).toISOString()})+"\n"));
 for(const r of rows)await immutable(a,BASE+"/offers/"+r.offerKey+".json",Buffer.from(JSON.stringify({forecastKey:key})+"\n"));
 return Object.assign(report,{status:"frozen_immutable_readback_verified",key,digest:sha(bytes),readbackAt:new Date(readbackAt).toISOString(),written:1});
}
async function grade(a,{client=fetch,pause=ms=>new Promise(r=>setTimeout(r,ms)),now=()=>new Date(),maxRequests=40}={}){
 const out={kind:"esports_valorant_offer_grading_v1",at:now().toISOString(),forecastDocs:0,rows:0,prospective:0,retrospective:0,graded:{higher:0,lower:0,push:0},void:{},pending:{},written:0,alreadyGraded:0,
  requests:0,stopped:null,failures:{},paidRequests:0,namesPrinted:0};
 const T=dt(out.at),get=http({client,pause,report:out,maxRequests}),cache=new Map(),scored=[],seen=new Set();
 const match=async id=>{if(cache.has(id))return cache.get(id);const h=await get("/"+id+"/");let g=null;if(h){try{g=VLR.parseMatch(h,id);}catch{out.failures.match_parse=(out.failures.match_parse??0)+1;}}if(h||!out.stopped)cache.set(id,g);return g;};
 const n=(await VLR.nextIndex(a,BASE+"/index/"))-1;
 for(let k=1;k<=n;k++){const ix=JSON.parse((await a.read(BASE+"/index/"+k+".json")).toString());
  const gkey=BASE+"/grades/"+sha(Buffer.from(ix.key)).slice(0,32)+".json",prior=await a.read(gkey,{missingOk:true}),raw=await a.read(ix.key,{missingOk:true});if(!raw)continue;
  const doc=JSON.parse(raw.toString());out.forecastDocs++;const done=prior?new Map(JSON.parse(prior.toString()).results.map(r=>[r.offerKey,r])):null;if(done)out.alreadyGraded++;
  const results=[];
  for(const row of doc.rows){out.rows++;
   if(seen.has(row.offerKey)){results.push({offerKey:row.offerKey,status:"duplicate_excluded"});continue;}seen.add(row.offerKey);
   const prospective=dt(row.startAt)-dt(ix.at)>=MIN_LEAD;prospective?out.prospective++:out.retrospective++;
   // Forecasts frozen before the VLR.gg clock fix bound with Eastern wall time read as UTC. Re-check the binding window
   // with the corrected start; a row outside 90 minutes is excluded from scoring (its frozen document is unchanged).
   const vlrStart=doc.vlrClock==="utc_from_eastern"?dt(row.bp?.matchStartAt):dt(VLR.normalizeClock({match:{datetime:row.bp?.matchStartAt}}).match.datetime);
   if(!(Math.abs(vlrStart-dt(row.startAt))<=90*60000)){out.bindingClockExcluded=(out.bindingClockExcluded??0)+1;
    const r0=done?.get(row.offerKey);results.push(r0??{offerKey:row.offerKey,status:"excluded",reason:"binding_outside_window_after_clock_fix",resolvedAt:out.at});continue;}
   let res=done?.get(row.offerKey);
   if(!res){if(dt(row.startAt)>T)res={offerKey:row.offerKey,status:"pending",reason:"not_started"};
    else{const g=out.stopped?null:await match(row.bp.matchId);const s=g&&!g.match.completed?{status:"pending",reason:T>dt(row.startAt)+2*DAY?"not_final_after_48h":"not_final"}:C.settle(row,g,{now:T});
     if(s.status==="graded")delete s.modeMatch,delete s.modesPlayed;res={offerKey:row.offerKey,...s,source:"vlr_match_page",resolvedAt:out.at};}}
   results.push(res);
   if(res.status==="graded"){out.graded[res.outcome]++;scored.push({group:(prospective?"prospective":"retrospective")+":"+(row.tier??"unknown"),result:res,forecast:row.forecast});}
   else if(res.status==="void")out.void[res.reason]=(out.void[res.reason]??0)+1;else if(res.status==="pending")out.pending[res.reason]=(out.pending[res.reason]??0)+1;}
  if(!done&&results.every(r=>["graded","void","duplicate_excluded","excluded"].includes(r.status))){await immutable(a,gkey,Buffer.from(JSON.stringify({kind:"restricted_esports_grade_v1",sport:SPORT,forecastKey:ix.key,gradedAt:out.at,results})+"\n"));out.written++;}
 }
 out.scores=C.score(scored);return out;
}
async function latestCapture(a,{now=()=>new Date(),hours=30}={}){
 const t=now().getTime();
 for(let m=0;m<=hours*60;m++){const p=Object.fromEntries(new Intl.DateTimeFormat("en-US",{timeZone:"America/Los_Angeles",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(new Date(t-m*60000)).map(x=>[x.type,x.value]));
  const key="morning/esports-partner-offers-v1/"+p.year+"-"+p.month+"-"+p.day+"/"+p.hour+p.minute+"-VALORANT.json";if(await a.read(key,{missingOk:true}))return key;}
 return null;
}
if(require.main===module)(async()=>{
 let [mode,key]=process.argv.slice(2);const a=archiveFrom(process.env);
 if(mode==="freeze"){if(key==="latest")key=await latestCapture(a);if(!key){console.log(JSON.stringify({kind:"esports_valorant_offer_freeze_v1",status:"no_recent_capture"}));return;}
  console.log(JSON.stringify(await freeze(a,key,{dry:process.argv.includes("--dry")})));}
 else if(mode==="grade")console.log(JSON.stringify(await grade(a)));else throw Error("invalid_mode");
})().catch(e=>{console.error(JSON.stringify({status:"esports_valorant_offers_failed",reason:/^[a-z_]+$/.test(e?.message)?e.message:"unclassified"}));process.exitCode=1;});
module.exports={freeze,grade,rosterRows,teamRoster,latestCapture,offerKey,BASE};
