"use strict";
// Counts-only diagnosis of native Underdog identity misses for one scheduled capture: for each NBA/NHL row that did not
// match, is there an identity event for the same team pair (and how far apart are the start times), is the pair
// beyond the identity horizon, or absent? Reads the archived board and the identity packet; no names, no requests.
const {archiveFrom}=require("./morning-board-identity-join.cjs");
const {canonicalTeam:teamIdentityKey}=require("../src/team-identity-registry.cjs");
const dt=Date.parse,M=require("../assets/current-prop-research.js");
async function run(a,{date,slot}){
 const ident=await require("./current-independent-identity.cjs").asOfIdentity(a,new Date(dt(date+"T"+(slot==="09"?"17":"14")+":05:00Z")).toISOString());
 const out={kind:"public_native_identity_miss_diagnosis_v1",date,slot,identityEvents:{},sports:{}};
 const etDay=t=>Number.isFinite(dt(t))?new Intl.DateTimeFormat("sv-SE",{timeZone:"America/New_York",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date(t)):"invalid";
 out.identityEventDays={};out.identityDiagnostics=ident.diagnostics??null;
 for(const e of ident.events){out.identityEvents[e.sport]=(out.identityEvents[e.sport]??0)+1;const d=(out.identityEventDays[e.sport]??={});const k=etDay(e.startAt)+"|"+(e.source??"local");d[k]=(d[k]??0)+1;}
 for(const sport of ["NBA","NHL"]){
  const rec=await a.read(["morning",date,slot,"underdog-native","scheduled",sport+"-receipt.json"].join("/"),{missingOk:true});
  if(!rec){out.sports[sport]={status:"no_receipt"};continue;}
  const r=JSON.parse(rec.toString()),raw=await a.read(["morning",date,slot,"underdog-native","scheduled",sport+"-"+r.archiveDigest+".json"].join("/"),{missingOk:true});
  if(!raw){out.sports[sport]={status:"board_not_found"};continue;}
  const doc=JSON.parse(raw.toString()),matched=new Set((doc.identityResearch??[]).map(x=>x.offerId)),c={rows:doc.rows.length,matched:matched.size,missNoIdentity:0,samePairExactStart:0,samePairStartDiff:{},pairAbsent:0,startHoursAhead:{}};
  const evs=ident.events.filter(e=>e.sport===sport).map(e=>({e,keys:e.teams.map(t=>teamIdentityKey(sport,t.code))}));
  for(const row of doc.rows){if(matched.has(row.offerId))continue;const o=row.identity;if(!o){c.missNoIdentity++;continue;}
   const t=teamIdentityKey(sport,o.team),v=teamIdentityKey(sport,o.opponent),pair=evs.filter(x=>x.keys.includes(t)&&x.keys.includes(v));
   const h=Math.round((dt(o.startAt)-dt(doc.at))/3600000);c.startHoursAhead[h]=(c.startHoursAhead[h]??0)+1;
   if(!pair.length){c.pairAbsent++;const k=etDay(o.startAt)+(t&&v?"|teams_known":"|team_unknown");(c.pairAbsentByDay??={})[k]=(c.pairAbsentByDay[k]??0)+1;continue;}
   // Roster-field conflicts: which field disagrees (counts and position code pairs only; no names or numbers).
   const st=M.prepareIdentities({identityEvents:ident.events.filter(e=>e.sport===sport),offers:[o]},doc.at)[0];
   if(st?.status==="identity_roster_fields_conflict"){c.rosterFieldConflicts??={jerseyOnly:0,positionOnly:0,both:0,positionPairs:{},jerseyPresence:{}};
    const ev=pair[0].e,own=ev.teams.find(x=>teamIdentityKey(sport,x.code)===t),nm=M.identityKey(sport,o.player);
    for(const p of ev.roster.filter(p=>p.team===own?.code&&M.identityKey(sport,p.name)===nm)){
     const jOk=o.jersey==null||M.jersey(o.jersey)!==null&&(p.jersey==null||M.jersey(o.jersey)===M.jersey(p.jersey)),pOk=o.position==null||(M.position(sport,o.position)!==""&&(!p.position||M.matchingPosition(sport,o.position,p.position)));
     const k=!jOk&&!pOk?"both":!jOk?"jerseyOnly":!pOk?"positionOnly":null;if(k)c.rosterFieldConflicts[k]++;
     // Which side lacks a usable jersey (the matcher tolerates adjacent position labels only with the same exact jersey).
     const jp="offer:"+(M.jersey(o.jersey)!==null?"yes":"no")+"|roster:"+(M.jersey(p.jersey)!==null?"yes":"no")+(M.jersey(o.jersey)!==null&&M.jersey(o.jersey)===M.jersey(p.jersey)?"|same":"");
     if(k)c.rosterFieldConflicts.jerseyPresence[jp]=(c.rosterFieldConflicts.jerseyPresence[jp]??0)+1;
     if(!pOk){const pp=M.position(sport,o.position)+"->"+M.position(sport,p.position);c.rosterFieldConflicts.positionPairs[pp]=(c.rosterFieldConflicts.positionPairs[pp]??0)+1;}}}
   if(st?.status==="identity_roster_fields_conflict")continue;
   const d=Math.min(...pair.map(x=>Math.abs(dt(x.e.startAt)-dt(o.startAt))/60000));if(d===0){c.samePairExactStart++;continue;}
   const b=d<=15?"<=15min":d<=120?"<=2h":">2h";c.samePairStartDiff[b]=(c.samePairStartDiff[b]??0)+1;}
  out.sports[sport]=c;
 }
 return out;
}
// Retrospective jersey replay (counts only, no archive writes): the archived board's unmatched NBA/NHL rows are
// re-resolved against the same as-of identity events, once as archived and once with each roster row's listed jersey
// taken from the current public roster (ESPN for NBA, NHL web API for NHL) when exactly one current row has the same team
// and identity name. Current rosters post-date the capture, so this is a check of the repair, never a backdated input.
async function jerseyReplay(a,{date,slot,client=fetch,pause=ms=>new Promise(r=>setTimeout(r,ms))}){
 const P=require("./pickfinder-public-identity.cjs"),ident=await require("./current-independent-identity.cjs").asOfIdentity(a,new Date(dt(date+"T"+(slot==="09"?"17":"14")+":05:00Z")).toISOString());
 const out={kind:"public_identity_jersey_replay_v1",date,slot,retrospective:true,requests:0,failures:{},namesPrinted:0,paidRequests:0,sports:{}};
 const get=async url=>{if(out.requests)await pause(500);out.requests++;try{return (await P.request(url,{},client)).data;}catch(e){const k=/^http_\d+$/.test(e?.message)?e.message:"request_failed";out.failures[k]=(out.failures[k]??0)+1;return null;}};
 const nhlYear=new Date(dt(date)).getUTCFullYear()-(new Date(dt(date)).getUTCMonth()<7?1:0);
 let espnTeams=null;
 for(const sport of ["NBA","NHL"]){
  const rec=await a.read(["morning",date,slot,"underdog-native","scheduled",sport+"-receipt.json"].join("/"),{missingOk:true});if(!rec){out.sports[sport]={status:"no_receipt"};continue;}
  const r=JSON.parse(rec.toString()),raw=await a.read(["morning",date,slot,"underdog-native","scheduled",sport+"-"+r.archiveDigest+".json"].join("/"),{missingOk:true});if(!raw){out.sports[sport]={status:"board_not_found"};continue;}
  const doc=JSON.parse(raw.toString()),matched=new Set((doc.identityResearch??[]).map(x=>x.offerId)),events=ident.events.filter(e=>e.sport===sport);
  const offers=doc.rows.filter(row=>!matched.has(row.offerId)&&row.identity).map(row=>row.identity);
  const before=M.prepareIdentities({identityEvents:events,offers},doc.at);
  const conflicted=offers.filter((o,i)=>before[i]?.status==="identity_roster_fields_conflict");
  const c={unmatchedRows:offers.length,rosterFieldConflictsBefore:conflicted.length,teamRosters:0,rosterRowsWithJersey:0,rosterRowsAmbiguous:0,transitions:{}};
  if(conflicted.length){
   const teams=new Set();for(const e of events)for(const t of e.teams)teams.add(teamIdentityKey(sport,t.code));
   const current=new Map();// team key -> Map(identity name -> [jersey])
   if(sport==="NBA"&&!espnTeams){const d=await get("https://site.api.espn.com/apis/site/v2/sports/basketball/nba/teams");espnTeams=(d?.sports?.[0]?.leagues?.[0]?.teams??[]).map(x=>x.team).filter(x=>x?.id&&x?.abbreviation);}
   for(const key of teams){if(!key)continue;let rows=null;
    if(sport==="NBA"){const t=espnTeams?.find(x=>teamIdentityKey("NBA",x.abbreviation)===key);if(!t)continue;const d=await get("https://site.api.espn.com/apis/site/v2/sports/basketball/nba/teams/"+t.id+"/roster");try{rows=d&&P.espnRoster(d,{id:String(t.id),abbr:t.abbreviation});}catch{rows=null;}}
    else{const ev=events.flatMap(e=>e.teams).find(t=>teamIdentityKey("NHL",t.code)===key);if(!ev)continue;const d=await get("https://api-web.nhle.com/v1/roster/"+ev.code+"/"+nhlYear+(nhlYear+1));try{rows=d&&P.nhlRoster(d,{id:ev.code,abbr:ev.code});}catch{rows=null;}}
    if(!rows)continue;c.teamRosters++;const m=new Map();for(const x of rows){const n=M.identityKey(sport,x.name);(m.get(n)??m.set(n,[]).get(n)).push(x.jersey);}current.set(key,m);}
   const enriched=events.map(e=>({...e,roster:e.roster.map(p=>{const js=current.get(teamIdentityKey(sport,p.team))?.get(M.identityKey(sport,p.name));
    if(!js)return p;if(js.length!==1){c.rosterRowsAmbiguous++;return p;}if(js[0]==null)return p;c.rosterRowsWithJersey++;return {...p,jersey:js[0]};})}));
   const after=M.prepareIdentities({identityEvents:enriched,offers:conflicted},doc.at);
   for(const x of after){const k="conflict->"+(x?.offer?.playerId?"matched":x?.status??"unknown");c.transitions[k]=(c.transitions[k]??0)+1;}
  }
  out.sports[sport]=c;
 }
 return out;
}
// Per-lane breakdown (counts only, read-only archive, no provider requests) for handoff cg-20261222-native-identity-lane-counts.
// Every offer of one archived board is resolved with the shared matcher; each unmatched offer gets exactly one reason, so
// matched + reasons = offers. A near name or a listing on another team is reported, never used as a match.
const SUFFIX=/(jr|sr|ii|iii|iv|v)$/;
const words=x=>String(x??"").normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
const withoutSuffix=x=>{const w=words(x);if(w.length>2&&SUFFIX.test(w.at(-1))&&w.at(-1).length<=3)w.pop();return w.join("");};
const initialAndSurname=x=>{const w=words(x);if(w.length>2&&SUFFIX.test(w.at(-1))&&w.at(-1).length<=3)w.pop();return w.length>1?w[0][0]+"|"+w.at(-1):null;};
function missReason(sport,o,status,events){
 if(status==="identity_event_not_matched"){
  const t=teamIdentityKey(sport,o.team),v=teamIdentityKey(sport,o.opponent);if(!t||!v)return "event: team code unknown";
  const pair=events.filter(e=>{const k=e.teams.map(x=>teamIdentityKey(sport,x.code));return k.includes(t)&&k.includes(v);});
  if(!pair.length)return "event: no identity event for the team pair";
  return pair.some(e=>dt(e.startAt)===dt(o.startAt))?"event: same pair and start, identity older than 36 h or newer than the board":"event: same pair, different start";
 }
 const own=M.teamIdentityKey(sport,o.team),rows=events.flatMap(e=>e.roster.map(p=>({p,team:M.teamIdentityKey(sport,p.team)}))),name=M.identityKey(sport,o.player);
 if(status==="identity_player_not_matched"){
  const mine=rows.filter(x=>x.team===own),others=rows.filter(x=>x.team!==own);
  if(!mine.length)return "player: team roster empty";
  if(others.some(x=>M.identityKey(sport,x.p.name)===name))return "player: listed on another team";
  if(mine.some(x=>withoutSuffix(x.p.name)===withoutSuffix(o.player)))return "player: same name apart from a suffix";
  const k=initialAndSurname(o.player);if(k&&mine.some(x=>initialAndSurname(x.p.name)===k))return "player: same initial and surname on the team";
  return "player: not listed on any roster";
 }
 if(status==="identity_roster_fields_conflict"){
  const c=rows.filter(x=>x.team===own&&M.identityKey(sport,x.p.name)===name).map(x=>x.p);
  const jersey=c.some(p=>o.jersey==null||p.jersey==null||M.jersey(o.jersey)===M.jersey(p.jersey)),position=c.some(p=>o.position==null||!p.position||M.matchingPosition(sport,o.position,p.position));
  return !jersey&&!position?"fields: jersey and position differ":!jersey?"fields: jersey differs":!position?"fields: position differs":"fields: no single row fits both";
 }
 return "other: "+(status??"unmatched");
}
const {horizon}=require("./current-independent-identity.cjs");
const pairKey=(sport,o)=>[teamIdentityKey(sport,o.team),teamIdentityKey(sport,o.opponent)].sort().join("|");
function laneCounts(sport,offers,events,at){
 const own=events.filter(e=>e.sport===sport),usable=offers.filter(Boolean),res=usable.length?M.prepareIdentities({identityEvents:own,offers:usable},at):[];
 const matchedPairs=new Set(usable.filter((_,i)=>res[i].evidence).map(o=>pairKey(sport,o)));
 const out={offers:offers.length,withoutIdentityFields:offers.length-usable.length,matched:0,unmatched:0,reasons:{}};
 res.forEach((x,i)=>{if(x.evidence){out.matched++;return;}out.unmatched++;const o=usable[i],k=missReason(sport,o,x.status,own),r=out.reasons[k]??={offers:0,players:new Set(),teams:new Set(),games:new Set(),positions:{}};
  r.offers++;r.players.add(M.teamIdentityKey(sport,o.team)+"|"+M.identityKey(sport,o.player));r.teams.add(M.teamIdentityKey(sport,o.team));r.games.add([M.teamIdentityKey(sport,o.team),M.teamIdentityKey(sport,o.opponent)].sort()+"|"+o.startAt);
  if(k.startsWith("fields: ")&&k.includes("position")){const p=own.flatMap(e=>e.roster).find(p=>M.teamIdentityKey(sport,p.team)===M.teamIdentityKey(sport,o.team)&&M.identityKey(sport,p.name)===M.identityKey(sport,o.player)),q=M.position(sport,o.position)+"->"+M.position(sport,p?.position);r.positions[q]=(r.positions[q]??0)+1;}
  else if(k.startsWith("player: ")){const q=M.position(sport,o.position)||"none";r.positions[q]=(r.positions[q]??0)+1;}
  else if(k.startsWith("event: ")){
   // Why the game is missing: how far ahead it starts (the identity packet keeps NBA/NHL 48 h and NFL 168 h ahead), and
   // for a known pair the signed gap in minutes, board start minus the nearest identity start.
   const ahead=(dt(o.startAt)-dt(at))/3600000<=horizon(sport)?"inside identity horizon":"beyond identity horizon",add=(f,key)=>{(r[f]??={})[key]=(r[f][key]??0)+1;};
   add("startsAhead",ahead);
   const t=teamIdentityKey(sport,o.team),v=teamIdentityKey(sport,o.opponent),gaps=own.filter(e=>{const q=e.teams.map(x=>teamIdentityKey(sport,x.code));return t&&v&&q.includes(t)&&q.includes(v);}).map(e=>(dt(o.startAt)-dt(e.startAt))/60000).sort((x,y)=>Math.abs(x)-Math.abs(y));
   if(gaps.length){add("startGapMinutes",String(gaps[0]));if(o.boardMarket)add("markets",o.boardMarket);
    // Does the same board also list this team pair at the identity start, i.e. two start times for one game?
    add("sameGameAlsoMatched",matchedPairs.has(pairKey(sport,o))?"yes":"no");}}});
 for(const r of Object.values(out.reasons)){r.players=r.players.size;r.teams=r.teams.size;r.games=r.games.size;}
 return out;
}
const PARTNER_COLUMNS=require("../src/partner-prizepicks-board.cjs").COLUMNS;
// Every pregame single-player row, whatever its market: identity does not depend on whether a market is mapped.
function partnerOffers(sport,rows,at){
 const skipped={combo:0,notPregame:0},offers=[];
 for(const tuple of rows){const r=Object.fromEntries(PARTNER_COLUMNS.map((k,i)=>[k,tuple[i]]));
  if(r.combo!==false){skipped.combo++;continue;}
  if(r.status!=="pre_game"||!(dt(r.eventStartsAt)>dt(at))){skipped.notPregame++;continue;}
  offers.push(r.player&&r.team&&r.opponent?{sport,player:r.player,team:r.team,opponent:r.opponent,position:r.position??undefined,startAt:new Date(dt(r.eventStartsAt)).toISOString(),observedAt:at,...(typeof r.market==="string"?{boardMarket:r.market}:{})}:null);}
 return {offers,skipped};
}
async function lanes(a,{date,slot}){
 const identity=new Map(),as=async at=>{if(!identity.has(at))identity.set(at,(await require("./current-independent-identity.cjs").asOfIdentity(a,at)).events);return identity.get(at);};
 const root=["morning",date,slot].join("/"),sha=b=>require("node:crypto").createHash("sha256").update(b).digest("hex"),out={kind:"public_identity_lane_breakdown_v1",date,slot,identityClock:"board observation time",namesPrinted:0,paidRequests:0,sports:{}};
 for(const sport of ["NBA","NHL","NFL"]){
  const s=out.sports[sport]={};
  const rec=await a.read(root+"/underdog-native/scheduled/"+sport+"-receipt.json",{missingOk:true});
  if(!rec)s.underdogNative={status:"no_receipt"};
  else{const raw=await a.read(root+"/underdog-native/scheduled/"+sport+"-"+JSON.parse(rec.toString()).archiveDigest+".json",{missingOk:true});
   if(!raw)s.underdogNative={status:"board_not_found"};
   else{const d=JSON.parse(raw.toString());s.underdogNative={observedAt:d.at,...laneCounts(sport,d.rows.map(r=>r.identity??null),await as(d.at),d.at)};}}
  const pr=await a.read(root+"/partner-prizepicks/"+sport+"-scheduled-receipt.json",{missingOk:true}),pb=pr&&await a.read(root+"/partner-prizepicks/"+sport+".json",{missingOk:true});
  if(!pb)s.prizePicksPartner={status:pr?"board_not_found":"no_receipt"};
  else if(sha(pb)!==JSON.parse(pr.toString()).sha256)s.prizePicksPartner={status:"board_digest_mismatch"};
  else{const d=JSON.parse(pb.toString());if(JSON.stringify(d.columns)!==JSON.stringify(PARTNER_COLUMNS))s.prizePicksPartner={status:"columns_changed"};
   else{const {offers,skipped}=partnerOffers(sport,d.rows,d.observedAt);s.prizePicksPartner={observedAt:d.observedAt,boardRows:d.rows.length,skipped,...laneCounts(sport,offers,await as(d.observedAt),d.observedAt)};}}
 }
 // The Odds API rows carry no team, jersey or position, so that lane is matched by event and exact name only.
 const run=await a.read(root+"/odds-dfs-scheduled/run-receipt.json",{missingOk:true});
 if(!run)out.oddsApi={status:"no_receipt"};
 else{const {matchEvent}=require("./odds-dfs-model-input.cjs"),{lookup}=require("./nba-player-alias-registry.cjs"),by={};
  for(const e of JSON.parse(run.toString()).events??[]){if(!e.archiveReadbackVerified)continue;
   const c=by[e.sport]??={events:0,eventsMatched:0,offers:0,matched:0,reasons:{}},add=(k,name)=>{const r=c.reasons[k]??={offers:0,players:new Set()};r.offers++;r.players.add(e.eventId+"|"+name);};
   const b=await a.read([root,"odds-dfs-scheduled",e.sport,e.eventId+".json"].join("/"),{missingOk:true});c.events++;
   if(!b||sha(b)!==e.sha256){c.eventsUnverified=(c.eventsUnverified??0)+1;continue;}
   const d=JSON.parse(b.toString()),ev=matchEvent(d,e.sport,await as(d.observedAt));if(ev)c.eventsMatched++;
   for(const r of d.rows){c.offers++;const n=M.identityKey(e.sport,r.player);
    if(!ev){add("event: not matched",n);continue;}
    const hit=e.sport==="NBA"?lookup(e.sport,r.player,d.observedAt,{laterPath:false}):null;
    const ids=new Set(ev.roster.filter(p=>M.identityKey(e.sport,p.name)===n||hit&&String(p.playerId)===hit.playerId).map(p=>p.playerId+"|"+p.team));
    if(ids.size===1)c.matched++;else if(ids.size)add("player: more than one roster row",n);
    else add(ev.roster.some(p=>withoutSuffix(p.name)===withoutSuffix(r.player))?"player: same name apart from a suffix":ev.roster.some(p=>initialAndSurname(p.name)!==null&&initialAndSurname(p.name)===initialAndSurname(r.player))?"player: same initial and surname":"player: not listed on either roster",n);}}
  for(const c of Object.values(by))for(const r of Object.values(c.reasons))r.players=r.players.size;
  out.oddsApi=by;}
 return out;
}
// Read-only probe of the official NBA preview fallback for today and the next two Eastern dates (no archive writes).
async function previewProbe({client=fetch,now=new Date().toISOString()}={}){
 const P=require("./nba-official-preview-schedule.cjs"),et=t=>new Intl.DateTimeFormat("sv-SE",{timeZone:"America/New_York",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date(t));
 const out={kind:"public_nba_preview_probe_v1",at:now,days:{}};
 for(let k=0;k<3;k++){const day=et(dt(now)+k*86400000);
  try{const r=await P.collect(day,now,client);out.days[day]={games:r.games.length,excluded:r.excluded??null};}
  catch(e){out.days[day]={error:/^[a-z ]+$/i.test(e?.message??"")?e.message:"unclassified"};
   // Page shape for a failed date (counts and short link labels only): game links by season-type prefix, and the
   // label text of /game/ anchors, so a markup change can be told apart from an empty slate.
   try{const r=await client("https://www.nba.com/games?date="+day,{redirect:"error",signal:AbortSignal.timeout(15000),headers:{Accept:"text/html","User-Agent":"NBA schedule research/1.0"}});
    const html=r.ok?await r.text():"",labels={},types={};
    for(const m of html.matchAll(/\/game\/[a-z]{3}-vs-[a-z]{3}-(00\d)\d{7}/gi))types[m[1]]=(types[m[1]]??0)+1;
    for(const m of html.matchAll(/<a\b[^>]*\bhref=["'](?:https:\/\/www\.nba\.com)?\/game\/[^"']+["'][^>]*>([\s\S]*?)<\/a>/gi)){
     const t=m[1].replace(/<[^>]*>/g," ").replace(/\s+/g," ").trim();const k=t.length<=24&&/^[A-Za-z &]*$/.test(t)?t||"(empty)":"(other)";
     if(labels[k]!==undefined||Object.keys(labels).length<20)labels[k]=(labels[k]??0)+1;}
    out.days[day].page={status:r.status,bytes:html.length,gameLinksByType:types,anchorLabels:labels};}catch{out.days[day].page={status:"fetch_failed"};}}}
 return out;
}
if(require.main===module&&process.argv[2]==="nba-preview")previewProbe().then(r=>console.log(JSON.stringify(r))).catch(()=>{process.exitCode=1;});
else if(require.main===module&&process.argv[2]==="jersey-replay")(async()=>{const [,date,slot]=process.argv.slice(2);if(!/^\d{4}-\d{2}-\d{2}$/.test(date??"")||!["06","09"].includes(slot))throw Error("invalid_args");
 console.log(JSON.stringify(await jerseyReplay(archiveFrom(process.env),{date,slot})));})().catch(e=>{console.error(JSON.stringify({status:"jersey_replay_failed",reason:/^[a-z_]+$/.test(e?.message)?e.message:"unclassified"}));process.exitCode=1;});
else if(require.main===module&&process.argv[2]==="lanes")(async()=>{const [,date,slot]=process.argv.slice(2);if(!/^\d{4}-\d{2}-\d{2}$/.test(date??"")||!["06","09"].includes(slot))throw Error("invalid_args");
 console.log(JSON.stringify(await lanes(archiveFrom(process.env),{date,slot})));})().catch(e=>{console.error(JSON.stringify({status:"identity_lanes_failed",reason:/^[a-z_]+$/.test(e?.message)?e.message:"unclassified"}));process.exitCode=1;});
else if(require.main===module)(async()=>{const [date,slot]=process.argv.slice(2);if(!/^\d{4}-\d{2}-\d{2}$/.test(date??"")||!["06","09"].includes(slot))throw Error("invalid_args");
 console.log(JSON.stringify(await run(archiveFrom(process.env),{date,slot})));})().catch(e=>{console.error(JSON.stringify({status:"diagnosis_failed",reason:/^[a-z_]+$/.test(e?.message)?e.message:"unclassified"}));process.exitCode=1;});
module.exports={run,previewProbe,jerseyReplay,laneCounts,missReason,partnerOffers,lanes};
