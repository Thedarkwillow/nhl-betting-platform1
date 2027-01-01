"use strict";
// Read-only lookup of the existing 15-minute partner snapshot. No provider calls,
// no source identifiers, no full board export, no app availability assertion.
const B=require("./fresh-watchlist-board.cjs");
const {COLUMNS,offeredSides,sideTier}=require("../src/partner-prizepicks-board.cjs");
const dt=Date.parse,AGE=30*60000;
const norm=s=>typeof s==="string"?s.trim().replace(/\s+/g," ").normalize("NFC").toLowerCase():"";
const nonempty=s=>typeof s==="string"&&s.trim().length>0&&s.length<=120&&!/[\x00-\x1f\x7f]/.test(s);
function validateQuery(q){
 if(q==null)return null;
 if(!B.SPORTS.includes(q.sport)||!nonempty(q.player)||!nonempty(q.market)||
    !["standard","goblin","demon"].includes(q.tier)||!["Higher","Lower"].includes(q.side)||
    typeof q.line!=="number"||!Number.isFinite(q.line))throw Error("invalid_exact_query");
 return q;
}
function unknown(state){return {state,openPregameRows:null,verifiedSides:null,observedAt:null,validUntil:null};}
function lookup(snapshot,at,query=null){
 const q=validateQuery(query),t=dt(at);
 if(!Number.isFinite(t))throw Error("invalid_lookup_clock");
 const sports={},matches=[];
 let exactIdentityConflict=false;
 for(const sport of B.SPORTS){
  const state=snapshot?.states?.[sport]??"manifest_missing";
  if(state==="verified_empty"){
   sports[sport]={...unknown(state),openPregameRows:0,verifiedSides:0};continue;
  }
  if(state!=="verified"){sports[sport]=unknown(state);continue;}
  const x=snapshot.inputs.find(i=>i.sport===sport);
  const observedAt=x?.r?.observedAt,o=dt(observedAt);
  if(!Number.isFinite(o)||o>t||t-o>AGE){sports[sport]=unknown("stale_or_invalid_receipt");continue;}
  const until=new Date(o+AGE).toISOString();
  const rows=x.d.rows.map(tuple=>Object.fromEntries(COLUMNS.map((key,i)=>[key,tuple[i]]))).filter(r=>dt(r.eventStartsAt)>t);
  let sides=0;
  for(const r of rows){
   const offered=offeredSides(r.tier,r.offeredWagerTypes,observedAt);
   sides+=offered.length;
   if(!q||q.sport!==sport||norm(r.player)!==norm(q.player))continue;
   // Distinguish same-name players/fixtures even when different markets happen to match.
   if(!nonempty(r.providerPlayerId)||!nonempty(r.providerGameId))exactIdentityConflict=true;
   if(norm(r.market)===norm(q.market)&&r.line===q.line&&offered.includes(q.side)&&sideTier(r.tier,q.side)===q.tier)matches.push(r);
  }
  sports[sport]={state:rows.length?"verified":"verified_no_unstarted_rows",openPregameRows:rows.length,verifiedSides:sides,observedAt,validUntil:until};
  if(q?.sport===sport){
   const ids=new Set(rows.filter(r=>norm(r.player)===norm(q.player)).map(r=>JSON.stringify([r.providerPlayerId,r.providerGameId])));
   if(ids.size>1)exactIdentityConflict=true;
  }
 }
 // Publish only aggregate health and the outcome of an exact caller-supplied
 // query; no rows, player identifiers, source payloads, prices or predictions.
 const result={kind:"active_partner_board_lookup_v1",checkedAt:at,source:"PrizePicks partner observation",scope:"pregame_single_player_subset",originalAppVerified:false,paidRequests:0,sports};
 if(q){
  const state=sports[q.sport].state;
  result.exactOffer={sport:q.sport,status:!["verified","verified_empty","verified_no_unstarted_rows"].includes(state)?"unknown_board_unavailable":
    exactIdentityConflict||matches.length>1?"ambiguous_identity_or_offer":matches.length===1?"observed_active":"not_seen_in_latest_verified_scope",
    observedAt:sports[q.sport].observedAt,validUntil:sports[q.sport].validUntil};
 }
 return result;
}
async function run(a,{query=null,now=Date.now,load=B.load}={}){
 validateQuery(query);
 const readAt=new Date(now()).toISOString();
 try{
  const snapshot=await load(a,readAt);
  const end=new Date(now()).toISOString();
  // A verified-empty receipt contains no returned packet clock. Mark the
  // actual read cutoff, and fail closed for long or backward reads.
  if(dt(end)<dt(readAt)||dt(end)-dt(readAt)>60000)throw Error("lookup_clock_elapsed");
  return {...lookup(snapshot,end,query),archiveReadCutoffAt:readAt};
 }catch{
  return lookup({states:Object.fromEntries(B.SPORTS.map(s=>[s,"archive_unverified"])),inputs:[]},new Date(now()).toISOString(),query);
 }
}
function queryFromEnv(e){
 const values=[e.PP_QUERY_SPORT,e.PP_QUERY_PLAYER,e.PP_QUERY_MARKET,e.PP_QUERY_TIER,e.PP_QUERY_SIDE,e.PP_QUERY_LINE];
 if(values.every(v=>v==null||v===""))return null;
 if(values.some(v=>v==null||v==="")||!/^[-+]?(?:\d+(?:\.\d+)?|\.\d+)$/.test(e.PP_QUERY_LINE))throw Error("invalid_exact_query");
 return validateQuery({sport:e.PP_QUERY_SPORT,player:e.PP_QUERY_PLAYER,market:e.PP_QUERY_MARKET,tier:e.PP_QUERY_TIER,side:e.PP_QUERY_SIDE,line:Number(e.PP_QUERY_LINE)});
}
if(require.main===module){
 (async()=>{
  const q=queryFromEnv(process.env);
  const {makeArchive}=require("../src/morning-r2-archive.cjs");
  const a=makeArchive({account:process.env.MORNING_R2_ACCOUNT_ID,bucket:process.env.MORNING_R2_BUCKET,access:process.env.MORNING_R2_ACCESS_KEY_ID,secret:process.env.MORNING_R2_SECRET_ACCESS_KEY});
  console.log(JSON.stringify(await run(a,{query:q})));
 })().catch(()=>{console.error("active_partner_board_lookup_failed");process.exitCode=1;});
}
module.exports={lookup,run,validateQuery,queryFromEnv};
