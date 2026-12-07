"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {rowsFromBook}=require("../scripts/independent-nba-quarter-history.cjs");
const h="a".repeat(64);
const row=(o)=>({appeared:true,identityVerified:true,officialGameFinalVerified:true,gameId:"0022601211",home:true,playerId:1,gameDate:"2026-12-06",team:"DEN",opponent:"SAC",...o});
const book=(rows)=>({kind:"nba_official_web_final_history_v1",source:"nba.com official game box score",officialFinalClockVerified:true,sourceResponseSha256:h,gameId:"0022601211",rows});

test("unreconciled gamebooks report the failing stage instead of one generic code",()=>{
 let why={};assert.deepEqual(rowsFromBook({kind:"other"},"",why),[]);assert.equal(why.reason,"native_record_invalid");
 why={};assert.deepEqual(rowsFromBook(book([row(),row({playerId:2,gameDate:"2026-12-07"})]),"x",why),[]);assert.equal(why.reason,"native_dates_2");
 why={};assert.deepEqual(rowsFromBook(book([row()]),"   ",why),[]);assert.equal(why.reason,"gamebook_text_empty");
 why={};assert.deepEqual(rowsFromBook(book([row()]),"not a gamebook",why),[]);assert.equal(why.reason,"sections:no_scorer_report_pages");assert.deepEqual(why.header,["not a gamebook"]);
 // The reason argument is optional.
 assert.deepEqual(rowsFromBook({kind:"other"},""),[]);
});
