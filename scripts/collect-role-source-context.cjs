"use strict";
// Event-driven shared context source intake. No scheduled task, no paid route,
// no raw named data in logs. Missing source is explicit and never fabricated.
const {archiveFrom}=require("./morning-board-identity-join.cjs");
const protectedWindow=require("./challenger-pregame-snapshot.cjs").protectedWindow;
async function run(a,{clock=()=>Date.now()}={}){
 const t=clock(),at=new Date(t).toISOString();if(protectedWindow(t))return {status:"protected_window_skip",paidRequests:0};
 const {events}=await require("./current-independent-identity.cjs").read(a,at);
 const eligible=events.filter(e=>Date.parse(e.startAt)>t+900000&&Date.parse(e.startAt)<=t+6*3600000);
 if(!eligible.length)return {status:"no_verified_upcoming_events",paidRequests:0};
 const out={status:"source_attempts_completed",paidRequests:0}; 
 const collect=async(name,fn)=>{try{if(protectedWindow(clock())){out[name]={status:"protected_window_skip"};return;}out[name]=await fn();}catch(e){out[name]={status:"source_readback_failed",reason:/^[a-z_0-9]+$/.test(e?.message??"")?e.message:"unclassified"};}};
 if(eligible.some(e=>e.sport==="NFL")){
  await collect("nflRole",()=>require("./collect-nfl-lineup-role-evidence.cjs").run(a,{clock:()=>new Date(clock()).toISOString()}));
  await collect("nflSnaps",()=>require("./collect-nfl-position-snaps.cjs").collect(a,{clock:()=>new Date(clock()).toISOString()}));
 }
 if(eligible.some(e=>e.sport==="NBA"))await collect("nbaReconciledFouls",()=>require("./research-nba-reconciled-fouls.cjs").run(a,eligible,{clock:()=>new Date(clock()).toISOString(),protectedWindow}));
 await collect("propLine",()=>require("./collect-propline-lineups.cjs").collect(a,{clock:()=>new Date(clock()).toISOString()}));
 if(eligible.some(e=>e.sport==="NHL")){
  const PP=require("./collect-nhl-power-play-workload.cjs");let rp=null;
  await collect("nhlPowerPlayWorkload",async()=>{rp=await require("./morning-court-ice-role-shadow.cjs").readPacket(a,"NHL",at);return PP.collect(a,rp,events,{clock:()=>new Date(clock()).toISOString()});});
  // Reuse the same prior-final game scope and existing box receipts. One bounded,
  // free PBP call per not-yet-retained game; no extra schedule or board request.
  let shotGames=[];
  await collect("nhlShotQuality",async()=>{const readyAt=new Date(clock()).toISOString();shotGames=[...PP.eligible(rp,events,readyAt),...await require("./nhl-pp-final-schedule.cjs").read(a,events,readyAt)];return require("./collect-nhl-shot-quality-context.cjs").collect(a,shotGames,{clock:()=>new Date(clock()).toISOString(),protectedWindow});});
  if(shotGames.length)await collect("nhlShotQualityResearch",()=>require("./audit-nhl-shot-quality-context.cjs").run(a,shotGames,{clock:()=>new Date(clock()).toISOString(),protectedWindow}));
 }
 return out;
}
if(require.main===module)run(archiveFrom(process.env)).then(r=>console.log(JSON.stringify(r))).catch(()=>{console.error("role source context failed");process.exitCode=1;});
module.exports={run};

