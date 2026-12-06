"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("fs");
test("backup runs every two hours with a larger capped batch",()=>{
 const y=fs.readFileSync(".github/workflows/bdl-private-backup.yml","utf8");
 assert.match(y,/cron: '31 \*\/2 \* \* \*'/);assert.match(y,/BDL_BACKUP_CAP: '40'/);
});
