"use strict";
// Gate for tests that validate restricted or generated artifacts that are intentionally absent from the
// public checkout (gitignored outputs/, private archives, legacy private-repo files).
// - Files present: the test runs unchanged with every assertion intact.
// - Files absent and REQUIRE_RESTRICTED_ARCHIVES!=="1": the test is reported as SKIPPED with the exact missing
//   paths, never as passed. The skip total is pinned by test/regression-skip-allowlist.test.cjs.
// - REQUIRE_RESTRICTED_ARCHIVES==="1" (private CI that holds the archives): never skips; a missing file fails.
const fs=require("node:fs"),path=require("node:path");
const ROOT=path.resolve(__dirname,"../..");
const root=()=>process.env.RESEARCH_ARCHIVE_ROOT||ROOT;
function missing(paths){return paths.filter(p=>!fs.existsSync(path.join(root(),p)));}
function gate(paths){
 const absent=missing(paths);
 if(!absent.length||process.env.REQUIRE_RESTRICTED_ARCHIVES==="1")return {};
 return {skip:"restricted data not in public checkout: "+absent.join(", ")};
}
module.exports={gate,missing,root};
