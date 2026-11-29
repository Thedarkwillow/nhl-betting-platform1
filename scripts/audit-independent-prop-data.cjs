"use strict";
const fs=require("node:fs");
const {report}=require("../src/independent-prop-data.cjs");
try {
  const args=process.argv.slice(2);
  if (args.length!==1) throw Error("pass exactly one local research input JSON file");
  const input=JSON.parse(fs.readFileSync(args[0],"utf8"));
  const {kind,asOf,counts,diagnostics,gaps,rows}=report(input);
  console.log(JSON.stringify({kind,asOf,counts,diagnostics,exactCrossBookComparisons:gaps.length,
    distinctThresholdComparisons:gaps.filter(x=>x.absoluteGap>0).length,researchProfilesBuilt:rows.length,
    rawRowsPublished:0,productionEligible:false},null,2));
} catch {
  console.error("Independent data audit failed. Provide valid, normalized local JSON with an explicit UTC asOf.");
  process.exitCode=1;
}
