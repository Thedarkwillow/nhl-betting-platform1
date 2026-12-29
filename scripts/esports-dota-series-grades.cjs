"use strict";
// Research-only results for frozen Underdog Dota 2 forecasts (kills and Underdog fantasy points on exact listed maps).
// The strict grader (esports-dota-forecasts.cjs) needs a reviewed organizer receipt for map order, and none is reachable, so its
// rows stay pending. This script settles the same rows from a complete OpenDota series instead and keeps the results in its own
// archive (BASE/series-grades/). They are NOT organizer evidence: the strict grader and the qualification reader never read them.
//  - series: exactly one OpenDota series between the two bound team ids opens between 30 minutes before and 4 hours after the
//    offered start (the strict grader's window), in one league and one known format (best of 1, 3 or 5);
//  - complete: a team reaches the winning number of maps on the last map and not before, maps do not overlap, and OpenDota's
//    separate team match list names exactly the same maps for this pair. So no map is missing and start order is map order;
//  - totals: the player must be on the bound team on every listed map with complete statistics. A listed map a decided series
//    did not need, or a listed map without the player, is void. Everything else stays pending with a counted reason.
// Team ids are used exactly as frozen. A series archived under other team ids stays pending. Counts only in the output.
const {archiveFrom,immutable,sha}=require("./morning-board-identity-join.cjs");
const D=require("./esports-dota-forecasts.cjs");
const PARTIAL=require("./esports-grade-row-receipts.cjs");
const {mapScore}=require("../src/esports-fantasy-scoring.cjs");
const OD="https://api.opendota.com/api",OUT=D.BASE+"/series-grades",RULE="complete_opendota_series_v1";
const dt=Date.parse,HOUR=3600000,MIN_LEAD=15*60000,WINS={0:1,1:2,2:3},pos=x=>Number.isSafeInteger(x)&&x>0;
const end=m=>dt(m.startTime)+m.durationSeconds*1000,winner=m=>m.radiantWin?m.radiantTeamId:m.direTeamId;
const pending=reason=>({status:"pending",reason});
const pairMaps=(row,maps)=>maps.filter(m=>{const t=[m.radiantTeamId,m.direTeamId];return t.includes(row.teamId)&&t.includes(row.opponentTeamId)&&dt(m.startTime)>=dt(row.startAt)-HOUR/2&&dt(m.startTime)<=dt(row.startAt)+12*HOUR;});
// The complete series behind one row, or a pending reason. teamList: ids and starts of the bound team's maps from OpenDota.
function completeSeries(row,maps,teamList){
 const cand=[...new Map(pairMaps(row,maps).map(m=>[m.matchId,m])).values()];
 if(!cand.length)return pending("no_series_between_bound_teams");
 if(cand.some(m=>!pos(m.seriesId)||typeof m.radiantWin!=="boolean"||!pos(m.durationSeconds)))return pending("series_record_incomplete");
 const by=new Map();for(const m of cand)(by.get(m.seriesId)??by.set(m.seriesId,[]).get(m.seriesId)).push(m);
 const open=[...by.values()].map(s=>s.sort((x,y)=>dt(x.startTime)-dt(y.startTime))).filter(s=>dt(s[0].startTime)<=dt(row.startAt)+4*HOUR);
 if(open.length!==1)return pending(open.length?"ambiguous_series":"no_series_near_offered_start");
 const s=open[0],need=WINS[s[0].seriesType];
 if(new Set(s.map(m=>m.leagueId)).size!==1||new Set(s.map(m=>m.seriesType)).size!==1)return pending("mixed_series");
 if(!need)return pending("series_format_unsupported");
 if(s.some((m,i)=>i&&end(s[i-1])>dt(m.startTime)))return pending("maps_overlap");
 const wins=new Map();for(const [i,m] of s.entries()){const n=(wins.get(winner(m))??0)+1;wins.set(winner(m),n);if(n===need&&i!==s.length-1)return pending("maps_after_decision");}
 if(Math.max(...wins.values())!==need)return pending("series_not_decided_in_archive");
 if(!Array.isArray(teamList))return pending("team_match_list_unavailable");
 const from=dt(row.startAt)-HOUR/2,to=end(s[s.length-1])+12*HOUR,ours=new Set(s.map(m=>m.matchId)),known=new Map(maps.map(m=>[m.matchId,m]));
 const listed=teamList.filter(m=>m.opponentTeamId===row.opponentTeamId&&m.startMs>=from&&m.startMs<=to&&(!known.has(m.matchId)||known.get(m.matchId).seriesId===s[0].seriesId)).map(m=>m.matchId);
 if(listed.length!==ours.size||listed.some(x=>!ours.has(x)))return pending("team_match_list_differs");
 return {status:"complete",maps:s};
}
function settle(row,maps,teamList){
 if(!Array.isArray(row.maps)||!row.maps.length||!row.maps.every(pos)||new Set(row.maps).size!==row.maps.length)return pending("invalid_map_scope");
 const c=completeSeries(row,maps,teamList);if(c.status!=="complete")return c;
 const proof={rule:RULE,seriesId:c.maps[0].seriesId,leagueId:c.maps[0].leagueId,matchIds:c.maps.map(m=>m.matchId)};let total=0,missing=false;
 for(const n of row.maps){const m=c.maps[n-1];if(!m){missing=true;continue;}
  const p=(m.players??[]).find(x=>x.accountId===row.accountId);
  if(!p){if((m.players??[]).length!==10)return pending("incomplete_map_roster");return {status:"void",reason:"player_not_on_listed_map",...proof};}
  if(p.teamId!==row.teamId)return pending("player_team_conflict");
  const v=row.market==="kills"?(Number.isSafeInteger(p.kills)&&p.kills>=0?p.kills:null):row.market==="underdogFantasyPoints"?mapScore(p):null;
  if(!Number.isFinite(v))return pending("incomplete_statistics");total+=v;}
 if(missing)return {status:"void",reason:"listed_map_not_played",...proof};
 total=Math.round(total*100)/100;
 return {status:"graded",actual:total,outcome:total>row.line?"higher":total<row.line?"lower":"push",...proof};
}
// Why a row has no series between its bound ids: did its player play near the offered start under another team id?
const playedElsewhere=(row,maps)=>maps.some(m=>dt(m.startTime)>=dt(row.startAt)-HOUR/2&&dt(m.startTime)<=dt(row.startAt)+4*HOUR&&(m.players??[]).some(p=>p.accountId===row.accountId));
// One count-only line per offered series left without a match: how far the two bound ids' nearest archived meeting is from the
// offered start (whole hours, within 7 days), and which bound sides played anyone inside the window. It never settles a row.
function whyNoSeries(row,maps){
 const t=dt(row.startAt),near=maps.filter(m=>Math.abs(dt(m.startTime)-t)<=168*HOUR),has=(m,id)=>m.radiantTeamId===id||m.direTeamId===id,slot=near.filter(m=>dt(m.startTime)>=t-HOUR/2&&dt(m.startTime)<=t+4*HOUR);
 const gaps=near.filter(m=>has(m,row.teamId)&&has(m,row.opponentTeamId)).map(m=>Math.round((dt(m.startTime)-t)/HOUR)).sort((x,y)=>Math.abs(x)-Math.abs(y));
 return {rows:0,playerPlayed:0,nearestMeetingHours:gaps[0]??null,teamPlayed:slot.some(m=>has(m,row.teamId)),opponentPlayed:slot.some(m=>has(m,row.opponentTeamId)),mapsInWindow:slot.length};
}
const rowKey=(forecastKey,row)=>OUT+"/"+sha(Buffer.from(forecastKey)).slice(0,32)+"/"+sha(Buffer.from(D.offerSignature(row))).slice(0,32)+".json";
const parseTeamList=x=>Array.isArray(x)?x.filter(m=>pos(m?.match_id)&&pos(m.start_time)&&pos(m.opposing_team_id)).map(m=>({matchId:m.match_id,startMs:m.start_time*1000,opponentTeamId:m.opposing_team_id})):null;
function tally(){return {n:0,correct:0,brier:0,higher:0};}
function add(t,p,y){t.n++;t.higher+=y;t.brier+=(p-y)**2;if((p>=0.5)===(y===1))t.correct++;}
async function run(a,{now=()=>new Date(),client=fetch,pause=ms=>new Promise(r=>setTimeout(r,ms)),dry=false,readMaps=()=>require("./collect-opendota-pro-history.cjs").readAll(a),maxRequests=20}={}){
 const at=now().toISOString(),T=dt(at),out={kind:"esports_dota_series_grades_v1",rule:RULE,researchOnly:true,qualificationEvidence:false,dry,at,forecastDocs:0,rows:0,graded:{higher:0,lower:0,push:0},void:{},pending:{},noSeriesButPlayerPlayed:0,
  alreadySaved:0,written:0,earlierGrades:{agree:0,differ:0},requests:0,paidRequests:0,namesPrinted:0},maps=await readMaps(),lists=new Map(),perf={};
 out.archivedMaps=maps.length;out.archiveNewest=maps.reduce((m,x)=>x.startTime>m?x.startTime:m,"");let stopped=false;
 const teamList=async id=>{if(lists.has(id))return lists.get(id);if(stopped||out.requests>=maxRequests)return null;if(out.requests)await pause(2000);out.requests++;let v=null;
  try{const r=await client(OD+"/teams/"+id+"/matches",{headers:{Accept:"application/json","User-Agent":"independent-esports-research/1.0"},signal:AbortSignal.timeout(30000)});if([403,429].includes(r.status))stopped=true;if(r.status===200)v=parseTeamList(JSON.parse(await r.text()));}catch{}
  lists.set(id,v);return v;};
 const seen=new Set(),unmatched=new Map();
 for(let k=1;;k++){const ib=await a.read(D.BASE+"/index/"+k+".json",{missingOk:true});if(!ib)break;const ix=JSON.parse(ib.toString());
  const raw=typeof ix.key==="string"?await a.read(ix.key,{missingOk:true}):null;if(!raw||!ix.key.endsWith("-"+sha(raw).slice(0,24)+".json")){out.invalidForecast=(out.invalidForecast??0)+1;continue;}
  const doc=JSON.parse(raw.toString());if(doc.kind!=="restricted_esports_pregame_forecast_v1"||doc.sport!=="DOTA2"||doc.platform!=="Underdog"||!(dt(doc.forecastAt)<=dt(ix.at)&&dt(ix.at)<=T)||!Array.isArray(doc.rows)){out.invalidForecast=(out.invalidForecast??0)+1;continue;}
  out.forecastDocs++;
  for(const row of doc.rows){out.rows++;const hold=r=>{out.pending[r]=(out.pending[r]??0)+1;},sig=D.offerSignature(row);
   if(seen.has(sig)){out.duplicates=(out.duplicates??0)+1;continue;}seen.add(sig);
   if(!(dt(row.startAt)>dt(ix.at)+MIN_LEAD)||!(dt(row.observedAt)<=dt(doc.forecastAt))){out.notPregame=(out.notPregame??0)+1;continue;}
   if(dt(row.startAt)>T){hold("not_started");continue;}
   const key=rowKey(ix.key,row),old=await a.read(key,{missingOk:true});let res;
   if(old){const d=JSON.parse(old.toString());if(d.kind!=="restricted_esports_dota_series_grade_v1"||d.forecastKey!==ix.key||d.signature!==sig||d.forecastSha256!==sha(raw))throw Error("series_grade_invalid");res=d.result;out.alreadySaved++;}
   else{
    res=settle(row,maps,null);
    if(res.reason==="team_match_list_unavailable")res=settle(row,maps,await teamList(row.teamId));
    if(["graded","void"].includes(res.status)&&!dry){await immutable(a,key,Buffer.from(JSON.stringify({kind:"restricted_esports_dota_series_grade_v1",researchOnly:true,qualificationEvidence:false,source:"opendota",forecastKey:ix.key,forecastSha256:sha(raw),signature:sig,gradedAt:at,result:res})+"\n"));out.written++;}
   }
   if(/^no_series/.test(res.reason)&&!(dt(out.archiveNewest)>dt(row.startAt)+4*HOUR))res={status:"pending",reason:"matches_not_collected_yet"};
   if(res.status==="pending"){hold(res.reason);if(/^no_series/.test(res.reason)){const w=unmatched.get(row.providerEventId+"|"+row.teamId)??whyNoSeries(row,maps);unmatched.set(row.providerEventId+"|"+row.teamId,w);w.rows++;if(playedElsewhere(row,maps)){w.playerPlayed++;out.noSeriesButPlayerPlayed++;}}continue;}
   if(res.status==="void"){out.void[res.reason]=(out.void[res.reason]??0)+1;continue;}
   out.graded[res.outcome]++;
   const prior=await PARTIAL.read(a,{base:D.BASE,sport:"DOTA2",forecastKey:ix.key,raw,row,now:T}).catch(()=>null);if(prior)out.earlierGrades[prior.result.actual===res.actual?"agree":"differ"]++;
   const s=row.pHigher+row.pLower;if(res.outcome==="push"||!(s>0))continue;
   const y=res.outcome==="higher"?1:0,g=perf[(row.tier??"unlabelled_pre_tier")+":"+row.market]??={events:new Set(),model:tally(),historicalFrequency:tally()};g.events.add(row.providerEventId);add(g.model,row.pHigher/s,y);
   const h=row.historicalFrequency;if(h&&h.pHigher+h.pLower>0)add(g.historicalFrequency,h.pHigher/(h.pHigher+h.pLower),y);
  }}
 const r=x=>Math.round(x*1e4)/1e4,fmt=t=>t.n?{n:t.n,hitRate:r(t.correct/t.n),brier:r(t.brier/t.n),higherRate:r(t.higher/t.n)}:{n:0};
 out.performance=Object.fromEntries(Object.entries(perf).map(([k,g])=>[k,{series:g.events.size,model:fmt(g.model),historicalFrequency:fmt(g.historicalFrequency)}]));
 out.unmatchedSides=[...unmatched.values()];
 return out;
}
if(require.main===module)run(archiveFrom(process.env),{dry:process.argv.includes("--dry")}).then(r=>console.log(JSON.stringify(r)))
 .catch(e=>{console.error(JSON.stringify({status:"dota_series_grades_failed",reason:/^[a-z_]+$/.test(e?.message)?e.message:"unclassified"}));process.exitCode=1;});
module.exports={completeSeries,settle,run,rowKey,parseTeamList,OUT,RULE};
