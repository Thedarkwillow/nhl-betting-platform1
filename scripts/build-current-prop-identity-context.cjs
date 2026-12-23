"use strict";
// Project only identity/appearance facts from existing independently sourced
// committed archives. Never reads operator boards or retired collector data.
const fs=require("node:fs"),path=require("node:path"),{createHash}=require("node:crypto");
const {ROOT,readDocs}=require("./build-current-prop-nfl-rush-context.cjs");
const hash=x=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x);
const stamp=Date.parse, iso=x=>new Date(stamp(x)).toISOString();
const key=(...x)=>JSON.stringify(x);
const name=x=>String(x??"").normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase().replace(/[^\p{L}\p{N}]/gu,"");
const code=x=>/^[A-Z]{2,3}$/.test(x??"");
const norm=(s,x)=>(s==="NFL"?{JAC:"JAX",LA:"LAR",WSH:"WAS",AZ:"ARI"}:s==="NBA"?{NY:"NYK",GS:"GSW",NO:"NOP",SA:"SAS",UTAH:"UTA",BKN:"BKN"}:{})[x]??x;
const team=(s,t)=>({code:norm(s,t.abbr),aliases:[t.abbr,t.name].filter(Boolean),...(t.homeAway==="home"||t.homeAway==="away"?{homeAway:t.homeAway}:{})});
// Optional cache (a Map, as in readDocs) keyed by path, size and mtime holds the verified parsed document, or null
// for a digest mismatch, so repeated builds at several clocks in one process read and hash each file once.
// The clock and kind filters still run on every call, so results are identical with or without it.
// slim, when given, maps a verified document to the fields its caller reads before it is cached (memory bound).
function docs(root,rel,kind,clock,cache=null,slim=null){
 const dir=path.join(root,rel),out=[];
 for(const f of fs.readdirSync(dir)){
  if(!hash(f.slice(0,-5))||!f.endsWith(".json"))continue;
  const file=path.join(dir,f),st=cache?fs.statSync(file):null,ck=cache?[file,st.size,st.mtimeMs].join("|"):null;
  let d=cache?.get(ck);
  if(d===undefined){const bytes=fs.readFileSync(file);d=createHash("sha256").update(bytes).digest("hex")===f.slice(0,-5)?JSON.parse(bytes):null;if(cache&&d!==null&&slim&&d.kind===kind)d=slim(d);cache?.set(ck,d);}
  if(d===null)continue;
  const time=stamp(d.observedAt??d.capturedAt);
  if(d.kind===kind&&Number.isFinite(time)&&time<=clock)out.push({d,time});
 }
 return out.sort((a,b)=>b.time-a.time);
}
// Only the fields build() reads from a final-history document (its rows carry full box scores).
const finalFields=d=>({kind:d.kind,observedAt:d.observedAt,capturedAt:d.capturedAt,source:d.source,officialFinalClockVerified:d.officialFinalClockVerified,
 sourceResponseSha256:d.sourceResponseSha256,sourceUrl:d.sourceUrl,startAt:d.startAt,rows:Array.isArray(d.rows)?d.rows.map(p=>p&&typeof p==="object"?{appeared:p.appeared,
 identityVerified:p.identityVerified,officialGameFinalVerified:p.officialGameFinalVerified,playerId:p.playerId,player:p.player,team:p.team,gameId:p.gameId}:p):d.rows});
// build() asks readDocs for season 2026 only and then reads games, observedAt, season and five roster fields, so its
// private NFL cache keeps just those (playerRows is emptied but stays an array, so readDocs' accept() is unchanged).
// The first read of each file still uses the full verified document; the cache never leaves this call chain.
const nflFields=d=>d&&typeof d==="object"?d.season!==2026?{season:d.season}:{kind:d.kind,season:d.season,attribution:d.attribution,observedAt:d.observedAt,
 completeHistoricalSeason:d.completeHistoricalSeason,games:d.games,playerRows:Array.isArray(d.playerRows)?[]:d.playerRows,
 rosters:Array.isArray(d.rosters)?d.rosters.map(x=>x&&typeof x==="object"?{week:x.week,espnId:x.espnId,team:x.team,name:x.name,gsisId:x.gsisId}:x):d.rosters}:d;
