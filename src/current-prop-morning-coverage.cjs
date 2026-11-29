"use strict";
const {sameSlot}=require("./public-morning-board-proof.cjs");
const {nflScope}=require("../assets/current-prop-research.js");
const platforms=["PrizePicks","Underdog"], sports=["NBA","NHL","NFL"], slots=["06","09"];
const count=n=>Number.isSafeInteger(n)&&n>=0;
const token=x=>typeof x==="string"&&/^[a-z][a-zA-Z0-9_]{0,63}$/.test(x);
function summarize(body,classify=require("./operator-prop-research-scope.cjs").classify){
 const markets=new Map();
 for(const row of body.rows){
  const detail=row.market;
  const value=classify({sport:body.league,platform:body.platform,market:detail.stat,period:detail.period,
   participantCount:row.participant_count??detail.participant_count??(Array.isArray(row.participants)?row.participants.length:1)});
  const key=JSON.stringify([value.market??null,value.segment??null,value.status]);
  if(!markets.has(key))markets.set(key,{market:value.market??null,period:value.segment??null,status:value.status,offers:0,sides:0});
  const acc=markets.get(key);acc.offers++;acc.sides+=row.selections.filter(s=>s.available).length;
 }
 return [...markets.values()];
}
function sanitize(report,runId){
 const at=report?.timing;
 if(report?.kind!=="public_morning_readiness_v1"||at?.status!=="started_in_slot"||at.sameWindow!==true||
  !/^\d{4}-\d\d-\d\d$/.test(at.date)||!slots.includes(at.slot)||!/^\d{1,20}$/.test(runId))return null;
 const capture=report.capture, results=[];
 for(const platform of platforms)for(const sport of sports){
  const byPlatform=(capture?.platforms??[]).filter(r=>r.platform===platform);
  const p=byPlatform.length===1?byPlatform[0]:null;
  const summary=(p?.scopeCoverage??[]).filter(x=>x.league===sport);
  const receipts=(p?.archiveReceipts??[]).filter(r=>r.league===sport);
  const a=receipts.length===1?receipts[0]:null;
  const proof=a?.kind==="public_morning_archive_readback_v1"&&a.platform===platform&&a.date===at.date&&a.slot===at.slot&&
   a.archiveReadbackVerified===true&&a.rawRowsPublished===0&&count(a.offers)&&/^[a-f0-9]{64}$/.test(a.sha256)&&
   [a.firstReadAt,a.lastReadAt,a.archiveReadbackAt].every(x=>sameSlot(x,at.date,at.slot))&&
   Date.parse(a.firstReadAt)<=Date.parse(a.lastReadAt)&&Date.parse(a.lastReadAt)<=Date.parse(a.archiveReadbackAt);
  const groups=summary.length===1&&a?.sha256===summary[0].sha256?summary[0].markets:null;
  const valid=Array.isArray(groups)&&groups.length<=500&&groups.every(x=>
   (x.market===null||token(x.market))&&(x.period===null||token(x.period))&&token(x.status)&&count(x.offers)&&x.offers>0&&
    count(x.sides)&&x.sides>=x.offers&&x.sides<=2*x.offers)&&groups.reduce((n,x)=>n+x.offers,0)===a?.offers;
  const joins=(report.researchJoins?.results??[]).filter(j=>j.platform===platform&&j.sport===sport&&j.sourceDigest===a?.sha256);
  const j=joins.length===1?joins[0]:null;
  const join=proof&&j?.status==="verified_research_join_archive"&&j.researchOnly===true&&
   j.appAvailabilityVerified===false&&j.sourceRows===a.offers&&count(j.matchedRows)&&j.matchedRows<=j.sourceRows&&
   /^[a-f0-9]{64}$/.test(j.derivativeDigest)?{matchedRows:j.matchedRows,sourceRows:j.sourceRows}:null;
  const reason=(p?.scopes??[]).find(x=>x.league===sport)?.status??p?.status??capture?.status;
  results.push({platform,sport,status:proof?(valid?"verified_category_counts":"verified_board_category_counts_unavailable"):
   receipts.length?"receipt_unverified":token(reason)&&!reason.startsWith("archived_")?reason:"no_verified_receipt",
   offers:proof?a.offers:null,readbackAt:proof?a.archiveReadbackAt:null,...(join?{researchJoin:join}:{}),
   categories:proof&&valid?groups.map(x=>({market:x.market,period:x.period,status:x.status,offers:x.offers,sides:x.sides,
    hasNativeNFLContext:x.status==="mapped_scope"&&!!nflScope({sport,period:x.period,market:x.market})})):[]});
 }
 return {date:at.date,slot:at.slot,runId,results};
}
module.exports={summarize,sanitize};
