"use strict";
// Allowlisted aggregates only. Never expose the underlying archives or sum overlapping cohorts.
const fs=require("node:fs"),path=require("node:path");
const date=x=>typeof x==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(x),num=x=>Number.isSafeInteger(x)&&x>=0?x:null;
const sports=["NBA","NHL","NFL"],titles=["CS2","VALORANT","DOTA2","LOL","COD"],platforms=["PrizePicks","Underdog"];
const slotList=["06","09"],lanes=["scheduled","deployment","underdog-scheduled"];
const sum=(o,keys)=>Object.fromEntries(keys.map(k=>[k,num(o?.[k])]));
const safeStatus=(x,allowed)=>allowed.includes(x)?x:"unverified";
function newest(items,kind,stamp){
 return items.filter(x=>x?.kind===kind&&Number.isFinite(Date.parse(x[stamp]))&&x.rawRowsPublished===0&&(x.paidRequests===0||x.paidCredits===0)).sort((a,b)=>Date.parse(b[stamp])-Date.parse(a[stamp]))[0]??null;
}
function directional(d,day){
 if(d?.kind!=="public_original_daily_grade_v1"||d.slateDate!==day||d.rawPropRowsExposed!==0)return [];
 return ["NHL","NFL"].map(sport=>{
  const s=d[sport.toLowerCase()],v=sport==="NHL"?s?.all:s;
  const n=sum(v,["registered","correct","incorrect","push","decided"]);
  const pending=num(sport==="NHL"?v?.pending:v?.unresolvedPerSlate);
  const ok=Object.values(n).every(x=>x!==null)&&pending!==null&&n.correct+n.incorrect===n.decided&&n.decided+n.push+pending===n.registered;
  return {sport,status:ok?"reported_original_directional_counts":"no_verified_directional_report",...(ok?{...n,pending}:{}),platformSettlementVerified:false};
 });
}
function paperScopes(p,day){
 const input=p?.dailyCoverage?.scopes??[];
 return slotList.flatMap(slot=>sports.flatMap(sport=>lanes.map(lane=>{
  const platform=lane==="underdog-scheduled"?"Underdog":"PrizePicks";
  const found=input.filter(x=>x.date===day&&x.slot===slot&&x.sport===sport&&x.lane===lane&&x.platform===platform),r=found.length===1?found[0]:null;
  const o=sum(r?.outcomes,["higher","lower","tie","void","pending"]),n=num(r?.frozenRows),resolved=num(r?.officialStatResolved);
  const ok=n!==null&&resolved!==null&&Object.values(o).every(x=>x!==null)&&Object.values(o).reduce((a,b)=>a+b,0)===n&&resolved===n-o.pending;
  return {slot,sport,lane,platform,status:ok?(o.pending?"pending_official_results":"official_stat_outcomes_reconciled"):
    safeStatus(r?.status,["invalid_archive","no_verified_freeze_receipt"]),frozenRows:ok?n:null,officialStatResolved:ok?resolved:null,outcomes:ok?o:null};
 })));
}
function esportsScopes(e,day){
 return ["06","09","12","16"].flatMap(slot=>{
  const found=e?.daily?.filter(x=>x.date===day&&x.slot===slot)??[],r=found.length===1?found[0]:null;
  const state=e?.slotCoverage?.find(x=>x.date===day&&x.slot===slot);
  return titles.flatMap(title=>platforms.map(platform=>{
   const rows=r?.scopes?.filter(x=>x.title===title&&x.platform===platform)??[],v=rows.length===1?rows[0]:null;
   const o=sum(v,["registered","correct","incorrect","push","pending","invalid_chronology"]);
   const ok=Object.values(o).every(x=>x!==null)&&o.correct+o.incorrect+o.push+o.pending+o.invalid_chronology===o.registered;
   return {slot,title,platform,status:ok?"verified_freeze_scope":safeStatus(state?.status,["invalid_archive","no_verified_freeze_receipt"]),counts:ok?o:null};
  }));
 });
}
function boardScopes(audit,day){
 return platforms.flatMap(platform=>sports.map(sport=>{
  const v=audit?.date===day?audit.results?.find(x=>x.platform===platform&&x.sport===sport):null;
  return {platform,sport,slots:slotList.map(slot=>{
   const r=v?.slots?.find(x=>x.slot===slot),status=safeStatus(r?.status,["restricted_audit_readback_verified","missing_scheduled_receipt","board_or_evidence_readback_unverified"]);
   return {slot,status,offers:status==="restricted_audit_readback_verified"?num(r.offers):null,
    categories:status==="restricted_audit_readback_verified"?(r.categories??[]).filter(x=>typeof x.market==="string"&&/^[a-zA-Z0-9_ +()-]{1,80}$/.test(x.market)&&typeof x.period==="string"&&/^[a-zA-Z0-9_ +()-]{1,80}$/.test(x.period)).map(x=>({
      market:x.market,period:x.period,...sum(x,["offers","sides","officialStatusRows","positiveGoalieRows","roleMatchupRows","shotZoneRows"]),
      missing:sum(x.missing,["supported_market_period","source_offer_scope","exact_stat_history","observed_workload_history","opponent_by_position","team_matchup","shot_zone_defense","positive_pregame_confirmation"])
    })):[]};
  }),lineHistory:safeStatus(v?.lineHistory?.status,["missing_comparable_slot","observed_morning_movement_readback_verified","line_history_readback_unverified"])};
 }));
}
function stage({papers=[],esports=[],audits=[],originals=[],at}){
 const p=newest(papers.filter(x=>Array.isArray(x?.dailyCoverage?.scopes)),"public_morning_paper_calibration_receipt_v1","generatedAt");
 // Older esports receipts carry a date only; require workflow wrapper timestamp supplied by trusted build.
 const e=newest(esports,"public_esports_paper_receipt_v1","generatedAt");
 const a=newest(audits,"public_morning_prop_evidence_audit_v1","auditAt");
 const days=new Set([p?.date,e?.date,a?.date,...originals.map(x=>x.slateDate),...audits.map(x=>x.date),...(p?.dailyCoverage?.scopes??[]).map(x=>x.date),...(e?.slotCoverage??[]).map(x=>x.date)].filter(date));
 return {kind:"public_unified_parity_status_v1",generatedAt:at,sourceTimes:{paper:p?.generatedAt??null,esports:e?.generatedAt??null,board:a?.auditAt??null},
  days:[...days].sort().reverse().slice(0,15).map(day=>({date:day,directional:directional(originals.find(x=>x.slateDate===day),day),paper:paperScopes(p,day),esports:esportsScopes(e,day),boards:boardScopes(newest(audits.filter(x=>x.date===day),"public_morning_prop_evidence_audit_v1","auditAt"),day)})),
  separateCohorts:true,platformSettlementVerified:false,rawRowsPublished:0,paidRequests:0};
}
function load(dir,filename){
 if(!fs.existsSync(dir))return [];
 const out=[];
 for(const entry of fs.readdirSync(dir,{withFileTypes:true}).slice(0,30)){
  const f=path.join(dir,entry.name,filename);
  try{if(!entry.isDirectory()||fs.statSync(f).size>8e6)continue;const d=JSON.parse(fs.readFileSync(f));if(!d.generatedAt&&filename==="esports-paper-receipt.json")d.generatedAt=fs.readFileSync(path.join(dir,entry.name,"run-time.txt"),"utf8").trim();out.push(d);}catch{}
 }
 return out;
}
if(require.main===module){
 const [inbox,out]=process.argv.slice(2);
 const originalDir=path.resolve(__dirname,"../data");
 const originals=fs.readdirSync(originalDir).filter(x=>/^daily-grade-\d{4}-\d{2}-\d{2}\.json$/.test(x)).sort().slice(-15).flatMap(x=>{try{return [JSON.parse(fs.readFileSync(path.join(originalDir,x)))];}catch{return [];}});
 const report=stage({papers:load(path.join(inbox,"paper"),"morning-paper-calibration-receipt.json"),esports:load(path.join(inbox,"esports"),"esports-paper-receipt.json"),audits:load(path.join(inbox,"audit"),"morning-prop-evidence-audit.json"),originals,at:new Date().toISOString()});
 fs.writeFileSync(out,JSON.stringify(report)+"\n",{flag:"wx"});
 console.log(JSON.stringify({kind:report.kind,days:report.days.length,sourceTimes:report.sourceTimes,rawRowsPublished:0,paidRequests:0}));
}
module.exports={stage,directional,paperScopes,esportsScopes,boardScopes};
