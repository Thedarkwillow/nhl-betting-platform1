"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const {canonicalTeam,validate,registry}=require("../src/team-identity-registry.cjs");
test("registry is internally consistent",()=>{a.equal(validate(),true);
 a.equal(registry.sports.NFL.canonical.length,32);a.equal(registry.sports.NBA.canonical.length,30);a.equal(registry.sports.NHL.canonical.length,32);});
test("aliases resolve within sport only and unknown codes stay unresolved",()=>{
 a.equal(canonicalTeam("NFL","LA"),"LAR");a.equal(canonicalTeam("NFL","wsh"),"WAS");
 a.equal(canonicalTeam("NHL","LA"),"LAK");a.equal(canonicalTeam("NHL","WAS"),"WSH");
 a.equal(canonicalTeam("NBA","GS"),"GSW");a.equal(canonicalTeam("NBA","WSH"),"WAS");
 a.equal(canonicalTeam("NBA","LA"),null);a.equal(canonicalTeam("NFL","OAK"),null);a.equal(canonicalTeam("CS2","NAVI"),null);
});
test("existing module alias tables agree with the registry",()=>{
 for(const [k,v] of Object.entries({LA:"LAR",JAC:"JAX",WSH:"WAS",AZ:"ARI"}))a.equal(canonicalTeam("NFL",k),v);
 for(const [k,v] of Object.entries({SJ:"SJS",LA:"LAK",NJ:"NJD",TB:"TBL"}))a.equal(canonicalTeam("NHL",k),v);
});
