"use strict";
// CS2 original-offer pipeline: PrizePicks partner CS2 offers ("MAPS 1-2 Kills") bound to Kaggle CS2 player ids (dataset
// ektarr/counter-strike-pro-matches, archived by collect-kaggle-cs2.cjs), pregame forecasts frozen immutably, graded later
// from newer dataset versions. The dataset trails real time by about a week, so:
//  - binding has no upcoming-match page: a partner game binds when at least 3 partner names (and at least half) each equal
//    exactly one player active in the 90 days before the clock, those players' latest teams are exactly two teams, and the
//    partner team labels map one-to-one onto those teams (rule "recent_team_rosters_exact_name"); otherwise counted unbound;
//  - when a game lists players of one team only, the opponent is taken from the partner's own opponent label, only when it
//    equals exactly (case, accents and punctuation ignored) the dataset label of one single team seen in the same 90 days
//    (rule "one_team_roster_exact_opponent_label", kept apart from the two-roster rule in every row and score);
//  - when no dataset team has that label, it may be one the partner used before for a team in a game bound on two exact
//    rosters. That earlier frozen game then names the team (rule "one_team_roster_label_from_bound_game"); only exact labels,
//    one single team, games and team activity of the last 90 days. A similar label is counted, never used;
//  - a side known from one offered player only is not trusted when that player's last archived map is over 30 days old: the player
//    may have moved, and the opponent would be wrong ("one_stale_player_side", seen in overdue games, run 51925865252);
//  - forecasts use the published per-round kill model (CS2 config) on history strictly before the clock, and record the
//    dataset version and newest archived map (historyAsOf); no freeze when the newest map is more than 21 days old;
//  - grading waits for a dataset version holding exactly one match between the two bound teams starting within 12 hours
//    of the offer start; absent player or unplayed listed map is void; listed maps only.
//    Maps the dataset holds with 8 or 9 of 10 players settle the players they do hold; a missing player there stays pending;
//  - dataset v16 gives almost every match its own team ids, so ids are first resolved to one id per team (src/esports-cs2-team-identity.cjs: exact
//    team label and lineup continuity, earlier matches only). Grades record the rule and whether the match used a changed id.
// Counts and aggregate scores only; player names stay in memory for exact-name matching and are never written or logged.
const crypto=require("node:crypto"),fs=require("node:fs"),path=require("node:path");
const {archiveFrom,immutable,sha}=require("./morning-board-identity-join.cjs");
const K=require("./collect-kaggle-cs2.cjs");
const C=require("../src/esports-cod-offers.cjs");
const PARTIAL=require("./esports-grade-row-receipts.cjs");
const TEAMS=require("../src/esports-cs2-team-identity.cjs");
const BASE="morning/esports-cs2-forecast-v1",SPORT="CS2",dt=Date.parse,MIN_LEAD=15*60000,DAY=86400000;
const ONE_TEAM_RULES={bound_opponent_label:"one_team_roster_exact_opponent_label",bound_learned_label:"one_team_roster_label_from_bound_game"};
const SCORE_SUFFIX={[ONE_TEAM_RULES.bound_opponent_label]:":opponent_label",[ONE_TEAM_RULES.bound_learned_label]:":learned_label"};
const revision=()=>crypto.createHash("sha256").update(Buffer.concat(["src/esports-cod-offers.cjs","src/esports-kill-model.cjs","src/esports-cs2-team-identity.cjs","scripts/esports-cs2-offers.cjs","scripts/collect-kaggle-cs2.cjs"].map(f=>fs.readFileSync(path.join(__dirname,"..",f))))).digest("hex").slice(0,16);
const offerKey=o=>sha(Buffer.from([SPORT,o.projectionId,o.line,o.tier??""].join("|"))).slice(0,32);
const int=s=>{const n=Number(s);return Number.isSafeInteger(n)?n:null;};
// Kaggle per-map records -> kill-model match documents. Map numbers come from game-id order within the match, so a match
// is used only when its maps are complete (map count equals the series score, when the score is known).
function toDocs(records){
 const by=new Map();for(const r of records)(by.get(r.matchId)??by.set(r.matchId,[]).get(r.matchId)).push(r);
 const docs=[],skipped={incomplete_series:0,bad_ids:0};
 for(const [mid,maps] of by){maps.sort((x,y)=>Number(x.gameId)-Number(y.gameId));
  const total=maps[0].score1Match!==null&&maps[0].score2Match!==null?maps[0].score1Match+maps[0].score2Match:null;
  if(total!==null&&total!==maps.length){skipped.incomplete_series++;continue;}
  const matchId=int(mid);if(matchId===null){skipped.bad_ids++;continue;}
  const games=[],players=[];let ok=true;
  maps.forEach((m,i)=>{const t1=int(m.team1Id),t2=int(m.team2Id);if(t1===null||t2===null){ok=false;return;}
   games.push({gameNum:i+1,team1Id:t1,team2Id:t2,team1Score:m.score1,team2Score:m.score2,startAt:m.startAt,...(m.partial?{partial:true}:{})});
   for(const p of m.players){const pid=int(p.playerId),tid=int(p.teamId);if(pid===null||tid===null||!Number.isSafeInteger(p.kills)){ok=false;return;}
    players.push({gameNum:i+1,playerId:pid,teamId:tid,kills:p.kills,deaths:Number.isSafeInteger(p.deaths)?p.deaths:null});}});
  if(!ok){skipped.bad_ids++;continue;}
  docs.push({match:{matchId,datetime:maps[0].startAt,team1Id:int(maps[0].team1Id),team2Id:int(maps[0].team2Id)},seriesScore:total,bestOf:maps[0].bestOf??null,games,players});}
 return {docs,skipped};
}
// Name keys for one dataset name: the whole name, and the nickname when the name carries one in quotes
// (full-name style such as First "nick" Last). Partner offers use the nickname; both sides are compared exactly.
const QUOTED=/["\u201c\u201d'\u2018\u2019`]([^"\u201c\u201d\u2018\u2019`]{1,40})["\u201c\u201d'\u2018\u2019`]/;
// Also the "Nick (Real Name)" / "Real Name (Nick)" style: whichever side of the parentheses is a single word is a nickname key.
function nameKeys(name){const raw=String(name??""),out=new Set(),full=C.norm(raw);if(full)out.add(full);const q=QUOTED.exec(raw);if(q){const n=C.norm(q[1]);if(n)out.add(n);}
 const i=raw.indexOf("(");
 if(i>0){const before=raw.slice(0,i).trim(),inside=(/\(([^()]*)\)/.exec(raw)?.[1]??"").trim();
  for(const w of [before,inside])if(w&&!/\s/.test(w)){const n=C.norm(w);if(n)out.add(n);}}
 return [...out];}
