"use strict";
// Dota 2 pregame forecast freezing and independent grading for bound Underdog offers (kills and Underdog fantasy
// points on exact listed maps). Restricted archive only; counts printed.
//  freeze: for bindings whose offer has not started, forecast from OpenDota maps that started before the forecast
//          clock, write an immutable document, append it to an index chain, and keep only rows whose archive readback
//          precedes the offer start (prospective). Anything later is not frozen and is counted as retrospective.
//  grade : for each frozen row, reconcile ONE OpenDota series between the two bound team ids: both teams, one league,
//          one non-null series id, first map starting from 30 minutes before to 4 hours after the offer start, map
//          order by start time, the bound player on every listed map with complete statistics. Anything ambiguous
//          stays pending. Underdog: a player must play every listed map, otherwise void; listed map not played in a
//          finished series -> void.
const crypto=require("node:crypto"),fs=require("node:fs"),path=require("node:path");
const {archiveFrom,immutable,sha}=require("./morning-board-identity-join.cjs");
const F=require("../src/esports-dota-forecast.cjs");
const PARTIAL=require("./esports-grade-row-receipts.cjs");
const {mapScore}=require("../src/esports-fantasy-scoring.cjs");
const BASE="morning/esports-forecast-v1",OD="https://api.opendota.com/api",UA="nhl-betting-platform1-research/1.0 (owner-permitted statistics research)";
const dt=Date.parse,MIN_LEAD=15*60000,MARKETS={kills:"kills",underdogFantasyPoints:"fantasy"};
const revision=()=>crypto.createHash("sha256").update(Buffer.concat(["src/esports-dota-forecast.cjs","src/esports-fantasy-scoring.cjs","scripts/esports-dota-forecasts.cjs"].map(f=>fs.readFileSync(path.join(__dirname,"..",f))))).digest("hex").slice(0,16);
async function appendIndex(a,key,at){let n=1;while(await a.read(BASE+"/index/"+n+".json",{missingOk:true}))n++;await immutable(a,BASE+"/index/"+n+".json",Buffer.from(JSON.stringify({key,at})+"\n"));return n;}
async function readIndex(a,max=5000){const out=[];for(let n=1;n<=max;n++){const b=await a.read(BASE+"/index/"+n+".json",{missingOk:true});if(!b)break;out.push(JSON.parse(b.toString()));}return out;}
const offerSignature=r=>JSON.stringify([r.offerId,r.providerEventId,r.accountId,r.market,r.maps,r.line,r.startAt,r.tier??null,r.variant??null]);
async function archivedOfferSignatures(a){
 const seen=new Set();for(const ix of await readIndex(a)){if(typeof ix.key!=="string"||!ix.key.startsWith(BASE+"/"))continue;const raw=await a.read(ix.key,{missingOk:true});if(!raw||!ix.key.endsWith("-"+sha(raw).slice(0,24)+".json"))continue;
  const d=JSON.parse(raw);if(d.kind!=="restricted_esports_pregame_forecast_v1"||d.sport!=="DOTA2"||d.platform!=="Underdog"||!Array.isArray(d.rows)||!(dt(d.forecastAt)<=dt(ix.at)))continue;
  for(const r of d.rows)if(dt(ix.at)<dt(r.startAt)-MIN_LEAD)seen.add(offerSignature(r));}
 return seen;
}
async function freeze(a,records,docs,{now=()=>new Date(),date}){
 const seen=await archivedOfferSignatures(a);
 const t=dt(now().toISOString()),c={bindings:records.length,unsupportedMarket:0,alreadyStarted:0,insufficientHistory:0,alreadyFrozen:0,forecast:0,prospective:0,retrospectiveNotFrozen:0};
 const fits={kills:F.fit(F.mapRows(docs,t),"kills"),fantasy:F.fit(F.mapRows(docs,t),"fantasy")},rows=[];
 for(const b of records){const stat=MARKETS[b.offer?.market];if(!stat){c.unsupportedMarket++;continue;}
  if(!(dt(b.offer.startAt)>t+MIN_LEAD)){c.alreadyStarted++;continue;}
  const fit=fits[stat],f=fit&&F.forecast(fit,b.player.accountId,{maps:b.offer.maps,line:Number(b.offer.threshold),beforeMs:t});if(!f){c.insufficientHistory++;continue;}
  const row={offerId:b.offer.offerId,providerEventId:b.offer.providerEventId,market:b.offer.market,maps:b.offer.maps,line:Number(b.offer.threshold),startAt:b.offer.startAt,observedAt:b.offer.observedAt,
   accountId:b.player.accountId,teamId:b.team.id,opponentTeamId:b.opponent.id,tier:b.offer.tier??null,variant:b.offer.variant??null,...f,historicalFrequency:F.historicalFrequency(fit,b.player.accountId,{maps:b.offer.maps,line:Number(b.offer.threshold),beforeMs:t})};const sig=offerSignature(row);if(seen.has(sig)){c.alreadyFrozen++;continue;}seen.add(sig);rows.push(row);}
 c.forecast=rows.length;if(!rows.length)return {counts:c,key:null};
 const doc={kind:"restricted_esports_pregame_forecast_v1",sport:"DOTA2",platform:"Underdog",date,forecastAt:new Date(t).toISOString(),modelRevision:revision(),
  features:{kills:fits.kills&&{rho:fits.kills.rho,rhoPairs:fits.kills.rhoPairs,dispersion:fits.kills.disp},fantasy:fits.fantasy&&{rho:fits.fantasy.rho,rhoPairs:fits.fantasy.rhoPairs,dispersion:fits.fantasy.disp},historyDocs:docs.length},
  formula:"underdog_moba_fantasy_v1",rows};
 const bytes=Buffer.from(JSON.stringify(doc)+"\n"),key=BASE+"/"+date+"/DOTA2-"+sha(bytes).slice(0,24)+".json";
 await immutable(a,key,bytes);const readbackAt=dt(now().toISOString());
 c.prospective=rows.filter(r=>dt(r.startAt)>readbackAt+MIN_LEAD).length;c.retrospectiveNotFrozen=rows.length-c.prospective;
 await appendIndex(a,key,new Date(readbackAt).toISOString());
 return {counts:c,key,readbackAt:new Date(readbackAt).toISOString(),digest:sha(bytes)};
}
// Pure series reconciliation for one row given candidate OpenDota match documents (opendota_pro_match_v1 shape).
function settle(row,matches,{now=Date.now()}={}){
 const start=dt(row.startAt),cand=matches.filter(m=>{const ts=new Set([m.radiantTeamId,m.direTeamId]);return ts.has(row.teamId)&&ts.has(row.opponentTeamId)&&dt(m.startTime)>=start-30*60000&&dt(m.startTime)<=start+12*3600000;});
 const series=new Map();for(const m of cand){if(!Number.isSafeInteger(m.seriesId))return {status:"pending",reason:"series_id_missing"};(series.get(m.seriesId)??series.set(m.seriesId,[]).get(m.seriesId)).push(m);}
 const opening=[...series.values()].map(s=>s.sort((x,y)=>dt(x.startTime)-dt(y.startTime))).filter(s=>dt(s[0].startTime)<=start+4*3600000);
 if(!opening.length)return {status:"pending",reason:now>start+24*3600000?"no_series_found_after_24h":"series_not_yet_found"};
 if(opening.length>1)return {status:"pending",reason:"ambiguous_series"};
 const s=opening[0];if(new Set(s.map(m=>m.leagueId)).size!==1)return {status:"pending",reason:"mixed_league"};
 const maps=[];for(const n of row.maps){const m=s[n-1];if(!m){if(now>dt(s[s.length-1].startTime)+6*3600000)return {status:"void",reason:"listed_map_not_played",seriesId:s[0].seriesId};return {status:"pending",reason:"series_in_progress"};}maps.push(m);}
 let total=0;for(const m of maps){const p=m.players.find(x=>x.accountId===row.accountId);if(!p)return {status:"void",reason:"player_not_on_every_listed_map",seriesId:s[0].seriesId};
  const v=row.market==="kills"?(Number.isSafeInteger(p.kills)?p.kills:null):mapScore(p);if(v===null)return {status:"pending",reason:"incomplete_statistics"};total+=v;}
 total=Math.round(total*100)/100;
 return {status:"graded",actual:total,outcome:total>row.line?"higher":total<row.line?"lower":"push",seriesId:s[0].seriesId,leagueId:s[0].leagueId,matchIds:maps.map(m=>m.matchId)};
}
async function grade(a,{client=fetch,pause=ms=>new Promise(r=>setTimeout(r,ms)),now=()=>new Date(),maxRequests=120}={}){
 const {matchDoc}=require("./collect-opendota-pro-history.cjs");let requests=0;const teamCache=new Map(),matchCache=new Map();
 const get=async url=>{if(requests>=maxRequests)throw Error("request_budget");requests++;await pause(2000);const r=await client(url,{headers:{"User-Agent":UA,Accept:"application/json"},signal:AbortSignal.timeout(30000)});
  if(r.status===429)throw Error("rate_limited");return r.status===200?JSON.parse(await r.text()):null;};
 const out={kind:"public_esports_dota_grading_receipt_v1",at:now().toISOString(),forecastDocs:0,rows:0,graded:{higher:0,lower:0,push:0},void:0,pending:{},written:0,partialWritten:0,partialRead:0,requests:0,paidRequests:0,
  performance:{n:0,correct:0,brier:0},performanceByTier:{}};
 for(const ix of await readIndex(a)){
  const gkey=BASE+"/grades/"+sha(Buffer.from(ix.key)).slice(0,32)+".json";if(await a.read(gkey,{missingOk:true}))continue;
  const raw=await a.read(ix.key,{missingOk:true});if(!raw)continue;const doc=JSON.parse(raw.toString());out.forecastDocs++;
  const results=[];
  for(const row of doc.rows){out.rows++;
   if(!(dt(row.startAt)>dt(ix.at))){results.push({offerId:row.offerId,status:"retrospective_excluded"});continue;}
   if(dt(row.startAt)>dt(out.at)){results.push({offerId:row.offerId,status:"pending",reason:"not_started"});out.pending.not_started=(out.pending.not_started??0)+1;continue;}
   const partialArgs={base:BASE,sport:"DOTA2",forecastKey:ix.key,raw,row};
   const prior=await PARTIAL.read(a,{...partialArgs,now:dt(out.at)});
   let s;
   if(prior){s=prior.result;out.partialRead++;}
   else {let ms=[];
   try{for(const team of [row.teamId]){if(!teamCache.has(team))teamCache.set(team,await get(OD+"/teams/"+team+"/matches")??[]);
     for(const m of teamCache.get(team))if(m.opposing_team_id===row.opponentTeamId&&m.start_time*1000>=dt(row.startAt)-30*60000&&m.start_time*1000<=dt(row.startAt)+12*3600000){
      if(!matchCache.has(m.match_id)){const d=await get(OD+"/matches/"+m.match_id);let doc2=null;try{doc2=d&&matchDoc(d,out.at);}catch{}matchCache.set(m.match_id,doc2);}
      if(matchCache.get(m.match_id))ms.push(matchCache.get(m.match_id));}}
    // Fallback when the team's match list shows nothing: the bound player's own recent matches (OpenDota player history),
    // kept only when the full match document names both bound teams. Same verified match documents, another index.
    if(!ms.length&&dt(out.at)>dt(row.startAt)+2*3600000&&Number.isSafeInteger(row.accountId)){
     const days=Math.min(30,Math.ceil((dt(out.at)-dt(row.startAt))/86400000)+1),pk="p"+row.accountId+"|"+days;
     if(!teamCache.has(pk))teamCache.set(pk,await get(OD+"/players/"+row.accountId+"/matches?date="+days+"&limit=40")??[]);
     const diag=out.noSeriesDiagnostics??={rows:0,playerMatchesNear:0,withBothTeams:0,withOtherTeamIds:0,teamListNear:0};diag.rows++;
     diag.teamListNear+=(teamCache.get(row.teamId)??[]).filter(m=>Math.abs(m.start_time*1000-dt(row.startAt))<=24*3600000).length;
     for(const m of teamCache.get(pk)){if(!(m.start_time*1000>=dt(row.startAt)-30*60000&&m.start_time*1000<=dt(row.startAt)+12*3600000))continue;diag.playerMatchesNear++;
      if(!matchCache.has(m.match_id)){const d=await get(OD+"/matches/"+m.match_id);let doc2=null;try{doc2=d&&matchDoc(d,out.at);}catch{}matchCache.set(m.match_id,doc2);}
      const d2=matchCache.get(m.match_id);if(!d2)continue;const ts=new Set([d2.radiantTeamId,d2.direTeamId]);
      if(ts.has(row.teamId)&&ts.has(row.opponentTeamId)){diag.withBothTeams++;if(!ms.some(x=>x.matchId===d2.matchId))ms.push(d2);}else diag.withOtherTeamIds++;}}}
   catch(e){if(["rate_limited","request_budget"].includes(e.message)){out.stopped=e.message;break;}}
   s={offerId:row.offerId,line:row.line,market:row.market,maps:row.maps,tier:row.tier??null,variant:row.variant??null,pHigher:row.pHigher,pLower:row.pLower,...settle(row,ms,{now:dt(out.at)}),source:"opendota",resolvedAt:out.at};
   // Persist only independently decided numeric outcomes; unresolved/void rows retain legacy retry semantics.
   if(s.status==="graded"&&PARTIAL.identity("DOTA2",row)&&await PARTIAL.write(a,{...partialArgs,result:s,gradedAt:out.at}))out.partialWritten++;
   }
   results.push(s);
   // Scored per tier: Underdog alternates (priced multipliers) are never pooled with Standard; rows frozen before tiers
   // were recorded are their own group.
   if(s.status==="graded"){out.graded[s.outcome]++;if(s.outcome!=="push"){const p=row.pHigher/(row.pHigher+row.pLower),y=s.outcome==="higher"?1:0,g=out.performanceByTier[row.tier??"unlabelled_pre_tier"]??={n:0,correct:0,brier:0};
     for(const x of [out.performance,g]){x.n++;x.brier+=(p-y)**2;if((p>=0.5)===(y===1))x.correct++;}}}
   else if(s.status==="void")out.void++;else out.pending[s.reason]=(out.pending[s.reason]??0)+1;}
  if(out.stopped)break;
  // Preserve the legacy complete-document grade, but independently resolved rows are durable immediately.
  if(results.every(r=>["graded","void","retrospective_excluded"].includes(r.status))){await immutable(a,gkey,Buffer.from(JSON.stringify({kind:"restricted_esports_grade_v1",forecastKey:ix.key,gradedAt:out.at,results})+"\n"));out.written++;}
 }
 out.requests=requests;for(const x of [out.performance,...Object.values(out.performanceByTier)])if(x.n)x.brier=Math.round(x.brier/x.n*1e4)/1e4;
 return out;
}
if(require.main===module)(async()=>{const mode=process.argv[2];if(mode!=="grade")throw Error("invalid_mode");console.log(JSON.stringify(await grade(archiveFrom(process.env))));})()
 .catch(e=>{console.error(JSON.stringify({status:"esports_dota_grading_failed",reason:/^[a-z_]+$/.test(e?.message)?e.message:"unclassified"}));process.exitCode=1;});
module.exports={freeze,settle,grade,revision,BASE,archivedOfferSignatures,offerSignature};
