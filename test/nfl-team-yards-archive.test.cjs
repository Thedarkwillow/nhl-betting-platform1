"use strict";
const t=require("node:test"),a=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path"),{createHash}=require("node:crypto");
const {current}=require("../src/nfl-team-yards-archive.cjs"),{project}=require("../scripts/build-team-matchup-desk.cjs");
const base="research/pickfinder-public-nfl-v1/",day="2026-12-23",dt="2026-12-24T04:25:00Z",at="2026-12-24T04:30:00Z",nativeAt="2026-12-24T04:20:00Z",start="2026-12-20T21:00:00Z",id="2026_16_KC_NE";
const url="https://github.com/nflverse/nflverse-data/releases/download/stats_team/stats_team_week_2026.csv";
function fixture(change=()=>{}){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"team-yards-"));
 const save=(name,doc)=>{const b=Buffer.from(JSON.stringify(doc)+"\n"),dg=createHash("sha256").update(b).digest("hex"),p=path.join(root,base,name.replace("$",dg));fs.mkdirSync(path.dirname(p),{recursive:true});fs.writeFileSync(p,b);return dg;};
 const native={kind:"nflverse_public_native_history_v1",season:2026,observedAt:nativeAt,games:[{gameId:id,season:2026,week:16,away:"KC",home:"NE",startAt:start,completedScoreObserved:true}]};
 const nd=save("season/$.json",native),c={kind:"nfl_team_yards_attempt_v1",day,runId:"123-1",sourceUrl:url,startedAt:"2026-12-24T04:24:00Z",nativeDigest:nd,nativeObservedAt:nativeAt,eligibleFinals:1};
 const cd=save("team-yards-attempts/"+day+".json",c),counts={matchedFinals:1,eligibleFinals:1};
 const d={kind:"nflverse_weekly_team_yards_v1",season:2026,observedAt:dt,sourceUrl:url,sourceDigest:"a".repeat(64),nativeDigest:nd,nativeObservedAt:nativeAt,claimDigest:cd,independentOfficialFinalVerified:false,pregameRosterStatusVerified:false,counts,rows:[[id,"KC","NE",234,0],[id,"NE","KC",101,122]]};
 change(d);const digest=save("team-yards/$.json",d),receipt={kind:"nfl_team_yards_result_v1",status:"retained",day,requests:1,paidRequests:0,claimDigest:cd,archiveDigest:digest,nativeDigest:nd,sourceDigest:"a".repeat(64),observedAt:dt,counts};
 save("team-yards-results/"+day+".json",receipt);
 return {root,digest,cleanup:()=>fs.rmSync(root,{recursive:true,force:true})};
}
t("actual observation clock, two-sided verified team totals and original zero",()=>{const f=fixture();try{
 const x=current(f.root,at);a.equal(x.status,"current_receipt_verified");
 const o=project({NBA:[],NFL:[x.native]},at,x.yards).sports.NFL.events;
 a.equal(o.length,1);a.equal(o[0][3],dt);a.deepEqual(o[0][2],[["KC",[234,0]],["NE",[101,122]]]);
 a.equal(current(f.root,"2026-12-24T04:24:30Z"),null);
}finally{f.cleanup();}});
t("tampered byte fails even with valid JSON",()=>{const f=fixture();try{fs.appendFileSync(path.join(f.root,base,"team-yards",f.digest+".json")," ");a.throws(()=>current(f.root,at),/digest/);}finally{f.cleanup();}});
t("invalid or conflicting pairs and implied zero rejected after rehash",()=>{for(const change of [d=>d.rows[1][1]="KC",d=>d.rows[1][4]=null,d=>d.rows[1][0]="2026_16_NYJ_NE",d=>d.observedAt=at,d=>d.independentOfficialFinalVerified=true]){const f=fixture(change);try{a.throws(()=>current(f.root,at));}finally{f.cleanup();}}});
