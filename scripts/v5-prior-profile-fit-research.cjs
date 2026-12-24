"use strict";
// Called from the existing qualification reader, with its already verified
// immutable parent snapshots and official-grade rows. No extra grade scan,
// paid calls, writes or publication. A bounded or corrupt read fails closed.
const {createHash}=require("node:crypto");
const P=require("./v5-prior-profile-evidence.cjs"),F=require("../src/v5-prior-profile-fit-research.cjs");
const ROOT="morning/v5-prior-profile-evidence-v1",dt=Date.parse,DAY=86400000;
const sha=b=>createHash("sha256").update(b).digest("hex"),hash=x=>/^[a-f0-9]{64}$/.test(x??"");
const day=n=>new Date(n).toISOString().slice(0,10);
async function run(a,snapshots,grades,{now=Date.now(),days=46,maxReads=12000,readNba,readNhl}={}){
 if(!Number.isFinite(now)||!Number.isSafeInteger(days)||days<1||days>46||!Number.isSafeInteger(maxReads)||maxReads<1||maxReads>12000)throw Error("profile_fit_budget");
 readNba??=require("./research-nba-reconciled-fouls.cjs").readTeam;
 readNhl??=require("./audit-nhl-shot-quality-context.cjs").readProfiles;
 let reads=0,documents=0,rows=0,unsupported=0,outsideAuditClockDocuments=0,stage="index_read";const verified=[],cache=new Map();
 const fixedErrors=new Set(["profile_fit_read_budget","profile_index_contract","profile_payload_digest","profile_payload_contract","foul_team_clock","foul_team_index_contract","foul_profile_digest","foul_profile_contract","foul_profile_source","foul_profile_team_missing","foul_profile_rate","shot_profile_clock","shot_profile_index_contract","shot_profile_digest","shot_profile_contract","shot_profile_team","shot_profile_source","shot_profile_player","shot_profile_defense","r2_transport_failed","r2_read_denied","r2_invalid_key","r2_object_too_large"]);
 const arc={read:async(k,opts)=>{if(++reads>maxReads)throw Error("profile_fit_read_budget");return a.read(k,opts);}};
 const report=(status,extra={})=>({kind:"v5_prior_profile_factor_research_v1",researchOnly:true,modelApproved:false,status,reads,documents,rows,verifiedRows:verified.length,unsupported,outsideAuditClockDocuments,...extra});
 try{
  for(let d=0;d<days;d++){
   const date=day(now-d*DAY);
   for(let i=0;i<500;i++){
    stage="index_read";const raw=await arc.read(ROOT+"/"+date+"/index/"+i+".json",{missingOk:true});if(!raw)break;
    stage="index_contract";const p=JSON.parse(raw);
    if(p.kind!=="restricted_v5_prior_profile_index_v1"||!hash(p.digest)||p.key!==ROOT+"/"+date+"/"+p.digest+".json"||typeof p.readbackAt!=="string"||!Number.isFinite(dt(p.readbackAt)))throw Error("profile_index_contract");
    // Qualification has a frozen audit clock but archive producers may append
    // while the long report runs. A structurally valid later pointer is not
    // eligible evidence; do not read its payload or abort the earlier cohort.
    // Malformed pointers and every earlier payload still fail closed.
    if(dt(p.readbackAt)>=now){outsideAuditClockDocuments++;continue;}
    stage="payload_read";const b=await arc.read(p.key,{missingOk:true});if(!b||sha(b)!==p.digest)throw Error("profile_payload_digest");
    stage="payload_contract";const x=JSON.parse(b);documents++;
    if(x.kind!=="restricted_v5_prior_profile_evidence_v1"||x.researchOnly!==true||x.modelApproved!==false||x.featureOnly!==true||!Array.isArray(x.rows)||
     !(dt(x.captureAt)<=dt(x.completedAt)&&dt(x.completedAt)<=dt(p.readbackAt))||day(dt(x.captureAt))!==date)throw Error("profile_payload_contract");
    for(const r of x.rows){
     rows++;
     if(!(dt(p.readbackAt)<dt(r.startAt)-900000)){unsupported++;continue;}
     if(!["NBA","NHL"].includes(r.sport)){unsupported++;continue;}
     const k=JSON.stringify([r.sport,r.sport==="NBA"?r.team:null,x.captureAt]);
     stage=r.sport==="NBA"?"nba_feature_source_replay":"nhl_feature_source_replay";
     if(!cache.has(k))cache.set(k,r.sport==="NBA"?await readNba(arc,r.team,x.captureAt):await readNhl(arc,x.captureAt));
     stage="feature_reconciliation";const src=cache.get(k),expected=P.feature(r,x.captureAt,r.sport==="NBA"?src:null,r.sport==="NHL"?src:null);
     if(!expected||JSON.stringify(expected)!==JSON.stringify(r.feature)){unsupported++;continue;}
     verified.push({row:r,captureAt:x.captureAt,completedAt:x.completedAt,readbackAt:p.readbackAt});
    }
   }
  }
  stage="chronological_audit";return report(verified.length?"research_evaluated":"no_verified_feature_rows",F.audit(verified,snapshots,grades,{now}));
 }catch(e){
  return report("held_incomplete_or_invalid_source_read",{reason:e?.message==="profile_fit_read_budget"?"read_budget":"source_or_contract_error",failureStage:stage,failureCode:fixedErrors.has(e?.message)?e.message:"unclassified",results:[]});
 }
}
module.exports={run};
