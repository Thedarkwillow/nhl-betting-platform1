"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const {blobSha,label}=require("../scripts/bdl-backup-audit.cjs");
test("git blob sha matches git's algorithm",()=>{a.equal(blobSha(Buffer.from("hello\n")),"ce013625030ba8dba906f756967f9e9ca394464a");});
test("labels group partitions by sport and kind",()=>{a.equal(label({kind:"games"}),"NBA/games");a.equal(label({sport:"NHL",kind:"stats"}),"NHL/stats");a.equal(label({aux:true}),"NBA/auxiliary");});
test("full restore option is wired to the audit entrypoint",()=>{
 const src=require("node:fs").readFileSync("scripts/bdl-backup-audit.cjs","utf8");
 require("node:assert/strict").match(src,/BDL_RESTORE_ALL==="1"\?Infinity:25/);
});
