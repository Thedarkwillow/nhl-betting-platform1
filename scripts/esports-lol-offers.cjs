"use strict";
// League of Legends original-offer pipeline: PrizePicks partner LOL offers ("MAPS 1-2 Kills" and other exact game scopes) bound to
// GRID Open Access series and rosters, forecast from gol.gg player history, frozen before the start, graded from GRID finals.
//  freeze <captureKey|latest> [--dry]
//   - event: a GRID LoL series scheduled within 90 minutes of the offered start, whose two current GRID rosters hold at least 3 of
//     the offered names (and at least half) by exact name, with consistent sides, and only one such series (the rule used for COD
//     and Valorant). So the event, both teams and the start are proven before the match;
//   - history: the bound player's name must be exactly one gol.gg player in this or last season's list. That player's current match
//     list is fetched once per run, so games since the archive are included. Unmatched or duplicate names are counted, not guessed;
//   - one forecast per offer (projection, line, tier). Rows read back less than 15 minutes before the start are not prospective.
//  grade [--dry]: only from a finished GRID series with its own game numbers. Listed games only; an unplayed listed game or an
//     absent player is void; anything unclear stays pending.
//  probe: read-only check of the sources and a backtest. No writes.
// GRID: owner-reported no-charge permission (2026-11-25, kept 2026-12-13). gol.gg: 5 s pacing. Counts only in logs, no names or ids.
const crypto=require("node:crypto"),fs=require("node:fs"),path=require("node:path");
const {archiveFrom,immutable,sha}=require("./morning-board-identity-join.cjs");
const G=require("./collect-golgg-lol.cjs"),GRID=require("./esports-free-source-adapters.cjs");
const C=require("../src/esports-cod-offers.cjs"),L=require("../src/esports-lol-forecast.cjs");
const BASE="morning/esports-lol-forecast-v1",SPORT="LOL",GG="morning/esports-golgg-lol-v1",TITLE="3",SOURCE="grid_series_state";
const dt=Date.parse,MIN_LEAD=15*60000,NEAR=90*60000,DAY=86400000,SEASONS=["S16","S15","S14"];
const FILES=["src/esports-cod-offers.cjs","src/esports-dota-forecast.cjs","src/esports-lol-forecast.cjs","scripts/esports-lol-offers.cjs"];
const revision=()=>crypto.createHash("sha256").update(Buffer.concat(FILES.map(f=>fs.readFileSync(path.join(__dirname,"..",f))))).digest("hex").slice(0,16);
const offerKey=o=>sha(Buffer.from([SPORT,o.projectionId,o.line,o.tier??""].join("|"))).slice(0,32);
const sleep=ms=>new Promise(r=>setTimeout(r,ms)),bump=(o,k,n=1)=>{o[k]=(o[k]??0)+n;},num=x=>/^\d{1,15}$/.test(String(x??""))?Number(x):null;
// ---- GRID (free Open Access) ----
function grid({env=process.env,client=fetch,pause=sleep,report,maxRequests=60}){
 const key=env.GRID_API_KEY||env.RIOT_GRID_API_KEY||env.GRID,allowed=env.GRID_BETTING_DATA_AUTHORIZED==="1"&&env.GRID_NO_CHARGE_CONFIRMED==="1";
 report.grid={requests:0,status:!key?"missing_credential":!allowed?"not_authorized":"ok"};
 const query=async(url,q)=>{if(report.grid.status!=="ok")return null;if(report.grid.requests>=maxRequests){report.grid.status="request_budget";return null;}
  if(report.grid.requests)await pause(3500);report.grid.requests++;
  try{const r=await GRID.request("https://api-op.grid.gg/"+url,{method:"POST",headers:{"x-api-key":key,"Content-Type":"application/json",Accept:"application/json"},body:JSON.stringify({query:q})},client);
   if(r.data?.errors?.length||!r.data?.data){bump(report.grid,"graphqlErrors");return null;}return r.data.data;}
  catch(e){if([401,402,403,429].includes(e.status))report.grid.status="http_"+e.status;else bump(report.grid,"failedRequests");return null;}};
 const central=q=>query("central-data/graphql",q),iso=t=>new Date(t).toISOString();
 return {
  // Every LoL series scheduled in the range, or null when the list could not be read completely.
  async series(from,to){const out=[];let after="";
   for(let p=0;p<10;p++){const d=await central(`query { allSeries(first:50${after?`,after:${JSON.stringify(after)}`:""},filter:{titleId:"${TITLE}",startTimeScheduled:{gte:"${iso(from)}",lte:"${iso(to)}"}},orderBy:StartTimeScheduled){ pageInfo { hasNextPage endCursor } edges { node { id startTimeScheduled title { id nameShortened } teams { baseInfo { id name } } tournament { id name } } } } }`);
    if(!Array.isArray(d?.allSeries?.edges))return null;
    for(const e of d.allSeries.edges){const f=GRID.gridSeries(e?.node);if(f?.title===SPORT&&num(f.providerSeriesId)&&f.teamIds.every(num))out.push({fixture:f,matchId:num(f.providerSeriesId),datetime:f.scheduledStartAt,team1Id:num(f.teamIds[0]),team2Id:num(f.teamIds[1])});else bump(report.grid,"unusableSeries");}
    if(!d.allSeries.pageInfo?.hasNextPage)return out;after=d.allSeries.pageInfo.endCursor;if(!after)return null;}
   return null;},
  async roster(teamId){const d=await central(`query { players(first:50,filter:{teamIdFilter:{id:"${teamId}"}}) { edges { node { id nickname } } } }`);
   return Array.isArray(d?.players?.edges)?d.players.edges.map(e=>({id:num(e?.node?.id),tag:e?.node?.nickname})).filter(p=>p.id&&typeof p.tag==="string"&&p.tag.trim()):null;},
  async state(id){const d=await query("live-data-feed/series-state/graphql",`query { seriesState(id:${JSON.stringify(String(id))}) { id valid started finished teams { id name won } games { id sequenceNumber started finished teams { id won players { id name kills deaths } } } } }`);
   return d===null?null:d.seriesState??"missing";}};
}
// GRID state -> the shape C.settle reads. Every game needs its own number and a finished flag from GRID.
function finals(state,row){
 if(state===null)return {reason:"series_state_unavailable"};if(state==="missing")return {reason:"series_state_missing"};
 if(state.finished!==true)return {reason:"not_final"};
 let s;try{s=GRID.gridState(state,{providerSeriesId:String(row.bp.matchId),teamIds:[String(row.bp.teamId),String(row.bp.opponentId)]});}catch{return {reason:"final_record_rejected"};}
 if(s.games.some(g=>!g.providerReportedGameFinal||!Number.isSafeInteger(g.providerMapOrdinal)))return {reason:"game_not_final_or_unnumbered"};
 return {g:{match:{matchId:row.bp.matchId,completed:true},games:s.games.map(g=>({gameNum:g.providerMapOrdinal,modeId:"lol",playerStatsStatus:"populated"})),
  players:s.games.flatMap(g=>g.players.map(p=>({gameNum:g.providerMapOrdinal,playerId:num(p.providerPlayerId),teamId:num(p.providerTeamId),kills:p.kills})))}};
}
// ---- gol.gg ----
async function archived(a){
 const jobs=[];
 for(const season of SEASONS){const m=await a.read(GG+"/history/"+season+"-players.json",{missingOk:true});if(!m)continue;
  for(const p of JSON.parse(m.toString()).players??[])if(Number.isSafeInteger(p.playerId))jobs.push(GG+"/history/done/"+season+"/"+p.playerId+".json");}
 const read=async keys=>{const out=[];for(let i=0;i<keys.length;i+=512)for(const b of await G.readMany(a,keys.slice(i,i+512),24))if(b)out.push(JSON.parse(b.toString()));return out;};
 return {docs:await read((await read(jobs)).map(x=>x.key).filter(Boolean))};
}
const seasonsNow=t=>{const y=new Date(t).getUTCFullYear()-2010;return ["S"+y,"S"+(y-1)];};
// Exact name -> one gol.gg id over this and last season's lists. A name held by two ids is ambiguous.
async function golgg({client=fetch,pause=sleep,now,report,maxRequests=60}){
 const names=new Map(),clashes=new Set();report.golgg={requests:0,stopped:null,seasons:[]};let current=null;
 const once=async p=>{if(report.golgg.requests>=maxRequests){report.golgg.stopped="request_budget";return null;}if(report.golgg.requests)await pause(5000);report.golgg.requests++;
  let r,b;try{r=await client("https://gol.gg"+p,{headers:{"User-Agent":G.UA,Accept:"text/html"},signal:AbortSignal.timeout(45000)});b=Buffer.from(await r.arrayBuffer());}
  catch(e){bump(report.golgg,"failed_"+(e?.name==="TimeoutError"?"timeout":"network"));return "retry";}
  if([401,403,429].includes(r.status)){report.golgg.stopped="http_"+r.status;return null;}
  if(r.status!==200){bump(report.golgg,"http_"+r.status);return r.status>=500?"retry":null;}
  return {html:b.toString("utf8"),digest:sha(b),observedAt:now().toISOString()};};
 // One retry for a timeout or server error (both lists failed once on Dec 26). A refusal (401, 403, 429) is never retried.
 const get=async p=>{if(report.golgg.stopped)return null;let x=await once(p);if(x==="retry")x=await once(p);if(x&&x!=="retry")return x;if(!report.golgg.stopped)bump(report.golgg,"failed");return null;};
 for(const season of seasonsNow(now().getTime())){const pg=await get("/players/list/season-"+season+"/split-ALL/tournament-ALL/");if(!pg)continue;
  let ix;try{ix=G.playerIndex(pg.html);}catch{continue;}if(!ix.size)continue;current??=season;report.golgg.seasons.push({season,players:ix.size});
  for(const [k,p] of ix){const n=C.norm(p.name);if(p.ambiguous||names.has(n)&&names.get(n)!==p.playerId)clashes.add(n);names.set(n,p.playerId);}}
 return {complete:report.golgg.seasons.length>0&&!report.golgg.stopped&&!report.golgg.failed,
  id:name=>{const n=C.norm(name);return clashes.has(n)?"ambiguous":names.get(n)??null;},
  async matchlist(playerId,player){const p="/players/player-matchlist/"+playerId+"/season-"+current+"/split-ALL/tournament-ALL/",pg=await get(p);if(!pg)return null;
   try{const {rows,rejected}=G.matchRows(pg.html);return {kind:"golgg_lol_player_matchlist_v1",source:"https://gol.gg",sourceUrl:"https://gol.gg"+p,observedAt:pg.observedAt,responseSha256:pg.digest,playerId,player,season:current,rows,rejected};}
   catch(e){return e.message==="matchlist_table_missing"?{rows:[]}:null;}}};
}
// Series near the offered starts, with both current rosters.
async function fixtures(q,starts){
 const all=await q.series(Math.min(...starts)-NEAR,Math.max(...starts)+NEAR);if(!all)return null;
 const near=all.filter(m=>starts.some(s=>Math.abs(dt(m.datetime)-s)<=NEAR)),rosters=new Map(),pages=new Map();
 for(const m of near){const r=[];for(const id of [m.team1Id,m.team2Id]){if(!rosters.has(id))rosters.set(id,await q.roster(id));r.push(rosters.get(id));}
  pages.set(m.matchId,{match:m,rows:[],officialRoster:{team1:r[0]??[],team2:r[1]??[]},complete:!!r[0]&&!!r[1]});}
 return {listed:all.length,near,pages};
}
async function freeze(a,captureKey,{env,client=fetch,pause=sleep,now=()=>new Date(),dry=false,history}={}){
 const report={kind:"esports_lol_offer_freeze_v1",dry,capture:null,paidRequests:0,namesPrinted:0};
 if(!/^morning\/esports-partner-offers-v1\/\d{4}-\d{2}-\d{2}\/\d{4}-LOL\.json$/.test(captureKey??""))throw Error("invalid_capture_key");
 const raw=await a.read(captureKey,{missingOk:true});if(!raw){report.status="capture_missing";return report;}
 const cap=JSON.parse(raw.toString());if(cap.kind!=="restricted_partner_esports_offer_capture_v1"||cap.title!==SPORT)throw Error("capture_shape");
 const t=now().getTime(),{counts,offers}=C.supportedOffers(cap.rows),live=offers.filter(o=>dt(o.eventStartsAt)>t+MIN_LEAD);
 report.capture={capturedAt:cap.capturedAt,...counts,games:new Set(offers.map(o=>o.providerGameId)).size,startsAfterLead:live.length};
 if(!live.length){report.status="nothing_upcoming";return report;}
 const fresh=[];report.forecasts={alreadyFrozen:0,insufficientHistory:0,forecast:0};
 for(const o of live)if(await a.read(BASE+"/offers/"+offerKey(o)+".json",{missingOk:true}))report.forecasts.alreadyFrozen++;else fresh.push(o);
 if(!fresh.length){report.status="nothing_to_freeze";return report;}
 // Bind with every live offer of the game, so a single new prop still has its teammates as evidence.
 const games=new Map();for(const o of live)(games.get(o.providerGameId)??games.set(o.providerGameId,[]).get(o.providerGameId)).push(o);
 const fx=await fixtures(grid({env,client,pause,report}),[...games.values()].map(os=>dt(os[0].eventStartsAt)));if(!fx){report.status="grid_series_unavailable";return report;}
 report.fixtures={listed:fx.listed,near:fx.near.length,withBothRosters:[...fx.pages.values()].filter(p=>p.complete).length};
 const isFresh=new Set(fresh),status={},bound=[];report.unbound=[];
 for(const os of games.values()){const s=dt(os[0].eventStartsAt),cands=fx.near.filter(m=>Math.abs(dt(m.datetime)-s)<=NEAR&&fx.pages.get(m.matchId).complete),b=C.bindGame(os,cands,fx.pages);bump(status,b.status);
  if(b.status!=="bound"){report.unbound.push({status:b.status,names:b.names,candidates:b.candidates??null,bestHits:b.bestHits??null,rosterSizes:b.rosterSizes??null});continue;}
  const m=b.match;for(const o of os){if(!isFresh.has(o))continue;const h=b.hit.get(C.norm(o.player));if(!h){bump(status,"offerPlayerNotOnRoster");continue;}
   bound.push({o,tag:h.tag,bp:{source:"grid",rule:"grid_fixture_current_rosters_exact_name",matchId:m.matchId,matchStartAt:m.datetime,playerId:h.playerId,teamId:h.side,opponentId:h.side===m.team1Id?m.team2Id:m.team1Id}});}}
 report.binding={games:games.size,...status,boundOffers:bound.length};
 if(!bound.length){report.status=dry?"dry_run":"nothing_to_freeze";report.written=0;return report;}
 const gg=await golgg({client,pause,now,report}),ids=new Map(),current=[];report.history={names:{matched:0,ambiguous:0,missing:0},currentLists:0,currentListMissing:0};
 if(!gg.complete){report.status="golgg_index_unavailable";return report;}
 for(const {bp,tag} of bound){if(ids.has(bp.playerId))continue;const id=gg.id(tag);report.history.names[id==="ambiguous"?"ambiguous":id===null?"missing":"matched"]++;
  if(!Number.isSafeInteger(id)){ids.set(bp.playerId,null);continue;}
  const d=await gg.matchlist(id,tag);if(!d){report.history.currentListMissing++;ids.set(bp.playerId,null);continue;}
  ids.set(bp.playerId,id);report.history.currentLists++;if(d.kind)current.push(d);}
 // Without the current list the average could miss recent games, so that player is not forecast.
 const old=history??await archived(a),h=L.gameRows([...current,...old.docs]),at=now().getTime(),fit=L.fit(h.rows);
 Object.assign(report.history,{games:h.games,series:h.series,conflictingGames:h.conflictingGames,rho:fit?.rho??null,dispersion:fit?.disp??null});
 const rows=[];
 for(const {o,bp} of bound){const id=ids.get(bp.playerId);if(!id)continue;const f=dt(o.eventStartsAt)>at+MIN_LEAD?L.forecast(fit,id,{maps:o.maps,line:o.line,beforeMs:at}):null;if(!f){report.forecasts.insufficientHistory++;continue;}
  rows.push({offerKey:offerKey(o),projectionId:o.projectionId,providerGameId:o.providerGameId,providerPlayerId:o.providerPlayerId,tier:o.tier??null,market:o.market,stat:"kills",maps:o.maps,line:o.line,
   startAt:o.eventStartsAt,lineUpdatedAt:o.lineUpdatedAt??null,capturedAt:cap.capturedAt,bp:{...bp,golggPlayerId:id},forecast:f});}
 report.forecasts.forecast=rows.length;
 if(dry||!rows.length){report.status=dry?"dry_run":"nothing_to_freeze";report.written=0;return report;}
 if(current.length)await G.archive(a,current);
 const doc={kind:"restricted_esports_pregame_forecast_v1",sport:SPORT,platform:"PrizePicks",source:"partner-api.prizepicks.com",captureKey,captureSha256:sha(raw),forecastAt:new Date(at).toISOString(),modelRevision:revision(),
  identitySource:"GRID Open Access scheduled series and current rosters (exact name, one series, consistent sides); gol.gg history by exact unique name",history:report.history,rows};
 const bytes=Buffer.from(JSON.stringify(doc)+"\n"),key=BASE+"/"+cap.capturedAt.slice(0,10)+"/LOL-"+sha(bytes).slice(0,24)+".json";
 await immutable(a,key,bytes);const readbackAt=now().getTime();
 report.prospective=rows.filter(r=>dt(r.startAt)-readbackAt>=MIN_LEAD).length;report.retrospective=rows.length-report.prospective;
 let n=1;while(await a.read(BASE+"/index/"+n+".json",{missingOk:true}))n++;
 await immutable(a,BASE+"/index/"+n+".json",Buffer.from(JSON.stringify({key,at:new Date(readbackAt).toISOString()})+"\n"));
 for(const r of rows)await immutable(a,BASE+"/offers/"+r.offerKey+".json",Buffer.from(JSON.stringify({forecastKey:key})+"\n"));
 return Object.assign(report,{status:"frozen_immutable_readback_verified",key,digest:sha(bytes),readbackAt:new Date(readbackAt).toISOString(),written:1});
}
async function grade(a,{env,client=fetch,pause=sleep,now=()=>new Date(),dry=false,maxRequests=40}={}){
 const out={kind:"esports_lol_offer_grading_v1",dry,at:now().toISOString(),forecastDocs:0,rows:0,prospective:0,retrospective:0,graded:{higher:0,lower:0,push:0},void:{},pending:{},written:0,alreadyGraded:0,paidRequests:0,namesPrinted:0};
 const T=dt(out.at),q=grid({env,client,pause,report:out,maxRequests}),states=new Map(),seen=new Set(),scored=[];
 for(let k=1;;k++){const p=await a.read(BASE+"/index/"+k+".json",{missingOk:true});if(!p)break;const ix=JSON.parse(p.toString());
  const raw=await a.read(ix.key,{missingOk:true});if(!raw||!ix.key.endsWith("-"+sha(raw).slice(0,24)+".json")){bump(out,"invalidForecast");continue;}
  const gkey=BASE+"/grades/"+sha(Buffer.from(ix.key)).slice(0,32)+".json",prior=await a.read(gkey,{missingOk:true}),doc=JSON.parse(raw.toString());out.forecastDocs++;
  const done=prior?new Map(JSON.parse(prior.toString()).results.map(r=>[r.offerKey,r])):null;if(done)out.alreadyGraded++;const results=[];
  for(const row of doc.rows){out.rows++;if(seen.has(row.offerKey)){results.push({offerKey:row.offerKey,status:"duplicate_excluded"});continue;}seen.add(row.offerKey);
   const prospective=dt(row.startAt)-dt(ix.at)>=MIN_LEAD;prospective?out.prospective++:out.retrospective++;
   let res=done?.get(row.offerKey);
   if(!res){let s;if(dt(row.startAt)>T)s={status:"pending",reason:"not_started"};
    else{const id=row.bp.matchId;if(!states.has(id))states.set(id,await q.state(id));const f=finals(states.get(id),row);s=f.g?C.settle(row,f.g,{now:T}):{status:"pending",reason:f.reason};delete s.modeMatch;delete s.modesPlayed;}
    res={offerKey:row.offerKey,...s,source:SOURCE,resolvedAt:out.at};}
   results.push(res);
   if(res.status==="graded"){out.graded[res.outcome]++;scored.push({group:(prospective?"prospective":"retrospective")+":"+(row.tier??"unknown"),result:res,forecast:row.forecast});}
   else if(res.status==="void")bump(out.void,res.reason);else if(res.status==="pending")bump(out.pending,res.reason);}
  if(!dry&&!done&&results.every(r=>["graded","void","duplicate_excluded"].includes(r.status))){await immutable(a,gkey,Buffer.from(JSON.stringify({kind:"restricted_esports_grade_v1",sport:SPORT,forecastKey:ix.key,gradedAt:out.at,results})+"\n"));out.written++;}
 }
 out.scores=C.score(scored);return out;
}
// Read-only: can each step work today? Schedule ahead, rosters, a finished series, and gol.gg names for its players.
async function probe(a,{env,client=fetch,pause=sleep,now=()=>new Date(),history}={}){
 const report={kind:"esports_lol_probe_v1",at:now().toISOString(),paidRequests:0,namesPrinted:0,written:0},t=now().getTime(),q=grid({env,client,pause,report,maxRequests:20});
 const ahead=await q.series(t,t+60*DAY),past=await q.series(t-45*DAY,t-6*3600000);
 report.schedule=ahead&&{next60Days:ahead.length,next14Days:ahead.filter(m=>dt(m.datetime)<=t+14*DAY).length,first:ahead.map(m=>m.datetime).sort()[0]??null};report.pastSeries=past?.length??null;
 const tagged=[],played=new Set();report.finals={checked:0,usable:0,reasons:{},games:0,playersOnCurrentRoster:0,players:0};
 for(const m of (past??[]).slice(-3)){report.finals.checked++;const f=finals(await q.state(m.matchId),{bp:{matchId:m.matchId,teamId:m.team1Id,opponentId:m.team2Id}});if(!f.g){bump(report.finals.reasons,f.reason);continue;}
  report.finals.usable++;report.finals.games+=f.g.games.length;const roster=new Map([...await q.roster(m.team1Id)??[],...await q.roster(m.team2Id)??[]].map(p=>[p.id,p.tag]));
  for(const id of new Set(f.g.players.map(p=>p.playerId))){report.finals.players++;if(roster.has(id)){report.finals.playersOnCurrentRoster++;tagged.push(roster.get(id));played.add(roster.get(id));}}}
 report.upcomingRosters=[];for(const m of (ahead??[]).slice(0,2))for(const id of [m.team1Id,m.team2Id]){const r=await q.roster(id);report.upcomingRosters.push(r?.length??null);tagged.push(...(r??[]).map(p=>p.tag));}
 const gg=await golgg({client,pause,now,report}),names={checked:0,matched:0,ambiguous:0,missing:0};for(const n of new Set(tagged)){names.checked++;const id=gg.id(n);names[id==="ambiguous"?"ambiguous":id===null?"missing":"matched"]++;}names.playedRecently=played.size;names.playedRecentlyMatched=[...played].filter(n=>Number.isSafeInteger(gg.id(n))).length;report.golggNames=names;
 const h=L.gameRows((history??await archived(a)).docs);report.history={games:h.games,series:h.series,conflictingGames:h.conflictingGames,playerGames:h.rows.length};report.backtest=L.backtest(h.rows);
 return report;
}
async function latestCapture(a,{now=()=>new Date(),hours=30}={}){
 const t=now().getTime(),fmt=new Intl.DateTimeFormat("en-US",{timeZone:"America/Los_Angeles",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}),keys=[];
 for(let m=0;m<=hours*60;m++){const p=Object.fromEntries(fmt.formatToParts(new Date(t-m*60000)).map(x=>[x.type,x.value]));keys.push("morning/esports-partner-offers-v1/"+p.year+"-"+p.month+"-"+p.day+"/"+p.hour+p.minute+"-LOL.json");}
 for(let i=0;i<keys.length;i+=60){const got=await G.readMany(a,keys.slice(i,i+60),20),j=got.findIndex(Boolean);if(j>=0)return keys[i+j];}
 return null;
}
if(require.main===module)(async()=>{
 let [mode,key]=process.argv.slice(2);const a=archiveFrom(process.env),dry=process.argv.includes("--dry");
 if(mode==="freeze"){if(key==="latest")key=await latestCapture(a);console.log(JSON.stringify(key?await freeze(a,key,{dry}):{kind:"esports_lol_offer_freeze_v1",status:"no_recent_capture"}));}
 else if(mode==="grade")console.log(JSON.stringify(await grade(a,{dry})));else if(mode==="probe")console.log(JSON.stringify(await probe(a)));else throw Error("invalid_mode");
})().catch(e=>{console.error(JSON.stringify({status:"esports_lol_offers_failed",reason:/^[a-z_]+$/.test(e?.message)?e.message:"unclassified"}));process.exitCode=1;});
module.exports={freeze,grade,probe,finals,fixtures,latestCapture,offerKey,seasonsNow,BASE,SOURCE};
