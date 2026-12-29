"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const X=require("../src/price-edge.cjs"),S=require("../scripts/price-edge.cjs");
const near=(a,b,e=0.01)=>assert.ok(Math.abs(a-b)<=e,a+" vs "+b);
const start="2026-12-20T03:00:00Z",asOf="2026-12-19T17:00:00Z";
const q=(book,line,o,u,observedAt="2026-12-19T16:35:00Z")=>({sport:"NBA",market:"points",eventId:"1",playerId:"2",book,line,overPrice:o,underPrice:u,observedAt});
const row=(x={})=>({sport:"NBA",market:"points",eventId:"1",playerId:"2",platform:"PrizePicks",tier:"standard",offerId:"a",line:20.5,sides:["Higher","Lower"],slot:"09",asOf,startAt:start,outcome:"higher",...x});
const phi=new Map([["NBA|points",3]]);

test("a price converts to other lines and back",()=>{
 for(const [line,p,f] of [[20.5,0.5,3],[2.5,0.6,1.3],[250.5,0.45,20],[24,0.5,1]]){const m=X.impliedMean(line,p,f);near(X.share(m,f,line),p,0.001);}
 const m=X.impliedMean(20.5,0.5,3);assert.ok(X.share(m,3,18.5)>0.55);assert.ok(X.share(m,3,22.5)<0.45);
 near(X.share(1.5,1,1.5),1-Math.exp(-1.5)*2.5,0.01); // Poisson limit
 assert.equal(X.impliedMean(20.5,1,3),null);
});
test("dispersion uses only games before the cutoff",()=>{
 const g=(p,i,value,startAt)=>({sport:"NBA",market:"points",playerId:"p"+p,eventId:"e"+i,startAt,value});
 const old=[];for(let p=0;p<25;p++)for(let i=0;i<10;i++)old.push(g(p,i,i%2?10:20,"2026-11-0"+(i%9+1)+"T00:00:00Z"));
 const a=X.dispersion(old,"2026-12-01T00:00:00Z"),b=X.dispersion([...old,...old.map(h=>({...h,eventId:"x"+h.eventId,value:500,startAt:"2026-12-05T00:00:00Z"}))],"2026-12-01T00:00:00Z");
 near(a.get("NBA|points"),27.78/15,0.01);assert.deepEqual([...a],[...b]);
});
test("consensus ignores later, stale and one-sided quotes, and takes the median book",()=>{
 const c=X.consensus([q("a",22.5,1.91,1.91),q("b",22.5,1.91,1.91),q("c",30.5,1.91,1.91),q("d",5.5,1.91,1.91,"2026-12-19T17:00:01Z"),q("e",5.5,1.91,1.91,"2026-12-19T12:00:00Z"),q("f",5.5,1.91,0)],20.5,asOf,3);
 assert.equal(c.books,3);assert.equal(c.exact,0);assert.equal(c.bookLine,22.5);assert.ok(c.p>0.57&&c.p<0.65);
});
test("the scanner prices both sides, needs two books and never prices a Goblin payout",()=>{
 const quotes=[q("a",23.5,1.91,1.91),q("b",23.5,1.91,1.91)];
 const one=X.price([row()],[quotes[0]],phi);assert.equal(one.counts.oneBook,1);assert.equal(one.rows.length,0);
 const p=X.price([row(),row({offerId:"g",tier:"goblin",line:15.5,sides:["Higher"]}),row({offerId:"u",platform:"Underdog",tier:"native_variant",line:20.5,nativeOffer:{selections:[{side:"higher",payoutMultiplier:0.8},{side:"lower",payoutMultiplier:1.1}]}}),row({market:"fantasyTenths"}),row({period:"q1"})],quotes,phi);
 assert.equal(p.counts.priced,3);
 const f=X.flags(p.rows);assert.equal(f.length,1);assert.equal(f[0].platform,"PrizePicks");assert.equal(f[0].side,"higher");
 const r=X.scanReport(p.rows);assert.equal(r["PrizePicks|goblin"].payout,"unknown");assert.equal(r.PrizePicks["value>=0.56"].hit.mean,1);
});
test("hit rate and payout-adjusted rate differ on a reduced multiplier, and pushes are left out",()=>{
 const s=X.score([{side:"higher",outcome:"higher",p:0.7,mult:0.75,slate:"a"},{side:"higher",outcome:"push",p:0.7,mult:0.75,slate:"a"}]);
 assert.equal(s.hit.n,1);assert.equal(s.payoutAdjusted.mean,0.75);
 assert.equal(X.score([{side:"higher",outcome:"higher",p:0.7,mult:null,slate:"a"}]).payoutAdjusted,null);
});
test("line shopping takes the lower line for Higher and the higher line for Lower",()=>{
 const book={p:0.5,books:2,bookLine:20.5};
 const pairs=X.shop([{...row(),book:{...book,p:0.45}},{...row({platform:"Underdog",offerId:"u",line:19.5,nativeOffer:{selections:[{side:"higher",payoutMultiplier:1},{side:"lower",payoutMultiplier:1}]}}),book:{...book,p:0.52}}]);
 assert.deepEqual(pairs.map(x=>[x.side,x.best.platform]),[["higher","Underdog"],["lower","PrizePicks"]]);
});
const fam=(p,tier)=>JSON.stringify([p,"NBA","pl","ga","Points",tier]);
const ev=(type,at,x={})=>({type,at,platform:"PrizePicks",sport:"NBA",offerId:"a",line:20.5,...(type==="new_offer"?{family:fam("PrizePicks","standard"),newFamily:true,startAt:start}:{}),...x});
const polls={"PrizePicks|NBA":[Date.parse("2026-12-19T16:00:00Z"),Date.parse("2026-12-20T02:45:00Z")]};
test("closing-line value follows the main line, for the pick's own side",()=>{
 const T=X.timelines([ev("new_offer","2026-12-19T16:00:00Z"),ev("line_change","2026-12-19T20:00:00Z",{line:22.5}),ev("line_change","2026-12-20T03:05:00Z",{line:9.5})],polls);
 const mk=x=>S.pick(row(x),x.p,"m");
 const up=X.clv([mk({p:0.6})],T,phi),down=X.clv([mk({p:0.4})],T,phi);
 assert.equal(up.counts.measured,1);assert.ok(up.rows[0].clv>0.05);near(up.rows[0].clv,-down.rows[0].clv,1e-9);assert.equal(up.rows[0].move,1);
});
test("a goblin is measured on the standard line of the same prop",()=>{
 const T=X.timelines([ev("new_offer","2026-12-19T16:00:00Z"),ev("new_offer","2026-12-19T16:00:00Z",{offerId:"g",line:15.5,family:fam("PrizePicks","goblin")}),ev("line_change","2026-12-19T20:00:00Z",{line:18.5})],polls);
 const r=X.clv([S.pick(row({offerId:"g",tier:"goblin",line:15.5,sides:["Higher"]}),0.8,"m")],T,phi).rows[0];assert.ok(r.clv<0);
 assert.equal(S.pick(row({tier:"goblin",sides:["Higher"]}),0.3,"m"),null);
});
test("no close is claimed without a poll near the start, after a removal or on a line mismatch",()=>{
 const T=X.timelines([ev("new_offer","2026-12-19T16:00:00Z"),ev("removed","2026-12-19T22:00:00Z")],polls),p=S.pick(row(),0.6,"m");
 assert.equal(X.clv([p],T,phi).counts.not_listed_at_close,1);
 assert.equal(X.clv([p],X.timelines([ev("new_offer","2026-12-19T16:00:00Z")],{"PrizePicks|NBA":[Date.parse("2026-12-19T16:00:00Z")]}),phi).counts.no_poll_near_start,1);
 assert.equal(X.clv([{...p,line:19.5}],T,phi).counts.lineMismatch,1);assert.equal(X.clv([{...p,offerId:"zz"}],T,phi).counts.notInLedger,1);
});
test("market moves count true openings only",()=>{
 const later={offerId:"b",family:JSON.stringify(["PrizePicks","NBA","p2","ga","Points","standard"])};
 const T=X.timelines([ev("new_offer","2026-12-19T16:00:00Z"),ev("line_change","2026-12-19T18:00:00Z",{line:21.5}),ev("new_offer","2026-12-19T16:00:00Z",{...later,afterGapMinutes:90})],polls);
 const m=X.moves(T,Date.parse("2026-12-21T00:00:00Z"));assert.equal(m.counts.openings,1);assert.equal(m.rows[0].hoursToFirstMove,2);assert.equal(m.rows[0].close,21.5);
 const s=X.softReport(m.rows,{minProps:1});assert.equal(s.sports[0].moved.mean,1);
});
test("esports captures: a baseline prop is not an opening",()=>{
 const r=(id,line)=>({projectionId:id,line,tier:"standard",stat:"kills",maps:[1,2],eventStartsAt:start});
 const m=X.esportsMoves("CS2",[{at:"2026-12-19T10:00:00Z",rows:[r("old",30.5)]},{at:"2026-12-19T12:00:00Z",rows:[r("old",31.5),r("new",28.5)]},{at:"2026-12-19T15:00:00Z",rows:[r("new",29.5)]}],Date.parse("2026-12-21T00:00:00Z"));
 assert.equal(m.length,1);assert.equal(m[0].line,28.5);assert.equal(m[0].close,29.5);assert.equal(m[0].hoursToFirstMove,3);
});
test("ledger input marks the unlabelled gap poll, and the public file refuses identifiers",()=>{
 const l=S.ledger({at:"2026-12-13T20:00:00Z",state:{offers:{x:{platform:"PrizePicks",sport:"NBA",offerId:"s",family:fam("PrizePicks","standard"),line:1.5,startAt:start}}}},[["2026-12-14",[{at:"2026-12-15T01:00:00Z",okScopes:["PrizePicks|NBA"],events:[{type:"new_offer",newFamily:true,at:"2026-12-15T01:00:00Z",platform:"PrizePicks",sport:"NBA",offerId:"a",family:fam("PrizePicks","standard"),line:2.5,startAt:start}]}]]]);
 assert.equal(l.events.length,2);assert.ok(l.events.every(e=>e.excluded));assert.equal(l.polls["PrizePicks|NBA"].length,1);
 const ok={kind:S.KIND,modelApproved:false,researchOnly:true,paidRequests:0};assert.ok(S.validatePublic(ok));assert.throws(()=>S.validatePublic({...ok,rows:[{playerId:1}]}));
});
test("each frozen offer counts once, at its first freeze",()=>{
 const a=S.pick(row(),0.6,"v1"),b=S.pick(row({asOf:"2026-12-19T14:00:00Z"}),0.4,"v1");
 const f=S.firstPicks([a,null,b]);assert.equal(f.length,1);assert.equal(f[0].side,"lower");
 assert.equal(S.firstRows([row(),row({asOf:"2026-12-19T14:00:00Z"})]).length,1);
});
test("offers without a sportsbook market are reported separately, against the other platform and the model",()=>{
 const pp=row(),ud=row({platform:"Underdog",offerId:"u",line:23.5,nativeOffer:{selections:[{side:"higher",payoutMultiplier:1},{side:"lower",payoutMultiplier:1}]}});
 const p=X.price([pp,ud],[],phi);assert.equal(p.rows.length,0);assert.equal(p.counts.noQuote,2);assert.equal(p.unchecked.length,2);
 const n=X.noBookCheck(p.unchecked,[pp,ud],phi,()=>0.7);assert.ok(n[0].other>0.6);assert.ok(n[1].other<0.4);
 const r=X.noBookReport(n,[]);assert.equal(r.PrizePicks.label,"no book check");assert.equal(r.PrizePicks.bothAgree.hit.n,1);assert.equal(r.Underdog.bothAgree.hit.n,0);
 assert.equal(X.noBookCheck(p.unchecked,[pp],phi,()=>null)[0].other,null);
});
test("open flags cover pending games only, keep the no-book group apart and are archived once",async()=>{
 const now=Date.parse("2026-12-19T19:00:00Z"),quotes=[q("a",23.5,1.91,1.91),q("b",23.5,1.91,1.91)];
 const ud=(line,x)=>row({platform:"Underdog",line,outcome:"pending",nativeOffer:{selections:[{side:"higher",payoutMultiplier:1},{side:"lower",payoutMultiplier:1}]},...x});
 const open=S.openFlags([row({outcome:"pending"}),row({offerId:"done"}),row({offerId:"late",outcome:"pending",startAt:"2026-12-19T19:10:00Z"}),row({offerId:"n",playerId:"9",outcome:"pending"}),ud(23.5,{offerId:"m",playerId:"9"})],quotes,phi,now);
 assert.equal(open.offers,3);assert.deepEqual(open.flags.map(f=>f.check).sort(),["no_book_check_other_platform","no_book_check_other_platform","sportsbooks"]);
 const m=new Map(),a={putIfAbsent:async(k,b)=>m.has(k)?false:!!m.set(k,b),read:async k=>m.get(k)},x={open,report:{generatedAt:new Date(now).toISOString()}};
 assert.equal((await S.archive(a,x,now)).flags,"archived");const first=m.get(S.PREFIX+"/2026-12-19/flags.json");
 assert.equal((await S.archive(a,{...x,open:{offers:0,flags:[]}},now+1)).flags,"already_archived");assert.equal(m.get(S.PREFIX+"/2026-12-19/flags.json"),first);
});
test("a sportsbook close needs two books read shortly before the start",()=>{
 const pick=S.pick(row(),0.6,"m"),late="2026-12-20T02:36:00Z",qs=[q("a",23.5,1.91,1.91,late),q("b",23.5,1.91,1.91,late)];
 const r=X.bookClose([pick],qs,phi)["m|PrizePicks|NBA"];assert.equal(r.picks,1);assert.ok(r.closeValue.mean>0.6);assert.equal(r.beatBreakEven,1);
 assert.deepEqual(X.bookClose([pick],[q("a",23.5,1.91,1.91),q("b",23.5,1.91,1.91)],phi),{});
 assert.deepEqual(X.bookClose([pick],qs.map(x=>({...x,observedAt:"2026-12-20T03:01:00Z"})),phi),{});
});
test("numbered documents are read in order up to the first gap",async()=>{
 const docs=n=>async i=>i<=n&&i!==30?{i}:null;
 assert.deepEqual((await S.series(docs(25),1)).map(x=>x.i),Array.from({length:25},(_,i)=>i+1));
 assert.equal((await S.series(docs(40),0)).length,30);assert.deepEqual(await S.series(async()=>null,0),[]);
});
