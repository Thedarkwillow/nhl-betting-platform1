"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const Q=require("../src/model-qualification.cjs");
test("slices qualify independently; only archived pregame predictions read back 15+ min before start count",()=>{
 const snaps=[],grades=[];
 for(let d=0;d<12;d++)for(let i=0;i<30;i++){const asOf="2026-12-"+String(10+d).padStart(2,"0")+"T14:00:00Z",start="2026-12-"+String(10+d).padStart(2,"0")+"T23:00:00Z",y=(i%10)<7;
  const id="o"+d+"_"+i;snaps.push({readbackAt:"2026-12-"+String(10+d).padStart(2,"0")+"T15:45:00Z",rows:[{platform:"PrizePicks",tier:"goblin",sport:"NHL",market:"sog",offerId:id,asOf,startAt:start,pHigher:{v4:0.7,v1:0.5}}]});
  grades.push({platform:"PrizePicks",offerId:id,asOf,outcome:y?"higher":"lower",baseline:{higher:0.5,lower:0.5}});}
 const s=Q.evaluate(snaps,grades),v4=s.find(x=>x.model==="v4"),v1=s.find(x=>x.model==="v1");
 a.equal(v4.rows,360);a.equal(v4.slates,12);a.equal(v4.qualified,true);a.equal(v1.qualified,false);
 const late=Q.evaluate(snaps.map(x=>({...x,readbackAt:"2026-12-31T00:00:00Z"})),grades);a.equal(late.length,0);
});
