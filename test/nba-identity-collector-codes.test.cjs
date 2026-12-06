"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const {clubs}=require("../scripts/odds-dfs-independent-identity.cjs");
test("ESPN WSH, PHO and BRK codes normalize to league codes so rosters join the NBA history index",()=>{
 const t=abbr=>clubs("NBA",[{abbr,name:"Test Club",homeAway:"home"}])[0].code;
 a.equal(t("WSH"),"WAS");a.equal(t("PHO"),"PHX");a.equal(t("BRK"),"BKN");a.equal(t("NY"),"NYK");a.equal(t("LAL"),"LAL");a.equal(t("LAC"),"LAC");
 a.equal(clubs("NFL",[{abbr:"WSH",name:"Washington Commanders",homeAway:"home"}])[0].code,"WAS");
});
