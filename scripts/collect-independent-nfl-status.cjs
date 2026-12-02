"use strict";
// Official NFL report intake only. No implied active status or confirmation
// of starting roles. Results are scoped to current verified game/roster IDs.
const {execFile,spawn}=require("node:child_process"),{promisify}=require("node:util");
const {archiveFrom,immutable,sha}=require("./morning-board-identity-join.cjs");
const {ROOT}=require("./build-current-prop-nfl-rush-context.cjs");
const {build}=require("./build-current-prop-identity-context.cjs");
const {dayClock}=require("./public-morning-readiness.cjs");
const dt=Date.parse, now=()=>new Date().toISOString(), bytes=x=>Buffer.from(JSON.stringify(x)+"\n"),
 normalized=t=>t==="LA"?"LAR":t;
const py=String.raw`
import sys,json,runpy
x=json.load(sys.stdin)
m=runpy.run_path("scripts/collect-nfl-official-game-status.py")
p=m["parse_report"](x["html"],x["week"],x["year"],m["stamp"](x["at"]),x["rosters"],set(x["teams"]))
print(json.dumps(p))
`;
function parse(x){
 return new Promise((resolve,reject)=>{
  const child=spawn("python3",["-c",py],{cwd:ROOT,stdio:["pipe","pipe","ignore"]});
  let out="";child.stdout.on("data",b=>{out+=b;if(out.length>1000000)child.kill();});
  child.on("error",reject);child.stdin.on("error",reject);
  child.on("close",code=>{if(code!==0)reject(Error("official_report_scope_unavailable"));else try{resolve(JSON.parse(out));}catch(e){reject(e);}});
  child.stdin.end(JSON.stringify(x));
 });
}
function targets(events,at){
 const group=new Map();
 for(const e of events){
  const m=/^(20\d{2})_(\d{2})_[A-Z]{2,4}_[A-Z]{2,4}$/.exec(e.eventId??"");
  if(e.sport!=="NFL"||!m||+m[2]<1||+m[2]>18||e.teams?.length!==2||!Array.isArray(e.roster)||
   !(dt(e.observedAt)<=dt(at)&&dt(e.startAt)>dt(at)+900000&&dt(e.startAt)<=dt(at)+72*3600000))continue;
  const k=m[1]+"-"+m[2],row=group.get(k)??{year:+m[1],week:+m[2],games:[]};row.games.push(e);group.set(k,row);
 }
 return [...group.values()].slice(0,2);
}
function bind(group,rows,at){
 const out=[];
 for(const row of rows){
  const team=normalized(row.team),games=group.games.filter(g=>g.teams.some(t=>t.code===team)&&
    g.roster.filter(p=>p.team===team&&p.playerId===row.gsisId).length===1);
  if(games.length!==1||!["out","doubtful","questionable"].includes(row.status)||
    +row.week!==group.week||+row.season!==group.year||!(dt(row.modifiedAt)<=dt(at)&&dt(at)-dt(row.modifiedAt)<=72*3600000))continue;
  const e=games[0];
  if(!(dt(at)<dt(e.startAt)-900000))continue;
  out.push({eventId:e.eventId,startAt:e.startAt,team,playerId:row.gsisId,reportedAt:row.modifiedAt,status:row.status});
 }
 return out.filter(x=>out.filter(y=>x.eventId===y.eventId&&x.playerId===y.playerId).length===1);
}
async function source(url){
 const {stdout}=await promisify(execFile)("curl",["-fsS","--max-time","15","--max-filesize","5000000",url],{encoding:"buffer",maxBuffer:5100000});
 if(!stdout.length||stdout.length>5000000)throw Error("invalid_source_size");
 return stdout;
}
async function run(a,{clock=now,sourceRead=source,events=null,decode=parse,slot="manual"}={}){
 const at=clock(),{date}=dayClock(dt(at)),base="morning/nfl-official-availability-v1/"+date+"/"+slot;
 if(await a.read(base+"/receipt.json",{missingOk:true}))return {status:"already_archived",paidRequests:0};
 let groups=targets(events?events(at):build(ROOT,at).events,at);let identityFallback=false;
 if(!events){try{const fresh=await require("./current-independent-identity.cjs").read(a,at),fallback=await require("./collect-independent-nhl-preview.cjs").pinnedEvents(a,at);const current=require("./current-independent-identity.cjs").current([...fallback,...fresh.events],at);const more=targets(current,at);if(more.length){groups=more;identityFallback=true;}}catch{}}
 const sources=[],rows=[],failures={};let calls=0;
 const fail=k=>failures[k]=(failures[k]??0)+1;
 for(const q of groups){
  const r=q.games.flatMap(g=>g.roster).map(p=>({week:q.week,season:q.year,gsis_id:p.playerId,team:p.team,full_name:p.name}));
  const k=[...new Set(q.games.flatMap(g=>g.teams.map(t=>t.code==="LAR"?"LA":t.code)))];
  const url="https://www.nfl.com/news/nfl-week-"+q.week+"-injury-report-"+q.year+"-season";
  try{
   calls++;const raw=await sourceRead(url),capturedAt=clock();
   const [parsed]=await decode({week:q.week,year:q.year,at:capturedAt,teams:k,rosters:r,html:raw.toString("utf8")});
   const scoped=bind(q,parsed,capturedAt);if(!scoped.length){fail("no_exact_game_player_status");continue;}
   sources.push({url,sha256:sha(raw),capturedAt});rows.push(...scoped);
  }catch(e){fail(e.message==="official_report_scope_unavailable"?"official_report_scope_unavailable":"report_source_unavailable");}
 }
 if(!rows.length)return {status:groups.length?"official_report_no_verified_upcoming_status":"no_verified_upcoming_nfl_game",sourceRequests:calls,paidRequests:0,identityFallback,failures};
 const d=bytes({kind:"restricted_nfl_official_pregame_status_v1",sources,rows,missingIsActive:false,lineupsConfirmed:false}),id=sha(d);
 await immutable(a,base+"/"+id+".json",d);
 const readbackAt=clock();
 if(rows.some(r=>!(dt(readbackAt)<dt(r.startAt)-900000)))throw Error("readback_late");
 await immutable(a,base+"/receipt.json",bytes({kind:"nfl_official_availability_archive_receipt_v1",readbackAt,sha256:id}));
 return {status:"official_nfl_status_readback_verified",sourceRequests:calls,paidRequests:0,rawRowsPublished:0,
  identityFallback,failures,reportedStatuses:rows.length,matchedEvents:new Set(rows.map(r=>r.eventId)).size,readbackAt,lineupsConfirmed:false};
}
if(require.main===module)(async()=>{
 const slot=process.env.GITHUB_EVENT_NAME==="schedule"?(/^50 (5|8) \* \* \*$/.exec(process.env.GITHUB_EVENT_SCHEDULE??"")?.[1]??null):"manual";
 if(!slot)throw Error("unknown_schedule");
 console.log(JSON.stringify(await run(archiveFrom(process.env),{slot})));
})().catch(()=>{console.error("Official NFL availability archive unavailable");process.exitCode=1;});
module.exports={targets,bind,run};
