"use strict";
const {test}=require("node:test"),a=require("node:assert/strict"),P=require("../scripts/v5-prior-profile-evidence.cjs");
const at="2026-12-21T23:00:00Z",startAt="2026-12-22T00:00:00Z",asOf="2026-12-21T21:00:00Z",availableAt="2026-12-21T22:50:00Z",digest="a".repeat(64);
function fixture(sport="NBA"){
 const team=sport==="NBA"?"BOS":"TOR",opponent=sport==="NBA"?"NYK":"BOS";
 const r={sport,platform:"PrizePicks",tier:"standard",market:"points",offerId:"x",asOf,startAt,line:12.5,pHigher:{v5_pregame:.53},v4Archived:.51};
 const o={...r,playerId:"123",eventId:"789",team,opponent};
 const d={key:"morning/challenger-pregame-v1/2026-12-21/pg/a.json",clock:"2026-12-21T22:15:00Z",completedAt:"2026-12-21T22:16:00Z",readbackAt:"2026-12-21T22:17:00Z",revisions:{v5_pregame:"a".repeat(16)}};
 const events=[{eventId:"789",sport,startAt,observedAt:"2026-12-21T22:40:00Z",teams:[{code:team},{code:opponent}],roster:[{playerId:"123",team}]}];
 const src={researchOnly:true,modelApproved:false,digest,asOf:"2026-12-21T22:45:00Z",availableAt,team,rates:[{team,playerId:"123",games:5,minutes:100,personalFoulsPer36:2,eventIds:["1","2","3","4","5"]}]};
 const nhl={...src,teams:[{team:"TOR",teamId:1},{team:"BOS",teamId:2}],profiles:[{teamId:1,playerId:"123",games:5,geometricHighDangerPerGame:1}],defense:[{teamId:2,games:5,allowedUnblockedPerGame:30}]};
 const m=new Map(),arc={read:async k=>m.get(k),putIfAbsent:async(k,b)=>{if(m.has(k))return false;m.set(k,b);return true;}};
 const opts={clock:()=>Date.parse(at)+1000,immutable:async(a,k,v)=>m.set(k,v),readNba:async()=>src,readNhl:async()=>nhl};
 return {p:{row:r,offer:o,doc:d},events,src,nhl,arc,m,opts};
}
test("source rates are retained separately from the real V4/V5 parent without claiming a probability",async()=>{const f=fixture(),r=await P.capture(f.arc,[f.p],f.events,at,f.opts);a.equal(r.timelyRows,1);a.equal(r.counts.NBA.covered,1);a.equal(r.modelApproved,false);const d=[...f.m.values()].map(x=>JSON.parse(x)).find(x=>x.featureOnly);a.equal(d.rows[0].parentV5,.53);a.equal(d.rows[0].parentV4,.51);a.equal(d.rows[0].feature.player.personalFoulsPer36,2);a.equal(d.rows[0].feature.foulsDrawn,null);a.equal(d.rows[0].pHigher,undefined);});
test("NHL exact same-team and opponent rates bind independently; wrong team and future evidence abstain",()=>{const f=fixture("NHL"),x=P.feature(f.p.offer,at,null,f.nhl);a.equal(x.player.teamId,1);a.equal(x.opponent.teamId,2);a.equal(P.feature(f.p.offer,at,null,{...f.nhl,availableAt:at}),null);a.equal(P.feature({...f.p.offer,team:"NYR",opponent:"BUF"},at,null,f.nhl),null);});
test("wrong original line, wrong game, missing parent revision, expired game and corrupt receipt fail closed",async()=>{const f=fixture();for(const p of [{...f.p,offer:{...f.p.offer,line:13.5}},{...f.p,offer:{...f.p.offer,eventId:"456"}},{...f.p,doc:{...f.p.doc,revisions:{}}}])a.equal(P.match(p,f.events,at),false);a.equal(P.match(f.p,f.events,"2026-12-21T23:50:00Z"),false);const r=await P.capture(f.arc,[f.p],f.events,at,{...f.opts,readNba:async()=>{throw Error("corruption");}});a.equal(r.counts.NBA.sourceHeld,1);a.equal(f.m.size,0);});
test("protected and late readback prevent any timely claim",async()=>{const f=fixture();let r=await P.capture(f.arc,[f.p],f.events,at,{...f.opts,protectedWindow:()=>true});a.equal(r.status,"protected_window_skip");a.equal(f.m.size,0);r=await P.capture(f.arc,[f.p],f.events,at,{...f.opts,clock:()=>Date.parse("2026-12-21T23:50:00Z")});a.equal(r.status,"no_supported_prior_profiles");a.equal(f.m.size,0);});


