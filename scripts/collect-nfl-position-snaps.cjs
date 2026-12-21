"use strict";
const {createHash}=require("node:crypto"),{crosswalk,parseSnaps}=require("../src/nfl-position-snap-evidence.cjs");
const dt=Date.parse,now=()=>new Date().toISOString(),H=3600000,hash=b=>createHash("sha256").update(b).digest("hex"),bytes=x=>Buffer.from(JSON.stringify(x)+"\n"),digest=x=>/^[a-f0-9]{64}$/.test(x??"");
const base="https://github.com/nflverse/nflverse-data/releases/download/";
const players=base+"players/players.csv",snap=y=>base+"snap_counts/snap_counts_"+y+".csv",key=at=>"morning/nfl-position-snap-evidence-v1/"+new Date(dt(at)).toISOString().slice(0,10);
const attribution="Snap counts: Pro Football Reference via nflverse; player identity crosswalk: nflverse. CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/).";
async function source(url){
 if(url!==players&&!/^https:\/\/github\.com\/nflverse\/nflverse-data\/releases\/download\/snap_counts\/snap_counts_20\d\d\.csv$/.test(url))throw Error("unapproved_snap_source");
 const r=await fetch(url,{signal:AbortSignal.timeout(45000),redirect:"follow"});if(!r.ok)throw Error("http_"+r.status);
 const host=new URL(r.url).hostname;if(!["github.com","release-assets.githubusercontent.com","objects.githubusercontent.com"].includes(host))throw Error("snap_redirect_host");
 const b=Buffer.from(await r.arrayBuffer());if(!b.length||b.length>20000000)throw Error("snap_source_size");return b;
}
async function collect(a,{clock=now,sourceRead=source,parse=null,store=null}={}){
 parse??=require("../src/nfl-position-snap-evidence.cjs").parseCsv;store??=require("./morning-board-identity-join.cjs").immutable;
 const at=clock(),k=key(at);if(require("./challenger-pregame-snapshot.cjs").protectedWindow(dt(at)))return {status:"protected_window_skip",paidRequests:0};if(await a.read(k+"/receipt.json",{missingOk:true}))return {status:"cached",paidRequests:0};
 const year=Number(at.slice(0,4))-(Number(at.slice(5,7))<=2?1:0),p=await sourceRead(players),ids=crosswalk(parse(p.toString("utf8")));
 if(ids.size<1000)throw Error("snap_crosswalk_sparse");
 await store(a,"morning/nfl-position-snap-evidence-v1/raw/"+hash(p)+".csv",p);
 const rows=[],sources=[{url:players,sha256:hash(p)}],failures={};
 for(const y of [year,year-1]){
  if(require("./challenger-pregame-snapshot.cjs").protectedWindow(dt(clock())))break;
  try{const u=snap(y),b=await sourceRead(u),r=parseSnaps(parse(b.toString("utf8")),ids,y);
   if(r.length<1000)throw Error("snap_sparse");await store(a,"morning/nfl-position-snap-evidence-v1/raw/"+hash(b)+".csv",b);sources.push({url:u,sha256:hash(b)});rows.push(...r);
  }catch(e){failures[y]=/^http_\d+$/.test(e.message)?e.message:"unverified";if(/^http_(401|403|429)$/.test(e.message))break;}
 }
 if(!rows.length)return {status:"no_verified_snap_source",failures,paidRequests:0};
 const observedAt=clock(),doc={kind:"restricted_nfl_position_snap_evidence_v1",observedAt,sources,attribution,rows},b=bytes(doc),h=hash(b);
 await store(a,k+"/"+h+".json",b);const readbackAt=clock();if(!(dt(observedAt)<=dt(readbackAt)))throw Error("snap_clock");
 await store(a,k+"/receipt.json",bytes({kind:"restricted_nfl_position_snap_receipt_v1",sha256:h,readbackAt}));
 return {status:"readback_verified",rows:rows.length,positionGroups:[...new Set(rows.map(x=>x[4]))].sort(),failures,paidRequests:0,rawRowsPublished:0};
}
async function read(a,at){
 for(let i=0;i<3;i++){
  const k=key(new Date(dt(at)-i*24*H).toISOString()),b=await a.read(k+"/receipt.json",{missingOk:true});if(!b)continue;
  const r=JSON.parse(b);if(r.kind!=="restricted_nfl_position_snap_receipt_v1"||!digest(r.sha256)||!(dt(r.readbackAt)<=dt(at)&&dt(at)-dt(r.readbackAt)<=72*H))continue;
  const raw=await a.read(k+"/"+r.sha256+".json");if(hash(raw)!==r.sha256)throw Error("snap_digest");
  const d=JSON.parse(raw);if(d.kind!=="restricted_nfl_position_snap_evidence_v1"||d.attribution!==attribution||!(dt(d.observedAt)<=dt(r.readbackAt))||!Array.isArray(d.sources)||!d.sources.some(x=>x.url===players&&digest(x.sha256))||!d.sources.some(x=>x.url!==players&&digest(x.sha256))||!Array.isArray(d.rows)||d.rows.length>100000)throw Error("snap_contract");
  for(const s of d.sources){if(!digest(s.sha256)||!(s.url===players||/^https:\/\/github\.com\/nflverse\/nflverse-data\/releases\/download\/snap_counts\/snap_counts_20\d\d\.csv$/.test(s.url)))throw Error("snap_source_contract");const b=await a.read("morning/nfl-position-snap-evidence-v1/raw/"+s.sha256+".csv",{missingOk:true});if(!b||hash(b)!==s.sha256)throw Error("snap_raw_digest");}
  return {...d,readbackAt:r.readbackAt,packetDigest:r.sha256};
 }
 return null;
}
if(require.main===module)collect(require("./morning-board-identity-join.cjs").archiveFrom(process.env)).then(x=>console.log(JSON.stringify(x))).catch(()=>{console.error("NFL snap evidence unavailable");process.exitCode=1;});
module.exports={collect,read};
