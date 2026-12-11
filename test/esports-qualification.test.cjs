"use strict";
const {test}=require("node:test"),a=require("node:assert/strict"),{createHash}=require("node:crypto");
const E=require("../src/esports-qualification.cjs"),{coverage}=require("../src/qualification-coverage.cjs");
const hash=x=>createHash("sha256").update(x).digest("hex");
const now=Date.parse("2026-12-12T00:00:00Z"),at="2026-12-11T16:00:00Z",start="2026-12-11T19:00:00Z";
const BASES={COD:"morning/esports-cod-forecast-v1",VALORANT:"morning/esports-valorant-forecast-v1",DOTA2:"morning/esports-forecast-v1"};
function fixture({sport="COD",row={},grade={},readback="2026-12-11T16:01:00Z",missing=false,duplicate=false,badDigest=false,gradeDoc={}}={}){
 const base=BASES[sport],store=new Map(),set=(k,x)=>store.set(k,Buffer.from(JSON.stringify(x)+"\n")),dota=sport==="DOTA2",key0=dota?"offerId":"offerKey";
 const offer=dota?{offerId:"offer",tier:"standard",market:"kills",maps:[1,2],line:10.5,startAt:start,pHigher:.6,pLower:.4,historicalFrequency:{pHigher:.5,pLower:.5},...row}
  :{offerKey:"offer",tier:"standard",market:"MAPS 1-3 Kills",stat:"kills",line:10.5,maps:[1,2],startAt:start,forecast:{model:{pHigher:.6,pLower:.3},historicalFrequency:{pHigher:.5,pLower:.5}},...row};
 const d={kind:"restricted_esports_pregame_forecast_v1",sport,platform:dota?"Underdog":"PrizePicks",...(dota?{}:{source:"partner-api.prizepicks.com"}),modelRevision:"a".repeat(16),forecastAt:at,rows:[offer]};
 const raw=Buffer.from(JSON.stringify(d)+"\n"),key=base+"/2026-12-11/"+sport+"-"+(badDigest?"0".repeat(24):hash(raw).slice(0,24))+".json";
 store.set(key,raw);set(base+"/index/1.json",{key,at:readback});
 if(duplicate){const d2={...d,forecastAt:"2026-12-11T16:30:00Z"},raw2=Buffer.from(JSON.stringify(d2)+"\n"),key2=base+"/2026-12-11/"+sport+"-"+hash(raw2).slice(0,24)+".json";store.set(key2,raw2);set(base+"/index/2.json",{key:key2,at:"2026-12-11T16:31:00Z"});
  set(base+"/grades/"+hash(key2).slice(0,32)+".json",{kind:"restricted_esports_grade_v1",sport,forecastKey:key2,gradedAt:"2026-12-11T23:00:00Z",results:[{[key0]:"offer",status:"duplicate_excluded"}]});}
 const src={COD:"breakingpoint_match_games",VALORANT:"vlr_match_page",DOTA2:"opendota"}[sport];
 if(!missing)set(base+"/grades/"+hash(key).slice(0,32)+".json",{kind:"restricted_esports_grade_v1",...(dota?{}:{sport}),forecastKey:key,gradedAt:"2026-12-11T23:00:00Z",results:[{[key0]:"offer",status:"graded",actual:12,outcome:"higher",source:src,...(sport==="COD"?{modeMatch:true}:{}),...grade}],...gradeDoc});
 return {read:async k=>store.get(k)??null};
}
const only=sport=>({[sport]:E.TITLES[sport]});
test("COD valid archive is evaluated as a separate research-only title model",async()=>{const r=await E.run(fixture(),{now,titles:only("COD")});
 a.equal(r.coverage.COD.matched,1);a.equal(r.slices.length,1);const s=r.slices[0];a.equal(s.qualified,false);a.equal(s.frozen,false);a.equal(s.gatesMet,false);a.equal(s.model,"esports_cod");a.equal(s.brier,.11111);a.equal(s.tier,"standard");a.equal(s.sport,"COD");});
test("Valorant and Dota 2 archives are read with their own keys, platforms and sources",async()=>{
 const v=await E.run(fixture({sport:"VALORANT"}),{now,titles:only("VALORANT")});a.equal(v.coverage.VALORANT.matched,1);a.equal(v.slices[0].platform,"PrizePicks");
 const d=await E.run(fixture({sport:"DOTA2"}),{now,titles:only("DOTA2")});a.equal(d.coverage.DOTA2.matched,1);a.equal(d.slices[0].platform,"Underdog");a.equal(d.slices[0].brier,.16);});
