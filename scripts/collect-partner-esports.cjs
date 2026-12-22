"use strict";
// Authorized PrizePicks partner esports collector into restricted R2. Same unauthenticated partner endpoint as the
// NHL/NFL collector. Stores original projection ids, thresholds, tiers, sides and clocks in immutable restricted objects;
// logs counts only. Paced between leagues, honours Retry-After, bounded attempts, never inside the morning capture windows.
// These are original platform offers; player, team and series identities are NOT yet bound to independent statistics.
const {createHash}=require("node:crypto");
const {archiveFrom,immutable}=require("./morning-board-identity-join.cjs");
const LEAGUES=[{title:"CS2",leagueId:265},{title:"DOTA2",leagueId:174},{title:"VALORANT",leagueId:159},{title:"COD",leagueId:145},{title:"LOL",leagueId:121}];
const PREFIX="morning/esports-partner-offers-v1/";
const url=id=>"https://partner-api.prizepicks.com/projections?league_id="+id+"&per_page=250&single_stat=true";
const STAT={"kills":"kills","headshots":"headshotKills","assists":"assists","deaths":"deaths","kills+assists":"killsPlusAssists","k+a":"killsPlusAssists",
 "creep score":"creepScore","cs":"creepScore","last hits":"lastHits"};
function pacific(t){
 const p=Object.fromEntries(new Intl.DateTimeFormat("en-US",{timeZone:"America/Los_Angeles",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(t).map(x=>[x.type,x.value]));
 return {date:p.year+"-"+p.month+"-"+p.day,hhmm:p.hour+p.minute,minutes:Number(p.hour)*60+Number(p.minute)};
}
const protectedWindow=t=>{const m=pacific(t).minutes;return (m>=350&&m<460)||(m>=530&&m<640);};
// "MAPS 1-2 Kills" -> maps [1,2], stat kills. "MAP 3 Headshots" -> [3]. Unknown labels keep stat null.
function scope(label){
 const m=/^MAPS?\s+(\d)(?:\s*-\s*(\d))?\s+(.+)$/i.exec(String(label??"").trim());
 if(!m)return {maps:null,stat:null,statLabel:String(label??"")};
 const a=Number(m[1]),b=m[2]?Number(m[2]):a;
 const maps=b>=a&&b-a<=6?Array.from({length:b-a+1},(_,i)=>a+i):null;
 return {maps,stat:STAT[m[3].trim().toLowerCase()]??null,statLabel:m[3].trim()};
}
function parse(doc,title){
 if(!doc||!Array.isArray(doc.data))throw Error("partner_response_shape");
 if(!Array.isArray(doc.included))doc={...doc,included:[]};
 if(doc.meta&&doc.meta.total_pages!==undefined&&doc.meta.total_pages>1)throw Error("partner_pagination");
 const inc=new Map();for(const r of doc.included)if(r?.id&&r?.type)inc.set(r.type+":"+r.id,r.attributes||{});
 const rows=[],counts={projections:doc.data.length,preGame:0,missingPlayer:0,missingGame:0,unknownScope:0,duplicate:0,unknownLabels:{}};const seen=new Set();
 for(const rec of doc.data){
  const a=rec?.attributes||{},rel=rec?.relationships||{};
  if(rec?.type!=="projection"||!rec.id)continue;
  if(seen.has(rec.id)){counts.duplicate++;continue;}seen.add(rec.id);
  if(a.status!=="pre_game"||a.in_game===true||a.is_live===true)continue;
  counts.preGame++;
  const player=inc.get("new_player:"+rel.new_player?.data?.id),game=inc.get("game:"+rel.game?.data?.id);
  if(!player){counts.missingPlayer++;continue;}
  if(!game)counts.missingGame++;
  const s=scope(a.stat_type??a.stat_display_name);
  if(!s.maps||!s.stat){counts.unknownScope++;const l=String(a.stat_type??"").slice(0,60);counts.unknownLabels[l]=(counts.unknownLabels[l]??0)+1;}
  const teams=game?.metadata?.game_info?.teams,home=teams?.home?.abbreviation??null,away=teams?.away?.abbreviation??null,team=player.team??null;
  rows.push({projectionId:String(rec.id),providerPlayerId:String(player.ppid??rel.new_player?.data?.id??""),player:player.display_name??player.name??null,
   team,position:player.position??null,opponent:team&&team===home?away:team&&team===away?home:(a.description??null),
   providerGameId:a.game_id??rel.game?.data?.id??null,gameExternalId:game?.external_game_id??null,eventStartsAt:a.start_time??game?.start_time??null,
   market:a.stat_type??null,stat:s.stat,maps:s.maps,line:Number.isFinite(a.line_score)?a.line_score:null,tier:a.odds_type??null,
   offeredWagerTypes:Array.isArray(a.allowed_wager_types)?a.allowed_wager_types:null,lineUpdatedAt:a.updated_at??null,boardTime:a.board_time??null});
 }
 return {title,rows,counts};
}
async function fetchLeague(league,{client=fetch,pause=ms=>new Promise(r=>setTimeout(r,ms)),maxAttempts=3}={}){
 for(let attempt=1;attempt<=maxAttempts;attempt++){
  let res;
  // A dropped connection or timeout uses the same bounded attempts as a 5xx answer.
  try{res=await client(url(league.leagueId),{headers:{Accept:"application/json","User-Agent":"NHL-NFL-private-research-collector/1.0"},signal:AbortSignal.timeout(45000)});
   if(res?.ok){const body=Buffer.from(await res.arrayBuffer());return {body,status:res.status,attempts:attempt};}
  }catch{if(attempt===maxAttempts)return {body:null,status:"network_error",attempts:attempt};await pause(30000*2**(attempt-1));continue;}
  if(res?.status!==429&&!(res?.status>=500)||attempt===maxAttempts)return {body:null,status:res?.status??0,attempts:attempt};
  const hint=Number(res.headers?.get?.("retry-after"));
  await pause(Math.max(20000,Math.min(180000,Number.isFinite(hint)&&hint>0?hint*1000:30000*2**(attempt-1))));
 }
}
async function collect(a,{client=fetch,now=()=>new Date(),pause=ms=>new Promise(r=>setTimeout(r,ms)),gapMs=20000,leagues=LEAGUES}={}){
 const t=now();
 if(protectedWindow(t))return {status:"skipped_protected_morning_window",requests:0,results:[]};
 const results=[];let requests=0;
 for(const [i,l] of leagues.entries()){
  if(i)await pause(gapMs);
  const f=await fetchLeague(l,{client,pause});requests+=f.attempts;
  if(!f.body){results.push({title:l.title,status:"unavailable",httpStatus:f.status,attempts:f.attempts});continue;}
  let parsed;try{parsed=parse(JSON.parse(f.body.toString("utf8")),l.title);}catch(e){results.push({title:l.title,status:/^[a-z_]+$/.test(e.message)?e.message:"unparseable"});continue;}
  const capturedAt=now().toISOString(),c=pacific(new Date(capturedAt));
  if(!parsed.rows.length){results.push({title:l.title,status:"no_pregame_offers",...parsed.counts});continue;}
  const doc={kind:"restricted_partner_esports_offer_capture_v1",title:l.title,leagueId:l.leagueId,source:"partner-api.prizepicks.com",capturedAt,
   sourceResponseSha256:createHash("sha256").update(f.body).digest("hex"),originalPlatformOffers:true,identityBoundToIndependentStats:false,rows:parsed.rows};
  const key=PREFIX+c.date+"/"+c.hhmm+"-"+l.title+".json";
  // One league's storage failure must not lose the leagues after it. The write is create-only, so one repeat is safe.
  const bytes=Buffer.from(JSON.stringify(doc)+"\n");let digest=null,failure=null;
  for(let i=0;i<2&&!digest;i++){if(i)await pause(5000);try{digest=await immutable(a,key,bytes);}catch(e){failure=/^[a-z0-9_]+$/.test(e?.message)?e.message:"unclassified";}}
  if(!digest){results.push({title:l.title,status:"archive_failed",reason:failure,...parsed.counts});continue;}
  results.push({title:l.title,status:"captured_immutable_readback_verified",keyDate:c.date,key,objectSha256:digest,rows:parsed.rows.length,
   withMapScope:parsed.rows.filter(r=>r.maps&&r.stat).length,distinctSeries:new Set(parsed.rows.map(r=>r.providerGameId)).size,...parsed.counts});
 }
 return {kind:"partner_esports_collection_v1",status:"completed",requests,results,paidCredits:0,rawRowsPublished:0};
}
// Failed when any league could not be archived, or when no league answered.
const failed=x=>x.status==="failed"||x.status==="completed"&&(x.results.some(r=>r.status==="archive_failed")||!x.results.some(r=>r.status.startsWith("captured")||r.status==="no_pregame_offers"));
// Always prints one JSON result: the workflow's freeze steps read it, and its last step reports the failure.
if(require.main===module)Promise.resolve().then(()=>collect(archiveFrom(process.env)))
 .catch(e=>({kind:"partner_esports_collection_v1",status:"failed",reason:/^[a-z0-9_]+$/.test(e?.message)?e.message:"unclassified",results:[]}))
 .then(x=>{console.log(JSON.stringify(x));if(failed(x))process.exitCode=1;});
module.exports={LEAGUES,PREFIX,scope,parse,fetchLeague,collect,failed,protectedWindow};
