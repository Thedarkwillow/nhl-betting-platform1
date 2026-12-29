"use strict";
const test=require("node:test"),a=require("node:assert/strict"),B=require("../scripts/sportsbook-backup-prices.cjs"),{mapMarket}=require("../scripts/odds-dfs-model-input.cjs");
const NOW=Date.parse("2026-12-26T13:36:00Z"),memory=()=>{const m=new Map();return {m,read:async k=>m.get(k)??null,putIfAbsent:async(k,b)=>m.has(k)?false:(m.set(k,Buffer.from(b)),true)};};
const quote=(odds,o={})=>({odds,overUnder:"20.5",available:true,lastUpdatedAt:"2026-12-26T13:30:00Z",...o});
const side=(sideID,q)=>({periodID:"game",betTypeID:"ou",sideID,statID:"points",playerID:"P1",byBookmaker:q});
const game=(odds)=>({leagueID:"NBA",eventID:"E1",status:{startsAt:"2026-12-27T00:00:00Z"},teams:{home:{names:{long:"Boston Celtics"}},away:{names:{long:"New York Knicks"}}},players:{P1:{name:"Player One"}},odds});
const good=game({a:side("over",{fanduel:quote("+110"),caesars:quote("-110")}),b:side("under",{fanduel:quote("-130")})});
const usage=(tier="amateur",n=10)=>async()=>({status:"ok",isActive:true,tier,limits:{"per-month":{currentObjects:n}}});
test("only a fresh two-sided price from one book becomes a row",()=>{
 const d=B.normalize("NBA",good,"2026-12-26T13:36:00Z");a.equal(d.rows.length,1);a.equal(d.rows[0].overPrice,2.1);a.ok(Math.abs(d.rows[0].underPrice-(1+100/130))<1e-9);
 const stale=game({a:side("over",{fanduel:quote("+110",{lastUpdatedAt:"2026-12-26T01:00:00Z"})}),b:side("under",{fanduel:quote("-130")})});a.equal(B.normalize("NBA",stale,"2026-12-26T13:36:00Z").rows.length,0);
 a.equal(B.normalize("NBA",{...good,status:{startsAt:"2026-12-26T13:00:00Z"}},"2026-12-26T13:36:00Z"),null);
});
test("every mapped statistic is a market the quote reader knows",()=>{for(const [s,m] of Object.entries(B.MARKETS))for(const k of Object.values(m))a.ok(mapMarket(s,"player_"+k,"fanduel"),s+" "+k);a.equal(B.MARKETS.NHL.points,"goals");});
test("runs only on the free plan, inside the monthly reserve and outside protected windows",async()=>{
 const x=memory(),calls=[],o={env:{SPORTSGAMEODDS_API_KEY:"k"},now:()=>NOW,protectedWindow:()=>false,usage:usage(),fetcher:async u=>{calls.push(String(u));return new Response(JSON.stringify({success:true,data:String(u).includes("NBA")?[good]:[]}));}};
 const r=await B.run(x,o);a.equal(r.status,"captured");a.equal(r.rows,1);a.equal(calls.length,3);a.ok(!JSON.stringify(r).includes("Player"));
 const docs=await B.readDate(x,"2026-12-26");a.equal(docs[0].event.home_team,"Boston Celtics");
 a.equal((await B.run(x,{...o,usage:usage("pro")})).status,"free_plan_not_verified");a.equal((await B.run(x,{...o,usage:usage("amateur",2400)})).status,"monthly_reserve_reached");
 a.equal((await B.run(x,{...o,paced:true,usage:usage("amateur",2100)})).status,"ahead_of_monthly_pace");a.equal(calls.length,3);
 a.equal((await B.run(x,{...o,paced:true,withinMinutes:30,runMax:20})).status,"captured");a.match(calls[3],/startsBefore=2026-12-26T14%3A06/);calls.length=3;
 a.equal((await B.run(x,{...o,protectedWindow:()=>true})).status,"protected_window");a.equal((await B.run(x,{...o,env:{}})).status,"missing_key");a.equal(calls.length,3);
});
