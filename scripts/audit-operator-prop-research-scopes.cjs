"use strict";
const fs=require("node:fs"),{audit}=require("../src/operator-prop-research-scope.cjs");
function archiveOffers(d){
 if(d?.kind==="public_morning_restricted_board_v1"&&Array.isArray(d.rows)){
  return d.rows.map(r=>({platform:d.platform,sport:d.league,market:r.market?.stat,period:r.market?.period,
   participantCount:Array.isArray(r.participants)?r.participants.length:undefined,
   sides:r.selections?.filter(s=>s.available===true).map(s=>({more:"Higher",less:"Lower",higher:"Higher",lower:"Lower"}[s.side]))}));
 }
 if(Array.isArray(d))return d; // already normalized rows, not assumed authentic or complete
 throw Error("unsupported archive format");
}
if(require.main===module){
 try{
  if(process.argv.length<3)throw Error("input expected");
  const rows=process.argv.slice(2).flatMap(p=>archiveOffers(JSON.parse(fs.readFileSync(p,"utf8"))));
  console.log(JSON.stringify(audit(rows),null,2));
 }catch{console.error("Offer scope audit failed");process.exitCode=1;}
}
module.exports={archiveOffers};
