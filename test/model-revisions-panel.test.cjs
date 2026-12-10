"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const P=require("../assets/model-revisions-panel.js");
test("revision rows from real report files; no recommendation language",()=>{
 const rows=[["V1","model-challenger-evaluation"],["V3","challenger-v3-evaluation"]].map(([l,f])=>P.row(l,require("../data/"+f+".json")));
 a.equal(rows[0].revision,"bfc753a139e7ba6e");a.equal(rows[1].revision,"15388355475c7ef7");a.equal(rows[1].opensFrom,"2026-12-10");
 const h=P.html([...rows,P.row("V5",null)]);a.match(h,/No revision is qualified/);a.match(h,/report unavailable/);
});
