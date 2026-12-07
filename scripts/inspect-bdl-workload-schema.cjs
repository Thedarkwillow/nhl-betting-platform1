"use strict";
// Read-only inspection of archived BDL pages (restricted R2): which NFL workload fields exist (stats, snaps) and which
// CS2/Valorant/Dota 2/LoL map-stat fields exist, with row, game and season coverage. No provider requests are made.
// Output is counts and field names only (no player rows).
const {scan}=require("./bdl-history-archive.cjs"),multi=require("../src/bdl-multisport-history.cjs");
const {archiveFrom}=require("./morning-board-identity-join.cjs");
const WORKLOAD=/snap|route|target|carr|rush_att|red|zone|goal_line|pct|percent|share|play|min|time/i;
function fields(x,prefix="",out=new Set(),depth=0){
 if(!x||typeof x!=="object"||Array.isArray(x)||depth>2)return out;
 for(const [k,v] of Object.entries(x)){const name=prefix+k;if(v&&typeof v==="object"&&!Array.isArray(v))fields(v,name+".",out,depth+1);else out.add(name);}
 return out;
}
async function inspect(a,sport){
 const kinds={},seasons={},games={};
 const visitScan=async(p,o)=>scan(a,p,{...o,visit:async(doc,e,b)=>{
  if(o?.visit)await o.visit(doc,e,b);
  const k=kinds[p.kind]??={pages:0,rows:0,fields:{},nonNull:{}};k.pages++;
  for(const x of doc.data??[]){k.rows++;for(const f of fields(x)){k.fields[f]=(k.fields[f]??0)+1;
   const v=f.split(".").reduce((o,s)=>o?.[s],x);if(v!==null&&v!==undefined&&v!=="")k.nonNull[f]=(k.nonNull[f]??0)+1;}
   if(p.kind!=="games"){seasons[p.kind]??={};seasons[p.kind][p.season]=(seasons[p.kind][p.season]??0)+1;
    const g=x.game?.id??x.game_id??x.match_id??x.map_id;if(g!==undefined){(games[p.kind]??=new Set()).add(String(g));}}}
 }});
 const coverage=await multi.planSport(sport,visitScan);
 const report={};
 for(const [kind,k] of Object.entries(kinds)){
  report[kind]={pages:k.pages,rows:k.rows,distinctGames:games[kind]?.size??0,rowsBySeason:seasons[kind]??{},
   fields:Object.keys(k.fields).sort(),workloadFields:Object.keys(k.fields).filter(f=>WORKLOAD.test(f)).sort().map(f=>({field:f,present:k.fields[f],nonNull:k.nonNull[f]??0}))};
 }
 return {sport,coverage,kinds:report};
}
async function run(a){
 const out={kind:"bdl_workload_schema_inspection_v1",providerRequests:0,rowsPublished:0,sports:{}};
 for(const s of ["NFL","CS2","VALORANT","DOTA2","LOL"]){try{out.sports[s]=await inspect(a,s);}catch(e){out.sports[s]={error:/^[a-z_0-9]+$/.test(e?.message)?e.message:"inspection_failed"};}}
 return out;
}
if(require.main===module)run(archiveFrom(process.env)).then(x=>console.log(JSON.stringify(x))).catch(()=>{console.error("Inspection stopped safely");process.exitCode=1;});
module.exports={fields,inspect,run};
