"use strict";
const {test}=require("node:test"),a=require("node:assert/strict"),M=require("../src/moneypuck-skater-context.cjs");
const now=Date.parse("2026-12-22T04:00:00Z"),sha="a".repeat(64),event="2026020001",p="8471212",canonical=t=>["SEA","VAN"].includes(t)?t:null;
const row={gameId:event,playerId:p,team:"SEA",opponent:"VAN",gameDate:"2026-10-01",toi:900,sog:3,goals:1,xg:.45,xOnGoal:2.3,highDanger:1,onIceAgainstXg:.9,onIceAgainstHighDanger:null};
const source={kind:"restricted_moneypuck_source_candidate_v1",season:2026,source:"https://peter-tanner.com/moneypuck/downloads/seasonPlayersSummary/skaters/2026.zip",attribution:"MoneyPuck.com",sourceSha256:sha,sourceBytes:222,observedAt:"2026-12-22T03:00:00Z",historicalSourcePublicationClockVerified:false,rows:[row]};
const final={kind:"nhl_official_recent_final_stats_v1",observedAt:"2026-10-02T06:00:00Z",games:[{sourceDigest:sha,observedAt:"2026-10-02T05:00:00Z",event:{namespace:"nhl:official",status:"post",completed:true,eventId:event,startAt:"2026-10-02T01:00:00Z",teams:[{abbr:"SEA"},{abbr:"VAN"}]},rows:[{playerId:p,team:"SEA",appeared:true,toi:"15:00",stats:{sog:3,goals:1}}]}]};
test("only exact official final joins enter restricted context; missing defense is not zero and source truth remains unverified",()=>{
 const r=M.reconcile(source,[final],{canonical,now});a.equal(r.rows.length,1);a.equal(r.counts.defensiveXgRows,1);a.equal(r.counts.defensiveHighDangerRows,0);a.equal(r.rows[0].onIceAgainstHighDanger,null);a.equal(r.productionWeightsApproved,false);a.equal(r.independentXgTruthVerified,false);
 for(const x of [{...row,sog:4},{...row,toi:899},{...row,gameDate:"2026-10-02"},{...row,team:"VAN",opponent:"SEA"},{...row,playerId:"8479999"},{...row,xg:-1}])a.equal(M.reconcile({...source,rows:[x]},[final],{canonical,now}).rows.length,0);
});
test("duplicate source, conflicting official finals, future clocks and no final fail closed",()=>{
 a.equal(M.reconcile({...source,rows:[row,row]},[final],{canonical,now}).rows.length,0);
 const d=structuredClone(final);d.games[0].rows[0].stats.sog=4;
 a.equal(M.reconcile(source,[final,d],{canonical,now}).counts.officialConflict,1);
 a.equal(M.reconcile(source,[],{canonical,now}).counts.missingOfficial,1);
 a.throws(()=>M.reconcile({...source,observedAt:"2026-12-23T00:00:00Z"},[final],{canonical,now}));
});
test("restricted digest readback receipt is idempotent; no writes for no final or capture protection",async()=>{
 const r=M.reconcile(source,[final],{canonical,now}),s=new Map(),archive={read:async k=>s.get(k)??null},immutable=async(_archive,k,b)=>{if(s.has(k))a.deepEqual(s.get(k),b);else s.set(k,b);},clock=()=>new Date(now).toISOString();
 const opt={immutable,protectedWindow:()=>false,clock};let x=await M.write(archive,r,opt);a.equal(x.status,"restricted_moneypuck_context_readback_verified");a.equal(s.size,2);
 x=await M.write(archive,r,opt);a.equal(x.status,"restricted_moneypuck_context_readback_verified");a.equal(s.size,2);
 a.equal((await M.write(archive,{...r,rows:[]},opt)).status,"no_exact_official_matches");
 a.equal((await M.write(archive,r,{...opt,protectedWindow:()=>true})).status,"protected_window_skip");a.equal(s.size,2);
});

test("global Pacific day claim respects completed legacy seasons, legacy day and persistent season locks",async()=>{
 const objects=new Map(),archive={read:async k=>objects.get(k)??null,putIfAbsent:async(k,b)=>{if(objects.has(k))return false;objects.set(k,b);return true;}};
 let t=Date.parse("2026-12-22T09:00:00Z");
 const opt={clock:()=>t,protectedWindow:()=>false};
 a.equal((await M.claimDownload(archive,2025,opt)).reason,"season_archive_already_verified");
 a.equal((await M.claimDownload(archive,2026,opt)).reason,"season_archive_already_verified");
 a.equal((await M.claimDownload(archive,2024,opt)).reason,"legacy_day_already_claimed");a.equal(objects.size,0);
 t=Date.parse("2026-12-23T08:00:00Z");
 const prefix="morning/moneypuck-skater-context-v1/";
 objects.set(prefix+"attempts/2026/2026-12-23.json",Buffer.from("legacy"));
 a.equal((await M.claimDownload(archive,2024,opt)).reason,"legacy_day_already_claimed");
 objects.clear();
 objects.set(prefix+"attempts-v2/days/2026-12-23.json",Buffer.from("other season"));
 a.equal((await M.claimDownload(archive,2024,opt)).reason,"day_already_claimed");
 objects.clear();
 const [x,y]=await Promise.all([M.claimDownload(archive,2024,opt),M.claimDownload(archive,2024,opt)]);
 a.equal([x,y].filter(v=>v.claimed).length,1);a.equal(objects.size,2);
 t=Date.parse("2026-12-24T08:00:00Z");
 a.equal((await M.claimDownload(archive,2024,opt)).reason,"season_already_attempted");a.equal(objects.size,2);
});
test("claim fails closed on protected clock or day crossing without authorizing a download",async()=>{
 let puts=0;const archive={read:async()=>null,putIfAbsent:async()=>{puts++;return true;}};
 const t=Date.parse("2026-12-23T08:00:00Z");
 a.equal((await M.claimDownload(archive,2024,{clock:()=>t,protectedWindow:()=>true})).claimed,false);
 a.equal(puts,0);
 let i=0;const now=()=>++i>2?t+86400000:t;
 a.equal((await M.claimDownload(archive,2024,{clock:now,protectedWindow:()=>false})).claimed,false);a.equal(puts,0);
});
