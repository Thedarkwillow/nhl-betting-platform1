"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const {keyFor,archive,readRecent}=require("../scripts/archive-kashrock-r2.cjs");
function fake(){const m=new Map();return {m,async read(k,o){if(!m.has(k)){if(o?.missingOk)return null;throw Error("missing");}return m.get(k);},async putIfAbsent(k,b){if(m.has(k))return false;m.set(k,Buffer.from(b));return true;}};}
const doc=(rows=[])=>Buffer.from(JSON.stringify({kind:"restricted_kashrock_source_observations_v1",originalOffersVerified:false,rows})+"\n");
test("scheduled slots and manual runs get distinct immutable keys",()=>{
 a.match(keyFor("2026-12-06T14:27:00Z").key,/2026-12-06\/06\.json$/);
 a.match(keyFor("2026-12-06T17:27:00Z").key,/2026-12-06\/09\.json$/);
 a.match(keyFor("2026-12-06T20:00:00Z",{runId:"5",attempt:"1"}).key,/manual-5-1\.json$/);
});
test("archives with readback, never replaces the first slot capture, and reads recent files",async()=>{
 const f=fake();
 const r=await archive(f,doc([{x:1}]),{now:"2026-12-06T14:27:00Z"});
 a.equal(r.status,"kashrock_r2_archive_verified");a.equal(r.rows,1);
 const later=await archive(f,doc([{x:2}]),{now:"2026-12-06T14:50:00Z"});
 a.equal(later.rows,1);a.equal(f.m.size,2);
 a.ok(Buffer.from(f.m.get("morning/esports-kashrock-v1/2026-12-06/06.json")).toString().includes('"x":1'));
 const got=await readRecent(f,{now:"2026-12-06T20:00:00Z",days:2});
 a.equal(got.files.length,1);
});
test("invalid or offer-verified payloads are rejected",async()=>{
 await a.rejects(archive(fake(),Buffer.from(JSON.stringify({kind:"x"}))));
 await a.rejects(archive(fake(),Buffer.from(JSON.stringify({kind:"restricted_kashrock_source_observations_v1",originalOffersVerified:true,rows:[]}))));
});
test("KashRock workflows no longer reference the legacy private repository",()=>{
 const fs=require("fs");
 for(const f of ["kashrock-private-source-capture","kashrock-archive-readiness"]){
  const y=fs.readFileSync(".github/workflows/"+f+".yml","utf8");
  a.doesNotMatch(y,/PRIVATE_RESEARCH_REPO_TOKEN|Thedarkwillow\/nhl-betting-platform\b(?!1)/);a.match(y,/MORNING_R2_BUCKET/);
 }
});