test("Dota rows without an archived historical baseline are counted, not guessed",async()=>{const d=await E.run(fixture({sport:"DOTA2",row:{historicalFrequency:undefined}}),{now,titles:only("DOTA2")});a.equal(d.coverage.DOTA2.missingBaseline,1);a.equal(d.slices.length,0);});
test("rows frozen before tiers were recorded form their own group, never pooled with Standard",async()=>{const r=await E.run(fixture({row:{tier:null}}),{now,titles:only("COD")});a.equal(r.slices[0].tier,"unlabelled_pre_tier");});
test("COD mode mismatches are graded and counted (no hindsight selection)",async()=>{const r=await E.run(fixture({grade:{modeMatch:false}}),{now,titles:only("COD")});a.equal(r.coverage.COD.matched,1);a.equal(r.coverage.COD.modeMismatch,1);});
for(const [name,opts,field] of [["late readback",{readback:"2026-12-11T18:50:00Z"},"late"],["missing grade",{missing:true},"missingGrade"],["wrong outcome",{grade:{outcome:"lower"}},"invalidEvidence"],
 ["wrong source",{grade:{source:"other"}},"invalidEvidence"],["invalid digest",{badDigest:true},"invalidEvidence"],["no historical baseline",{row:{forecast:{model:{pHigher:.6,pLower:.3}}}},"missingBaseline"],
 ["push",{grade:{actual:10.5,outcome:"push"}},"push"],["void",{grade:{status:"void",reason:"listed_map_not_played"}},"void"],["grade for another forecast",{gradeDoc:{forecastKey:"x"}},"invalidEvidence"]])
 test(name,async()=>{const r=await E.run(fixture(opts),{now,titles:only("COD")});a.equal(r.coverage.COD[field],1);a.equal(r.slices.length,0);});
test("an offer frozen twice counts once (grader marks the later copy duplicate_excluded)",async()=>{const r=await E.run(fixture({duplicate:true}),{now,titles:only("COD")});a.equal(r.coverage.COD.matched,1);a.equal(r.coverage.COD.duplicates,1);a.equal(r.slices[0].rows,1);});
test("CS2 and LoL gaps are explicit",async()=>{const r=await E.run({read:async()=>null},{now});a.ok(r.notIntegrated.CS2&&r.notIntegrated.LOL);a.equal(r.coverage.DOTA2.documents,0);});
test("traditional coverage explains every snapshot row and graded rows with no snapshot",()=>{
 const rows=[{platform:"PrizePicks",sport:"NHL",tier:"goblin",offerId:"1",asOf:"2026-12-10T14:00:00Z",startAt:"2026-12-11T00:00:00Z",pHigher:{v1:.6}},
  {platform:"PrizePicks",sport:"NHL",tier:"goblin",offerId:"2",asOf:"2026-12-10T14:00:00Z",startAt:"2026-12-11T00:00:00Z",pHigher:{v1:.6}},
  {platform:"Underdog",sport:"NBA",tier:"standard",offerId:"3",asOf:"2026-12-10T14:00:00Z",startAt:"2026-12-11T03:00:00Z",pHigher:{v1:.6}},
  {platform:"Underdog",sport:"NBA",tier:"standard",offerId:"4",asOf:"2026-12-10T14:00:00Z",startAt:"2026-12-11T03:00:00Z",pHigher:{v1:.6}},
  {platform:"Underdog",sport:"NFL",tier:"standard",offerId:"5",asOf:"2026-12-10T14:00:00Z",startAt:"2026-12-14T18:00:00Z",pHigher:{v1:.6}}];
 const grades=[{platform:"PrizePicks",sport:"NHL",tier:"goblin",offerId:"1",asOf:"2026-12-10T14:00:00Z",outcome:"higher",baseline:{higher:1,lower:1}},
  {platform:"Underdog",sport:"NBA",tier:"standard",offerId:"3",asOf:"2026-12-10T14:00:00Z",outcome:"lower",baseline:{higher:1,lower:1}},
  {platform:"Underdog",sport:"NBA",tier:"standard",offerId:"4",asOf:"2026-12-10T14:00:00Z",outcome:"higher"},
  {platform:"Underdog",sport:"NFL",tier:"standard",offerId:"5",asOf:"2026-12-10T14:00:00Z",outcome:"pending"},
  {platform:"PrizePicks",sport:"NHL",tier:"goblin",offerId:"9",asOf:"2026-12-10T14:00:00Z",outcome:"lower",baseline:{higher:1,lower:1}},
  {platform:"PrizePicks",sport:"NHL",tier:"goblin",offerId:"8",asOf:"2026-12-01T14:00:00Z",outcome:"lower",baseline:{higher:1,lower:1}}];
 const c=coverage([{readbackAt:"2026-12-11T02:30:00Z",rows:rows.slice(0,2)},{readbackAt:"2026-12-10T20:00:00Z",rows:rows.slice(2)}],grades);
 a.deepEqual(c["NHL|PrizePicks|goblin"],{snapshotRows:2,lateReadback:2,noSettlement:0,pending:0,void:0,push:0,missingBaseline:0,joined:0,gradedWithoutSnapshot:1});
 a.equal(c["NBA|Underdog|standard"].joined,1);a.equal(c["NBA|Underdog|standard"].missingBaseline,1);a.equal(c["NFL|Underdog|standard"].pending,1);});
