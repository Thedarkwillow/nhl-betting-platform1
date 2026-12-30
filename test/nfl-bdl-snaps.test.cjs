"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const {norm,bindSnaps}=require("../scripts/evaluate-nfl-bdl-snaps.cjs");
test("exact bindings for games and players; ambiguity and bad percentages refused",()=>{
 a.equal(norm("Marvin Harrison Jr."),"marvinharrison");
 const ix={games:new Map([["2026|13|ATL|DET","2026_13_DET_ATL"]]),roster:new Map([["2026|13|DET|amonrastbrown",new Set(["00-1"])],["2026|13|DET|jamesonwilliams",new Set(["00-2","00-3"])]])};
 const base={observedAt:"2026-12-01T10:00:00Z",season:2026,week:13,home:"ATL",away:"DET",team:"DET"};
 const r=bindSnaps([{...base,name:"Amon-Ra St. Brown",snaps:60,pct:0.9},{...base,name:"Jameson Williams",snaps:50,pct:0.75},{...base,name:"Nobody",snaps:10,pct:0.1},{...base,name:"Amon-Ra St. Brown",snaps:60,pct:0.2},{...base,home:"XXX",name:"Amon-Ra St. Brown",snaps:60,pct:0.9}],ix);
 a.deepEqual(r.reasons,{bound:1,player_ambiguous:1,player_unbound:1,inconsistent_percentage:1,game_unbound:1});
 const s=r.map.get("2026_13_DET_ATL|00-1");a.equal(s.teamPlays,67);a.equal(s.availableAt,"2026-12-01T10:00:00Z");
});
test("the index joins games and rosters across archive files and refuses an empty archive",()=>{
 const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),{nflverseIndex}=require("../scripts/evaluate-nfl-bdl-snaps.cjs");
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"nfl-index-")),dir=path.join(root,"research/pickfinder-public-nfl-v1/season");fs.mkdirSync(dir,{recursive:true});
 const put=(name,d)=>fs.writeFileSync(path.join(dir,name+".json"),JSON.stringify(d)),kind="nflverse_public_native_history_v1";
 try{
  a.throws(()=>nflverseIndex(root),/nflverse_index_empty/);
  put("a",{kind,season:2026,games:[{week:13,home:"ATL",away:"DET",gameId:"g1"}],rosters:[{season:2026,week:13,team:"DET",name:"Same Name",gsisId:"00-1"}]});
  put("b",{kind,season:2026,games:[{week:14,home:"DET",away:"ATL",gameId:"g2"}],rosters:[{season:2026,week:13,team:"DET",name:"Same Name Jr.",gsisId:"00-2"}]});
  put("c",{kind:"other",season:2026,games:[{week:15,home:"DET",away:"ATL",gameId:"g3"}]});
  const ix=nflverseIndex(root);
  a.deepEqual([...ix.games.values()],["g1","g2"]);a.deepEqual([...ix.roster.get("2026|13|DET|samename")],["00-1","00-2"]);
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});
