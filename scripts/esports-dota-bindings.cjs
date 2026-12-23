"use strict";
// Binds partner Dota 2 offers to OpenDota professional identities and recent tournament map statistics.
// Binding rule (no fuzzy matching): the partner player's normalized name equals exactly one OpenDota pro player's
// normalized name AND the partner team equals that player's current team tag or team name. Anything else stays unbound
// with a reason. Statistics use only tournament maps (leagueid > 0) that started before the capture clock.
// Writes one immutable restricted R2 object per capture; logs counts only. Research estimates are not frozen forecasts.
// The same capture and player directory then go to scripts/esports-dota-partner-forecasts.cjs (no added provider request).
const {archiveFrom,immutable}=require("./morning-board-identity-join.cjs");
const OD="https://api.opendota.com/api";
const norm=s=>String(s??"").normalize("NFKD").replace(/[̀-ͯ]/g,"").toLowerCase().replace(/[^a-z0-9]/g,"");
const STATS={kills:"kills",deaths:"deaths",assists:"assists",lastHits:"last_hits"};
function indexPros(pros){
 const byName=new Map();
 for(const p of pros??[]){
  if(!Number.isSafeInteger(p?.account_id)||p.account_id<=0||!p.name)continue;
  const k=norm(p.name);if(!k)continue;(byName.get(k)??byName.set(k,[]).get(k)).push(p);
 }
 return byName;
}
// A partner team label maps to an OpenDota team id only when at least two distinct partner players under that label each
// exactly match one pro by name, all those pros share the same team id, and the label occurs in that team's name or tag.
function corroboratedTeamAliases(offers,byName){
 const byLabel=new Map();
 for(const o of offers){const c=byName.get(norm(o.player))??[];if(c.length!==1||!c[0].team_id)continue;
  const l=norm(o.team);if(!l)continue;const m=byLabel.get(l)??byLabel.set(l,new Map()).get(l);m.set(norm(o.player),c[0]);}
 const out=new Map();
 for(const [label,players] of byLabel){
  const teams=new Set([...players.values()].map(p=>p.team_id));
  if(players.size<2||teams.size!==1)continue;
  const p=[...players.values()][0],name=norm(p.team_name),tag=norm(p.team_tag);
  if(name.includes(label)||tag.includes(label)||label.includes(tag)&&tag.length>=2)out.set(label,{teamId:String(p.team_id),players:players.size});
 }
 return out;
}
function bind(offer,byName,aliases=new Map()){
 const c=byName.get(norm(offer.player))??[];
 if(!c.length)return {reason:"no_pro_player_with_exact_name"};
 const team=norm(offer.team);
 const t=c.filter(p=>team&&(norm(p.team_tag)===team||norm(p.team_name)===team));
 if(t.length===1)return {reason:"bound_exact_name_and_team",accountId:String(t[0].account_id),teamId:t[0].team_id?String(t[0].team_id):null};
 if(t.length>1)return {reason:"ambiguous_name_and_team"};
 const alias=aliases.get(team);
 if(alias&&c.length===1&&String(c[0].team_id)===alias.teamId)return {reason:"bound_exact_name_corroborated_team_alias",accountId:String(c[0].account_id),teamId:alias.teamId,aliasPlayers:alias.players};
 return {reason:c.length>1?"ambiguous_name_team_mismatch":"name_match_team_mismatch"};
}
// Per-map moments from tournament maps finished before the capture clock (newest first, at most 30). A map needs a real
// start, a positive duration and its own match id; an id returned twice counts once, and not at all if the rows differ.
function mapHistory(matches,capturedAt){
 const t=Date.parse(capturedAt);
 const tournament=m=>Number.isSafeInteger(m?.leagueid)?m.leagueid>0:(m?.lobby_type===1||m?.lobby_type===2);
 const pos=x=>Number.isSafeInteger(x)&&x>0,byId=new Map();
 for(const m of matches??[])if(pos(m?.match_id))byId.set(m.match_id,!byId.has(m.match_id)||JSON.stringify(byId.get(m.match_id))===JSON.stringify(m)?m:null);
 const rows=[...byId.values()].filter(m=>m&&tournament(m)&&pos(m.start_time)&&pos(m.duration)&&(m.start_time+m.duration)*1000<t
  &&Object.values(STATS).every(s=>Number.isSafeInteger(m[s])&&m[s]>=0)).sort((a,b)=>b.start_time-a.start_time).slice(0,30);
 const out={maps:rows.length,lastMapAt:rows[0]?new Date(rows[0].start_time*1000).toISOString():null};
 for(const [k,s] of Object.entries(STATS)){
  const v=rows.map(r=>r[s]),n=v.length;if(!n)continue;
  const mean=v.reduce((a,b)=>a+b,0)/n,variance=n>1?v.reduce((a,b)=>a+(b-mean)**2,0)/(n-1):null;
  out[k]={mean,variance};
 }
 return out;
}
// Normal approximation with continuity for a sum over `maps` maps; shrunk halfway to 50% because the sample is small
// and opponent strength is not yet modelled. Research estimate only.
function researchEstimate(h,stat,maps,line){
 const s=h?.[stat];if(!s||!Number.isFinite(line)||!Array.isArray(maps)||h.maps<10||!(s.variance>0))return null;
 const k=maps.length,mu=k*s.mean,sd=Math.sqrt(k*s.variance);
 const z=(Math.floor(line)+0.5-mu)/sd,erf=x=>{const g=Math.sign(x),a=Math.abs(x),t=1/(1+0.3275911*a);return g*(1-(((((1.061405429*t-1.453152027)*t)+1.421413741)*t-0.284496736)*t+0.254829592)*t*Math.exp(-a*a));};
 const pHigher=1-0.5*(1+erf(z/Math.SQRT2));
 return {higher:0.5+0.5*(pHigher-0.5),basisMaps:h.maps,shrink:0.5};
}
async function getJson(client,url,pause){
 for(let attempt=1;attempt<=3;attempt++){
  const r=await client(url,{headers:{Accept:"application/json","User-Agent":"independent-esports-research/1.0"},signal:AbortSignal.timeout(30000)});
  if(r.ok)return r.json();
  if(r.status!==429&&r.status<500)return null;
  const hint=Number(r.headers?.get?.("retry-after"));await pause(Math.max(5000,Math.min(120000,Number.isFinite(hint)&&hint>0?hint*1000:10000*attempt)));
 }
 return null;
}
async function run(a,captureKey,{client=fetch,pause=ms=>new Promise(r=>setTimeout(r,ms)),now=()=>new Date(),maxPlayers=120,freezePartner=require("./esports-dota-partner-forecasts.cjs").freeze}={}){
 if(!/^morning\/esports-partner-offers-v1\/\d{4}-\d{2}-\d{2}\/\d{4}-DOTA2\.json$/.test(captureKey))throw Error("invalid_capture_key");
 const raw=await a.read(captureKey,{missingOk:true});if(!raw)throw Error("capture_missing");
 const cap=JSON.parse(raw.toString());
 if(cap.kind!=="restricted_partner_esports_offer_capture_v1"||cap.title!=="DOTA2")throw Error("capture_contract");
 let requests=1;const pros=await getJson(client,OD+"/proPlayers",pause);
 if(!Array.isArray(pros))return {status:"pro_players_unavailable",requests};
 // First, while the capture is current: the per-player history requests below take time and are not needed for it.
 let partnerEstimates;try{partnerEstimates=await freezePartner(a,{raw,captureKey,pros,now});}
 catch(e){partnerEstimates={status:"failed",reason:/^[a-z_]+$/.test(e?.message)?e.message:"unclassified"};}
 const byName=indexPros(pros),bound=new Map(),reasons={},offers=[];
 const teamPairs={},aliases=corroboratedTeamAliases(cap.rows,byName);
 for(const o of cap.rows){const b=bind(o,byName,aliases);
  if(b.reason==="name_match_team_mismatch"){const p=(byName.get(norm(o.player))??[])[0];const k=String(o.team)+" -> "+String(p?.team_tag??"")+" / "+String(p?.team_name??"");teamPairs[k]=(teamPairs[k]??0)+1;}reasons[b.reason]=(reasons[b.reason]??0)+1;offers.push({...o,binding:b});if(b.accountId)bound.set(b.accountId,null);}
 let fetched=0;const diag={rowsReturned:0,withLeagueId:0,leagueIdPositive:0,lobbyTournament:0,allStatsPresent:0};
 for(const id of [...bound.keys()].slice(0,maxPlayers)){
  await pause(1100);requests++;
  const m=await getJson(client,OD+"/players/"+id+"/matches?limit=60&significant=0&project=kills&project=deaths&project=assists&project=last_hits&project=leagueid&project=start_time&project=duration&project=hero_id&project=lobby_type",pause);
  if(Array.isArray(m)){bound.set(id,mapHistory(m,cap.capturedAt));fetched++;
   diag.rowsReturned+=m.length;diag.withLeagueId+=m.filter(x=>Number.isSafeInteger(x?.leagueid)).length;diag.leagueIdPositive+=m.filter(x=>x?.leagueid>0).length;
   diag.lobbyTournament+=m.filter(x=>x?.lobby_type===1||x?.lobby_type===2).length;diag.allStatsPresent+=m.filter(x=>Object.values(STATS).every(k=>Number.isSafeInteger(x?.[k])&&x[k]>=0)).length;}
 }
 const rows=offers.map(o=>{const h=o.binding.accountId?bound.get(o.binding.accountId):null;
  return {projectionId:o.projectionId,line:o.line,stat:o.stat,maps:o.maps,tier:o.tier,eventStartsAt:o.eventStartsAt,binding:o.binding,history:h??null,
   researchEstimate:h?researchEstimate(h,o.stat,o.maps,o.line):null};});
 const doc={kind:"restricted_esports_offer_binding_v1",title:"DOTA2",capture:captureKey,captureSha256:require("node:crypto").createHash("sha256").update(raw).digest("hex"),
  capturedAt:cap.capturedAt,boundAt:now().toISOString(),source:"api.opendota.com",rule:"exact normalized name and team tag or team name, unique; or exact name plus a team alias corroborated by at least two players on the same OpenDota team",teamAliases:Object.fromEntries(aliases),rows};
 const key=captureKey.replace("esports-partner-offers-v1","esports-bindings-v1");
 const digest=await immutable(a,key,Buffer.from(JSON.stringify(doc)+"\n"));
 return {kind:"esports_binding_run_v1",status:"bindings_immutable_readback_verified",title:"DOTA2",requests,offers:rows.length,reasons,
  boundPlayers:bound.size,historiesFetched:fetched,withTenOrMoreMaps:[...bound.values()].filter(h=>h&&h.maps>=10).length,
  withResearchEstimate:rows.filter(r=>r.researchEstimate).length,historyDiagnostics:diag,corroboratedTeamAliases:aliases.size,teamLabelMismatches:teamPairs,objectSha256:digest,partnerEstimates,paidCredits:0};
}
if(require.main===module)run(archiveFrom(process.env),process.argv[2]).then(x=>{console.log(JSON.stringify(x));if(x.partnerEstimates?.status==="failed")process.exitCode=1;}).catch(e=>{console.error("Dota binding stopped safely:",/^[a-z_]+$/.test(e?.message)?e.message:"unclassified");process.exitCode=1;});
module.exports={norm,indexPros,bind,corroboratedTeamAliases,mapHistory,researchEstimate,run};
