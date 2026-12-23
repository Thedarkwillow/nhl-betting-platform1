"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const {prepareIdentities}=require("../assets/current-prop-research.js");
const at="2026-12-22T14:05:00Z",start="2026-12-27T18:00:00Z";
const row=(playerId,name,o={})=>({playerId,name,team:"BUF",position:"WR",jersey:"11",...o});
const event=(roster,o={})=>({sport:"NFL",source:"Independent event roster test",eventId:"e1",startAt:start,observedAt:"2026-12-22T13:00:00Z",teams:[{code:"BUF"},{code:"NYJ"}],roster,...o});
const offer=(player,o={})=>({sport:"NFL",player,team:"BUF",opponent:"NYJ",startAt:start,observedAt:at,position:"WR",jersey:"11",...o});
const run=(roster,o)=>prepareIdentities({identityEvents:Array.isArray(roster[0])?roster.map(x=>event(x)):[event(roster)],offers:[o]},at)[0];
const missed=(roster,o)=>{const r=run(roster,o);a.equal(r.offer,undefined);a.equal(r.status,"identity_player_not_matched");};
test("a suffix written by only one source matches when team, jersey and position agree",()=>{
 for(const [listed,offered] of [["Alpha One Jr.","Alpha One"],["Alpha One","Alpha One Jr."],["Alpha One III","Alpha One"],["Alpha One","Alpha One, Sr"],["Alpha One V","Alpha One"]]){
  const r=run([row("1",listed)],offer(offered));
  a.equal(r.offer?.playerId,"1",listed+" / "+offered);
  a.equal(r.evidence.method,"name_suffix_team_jersey_position_roster");
  a.equal(r.evidence.jerseyMatched&&r.evidence.positionMatched,true);
 }
});
test("an exact name keeps its existing method and is never replaced by a suffix row",()=>{
 const r=run([row("1","Alpha One"),row("2","Alpha One Jr.",{jersey:"12"})],offer("Alpha One"));
 a.equal(r.offer.playerId,"1");a.equal(r.evidence.method,"name_team_jersey_position_roster");
 a.equal(run([row("1","Alpha One",{jersey:"80"}),row("2","Alpha One Jr.")],offer("Alpha One")).status,"identity_roster_fields_conflict");
});
test("anything less than full agreement stays unmatched",()=>{
 missed([row("1","Alpha One Jr.")],offer("Alpha One Sr."));
 missed([row("1","Alpha One Jr.")],offer("Alpha One II"));
 missed([row("1","Alpha One Jr.")],offer("Alpha One",{jersey:"12"}));
 missed([row("1","Alpha One Jr.")],offer("Alpha One",{jersey:undefined}));
 missed([row("1","Alpha One Jr.",{jersey:null})],offer("Alpha One"));
 missed([row("1","Alpha One Jr.")],offer("Alpha One",{position:"QB"}));
 missed([row("1","Alpha One Jr.")],offer("Alpha One",{position:undefined}));
 missed([row("1","Alpha One Jr.",{position:null})],offer("Alpha One"));
 missed([row("1","Alpha One Jr.",{team:"NYJ"})],offer("Alpha One"));
 missed([row("1","Alpha One Jr."),row("2","Alpha One III",{jersey:"12"})],offer("Alpha One"));
 missed([row("1","A One Jr.")],offer("Alpha One"));
});
test("a surname that only looks like a suffix is not shortened",()=>{
 missed([row("1","Alpha Sr")],offer("Alpha"));
 missed([row("1","Alpha Oneiv")],offer("Alpha One"));
});
test("two snapshots that disagree on the suffixed player stay in conflict",()=>{
 a.equal(run([[row("1","Alpha One Jr.")],[row("2","Alpha One Jr.")]],offer("Alpha One")).status,"identity_roster_evidence_conflict");
 a.equal(run([[row("1","Alpha One Jr.")],[row("1","Alpha One Jr.")]],offer("Alpha One")).offer.playerId,"1");
});
test("other sports keep the exact-name rule",()=>{
 for(const sport of ["NBA","NHL"]){
  const r=prepareIdentities({identityEvents:[event([row("1","Alpha One Jr.",{position:"C"})],{sport})],offers:[offer("Alpha One",{sport,position:"C"})]},at)[0];
  a.equal(r.status,"identity_player_not_matched");
 }
});
