"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const fs=require("node:fs"),path=require("node:path");
const {bundle}=require("../scripts/build-lineup-engine-bundle.cjs");
const chk=require("../assets/lineup-research-check.js"),engine=require("../assets/research-lineup-engine.js"),src=require("../src/research-lineup-engine.cjs");
test("browser bundle is regenerated from the engine source (no drift)",()=>{
 a.equal(fs.readFileSync(path.join(__dirname,"../assets/research-lineup-engine.js"),"utf8"),bundle(),"run node scripts/build-lineup-engine-bundle.cjs");
});
test("panel evaluates 2-6 legs with the real engine and shows the worst-case headline",()=>{
 for(let size=2;size<=6;size++){
  const state={platform:"PrizePicks",playType:"power",size,legs:[0.6,0.58,0.57,0.56,0.55,0.55].map((p,i)=>({p,tier:"standard",game:Math.floor(i/2)+1,side:i%2?"b":"a"}))};
  const e=chk.run(engine,state);a.equal(e.status,"evaluated");a.equal(e.size,size);
  const ref=src.evaluateLineup({platform:"PrizePicks",playType:"power",legs:chk.legsFrom(state),sims:60000,uncertaintyDraws:0});a.deepEqual(e,ref);
  const html=chk.resultHtml(e);a.match(html,/worst case/);a.match(html,/Nothing is placed/);
  if(e.correlationsUnknown.length)a.match(html,/varied over plausible ranges/);
 }
 a.match(chk.resultHtml({status:"not_permitted_or_unsupported",restrictions:["size_outside_2_6"]}),/Not evaluated/);
 a.match(chk.shell({size:2}),/not calibrated/);
});
