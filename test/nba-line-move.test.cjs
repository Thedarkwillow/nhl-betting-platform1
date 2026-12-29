"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const M=require("../src/nba-line-move.cjs"),E=require("../scripts/evaluate-nba-line-move.cjs");
const iso=t=>new Date(t).toISOString(),H=3600000,D=24*H,T0=Date.parse("2026-12-15T18:00:00Z");
let seed=7;const rnd=()=>(seed=(seed*1103515245+12345)%2147483648)/2147483648;
const fam=(p,pl,g,m,tier)=>JSON.stringify([p,"NBA",pl,g,m,tier]);
const offer=(platform,id,player,game,market,tier,line,at,startAt,x={})=>({type:"new_offer",newFamily:true,at:iso(at),platform,offerId:id,family:fam(platform,player,game,market,tier),tier,line,startAt:iso(startAt),sides:platform==="Underdog"?{higher:1,lower:1}:null,...x});
// Underdog opens first at the fair line; PrizePicks opens off it and later moves to it.
function world({days=8,players=60}={}){
 const events=[],identities=new Map(),finals=[];
 for(let p=0;p<players;p++)for(let g=1;g<=20;g++)finals.push({market:"points",playerId:"p"+p,eventId:"old"+g,startAt:iso(T0-g*2*D),availableAt:iso(T0-g*2*D+6*H),value:18+((p+g)%5),team:"T"+(p%6),workload:{unit:"minutes",value:30}});
 for(let d=0;d<days;d++)for(let p=0;p<players;p++){
  const open=T0+d*D,start=open+8*H,fair=20.5,gap=[-1,0,1][Math.floor(rnd()*3)],pp="pp"+d+"_"+p,ud="ud"+d+"_"+p,ev="g"+d;
  events.push(offer("Underdog",ud,"u"+p,"ug"+d,"pts","balanced",fair,open-H,start));
  events.push(offer("PrizePicks",pp,"x"+p,"xg"+d,"Points","standard",fair-gap,open,start));
  if(gap)events.push({type:"line_change",at:iso(open+3*H),platform:"PrizePicks",offerId:pp,line:fair});
  for(const [k,pf] of [[pp,"PrizePicks"],[ud,"Underdog"]])identities.set(pf+"|"+k,{playerId:"p"+p,eventId:ev,market:"points",tier:"standard",v1:0.5+0.01*(rnd()-0.5),v4:0.5,readyAt:iso(open+H)});
  finals.push({market:"points",playerId:"p"+p,eventId:ev,startAt:iso(start),availableAt:iso(start+4*H),value:Math.round(fair+(rnd()-0.5)*4),team:"T"+(p%6),workload:{unit:"minutes",value:30}});
 }
 events.sort((a,b)=>a.at.localeCompare(b.at));return {events,identities,finals,now:T0+days*D+D};
}
test("the model learns a real cross-platform signal on later dates only",()=>{
 const w=world(),{rows}=M.buildRows(w),f=M.walkForward(rows);
 assert.ok(f.fits.length>=3);
 for(const x of f.fits)assert.ok(x.trained<rows.length);
 const e=M.evaluate(f.rows.filter(r=>r.platform==="PrizePicks"),"PrizePicks");
 assert.ok(e.direction.model.mean>0.95);assert.ok(e.hit.all.mean>0.55);
 assert.equal(e.hit.top.breakEven.power2.need,0.577);
});
test("nothing after the decision clock changes the inputs",()=>{
 const w=world({days:5}),base=M.buildRows(w).rows,row=base.find(r=>r.platform==="PrizePicks"&&r.slate==="2026-12-17");
 const later=[...w.events,{type:"line_change",at:iso(row.t+60000),platform:"Underdog",offerId:row.key.split("|")[1].replace("pp","ud"),line:30.5}].sort((a,b)=>a.at.localeCompare(b.at));
 const finals=[...w.finals,{market:"points",playerId:row.prop.split("|")[0],eventId:"late",startAt:iso(row.t-H),availableAt:iso(row.t+H),value:60,team:"T0"}];
 const again=M.buildRows({...w,events:later,finals}).rows.find(r=>r.key===row.key);
 assert.deepEqual([again.signed,again.unsigned],[row.signed,row.unsigned]);
});
test("training rows all started before the first decision of the tested day",()=>{
 const {rows}=M.buildRows(world()),slate="2026-12-20",cut=Math.min(...rows.filter(r=>r.slate===slate).map(r=>r.t));
 const flipped=rows.map(r=>r.start>=cut?{...r,move:-r.move,result:r.result&&-r.result}:r),p=xs=>M.walkForward(xs,{from:slate,to:slate}).rows.map(r=>r.pHigher);
 assert.ok(p(rows).length);assert.deepEqual(p(flipped),p(rows));
});
test("scored mode drops an opening line that moved before the forecast existed",()=>{
 const w=world({days:1,players:1}),pp=w.events.find(e=>e.platform==="PrizePicks");
 w.events=w.events.filter(e=>e.type==="new_offer");w.events.push({type:"line_change",at:iso(T0+H/2),platform:"PrizePicks",offerId:pp.offerId,line:33.5});
 assert.equal(M.buildRows(w).rows.filter(r=>r.platform==="PrizePicks").length,1);
 const s=M.buildRows({...w,mode:"scored"});assert.equal(s.rows.filter(r=>r.platform==="PrizePicks").length,0);assert.equal(s.counts.lineGone,1);
});
test("gap offers and priced Underdog lines are never opening lines",()=>{
 const w=world({days:1,players:2});w.events[0].sides={higher:0.8,lower:1.1};w.events.find(e=>e.platform==="PrizePicks").afterGapMinutes=90;
 const r=M.buildRows(w);assert.equal(r.counts.opening,3);assert.equal(r.counts.notStandard,1);assert.equal(r.rows.length,2);
});
test("closing line ignores changes after the start and removal markers",()=>{
 const o=[...M.offersFrom([offer("PrizePicks","a","x","g","Points","standard",10.5,T0,T0+H),{type:"line_change",at:iso(T0+1),platform:"PrizePicks",offerId:"a",line:11.5},
  {type:"removed",at:iso(T0+2),platform:"PrizePicks",offerId:"a",line:11.5},{type:"reposted",at:iso(T0+2*H),platform:"PrizePicks",offerId:"a",line:14.5}]).values()];
 assert.equal(M.closing(o,iso(T0+H)),11.5);assert.equal(M.stateAt(o[0],T0+3).on,false);
});
test("signed logistic mirrors, auc and dedupe behave",()=>{
 const X=Array.from({length:200},()=>[rnd()-0.5,rnd()-0.5]),m=M.fitLogistic(X,X.map(x=>Number(x[0]>0)),{signed:true});
 assert.ok(Math.abs(m.p([0.3,0.1])+m.p([-0.3,-0.1])-1)<1e-9);assert.ok(m.p([0.4,0])>0.7);
 assert.equal(M.auc([1,2,3,4],x=>x,x=>x>2),1);
 assert.equal(M.dedupe([{platform:"PrizePicks",prop:"a"},{platform:"Underdog",prop:"a"},{platform:"Underdog",prop:"b"}]).length,2);
});
test("the report carries aggregates only",()=>{
 const s=JSON.stringify(E.report(world({days:6})));assert.ok(!/pp\d_|\bp\d+\b/.test(s));
 assert.equal(E.trim({type:"new_offer",platform:"PrizePicks",source:[1],player:"Name"}).player,undefined);
});
