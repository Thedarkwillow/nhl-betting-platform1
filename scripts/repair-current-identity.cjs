"use strict";
// Writes today's current-identity receipt in the `repair` slot from free public sources when scheduled refreshes were not delivered.
// Same refresh() as the scheduled path: immutable, readback-verified, observation clock = readback time (never backdated).
const {archiveFrom}=require("./morning-board-identity-join.cjs");
const {refresh}=require("./current-independent-identity.cjs");
async function run(archive,{clock=()=>new Date().toISOString(),slot="repair"}={}){
 const r=await refresh(archive,{slot,clock}),by={};
 for(const e of r.events??[]){const b=by[e.sport]??={events:0,rosterRows:0};b.events++;b.rosterRows+=e.roster.length;}
 return {kind:"current_identity_repair_v1",slot,status:r.status,requests:r.requests,paidRequests:0,failures:r.failures??{},byStage:r.byStage??{},bySport:by,digests:r.digests??[]};
}
if(require.main===module)run(archiveFrom(process.env),{slot:["repair","manual","midday"].includes(process.argv[2])?process.argv[2]:"repair"}).then(r=>console.log(JSON.stringify(r))).catch(()=>{console.error("identity repair unavailable");process.exitCode=1;});
module.exports={run};