test("current roster identity must bind the same player and team without contradicting explicit parent identity",async()=>{
 const f=fixture(),event={...f.events[0],observedAt:"2026-12-21T22:40:00Z",roster:[{playerId:"123",team:f.p.offer.team}]};
 a.equal(P.match(f.p,[event],at),true);
 for(const bad of [
  {...event,roster:[]},
  {...event,roster:[{playerId:"123",team:f.p.offer.opponent}]},
  {...event,roster:[{playerId:"123",team:f.p.offer.team},{playerId:"123",team:f.p.offer.opponent}]},
  {...event,roster:[{playerId:"999",team:f.p.offer.team}]},
  {...event,observedAt:"2026-12-21T23:01:00Z"}
 ])a.equal(P.match(f.p,[bad],at),false);
 for(const fields of [{playerId:"999"},{eventId:"456"},{team:f.p.offer.opponent},{opponent:f.p.offer.team}])
   a.equal(P.match({...f.p,row:{...f.p.row,...fields}},[event],at),false);
 const report=await P.capture(f.arc,[f.p],[{...event,roster:[]}],at,f.opts);
 a.equal(report.counts.NBA.eligible,0);a.equal(report.counts.NBA.covered,0);a.equal(report.identityRejections.NBA.current_roster_unmatched,1);a.equal(f.m.size,0);
});

test("NHL valid current roster can retain projected-context historical profile, but no positive-participation claim",async()=>{
 const f=fixture("NHL");
 const r=await P.capture(f.arc,[f.p],f.events,at,f.opts);
 a.equal(r.timelyRows,1);a.equal(r.counts.NHL.covered,1);a.deepEqual(r.identityRejections.NHL,{});
 const stored=[...f.m.values()].map(x=>JSON.parse(x)).find(x=>x.featureOnly);
 a.equal(stored.rows[0].feature.player.teamId,1);a.equal(stored.rows[0].feature.opponent.teamId,2);
 a.equal(stored.rows[0].positiveParticipationVerified,undefined);a.equal(stored.modelApproved,false);
});

test("bounded prior packets recover exact same-packet coverage without pooling or value-based selection",async()=>{
 const f=fixture("NHL"),older={...f.nhl,digest:"b".repeat(64),asOf:"2026-12-21T21:45:00Z",availableAt:"2026-12-21T21:50:00Z"},partial={...f.nhl,defense:[]};
 a.equal(P.feature(f.p.offer,at,null,[partial,older]).digest,older.digest);
 a.equal(P.feature(f.p.offer,at,null,[f.nhl,older]).digest,f.nhl.digest);
 a.equal(P.feature(f.p.offer,at,null,[partial,{...older,profiles:[]}]).opponent,null);
 a.equal(P.feature(f.p.offer,at,null,[partial,{...older,availableAt:at}]).digest,partial.digest);
 a.equal(P.feature(f.p.offer,at,null,[partial,{...older,asOf:"2026-12-20T21:45:00Z"}]).digest,partial.digest);
 const r=await P.capture(f.arc,[f.p],f.events,at,{...f.opts,readNhl:async(archive,t,opts)=>{a.equal(opts.maxPackets,3);return [partial,older];}});
 a.equal(r.counts.NHL.covered,1);a.equal(r.nhlProfilePackets,2);
 const stored=[...f.m.values()].map(x=>JSON.parse(x)).find(x=>x.featureOnly);
 a.equal(stored.rows[0].feature.digest,older.digest);
});
