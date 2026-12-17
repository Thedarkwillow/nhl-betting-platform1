"use strict";
// One immutable, restricted input snapshot for the parallel tier research jobs (RP-GOBLIN-PROBABILITY-129). The
// prepare job loads settlement grades, official finals (with special teams), ESPN NBA history and nflverse inputs
// once, and writes them to the restricted archive as write-once gzip chunks plus a manifest. Every worker reads the
// same bytes and checks each chunk digest and the whole-input digest before evaluating, so no worker calls a
// provider or sees a different as-of cutoff. Values are encoded losslessly (NaN, Infinity, -0 and undefined are
// tagged); anything that is not plain JSON-like data is refused instead of silently changed.
const zlib=require("node:zlib"),{createHash}=require("node:crypto");
const sha=b=>createHash("sha256").update(b).digest("hex");
const TAG="$tierSnapshotTag",KIND="restricted_tier_challenger_inputs_v1",CHUNK=16_000_000;
const SECTIONS=["grades","finals","espn","nflSnaps","nflRosters"];
function enc(v){
 if(v===undefined)return {[TAG]:"u"};
 if(v===null||typeof v==="string"||typeof v==="boolean")return v;
 if(typeof v==="number"){if(Number.isNaN(v))return {[TAG]:"NaN"};if(v===Infinity)return {[TAG]:"Inf"};if(v===-Infinity)return {[TAG]:"-Inf"};if(Object.is(v,-0))return {[TAG]:"-0"};return v;}
 if(Array.isArray(v)){const out=new Array(v.length);for(let i=0;i<v.length;i++)out[i]=enc(v[i]);return out;}
 if(typeof v==="object"&&Object.getPrototypeOf(v)===Object.prototype){const out={};
  for(const k of Object.keys(v)){if(k===TAG)throw Error("tier_snapshot_reserved_key");out[k]=enc(v[k]);}
  if(Object.getOwnPropertySymbols(v).length)throw Error("tier_snapshot_symbol_key");return out;}
 throw Error("tier_snapshot_unsupported_value:"+(v?.constructor?.name??typeof v));
}
function dec(v){
 if(v===null||typeof v!=="object")return v;
 if(Array.isArray(v)){for(let i=0;i<v.length;i++)v[i]=dec(v[i]);return v;}
 if(Object.hasOwn(v,TAG)){const t=v[TAG];return t==="u"?undefined:t==="NaN"?NaN:t==="Inf"?Infinity:t==="-Inf"?-Infinity:t==="-0"?-0:(()=>{throw Error("tier_snapshot_bad_tag");})();}
 for(const k of Object.keys(v))v[k]=dec(v[k]);return v;
}
// Lines: header, then [section, value] per item. Each line is checked to decode back to exactly the same encoding.
async function encodeSnapshot(input){
 const header={kind:KIND,...input.header,counts:Object.fromEntries(SECTIONS.map(s=>[s,input[s]==null?null:input[s].length]))};
 const gz=zlib.createGzip({level:6}),out=[];gz.on("data",b=>out.push(b));
 const done=new Promise((res,rej)=>{gz.on("end",res);gz.on("error",rej);});
 const put=async s=>{if(JSON.stringify(enc(dec(JSON.parse(s))))!==s)throw Error("tier_snapshot_roundtrip");
  if(!gz.write(s+"\n"))await new Promise(r=>gz.once("drain",r));};
 await put(JSON.stringify(enc(header)));
 for(const s of SECTIONS){if(input[s]==null){await put(JSON.stringify(enc([s,null])));continue;}for(const v of input[s])await put(JSON.stringify(enc([s,v])));}
 gz.end();await done;
 return Buffer.concat(out);
}
function decodeSnapshot(gzBytes){
 const raw=zlib.gunzipSync(gzBytes),input={};let header=null,at=0;
 while(at<raw.length){const nl=raw.indexOf(10,at);const end=nl<0?raw.length:nl;const line=raw.subarray(at,end).toString("utf8");at=end+1;if(!line)continue;
  const v=dec(JSON.parse(line));
  if(!header){if(v?.kind!==KIND)throw Error("tier_snapshot_kind");header=v;continue;}
  const [s,x]=v;if(!SECTIONS.includes(s))throw Error("tier_snapshot_section");
  if(x===null&&!(s in input)){input[s]=null;continue;}(input[s]??=[]).push(x);}
 if(!header)throw Error("tier_snapshot_empty");
 for(const s of SECTIONS){if(!(s in input))input[s]=header.counts[s]===null?null:[];
  const n=input[s]===null?null:input[s].length;if(n!==header.counts[s])throw Error("tier_snapshot_count_mismatch:"+s);}
 const {kind,counts,...rest}=header;
 return {header:rest,...input};
}
// Write-once chunks plus a manifest under prefix (restricted archive). Returns the manifest key and input digest.
async function writeSnapshot(a,prefix,gzBytes,{immutable}){
 const digest=sha(gzBytes),chunks=[];
 for(let i=0,n=0;i<gzBytes.length;i+=CHUNK,n++){const b=gzBytes.subarray(i,Math.min(gzBytes.length,i+CHUNK));
  const key=prefix+"/"+digest.slice(0,16)+"-part-"+String(n).padStart(4,"0")+".gz";const h=await immutable(a,key,Buffer.from(b));chunks.push({key,sha256:h,bytes:b.length});}
 const manifest=Buffer.from(JSON.stringify({kind:KIND+"_manifest",digest,bytes:gzBytes.length,chunks})+"\n");
 const manifestKey=prefix+"/"+digest.slice(0,16)+"-manifest.json";await immutable(a,manifestKey,manifest);
 return {manifestKey,digest,bytes:gzBytes.length,chunks:chunks.length};
}
async function readSnapshot(a,manifestKey,expectedDigest){
 if(!/^[a-f0-9]{64}$/.test(String(expectedDigest)))throw Error("tier_snapshot_digest_missing");
 const m=JSON.parse((await a.read(manifestKey)).toString());
 if(m?.kind!==KIND+"_manifest"||m.digest!==expectedDigest||!Array.isArray(m.chunks)||!m.chunks.length)throw Error("tier_snapshot_manifest_mismatch");
 const bufs=[];
 for(const c of m.chunks){const b=await a.read(c.key);if(b.length!==c.bytes||sha(b)!==c.sha256)throw Error("tier_snapshot_chunk_mismatch");bufs.push(b);}
 const all=Buffer.concat(bufs);
 // The digest is recomputed here, independently of the prepare job.
 if(all.length!==m.bytes||sha(all)!==expectedDigest)throw Error("tier_snapshot_digest_mismatch");
 return {bytes:all,digest:expectedDigest};
}
module.exports={KIND,SECTIONS,CHUNK,enc,dec,encodeSnapshot,decodeSnapshot,writeSnapshot,readSnapshot,sha};
