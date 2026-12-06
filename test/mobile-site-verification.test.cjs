"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const {VIEWPORTS}=require("../scripts/mobile-site-verification.cjs");
test("representative Android viewports are covered",()=>{
 a.ok(VIEWPORTS.some(v=>v.width<=360));a.ok(VIEWPORTS.some(v=>v.width>=412));a.ok(VIEWPORTS.every(v=>v.height>=640));
});
