"use strict";
// Read just the existing PropLine slot in the immutable shot-zone archive.
const {createHash}=require("node:crypto"),T=require("../src/v5-nba-tracking-context.cjs");
const dt=Date.parse,sha=b=>createHash("sha256").update(b).digest("hex"),digest=x=>/^[a-f0-9]{64}$/.test(x??"");
async function load(a,offers,at){
 const out={packets:[],diagnostics:{packets:0,games:0,trackingRows:0,unreadable:0}};
 if(offers.some(r=>r.sport==="NBA")){
  const validate=require("./nba-shot-zone-paper.cjs").validate;
  for(let i=0;i<60;i++){
   const day=new Date(dt(at)-i*86400000).toISOString().slice(0,10);if(day<"2026-12-20")break;
   const k="morning/nba-shot-zone-paper-v1/"+day+"/propline";
   try{const rb=await a.read(k+"/receipt.json",{missingOk:true});if(!rb)continue;
    const r=JSON.parse(rb);if(r.kind!=="nba_shot_zone_paper_receipt_v1"||!digest(r.sha256)||!Number.isFinite(dt(r.readbackAt)))throw Error("nba_tracking_receipt");
    if(dt(r.readbackAt)>dt(at))continue;
    const b=await a.read(k+"/"+r.sha256+".json");if(!b||sha(b)!==r.sha256)throw Error("nba_tracking_digest");
    const p=validate(JSON.parse(b));if(p.observedAt.slice(0,10)!==day||!(dt(p.observedAt)<=dt(r.readbackAt)))throw Error("nba_tracking_clock");
    const games=p.games.filter(g=>g.tracking&&T.validate(g));if(!games.length)continue;
    out.packets.push({...p,games,sha256:r.sha256,readbackAt:r.readbackAt});
    out.diagnostics.games+=games.length;out.diagnostics.trackingRows+=games.reduce((n,g)=>n+g.tracking.rows.length,0);
   }catch{out.diagnostics.unreadable++;}
  }
  out.diagnostics.packets=out.packets.length;
 }
 return {...out,forOffer:T.lookup(out.packets)};
}
module.exports={load};
