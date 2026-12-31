"use strict";
const fs=require("node:fs"),path=require("node:path");
const {archiveFrom,immutable,sha}=require("./morning-board-identity-join.cjs");
const {ROOT}=require("./build-current-prop-nfl-rush-context.cjs");
const {scaleMass}=require("../src/morning-prop-market-history.cjs");
const REV="nba_box_reconciled_shot_zone_shadow_v1";
const Z=["rim","paint","midrange","corner3","other3"],zVal=[2,2,2,3,3],
 pilot={id:"0022600297",espnId:"401910046",home:"WAS",away:"ORL",url:"https://www.nba.com/game/orl-vs-was-0022600297/box-score"};
const dt=Date.parse,clock=()=>new Date().toISOString(),time=x=>typeof x==="string"&&Number.isFinite(dt(x)),
 digest=x=>/^[a-f0-9]{64}$/.test(x??""),n=x=>Number.isSafeInteger(x)&&x>=0,
 id=x=>typeof x==="string"&&/^002\d{7}$/.test(x),
 team=x=>typeof x==="string"&&/^[A-Z]{3}$/.test(x),key=(...x)=>JSON.stringify(x);
const indexed=(a,f)=>{const m=new Map();for(const x of a){const k=f(x);if(m.has(k))throw Error("duplicate_source_row");m.set(k,x);}return m;};
function zone(x){
 if(![x.xLegacy,x.yLegacy,x.shotDistance].every(Number.isFinite)||Math.abs(x.xLegacy)>265||
  x.yLegacy< -60||x.yLegacy>950||x.shotDistance<0||x.shotDistance>95||![2,3].includes(x.shotValue))return null;
 if(x.shotValue===3)return Math.abs(x.xLegacy)>=210&&x.yLegacy<=140?"corner3":"other3";
 return x.shotDistance<=4?"rim":Math.abs(x.xLegacy)<=85&&x.yLegacy<=145?"paint":"midrange";
}
const blank=()=>Z.map(()=>[0,0]);
function parseOfficial(raw){
 const matches=[...raw.toString().matchAll(/<script\b[^>]*\bid=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/gi)];
 if(matches.length!==1)throw Error("missing_official_box_payload");
 return JSON.parse(matches[0][1]).props.pageProps;
}
function pair(v){
 if(!v||!team(v.homeTeam?.teamTricode)||!team(v.awayTeam?.teamTricode)||v.homeTeam.teamTricode===v.awayTeam.teamTricode)return null;
 return [v.homeTeam.teamTricode,v.awayTeam.teamTricode];
}
function espnProof(raw,m,g){
 const d=JSON.parse(raw),c=d.header?.competitions?.[0];
 if(String(d.header?.id)!==m.espnId||c?.status?.type?.completed!==true||dt(c.date)!==dt(g.gameTimeUTC)||c.competitors?.length!==2)return false;
 return [[g.homeTeam,"home","WSH"],[g.awayTeam,"away","ORL"]].every(([t,h,abbr])=>
  c.competitors.some(x=>x.homeAway===h&&x.team.abbreviation===abbr&&Number(x.score)===t.score));
}
function cdnGame(box,play){
 const g=JSON.parse(box).game,p=JSON.parse(play).game;
 if(!g||!p||p.gameId!==g.gameId||!Array.isArray(p.actions))throw Error("invalid_official_chart_scope");
 const adapt=t=>({...t,players:t.players.map(r=>{
  const s=r.statistics,minutes=/^PT(\d{1,2})M([0-5]?\d)(?:\.\d+)?S$/.exec(s?.minutes??"");
  return {...r,statistics:minutes?{...s,minutes:minutes[1].padStart(2,"0")+":"+minutes[2].padStart(2,"0")}:s};
 })});
 const actions=p.actions.map(a=>{
  if(a.isFieldGoal!==1)return a;
  const expected={"2pt":2,"3pt":3}[a.actionType],actual=a.shotValue??a.value??expected;
  if(!expected||actual!==expected)throw Error("invalid_or_duplicate_shot");
  return {...a,shotValue:actual};
 });
 return {game:{...g,homeTeam:adapt(g.homeTeam),awayTeam:adapt(g.awayTeam)},
  playByPlay:{...p,actions},officialDigest:sha(Buffer.concat([box,Buffer.from("\n"),play]))};
}
function reconcile(raw,expected,independent,at){
 return reconcileProof(parseOfficial(raw),sha(raw),expected,independent,at,true);
}
function reconcileCdn(box,play,expected,independent,at){
 const proof=cdnGame(box,play);
 return reconcileProof(proof,proof.officialDigest,expected,independent,at,false);
}
function reconcileProof({game:g,playByPlay:p},officialDigest,expected,independent,at,html){
 const clubs=pair(g);
 if(!g||!p||g.gameId!==expected.id||p.gameId!==expected.id||!id(g.gameId)||g.gameStatus!==3||
   (html&&p.source!=="hanaV3")||!Array.isArray(p.actions)||p.actions.length<50||p.actions.length>2500||
   !clubs||clubs[0]!==expected.home||clubs[1]!==expected.away||!(dt(g.gameTimeUTC)<dt(at)))throw Error("invalid_official_chart_scope");
 if(expected.espnId){if(!espnProof(independent,expected,g))throw Error("independent_final_disagrees");}
 else{
  const d=expected.doc;
  if(dt(d.startAt)!==dt(g.gameTimeUTC)||!d.rows.every(r=>{
   const t=r.home?g.homeTeam:g.awayTeam,other=r.home?g.awayTeam:g.homeTeam,
    b=t.players.find(x=>x.personId===r.playerId);
   return r.appeared===true&&r.identityVerified===true&&r.officialGameFinalVerified===true&&r.team===t.teamTricode&&
    r.opponent===other.teamTricode&&r.points===b?.statistics?.points&&r.threePointersMade===b.statistics.threePointersMade;
  }))throw Error("retained_final_disagrees");
 }
 const rows=new Map();
 for(const [t,v] of [[g.homeTeam,g.awayTeam],[g.awayTeam,g.homeTeam]]){
  if(!Array.isArray(t.players)||sumPoints(t.players)!==t.score)throw Error("invalid_official_box_totals");
  for(const a of t.players){
   const s=a.statistics,minutes=s?.minutes;
   if(!s||!/^\d{1,2}:[0-5]\d$/.test(minutes)||minutes==="00:00")continue;
   const stats=[s.fieldGoalsAttempted,s.fieldGoalsMade,s.threePointersAttempted,s.threePointersMade,s.freeThrowsMade,s.points];
   if(!stats.every(n)||rows.has(a.personId)||!n(a.personId)||a.personId===0)throw Error("invalid_official_player_box");
   rows.set(a.personId,{playerId:String(a.personId),team:t.teamTricode,opponent:v.teamTricode,
    zones:blank(),ft:s.freeThrowsMade,points:s.points,threes:s.threePointersMade,expected:stats});
  }
 }
 const actions=new Set();
 for(const s of p.actions)if(s.isFieldGoal===1){
  const r=rows.get(s.personId),z=Z.indexOf(zone(s));
  if(!r||s.teamTricode!==r.team||z<0||!["Made","Missed"].includes(s.shotResult)||!n(s.actionNumber)||actions.has(s.actionNumber))
   throw Error("invalid_or_duplicate_shot");
  actions.add(s.actionNumber);r.zones[z][0]++;r.zones[z][1]+=Number(s.shotResult==="Made");
 }
 for(const r of rows.values()){
  const [attempts,made,tpa,tpm,,points]=r.expected;
  const sum=(start,field)=>r.zones.slice(start).reduce((s,z)=>s+z[field],0);
  if(sum(0,0)!==attempts||sum(0,1)!==made||sum(3,0)!==tpa||sum(3,1)!==tpm||
   points!==r.ft+r.zones.reduce((s,z,i)=>s+z[1]*zVal[i],0))throw Error("play_by_play_box_totals_disagree");
  delete r.expected;
 }
 return {eventId:g.gameId,startAt:new Date(dt(g.gameTimeUTC)).toISOString(),home:clubs[0],away:clubs[1],officialDigest,
  independentDigest:sha(independent),rows:[...rows.values()]};
}
function sumPoints(players){return players.reduce((s,p)=>s+(p.statistics?.points??0),0);}
function validate(p){
 if(p?.kind!=="nba_box_reconciled_shot_zone_packet_v1"||!time(p.observedAt)||!Array.isArray(p.games)||!p.games.length||p.games.length>200)
  throw Error("invalid_shot_packet");
 indexed(p.games,x=>x.eventId);
 for(const g of p.games){
  if(!id(g.eventId)||!(dt(g.startAt)<dt(p.observedAt))||!team(g.home)||!team(g.away)||g.home===g.away||
   !digest(g.officialDigest)||!digest(g.independentDigest)||!Array.isArray(g.rows)||g.rows.length>40||
   ![g.home,g.away].every(t=>g.rows.filter(r=>r.team===t).length>=5))throw Error("invalid_shot_game");
  indexed(g.rows,r=>r.playerId);
  if(g.coordinateFrame==="propline_nba_tracking_zones_v1"){
   if(!g.starters||Object.keys(g.starters).length!==2||![g.home,g.away].every(t=>Array.isArray(g.starters[t])&&g.starters[t].length===5&&new Set(g.starters[t]).size===5&&g.starters[t].every(id=>g.rows.some(r=>r.playerId===id&&r.team===t))))throw Error("invalid_tracking_starters");
  }
  for(const r of g.rows)if(!/^\d{1,12}$/.test(r.playerId)||![[g.home,g.away],[g.away,g.home]].some(([t,o])=>r.team===t&&r.opponent===o)||
   !n(r.ft)||!n(r.points)||!n(r.threes)||!Array.isArray(r.zones)||r.zones.length!==Z.length||
   !r.zones.every(a=>a.length===2&&a.every(n)&&a[1]<=a[0])||
   r.points!==r.ft+r.zones.reduce((s,z,i)=>s+z[1]*zVal[i],0)||r.threes!==r.zones[3][1]+r.zones[4][1])
   throw Error("invalid_shot_zone_totals");
 }
 return p;
}
const slots=["daily","midday","evening","propline"];
const base=(at,slot="daily")=>{if(!slots.includes(slot))throw Error("invalid_shot_slot");return "morning/nba-shot-zone-paper-v1/"+at.slice(0,10)+(slot==="daily"?"":"/"+slot);};
async function persist(archive,d,now=clock,slot="daily"){
 validate(d);
 const b=Buffer.from(JSON.stringify(d)+"\n"),k=base(d.observedAt,slot),digest=sha(b);
 if(await archive.read(k+"/receipt.json",{missingOk:true}))return {status:"existing_shot_packet_no_overwrite",rawRowsPublished:0,paidRequests:0};
 await immutable(archive,k+"/"+digest+".json",b);
 const readbackAt=now();
 if(!(dt(readbackAt)>=dt(d.observedAt)))throw Error("invalid_shot_readback_clock");
 await immutable(archive,k+"/receipt.json",Buffer.from(JSON.stringify({kind:"nba_shot_zone_paper_receipt_v1",readbackAt,sha256:digest})+"\n"));
 return {status:"restricted_shot_packet_readback_verified",games:d.games.length,playerCharts:d.games.reduce((s,g)=>s+g.rows.length,0),
  attempts:d.games.reduce((s,g)=>s+g.rows.reduce((t,r)=>t+r.zones.reduce((u,z)=>u+z[0],0),0),0),readbackAt,packetSha256:digest,
  rawRowsPublished:0,paidRequests:0};
}
// Packets built from the retained history before December 30, 2026 21:27 UTC could hold a chart whose attempts do not add up
// to the player's box, and they do not carry the box attempts. They are immutable, so a separate append-only proof, keyed by
// the exact packet digest, lists the rows that match and those that do not. Reads before LEGACY_PROOF_FROM are unchanged, so
// earlier forecasts replay identically. From then on a legacy game without a proof known at that time gives no evidence.
const LEGACY_PROOF_FROM="2026-12-31T13:00:00.000Z",PROOF="morning/nba-shot-zone-legacy-proof-v1/";
const isLegacy=g=>g.source==="ESPN reconciled history archive"&&g.coordinateFrame==="espn_halfcourt_checked_shot_distances_v1"&&g.withheldRows===undefined;
async function readLegacyProof(archive,packetSha256,at){
 const k=PROOF+packetSha256,b=await archive.read(k+"/receipt.json",{missingOk:true});if(!b)return null;
 const r=JSON.parse(b);
 if(r.kind!=="nba_shot_zone_legacy_proof_receipt_v1"||!time(r.readbackAt)||!digest(r.sha256))throw Error("invalid_shot_proof_receipt");
 if(dt(r.readbackAt)>dt(at))return null;
 const raw=await archive.read(k+"/"+r.sha256+".json");
 if(sha(raw)!==r.sha256)throw Error("shot_proof_digest_mismatch");
 const d=JSON.parse(raw);
 if(d.kind!=="nba_shot_zone_legacy_proof_v1"||d.packetSha256!==packetSha256||!time(d.observedAt)||dt(d.observedAt)>dt(r.readbackAt)||!Array.isArray(d.games))throw Error("invalid_shot_proof");
 return d;
}
function applyLegacyProof(p,proof){
 const by=indexed(proof?.games??[],x=>x.eventId);
 return {...p,games:p.games.flatMap(g=>{
  if(!isLegacy(g))return [g];
  const x=by.get(g.eventId);if(x?.status!=="proved"||x.independentDigest!==g.independentDigest||x.officialDigest!==g.officialDigest)return [];
  const ok=new Set(x.exactPlayerIds);return [{...g,rows:g.rows.filter(r=>ok.has(r.playerId))}];
 })};
}
async function readPackets(archive,at){
 const packets=await readStoredPackets(archive,at);
 if(dt(at)<dt(LEGACY_PROOF_FROM))return packets;
 const out=[];
 for(let i=0;i<packets.length;i+=6)out.push(...await Promise.all(packets.slice(i,i+6).map(async p=>
  p.games.some(isLegacy)?applyLegacyProof(p,await readLegacyProof(archive,p.sha256,at)):p)));
 return out;
}
// Exactly what was archived. Only the intake uses this: a stored game stays known even when its rows are excluded below.
async function readStoredPackets(archive,at){
 const packets=[];
 const keys=[];for(let i=0;i<60;i++)for(const slot of slots){const day=new Date(dt(at)-i*86400000).toISOString();if(day.slice(0,10)>=(slot==="propline"?"2026-12-20":"2026-11-28"))keys.push({day,k:base(day,slot)});}
 for(let i=0;i<keys.length;i+=6)for(const {day,k,b} of await Promise.all(keys.slice(i,i+6).map(async x=>({...x,b:await archive.read(x.k+"/receipt.json",{missingOk:true})})))){
  if(!b)continue;
  const r=JSON.parse(b);
  if(r.kind!=="nba_shot_zone_paper_receipt_v1"||!time(r.readbackAt)||!digest(r.sha256))throw Error("invalid_shot_receipt");
  if(dt(r.readbackAt)>dt(at))continue;
  const raw=await archive.read(k+"/"+r.sha256+".json");
  if(sha(raw)!==r.sha256)throw Error("shot_packet_digest_mismatch");
  const p=validate(JSON.parse(raw));
  if(p.observedAt.slice(0,10)!==day.slice(0,10)||dt(p.observedAt)>dt(r.readbackAt))throw Error("shot_packet_receipt_disagrees");
  packets.push({...p,sha256:r.sha256,readbackAt:r.readbackAt});
 }
 return packets;
}
function prepare(packets,at,diagnostics=null){
 // Preserve the incumbent's geometric-zone evidence. New official
 // tracking zones are a separate prospective challenger, never mixed.
 return prepareFrame(packets.map(p=>({...p,games:p.games.filter(g=>g.coordinateFrame!=="propline_nba_tracking_zones_v1")})),at,diagnostics,false);
}
function prepareTracking(packets,at,diagnostics=null){
 return prepareFrame(packets.map(p=>({...p,games:p.games.filter(g=>g.coordinateFrame==="propline_nba_tracking_zones_v1")})),at,diagnostics,true);
}
// Attach the tracking forecast to each frozen row and count, per tier, why the others have none. Counts only: a
// rejected row is still rejected, and no threshold or probability depends on them.
function attachTracking(rows,packets,at){
 const missed={},forecast=prepareTracking(packets,at,missed),byTier={};
 for(const row of rows){
  if(row.sport!=="NBA"||row.period!=="full_game"||!["points","threePointersMade"].includes(row.market))continue;
  const t=byTier[row.tier??"unclassified"]??={offers:0,attached:0,rejected:{}};t.offers++;
  for(const k of Object.keys(missed))delete missed[k];
  const x=forecast(row);
  if(x){row.trackingShotZoneShadow=x;t.attached++;continue;}
  const reason=Object.keys(missed)[0]??"offer_contract_unsupported";t.rejected[reason]=(t.rejected[reason]??0)+1;
 }
 return {...forecast.sample,byTier};
}
function prepareFrame(packets,at,diagnostics=null,tracking=false){
 const miss=k=>{if(diagnostics)diagnostics[k]=(diagnostics[k]??0)+1;return null;};
 const season=String(Number(at.slice(0,4))-(Number(at.slice(5,7))<8?1:0)).slice(-2);
 const games=new Map(),conflicts=new Set();
 for(const p of packets){
  if(!digest(p.sha256)||!(dt(p.observedAt)<=dt(p.readbackAt)&&dt(p.readbackAt)<=dt(at)))continue;
  for(const g of p.games){
   if(g.eventId.slice(3,5)!==season||!(dt(g.startAt)<dt(at))||dt(at)-dt(g.startAt)>60*86400000)continue;
   const v=games.get(g.eventId);
   if(v&&key(v.home,v.away,v.startAt,v.rows)!==key(g.home,g.away,g.startAt,g.rows))conflicts.add(g.eventId);
   else if(!v)games.set(g.eventId,{...g,packet:p.sha256});
  }
 }
 const verified=[...games.values()].filter(g=>!conflicts.has(g.eventId)).sort((a,b)=>dt(b.startAt)-dt(a.startAt));
 const total=(a,i)=>a.reduce((s,r)=>[s[0]+r.zones[i][0],s[1]+r.zones[i][1]],[0,0]);
 const forecast=o=>{
  if(o.sport!=="NBA"||o.period!=="full_game"||!["points","threePointersMade"].includes(o.market)||
   !Number.isFinite(o.line)||!(dt(o.startAt)>dt(at)))return null;
  const past=verified.filter(g=>Number(g.eventId)!==Number(o.eventId));
  const own=past.flatMap(g=>g.rows.filter(r=>r.team===o.team&&r.playerId===o.playerId)).slice(0,20);
  const opp=past.filter(g=>[g.home,g.away].includes(o.opponent)).slice(0,15);
  const other=past.filter(g=>![g.home,g.away].includes(o.opponent));
  if(own.length<8)return miss("insufficient_player_games");if(opp.length<5)return miss("insufficient_opponent_games");if(other.length<20)return miss("insufficient_reference_games");
  const seen=opp.flatMap(g=>g.rows.filter(r=>r.opponent===o.opponent&&r.playerId!==o.playerId));
  const ref=other.flatMap(g=>g.rows.filter(r=>r.playerId!==o.playerId));
  const chosen=o.market==="points"?[0,1,2,3,4]:[3,4],contexts=[];
  for(const i of chosen){
   const [pa,pm]=total(own,i),[oa,om]=total(seen,i),[ra,rm]=total(ref,i);
   if(pa<10||oa<24||ra<80||rm===0)continue;
   const rate=rm/ra,allowed=(om+40*rate)/(oa+40),factor=Math.max(.85,Math.min(1.15,allowed/rate));
   contexts.push({zone:Z[i],i,playerAttempts:pa,playerMakes:pm,opponentAttempts:oa,opponentMakes:om,opponentAllowed:om/oa,
    referenceAttempts:ra,referenceRate:rate,factor});
  }
  if(!contexts.length)return miss("insufficient_zone_attempts");
  const weights=o.market==="points"?zVal:[0,0,0,1,1],origin=own.map(r=>({
    value:r.zones.reduce((s,z,i)=>s+z[1]*weights[i]*(contexts.find(x=>x.i===i)?.factor??1),o.market==="points"?r.ft:0)
  }));
  return {revision:tracking?"nba_tracking_zone_reconciled_shadow_v1":REV,coordinateFrame:tracking?"propline_nba_tracking_zones_v1":"geometric_shot_zones",researchOnly:true,approved:false,knownThrough:at,playerGames:own.length,opponentGames:opp.length,
   referenceGames:other.length,packets:[...new Set(past.map(g=>g.packet))],zones:contexts.map(({i,...x})=>x),
   probability:scaleMass(origin,o.line,1),
   ...(tracking?{neutralProbability:scaleMass(own.map(r=>({value:r.zones.reduce((s,z,i)=>s+z[1]*weights[i],o.market==="points"?r.ft:0)})),o.line,1)}:{})};
 };
 // How much verified evidence this frame holds, so a zero can be told apart from a missing archive.
 const perPlayer=new Map(),perTeam=new Map(),most=m=>Math.max(0,...m.values());
 for(const g of verified){for(const t of [g.home,g.away])perTeam.set(t,(perTeam.get(t)??0)+1);for(const r of g.rows){const k=r.team+"|"+r.playerId;perPlayer.set(k,(perPlayer.get(k)??0)+1);}}
 forecast.sample={verifiedGames:verified.length,conflictingGames:conflicts.size,mostPlayerGames:most(perPlayer),playersWithEnoughGames:[...perPlayer.values()].filter(v=>v>=8).length,
  mostTeamGames:most(perTeam),teamsWithEnoughGames:[...perTeam.values()].filter(v=>v>=5).length};
 return forecast;
}
async function fetchBytes(url){
 const {execFile}=require("node:child_process"),{promisify}=require("node:util");
 const u=new URL(url);if(u.protocol!=="https:"||!["www.nba.com","cdn.nba.com","site.api.espn.com"].includes(u.hostname))throw Error("source_host");
 const accept=u.hostname==="www.nba.com"?"text/html":"application/json";
 let stdout;
 try{({stdout}=await promisify(execFile)("curl",["-sS","-H","Accept: "+accept,"--max-time","20","--max-filesize","6500000","--write-out","\n%{http_code}",url],
  {encoding:"buffer",maxBuffer:6600000}));}
 catch(e){throw Error("official_transport_"+(Number.isSafeInteger(e.code)?e.code:"unavailable"));}
 const tail=stdout.subarray(-4).toString("ascii");
 if(!/^\n[1-5]\d\d$/.test(tail))throw Error("official_transport_unavailable");
 if(tail!=="\n200")throw Error("source_http_"+tail.slice(1));
 return stdout.subarray(0,-4);
}
const finals=root=>path.join(root,"research/pickfinder-public-validation-v1/nba-final-history");
function retained(root,at){
 const dir=finals(root),seen=new Set();
 return fs.readdirSync(dir).filter(x=>/^[a-f0-9]{64}\.json$/.test(x)).flatMap(x=>officialFinal(dir,x,at))
  .sort((a,b)=>dt(b.doc.startAt)-dt(a.doc.startAt)).filter(x=>!seen.has(x.id)&&seen.add(x.id));
}
function officialFinal(dir,x,at){
  const raw=fs.readFileSync(path.join(dir,x));if(sha(raw)!==x.slice(0,-5))return [];
  const d=JSON.parse(raw),url=d.sourceUrl;
  const m=/^https:\/\/www\.nba\.com\/game\/([a-z]{3})-vs-([a-z]{3})-(002\d{7})\/box-score$/.exec(url??"");
  if(!m||d.kind!=="nba_official_web_final_history_v1"||!d.officialFinalClockVerified||dt(d.capturedAt)>dt(at)||
    !digest(d.scheduleEvidence?.independentResponseSha256)||Number(m[3])!==d.gameId)return [];
  return [{id:m[3],away:m[1].toUpperCase(),home:m[2].toUpperCase(),url,doc:d,raw}];
}
// Select useful recent games across the target teams, rather than repeatedly
// sampling the latest date. Reserve a reference game for league breadth.
function prioritize(targets,packets,events,at){
 const season=String(Number(at.slice(0,4))-(Number(at.slice(5,7))<8?1:0)).slice(-2),seen=new Set(),count=new Map();
 for(const p of packets)for(const g of p.games)if(!seen.has(g.eventId)&&g.eventId.slice(3,5)===season&&dt(g.startAt)<dt(at)&&dt(at)-dt(g.startAt)<=60*86400000){seen.add(g.eventId);for(const t of [g.home,g.away])count.set(t,(count.get(t)??0)+1);}
 const relevant=new Set(events.filter(e=>e.sport==="NBA"&&dt(e.observedAt)<=dt(at)&&dt(e.startAt)>dt(at)+900000).flatMap(e=>e.teams.map(t=>t.code)));
 const remaining=targets.filter(t=>!seen.has(t.id)&&t.id.slice(3,5)===season&&dt(t.doc.startAt)<dt(at)&&dt(at)-dt(t.doc.startAt)<=60*86400000),out=[];
 while(remaining.length&&out.length<8){
  const ref=out.length===7&&relevant.size>0;
  const score=t=>[t.home,t.away].reduce((n,k)=>n+(relevant.has(k)&&!ref?4:1)*(Math.max(0,8-(count.get(k)??0))+1),0)+(ref&&![t.home,t.away].some(k=>relevant.has(k))?100:0);
  remaining.sort((a,b)=>score(b)-score(a)||dt(b.doc.startAt)-dt(a.doc.startAt)||a.id.localeCompare(b.id));
  const next=remaining.shift();out.push(next);for(const t of [next.home,next.away])count.set(t,(count.get(t)??0)+1);
 }return out;
}
// The owner cleared the NBA source-rights hold on December 25, 2026 (Pacific). Charts come from the ESPN games already
// retained and reconciled to the official box (scripts/collect-nba-espn-history.cjs), so no source is requested here and
// the NBA hosts that answered 403 are not probed again.
// A verified coordinate frame does not make every chart complete. A player's row is kept only when the chart adds up to
// that player's own box (attempts, makes, threes and points) and the box agrees with the official final; otherwise only
// that row is withheld, never filled in. A roster that differs from the official final rejects the whole game.
function retainedGame(d,t){
 if(d?.kind!=="nba_espn_reconciled_game_v1"||String(d.gameId).padStart(10,"0")!==t.id||dt(d.startAt)!==dt(t.doc.startAt)||d.home!==t.home||d.away!==t.away||
  d.shotFrame?.status!=="verified"||!digest(d.responseSha256)||!Array.isArray(d.players))throw Error("history_scope_or_frame");
 const {chartCompleteness}=require("./collect-nba-espn-history.cjs"),official=new Map(),rows=[],seen=new Set();let withheldRows=0;
 for(const r of t.doc.rows??[])if(r.appeared===true){const k=String(r.playerId);if(official.has(k))throw Error("history_roster");official.set(k,r);}
 if(official.size!==d.players.length)throw Error("history_roster");
 for(const p of d.players){
  const k=String(p?.playerId),r=official.get(k);
  if(!r||seen.has(k)||r.team!==p.team||![t.home,t.away].includes(p.team))throw Error("history_roster");
  seen.add(k);
  if(r.points!==p.pts||r.threePointersMade!==p.tpm)throw Error("history_box");
  const exact=chartCompleteness([p],true).completePlayers===1&&
   [[r.fieldGoalsAttempted,p.fga],[r.fieldGoalsMade,p.fgm],[r.threePointersAttempted,p.tpa],[r.freeThrowsMade,p.ftm]].every(([o,e])=>o===undefined||o===null||o===e);
  if(!exact){withheldRows++;continue;}
  rows.push({playerId:k,team:p.team,opponent:p.team===t.home?t.away:t.home,zones:p.zones??blank(),ft:p.ftm,points:p.pts,threes:p.tpm});
 }
 return {eventId:t.id,startAt:new Date(dt(d.startAt)).toISOString(),home:t.home,away:t.away,officialDigest:sha(t.raw),independentDigest:d.responseSha256,
  source:"ESPN reconciled history archive",coordinateFrame:"espn_halfcourt_checked_shot_distances_v1",withheldRows,rows};
}
// One unreadable record rejects its own game only; archive transport errors still stop the run.
async function historyDocument(archive,eventId,at){
 const m=await archive.read("morning/nba-espn-history-v1/done/"+Number(eventId)+".json",{missingOk:true});if(!m)return {error:"not_in_history_archive"};
 let key,doc;try{key=JSON.parse(m).key;}catch{}if(typeof key!=="string"||!key.startsWith("morning/nba-espn-history-v1/"))return {error:"history_marker"};
 const b=await archive.read(key,{missingOk:true});if(!b||!key.endsWith("-"+sha(b).slice(0,16)+".json"))return {error:"history_digest"};
 try{doc=JSON.parse(b);}catch{return {error:"history_document"};}
 return dt(doc?.observedAt)<=dt(at)?{doc,key,sha256:sha(b)}:{error:"history_clock"};
}
// Rebuild one stored legacy game from the same source response and the same official final, then compare it row by row.
async function proveLegacyGame(archive,g,packet,{root}){
 const out={eventId:g.eventId,officialDigest:g.officialDigest,independentDigest:g.independentDigest},fail=reason=>({...out,status:"unproved",reason});
 const file=g.officialDigest+".json",dir=finals(root),t=fs.existsSync(path.join(dir,file))?officialFinal(dir,file,packet.observedAt)[0]:null;
 if(!t||t.id!==g.eventId)return fail("official_final_missing");
 const {error,doc,key:historyKey,sha256:historySha256}=await historyDocument(archive,g.eventId,packet.observedAt);if(error)return fail(error);
 if(doc.responseSha256!==g.independentDigest)return fail("source_response_differs");
 let now;try{now=retainedGame(doc,t);}catch(e){return fail(/^[a-z_]+$/.test(e.message)?e.message:"unverified_game");}
 if(now.home!==g.home||now.away!==g.away||now.startAt!==g.startAt)return fail("game_scope_differs");
 const same=r=>key(r.playerId,r.team,r.opponent,r.zones,r.ft,r.points,r.threes),exact=new Set(now.rows.map(same)),box=new Set(doc.players.map(p=>String(p.playerId)));
 if(g.rows.some(r=>!box.has(r.playerId)))return fail("roster_differs");
 const exactPlayerIds=g.rows.filter(r=>exact.has(same(r))).map(r=>r.playerId);
 if([g.home,g.away].some(x=>g.rows.filter(r=>r.team===x&&exactPlayerIds.includes(r.playerId)).length<5))return fail("too_few_exact_rows");
 return {...out,status:"proved",historyKey,historySha256,exactPlayerIds,excludedPlayerIds:g.rows.map(r=>r.playerId).filter(k=>!exactPlayerIds.includes(k))};
}
// Bounded by the packets already stored: each packet digest is proved once, never overwritten, and needs no source request.
async function proveLegacy(archive,{now=clock,root=ROOT,write=true}={}){
 const t=now(),out={status:"legacy_shot_proof",packets:0,alreadyProved:0,written:0,games:0,proved:0,rows:0,exactRows:0,excludedRows:0,unproved:{},sourceRequests:0,rawRowsPublished:0};
 for(const p of await readStoredPackets(archive,t)){
  const legacy=p.games.filter(isLegacy);if(!legacy.length)continue;
  out.packets++;
  const count=games=>{for(const g of games){out.games++;if(g.status!=="proved"){out.unproved[g.reason]=(out.unproved[g.reason]??0)+1;continue;}
   out.proved++;out.exactRows+=g.exactPlayerIds.length;out.excludedRows+=g.excludedPlayerIds.length;}};
  out.rows+=legacy.reduce((n,g)=>n+g.rows.length,0);
  const held=await readLegacyProof(archive,p.sha256,t);if(held){out.alreadyProved++;count(held.games);continue;}
  const games=[];for(let i=0;i<legacy.length;i+=8)games.push(...await Promise.all(legacy.slice(i,i+8).map(g=>proveLegacyGame(archive,g,p,{root}))));
  count(games);if(!write)continue;
  const k=PROOF+p.sha256,b=Buffer.from(JSON.stringify({kind:"nba_shot_zone_legacy_proof_v1",packetSha256:p.sha256,observedAt:t,games})+"\n"),digest=sha(b);
  await immutable(archive,k+"/"+digest+".json",b);
  await immutable(archive,k+"/receipt.json",Buffer.from(JSON.stringify({kind:"nba_shot_zone_legacy_proof_receipt_v1",readbackAt:now(),sha256:digest})+"\n"));out.written++;
 }
 return out;
}
async function collectRetained(archive,{now,root,slot}){
 const t=now(),out={sourceRequests:0,paidRequests:0,rawRowsPublished:0};
 if(await archive.read(base(t,slot)+"/receipt.json",{missingOk:true}))return {...out,status:"existing_shot_packet_no_refetch"};
 const previous=new Set((await readStoredPackets(archive,t)).flatMap(p=>p.games.filter(g=>g.coordinateFrame!=="propline_nba_tracking_zones_v1").map(g=>g.eventId)));
 const targets=retained(root,t).filter(x=>!previous.has(x.id)&&dt(x.doc.startAt)<dt(t)&&dt(t)-dt(x.doc.startAt)<=60*86400000).slice(0,200),games=[],rejected={},withheld={games:0,playerRows:0};
 const reject=k=>{rejected[k]=(rejected[k]??0)+1;};
 for(let i=0;i<targets.length;i+=8)for(const g of await Promise.all(targets.slice(i,i+8).map(async x=>{
  const {error,doc:d}=await historyDocument(archive,x.id,t);if(error){reject(error);return null;}
  let g;try{g=retainedGame(d,x);validate({kind:"nba_box_reconciled_shot_zone_packet_v1",observedAt:t,games:[g]});}
  catch(e){reject(/^[a-z_]+$/.test(e.message)?e.message:"unverified_game");return null;}
  if(g.withheldRows){withheld.games++;withheld.playerRows+=g.withheldRows;}
  return g;
 })))if(g)games.push(g);
 if(!games.length)return {...out,status:"no_new_verified_games",targets:targets.length,rejected,withheld};
 return {...out,...await persist(archive,{kind:"nba_box_reconciled_shot_zone_packet_v1",observedAt:t,games},now,slot),targets:targets.length,rejected,withheld,slot};
}
async function collect(archive,{now=clock,fetcher=fetchBytes,root=ROOT,slot="daily"}={}){
 if(fetcher===fetchBytes)return collectRetained(archive,{now,root,slot});
 const t=now();
 if(await archive.read(base(t,slot)+"/receipt.json",{missingOk:true}))return {status:"existing_shot_packet_no_refetch",sourceRequests:0,paidRequests:0,rawRowsPublished:0};
 const past=await readPackets(archive,t),previous=new Set(past.flatMap(p=>p.games.map(g=>g.eventId)));
 let events=[];try{events=(await require("./current-independent-identity.cjs").read(archive,t)).events;}catch{}
 const candidates=(espn=false)=>prioritize(retained(root,t).filter(x=>!previous.has(x.id)&&(!espn||x.doc?.rows?.every(p=>Number.isSafeInteger(p.fieldGoalsAttempted)&&Number.isSafeInteger(p.threePointersAttempted)))),past,events,t);
 // Supplemental batches reuse the validated independent source instead of probing previously denied NBA hosts.
 if(past.some(p=>p.games.some(g=>g.coordinateFrame==="espn_halfcourt_checked_shot_distances_v1"))){
  const f=await require("./nba-independent-shot-fallback.cjs").collectFallback(candidates(true),fetcher,now);
  if(!f.games.length)return {status:"no_independent_box_reconciled_games",sourceRequests:f.requests,failures:f.failures,paidRequests:0,rawRowsPublished:0};
  return {...await persist(archive,{kind:"nba_box_reconciled_shot_zone_packet_v1",observedAt:now(),games:f.games},now,slot),sourceRequests:f.requests,failures:f.failures,slot};
 }
 const targets=candidates().filter(x=>x.id!==pilot.id);
 const failures={};let sourceRequests=0;
 const failed=e=>{
  const reason=/^(official_transport_(?:[0-9]+|unavailable)|source_http_[1-5]\d\d|missing_official_box_payload|invalid_official_chart_scope|independent_final_disagrees|retained_final_disagrees|invalid_official_box_totals|invalid_official_player_box|invalid_or_duplicate_shot|play_by_play_box_totals_disagree)$/.test(e?.message)?e.message:"unverified_source_payload";
  failures[reason]=(failures[reason]??0)+1;
 };
 if(!previous.has(pilot.id)&&dt(t)-Date.parse("2026-11-28T22:00:00Z")<7*86400000)try{
  sourceRequests++;
  const raw=await fetcher("https://site.api.espn.com/apis/site/v2/sports/basketball/nba/summary?event="+pilot.espnId);
  targets.unshift({...pilot,raw});
 }catch(e){failed(e);}
 const games=[];
 const get=async url=>{sourceRequests++;return fetcher(url);};
 const nbaBase="https://cdn.nba.com/static/json/liveData/";
 let cdnUnavailable=false,webUnavailable=false;
 const denied=e=>/^source_http_(401|403|429)$/.test(e?.message??"");
 async function check(m){
  try{
   if(webUnavailable)throw Error("official_web_access_unavailable");
   return reconcile(await get(m.url),m,m.raw,now());
  }
  catch(e){
   if(denied(e))webUnavailable=true;
   if(cdnUnavailable)throw e;
   if(!/^(official_transport_(?:[0-9]+|unavailable)|source_http_[1-5]\d\d|missing_official_box_payload|official_web_access_unavailable)$/.test(e.message))throw e;
   const responses=await Promise.allSettled([
    get(nbaBase+"boxscore/boxscore_"+m.id+".json"),
    get(nbaBase+"playbyplay/playbyplay_"+m.id+".json")
   ]);
   const errors=responses.filter(x=>x.status==="rejected");
   if(errors.length){
    for(const x of errors)failed(x.reason);
    if(errors.some(x=>denied(x.reason)))cdnUnavailable=true;
    throw e;
   }
   return reconcileCdn(responses[0].value,responses[1].value,m,m.raw,now());
  }
 }
 // Probe one match first so a host-wide access/rate-limit denial cannot
 // multiply requests for the rest of the batch.
 if(targets.length)try{games.push(await check(targets[0]));}catch(e){failed(e);}
 let skippedAfterDenial=0;
 for(let i=1;i<targets.length;i++){
  if(webUnavailable&&cdnUnavailable){skippedAfterDenial=targets.length-i;break;}
  try{games.push(await check(targets[i]));}catch(e){failed(e);}
 }
 // Separate permitted independent ESPN source; never retry denied NBA hosts.
 let independentFallback=null;
 if(!games.length&&webUnavailable&&cdnUnavailable){independentFallback=await require("./nba-independent-shot-fallback.cjs").collectFallback(candidates(true),get,now);games.push(...independentFallback.games);}
 if(!games.length)return {independentFallback:independentFallback?{requests:independentFallback.requests,failures:independentFallback.failures}:null,status:sourceRequests?"no_independent_box_reconciled_games":"no_new_verified_games",sourceRequests,
  failures,cdnUnavailable,webUnavailable,skippedAfterDenial,rawRowsPublished:0,paidRequests:0};
 return {...await persist(archive,{kind:"nba_box_reconciled_shot_zone_packet_v1",observedAt:now(),games},now,slot),
  sourceRequests,gamesRejected:Math.max(0,targets.length-games.length),failures,cdnUnavailable,webUnavailable,skippedAfterDenial,independentFallback:independentFallback?{requests:independentFallback.requests,verifiedGames:independentFallback.games.length,failures:independentFallback.failures}:null};
}
if(require.main===module)(async()=>{
 const cron=process.env.GITHUB_EVENT_SCHEDULE??"",slot=cron.startsWith("55 12 ")?"midday":cron.startsWith("55 20 ")?"evening":process.env.GITHUB_EVENT_NAME==="schedule"?"daily":"midday";
 const archive=archiveFrom(process.env),r=await collect(archive,{slot});
 console.log(JSON.stringify(r));
 console.log(JSON.stringify(await proveLegacy(archive)));
 if(["no_independent_box_reconciled_games"].includes(r.status))process.exitCode=1;
})().catch(e=>{
 const message=/^(no_independent_box_reconciled_games|r2_[a-z_]+|invalid_shot_[a-z_]+|shot_[a-z_]+|immutable_readback_mismatch)$/.test(e.message)?e.message:"shot_intake_unverified";
 console.error(JSON.stringify({status:message,rawRowsPublished:0,paidRequests:0}));process.exitCode=1;
});
module.exports={REV,Z,zone,reconcile,reconcileCdn,validate,persist,readPackets,readStoredPackets,proveLegacy,isLegacy,LEGACY_PROOF_FROM,prepare,prepareTracking,attachTracking,collect,prioritize,retained,fetchBytes};

