"use strict";
const {offerSideEvidence,effectEvidence}=require("../src/v5-confidence-audit.cjs");
// Near-game V5 rescore (development model; never frozen, never qualifies, never published as a pick).
// The 07:45/10:45 PT snapshot rarely sees availability context: context holds decide offers only within about
// 3 hours of the start. This job, after each context-hold run, takes today's archived snapshot rows that start in
// (clock+15 min, clock+3 h], keeps each row's archived V4 probability unchanged, applies the V5 layers from the
// latest held decisions read back before the clock, and archives the result write-once with its own readback clock.
// Nothing is recomputed for V1-V4, nothing is backdated, and morning snapshots are never modified.
const fs=require("node:fs"),path=require("node:path"),{createHash}=require("node:crypto");
const {archiveFrom,immutable}=require("./morning-board-identity-join.cjs");
const {dayClock}=require("./public-morning-readiness.cjs");
const PREFIX="morning/challenger-pregame-v1",dt=Date.parse,sha=b=>createHash("sha256").update(b).digest("hex");
const MODEL="v5_pregame",HORIZON=3*3600000,MIN_LEAD=15*60000;
const keyOf=x=>JSON.stringify([x.platform,x.offerId,x.asOf]);
// Full forecast identity. The short key above selects; this one must also agree before a frozen offer or a held
// decision is used for a snapshot row (handoff cg-20261225-role-parent-writer-identity).
const exactOf=x=>JSON.stringify([x.platform,x.offerId,x.asOf,x.sport,x.market,x.tier,x.line,dt(x.startAt)]);
const PERSON=["playerId","eventId","team","opponent"],personOf=g=>JSON.stringify(PERSON.map(f=>g[f]==null?null:String(g[f])));
// Frozen offers by short key; null when one key carries different bets or different players or games.
function freezeIndex(rows){
 const out=new Map();for(const r of rows){const k=keyOf(r),o=out.get(k);
  if(!out.has(k))out.set(k,r);else if(o&&(exactOf(o)!==exactOf(r)||personOf(o)!==personOf(r)))out.set(k,null);}
 return out;
}
// Reason a selected snapshot row may not be rescored, or null. Nothing is repaired or guessed.
function bindReason(x,g,d){
 if(g===undefined)return "missingOffer";
 if(g===null)return "freezeConflict";
 if(exactOf(g)!==exactOf(x))return "offerMismatch";
 if(d&&(d.sport!=null&&d.sport!==x.sport||d.market!=null&&d.market!==x.market||d.startAt!=null&&dt(d.startAt)!==dt(x.startAt)))return "decisionMismatch";
 return null;
}
// Pure selection: latest archived snapshot row per offer (snapshot read back before the clock), starting inside the
// horizon, with an archived V4 probability; secondary Odds API rows are excluded (no availability decisions).
function select(snaps,t0,horizon=HORIZON){
 const best=new Map();
 for(const s of snaps){if(!(dt(s.readbackAt)<=t0))continue;
  for(const x of s.rows??[]){const st=dt(x.startAt);if(x.secondarySource||!(st>t0+MIN_LEAD&&st<=t0+horizon)||!Number.isFinite(x.pHigher?.v4))continue;
   const k=keyOf(x),o=best.get(k);if(!o||dt(s.readbackAt)>dt(o.readbackAt))best.set(k,{row:x,readbackAt:s.readbackAt,snapshotKey:s.key??null});}}
 return [...best.values()];
}
// Latest decision per offer from hold documents read back before the clock.
function decisionsFrom(docs,t0){
 const hold=new Map();let used=0;
 for(const doc of docs){if(!(dt(doc.readbackAt)<=t0))continue;used++;
  for(const x of doc.decisions??[]){const k=keyOf(x),o=hold.get(k);if(!o||dt(doc.readbackAt)>dt(o.at))hold.set(k,{...x,at:doc.readbackAt});}}
 return {hold,used};
}
function weightsAt(root,t0){
 try{const e=JSON.parse(fs.readFileSync(path.join(root,"data/challenger-v5-evaluation.json"),"utf8"));if(dt(e.generatedAt)<t0)return {weights:e.development?.weights??{},weightsFrom:e.generatedAt};}catch{}
 return {weights:{},weightsFrom:null};
}
async function run(a,{now=()=>Date.now(),root=path.join(__dirname,".."),horizon=HORIZON}={}){
 const t0=process.env.V5_RESCORE_AT?dt(process.env.V5_RESCORE_AT):now();if(!Number.isFinite(t0))throw Error("rescore_clock_invalid");
 const S=require("./challenger-pregame-snapshot.cjs");
 if(S.protectedWindow(t0)&&!require("./context-holds.cjs").windowException(t0,process.env.CONTEXT_WINDOW_EXCEPTION,"followup"))return {status:"protected_window_skip"};
 const {date,hour}=dayClock(t0),at=new Date(t0).toISOString();
 const picked=select(await S.readSnapshots(a,date),t0,horizon);if(!picked.length)return {status:"no_rows_in_horizon",date};
 const {hold,used}=decisionsFrom(await require("./context-holds.cjs").readHolds(a,date).catch(()=>[]),t0);
 const withDecision=picked.filter(p=>hold.has(keyOf(p.row)));
 if(!withDecision.length)return {status:"no_decisions_in_horizon",date,rows:picked.length,holdDocs:used};
 // Offer rows (player and event identity) from today's verified freezes, joined on the exact offer key.
 const freezes=freezeIndex(await S.todaysRows(a,date)),usable=p=>!bindReason(p.row,freezes.get(keyOf(p.row)),hold.get(keyOf(p.row)));
 const V5=require("../src/challenger-v5-evaluation.cjs"),TA=require("../src/teammate-absence.cjs");
 const {finalsAsOfEachFreeze}=require("./evaluate-model-challengers.cjs"),{history}=require("./morning-paper-research.cjs");
 const gs=withDecision.filter(usable).map(p=>freezes.get(keyOf(p.row)));
 const finals=finalsAsOfEachFreeze(root,gs,at,history),tix=TA.index(finals),w=weightsAt(root,t0),weightsFrom=w.weightsFrom;
 let weights=w.weights;try{weights=V5.advanced.mergeReports(weights,JSON.parse(fs.readFileSync(path.join(root,"data/tier-challenger-research.json"),"utf8")),t0);}catch{}
 const advancedIndex=V5.advanced.historyIndex(finals),frozen=require("../src/model-challenger-evaluation.cjs");
 const pbp=await require("./v5-nfl-pbp-archive.cjs").load(a,gs);
 const nbaTracking=await require("./v5-nba-tracking-archive.cjs").load(a,gs,at);
 let frozenIndex=null,nhl=null;const propLine=await require("./v5-propline-context.cjs").lookup(a,gs,()=>at);
 // Confirmed lineups, scratches and starting goalies retained before this clock (exact IDs; an unreadable source adds nothing).
 const N=require("../src/near-game-lineup-evidence.cjs"),lineupRows=[],lineupSource={};
 for(const sport of new Set(gs.map(g=>g.sport)))try{const r=await require("./role-propline-archive-reader.cjs").read(a,sport,at);lineupRows.push(...r);lineupSource[sport]=r.length?"retained":"none";}catch{lineupSource[sport]="unreadable";}
 const F=require("./collect-free-lineups.cjs"),sportsHere=new Set(gs.map(g=>g.sport)),free=(await F.read(a,at).catch(()=>[])).filter(r=>sportsHere.has(r.sport)),allRows=F.fill(lineupRows,free);
 lineupSource.freeRows=free.length;lineupSource.freeRowsUsed=allRows.length-lineupRows.length;
 const lineups=N.index(allRows,at),merged=new Map(),recent=new Map();
 const regular=(team,id)=>{if(!recent.has(team))recent.set(team,TA.games(tix,team,at,10).map(([e])=>e));const m=tix.appear.get(id+"|"+team);return !!m&&recent.get(team).filter(e=>m.has(e)).length>=5;};
 const evidence=g=>{const k=keyOf(g);if(!merged.has(k))merged.set(k,N.merge(g,hold.get(k)??null,lineups,{regular}));return merged.get(k);};
 const decisions=g=>evidence(g).decision,sum={rows:0,abstained:0,injuryLayer:0,opponentLayer:0,underdogLayer:0,sportsbookLayer:0,missingOffer:0,identityRejected:{},changedFromV4:0,lineup:{source:lineupSource,teamConfirmed:0,opponentConfirmed:0,starter:0,newlyRuledOut:0,withAddedAbsence:0,resolvedQuestionable:0,opponentGoalieConfirmed:0},advancedCoverage:{},advancedChanged:0};
 const underdogPrice=V5.underdogPrices([...freezes.values()].filter(g=>g&&dt(g.asOf)<=t0));
 const sportsbook=await require("./v5-sportsbook-context.cjs").lookup(a,[date]).catch(()=>({forOffer:null}));
 const rows=[];
 for(const p of withDecision){const x=p.row,g=freezes.get(keyOf(x)),why=bindReason(x,g,hold.get(keyOf(x)));
  if(why){if(why==="missingOffer")sum.missingOffer++;else sum.identityRejected[why]=(sum.identityRejected[why]??0)+1;continue;}
  const p4=x.pHigher.v4,d=decisions(g),{lineup}=evidence(g),info=V5.infoFor(g,null,decisions);let lay={selfOut:false,injury:null,opponent:null};
  if(info){try{lay=V5.layerInputs(g,tix,finals,info,{},p4);}catch{}}
  const abstain=lay.selfOut||!!(d&&/^(out|inactive|doubtful|news_ruled_out)$/i.test(d.injuryStatus??""))||!!lineup?.otherGoalieStarts;
  if(lineup){const c=sum.lineup;if(lineup.teamConfirmed)c.teamConfirmed++;if(lineup.opponentConfirmed)c.opponentConfirmed++;if(/^start/.test(lineup.role??""))c.starter++;if(lineup.newlyRuledOut)c.newlyRuledOut++;
   if(lineup.addedTeammatesOut||lineup.addedOpponentsOut)c.withAddedAbsence++;if(lineup.resolvedQuestionable)c.resolvedQuestionable++;if(lineup.opponentGoalie)c.opponentGoalieConfirmed++;}
  const previouslyFrozen=x.v5Inputs?.advancedRevision===V5.advanced.REV&&x.v5Inputs.advanced;
  if(!previouslyFrozen&&!frozenIndex)frozenIndex=frozen.indexHistory(finals);
  if(!previouslyFrozen&&g.sport==="NHL"&&!nhl)nhl=require("../src/nhl-context-v4.cjs").buildNhlContext(finals);
  const advanced=previouslyFrozen?{...previouslyFrozen}:V5.advanced.inputs(g,frozen.challengers(g,frozenIndex),advancedIndex,{nhl,nflPbp:pbp.forOffer,nbaTracking:nbaTracking.forOffer,nbaAvailability:decisions}),researchProfile=previouslyFrozen?x.v5Inputs.researchProfile:V5.advanced.profile(g,advancedIndex),q=propLine.forOffer(g);
  delete advanced.propLineConsensus;
  if(Number.isFinite(q?.probabilityHigher))advanced.propLineConsensus=q.probabilityHigher;
  for(const name of Object.keys(advanced))sum.advancedCoverage[name]=(sum.advancedCoverage[name]??0)+1;
  const underdog=g.tier==="standard"?underdogPrice(g):null;if(Number.isFinite(underdog))sum.underdogLayer++;
  const quoted=g.tier==="standard"?sportsbook.forOffer?.(g)??null:null;if(Number.isFinite(quoted))sum.sportsbookLayer++;
  const neutral=V5.combineV5(p4,{injury:lay.injury,opponent:lay.opponent,underdog,sportsbook:quoted},weights,abstain);
  const context={injury:lay.injury,opponent:lay.opponent,underdog,sportsbook:quoted,offer:g,advanced};
  const v=V5.combineV5(p4,context,weights,abstain);
  const scoreWithout=effectEvidence(context,v,c=>V5.combineV5(p4,c,weights,abstain));
  if(Number.isFinite(v)&&Math.abs(v-neutral)>1e-9)sum.advancedChanged++;
  sum.rows++;if(abstain)sum.abstained++;if(Number.isFinite(lay.injury))sum.injuryLayer++;if(Number.isFinite(lay.opponent))sum.opponentLayer++;
  if(Number.isFinite(v)&&Math.abs(v-p4)>1e-9)sum.changedFromV4++;
  rows.push({platform:x.platform,sport:x.sport,market:x.market,tier:x.tier,offerId:x.offerId,asOf:x.asOf,startAt:x.startAt,line:x.line,
   // As issued in the frozen offer; absent values stay absent.
   ...Object.fromEntries(PERSON.filter(f=>g[f]!=null).map(f=>[f,g[f]])),...offerSideEvidence(g),
   pHigher:Number.isFinite(v)?{[MODEL]:Math.round(v*1e5)/1e5}:{},v4Archived:p4,snapshotReadbackAt:p.readbackAt,
   v5Inputs:{researchProfile,scoreWithout,advancedRevision:V5.advanced.REV,advanced,propLine:q?{bookCount:q.bookCount,observedAt:q.observedAt,quoteDigests:q.quotes.map(x=>x.digest)}:null,abstain,lineup,decisionAt:d?.at??null,injuryStatus:d?.injuryStatus??null,teammatesOut:info?.teammatesOut?.length??0,opponentOut:info?.opponentOut?.length??0,
    injury:lay.injury==null?null:Math.round(lay.injury*1e5)/1e5,opponent:lay.opponent==null?null:Math.round(lay.opponent*1e5)/1e5,underdog:underdog==null?null:Math.round(underdog*1e5)/1e5,sportsbook:quoted==null?null:Math.round(quoted*1e5)/1e5}});}
 // Rows must still start 15+ minutes after this archive is written.
 sum.propLine=propLine.diagnostics;sum.nflPbp=pbp.diagnostics;sum.nbaTracking=nbaTracking.diagnostics;
 const done=now(),out=rows.filter(r=>dt(r.startAt)>done+MIN_LEAD);
 if(!out.length)return {status:"no_rows_after_scoring",date,...sum};
 const revision=require("./evaluate-challenger-v5.cjs").revision(root);
 const doc=Buffer.from(JSON.stringify({kind:"restricted_v5_pregame_rescore_v1",date,clock:at,completedAt:new Date(done).toISOString(),
  revisions:{[MODEL]:revision},rule:"development (not frozen): archived V4 probability blended with availability layers from held decisions and confirmed lineups read back before the clock; weights fitted on earlier slates; abstains when ruled out",
  weights,weightsFrom,summary:{...sum,holdDocs:used},rows:out})+"\n");
 const key=PREFIX+"/"+date+"/v5-pregame/"+hour+"-"+sha(doc).slice(0,16)+".json";await immutable(a,key,doc);
 const readbackAt=new Date(now()).toISOString();
 for(let i=0;i<500;i++)if(await a.putIfAbsent(PREFIX+"/"+date+"/v5-pregame-index/"+i+".json",Buffer.from(JSON.stringify({key,digest:sha(doc),readbackAt})+"\n")))break;
 return {status:"v5_pregame_archived",date,archived:out.length,...sum,holdDocs:used,weightsFrom,readbackAt};
}
// Rescore documents as snapshot-shaped records for qualification (verified digest; readback clock from the index).
async function readRescores(a,date){
 const out=[];for(let i=0;i<500;i++){const b=await a.read(PREFIX+"/"+date+"/v5-pregame-index/"+i+".json",{missingOk:true});if(!b)break;
  const x=JSON.parse(b),d=await a.read(x.key,{missingOk:true});if(d&&sha(d)===x.digest)out.push({...JSON.parse(d),key:x.key,readbackAt:x.readbackAt});}
 return out;
}
if(require.main===module)run(archiveFrom(process.env)).then(r=>console.log(JSON.stringify(r))).catch(e=>{
 console.error(JSON.stringify({status:"v5_pregame_failed",reason:/^[a-z_]+$/.test(e?.message)?e.message:"unclassified",errorClass:e?.name??null}));process.exitCode=1;});
module.exports={run,select,decisionsFrom,freezeIndex,bindReason,readRescores,MODEL};


