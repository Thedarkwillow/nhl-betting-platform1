"use strict";
const fs=require("node:fs"),path=require("node:path");
const {reconcile,write}=require("../src/moneypuck-skater-context.cjs");
(async()=>{
 const {protectedWindow}=require("./challenger-pregame-snapshot.cjs"),now=Date.now();
 if(protectedWindow(now)){console.log(JSON.stringify({status:"protected_window_skip",paidRequests:0}));return;}
 if(process.argv[2]==="--claim"){
  const season=Number(process.argv[3]);if(![2024,2025,2026].includes(season))throw Error("invalid_season");
  const {archiveFrom}=require("./morning-board-identity-join.cjs"),a=archiveFrom(process.env),at=new Date(now).toISOString();
  const date=new Intl.DateTimeFormat("en-CA",{timeZone:"America/Los_Angeles",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date(now));
  const claimed=await a.putIfAbsent("morning/moneypuck-skater-context-v1/attempts/"+season+"/"+date+".json",Buffer.from(JSON.stringify({kind:"restricted_moneypuck_season_attempt_v1",season,observedAt:at})+"\n"));
  if(claimed)fs.appendFileSync(process.env.GITHUB_OUTPUT,"claimed=true\n");
  console.log(JSON.stringify({status:claimed?"source_attempt_claimed":"source_attempt_already_claimed",season,paidRequests:0}));return;
 }
 const source=JSON.parse(fs.readFileSync(process.argv[2],"utf8")),root=path.resolve(__dirname,"..");
 const allowed="https://peter-tanner.com/moneypuck/downloads/seasonPlayersSummary/skaters/"+source.season+".zip";if(source.source!==allowed)throw Error("unexpected_source");
 const {archive}=require("./report-native-workload-matchup.cjs"),{canonicalTeam}=require("../src/team-identity-registry.cjs");
 const result=reconcile(source,archive(root,"NHL"),{now,canonical:t=>canonicalTeam("NHL",t)});
 const {archiveFrom,immutable}=require("./morning-board-identity-join.cjs");
 console.log(JSON.stringify(await write(archiveFrom(process.env),result,{immutable,protectedWindow})));
})().catch(e=>{console.error(JSON.stringify({status:"moneypuck_context_held",reason:/^[a-z_]+$/.test(e.message)?e.message:"source_or_archive_contract",paidRequests:0}));process.exitCode=1;});
