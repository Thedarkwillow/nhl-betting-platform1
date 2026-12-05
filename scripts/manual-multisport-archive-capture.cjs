"use strict";
// Reusable owner-dispatched zero-metered capture. Never pretends to be a scheduled slot.
// Paid-provider fallback remains governed by its separate authorization and reserve policy.
const {dayClock}=require("./public-morning-readiness.cjs");
const {archiveFrom,immutable,sha}=require("./morning-board-identity-join.cjs");
const {LEAGUES,fetchLeague}=require("./collect-live-partner-nhl-nfl.cjs");
const {COLUMNS}=require("../src/partner-prizepicks-board.cjs");
const {readSource}=require("./underdog-native-morning.cjs");
const enc=x=>Buffer.from(JSON.stringify(x)+"\n"),dt=Date.parse;
const sports=["NBA","NHL","NFL","CS2","VALORANT","DOTA2","LOL","COD"];
async function run(env,{clock=()=>new Date().toISOString(),make=archiveFrom,pull=fetchLeague,under=readSource,allowed=()=>true}={}){
 const at=clock(),date=dayClock(dt(at)).date,runId=env.GITHUB_RUN_ID;
 const s={kind:"manual_board_recovery_receipt_v1",trigger:env.GITHUB_EVENT_NAME,startedAt:at,originalSlot:null,scheduledCaptureVerified:false,paidRequests:0,rawRowsPublished:0,scopes:[]};
 if(env.GITHUB_EVENT_NAME!=="workflow_dispatch"||env.GITHUB_REF!=="refs/heads/main"||env.GITHUB_RUN_ATTEMPT!=="1"||!/^\d+$/.test(runId??"")||
 env.MANUAL_CAPTURE_APPROVED!=="true")return {...s,status:"not_authorized"};
 const a=make(env),base="morning/manual-intake/"+date+"/"+runId,claim=enc({at,runId});
 if(!await a.putIfAbsent(base+"/claim.json",claim))return {...s,status:"already_claimed"};
 if(!(await a.read(base+"/claim.json")).equals(claim))throw Error("claim_readback");
 const validClock=t=>Number.isFinite(dt(t))&&dayClock(dt(t)).date===date&&dt(t)>=dt(at);
 const save=async(platform,sport,observedAt,doc)=>{
  if(!validClock(observedAt)||dt(observedAt)>dt(clock())||!Array.isArray(doc.rows)||!doc.rows.length||doc.rows.length>25000)throw Error("capture_scope");
  const raw=enc(doc),digest=sha(raw),k=base+"/"+platform+"/"+sport;
  await immutable(a,k+"-"+digest+".json",raw);
  const readbackAt=clock();if(!validClock(readbackAt)||dt(readbackAt)<dt(observedAt))throw Error("capture_clock");
  const r={platform,sport,count:doc.rows.length,observedAt,readbackAt,sha256:digest,status:"manual_archive_readback_verified"};
  await immutable(a,k+"-receipt.json",enc(r));s.scopes.push(r);
 };
 const requested=env.MANUAL_CAPTURE_SPORT||"ALL";
 if(requested!=="ALL"&&!sports.includes(requested))throw Error("unsupported_scope");
 const wanted=sport=>requested==="ALL"||requested===sport;
 const chosen=env.MANUAL_CAPTURE_PLATFORM||"Both";
 if(!["Both","PrizePicks","Underdog"].includes(chosen))throw Error("unsupported_platform");
 if(chosen!=="Underdog")for(const l of LEAGUES){
  if(!wanted(l.sport)||!allowed("PrizePicks",l.sport))continue;
  try{const x=await pull({...l,minimumRows:1},{maxAttempts:1});await save("PrizePicks",l.sport,x.receivedAt,{kind:"manual_direct_partner_observation_v1",source:"partner-api.prizepicks.com",sport:l.sport,observedAt:x.receivedAt,columns:COLUMNS,rows:x.rows,belowMorningMinimum:x.rows.length<l.minimumRows,originalAppVerified:false});}
  catch(e){const m=/HTTP (401|403|429)/.exec(e.message??"");s.scopes.push({platform:"PrizePicks",sport:l.sport,status:m?"provider_refused_"+m[1]:"source_or_archive_unverified"});if(m)break;}
 }
 if(chosen!=="PrizePicks"&&sports.some(sport=>wanted(sport)&&allowed("Underdog",sport)))try{
  const x=await under(undefined,clock);
  for(const [sport,rows] of Object.entries(x.decoded.groups))if(sports.includes(sport)&&wanted(sport)&&allowed("Underdog",sport)&&rows.length)await save("Underdog",sport,x.at,{kind:"manual_native_underdog_observation_v1",source:"https://api.underdogfantasy.com/v1/over_under_lines",sport,observedAt:x.at,httpDate:x.httpDate,sourceDigest:x.sourceDigest,rows,originalAppVerified:false});
 }catch{s.scopes.push({platform:"Underdog",status:"source_or_archive_unverified"});}
 s.status=s.scopes.some(x=>x.status==="manual_archive_readback_verified")?"manual_recovery_evaluated":"manual_recovery_no_verified_scopes";
 await immutable(a,base+"/summary.json",enc(s));return s;
}
if(require.main===module)run(process.env).then(s=>{console.log(JSON.stringify(s));if(s.status!=="manual_recovery_evaluated")process.exitCode=1;}).catch(()=>{console.error("Manual capture failed closed");process.exitCode=1;});
module.exports={run};
