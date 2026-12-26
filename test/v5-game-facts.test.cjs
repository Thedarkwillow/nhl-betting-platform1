"use strict";
const test=require("node:test"),a=require("node:assert/strict"),F=require("../scripts/v5-game-facts.cjs"),M=require("../scripts/v5-line-movement.cjs"),L=require("../src/early-line-ledger.cjs"),W=require("../scripts/early-line-watch.cjs");
const NOW=Date.parse("2026-12-26T09:00:00Z"),memory=()=>{const m=new Map();return {m,read:async k=>m.get(k)??null,putIfAbsent:async(k,b)=>m.has(k)?false:(m.set(k,Buffer.from(b)),true)};};
const event=(date,status,o={})=>({id:"1",date,season:{type:2},status:{type:{name:status}},competitions:[{venue:{indoor:true},competitors:[{homeAway:"home",team:{abbreviation:"BOS",displayName:"Boston Celtics"}},{homeAway:"away",team:{abbreviation:"NY",displayName:"New York Knicks"}}],...o}]});
const line={spread:-4.5,overUnder:221.5,homeTeamOdds:{favorite:true},awayTeamOdds:{favorite:false}};
const crews=(d,rows)=>'<div class="entry-meta">'+d+'</div><table><tr><th>Game</th></tr>'+rows+'</table><!--G League--><div class="entry-meta">'+d+'</div><tr><td>A @ B</td><td>X (#1)</td><td>Y</td><td>Z</td></tr>';
const row="<tr><td>New York @ Boston</td><td><a>Scott Foster (#48)</a></td><td>Ann Lee (#9)</td><td>Bo Ray (#10)</td><td>Alt (#1)</td></tr>";
const response=x=>new Response(typeof x==="string"?x:JSON.stringify(x));
test("the spread is the home team's and a contradicting favorite is not used",()=>{
 a.deepEqual(F.odds(line),{homeSpread:-4.5,total:221.5});a.equal(F.odds({...line,homeTeamOdds:{favorite:false},awayTeamOdds:{favorite:true}}).homeSpread,null);a.deepEqual(F.odds(null),{homeSpread:null,total:null});
});
test("upcoming games, then finished days, are stored once and read back at their clock",async()=>{
 const x=memory(),calls=[],fetcher=async u=>{calls.push(u);
  if(u.includes("official.nba"))return response(crews("December 26, 2026",row));if(u.includes("nflverse"))return response("season,gameday,gametime,home_team,away_team,spread_line,total_line,roof,temp,wind,referee\n2026,2026-12-20,13:00,GB,CHI,3.5,44,outdoors,20,18,\"Hochuli, S\"\n2010,2010-12-20,13:00,GB,CHI,3,44,outdoors,20,18,X\n");
  if(u.includes("summary"))return response({pickcenter:[line],gameInfo:{officials:[{fullName:"Scott Foster",position:{name:"Referee"}},{fullName:"L M",position:{name:"Linesman"}}]}});
  if(u.includes("basketball")&&u.includes("dates=20261226"))return response({events:[event("2026-12-27T00:30Z","STATUS_SCHEDULED",{odds:[line]})]});
  if(u.includes("basketball")&&u.includes("dates=20261225"))return response({events:[event("2026-12-26T01:00Z","STATUS_FINAL")]});
  if(u.includes("basketball")&&u.includes("dates=20261224"))return response({events:[event("2026-12-25T01:00Z","STATUS_IN_PROGRESS")]});
  return response({events:[]});};
 const o={now:()=>NOW,fetcher,delayMs:0,protectedWindow:()=>false};
 const u=await F.upcoming(x,o);a.equal(u.status,"archived");a.equal(u.withSpread,1);a.equal(u.withOfficials,1);
 const h=await F.historyRun(x,{...o,days:2});a.equal(h.games,1);a.equal(h.nfl,1);a.equal(x.m.has(F.slateKey("NBA","2026-12-24")),false);
 const got=await F.load(x,"2026-12-26T09:00:00Z",{weather:async()=>[{readbackAt:"2026-12-26T08:00:00Z",rows:[{team:"GB",opponent:"CHI",eventStartsAt:"2026-12-27T18:00:00Z",windMinMph:10,windMaxMph:22,temperatureF:25}]}]});
 const nba=got.facts.filter(f=>f.sport==="NBA");a.deepEqual(nba.find(f=>f.officials?.length===3).officials,["Scott Foster","Ann Lee","Bo Ray"]);
 a.deepEqual(nba.find(f=>f.start===Date.parse("2026-12-26T01:00Z")).officials,["Scott Foster"]);
 const nfl=got.facts.find(f=>f.sport==="NFL"&&f.homeSpread!=null);a.equal(nfl.homeSpread,-3.5);a.equal(nfl.wind,18);a.deepEqual(nfl.officials,["Hochuli, S"]);a.equal(got.counts.weather,1);
 a.equal((await F.load(x,"2026-12-26T08:59:00Z",{weather:async()=>[]})).facts.length,0);
 const n=calls.length;await F.historyRun(x,{...o,days:1});a.equal(calls.filter((u,i)=>i>=n&&u.includes("summary")).length,0);
 a.equal((await F.upcoming(x,{...o,protectedWindow:()=>true})).status,"protected_window");
});
test("referee assignments of another day are not used",()=>{
 const g=[{home:"BOS",away:"NYK",homeName:"Boston Celtics",awayName:"New York Knicks",start:Date.parse("2026-12-27T00:30Z")}];
 a.equal(F.nbaCrews(crews("December 25, 2026",row),g).length,0);a.equal(F.nbaCrews(crews("December 26, 2026",row),g).length,1);a.equal(F.nbaCrews("",g).length,0);
});
test("nflverse never invents a missing kickoff and preserves Eastern daylight time",()=>{
 const h="season,gameday,gametime,home_team,away_team,spread_line,total_line,roof,temp,wind,referee\n";
 const rows=F.nflverse(h+"2026,2026-09-20,13:00,GB,CHI,3,44,outdoors,60,10,X\n2026,2026-12-20,,GB,CHI,3,44,outdoors,20,18,X\n2026,2026-12-20,25:00,GB,CHI,3,44,outdoors,20,18,X\n",["2026"]);
 a.equal(rows.length,1);a.equal(rows[0].start,Date.parse("2026-09-20T17:00:00Z"));
});
test("an explicit ESPN denial stops subsequent scoreboard requests",async()=>{
 const calls=[];const x=memory(),r=await F.upcoming(x,{now:()=>NOW,delayMs:0,protectedWindow:()=>false,fetcher:async u=>{calls.push(String(u));return new Response("denied",{status:403});}});
 a.equal(calls.filter(u=>u.includes("site.api.espn.com")).length,1);a.equal(r.stoppedBy,"http_403");a.equal(r.status,"no_facts");
});
test("line movement uses the first archived line seen before the offer",async()=>{
 const x=memory(),d="2026-12-26",o={platform:"PrizePicks",sport:"NBA",offerId:"9"};
 x.m.set(W.baseKey(d),Buffer.from(JSON.stringify({kind:L.KIND_BASE,state:{offers:{a:{...o,firstLine:20.5,firstSeenAt:"2026-12-25T20:00:00Z"},b:{...o,offerId:"8",firstLine:null,firstSeenAt:null}}}})));
 x.m.set(W.eventKey(d,0),Buffer.from(JSON.stringify({kind:L.KIND_EVENTS,events:[{...o,type:"new_offer",offerId:"7",line:5.5,at:"2026-12-26T10:00:00Z"}]})));
 const m=await M.load(x,[d]),g={...o,line:22.5,asOf:"2026-12-26T14:00:00Z"};a.equal(m.forOffer(g).moved,2);a.equal(m.forOffer({...g,offerId:"8"}),null);
 a.equal(m.forOffer({...g,offerId:"7",line:5.5}).moved,0);a.equal(m.forOffer({...g,offerId:"7",asOf:"2026-12-26T09:00:00Z"}),null);
});

