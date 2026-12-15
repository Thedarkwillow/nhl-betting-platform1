"use strict";
// Read-only, counts-only audit of which sides PrizePicks partner captures offer per tier. Reads archived
// scheduled 6/9 AM partner captures only: no provider, Discord or paid requests, no names or IDs logged.
// Purpose: check the Goblin/Demon "Higher only" assumption in src/partner-prizepicks-board.cjs offeredSides().
const {COLUMNS,offeredSides,sideTier}=require("../src/partner-prizepicks-board.cjs");
const day=t=>new Intl.DateTimeFormat("en-CA",{timeZone:"America/Los_Angeles",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date(t));
const TIER=COLUMNS.indexOf("tier"),ACCESS=COLUMNS.indexOf("offeredWagerTypes"),STATUS=COLUMNS.indexOf("status");
function tally(rows,out){
 for(const t of rows??[]){
  if(!Array.isArray(t)||t.length!==COLUMNS.length)continue;
  const tier=String(t[TIER]??"none").toLowerCase().replace(/[^a-z_]/g,"").slice(0,16)||"none";
  const access=typeof t[ACCESS]==="string"?t[ACCESS].replace(/[^a-z_]/gi,"").slice(0,24):t[ACCESS]==null?"missing":"non_string";
  const k=tier+"|"+access+"|"+(t[STATUS]==="pre_game"?"pre_game":"other");
  out[k]=(out[k]??0)+1;
 }
 return out;
}
// Per-side tier check (counts only): PrizePicks shows a two-sided alternate line with one tier per side
// (e.g. More = Goblin, Less = Demon). For each player/game/market/period/line holding an alternate row,
// count the combination of projection rows (tier:access), and where an under_or_over alternate row has a
// Standard line for the same player/game/market/period, whether its line is below, equal or above it.
const IDX=Object.fromEntries(COLUMNS.map((k,i)=>[k,i]));
function shape(rows,out){
 const groups=new Map(),std=new Map();
 for(const t of rows??[]){
  if(!Array.isArray(t)||t.length!==COLUMNS.length||t[IDX.status]!=="pre_game"||t[IDX.combo]===true)continue;
  const base=[t[IDX.providerPlayerId],t[IDX.providerGameId],t[IDX.market],t[IDX.period]].join("|"),tier=String(t[IDX.tier]??"").toLowerCase();
  if(tier==="standard"&&Number.isFinite(t[IDX.line]))std.set(base,t[IDX.line]);
  const k=base+"|"+t[IDX.line];(groups.get(k)??groups.set(k,[]).get(k)).push(t);
 }
 for(const [k,g] of groups){
  const tiers=g.map(t=>String(t[IDX.tier]??"").toLowerCase());
  if(!tiers.some(x=>x==="goblin"||x==="demon"))continue;
  const combo=g.map(t=>String(t[IDX.tier]??"").toLowerCase().replace(/[^a-z]/g,"")+":"+String(t[IDX.offeredWagerTypes]??"missing").replace(/[^a-z_]/gi,"")).sort().join("+");
  out.combos[combo]=(out.combos[combo]??0)+1;
  const base=k.slice(0,k.lastIndexOf("|"));
  for(const t of g){
   const tier=String(t[IDX.tier]??"").toLowerCase();
   if(!["goblin","demon"].includes(tier))continue;
   const s=std.get(base),rel=s===undefined?"no_standard":t[IDX.line]<s?"below":t[IDX.line]>s?"above":"equal";
   const kk=tier+"|"+String(t[IDX.offeredWagerTypes]??"missing").replace(/[^a-z_]/gi,"")+"|"+rel;
   out.lineVsStandard[kk]=(out.lineVsStandard[kk]??0)+1;
  }
 }
 return out;
}
// Sides the pipeline now offers for alternates on this board (offeredSides with the board's observation
// time) and the tier each side is labelled with: lineTier|side->sideTier counts, pre-game rows only.
function offered(rows,at,out){
 for(const t of rows??[]){
  if(!Array.isArray(t)||t.length!==COLUMNS.length||t[IDX.status]!=="pre_game")continue;
  const tier=String(t[IDX.tier]??"").toLowerCase();if(!["goblin","demon"].includes(tier))continue;
  for(const side of offeredSides(tier,t[IDX.offeredWagerTypes],at)){const k=tier+"|"+side+"->"+sideTier(tier,side);out[k]=(out[k]??0)+1;}
 }
 return out;
}
module.exports={tally,shape,offered};
if(require.main===module)(async()=>{
 const e=process.env;
 if(!e.MORNING_R2_ACCESS_KEY_ID||!e.MORNING_R2_SECRET_ACCESS_KEY||!e.MORNING_R2_BUCKET){console.log(JSON.stringify({status:"audit_skipped_no_archive_credentials"}));return;}
 const {archiveFrom}=require("./morning-board-identity-join.cjs"),{discover}=require("./multisport-board-model-intake.cjs");
 const archive=archiveFrom(e),days=Number(e.SIDE_AUDIT_DAYS||3),total={},shapes={combos:{},lineVsStandard:{}};
 for(let i=days-1;i>=0;i--){
  const date=day(Date.now()-i*86400000),at=new Date(Math.min(Date.now(),Date.parse(date+"T23:59:00-08:00"))).toISOString();
  let inputs=[];try{inputs=await discover(archive,date,at,null,[]);}catch{console.log(JSON.stringify({date,status:"discover_failed"}));continue;}
  for(const x of inputs.filter(x=>x.platform==="PrizePicks"&&x.lane==="scheduled"&&Array.isArray(x.d?.rows))){
   const c=tally(x.d.rows,{});tally(x.d.rows,total);shape(x.d.rows,shapes);
   console.log(JSON.stringify({date,sport:x.sport,counts:c,observedAt:x.r?.observedAt??null,offeredAlternateSides:offered(x.d.rows,x.r?.observedAt,{})}));
  }
 }
 console.log(JSON.stringify({status:"side_tier_shapes",days,...shapes}));
 console.log(JSON.stringify({status:"side_access_totals",days,counts:total,providerRequests:0,discordRequests:0,paidRequests:0}));
})().catch(err=>{console.error(JSON.stringify({status:"audit_failed",reason:String(err?.message||"error").replace(/[^a-z0-9_ ]/gi,"").slice(0,80)}));process.exitCode=1;});