const slimCache=(cache,f)=>cache&&{get:k=>cache.get(k),set:(k,d)=>cache.set(k,f(d))};
const official="research/pickfinder-public-identity-v1/";
const basketball="research/pickfinder-public-validation-v1/";
const sourceFacts={NHL:"nhl:official",NBA:"espn:nba",NFL:"espn:nfl"};
const espn="https://site.api.espn.com/apis/site/v2/sports/";
const starts=(g,at,sport)=>stamp(g.startAt)>at&&stamp(g.startAt)<=at+(sport==="NFL"?168:36)*3600000;
function build(root,clock,{sport:onlySport=null,cache=null}={}){
 if(onlySport!==null&&!Object.hasOwn(sourceFacts,onlySport))throw Error('identity_sport');
 const now=stamp(clock);
 if(!Number.isFinite(now))throw Error("Invalid identity source clock.");
 const facts=docs(root,official+"native-facts","independent_public_sport_identity_facts_v1",now,cache);
 const nfl=!onlySport||onlySport==="NFL"?readDocs(root,[2026],{allowMissing:true,notAfter:clock,cache:slimCache(cache,nflFields)}).find(x=>x.doc.season===2026)?.doc:null;
 const nbaSchedules=!onlySport||onlySport==="NBA"?docs(root,basketball+"nba-schedule","nba_official_schedule_v1",now,cache):[];
 const nbaFinals=!onlySport||onlySport==="NBA"?docs(root,basketball+"nba-final-history","nba_official_web_final_history_v1",now,cache,finalFields):[];
 const nbaId=new Map();
 for(const {d} of nbaFinals){
  if(d.source!=="nba.com official game box score"||d.officialFinalClockVerified!==true||
    !hash(d.sourceResponseSha256)||!String(d.sourceUrl).startsWith("https://www.nba.com/")||!(stamp(d.startAt)<stamp(d.capturedAt)))continue;
  for(const p of d.rows??[]){
   if(p.appeared!==true||p.identityVerified!==true||p.officialGameFinalVerified!==true||
     !Number.isSafeInteger(p.playerId)||!p.player||!code(p.team))continue;
   const k=key(name(p.player),p.team), m=nbaId.get(k)??new Map(), games=m.get(p.playerId)??new Map();
   games.set(p.gameId,stamp(d.capturedAt));m.set(p.playerId,games);nbaId.set(k,m);
  }
 }
 const events=[];
 for(const sport of Object.keys(sourceFacts).filter(s=>!onlySport||s===onlySport)){
  const ns=sourceFacts[sport], native=facts.find(x=>x.d.sport===sport.toLowerCase()&&x.d.source===ns&&now-x.time<=36*3600000);
  if(!native)continue;
  const {d,time}=native;
  const validProof=(p,prefix)=>hash(p?.digest)&&typeof p.url==="string"&&p.url.startsWith(prefix)&&
     stamp(p.observedAt)<=time&&time-stamp(p.observedAt)<=3600000;
  const host=sport==="NHL"?"https://api-web.nhle.com/v1/":espn+(sport==="NBA"?"basketball/nba/":"football/nfl/");
  if(!d.proofs.some(p=>validProof(p,host+(sport==="NHL"?"schedule/":"scoreboard?"))))continue;
  for(const g of d.events??[]){
   if(g.namespace!==ns||g.status!=="pre"||g.completed!==false||!starts(g,now,sport)||
     g.teams?.length!==2||!g.teams.every(t=>code(t.abbr))||g.teams[0].id===g.teams[1].id)continue;
   const clubs=g.teams.map(t=>team(sport,t));
   const pair=clubs.map(t=>t.code).sort().join("|");
   const at=stamp(g.startAt);
   let eventId=g.eventId, obs=time, nflGame=null;
   if(sport==="NFL"){
    const a=nfl?.games.filter(x=>x.espnEventId===g.eventId&&x.completedScoreObserved===false&&stamp(x.startAt)===at&&[x.home,x.away].sort().join("|")===pair);
    if(a?.length!==1)continue;
    nflGame=a[0];eventId=nflGame.gameId;obs=Math.max(obs,stamp(nfl.observedAt));
   }
   if(sport==="NBA"){
    const options=new Map();
    for(const {d:x,time:t} of nbaSchedules){
     if(!String(x.sourceUrl).startsWith("https://www.nba.com/")||!hash(x.sourceResponseSha256))continue;
     for(const y of x.games??[]){
      if(y.espnEventId!==g.eventId||y.status!==1||stamp(y.startAt)!==at||
        [y.home,y.away].sort().join("|")!==pair||!Number.isSafeInteger(y.gameId)||!hash(y.sourceResponseSha256))continue;
      if(!options.has(y.gameId))options.set(y.gameId,t);
     }
    }
    if(options.size!==1)continue;
    const [n,t]=options.entries().next().value;eventId=String(n);obs=Math.max(obs,t);
   }
   const roster=[];
   for(const p of d.roster??[]){
    const ix=g.teams.findIndex(t=>t.id===p.teamId&&t.abbr===p.team);
    if(ix<0||!p.playerId||!p.name||!d.proofs.some(q=>q.teamId===p.teamId&&
     validProof(q,host+(sport==="NHL"?"roster/"+p.teamId+"/":"teams/"+p.teamId+"/roster"))))continue;
    const t=clubs[ix].code;
    let playerId=String(p.playerId);
    if(sport==="NFL"){
     const aliases=nfl.rosters.filter(x=>x.week===nflGame.week&&x.espnId===playerId&&x.team===t&&name(x.name)===name(p.name)&&/^00-\d{7}$/.test(x.gsisId));
     if(new Set(aliases.map(x=>x.gsisId)).size!==1)continue;
     playerId=aliases[0].gsisId;
    }
    if(sport==="NBA"){
     const rows=nbaId.get(key(name(p.name),t));
     if(rows?.size!==1)continue;
     const [n,games]=rows.entries().next().value;
     if([...games.values()].filter(t=>t<=time).length<2)continue;
     playerId=String(n);
    }
    roster.push({playerId,team:t,name:p.name,position:p.position??null});
   }
   if(roster.length&&obs<at)events.push({sport,source:sport==="NHL"?"Official NHL schedule and roster archives":
     sport==="NFL"?"nflverse and independent schedule and roster archives":"NBA official schedule and final box scores with independent roster",
    eventId:String(eventId),startAt:iso(g.startAt),observedAt:new Date(obs).toISOString(),teams:clubs,roster});
  }
 }
 return {kind:"current_prop_identity_events_v1",generatedAt:clock,events,paidRequests:0,rawOperatorRowsPublished:0};
}
if(require.main===module){
 const result=build(ROOT,new Date().toISOString());
 fs.writeFileSync(process.argv[2],JSON.stringify(result)+"\n",{flag:"wx"});
 console.log(JSON.stringify(Object.fromEntries(Object.keys(sourceFacts).map(s=>[s,result.events.filter(e=>e.sport===s).length]))));
}
module.exports={build};
