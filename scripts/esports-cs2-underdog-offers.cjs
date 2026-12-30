"use strict";
// CS2 kill offers of the archived Underdog morning boards, bound to Kaggle CS2 players. The boards were captured every day,
// but their only binder needs a BreakingPoint CS2 fixture and found none (138 of 138 offers unbound, run 52644850995), so no
// Underdog CS2 offer had a forecast. This script reuses the PrizePicks CS2 pipeline (scripts/esports-cs2-offers.cjs) for
// history, exact names, team identity, model and settlement, and leaves that file and its archive untouched:
//  - Underdog names no team per player. A game binds only when at least 3 names (and at least half) each equal one recent
//    dataset player, they play for exactly two teams, each side has at least 2 of them, and neither matchup label belongs to
//    some other recent dataset team (rule RULE). How many labels equal a bound team's own label is kept in every row;
//  - own archive BASE. Platform, tier and multipliers are kept, and Standard is never pooled with alternates;
//  - one forecast per offer id and line, with the tier it had first;
//  - replay is research only: it rebuilds what would have been forecast from archived boards at their own clock, with matches
//    at least LAG before that clock (the dataset runs about a week late), and settles it. It writes nothing and its rows are
//    never prospective forecasts.
// Counts and aggregate scores only; names stay in memory.
const crypto=require("node:crypto"),fs=require("node:fs"),path=require("node:path");
const {archiveFrom,immutable,sha}=require("./morning-board-identity-join.cjs");
const {nativeScheduled}=require("./multisport-board-model-intake.cjs");
const {offerOf}=require("./esports-binding-manifest.cjs");
const K=require("./collect-kaggle-cs2.cjs"),P=require("./esports-cs2-offers.cjs"),C=require("../src/esports-cod-offers.cjs"),TEAMS=require("../src/esports-cs2-team-identity.cjs");
const BASE="morning/esports-cs2-underdog-forecast-v1",SPORT="CS2",RULE="underdog_two_team_rosters_exact_name_2_per_side",dt=Date.parse,DAY=86400000,MIN_LEAD=15*60000,LAG=7*DAY,SLOTS=["06","09"];
const FILES=["src/esports-cod-offers.cjs","src/esports-kill-model.cjs","src/esports-cs2-team-identity.cjs","scripts/esports-cs2-offers.cjs","scripts/collect-kaggle-cs2.cjs","scripts/esports-binding-manifest.cjs","src/underdog-original-market-scope.cjs","scripts/esports-cs2-underdog-offers.cjs"];
const revision=()=>crypto.createHash("sha256").update(Buffer.concat(FILES.map(f=>fs.readFileSync(path.join(__dirname,"..",f))))).digest("hex");
const offerKey=o=>sha(Buffer.from([SPORT,"Underdog",o.offerId,o.line].join("|"))).slice(0,32);
const int=s=>{const n=Number(s);return Number.isSafeInteger(n)?n:null;};
const bump=(o,k,n=1)=>{o[k]=(o[k]??0)+n;};
const label=s=>C.norm(TEAMS.label(s));
// Archived board rows -> kill offers in the shape the shared binder and model read.
function boardOffers(board){
 const c={rows:0,headshotsOrOther:0,noLine:0,noStart:0,noMatchup:0,supported:0},offers=[];
 for(const r of board.d.rows??[]){if(!r?.native)continue;c.rows++;
  const o=offerOf(r,board.r.observedAt,SPORT);
  if(o.market!=="kills"||!Array.isArray(o.maps)||!o.maps.length){c.headshotsOrOther++;continue;}
  const line=o.threshold===null||o.threshold===""?NaN:Number(o.threshold);if(!Number.isFinite(line)){c.noLine++;continue;}
  if(!Number.isFinite(dt(o.startAt))){c.noStart++;continue;}
  const sides=o.matchup?.sides;if(!o.providerEventId||!Array.isArray(sides)||sides.length!==2){c.noMatchup++;continue;}
  c.supported++;offers.push({offerId:o.offerId,providerGameId:o.providerEventId,providerPlayerId:o.providerPlayerId,player:o.playerLabel,stat:"kills",market:"kills",maps:o.maps,line,tier:o.tier,variant:o.variant,
   sides,eventStartsAt:o.startAt,lineUpdatedAt:r.native.updatedAt??null});}
 return {counts:c,offers};
}
function bindGame(offers,idx,labels){
 const b=P.bindGame(offers,idx);if(b.status!=="bound")return b;
 const perTeam=new Map();for(const h of b.hit.values())perTeam.set(h.teamId,(perTeam.get(h.teamId)??0)+1);
 if([...perTeam.values()].some(n=>n<2))return {...b,status:"one_player_side"};
 // A label that no recent dataset team uses proves nothing either way. One used only by other teams contradicts the binding.
 const own=[];
 for(const s of offers[0].sides){const t=labels.get(label(s));if(!t)continue;const mine=b.teams.filter(x=>t.has(x));
  if(!mine.length)return {...b,status:"matchup_label_is_another_team"};if(mine.length===1)own.push(mine[0]);}
 if(own.length===2&&own[0]===own[1])return {...b,status:"matchup_labels_same_team"};
 return {...b,labelsMatched:own.length};
}
// Everything that started strictly before knownTo, for a board at t. src: {manifest,records,names,teamLabels}.
function context(src,t,knownTo=t){
 const prior=src.records.filter(r=>dt(r.startAt)<knownTo),teams=TEAMS.resolve(prior,src.teamLabels),recs=TEAMS.apply(prior,teams),newest=recs.reduce((m,r)=>Math.max(m,dt(r.startAt)),0),labels=new Map();
 for(const r of prior){if(dt(r.startAt)<t-90*DAY)continue;for(const id of [r.team1Id,r.team2Id]){const l=label(src.teamLabels.get(TEAMS.labelKey(r.matchId,id)));if(l)(labels.get(l)??labels.set(l,new Set()).get(l)).add(teams.canon(id));}}
 return {recs,newest,labels,idx:P.recentIndex(recs,src.names,t)};
}
const model=(recs,t)=>{const matches=C.historyMatches(P.toDocs(recs).docs,[],t,SPORT);return {matches,fit:C.fitState(matches,SPORT)};};
function bindBoard(live,ctx){
 const games=new Map(),status={games:0},bindings=[];
 for(const o of live)(games.get(o.providerGameId)??games.set(o.providerGameId,[]).get(o.providerGameId)).push(o);
 for(const os of games.values()){status.games++;
  if(new Set(os.map(o=>JSON.stringify([o.sides,o.eventStartsAt]))).size!==1){bump(status,"event_fields_vary");continue;}
  const b=bindGame(os,ctx.idx,ctx.labels);bump(status,b.status);if(b.status!=="bound")continue;bump(status,"labelsMatched"+b.labelsMatched);
  for(const o of os){const p=b.hit.get(C.norm(o.player));if(!p){bump(status,"offerPlayerNotMatched");continue;}
   bindings.push({o,bp:{source:"kaggle:"+K.DATASET,rule:RULE,labelsMatched:b.labelsMatched,playerId:p.playerId,teamId:p.teamId,opponentId:b.teams.find(x=>x!==p.teamId)}});}}
 status.boundOffers=bindings.length;return {status,bindings};
}
function forecastRow({o,bp},m,board,datasetVersion){
 const modes=o.maps.map(()=>"cs2"),f=C.forecastOffer(m.fit,m.matches,{playerId:int(bp.playerId),opponentId:int(bp.opponentId),maps:o.maps,modes,line:o.line});
 if(f.status!=="forecast")return null;
 return {offerKey:offerKey(o),offerId:o.offerId,providerGameId:o.providerGameId,providerPlayerId:o.providerPlayerId,tier:o.tier,variant:o.variant,market:"kills",stat:"kills",maps:o.maps,line:o.line,
  startAt:o.eventStartsAt,lineUpdatedAt:o.lineUpdatedAt,capturedAt:board.r.observedAt,bp:{...bp,datasetVersion},modes,modeSource:"per_round_rate",forecast:f};
}
async function readHistory(a,partial=null){
 const names=new Map(),teamLabels=new Map(),h=await K.readLatest(a,{names,teamLabels,partial});return h?{manifest:h.manifest,records:h.records,names,teamLabels}:null;
}
const ptDate=t=>new Intl.DateTimeFormat("en-CA",{timeZone:"America/Los_Angeles",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date(t));
async function boards(a,date,at,invalid={n:0}){
 const out=[];for(const slot of SLOTS)try{const x=await nativeScheduled(a,date,slot,SPORT,at);if(x)out.push(x);}catch{invalid.n++;}
 return out.sort((p,q)=>dt(p.r.observedAt)-dt(q.r.observedAt));
}
// Freeze the newest Underdog board of the current Pacific date. A board is worked through once per dataset version and code revision.
async function freeze(a,{now=()=>new Date(),dry=false,history,load=boards}={}){
 const t=now().getTime(),report={kind:"esports_cs2_underdog_freeze_v1",dry,date:ptDate(t),paidRequests:0,namesPrinted:0,written:0};
 const invalid={n:0},board=(await load(a,report.date,new Date(t).toISOString(),invalid)).pop();if(invalid.n)report.invalidBoards=invalid.n;
 if(!board){report.status="no_board_today";return report;}
 const {counts,offers}=boardOffers(board),live=offers.filter(o=>dt(o.eventStartsAt)>t+MIN_LEAD);
 report.board={observedAt:board.r.observedAt,...counts,startsAfterLead:live.length};
 if(!live.length){report.status="nothing_upcoming";return report;}
 const last=history?history.manifest.datasetVersion:await latestVersion(a);if(last===null){report.status="history_missing";return report;}
 const rev=revision(),marker=BASE+"/boards/"+sha(Buffer.from([board.r.sha256,last,rev].join("|"))).slice(0,32)+".json";
 if(!dry&&await a.read(marker,{missingOk:true})){report.status="board_already_processed";return report;}
 const src=history??await readHistory(a);if(!src){report.status="history_missing";return report;}
 if(src.manifest.datasetVersion!==last){report.status="history_changed_during_run";return report;}
 const ctx=context(src,t);
 report.history={datasetVersion:last,maps:ctx.recs.length,historyAsOf:ctx.newest?new Date(ctx.newest).toISOString():null,ageDays:ctx.newest?Math.round((t-ctx.newest)/DAY*10)/10:null};
 if(!ctx.newest||t-ctx.newest>21*DAY){report.status="history_stale";return report;}
 const {status,bindings}=bindBoard(live,ctx);report.binding=status;
 const rows=[],c=report.forecasts={alreadyFrozen:0,duplicateOffer:0,insufficientHistory:0,forecast:0},seen=new Set(),m=bindings.length?model(ctx.recs,t):null;
 for(const b of bindings){const k=offerKey(b.o);if(seen.has(k)){c.duplicateOffer++;continue;}seen.add(k);
  if(await a.read(BASE+"/offers/"+k+".json",{missingOk:true})){c.alreadyFrozen++;continue;}
  const row=forecastRow(b,m,board,last);if(row)rows.push(row);else c.insufficientHistory++;}
 c.forecast=rows.length;c.tiers=rows.reduce((o,r)=>(bump(o,r.tier),o),{});
 if(dry){report.status="dry_run";return report;}
 const done=()=>immutable(a,marker,Buffer.from(JSON.stringify({kind:"underdog_cs2_board_processed_v1",boardSha256:board.r.sha256,datasetVersion:last,modelRevision:rev})+"\n"));
 if(!rows.length){await done();report.status="nothing_to_freeze";return report;}
 const doc={kind:"restricted_esports_pregame_forecast_v1",sport:SPORT,platform:"Underdog",source:board.d.source,boardSha256:board.r.sha256,boardObservedAt:board.r.observedAt,forecastAt:new Date(t).toISOString(),modelRevision:rev,
  identitySource:"Kaggle "+K.DATASET+" recent team rosters ("+RULE+")",historyLicense:src.manifest.license,historyUpstreamSource:src.manifest.upstreamSource,history:{...report.history,alpha:m.fit.alpha},rows};
 const bytes=Buffer.from(JSON.stringify(doc)+"\n"),key=BASE+"/"+report.date+"/CS2-"+sha(bytes).slice(0,24)+".json";
 await immutable(a,key,bytes);const readbackAt=now().getTime();
 report.prospective=rows.filter(r=>dt(r.startAt)-readbackAt>=MIN_LEAD).length;report.retrospective=rows.length-report.prospective;
 let n=1;while(await a.read(BASE+"/index/"+n+".json",{missingOk:true}))n++;
 await immutable(a,BASE+"/index/"+n+".json",Buffer.from(JSON.stringify({key,at:new Date(readbackAt).toISOString()})+"\n"));
 for(const r of rows)await immutable(a,BASE+"/offers/"+r.offerKey+".json",Buffer.from(JSON.stringify({forecastKey:key})+"\n"));
 await done();
 return Object.assign(report,{status:"frozen_immutable_readback_verified",digest:sha(bytes),readbackAt:new Date(readbackAt).toISOString(),written:1});
}
async function latestVersion(a){let n=1,last=null;for(;;n++){const p=await a.read(K.BASE+"/index/"+n+".json",{missingOk:true});if(!p)return last;last=JSON.parse(p.toString()).datasetVersion;}}
// The PrizePicks CS2 grader, pointed at this archive: only its own prefix is redirected, dataset reads pass through.
function underdogArchive(a){const to=k=>k.startsWith(P.BASE+"/")?BASE+k.slice(P.BASE.length):k;return {read:(k,o)=>a.read(to(k),o),putIfAbsent:(k,b)=>a.putIfAbsent(to(k),b)};}
async function grade(a,opts={}){return {...await P.grade(underdogArchive(a),opts),kind:"esports_cs2_underdog_grading_v1"};}
// Read-only research over archived boards from..to (Pacific dates).
async function replay(a,from,to,{history,partial=[],load=boards,now=()=>new Date()}={}){
 const days=[];for(let d=dt(from+"T00:00:00Z");d<=dt(to+"T00:00:00Z");d+=DAY)days.push(new Date(d).toISOString().slice(0,10));
 if(!days.length||days.length>31)throw Error("invalid_range");
 const out={kind:"esports_cs2_underdog_replay_v1",researchOnly:true,written:0,historyLagDays:LAG/DAY,from,to,boards:0,offers:0,binding:{},rows:0,insufficientHistory:0,repeatedOffer:0,graded:{higher:0,lower:0,push:0},void:{},pending:{},paidRequests:0,namesPrinted:0};
 const src=history??await readHistory(a,partial);if(!src){out.status="history_missing";return out;}
 out.datasetVersion=src.manifest.datasetVersion;
 const all=[...src.records,...partial],teams=TEAMS.resolve(all,src.teamLabels),{docs}=P.toDocs(TEAMS.apply(all,teams)),asOf=all.reduce((m,r)=>Math.max(m,dt(r.startAt)),0),at=now().getTime(),seen=new Set(),scored=[],matches=new Set(),invalid={n:0};
 const list=(await Promise.all(days.map(d=>load(a,d,new Date(at).toISOString(),invalid)))).flat();out.invalidBoards=invalid.n;
 for(const board of list){const t=dt(board.r.readbackAt),live=boardOffers(board).offers.filter(o=>dt(o.eventStartsAt)>t+MIN_LEAD);out.boards++;out.offers+=live.length;
  const fresh=live.filter(o=>!seen.has(offerKey(o)));out.repeatedOffer+=live.length-fresh.length;if(!fresh.length)continue;
  const ctx=context(src,t,t-LAG),{status,bindings}=bindBoard(live,ctx);for(const [k,v] of Object.entries(status))bump(out.binding,k,v);
  const open=bindings.filter(b=>!seen.has(offerKey(b.o)));if(!open.length)continue;const m=model(ctx.recs,t);
  for(const b of open){const k=offerKey(b.o);if(seen.has(k))continue;seen.add(k);
   const row=forecastRow(b,m,board,src.manifest.datasetVersion);if(!row){out.insufficientHistory++;continue;}out.rows++;
   const res=P.settle(row,P.findMatch(row,docs,teams.canon),{now:at,asOf,canon:teams.canon});
   if(res.status!=="graded"){bump(out[res.status],res.reason);continue;}
   out.graded[res.outcome]++;matches.add(res.matchId);scored.push({group:"replay:"+row.tier,result:res,forecast:row.forecast});
   if(row.tier==="Standard")scored.push({group:"replay:Standard:labelsMatched"+row.bp.labelsMatched,result:res,forecast:row.forecast});}}
 out.gradedMatches=matches.size;out.scores=C.score(scored);out.status="complete";return out;
}
// The 05:50-07:40 and 08:50-10:40 Pacific capture windows stay free of writes.
function protectedWindow(d){const [h,m]=new Intl.DateTimeFormat("en-GB",{timeZone:"America/Los_Angeles",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).format(d).split(":").map(Number),x=h*60+m;return x>=350&&x<=460||x>=530&&x<=640;}
if(require.main===module)(async()=>{
 const [mode,...rest]=process.argv.slice(2),dry=rest.includes("--dry"),a=archiveFrom(process.env),day=/^\d{4}-\d{2}-\d{2}$/;let r;
 if(!dry&&["freeze","grade"].includes(mode)&&protectedWindow(new Date())){console.log(JSON.stringify({status:"protected_morning_window"}));return;}
 if(mode==="freeze")r=await freeze(a,{dry});else if(mode==="grade")r=await grade(a,{dry});
 else if(mode==="replay"&&day.test(rest[0]??"")&&day.test(rest[1]??""))r=await replay(a,rest[0],rest[1]);else throw Error("invalid_mode");
 console.log(JSON.stringify(r));
})().catch(e=>{console.error(JSON.stringify({status:"esports_cs2_underdog_failed",reason:/^[a-z_]+$/.test(e?.message)?e.message:"unclassified"}));process.exitCode=1;});
module.exports={BASE,RULE,boardOffers,bindGame,context,freeze,grade,replay,offerKey,underdogArchive,protectedWindow};
