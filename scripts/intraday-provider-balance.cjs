"use strict";
const {slotCount}=require("./independent-morning-quota-plan.cjs");
const {protectedWindow}=require("./challenger-pregame-snapshot.cjs");
const integer=x=>typeof x==="string"&&/^\d{1,12}$/.test(x)?Number(x):null;
const RESERVE=2000,SLOT_CAP=280;
// One documented free metadata request; never query paid odds. Missing headers are not zero.
async function balance(key,client=fetch,clock=()=>Date.now()){
 const started=clock();
 if(protectedWindow(started))return {status:"protected_window_skip",paidRequests:0};
 if(!key)return {status:"missing_key",paidRequests:0};
 try{
  const url=new URL("https://api.the-odds-api.com/v4/sports");
  const res=await client(url,{headers:{"x-api-key":key,Accept:"application/json"},redirect:"error",signal:AbortSignal.timeout(20000)});
  const used=integer(res.headers.get("x-requests-used")),remaining=integer(res.headers.get("x-requests-remaining")),cost=integer(res.headers.get("x-requests-last"));
  if(res.body)await res.body.cancel();
  const t=clock(),seenAt=new Date(t).toISOString();
  if(!res.ok||used===null||remaining===null||cost!==0||t<started||t-started>60000)
   return {status:"balance_unverified",httpStatus:res.status,reportedCost:cost,paidRequests:cost===0?0:null,seenAt};
  return {status:"free_balance_verified",seenAt,used,remaining,reportedCost:cost,paidRequests:0};
 }catch{return {status:"balance_request_failed",paidRequests:null};}
}
function budget(b,now,{resetAt,otherCommittedCredits}={}){
 const t=Date.parse(b?.seenAt),reset=Date.parse(resetAt),slots=slotCount(now,reset);
 // Require confirmed reset and all other reservations, not an inferred surplus.
 const good=b?.status==="free_balance_verified"&&b.reportedCost===0&&Number.isSafeInteger(b.remaining)&&b.remaining>=0&&
  Number.isFinite(t)&&t<=now&&now-t<=120000&&slots!==null&&Number.isSafeInteger(otherCommittedCredits)&&otherCommittedCredits>=0;
 const morning=good?slots*SLOT_CAP:null;
 const surplus=good?Math.max(0,b.remaining-RESERVE-morning-otherCommittedCredits):0;
 return {balanceVerified:b?.status==="free_balance_verified",remaining:good?b.remaining:null,protectedReserve:RESERVE,
  morningSlotCap:SLOT_CAP,remainingMorningSlots:good?slots:null,morningAllocation:morning,
  otherCommittedCredits:good?otherCommittedCredits:null,unallocatedCredits:surplus,
  automaticPaidIntradayEnabled:false,authorizedPaidCredits:0};
}
if(require.main===module)(async()=>{
 const report=await balance(process.env.ODDS_API_KEY);
 console.log(JSON.stringify({kind:"odds_api_account_balance_v1",...report,rawRowsPublished:0}));
 if(!["free_balance_verified","protected_window_skip"].includes(report.status))process.exitCode=1;
})().catch(()=>{console.error("balance_probe_failed");process.exitCode=1;});
module.exports={balance,budget,RESERVE,SLOT_CAP};
