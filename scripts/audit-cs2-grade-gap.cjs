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
const HOUR=3600000,DAY=24*HOUR,NEAR=12*HOUR,dt=Date.parse;
const bump=(o,k,n=1)=>{o[k]=(o[k]??0)+n;};
const pairOf=(a,b)=>[String(a),String(b)].sort().join("|");
// Team pair and clock of every raw row, including rows the collector rejects.
function rawRows(text){
 const rows=K.parseCsv(text),ix=Object.fromEntries((rows.shift()??[]).map((h,i)=>[h.trim(),i])),id=x=>String(x??"").trim().replace(/\.0$/,""),out=[];
 for(const r of rows){if(r.length<2)continue;const s=String(r[ix.datetime]??"").trim(),t=dt(s.replace(" ","T")+(/(?:Z|[+-]\d\d:?\d\d)$/i.test(s)?"":"Z"));if(!Number.isFinite(t))continue;
  out.push({t,matchId:id(r[ix.match_id]),team1Id:id(r[ix.team1_id]),team2Id:id(r[ix.team2_id]),aggregate:/^true$/i.test(String(r[ix.is_total]).trim())});}
 return out;
}
function seriesOf(docs){
 const m=new Map();
 for(const d of docs)for(const r of d.rows){const k=pairOf(r.bp.teamId,r.bp.opponentId)+"|"+r.startAt;const s=m.get(k)??m.set(k,{startMs:dt(r.startAt),teams:[String(r.bp.teamId),String(r.bp.opponentId)],players:new Set(),rows:0,row:r}).get(k);s.rows++;s.players.add(String(r.bp.playerId));}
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
function audit(forecastDocs,{records,raw,manifest}){
 const {docs,skipped}=CS2.toDocs(records),asOf=records.reduce((m,r)=>Math.max(m,dt(r.startAt)),0),series=seriesOf(forecastDocs);
 const out={kind:"esports_cs2_grade_gap_audit_v1",datasetVersion:manifest.datasetVersion,datasetAsOf:asOf?new Date(asOf).toISOString():null,rejected:manifest.rejected??null,skipped,
  forecastRows:series.reduce((n,s)=>n+s.rows,0),series:series.length,categories:{},pairOtherTimeHours:{},teamsAbsentSeenLater:0,byDay:{},requests:0,written:0,namesPrinted:0};
 for(const s of series){const c=classify(s,{records,raw,docs,asOf}),x=out.categories[c.category]??={series:0,rows:0};x.series++;x.rows+=s.rows;
  if(c.hours!==undefined)bump(out.pairOtherTimeHours,String(c.hours));if(c.teamSeenLater)out.teamsAbsentSeenLater++;
  const d=out.byDay[new Date(s.startMs).toISOString().slice(0,10)]??={forecastSeries:0};d.forecastSeries++;}
 // Dataset coverage for the same UTC days (and the two weeks before the first forecast), to show how full each day is.
 const first=Math.min(...series.map(s=>s.startMs)),from=new Date((Number.isFinite(first)?first:asOf)-14*DAY).toISOString().slice(0,10),ids={};
 for(const r of raw){const day=new Date(r.t).toISOString().slice(0,10);if(day<from)continue;(ids[day]??=new Set()).add(r.matchId);}
 for(const [day,set] of Object.entries(ids))(out.byDay[day]??={forecastSeries:0}).datasetMatches=set.size;
 out.byDay=Object.fromEntries(Object.entries(out.byDay).sort(([a],[b])=>a<b?-1:1));
 return out;
}
async function run(a){
 const h=await K.readLatest(a);if(!h)return {kind:"esports_cs2_grade_gap_audit_v1",status:"history_missing"};
 const raw=rawRows((await a.read(h.manifest.rawKey)).toString("utf8")),docs=[];
 for(let k=1;;k++){const p=await a.read(CS2.BASE+"/index/"+k+".json",{missingOk:true});if(!p)break;const f=await a.read(JSON.parse(p.toString()).key,{missingOk:true});if(f)docs.push(JSON.parse(f.toString()));}
 return audit(docs,{...h,raw});
}
if(require.main===module)run(archiveFrom(process.env)).then(x=>console.log(JSON.stringify(x))).catch(e=>{console.error(JSON.stringify({status:"cs2_grade_gap_audit_failed",reason:/^[a-z_]+$/.test(e?.message)?e.message:"unclassified"}));process.exitCode=1;});
module.exports={rawRows,seriesOf,classify,audit,run};
