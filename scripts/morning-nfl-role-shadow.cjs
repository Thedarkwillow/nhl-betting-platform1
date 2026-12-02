"use strict";
const fs=require("node:fs"),path=require("node:path"),{createHash}=require("node:crypto");
const {state,update,candidate}=require("../src/nfl-position-opportunity-matchup.cjs");
const {scaleMass}=require("../src/morning-prop-market-history.cjs");
const {SPEC}=require("../src/nfl-dedicated-core-market-lab.cjs");
const sha=x=>createHash("sha256").update(x).digest("hex");
const dt=Date.parse,key=(...x)=>JSON.stringify(x),mean=a=>a.reduce((s,r)=>s+r,0)/a.length;
const canonical=t=>({LA:"LAR",JAC:"JAX",WSH:"WAS",AZ:"ARI"}[t]??t);
const roles=new Set(["QB","RB","FB","WR","TE"]),markets=Object.keys(SPEC).filter(m=>m!=="completion_pct");
const date=x=>typeof x==="string"&&Number.isFinite(dt(x));
function makeRoleShadow(root,at,events,diagnostics=null){
 const miss=k=>{if(diagnostics)diagnostics[k]=(diagnostics[k]??0)+1;return null;};
 let pbytes=fs.readFileSync(path.join(root,"research/independent-native/nfl-weekly-positions-2026.json"));
 const folder=path.join(root,"research/independent-native/nfl-weekly-position-history"),season=Number(at.slice(0,4))-(Number(at.slice(5,7))<=2?1:0);
 const options=[pbytes];
 if(fs.existsSync(folder))for(const f of fs.readdirSync(folder)){if(!/^[a-f0-9]{64}\.json$/.test(f))continue;const b=fs.readFileSync(path.join(folder,f));if(sha(b)!==f.slice(0,64))throw Error("nfl_position_digest");const x=JSON.parse(b);if(x.kind==="independent_nfl_weekly_positions_v1"&&[season-3,season-2,season-1,season].includes(x.season)&&x.sourceUrl==="https://github.com/nflverse/nflverse-data"&&x.licenseUrl==="https://creativecommons.org/licenses/by/4.0/"&&/^[a-f0-9]{64}$/.test(x.sourceDigest)&&dt(x.observedAt)<=dt(at)&&x.observedAt===x.upstreamPublishedAt)options.push(b);}
 const candidates=options.map(b=>({b,p:JSON.parse(b)})).filter(x=>x.p.season===season&&date(x.p.upstreamPublishedAt)&&dt(x.p.upstreamPublishedAt)<=dt(at)).sort((a,b)=>dt(b.p.upstreamPublishedAt)-dt(a.p.upstreamPublishedAt));
 if(!candidates.length)return ()=>miss("position_archive_missing");
 pbytes=candidates[0].b;const p=candidates[0].p;
 if(p.kind!=="independent_nfl_weekly_positions_v1"||p.season!==season||!date(at)||!date(p.upstreamPublishedAt)||
    dt(p.upstreamPublishedAt)>dt(at)||!/^[a-f0-9]{64}$/.test(p.nativeDigest)||!Array.isArray(p.groups))return ()=>null;
 const bytes=fs.readFileSync(path.join(root,"research/pickfinder-public-nfl-v1/season",p.nativeDigest+".json"));
 if(sha(bytes)!==p.nativeDigest)throw Error("nfl_role_archive_digest_mismatch");
 const d=JSON.parse(bytes);
 if(d.kind!=="nflverse_public_native_history_v1"||d.season!==p.season||!date(d.observedAt)||(dt(d.observedAt)>dt(at)||dt(at)-dt(d.observedAt)>8*86400000))return ()=>null;
 const games=new Map(), positions=new Map(),stats=new Map(),pre=new Map();
 const sources=[{p,d,bytes:pbytes}];
 for(let y=season-3;y<season;y++){
  const earlier=options.map(b=>({b,p:JSON.parse(b)})).filter(x=>x.p.season===y&&date(x.p.upstreamPublishedAt)&&dt(x.p.upstreamPublishedAt)<=dt(at)).sort((a,b)=>dt(b.p.upstreamPublishedAt)-dt(a.p.upstreamPublishedAt))[0];
  if(!earlier)continue;
  const q=earlier.p,raw=fs.readFileSync(path.join(root,"research/pickfinder-public-nfl-v1/season",q.nativeDigest+".json"));
  if(sha(raw)!==q.nativeDigest)throw Error("nfl_role_archive_digest_mismatch");
  const h=JSON.parse(raw);if(h.kind!=="nflverse_public_native_history_v1"||h.season!==y||!date(h.observedAt)||dt(h.observedAt)>dt(at)||h.completeHistoricalSeason!==true)continue;
  sources.push({p:q,d:h,bytes:earlier.b});
 }
 for(const source of sources){const {p,d}=source;
 for(const g of d.games){if(games.has(g.gameId))throw Error("nfl_role_duplicate_game");games.set(g.gameId,{...g,home:canonical(g.home),away:canonical(g.away)});}
 for(const [id,team,role,weeks] of p.groups)if(roles.has(role)&&Array.isArray(weeks))for(const w of weeks){
  const k=key(d.season,id,canonical(team),w);positions.set(k,positions.has(k)&&positions.get(k)!==role?null:role);
 }
 for(const r of d.playerRows){
  const k=key(r.playerId,r.gameId);stats.set(k,stats.has(k)?null:r);
 }
 for(const r of stats.values()){
  if(!r||!r.gameId.startsWith(String(d.season)+"_"))continue;
  const g=games.get(r.gameId),team=canonical(r.team),opponent=canonical(r.opponent),position=positions.get(key(d.season,r.playerId,team,r.week));
  if(!g||g.completedScoreObserved!==true||g.week!==r.week||g.startAt!==r.gameStartAt||!(dt(g.startAt)<dt(d.observedAt))||
   !roles.has(position)||team===opponent||![[g.home,g.away],[g.away,g.home]].some(([t,o])=>t===team&&o===opponent))continue;
  const weekKey=d.season*100+g.week,batch=pre.get(weekKey)??[];
  for(const market of markets){
   const s=SPEC[market],value=r.stats?.[market==="interceptions_thrown"?"passing_interceptions":s.target],opp=s.roleExposure??s.exposure;
   const opportunity=r.stats?.[opp],rateExposure=r.stats?.[market==="receiving_touchdowns"?"targets":s.exposure];
   if(s.role&&s.role!==position)continue;
   if(!Number.isSafeInteger(value)||!Number.isSafeInteger(opportunity)||opportunity<=0||
      !Number.isSafeInteger(rateExposure)||rateExposure<0||rateExposure===0&&value!==0)continue;
   batch.push({market,value,opportunity,rateExposure,rawStat:value,position,season:d.season,gameId:g.gameId,
    startAt:g.startAt,playerId:r.playerId,team,opponent});
  }
  pre.set(weekKey,batch);
 }
 }
 const cache=new Map();
 return original=>{
  const o={...original,team:canonical(original.team),opponent:canonical(original.opponent)};
  if(o.sport!=="NFL"||!markets.includes(o.market)||o.period!=="full_game"||!Number.isFinite(o.line))return miss("unsupported_market_or_period");
  const g=games.get(o.eventId);
  if(!g||g.completedScoreObserved!==false||!(dt(g.startAt)>dt(at))||dt(g.startAt)!==dt(o.startAt)||
   ![[g.home,g.away],[g.away,g.home]].some(([t,u])=>t===o.team&&u===o.opponent))return miss("native_game_scope");
  const rosters=events.filter(e=>e.sport==="NFL"&&e.eventId===o.eventId&&dt(e.startAt)===dt(g.startAt)&&dt(e.observedAt)<=dt(at));
  const roster=rosters.length===1?rosters[0].roster.filter(r=>r.playerId===o.playerId&&canonical(r.team)===o.team):[];
  if(roster.length!==1)return miss("current_roster_identity");
  if(!roles.has(roster[0].position))return miss("current_position_missing");
  if(!cache.has(g.week)){
   const c=state(),rows=[...pre].filter(([w])=>w<season*100+g.week).flatMap(([,a])=>a)
    .sort((a,b)=>dt(a.startAt)-dt(b.startAt)||a.gameId.localeCompare(b.gameId));
   update(c,rows);cache.set(g.week,{c,rows});
  }
  const {c,rows}=cache.get(g.week);
  const m=candidate(c,{...o,historicalPlayerId:o.playerId,season:d.season});
  if(!m)return miss("insufficient_compatible_player_or_defense_samples");
  if(m.position!==roster[0].position)return miss("current_historical_position_disagreement");
  const own=rows.filter(x=>x.playerId===o.playerId&&x.team===o.team&&x.market===o.market&&x.position===m.position).slice(-20).reverse();
  if(own.length<8)return miss("insufficient_exact_role_appearances");
  const f=1+.65*(m.defenseFactor-1)+.35*(m.offenseFactor-1);
  const counts={higher:1,lower:1,tie:Number.isInteger(o.line)?.25:0};
  for(const [i,r] of own.entries()){
   const value=Math.round(r.value*f);
   counts[value>o.line?"higher":value<o.line?"lower":"tie"]+=2**(-i/8);
  }
  const n=counts.higher+counts.lower+counts.tie;
  return {revision:"nfl_verified_position_workload_shadow_v1",researchOnly:true,approved:false,position:m.position,
   knownThrough:at,gameSnapshotSha256:p.nativeDigest,weeklyPositionsSha256:sha(pbytes),historicalPositionPackets:sources.map(x=>({season:x.d.season,nativeDigest:x.p.nativeDigest,positionDigest:sha(x.bytes)})),
   opponentAllowances:m.defense,teamOffense:m.offense,reference:m.reference,referenceUnits:m.referenceUnits,
   defenseFactor:m.defenseFactor,offenseFactor:m.offenseFactor,priorAppearances:own.length,
   opportunityField:SPEC[o.market].roleExposure??SPEC[o.market].exposure,
   allowanceDenominator:m.referenceUnits==="perAppearance"?"qualified_appearance":o.market==="receiving_touchdowns"?"targets":SPEC[o.market].exposure,
   averageRecentOpportunities:mean(own.slice(0,5).map(r=>r.opportunity)),headToHeadAppearances:own.filter(r=>r.opponent===o.opponent).length,
   probability:["rushing_yards","receiving_yards"].includes(o.market)?Object.fromEntries(Object.entries(counts).map(([k,v])=>[k,v/n])):scaleMass(own,o.line,f)};
 };
}
module.exports={makeRoleShadow};
