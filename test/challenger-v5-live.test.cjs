"use strict";
const test=require("node:test"),assert=require("node:assert");
const V5=require("../src/challenger-v5-evaluation.cjs");
test("combineV5 equals V4 when no layer has weight",()=>{
 assert.equal(V5.combineV5(0.62,{injury:0.8,opponent:0.3},{injuryRedistribution:{w:0},opponentAbsence:{w:0}},false),0.62);
 assert.equal(V5.combineV5(0.62,{injury:0.8},{},false),0.62);
});
test("combineV5 blends only weighted layers and abstains when ruled out",()=>{
 assert.ok(Math.abs(V5.combineV5(0.6,{injury:0.8},{injuryRedistribution:{w:0.5}},false)-0.7)<1e-12);
 assert.equal(V5.combineV5(0.6,{injury:null},{injuryRedistribution:{w:0.5}},false),0.6);
 assert.equal(V5.combineV5(0.6,{},{},true),null);
 assert.equal(V5.combineV5(NaN,{},{},false),null);
});
test("infoFor uses archived pregame decisions when no official report",()=>{
 const d={injuryStatus:"active",availabilityIds:{teammatesOut:["1"],opponentOut:["2"]}};
 const i=V5.infoFor({},null,()=>d);
 assert.deepEqual(i,{selfOut:false,teammatesOut:["1"],teammatesQuestionable:[],opponentOut:["2"]});
 assert.equal(V5.infoFor({},null,()=>null),null);
 assert.equal(V5.infoFor({},null,()=>({injuryStatus:"out",availabilityIds:{}})).selfOut,true);
});
test("layerInputs short-circuits on self out",()=>{assert.deepEqual(V5.layerInputs({},null,[],{selfOut:true},{},0.5),{selfOut:true});});
