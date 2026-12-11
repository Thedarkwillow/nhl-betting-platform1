"use strict";
const {test}=require("node:test"),a=require("node:assert/strict"),{createHash}=require("node:crypto");
const E=require("../scripts/esports-qualification-reader.cjs");
const hash=x=>createHash("sha256").update(x).digest("hex");
const now=Date.parse("2026-12-12T00:00:00Z"),at="2026-12-11T16:00:00Z",start="2026-12-11T19:00:00Z";
function fixture({sport="COD",row={},grade={},readback="2026-12-11T16:01:00Z",missing=false,duplicate=false,badDigest=false}={}){
 const base="morning/esports-"+sport.toLowerCase()+"-forecast-v1",store=new Map(),set=(k,x)=>store.set(k,Buffer.from(JSON.stringify(x)+"\n"));
 const offer={offerKey:"offer",tier:"standard",market:"kills",stat:"kills",line:10.5,maps:[1,2],startAt:start,forecast:{model:{pHigher:.6,pLower:.3},historicalFrequency:{pHigher:.5,pLower:.5}},...row};
 const d={kind:"restricted_esports_pregame_forecast_v1",sport,platform:"PrizePicks",source:"partner-api.prizepicks.com",modelRevision:"a".repeat(16),forecastAt:at,rows:[offer]};
 const raw=Buffer.from(JSON.stringify(d)+"\n"),key=base+"/2026-12-11/"+sport+"-"+(badDigest?"0".repeat(24):hash(raw).slice(0,24))+".json";
 store.set(key,raw);set(base+"/index/1.json",{key,at:readback});if(duplicate)set(base+"/index/2.json",{key,at:readback});
 if(!missing)set(base+"/grades/"+hash(key).slice(0,32)+".json",{kind:"restricted_esports_grade_v1",sport,forecastKey:key,gradedAt:"2026-12-11T23:00:00Z",results:[{offerKey:"offer",status:"graded",actual:12,outcome:"higher",source:sport==="COD"?"breakingpoint_match_games":"vlr_match_page",modeMatch:true,...grade}]});
 return {read:async k=>store.get(k)??null};
}
test("COD valid archive grades as a separate research-only model",async()=>{const r=await E.run(fixture(),{now});a.equal(r.coverage.COD.matched,1);a.equal(r.slices.length,1);a.equal(r.slices[0].qualified,false);a.equal(r.slices[0].frozen,false);a.equal(r.slices[0].model,"esports_model");a.equal(r.slices[0].brier,.11111);});
test("Valorant example matches independently",async()=>{const r=await E.run(fixture({sport:"VALORANT"}),{now});a.equal(r.coverage.VALORANT.matched,1);a.equal(r.slices[0].sport,"VALORANT");});
for(const [name,opts,field] of [["late",{readback:"2026-12-11T18:55:00Z"},"late"],["missing grade",{missing:true},"missingGrade"],["mode mismatch",{grade:{modeMatch:false}},"invalidEvidence"],["wrong outcome",{grade:{outcome:"lower"}},"invalidEvidence"],["invalid digest",{badDigest:true},"invalidEvidence"],["no historical baseline",{row:{forecast:{model:{pHigher:.6,pLower:.3}}}},"missingBaseline"],["push",{grade:{outcome:"push",status:"graded"}},"nonDecided"]])test(name,async()=>{const r=await E.run(fixture(opts),{now});a.equal(r.coverage.COD[field],1);a.equal(r.slices.length,0);});
test("duplicate archive index is not double counted",async()=>{const r=await E.run(fixture({duplicate:true}),{now});a.equal(r.coverage.COD.matched,1);a.equal(r.coverage.COD.duplicates,1);a.equal(r.slices[0].rows,1);});
