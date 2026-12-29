"use strict";
const {test}=require("node:test"),a=require("node:assert/strict"),{createHash}=require("node:crypto");
const P=require("../src/v5-player-positions.cjs"),L=require("../scripts/v5-player-positions-archive.cjs"),{COLUMNS}=require("../src/partner-prizepicks-board.cjs");
const {playerDecisions}=require("../scripts/challenger-pregame-snapshot.cjs");
const t=Date.parse,sha=b=>createHash("sha256").update(b).digest("hex");
test("listings map to one group or to nothing",()=>{
 for(const [s,v,w] of [["NBA","PG-SG","G"],["NBA","G-F",null],["NBA","c","C"],["NHL","LW","F"],["NHL","D","D"],["NFL","PK","K"],["NFL","WR",  "WR"],["NFL","XX",null],["NBA","",null],["NBA",null,null],["MLB","C",null]])a.equal(P.group(s,v),w);
});
test("a listing counts only from its first-known clock and a conflict leaves no position",()=>{
 const b=P.build([{sport:"NBA",playerId:1,position:"PG",knownAt:"2026-12-14T14:00:00Z"},{sport:"NBA",playerId:1,position:"C",knownAt:"2026-12-20T14:00:00Z"}]);
 a.equal(b.ofPlayer("NBA","1",t("2026-12-13T00:00:00Z")),null);
 a.equal(b.ofPlayer("NBA","1",t("2026-12-15T00:00:00Z")),"G");
 a.equal(b.ofPlayer("NBA","1",t("2026-12-21T00:00:00Z")),null);
 a.equal(b.ofPlayer("NHL","1",t("2026-12-15T00:00:00Z")),null);
});
test("a weekly NFL listing applies to its own week and team; an offer uses the latest known week",()=>{
 const x=(week,position,knownAt)=>({sport:"NFL",playerId:"q",team:"KC",season:2026,week,position,knownAt});
 const b=P.build([x(1,"RB","2026-09-15T00:00:00Z"),x(2,"WR","2026-09-22T00:00:00Z")]),now=t("2026-12-01T00:00:00Z");
 const game=(eventId,team="KC")=>({sport:"NFL",playerId:"q",eventId,team});
 a.equal(b.ofGame(game("2026_01_KC_BUF"),now),"RB");a.equal(b.ofGame(game("2026_02_KC_BUF"),now),"WR");
 a.equal(b.ofGame(game("2026_03_KC_BUF"),now),null);a.equal(b.ofGame(game("2026_01_KC_BUF","BUF"),now),null);
 a.equal(b.ofPlayer("NFL","q",now),"WR");a.equal(b.ofPlayer("NFL","q",t("2026-09-16T00:00:00Z")),"RB");
});
test("an NBA board position needs a verified receipt and one official id for the exact name and team",async()=>{
 const row=o=>COLUMNS.map(c=>o[c]??null);
 const body=Buffer.from(JSON.stringify({source:"partner-api.prizepicks.com",columns:COLUMNS,rows:[row({player:"Al One",team:"BOS",position:"SG"}),row({player:"Two Same",team:"BOS",position:"C"}),row({player:"Al One",team:"LAL",position:"C"})]}));
 const base="morning/2026-12-14/06/partner-prizepicks/NBA",receipt=s=>Buffer.from(JSON.stringify({kind:"scheduled_direct_partner_scope_receipt_v1",sport:"NBA",readbackAt:"2026-12-14T14:05:00Z",sha256:s}));
 const ids=L.nbaIds([{kind:"nba_official_web_final_history_v1",officialFinalClockVerified:true,capturedAt:"2026-12-12T00:00:00Z",rows:[["Al One",1],["Two Same",2],["Two Same",3]].map(([player,playerId])=>({player,playerId,team:"BOS",identityVerified:true,appeared:true}))}],"2026-12-15T00:00:00Z");
 const read=s=>({read:async k=>k===base+".json"?body:k===base+"-scheduled-receipt.json"?receipt(s):null});
 const x=await L.nba(read(sha(body)),ids,"2026-12-15T00:00:00Z");
 a.deepEqual(x.listings,[{sport:"NBA",playerId:"1",position:"SG",knownAt:"2026-12-14T14:05:00Z"}]);
 a.deepEqual(x.counts,{boards:1,unreadable:0,listed:3,unmatched:2});
 const bad=await L.nba(read("0".repeat(64)),ids,"2026-12-15T00:00:00Z");a.deepEqual(bad.listings,[]);a.equal(bad.counts.unreadable,1);
});
test("an NBA board position is not known before the player's official id was first captured",async()=>{
 const row=o=>COLUMNS.map(c=>o[c]??null),at="2026-12-20T00:00:00Z",early="2026-12-12T00:00:00Z",late="2026-12-18T00:00:00Z",board="2026-12-14T14:05:00Z";
 const body=Buffer.from(JSON.stringify({source:"partner-api.prizepicks.com",columns:COLUMNS,rows:["Late Id","Early Id","Two Ids"].map(player=>row({player,team:"BOS",position:"SG"}))}));
 const base="morning/2026-12-14/06/partner-prizepicks/NBA",receipt=Buffer.from(JSON.stringify({kind:"scheduled_direct_partner_scope_receipt_v1",sport:"NBA",readbackAt:board,sha256:sha(body)}));
 const store={read:async k=>k===base+".json"?body:k===base+"-scheduled-receipt.json"?receipt:null};
 const doc=(capturedAt,rows)=>({kind:"nba_official_web_final_history_v1",officialFinalClockVerified:true,capturedAt,rows:rows.map(([player,playerId])=>({player,playerId,team:"BOS",identityVerified:true,appeared:true}))});
 const docs=[doc(late,[["Late Id",1],["Early Id",2],["Two Ids",4]]),doc(early,[["Early Id",2],["Two Ids",3]])];
 for(const order of [docs,[...docs].reverse()]){
  const {listings}=await L.nba(store,L.nbaIds(order,at),at);
  a.deepEqual(listings.map(x=>[x.playerId,x.knownAt]),[["1",late],["2",board]]);
  const b=P.build(listings);
  a.equal(b.ofPlayer("NBA","1",t(late)-1),null);a.equal(b.ofPlayer("NBA","1",t(late)),"G");a.equal(b.ofPlayer("NBA","2",t(board)),"G");
 }
});
test("a source that cannot be read is reported, not thrown",async()=>{
 const x=await L.load({read:async()=>{throw Error("down");}},"/nonexistent","2026-12-15T00:00:00Z",{documents:()=>{throw Error("missing");}});
 a.deepEqual(x.diagnostics.unavailable,["NHL","NBA","rosters","NHL box-score packet"]);a.equal(x.positions.ofPlayer("NHL","1",t("2026-12-15T00:00:00Z")),null);
});
test("the latest availability check is shared only within one player, game and team",()=>{
 const g=(offerId,o={})=>({sport:"NBA",eventId:"e",playerId:7,team:"BOS",offerId,...o});
 const own=new Map([["s1",{at:"2026-12-25T14:00:00Z",injuryStatus:"questionable",market:"points"}],["s2",{at:"2026-12-25T15:00:00Z",injuryStatus:"out",market:"assists"}]]);
 const offers=[g("s1"),g("s2"),g("goblin"),g("other",{playerId:8}),g("next",{eventId:"f"})],get=playerDecisions(offers,x=>own.get(x.offerId)??null);
 a.equal(get(offers[2]).injuryStatus,"out");a.equal(get(offers[2]).market,undefined);
 a.equal(get(offers[3]),null);a.equal(get(offers[4]),null);
});
test("a roster position is used only where the main listings give no single one",()=>{
 const at="2026-12-14T14:00:00Z",now=t("2026-12-20T00:00:00Z"),x=(playerId,position,sport="NBA")=>({sport,playerId,position,knownAt:at});
 const b=P.build([x(1,"PG"),x(2,"G-F"),x(3,"PG"),x(3,"C")],{fallback:[x(1,"C"),x(2,"F"),x(3,"G"),x(4,"PK","NFL")]});
 a.deepEqual(["1","2","3"].map(id=>b.ofPlayer("NBA",id,now)),["G","F","G"]);
 a.equal(b.ofPlayer("NFL","4",now),"K");a.equal(b.ofPlayer("NBA","2",t(at)-1),null);
 a.equal(b.ofGame({sport:"NFL",playerId:"4",eventId:"2026_03_KC_BUF",team:"KC"},now),"K");
});
test("rosters and box-score packets keep the first archived clock; a failed current read is reported",async()=>{
 const at="2026-12-26T06:00:00Z",first="2026-12-25T10:00:00Z";
 const identity=async(_,x)=>({events:t(x)<t(first)?[]:[{sport:"NFL",observedAt:x===new Date(t(at)).toISOString()?"2026-12-26T05:00:00Z":first,roster:[{playerId:"k",position:"PK"},{playerId:"c",position:"WR",positionConflict:true}]}]});
 const r=await L.rosters({},at,identity);a.deepEqual([...new Set(r.map(x=>x.playerId))],["k"]);a.equal(r.map(x=>x.knownAt).sort()[0],first);
 const row=(eventId,position="D")=>({eventId,playerId:"1",team:"BOS",opponent:"NYR",startAt:"2026-12-20T00:00:00Z",position,minutes:20,stats:{goals:0,points:1,sog:2,blockedShots:3,hits:null}});
 const packet=async(_,s,x)=>t(x)<t(first)?null:t(x)<t(at)?{readbackAt:first,rows:[row("a")]}:{readbackAt:"2026-12-26T04:00:00Z",rows:[row("a"),row("b")]};
 const n=await L.nhlReference({},at,packet);
 a.deepEqual(n.rows.filter(x=>x.market==="points").map(x=>[x.eventId,x.availableAt]),[["a",first],["b","2026-12-26T04:00:00Z"]]);
 a.equal(n.rows.some(x=>x.market==="hits"),false);a.equal(n.listings.length,1);
 await a.rejects(L.nhlReference({},at,async()=>{throw Error("bad");}));
});
