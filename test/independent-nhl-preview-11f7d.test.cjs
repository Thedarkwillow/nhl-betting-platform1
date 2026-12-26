"use strict";
const {test}=require("node:test");
const assert=require("node:assert/strict");
const {spawnSync}=require("node:child_process");
const path=require("node:path");
const root=path.resolve(__dirname,"..");
const at="2026-12-26T19:00:00Z",startAt="2026-12-27T00:00:00Z";
const makeRoster=(team,base,counts)=>[
 ...Array.from({length:counts[0]},(_,i)=>({team,playerId:base+i,name:team+" Forward "+String.fromCharCode(65+i),position:"F"})),
 ...Array.from({length:counts[1]},(_,i)=>({team,playerId:base+100+i,name:team+" Defense "+String.fromCharCode(65+i),position:"D"})),
 ...Array.from({length:2},(_,i)=>({team,playerId:base+200+i,name:team+" Goalie "+String.fromCharCode(65+i),position:"G"}))
];
const away=makeRoster("DAL",1000,[11,7]),home=makeRoster("SEA",2000,[12,6]);
function groups(p,shape){let i=0;return shape.map(n=>{let out=p.slice(i,i+n);i+=n;return out;});}
const aGroups=groups(away,[3,3,3,2,2,2,2,1,1,1]),hGroups=groups(home,[3,3,3,3,2,2,2,1,1]);
const section=(name,groups,tail="Scratched: None")=>"<p>"+name+" projected lineup</p>"+groups.map(g=>"<p>"+g.map(p=>p.name).join(" -- ")+"</p>").join("")+"<p>"+tail+"</p><p>Injured: None</p>";
function parse({awayGroups=aGroups,homeGroups=hGroups,roster=[...away,...home],awayTail,clock=at,header="Stars at Kraken projected lineups",duplicate=false}={}){
 let html='<meta property="article:published_time" content="'+clock+'"><h1>'+header+"</h1>"+section("Stars",awayGroups,awayTail)+section("Kraken",homeGroups)+(duplicate?section("Stars",awayGroups,awayTail):"");
 let res=spawnSync("python3",["scripts/independent-nhl-preview-parser.py"],{cwd:root,input:JSON.stringify({html,game:{id:2026020331,away:"DAL",home:"SEA",startTimeUTC:startAt},roster,at}),encoding:"utf8"});
 if(res.status!==0)throw Error("preview_scope_unverified");
 return JSON.parse(res.stdout);
}
const teamRoles=(r,t)=>r.projectedRoles.filter(p=>p.team===t);
test("explicit 11F/7D projection preserves 11 forwards, six paired defenders and two goalies",()=>{
 const r=parse(),rows=teamRoles(r,"DAL");
 assert.equal(r.projectedRoles.length,39);
 assert.equal(rows.length,19);
 assert.equal(rows.filter(x=>/^F/.test(x.role)).length,11);
 assert.equal(rows.filter(x=>/^D/.test(x.role)).length,6);
 assert.equal(rows.filter(x=>/^G/.test(x.role)).length,2);
 assert.equal(rows.some(x=>x.playerId===1106),false,"seventh defender has no exact pairing; do not infer one");
 assert.equal(rows.find(x=>x.playerId===1200).role,"G1");
 assert.equal(rows.find(x=>x.playerId===1201).role,"G2");
 assert.equal(teamRoles(r,"SEA").length,20);
});
test("explicit 12F/6D remains accepted",()=>assert.equal(teamRoles(parse(),"SEA").length,20));
test("missing seventh defender identity cannot certify the short-forward section",()=>{
 assert.equal(teamRoles(parse({roster:[...away.filter(p=>p.playerId!==1106),...home]}),"DAL").length,0);
});
test("blocked seventh defender cannot certify the short-forward section",()=>{
 assert.equal(teamRoles(parse({awayTail:"Scratched: "+away.find(p=>p.playerId===1106).name}),"DAL").length,0);
});
test("duplicate identity on the seventh defender row rejects the team",()=>{
 const g=aGroups.map(x=>x.slice());g[7]=[g[6][0]];
 assert.equal(teamRoles(parse({awayGroups:g}),"DAL").length,0);
});
test("unexpected singleton position or incomplete group rejects rather than synthesizing roles",()=>{
 const g=aGroups.map(x=>x.slice());g[7]=[away[0]];
 assert.equal(teamRoles(parse({awayGroups:g}),"DAL").length,0);
 const short=aGroups.filter((_,i)=>i!==7);
 assert.equal(teamRoles(parse({awayGroups:short}),"DAL").length,0);
});
test("duplicate same-team projected heading fails closed for that team",()=>{
 assert.equal(teamRoles(parse({duplicate:true}),"DAL").length,0);
});
test("post-observation source timestamp or wrong matchup remains rejected",()=>{
 assert.throws(()=>parse({clock:"2026-12-26T19:01:00Z"}),/preview_scope_unverified/);
 assert.throws(()=>parse({header:"Stars at Rangers projected lineups"}),/preview_scope_unverified/);
});
