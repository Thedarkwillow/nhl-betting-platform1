"use strict";
// Counts-only audit of why frozen CS2 forecasts have no result in the newest archived Kaggle dataset version.
// Reads the archive only: no requests, no writes, no names or ids printed. It never settles or binds anything.
// Each distinct series (two bound teams and one offer start) goes to the first category that applies:
//   dataset_ends_before      the newest map is not yet a day past the start (same rule as the grader)
//   match_usable             exactly the match the grader would use (one team-pair match within 12 hours)
//   match_ambiguous          more than one team-pair match within 12 hours
//   match_dropped_*          the pair has parsed maps within 12 hours but the match was not usable (incomplete series)
//   pair_rows_rejected       the pair is in the raw file within 12 hours but no map row was usable
//   pair_other_time          the pair plays within 7 days but outside 12 hours (hour differences are listed)
//   same_players_other_team  three or more bound players appear together within 12 hours under another team id
//   one_team_other_opponent  a bound team plays someone else within 12 hours
//   teams_absent             neither bound team has any row within 12 hours
const {archiveFrom}=require("./morning-board-identity-join.cjs");
const K=require("./collect-kaggle-cs2.cjs");
const CS2=require("./esports-cs2-offers.cjs");
const TEAMS=require("../src/esports-cs2-team-identity.cjs");
const HOUR=3600000,DAY=24*HOUR,NEAR=12*HOUR,dt=Date.parse;
// Lineup evidence for one series: matches within 12 hours where at least two bound players of each side appear on opposite
// sides and no bound player appears on the wrong side. Uses player ids only; it settles nothing. rowsGradeable counts rows
// whose every listed map is in the usable match with that player on the expected side.
function lineup(s,{records,docs}){
 const by=new Map();for(const r of records){if(Math.abs(dt(r.startAt)-s.startMs)>NEAR)continue;(by.get(r.matchId)??by.set(r.matchId,[]).get(r.matchId)).push(r);}
 const [A,B]=s.teams.map(t=>new Set(s.list.filter(r=>String(r.bp.teamId)===t).map(r=>String(r.bp.playerId)))),found=[];let oneSide=false;
 for(const [matchId,maps] of by){const ids=[maps[0].team1Id,maps[0].team2Id].map(String),on=(set,t)=>new Set(maps.flatMap(m=>m.players).filter(p=>String(p.teamId)===t&&set.has(String(p.playerId))).map(p=>p.playerId)).size;
  for(const [x,y] of [ids,[ids[1],ids[0]]]){const a=on(A,x),b=on(B,y);if(on(A,y)||on(B,x))continue;if(a>=2&&b>=2)found.push({matchId,x,y,maps});else if(a>=3||b>=3)oneSide=true;}}
 if(found.length!==1)return {status:found.length?"several_matches":oneSide?"one_side_only":"unclear"};
 const f=found[0],matchId=f.matchId,d=docs.find(d=>String(d.match.matchId)===f.matchId),seen=new Set(records.filter(r=>dt(r.startAt)<s.startMs-NEAR).flatMap(r=>[String(r.team1Id),String(r.team2Id)]));
 return {matchId,status:d?"both_sides_one_match":"both_sides_incomplete_match",changedTeamIds:[f.x,f.y].filter((t,i)=>t!==s.teams[i]).length,newTeamIds:[f.x,f.y].filter((t,i)=>t!==s.teams[i]&&!seen.has(t)).length,
  hours:Math.round((dt(f.maps[0].startAt)-s.startMs)/HOUR),
  rowsGradeable:d?s.list.filter(r=>r.maps.every(n=>d.players.some(p=>p.gameNum===n&&String(p.playerId)===String(r.bp.playerId)&&String(p.teamId)===(String(r.bp.teamId)===s.teams[0]?f.x:f.y)))).length:0};
}
// One anonymous entry per series the grader still cannot find: how many bound players of each side the nearby matches hold,
// whether those matches were usable or rejected, and why each side's source id did not link to the bound team. Counts only.
function explain(s,{records,raw,teams,teamLabels}){
 const sets=s.teams.map(t=>new Set(s.list.filter(r=>String(r.bp.teamId)===t).map(r=>String(r.bp.playerId)))),bound=s.teams.map(t=>teams.canon(t));
 const sideOf=(ps,t)=>ps.filter(p=>String(p.teamId)===t).map(p=>String(p.playerId)),by=new Map();
 for(const r of records)if(Math.abs(dt(r.startAt)-s.startMs)<=2*DAY)(by.get(r.matchId)??by.set(r.matchId,{t:dt(r.startAt),ids:[r.team1Id,r.team2Id].map(String),maps:0,ps:[],usable:true}).get(r.matchId)).ps.push(...r.players);
 for(const r of raw)if(r.players&&!by.has(r.matchId)&&!r.aggregate&&Math.abs(r.t-s.startMs)<=2*DAY)by.set(r.matchId,{t:r.t,ids:[r.team1Id,r.team2Id],ps:r.players,usable:false});
 const GENERIC=["team","esports","esport","gaming","e-sports","club","academy","junior","juniors","youth","young","fe","female","women","ii","2","the","clan","gg"];
 const words=x=>String(x??"").toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean),extra=(a,b)=>{const x=words(a),y=words(b),d=[...x.filter(w=>!y.includes(w)),...y.filter(w=>!x.includes(w))];return d.map(w=>GENERIC.includes(w)?w:"other");};
 const known=bound.map(team=>{let last=null;for(const r of records)if(dt(r.startAt)<s.startMs-NEAR)for(const id of [r.team1Id,r.team2Id])if(teams.canon(id)===team&&(!last||dt(r.startAt)>=last.t))last={t:dt(r.startAt),label:TEAMS.label(teamLabels?.get(TEAMS.labelKey(r.matchId,id))),lineup:new Set(sideOf(r.players,String(id)))};return last;});
 const near=[...by].map(([matchId,m])=>{const on=m.ids.map(t=>{const x=new Set(sideOf(m.ps,t));return sets.map(z=>[...z].filter(p=>x.has(p)).length);});return {matchId,m,on,sum:on.flat().reduce((a,b)=>a+b,0)};}).filter(x=>x.sum>0).sort((x,y)=>y.sum-x.sum).slice(0,3);
 return {rows:s.rows,offered:sets.map(z=>z.size),lastSeenDays:known.map(k=>k?Math.round((s.startMs-k.t)/DAY):null),near:near.map(({matchId,m,on})=>({hours:Math.round((m.t-s.startMs)/HOUR),usable:m.usable,on,...(m.usable?{}:{maps:raw.filter(r=>r.matchId===matchId).map(r=>r.aggregate?"total":r.players.length+"ids/"+r.players.filter(p=>p.hasKills).length+"kills/"+new Set(r.players.map(p=>p.playerId)).size+"distinct")}),
  sides:m.usable?m.ids.map((id,i)=>{const side=on[i][0]>=on[i][1]?0:1,k=known[side],name=TEAMS.label(teamLabels?.get(TEAMS.labelKey(matchId,id))),x=new Set(sideOf(m.ps,id));
   return {bound:side,linked:teams.canon(id)===bound[side],linkedElsewhere:teams.canon(id)!==bound[side]&&teams.canon(id)!==id,sameLabel:!!k&&k.label===name,labelWordsDiffer:k?extra(k.label,name):null,sharedWithLast:k?[...x].filter(p=>k.lineup.has(p)).length:null};}):m.ids.map((id,i)=>{const side=on[i][0]>=on[i][1]?0:1,k=known[side],r=raw.find(r=>r.matchId===matchId&&!r.aggregate),name=TEAMS.label(r.labels?.[r.team1Id===id?0:1]);
   return {bound:side,sameLabel:!!k&&k.label===name,sharedWithLast:k?[...new Set(sideOf(m.ps,id))].filter(p=>k.lineup.has(p)).length:null};})}))};
}
const bump=(o,k,n=1)=>{o[k]=(o[k]??0)+n;};
const pairOf=(a,b)=>[String(a),String(b)].sort().join("|");
// Team pair and clock of every raw row, including rows the collector rejects.
// since (ms, optional): rows from then on also carry the player ids they do hold, usable or not.
function rawRows(text,since=null){
 const rows=K.parseCsv(text),ix=Object.fromEntries((rows.shift()??[]).map((h,i)=>[h.trim(),i])),id=x=>String(x??"").trim().replace(/\.0$/,""),out=[];
 for(const r of rows){if(r.length<2)continue;const s=String(r[ix.datetime]??"").trim(),t=dt(s.replace(" ","T")+(/(?:Z|[+-]\d\d:?\d\d)$/i.test(s)?"":"Z"));if(!Number.isFinite(t))continue;
  const aggregate=/^true$/i.test(String(r[ix.is_total]).trim()),e={t,matchId:id(r[ix.match_id]),team1Id:id(r[ix.team1_id]),team2Id:id(r[ix.team2_id]),aggregate};
  if(since!==null&&t>=since&&!aggregate){
   e.players=[1,2].flatMap(k=>[1,2,3,4,5].map(p=>({playerId:id(r[ix["team"+k+"_player"+p+"_id"]]),teamId:k===1?e.team1Id:e.team2Id,hasKills:/^\d+(\.0)?$/.test(String(r[ix["team"+k+"_player"+p+"_kills"]]??"").trim())}))).filter(p=>/^\d+$/.test(p.playerId));
   e.labels=[r[ix.team1],r[ix.team2]];}
  out.push(e);}
 return out;
}
function seriesOf(docs){
 const m=new Map();
 for(const d of docs)for(const r of d.rows){const k=pairOf(r.bp.teamId,r.bp.opponentId)+"|"+r.startAt;const s=m.get(k)??m.set(k,{startMs:dt(r.startAt),teams:[String(r.bp.teamId),String(r.bp.opponentId)],players:new Set(),rows:0,list:[],row:r}).get(k);s.rows++;s.list.push(r);s.players.add(String(r.bp.playerId));}
 return [...m.values()];
}
function classify(s,{records,raw,docs,asOf}){
 if(!(asOf>s.startMs+DAY))return {category:"dataset_ends_before"};
 const used=CS2.findMatch(s.row,docs);if(used)return {category:used==="ambiguous"?"match_ambiguous":"match_usable"};
 const pair=pairOf(...s.teams),near=x=>Math.abs(x-s.startMs)<=NEAR,samePair=r=>pairOf(r.team1Id,r.team2Id)===pair;
 if(records.some(r=>samePair(r)&&near(dt(r.startAt))))return {category:"match_dropped_incomplete_series"};
 const pairRaw=raw.filter(samePair);if(pairRaw.some(r=>near(r.t)))return {category:"pair_rows_rejected"};
 const other=pairRaw.map(r=>r.t-s.startMs).filter(x=>Math.abs(x)<=7*DAY).sort((a,b)=>Math.abs(a)-Math.abs(b));
 if(other.length)return {category:"pair_other_time",hours:Math.round(other[0]/HOUR)};
 if(records.some(r=>near(dt(r.startAt))&&r.players.filter(p=>s.players.has(String(p.playerId))&&!s.teams.includes(String(p.teamId))).length>=3))return {category:"same_players_other_team"};
 if(raw.some(r=>near(r.t)&&s.teams.some(t=>t===r.team1Id||t===r.team2Id)))return {category:"one_team_other_opponent"};
 return {category:"teams_absent",teamSeenLater:raw.some(r=>r.t>s.startMs+NEAR&&(s.teams.includes(r.team1Id)||s.teams.includes(r.team2Id)))};
}
// Compares the grader's own match (team ids resolved by label and lineup continuity, no offer data) with the separate
// lineup evidence above (bound offer players only). "disagrees" must stay 0.
function audit(forecastDocs,{records,raw,manifest,teamLabels}){
 const {docs,skipped}=CS2.toDocs(records),teams=TEAMS.resolve(records,teamLabels),teamDocs=CS2.toDocs(TEAMS.apply(records,teams)).docs,asOf=records.reduce((m,r)=>Math.max(m,dt(r.startAt)),0),series=seriesOf(forecastDocs);
 const out={kind:"esports_cs2_grade_gap_audit_v1",datasetVersion:manifest.datasetVersion,datasetAsOf:asOf?new Date(asOf).toISOString():null,rejected:manifest.rejected??null,skipped,
  forecastRows:series.reduce((n,s)=>n+s.rows,0),series:series.length,categories:{},pairOtherTimeHours:{},teamsAbsentSeenLater:0,resolved:{...teams.counts,rule:TEAMS.RULE,matches:{}},unresolved:[],lineups:{},byDay:{},requests:0,written:0,namesPrinted:0};
 for(const s of series){const c=classify(s,{records,raw,docs,asOf}),x=out.categories[c.category]??={series:0,rows:0};x.series++;x.rows+=s.rows;
  if(c.hours!==undefined)bump(out.pairOtherTimeHours,String(c.hours));if(c.teamSeenLater)out.teamsAbsentSeenLater++;
  if(!["dataset_ends_before","match_usable"].includes(c.category)){const l=lineup(s,{records,docs}),g=CS2.findMatch(s.row,teamDocs,teams.canon),
    v=g==="ambiguous"?"ambiguous":g?(l.matchId===undefined?"found_lineup_unclear":l.matchId===String(g.match.matchId)?"agrees":"disagrees"):l.status==="both_sides_one_match"?"lineup_only":"not_found",
    z=out.resolved.matches[v]??={series:0,rows:0},y=out.lineups[l.status]??={series:0,rows:0,rowsGradeable:0,changedTeamIds:0,newTeamIds:0,startHours:{}};
   if(!["agrees","disagrees"].includes(v))out.unresolved.push({verdict:v,...explain(s,{records,raw,teams,teamLabels})});
   z.series++;z.rows+=s.rows;y.series++;y.rows+=s.rows;for(const k of ["rowsGradeable","changedTeamIds","newTeamIds"])y[k]+=l[k]??0;if(l.hours!==undefined)bump(y.startHours,String(l.hours));}
  const d=out.byDay[new Date(s.startMs).toISOString().slice(0,10)]??={forecastSeries:0};d.forecastSeries++;}
 // Dataset coverage for the same UTC days (and the two weeks before the first forecast), to show how full each day is.
 const first=Math.min(...series.map(s=>s.startMs)),from=new Date((Number.isFinite(first)?first:asOf)-14*DAY).toISOString().slice(0,10),ids={};
 for(const r of raw){const day=new Date(r.t).toISOString().slice(0,10);if(day<from)continue;(ids[day]??=new Set()).add(r.matchId);}
 for(const [day,set] of Object.entries(ids))(out.byDay[day]??={forecastSeries:0}).datasetMatches=set.size;
 out.byDay=Object.fromEntries(Object.entries(out.byDay).sort(([a],[b])=>a<b?-1:1));
 return out;
}
async function run(a){
 const teamLabels=new Map(),partial=[],h=await K.readLatest(a,{teamLabels,partial});if(!h)return {kind:"esports_cs2_grade_gap_audit_v1",status:"history_missing"};
 const docs=[];
 for(let k=1;;k++){const p=await a.read(CS2.BASE+"/index/"+k+".json",{missingOk:true});if(!p)break;const f=await a.read(JSON.parse(p.toString()).key,{missingOk:true});if(f)docs.push(JSON.parse(f.toString()));}
 const first=Math.min(...docs.flatMap(d=>d.rows.map(r=>dt(r.startAt)))),raw=rawRows((await a.read(h.manifest.rawKey)).toString("utf8"),Number.isFinite(first)?first-2*DAY:null);
 return audit(docs,{...h,records:[...h.records,...partial],raw,teamLabels});
}
if(require.main===module)run(archiveFrom(process.env)).then(x=>console.log(JSON.stringify(x))).catch(e=>{console.error(JSON.stringify({status:"cs2_grade_gap_audit_failed",reason:/^[a-z_]+$/.test(e?.message)?e.message:"unclassified"}));process.exitCode=1;});
module.exports={rawRows,explain,lineup,seriesOf,classify,audit,run};
