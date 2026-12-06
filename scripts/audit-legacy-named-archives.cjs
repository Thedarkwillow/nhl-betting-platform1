"use strict";
// Counts-only provenance audit of research/ archives whose directory names mention the retired PickFinder service.
// A directory name is NEVER evidence of origin. Each record is classified from its own declared kind / schema / source,
// and its content digest must equal its filename. Offline; reads tracked files; publishes counts only (no rows, no player data).
const fs=require("node:fs"),path=require("node:path"),crypto=require("node:crypto");
const ROOT=path.resolve(__dirname,"..");
const sha=b=>crypto.createHash("sha256").update(b).digest("hex");
// Declared original publishers that are independent of the PickFinder service. "Declared" means stated inside the record;
// nothing here re-fetches the publisher. Rights are recorded separately and are NOT assumed from independence.
const INDEPENDENT=[
 {kind:"nba_official_web_final_history_v1",source:/^nba\.com official game box score$/,publisher:"NBA (nba.com official box score)",rights:"public official statistics; redistribution terms not verified here"},
 {kind:"nba_official_web_final_stat_details_v1",source:/^nba\.com official game box score$/,publisher:"NBA (nba.com official box score)",rights:"public official statistics; redistribution terms not verified here"},
 {kind:"nhl_official_recent_final_stats_v1",source:null,publisher:"NHL official final game statistics (declared by kind)",rights:"public official statistics; redistribution terms not verified here"},
 {kind:"nflverse_public_native_history_v1",source:null,publisher:"nflverse contributors (nflreadpy)",rights:"CC BY 4.0 (attribution required; separately licensed datasets excluded)"},
 {kind:"nfl_espn_gsis_crosswalk_v1",source:null,publisher:"ESPN identifiers joined to nflverse GSIS ids",rights:"identifier crosswalk; terms not verified here"}
];
const SERVICE=/pickfinder/i;
function classify(j){
 if(!j||typeof j!=="object"||Array.isArray(j))return {cls:"unclassified",label:"non-object"};
 const kind=j.kind||j.schema||null,src=typeof j.source==="string"?j.source:null;
 const hit=INDEPENDENT.find(x=>x.kind===kind&&(!x.source||(src&&x.source.test(src))));
 if(hit)return {cls:"independent_declared_publisher",label:kind,publisher:hit.publisher,rights:hit.rights};
 // A service signal is read from the fields that name a record's origin, not from key names such as pickfinderIdentityVerified.
 const originFields=[j.kind,j.schema,j.source,j.publisher,j.origin].filter(x=>typeof x==="string");
 if(originFields.some(x=>SERVICE.test(x))||(Array.isArray(j.rows)&&j.rows.some(r=>r&&typeof r.source==="string"&&SERVICE.test(r.source))))return {cls:"pickfinder_service_derived",label:String(kind||src)};
 if(j.responseSha256&&Array.isArray(j.links)&&"modelInputsApproved" in j)return {cls:"pickfinder_service_derived",label:"public page crawl (modelInputsApproved="+j.modelInputsApproved+")"};
 return {cls:"unclassified",label:String(kind||"no declared kind")};
}
function walk(d,out=[]){for(const e of fs.readdirSync(d,{withFileTypes:true})){const p=path.join(d,e.name);if(e.isDirectory())walk(p,out);else if(e.name.endsWith(".json"))out.push(p);}return out;}
function audit(root=ROOT){
 const base=path.join(root,"research"),out={};
 for(const d of fs.readdirSync(base).filter(n=>/pickfinder/i.test(n)).sort()){
  const files=walk(path.join(base,d)),by={};
  for(const f of files){
   const raw=fs.readFileSync(f),name=path.basename(f,".json"),sub=path.relative(path.join(base,d),path.dirname(f))||".";
   let j=null;try{j=JSON.parse(raw);}catch{}
   const c=classify(j),key=sub+" | "+c.cls+" | "+c.label,e=by[key]||(by[key]={subdirectory:sub,classification:c.cls,declaredKind:c.label,publisher:c.publisher||null,rights:c.rights||null,files:0,digestMatchesFilename:0,digestMismatch:0});
   e.files++;if(/^[a-f0-9]{64}$/.test(name)){sha(raw)===name?e.digestMatchesFilename++:e.digestMismatch++;}
  }
  out[d]={files:files.length,groups:Object.values(by).sort((a,b)=>b.files-a.files)};
 }
 const tot={independent_declared_publisher:0,pickfinder_service_derived:0,unclassified:0};
 for(const d of Object.values(out))for(const g of d.groups)tot[g.classification]+=g.files;
 return {kind:"legacy_named_archive_provenance_audit_v1",rule:"Classification uses each record's own declared kind/schema/source; directory names are ignored. Independent means a declared non-PickFinder original publisher, not verified redistribution rights. Service-derived records are retained as provenance only and must not feed new models.",totals:tot,directories:out};
}
if(require.main===module){
 const r=audit(),dst=path.join(ROOT,"research/provenance-audit-v1/legacy-named-archives.json");
 fs.mkdirSync(path.dirname(dst),{recursive:true});fs.writeFileSync(dst,JSON.stringify(r,null,1)+"\n");
 console.log(JSON.stringify(r.totals));for(const [d,x] of Object.entries(r.directories)){console.log(d,x.files);for(const g of x.groups)console.log("   ",g.files,g.classification,"|",g.subdirectory,"|",g.declaredKind.slice(0,60));}
}
module.exports={audit,classify};
