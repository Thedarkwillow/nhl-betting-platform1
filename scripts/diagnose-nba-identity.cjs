"use strict";
// Read-only, counts-only diagnosis of the NBA schedule/identity path used by the morning identity context. Free public sources only;
// no board is downloaded and nothing is archived. Output contains HTTP statuses, counts and error classes, never rows.
const {links}=require("./nba-public-schedule-corroboration.cjs");
const {previewLinks,espnGames,collect}=require("./nba-official-preview-schedule.cjs");
const {archiveFrom}=require("./morning-board-identity-join.cjs");
const UA="NBA schedule research/1.0";
const et=t=>new Intl.DateTimeFormat("sv-SE",{timeZone:"America/New_York",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date(t));
async function probe(url,accept){const o={status:null,bytes:0,error:null,text:null};
 try{const r=await fetch(url,{redirect:"error",signal:AbortSignal.timeout(20000),headers:{Accept:accept,"User-Agent":UA}});o.status=r.status;const t=await r.text();o.bytes=t.length;o.text=t;}catch(e){o.error=/abort|timeout/i.test(e.message)?"timeout":"network";}
 return o;}
async function run(at=new Date().toISOString()){
 const date=et(at),out={kind:"nba_identity_diagnosis_v1",at,date,stages:{}};
 const cdn=await probe("https://cdn.nba.com/static/json/staticData/scheduleLeagueV2.json","application/json");
 out.stages.cdnSchedule={status:cdn.status,error:cdn.error};
 const page=await probe("https://www.nba.com/games?date="+date,"text/html");
 out.stages.nbaGamesPage={status:page.status,error:page.error,bytes:page.bytes};
 if(page.text){try{out.stages.nbaGamesPage.gameLinks=links(page.text).size;out.stages.nbaGamesPage.previewLinks=previewLinks(page.text).size;}catch(e){out.stages.nbaGamesPage.parseError=String(e.message).slice(0,60);}}
 const espn=await probe("https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard?dates="+date.replace(/-/g,"")+"&limit=100","application/json");
 out.stages.espnScoreboard={status:espn.status,error:espn.error};
 if(espn.text){try{const d=JSON.parse(espn.text);out.stages.espnScoreboard.events=d.events?.length??0;out.stages.espnScoreboard.upcomingEligible=espnGames(d,date,at).length;}catch(e){out.stages.espnScoreboard.parseError=String(e.message).slice(0,60);}}
 try{const c=await collect(date,at);out.stages.collect={ok:true,games:c.games.length};}catch(e){out.stages.collect={ok:false,error:String(e.message).slice(0,80)};}
 out.conclusion=out.stages.collect.ok?"official_preview_schedule_available":out.stages.cdnSchedule.status===403?"official_schedule_blocked_and_fallback_failed":"fallback_failed";
 return out;
}

// Archive mode (restricted storage read, counts only): why did archived Underdog rows lack or fail identity?
function shape(label){
 if(typeof label!=="string")return "no_label";
 const p=label.split(" @ ");if(p.length!==2){if(/ vs\.? /i.test(label))return "vs_separator";if(/ - /.test(label))return "dash_separator";return "no_at_separator";}
 const code=t=>/^[A-Z]{2,4}$/.test(t);
 return code(p[0])&&code(p[1])?"both_codes":code(p[0])||code(p[1])?"one_code":"names";
}
async function archived(archive,date,slot,sports){
 const out={kind:"underdog_archive_identity_diagnosis_v1",date,slot,sports:{}};
 for(const sport of sports){
  const base=["morning",date,slot,"underdog-native","scheduled"].join("/");
  const rec=await archive.read(base+"/"+sport+"-receipt.json",{missingOk:true});
  if(!rec){out.sports[sport]={status:"no_receipt"};continue;}
  const r=JSON.parse(rec),raw=await archive.read(base+"/"+sport+"-"+r.archiveDigest+".json",{missingOk:true});
  if(!raw){out.sports[sport]={status:"packet_not_found"};continue;}
  const d=JSON.parse(raw),rows=d.rows??[],shapes={},events=new Set(),pairs=new Set();let withIdentity=0;const resolved={};
  for(const x of rows){const sh=shape(x.native?.eventLabel);shapes[sh]=(shapes[sh]??0)+1;events.add(x.providerEventId);if(x.identity){withIdentity++;pairs.add(x.identity.team+"|"+x.identity.opponent);}}
  for(const x of d.identityResearch??[]){const k=x.status??x.result??"unknown";resolved[k]=(resolved[k]??0)+1;}
  let join;
  if(sport==="NBA")try{
   // Exact as-of join at the original capture clock (never a later identity); counts per team pair only.
   const at=d.at??r.at,{rosterJoin}=require("./morning-board-identity-join.cjs");
   const ctx=await require("./current-independent-identity.cjs").asOfIdentity(archive,at);
   const eligible=rows.filter(x=>x.identity),byPair={};
   for(const x of eligible){const k=[x.identity.team,x.identity.opponent].sort().join("|");(byPair[k]??=[]).push(x);}
   const total={},pairsOut={};
   for(const [k,g] of Object.entries(byPair)){const c=rosterJoin(sport,g,ctx.events,at).counts;pairsOut[k]=c;for(const [s2,v] of Object.entries(c))total[s2]=(total[s2]??0)+v;}
   join={asOf:at,identityEvents:ctx.events.filter(e=>e.sport===sport).length,counts:total,byPair:pairsOut};
  }catch{join={status:"as_of_join_unavailable"};}
  out.sports[sport]={rows:rows.length,distinctEvents:events.size,withIdentity,labelShapes:shapes,distinctTeamPairs:pairs.size,resolution:resolved,join,
   // public team-code pairs only (NBA): aggregate, no player rows
   pairs:sport==="NBA"?[...pairs].sort():undefined};
 }
 return out;
}
if(require.main===module&&process.argv[2]==="collect"){
 // Free-source discovery only (no Odds API board, no paid request); prints stage tallies and per-sport event counts.
 require("./odds-dfs-independent-identity.cjs").collect([],{discover:true}).then(r=>{const by={};for(const e of r.events){const b=by[e.sport]??={events:0,rosterRows:0};b.events++;b.rosterRows+=e.roster.length;}
  // Dry-run of the real refresh() against a throwaway in-memory archive: shows what survives the validity filter, writes nothing.
  const mem=new Map(),fake={read:async k=>mem.get(k)??null,putIfAbsent:async(k,b)=>mem.has(k)?false:(mem.set(k,b),true)};
  return require("./current-independent-identity.cjs").refresh(fake,{slot:"manual"}).then(f=>({status:f.status,bySport:f.bySport??Object.fromEntries(["NBA","NHL","NFL"].map(x=>[x,(f.events??[]).filter(e=>e.sport===x).length]))}),()=>({status:"refresh_failed"})).then(dry=>
  console.log(JSON.stringify({kind:"identity_collect_diagnosis_v1",dryRunRefresh:dry,requests:r.requests,failures:r.failures,failureKinds:r.failureKinds,byStage:r.byStage,bySport:by})));}).catch(()=>{console.error("collect diagnosis unavailable");process.exitCode=1;});
}else if(require.main===module&&process.argv[2]==="archive"){
 const date=process.argv[3],slot=process.argv[4];(async()=>{const a=archiveFrom(process.env);const r=await archived(a,date,slot,["NBA","CS2","VALORANT","DOTA2","LOL"]);
  try{const q=await require("./current-independent-identity.cjs").asOfIdentity(a,new Date().toISOString());const bySport={};for(const e of q.events){const b=bySport[e.sport]??={events:0,rosterRows:0,withTwoProofs:0};b.events++;b.rosterRows+=e.roster.length;if(Array.isArray(e.identityProofs)&&new Set(e.identityProofs).size>=2)b.withTwoProofs++;}r.currentIdentityNow={bySport,diagnostics:q.diagnostics};}catch(e){r.currentIdentityNow={error:String(e.message).slice(0,80)};}
  console.log(JSON.stringify(r));})().catch(()=>{console.error("archive diagnosis unavailable");process.exitCode=1;});
}else if(require.main===module)run().then(r=>console.log(JSON.stringify(r))).catch(()=>{console.error("diagnosis unavailable");process.exitCode=1;});
module.exports={run,shape,archived};
