"use strict";
// Workflow modes for the parallel challenger v3 and v4 reports (challenger-v3-evaluation.yml, challenger-v4-evaluation.yml):
//   prepare <v3|v4> <pin.json>                         load the inputs once; pin cutoff, code revision and content digest
//   part    <v3|v4> <pin.json> <phase> <part.json> [i/n]  reload at the pinned cutoff, require the same digest, score one
//                                                      split; i/n (v4 only) refits one share of its ablation groups
//   merge   <v3|v4> <pin.json> <part.json>... <report> join the splits into the unchanged public report
// Inputs are reloaded instead of copied: one pinned copy is about 300 MB of archive storage per run. The files passed
// between jobs hold only hashes, clocks and aggregate results.
const fs=require("node:fs");
const {archiveFrom}=require("./morning-board-identity-join.cjs");
const P=require("../src/challenger-split-parts.cjs"),{GROUP_LISTS}=require("../src/ablation-skip.cjs");
const CHALLENGERS={
 v3:{script:()=>require("./evaluate-challenger-v3.cjs"),validate:()=>require("../src/challenger-v3-evaluation.cjs").validatePublic,target:"data/challenger-v3-evaluation.json"},
 v4:{script:()=>require("./evaluate-challenger-v4.cjs"),validate:()=>require("../src/challenger-v4-evaluation.cjs").validatePublic,target:"data/challenger-v4-evaluation.json"}};
const pick=c=>{if(!Object.hasOwn(CHALLENGERS,String(c)))throw Error("invalid_challenger");return CHALLENGERS[c];};
async function prepare(challenger,a,{now=()=>new Date(),codeRevision=null,script=pick(challenger).script(),...opts}={}){
 const rec=P.recordAbsent(a),input=await script.loadInputs(rec.archive,{...opts,now});
 return {challenger,generatedAt:input.header.generatedAt,codeRevision,digest:P.inputDigest(input),sources:input.header.sources,absent:rec.absent()};
}
const shareOf=s=>{if(s===undefined)return null;const m=/^([1-9])\/([2-9])$/.exec(s);if(!m||Number(m[1])>Number(m[2]))throw Error("invalid_share");return [Number(m[1]),Number(m[2])];};
async function part(challenger,a,pin,phase,{codeRevision=null,share=null,script=pick(challenger).script(),...opts}={}){
 if(!P.PHASES.includes(phase))throw Error("invalid_phase");
 if(share&&challenger!=="v4")throw Error("invalid_share");
 checkPin(challenger,pin,codeRevision);
 const input=await script.loadInputs(P.replayAbsent(a,pin.absent),{...opts,now:()=>new Date(pin.generatedAt)});
 // Checked before the long scoring step, so changed inputs cost minutes rather than hours.
 if(P.inputDigest(input)!==pin.digest)throw Error("split_inputs_changed_since_prepare");
 return {challenger,phase,...(share?{share}:{}),inputDigest:pin.digest,report:script.evaluateInputs(input,{phase,share,root:opts.root})};
}
function merge(challenger,pin,parts,{codeRevision=null}={}){
 checkPin(challenger,pin,codeRevision);
 if(parts.some(p=>p?.challenger!==challenger))throw Error("split_part_challenger_mismatch");
 const out=P.merge(P.joinShares(parts,challenger,Object.keys(GROUP_LISTS[challenger])),pin.digest,pick(challenger).validate());
 if(out.generatedAt!==pin.generatedAt)throw Error("split_part_cutoff_mismatch");
 return out;
}
function checkPin(challenger,pin,codeRevision){
 if(pin?.challenger!==challenger||!/^[a-f0-9]{64}$/.test(String(pin.digest))||!Array.isArray(pin.absent))throw Error("invalid_pin");
 if(codeRevision!==null&&pin.codeRevision!==codeRevision)throw Error("split_code_revision_mismatch");
}
const readJson=f=>JSON.parse(fs.readFileSync(f,"utf8"));
const outFile=f=>{if(!/^[a-z0-9-]+\.json$/.test(f??""))throw Error("invalid_output");return f;};
if(require.main===module)(async()=>{
 const [mode,challenger,...args]=process.argv.slice(2),codeRevision=process.env.GITHUB_SHA??null,{target,script}=pick(challenger);
 if(mode==="prepare"){const file=outFile(args[0]),pin=await prepare(challenger,archiveFrom(process.env),{codeRevision});
  fs.writeFileSync(file,JSON.stringify(pin)+"\n");console.log(JSON.stringify({generatedAt:pin.generatedAt,digest:pin.digest,sources:pin.sources,absentKeys:pin.absent.length}));return;}
 if(mode==="part"){const [pinFile,phase,f,s]=args,file=outFile(f),share=shareOf(s),p=await part(challenger,archiveFrom(process.env),readJson(pinFile),phase,{codeRevision,share});
  fs.writeFileSync(file,JSON.stringify(p)+"\n");console.log(JSON.stringify({phase,...script().brief(p.report)}));return;}
 if(mode==="merge"){const [pinFile,...files]=args,report=files.pop();if(report!==target)throw Error("invalid_output");
  const out=merge(challenger,readJson(pinFile),files.map(readJson),{codeRevision});
  fs.writeFileSync(target,JSON.stringify(out)+"\n");console.log(JSON.stringify(script().brief(out)));return;}
 throw Error("invalid_mode");
})().catch(e=>{
 // Diagnostics without data: error class, a sanitized message and the first in-repo stack frame (file:line).
 const frame=String(e?.stack??"").split("\n").map(l=>/\/(src|scripts)\/([a-z0-9-]+\.cjs):(\d+)/.exec(l)).find(Boolean);
 console.error(JSON.stringify({status:"challenger_split_failed",reason:/^[a-z_0-9]+$/.test(e?.message)?e.message:"unclassified",errorClass:e?.name??null,
  message:String(e?.message??"").replace(/[^A-Za-z0-9 _.:()'-]/g,"").slice(0,160),at:frame?frame[1]+"/"+frame[2]+":"+frame[3]:null}));process.exitCode=1;});
module.exports={prepare,part,merge,shareOf};
