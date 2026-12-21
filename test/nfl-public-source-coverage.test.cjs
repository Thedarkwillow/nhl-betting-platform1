"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const {firstGitCoverage,load}=require("../scripts/nfl-watchlist-context-receipts.cjs");
const board={sport:"NFL",observedAt:"2026-12-21T22:30:00Z"};
test("absent source directories stay absent without probing history or fabricating actives",async()=>{
 let called=0;
 const coverage=()=>firstGitCoverage({root:"/fictional-public-checkout",exists:()=>false,git:()=>{called++;throw Error("unexpected");}});
 const r=await load({},board,{coverage,readRosters:()=>{called++;return [];},readStarters:()=>{called++;return [];},readStatuses:async()=>[]});
 a.deepEqual(r.source,{starters:"archive_directory_absent",rosters:"archive_directory_absent",statuses:"no_eligible_status_receipt"});
 a.equal(called,0);a.deepEqual(r.rosters,[]);a.deepEqual(r.starters,[]);
});
test("shallow and failed history cannot prove first Git even if local snapshots exist",async()=>{
 for(const git of [()=>"true",()=>{throw Error("git_unavailable");}]){
  const coverage=()=>firstGitCoverage({root:"/fixture",exists:()=>true,git});
  const r=await load({},board,{coverage,readRosters:()=>{throw Error("must not read");},readStarters:()=>{throw Error("must not read");},readStatuses:async()=>[{}]});
  a.deepEqual(r.source,{starters:"first_git_history_unverified",rosters:"first_git_history_unverified",statuses:"official_status_receipt"});
  a.equal(r.rosters.length,0);
 }
});
test("full git history still distinguishes no eligible receipt from archive reader failure",async()=>{
 const coverage=()=>firstGitCoverage({root:"/fixture",exists:()=>true,git:()=>"false"});
 const r=await load({},board,{coverage,readRosters:()=>[],readStarters:()=>{throw Error("archive");},readStatuses:async()=>{throw Error("archive");}});
 a.deepEqual(r.source,{starters:"archive_read_failed",rosters:"no_eligible_immutable_receipt",statuses:"archive_read_failed"});
 a.equal(r.rosters.length,0);
});
test("eligible archived reader output is separately classified, not inferred from status",async()=>{
 const r=await load({},board,{coverage:()=>firstGitCoverage({root:"/fixture",exists:()=>true,git:()=>"false"}),
 readRosters:()=>[{gameId:"fixture"}],readStarters:()=>[{doc:{kind:"nfl_official_explicit_starting_lineup_v1"},firstGitAt:board.observedAt}],
 readStatuses:async()=>[]});
 a.equal(r.source.rosters,"eligible_first_git_receipt");a.equal(r.source.starters,"eligible_first_git_receipt");
 a.equal(r.source.statuses,"no_eligible_status_receipt");
});