// Exact normalized name -> players active in the window, with their latest team.
function recentIndex(records,names,beforeMs,days=90){
 const latest=new Map();
 for(const r of records){const t=dt(r.startAt);if(!(t<beforeMs)||t<beforeMs-days*DAY)continue;
  for(const p of r.players){const l=latest.get(p.playerId);if(!l||t>l.t)latest.set(p.playerId,{t,teamId:p.teamId});}}
 const idx=new Map();for(const [pid,l] of latest)for(const n of nameKeys(names.get(pid)))(idx.get(n)??idx.set(n,[]).get(n)).push({playerId:pid,teamId:l.teamId,lastMs:l.t});
 return idx;
}
function bindGame(offers,idx){
 const names=[...new Set(offers.map(o=>C.norm(o.player)).filter(Boolean))],hit=new Map();let ambiguous=0,missing=0;
 for(const n of names){const c=idx.get(n)??[];if(c.length===1)hit.set(n,c[0]);else if(c.length>1)ambiguous++;else missing++;}
 const teams=new Set([...hit.values()].map(h=>h.teamId));
 const base={names:names.length,hits:hit.size,ambiguous,missing,teamCount:teams.size,hit};
 if(hit.size<3||hit.size*2<names.length)return {status:"too_few_exact_names",...base};
 if(teams.size!==2)return {status:teams.size<2?"one_team_only":"more_than_two_teams",...base};
 const labelTeam=new Map();
 for(const o of offers){const h=hit.get(C.norm(o.player)),l=C.norm(o.team);if(!h||!l)continue;(labelTeam.get(l)??labelTeam.set(l,new Set()).get(l)).add(h.teamId);}
 for(const s of labelTeam.values())if(s.size!==1)return {status:"team_label_conflict",...base};
 const mapped=[...labelTeam.values()].map(s=>[...s][0]);if(new Set(mapped).size!==mapped.length)return {status:"team_label_conflict",...base};
 const [a,b]=[...teams];return {status:"bound",teams:[a,b],...base};
}
// Exact normalized source team label -> team ids that used it in the window. records keep their source ids; canon maps them.
function labelIndex(records,labels,canon,beforeMs,days=90){
 const idx=new Map();
 for(const r of records){const t=dt(r.startAt);if(!(t<beforeMs)||t<beforeMs-days*DAY)continue;
  for(const id of [r.team1Id,r.team2Id]){const l=C.norm(labels.get(TEAMS.labelKey(r.matchId,id)));if(l)(idx.get(l)??idx.set(l,new Set()).get(l)).add(canon(id));}}
 return idx;
}
// A game whose matched players all belong to one team: the opponent comes from the partner's opponent label or not at all.
// learned (optional): partner label -> teams, from learnedLabels; read only when the dataset has no team with the opponent label.
function bindOneTeam(offers,b,labels,learned){
 const own=new Set(),opp=new Set(),team=[...b.hit.values()][0].teamId,ownLabel=x=>labels.get(x)?.has(team)===true;
 for(const o of offers){own.add(C.norm(o.team));opp.add(C.norm(o.opponent));}
 const [x]=own,[y]=opp,out=reason=>({status:"one_team_only",reason,ownLabelMatches:own.size===1&&ownLabel(x)});
 if(own.size!==1||opp.size!==1||!x||!y)return out("label_missing_or_mixed");
 if(x===y)return out("same_label");
 const direct=labels.get(y),c=direct??learned?.get(y);if(!c)return out("opponent_label_not_found");
 if(c.size!==1)return out(direct?"opponent_label_ambiguous":"learned_label_ambiguous");
 const [other]=c;if(other===team)return out("opponent_is_same_team");
 return {status:direct?"bound_opponent_label":"bound_learned_label",teams:[team,other],ownLabelMatches:ownLabel(x)};
}
// Partner team label -> teams, learned only from frozen rows of games bound on two exact rosters. The label is the one the
// original capture (checked against its frozen digest) gave the matched player's own team. active: teams seen in the window.
async function learnedLabels(a,{canon,active,beforeMs,days=90}){
 const idx=new Map(),games=new Set(),stats={docs:0,captureMismatch:0,games:0,labels:0,ambiguous:0,inactiveTeamRows:0};
 for(let k=1;;k++){const p=await a.read(BASE+"/index/"+k+".json",{missingOk:true});if(!p)break;
  const raw=await a.read(JSON.parse(p.toString()).key,{missingOk:true});if(!raw)continue;
  const doc=JSON.parse(raw.toString()),rows=doc.rows.filter(r=>r.bp?.rule==="recent_team_rosters_exact_name"&&dt(r.startAt)>=beforeMs-days*DAY);if(!rows.length)continue;
  const cap=await a.read(doc.captureKey,{missingOk:true});if(!cap||sha(cap)!==doc.captureSha256){stats.captureMismatch++;continue;}
  stats.docs++;const offers=new Map(JSON.parse(cap.toString()).rows.map(o=>[o.projectionId,o]));
  for(const r of rows){const o=offers.get(r.projectionId),l=C.norm(o?.team);if(!l||o.providerGameId!==r.providerGameId||o.providerPlayerId!==r.providerPlayerId)continue;
   const team=canon(String(r.bp.teamId));if(!active.has(team)){stats.inactiveTeamRows++;continue;}
   games.add(r.providerGameId);(idx.get(l)??idx.set(l,new Set()).get(l)).add(team);}}
 stats.games=games.size;stats.labels=idx.size;stats.ambiguous=[...idx.values()].filter(x=>x.size>1).length;
 return {idx,stats};
}
// Diagnostic only, never used to bind: does any recent dataset label share all words of this label, or the reverse?
const words=s=>String(s??"").normalize("NFKD").replace(/[\u0300-\u036f]/g,"").toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
function hasSimilarLabel(label,recent){const w=words(label);return w.length>0&&recent.some(r=>w.every(x=>r.includes(x))||r.every(x=>w.includes(x)));}
// A team known from a single offered player who has not played for a month.
const staleSide=(b,t)=>b.teams.some(x=>{const h=[...b.hit.values()].filter(p=>p.teamId===x);return h.length===1&&t-h[0].lastMs>30*DAY;});
async function freeze(a,captureKey,{now=()=>new Date(),dry=false,history}={}){
 const report={kind:"esports_cs2_offer_freeze_v1",dry,capture:null,paidRequests:0,namesPrinted:0};
 if(!/^morning\/esports-partner-offers-v1\/\d{4}-\d{2}-\d{2}\/\d{4}-CS2\.json$/.test(captureKey??""))throw Error("invalid_capture_key");
 const raw=await a.read(captureKey,{missingOk:true});if(!raw){report.status="capture_missing";return report;}
 const cap=JSON.parse(raw.toString());if(cap.kind!=="restricted_partner_esports_offer_capture_v1"||cap.title!=="CS2")throw Error("capture_shape");
 const t=now().getTime(),{counts,offers}=C.supportedOffers(cap.rows);
 report.capture={capturedAt:cap.capturedAt,...counts,games:new Set(offers.map(o=>o.providerGameId)).size};
 const live=offers.filter(o=>dt(o.eventStartsAt)>t+MIN_LEAD);report.capture.startsAfterLead=live.length;
 if(!live.length){report.status="nothing_upcoming";return report;}
 const names=new Map(),teamLabels=new Map(),h=history??await K.readLatest(a,{names,teamLabels});if(!h){report.status="history_missing";return report;}
 const nm=history?history.names:names,prior=h.records.filter(r=>dt(r.startAt)<t),teams=TEAMS.resolve(prior,history?.teamLabels??teamLabels),recs=TEAMS.apply(prior,teams),newest=recs.reduce((m,r)=>Math.max(m,dt(r.startAt)),0);
 report.history={datasetVersion:h.manifest.datasetVersion,maps:recs.length,historyAsOf:newest?new Date(newest).toISOString():null,ageDays:newest?Math.round((t-newest)/DAY*10)/10:null,teamIdentity:{rule:TEAMS.RULE,...teams.counts}};
 if(!newest||t-newest>21*DAY){report.status="history_stale";return report;}
 const idx=recentIndex(recs,nm,t),labels=labelIndex(prior,history?.teamLabels??teamLabels,teams.canon,t),oneTeam={},similar={yes:0,no:0},games=new Map();let learned=null;for(const o of live)(games.get(o.providerGameId)??games.set(o.providerGameId,[]).get(o.providerGameId)).push(o);
 const status={},bindings=[];report.unbound=[];
 for(const os of games.values()){let b=bindGame(os,idx),rule="recent_team_rosters_exact_name";
  if(b.status==="bound"&&staleSide(b,t))b={...b,status:"one_stale_player_side"};
  if(b.status==="one_team_only"){let one=bindOneTeam(os,b,labels);
   if(one.reason==="opponent_label_not_found"){
    learned??=await learnedLabels(a,{canon:teams.canon,active:new Set(recs.filter(r=>dt(r.startAt)>=t-90*DAY).flatMap(r=>[r.team1Id,r.team2Id])),beforeMs:t});
    one=bindOneTeam(os,b,labels,learned.idx);
    if(one.reason==="opponent_label_not_found"){const src=history?.teamLabels??teamLabels;
     learned.recent??=[...new Set(prior.filter(r=>dt(r.startAt)>=t-90*DAY).flatMap(r=>[r.team1Id,r.team2Id].map(id=>src.get(TEAMS.labelKey(r.matchId,id)))))].map(words).filter(x=>x.length);
     similar[hasSimilarLabel(os[0].opponent,learned.recent)?"yes":"no"]++;}}
   const k=(one.reason??one.status)+(one.ownLabelMatches?"":"_own_label_differs");oneTeam[k]=(oneTeam[k]??0)+1;
   if(ONE_TEAM_RULES[one.status]){rule=ONE_TEAM_RULES[one.status];b={...b,...one};}}
  status[b.status]=(status[b.status]??0)+1;
  if(b.status!=="bound"&&!ONE_TEAM_RULES[b.status]){report.unbound.push({status:b.status,names:b.names,hits:b.hits,ambiguous:b.ambiguous,missing:b.missing,teams:b.teamCount});continue;}
  for(const o of os){const p=b.hit.get(C.norm(o.player));if(!p){status.offerPlayerNotMatched=(status.offerPlayerNotMatched??0)+1;continue;}
   const opp=b.teams.find(x=>x!==p.teamId);bindings.push({o,bp:{source:"kaggle:"+K.DATASET,rule,datasetVersion:h.manifest.datasetVersion,playerId:p.playerId,teamId:p.teamId,opponentId:opp}});}}
 report.binding={games:games.size,...status,boundOffers:bindings.length,oneTeam,...(learned?{learnedLabels:learned.stats,similarDatasetLabelNotUsed:similar}:{})};
 // Identity diagnostics (counts only, no names): partner names found among all dataset names regardless of activity
 // window, and the character shape of both name sets, to tell a naming-convention gap from a coverage gap.
 {const all=new Set([...nm.values()].flatMap(nameKeys)),pn=[...new Set(live.map(o=>C.norm(o.player)).filter(Boolean))];
  const shape=list=>{const v=[...list];return {n:v.length,withSpace:v.filter(x=>/\s/.test(x)).length,withDigit:v.filter(x=>/\d/.test(x)).length,withHyphen:v.filter(x=>/-/.test(x)).length,
   nonAscii:v.filter(x=>/[^\x00-\x7f]/.test(x)).length,quotedNick:v.filter(x=>QUOTED.test(x)).length,meanLength:v.length?Math.round(v.reduce((s,x)=>s+x.length,0)/v.length*10)/10:null};};
  const tok=new Map();for(const v of new Set(nm.values()))for(const t of String(v).split(/[\s()\[\]{}|\/,]+/).map(C.norm).filter(Boolean))tok.set(t,(tok.get(t)??0)+1);
  const tokens=[...new Set(nm.values())].map(v=>String(v).trim().split(/\s+/).length);
  report.identityDiagnostics={partnerNames:pn.length,foundAnyTime:pn.filter(x=>all.has(x)).length,foundRecent:pn.filter(x=>idx.has(x)).length,
   tokenPosition:(()=>{const pos={},pset=new Set(pn);for(const v of new Set(nm.values())){const parts=String(v).trim().split(/\s+/);parts.forEach((w,i)=>{const n=C.norm(w);if(!pset.has(n))return;
     const k="i"+i+"of"+parts.length+(/[()]/.test(w)?"_paren":"")+(/^[A-Z]/.test(w)?"_cap":"");pos[k]=(pos[k]??0)+1;});}return pos;})(),
   foundAsToken:pn.filter(x=>tok.has(x)).length,foundAsUniqueToken:pn.filter(x=>tok.get(x)===1).length,
   datasetTokensPerName:tokens.reduce((m,n)=>(m[Math.min(n,5)]=(m[Math.min(n,5)]??0)+1,m),{}),datasetParens:[...new Set(nm.values())].filter(v=>/[()]/.test(v)).length,
   datasetNameShape:shape(new Set(nm.values())),partnerNameShape:shape(new Set(live.map(o=>o.player).filter(Boolean)))};}
 const {docs,skipped}=toDocs(recs),matches=C.historyMatches(docs,[],t,SPORT),fit=C.fitState(matches,SPORT);
 report.history={...report.history,matches:fit.historyMatches,skipped,alpha:fit.alpha};
 const rows=[],c={alreadyFrozen:0,insufficientHistory:0,forecast:0};
 for(const {o,bp} of bindings){
  if(await a.read(BASE+"/offers/"+offerKey(o)+".json",{missingOk:true})){c.alreadyFrozen++;continue;}
  const modes=o.maps.map(()=>"cs2"),f=C.forecastOffer(fit,matches,{playerId:int(bp.playerId),opponentId:int(bp.opponentId),maps:o.maps,modes,line:o.line});
  if(f.status!=="forecast"){c.insufficientHistory++;continue;}
  rows.push({offerKey:offerKey(o),projectionId:o.projectionId,providerGameId:o.providerGameId,providerPlayerId:o.providerPlayerId,tier:o.tier??null,market:o.market,stat:"kills",maps:o.maps,line:o.line,
   startAt:o.eventStartsAt,lineUpdatedAt:o.lineUpdatedAt??null,capturedAt:cap.capturedAt,bp,modes,modeSource:"per_round_rate",forecast:f});}
 c.forecast=rows.length;report.forecasts=c;
 if(dry||!rows.length){report.status=dry?"dry_run":"nothing_to_freeze";report.written=0;return report;}
 const doc={kind:"restricted_esports_pregame_forecast_v1",sport:SPORT,platform:"PrizePicks",source:"partner-api.prizepicks.com",captureKey,captureSha256:sha(raw),forecastAt:new Date(t).toISOString(),
  modelRevision:revision(),identitySource:"Kaggle "+K.DATASET+" recent team rosters (exact name, one player each, exactly two teams, consistent team labels; or one team plus an exact opponent label or one learned from an earlier bound game, see bp.rule)",
  historyLicense:h.manifest.license,historyUpstreamSource:h.manifest.upstreamSource,history:report.history,rows};
 const bytes=Buffer.from(JSON.stringify(doc)+"\n"),key=BASE+"/"+cap.capturedAt.slice(0,10)+"/CS2-"+sha(bytes).slice(0,24)+".json";
 await immutable(a,key,bytes);const readbackAt=now().getTime();
 report.prospective=rows.filter(r=>dt(r.startAt)-readbackAt>=MIN_LEAD).length;report.retrospective=rows.length-report.prospective;
 let n=1;while(await a.read(BASE+"/index/"+n+".json",{missingOk:true}))n++;
 await immutable(a,BASE+"/index/"+n+".json",Buffer.from(JSON.stringify({key,at:new Date(readbackAt).toISOString()})+"\n"));
 for(const r of rows)await immutable(a,BASE+"/offers/"+r.offerKey+".json",Buffer.from(JSON.stringify({forecastKey:key})+"\n"));
 return Object.assign(report,{status:"frozen_immutable_readback_verified",key,digest:sha(bytes),readbackAt:new Date(readbackAt).toISOString(),written:1});
}
// The played match for a row: exactly one dataset match between the two bound teams starting within 12 hours of the offer.
// canon maps a source team id to its team; docs must use the same mapping.
function findMatch(row,docs,canon=x=>x){
 const pair=[int(canon(row.bp.teamId)),int(canon(row.bp.opponentId))].sort().join("|"),s=dt(row.startAt);
 const c=docs.filter(d=>[d.match.team1Id,d.match.team2Id].sort().join("|")===pair&&Math.abs(dt(d.match.datetime)-s)<=12*3600000);
 return c.length===1?c[0]:c.length>1?"ambiguous":null;
}
function settle(row,d,{now,asOf,canon=x=>x}){
 if(d==="ambiguous")return {status:"pending",reason:"ambiguous_match"};
 if(!d)return {status:"pending",reason:asOf>dt(row.startAt)+DAY?"match_absent_from_dataset_after_start":"dataset_not_yet_past_start"};
 // Without a series score a missing map cannot be told from an unplayed one, and map numbers are unverified.
 if(d.seriesScore===null)return {status:"pending",reason:"series_score_unknown"};
 let total=0;
 for(const n of row.maps){if(!d.games.some(g=>g.gameNum===n))return {status:"void",reason:"listed_map_not_played"};
  const p=d.players.find(x=>x.gameNum===n&&x.playerId===int(row.bp.playerId));if(!p)return d.games.some(g=>g.gameNum===n&&g.partial)?{status:"pending",reason:"player_missing_from_incomplete_map"}:{status:"void",reason:"player_not_on_every_listed_map"};
  if(p.teamId!==int(canon(row.bp.teamId)))return {status:"pending",reason:"player_team_changed"};total+=p.kills;}
 return {status:"graded",actual:total,outcome:total>row.line?"higher":total<row.line?"lower":"push",matchId:d.match.matchId};
}
// dry reports what would be graded and writes nothing.
async function grade(a,{now=()=>new Date(),history,dry=false}={}){
 const out={kind:"esports_cs2_offer_grading_v1",dry,at:now().toISOString(),forecastDocs:0,rows:0,prospective:0,retrospective:0,graded:{higher:0,lower:0,push:0},void:{},pending:{},written:0,partialWritten:0,partialRead:0,alreadyGraded:0,paidRequests:0,namesPrinted:0};
 const T=dt(out.at),teamLabels=new Map(),partial=[],read=history??await K.readLatest(a,{teamLabels,partial});if(!read){out.status="history_missing";return out;}
 // Settlement also reads maps with a missing player; forecasts above do not.
 const h={...read,records:[...read.records,...(history?.partial??partial)]};out.incompleteMapsRead=h.records.length-read.records.length;
 const teams=TEAMS.resolve(h.records,history?.teamLabels??teamLabels),{canon}=teams,{docs}=toDocs(TEAMS.apply(h.records,teams)),sourceIds=new Map(h.records.map(r=>[r.matchId,[r.team1Id,r.team2Id]]));
 out.teamIdentity={rule:TEAMS.RULE,...teams.counts};out.gradedUnderChangedTeamId=0;out.voidScopes={};const byMatch=(row)=>{const d=findMatch(row,docs,canon);return "offered "+row.maps.join("+")+", played "+(d?.games?.length??"?")+", best of "+(d?.bestOf??"?");};
 const asOf=h.records.reduce((m,r)=>Math.max(m,dt(r.startAt)),0);out.datasetVersion=h.manifest.datasetVersion;out.historyAsOf=asOf?new Date(asOf).toISOString():null;
 const scored=[],seen=new Set();
 for(let k=1;;k++){const p=await a.read(BASE+"/index/"+k+".json",{missingOk:true});if(!p)break;const ix=JSON.parse(p.toString());
  const gkey=BASE+"/grades/"+sha(Buffer.from(ix.key)).slice(0,32)+".json",prior=await a.read(gkey,{missingOk:true}),raw=await a.read(ix.key,{missingOk:true});if(!raw)continue;
  const doc=JSON.parse(raw.toString());out.forecastDocs++;const done=prior?new Map(JSON.parse(prior.toString()).results.map(r=>[r.offerKey,r])):null;if(done)out.alreadyGraded++;
  const results=[];
  for(const row of doc.rows){out.rows++;
   if(seen.has(row.offerKey)){results.push({offerKey:row.offerKey,status:"duplicate_excluded"});continue;}seen.add(row.offerKey);
   const prospective=dt(row.startAt)-dt(ix.at)>=MIN_LEAD;prospective?out.prospective++:out.retrospective++;
   let res=done?.get(row.offerKey);
   const partialArgs={base:BASE,sport:SPORT,forecastKey:ix.key,raw,row};
   if(!res){const prior=await PARTIAL.read(a,{...partialArgs,now:T});if(prior){res=prior.result;out.partialRead++;}}
   if(!res)res=dt(row.startAt)>T?{offerKey:row.offerKey,status:"pending",reason:"not_started"}:{offerKey:row.offerKey,...settle(row,findMatch(row,docs,canon),{now:T,asOf,canon}),source:"kaggle:"+K.DATASET,datasetVersion:h.manifest.datasetVersion,resolvedAt:out.at};
   if(res.status==="graded"&&res.resolvedAt===out.at){const ids=sourceIds.get(String(res.matchId))??[];res.teamIdentity={rule:TEAMS.RULE,changedTeamId:[row.bp.teamId,row.bp.opponentId].some(x=>!ids.includes(String(x)))};
    if(res.teamIdentity.changedTeamId)out.gradedUnderChangedTeamId++;}
   if(!dry&&!done&&prospective&&res.status==="graded"&&res.resolvedAt===out.at&&PARTIAL.identity(SPORT,row)&&await PARTIAL.write(a,{...partialArgs,result:res,gradedAt:out.at}))out.partialWritten++;
   results.push(res);
   if(res.status==="graded"){out.graded[res.outcome]++;scored.push({group:(prospective?"prospective":"retrospective")+":"+(row.tier??"unknown")+(SCORE_SUFFIX[row.bp.rule]??""),result:res,forecast:row.forecast});}
   else if(res.status==="void"){out.void[res.reason]=(out.void[res.reason]??0)+1;const k=byMatch(row);out.voidScopes[k]=(out.voidScopes[k]??0)+1;}else if(res.status==="pending")out.pending[res.reason]=(out.pending[res.reason]??0)+1;}
  if(!dry&&!done&&results.every(r=>["graded","void","duplicate_excluded"].includes(r.status))){await immutable(a,gkey,Buffer.from(JSON.stringify({kind:"restricted_esports_grade_v1",sport:SPORT,forecastKey:ix.key,gradedAt:out.at,results})+"\n"));out.written++;}
 }
 out.scores=C.score(scored);return out;
}
async function latestCapture(a,{now=()=>new Date(),hours=30}={}){
 const t=now().getTime();
 for(let m=0;m<=hours*60;m++){const p=Object.fromEntries(new Intl.DateTimeFormat("en-US",{timeZone:"America/Los_Angeles",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(new Date(t-m*60000)).map(x=>[x.type,x.value]));
  const key="morning/esports-partner-offers-v1/"+p.year+"-"+p.month+"-"+p.day+"/"+p.hour+p.minute+"-CS2.json";if(await a.read(key,{missingOk:true}))return key;}
 return null;
}
if(require.main===module)(async()=>{
 let [mode,key]=process.argv.slice(2);const a=archiveFrom(process.env);
 if(mode==="freeze"){if(key==="latest")key=await latestCapture(a);if(!key){console.log(JSON.stringify({kind:"esports_cs2_offer_freeze_v1",status:"no_recent_capture"}));return;}
  console.log(JSON.stringify(await freeze(a,key,{dry:process.argv.includes("--dry")})));}
 else if(mode==="grade")console.log(JSON.stringify(await grade(a,{dry:process.argv.includes("--dry")})));else throw Error("invalid_mode");
})().catch(e=>{console.error(JSON.stringify({status:"esports_cs2_offers_failed",reason:/^[a-z_]+$/.test(e?.message)?e.message:"unclassified"}));process.exitCode=1;});
module.exports={nameKeys,toDocs,recentIndex,labelIndex,bindGame,bindOneTeam,learnedLabels,hasSimilarLabel,freeze,findMatch,settle,grade,latestCapture,offerKey,BASE};
