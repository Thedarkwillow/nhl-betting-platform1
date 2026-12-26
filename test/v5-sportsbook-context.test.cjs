"use strict";
const {test}=require("node:test"),a=require("node:assert/strict"),S=require("../scripts/v5-sportsbook-context.cjs");
test("no archived quotes means no lookup, and a failed read is not a price",async()=>{
 a.deepEqual(await S.lookup({read:async()=>null},["2026-12-25"]),{documents:0,quotes:0,forOffer:null});
 a.equal((await S.lookup({read:async()=>{throw Error("down");}},["2026-12-25"])).forOffer,null);
});
test("a resolved quote is used at its exact line and only when it was seen before the offer",async()=>{
 const P=require("../scripts/sportsbook-precapture-prices.cjs"),R=require("../scripts/report-sportsbook-discrepancy.cjs"),old=[P.readDate,R.resolve];
 P.readDate=async()=>[{}];R.resolve=async()=>({quotes:[{sport:"NBA",market:"points",eventId:1,playerId:2,book:"fanduel",line:20.5,overPrice:1.8,underPrice:2.1,observedAt:"2026-12-25T13:35:00Z"}]});
 try{
  const {forOffer:f}=await S.lookup({},["2026-12-25"]),g={sport:"NBA",market:"points",eventId:"1",playerId:"2",line:20.5,asOf:"2026-12-25T14:00:00Z"};
  a.ok(f(g)>.5&&f(g)<.6);a.equal(f({...g,line:21.5}),null);a.equal(f({...g,asOf:"2026-12-25T13:30:00Z"}),null);
 }finally{[P.readDate,R.resolve]=old;}
});
