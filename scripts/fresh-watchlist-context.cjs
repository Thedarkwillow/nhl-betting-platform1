"use strict";
// Use the same source and existing all-tier evaluator, then attach genuine
// newer lineup/workload and sportsbook inputs. Never promote or calibrate a
// research score. Raw source/packet stays in restricted R2.
const B=require("./fresh-watchlist-board.cjs"),dt=Date.parse,AGE=30*60000;
async function contextTrial(a,board,offers,events,hist){
 const all=require("./archived-all-tier-context.cjs");
 let prepared=null;
 const stats=await all.attach(a,board,offers,events,hist,{prepareContext:async(...args)=>(prepared=await all.prepare(...args))});
 if(!prepared||!offers.length)return stats;
 const at=board.observedAt,sport=board.sport,known=events.filter(e=>e.sport===sport&&dt(e.observedAt)<=dt(at));
 try{
  const A=require("./lineup-conditioned-receipts.cjs"),P=require("./lineup-position-history.cjs"),V=require("./collect-independent-nhl-preview.cjs");
  const [rp,pv,roleEvidence]=await Promise.all([
   sport==="NFL"?null:require("./morning-court-ice-role-shadow.cjs").readPacket(a,sport,at).catch(()=>null),
   sport==="NHL"?V.read(a,at).catch(()=>[]):[],
   sport==="NFL"?require("./collect-nfl-lineup-role-evidence.cjs").read(a,at).catch(()=>({claims:[]})):{claims:[]}
  ]);
  const position=await P.prepare(a,sport,at,rp,known,{includeNhlHistory:pv.length>0});
  const lineupClaims=A.bind({board,events:known,statusFn:prepared.availability,previewPackets:pv,previewLookup:V.lookup,roleEvidence,
   publishedFive:position.publishedFive??[],goalieClaims:position.goalieClaims??[],providerClaims:position.providerClaims??[]});
  const {ROOT,readDocs}=require("./build-current-prop-nfl-rush-context.cjs"),year=Number(board.date.slice(0,4));
  const nflDocs=sport==="NFL"?readDocs(ROOT,[year-1,year],{notAfter:at,allowMissing:true}):[];
  stats.lineupConditioned=A.attach(board,offers,prepared.history??hist,{...position,lineupClaims,qbRows:roleEvidence?.history?.doc?.rows??[],nflDocs});
 }catch{stats.lineupConditioned={status:"source_or_scoring_unavailable"};}
 try{
  const rows=await require("./read-propline-consensus.cjs").read(a,sport,at),{forOffer}=require("../src/propline-consensus.cjs");
  let matched=0;
  for(const o of offers){
   const q=forOffer(rows,o,at);if(!q)continue;
   o.fullContextSportsbook={kind:"exact_line_two_sided_sportsbook_consensus_v1",sport:o.sport,market:o.market,eventId:o.eventId,
    playerId:o.playerId,line:o.line,startAt:o.startAt,knownThrough:at,quotes:q.quotes,fit:null,
    fitStatus:"independent_same_score_market_tier_fit_required",researchOnly:true,approved:false,calibrated:false};matched++;
  }
  stats.sportsbook={source:"PropLine",matched,verifiedFit:0,paidRequests:0};
 }catch{stats.sportsbook={status:"source_unavailable",matched:0,verifiedFit:0,paidRequests:0};}
 return stats;
}
async function build(a,{now=Date.now,revision=process.env.GITHUB_SHA,load=B.load,evaluate=null,budgetMs=9*60000}={}){
 const started=now(),fresh=await load(a,new Date(started).toISOString());
 if(fresh.status!=="manifest_verified")return {status:fresh.status,inputs:[],stats:fresh.states};
 if(!/^[a-f0-9]{40}$/.test(revision??""))throw Error("fresh_model_revision");
 evaluate??=require("./multisport-board-model-intake.cjs").evaluate;
 const results=[],rows=[],states={...fresh.states},evidence={};
 const inputs=fresh.inputs;
 for(const x of inputs){
  if(now()-started>=budgetMs||now()-dt(x.r.observedAt)>=AGE){states[x.sport]="scoring_deadline";continue;}
  try{
   const z=await evaluate(a,x,new Date(now()).toISOString(),revision,{contextTrial});
   if(now()-dt(x.r.observedAt)>=AGE){states[x.sport]="scoring_expired";continue;}
   if(z.result?.status!=="evaluated"||z.result.sourceDigest!==x.r.sha256||z.result.observedAt!==x.r.observedAt||z.result.platform!==x.platform||z.result.sport!==x.sport||!Array.isArray(z.named))throw Error("fresh_result_contract");
   results.push(z.result);rows.push(...z.named);states[x.sport]="evaluated";
   const c=z.result.contextTrial??{};
   evidence[x.sport]={namedRows:z.named.length,lookups:c.eligible??0,lineupScored:c.lineupConditioned?.scored??0,
    lineupChanged:c.lineupConditioned?.changed??0,lineupMaxDelta:c.lineupConditioned?.maxDelta??0,
    sportsbookMatched:c.sportsbook?.matched??0,verifiedFits:c.sportsbook?.verifiedFit??0};
  }catch{states[x.sport]="model_or_archive_unverified";}
 }
 // Do not allow a superseded snapshot to post, even if within 30 minutes.
 const latest=await load(a,new Date(now()).toISOString());
 if(latest.status!=="manifest_verified"||latest.manifestDigest!==fresh.manifestDigest){
  return {status:"snapshot_superseded",inputs:[],stats:states};
 }
 const report={kind:"public_multisport_board_model_research_v1",generatedAt:new Date(now()).toISOString(),revision,results,rows,
  ownerApprovedDerivedPartnerPublication:true,researchOnly:true,modelApproved:false,calibrated:false,rawRowsPublished:0,paidRequests:0,movement:[]};
 return {status:"fresh_evaluated",manifestDigest:fresh.manifestDigest,inputs,report,stats:states,evidence};
}
// Isolate expensive historical scoring from ordinary Discord notices. A
// timeout never turns missing context into eligibility or kills alerts.
async function runBounded(a,{now=Date.now,load=B.load,runChild=null,timeout=8*60000}={}){
 const fs=require("node:fs"),path=require("node:path"),os=require("node:os");
 // Avoid starting the worker when there is no current verified board.
 const initial=await load(a,new Date(now()).toISOString());
 if(initial.status!=="manifest_verified")return {status:initial.status,inputs:[],stats:initial.states};
 if(!initial.inputs.length)return {status:"fresh_no_verified_offers",inputs:[],stats:initial.states};
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),"pn-watchlist-")),out=path.join(dir,"context.json");
 try{
  runChild??=p=>require("node:util").promisify(require("node:child_process").execFile)(process.execPath,[__filename,p],{timeout,killSignal:"SIGKILL",maxBuffer:1024*1024});
  await runChild(out);
  const z=JSON.parse(fs.readFileSync(out,"utf8"));
  if(z.status!=="fresh_evaluated")return {...z,inputs:[]};
  const latest=await load(a,new Date(now()).toISOString());
  if(latest.status!=="manifest_verified"||latest.manifestDigest!==z.manifestDigest)return {status:"snapshot_superseded",inputs:[],stats:z.stats};
  return {...z,inputs:latest.inputs};
 }catch{return {status:"scoring_timeout_or_unverified",inputs:[],stats:initial.states};}
 finally{fs.rmSync(dir,{recursive:true,force:true});}
}
if(require.main===module){
 const fs=require("node:fs"),f=process.argv[2];
 const a=require("./morning-board-identity-join.cjs").archiveFrom(process.env);
 build(a).then(({inputs,...result})=>fs.writeFileSync(f,JSON.stringify(result),{mode:0o600,flag:"wx"})).catch(()=>{process.exitCode=1;});
}
module.exports={build,contextTrial,runBounded};
