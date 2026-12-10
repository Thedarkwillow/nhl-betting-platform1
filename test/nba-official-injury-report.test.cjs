"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const N=require("../src/nba-official-injury-report.cjs");
test("parses layout text, suffixes, not-yet-submitted teams",()=>{
 const t=`Injury Report: 03/01/26 07:45 PM
Game Date Game Time Matchup Team Player Name Current Status Reason
03/02/2026 07:00 (ET) HOU@WAS Houston Rockets Adams, Steven Out Injury/Illness - Left Ankle; Surgery
                                                Smith Jr., Jabari Questionable Injury/Illness - Right Ankle; Sprain
                                 Washington Wizards NOT YET SUBMITTED
10:00 (ET) LAC@GSW LA Clippers Beal, Bradley Out Injury/Illness - Left Hip; Fracture
Page 2 of 10`;
 const r=N.parse(t);
 a.deepEqual(r.rows,[{team:"HOU",name:"Steven Adams",status:"Out"},{team:"HOU",name:"Jabari Smith Jr.",status:"Questionable"},{team:"LAC",name:"Bradley Beal",status:"Out"}]);
 a.deepEqual(r.notSubmitted,["WAS"]);
});
test("candidate URLs are ET quarter hours, newest first",()=>{
 const c=N.candidates(Date.parse("2026-12-10T00:20:00Z"),2);
 a.equal(c[0],"https://ak-static.cms.nba.com/referee/injury/Injury-Report_2026-12-09_07_15PM.pdf");
 a.equal(c[1],"https://ak-static.cms.nba.com/referee/injury/Injury-Report_2026-12-09_07_00PM.pdf");
});
