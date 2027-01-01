"use strict";
const {test}=require("node:test"),a=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path"),{createHash}=require("node:crypto"),{execFileSync}=require("node:child_process");
const P=require("../src/nfl-postseason.cjs"),{readDocs}=require("../scripts/build-current-prop-nfl-rush-context.cjs"),{history}=require("../scripts/morning-paper-research.cjs"),{build}=require("../scripts/build-current-prop-identity-context.cjs");
const sha=x=>createHash("sha256").update(x).digest("hex"),attribution={url:"https://github.com/nflverse/nflverse-data",licenseUrl:"https://creativecommons.org/licenses/by/4.0/"};
const REG="2026_18_BUF_KC",WC="2026_19_BUF_KC",SB="2026_22_BUF_DAL",WCAT="2027-01-17T18:00:00Z",SBAT="2027-02-14T23:30:00Z";
const put=(root,dir,doc)=>{const d=path.join(root,dir),raw=JSON.stringify(doc);fs.mkdirSync(d,{recursive:true});fs.writeFileSync(path.join(d,sha(raw)+".json"),raw);return sha(raw);};
const game=(gameId,week,home,startAt,done,more={})=>({gameId,season:2026,week,home,away:"BUF",startAt,espnEventId:String(week),completedScoreObserved:done,...more});
const stat=(gameId,week,team,opponent,gameStartAt,yards,id="00-0000001")=>({gameId,playerId:id,team,opponent,week,gameStartAt,stats:{carries:10,rushing_yards:yards}});
const person=(week,gsisId,espnId,team,name)=>({season:2026,week,gsisId,espnId,team,name});
const regular=(root,observedAt="2027-01-12T00:00:00Z")=>put(root,"research/pickfinder-public-nfl-v1/season",{kind:"nflverse_public_native_history_v1",season:2026,observedAt,attribution,completeHistoricalSeason:false,
 games:[game(REG,18,"KC","2027-01-10T18:00:00Z",true)],rosters:[person(18,"00-0000001","1","KC","Kay One"),person(19,"00-0000009","1","KC","Old Row")],playerRows:[stat(REG,18,"KC","BUF","2027-01-10T18:00:00Z",50)]});
const playoffs=(root,observedAt,done,more={})=>put(root,P.DIR,{kind:P.KIND,season:2026,observedAt,attribution,games:[game(WC,19,"KC",WCAT,done,{gameType:"WC",neutralSite:false})],
 rosters:[person(19,"00-0000001","1","KC","Kay One"),person(19,"00-0000002","2","BUF","Bee Two")],playerRows:done?[stat(WC,19,"KC","BUF",WCAT,80)]:[],...more});
function repo(fn){const root=fs.mkdtempSync(path.join(os.tmpdir(),"nfl-post-"));try{
 execFileSync("git",["init","-q"],{cwd:root});execFileSync("git",["-c","user.name=t","-c","user.email=t@t","commit","-q","--allow-empty","-m","x"],{cwd:root});return fn(root);}finally{fs.rmSync(root,{recursive:true,force:true});}}
const rush=(root,at)=>history(root,at,{sport:"NFL",context:true}).filter(r=>r.market==="rushing_yards");
test("playoff weeks are recognised from the game id, regular weeks and other sports are not",()=>{
 a.equal(P.isPostseasonEvent(WC),true);a.equal(P.isPostseasonEvent(SB),true);a.equal(P.isPostseasonEvent(REG),false);a.equal(P.isPostseasonEvent("2026030111"),false);a.equal(P.isPostseasonEvent(null),false);
 a.equal(P.isPostseasonRow({sport:"NFL",eventId:WC}),true);a.equal(P.isPostseasonRow({sport:"NHL",eventId:WC}),false);
});
test("without a playoff document the regular archive is returned untouched",()=>repo(root=>{
 const digest=regular(root),[x]=readDocs(root,[2026],{notAfter:"2027-01-20T00:00:00Z"});
 a.equal(x.digest,digest);a.equal(x.postseasonDigest,undefined);a.equal(x.doc.games.length,1);
}));
test("a finished playoff game can be graded, and only once its own document was observed",()=>repo(root=>{
 regular(root);playoffs(root,"2027-01-13T00:00:00Z",false);playoffs(root,"2027-01-18T10:00:00Z",true);
 a.deepEqual(rush(root,"2027-01-18T09:00:00Z").map(r=>r.eventId),[REG]);
 const after=rush(root,"2027-01-18T11:00:00Z");a.deepEqual(after.map(r=>[r.eventId,r.value,r.venue]),[[REG,50,"home"],[WC,80,"home"]]);
 a.ok(after.every(r=>r.availableAt==="2027-01-18T10:00:00.000Z"));
}));
test("the Super Bowl gives neither team a home field",()=>repo(root=>{
 regular(root);playoffs(root,"2027-02-15T10:00:00Z",true,{games:[game(SB,22,"DAL",SBAT,true,{gameType:"SB",neutralSite:true})],playerRows:[stat(SB,22,"DAL","BUF",SBAT,30),stat(SB,22,"BUF","DAL",SBAT,40,"00-0000002")]});
 a.deepEqual(rush(root,"2027-02-15T11:00:00Z").filter(r=>r.eventId===SB).map(r=>r.venue),[null,null]);
}));
test("a playoff offer finds its game and players before kickoff",()=>repo(root=>{
 const clock="2027-01-13T12:00:00Z",seen="2027-01-13T11:30:00Z",host="https://site.api.espn.com/apis/site/v2/sports/football/nfl/",proof=(url,teamId)=>({digest:"a".repeat(64),url:host+url,observedAt:seen,...(teamId?{teamId}:{})});
 regular(root);for(const d of ["nba-schedule","nba-final-history"])fs.mkdirSync(path.join(root,"research/pickfinder-public-validation-v1",d),{recursive:true});
 put(root,"research/pickfinder-public-identity-v1/native-facts",{kind:"independent_public_sport_identity_facts_v1",sport:"nfl",source:"espn:nfl",capturedAt:seen,observedAt:seen,proofs:[proof("scoreboard?dates=1"),proof("teams/12/roster","12"),proof("teams/2/roster","2")],
  events:[{namespace:"espn:nfl",eventId:"19",status:"pre",completed:false,startAt:WCAT,teams:[{id:"12",abbr:"KC",name:"Kansas City",homeAway:"home"},{id:"2",abbr:"BUF",name:"Buffalo",homeAway:"away"}]}],
  roster:[{playerId:"1",name:"Kay One",team:"KC",teamId:"12",position:"RB"},{playerId:"2",name:"Bee Two",team:"BUF",teamId:"2",position:"RB"}]});
 const events=()=>build(root,clock,{sport:"NFL",cache:new Map()}).events;
 a.deepEqual(events(),[]);
 playoffs(root,"2027-01-13T10:00:00Z",false);
 a.deepEqual(events().map(e=>[e.eventId,e.roster.map(p=>p.playerId)]),[[WC,["00-0000001","00-0000002"]]]);
}));
test("a changed, foreign or regular-season document is never used",()=>repo(root=>{
 regular(root);const at="2027-01-20T00:00:00Z",digest=playoffs(root,"2027-01-18T10:00:00Z",true),file=path.join(root,P.DIR,digest+".json");
 a.equal(P.read(root,2026,{notAfter:at}).digest,digest);a.equal(P.read(root,2025,{notAfter:at}),null);
 fs.writeFileSync(file,fs.readFileSync(file,"utf8").replace("80","81"));a.equal(P.read(root,2026,{notAfter:at}),null);fs.rmSync(file);
 playoffs(root,"2027-01-18T10:00:00Z",true,{games:[game(REG,18,"KC","2027-01-10T18:00:00Z",true,{gameType:"WC"})]});a.equal(P.read(root,2026,{notAfter:at}),null);
}));
test("playoff grades stay out of the evaluation splits",async()=>{
 const {readGrades}=require("../scripts/evaluate-model-challengers.cjs"),t=Date.parse("2027-01-20T20:00:00Z"),grades=[{sport:"NFL",eventId:REG,offerId:"1"},{sport:"NFL",eventId:WC,offerId:"2"},{sport:"NHL",eventId:"2026020700",offerId:"3"}];
 const raw=Buffer.from(JSON.stringify({kind:"restricted_morning_paper_settlement_v1",grades})),got=await readGrades({read:async k=>k.endsWith("/2027-01-19.json")?raw:null},t,5);
 a.deepEqual(got.grades.map(g=>g.offerId),["1","3"]);a.equal(got.postseason,1);
});
test("playoff results are reported apart and never join a regular slice",()=>{
 const Q=require("../src/model-qualification.cjs"),row=(offerId,eventId,startAt)=>({platform:"Underdog",offerId,asOf:"2027-01-09T14:00:00Z",sport:"NFL",market:"rushing_yards",tier:"standard",line:50.5,startAt,eventId,playerId:"00-0000001",period:"full_game",sides:["Higher","Lower"],baseline:{higher:0.5,lower:0.5,tie:0}});
 const grade=r=>({...r,outcome:"higher",actual:60,officialFinalAt:"2027-01-18T10:00:00Z",gradedAt:"2027-01-18T12:00:00Z"}),rows=[row("1",REG,"2027-01-10T18:00:00Z"),row("2",WC,WCAT)];
 const snaps=[{readbackAt:"2027-01-09T15:00:00Z",revisions:{v1:"0123456789abcdef"},rows:rows.map(r=>({...r,pHigher:{v1:0.6}}))}],now=Date.parse("2027-01-19T00:00:00Z");
 const slices=Q.evaluate(snaps,rows.map(grade),{now}),post=Q.postseasonReport(snaps,rows.map(grade),{now});
 a.deepEqual(slices.map(s=>s.rows),[1]);a.equal(slices.rejected.byGroup["Underdog|NFL|standard"].postseason,1);
 a.equal(post.gradedRows,1);a.deepEqual(post.slices.map(s=>[s.rows,s.modelHitRate]),[[1,1]]);a.ok(post.slices.every(s=>!("qualified" in s)));
 a.deepEqual(Q.postseasonReport(snaps,[grade(rows[0])],{now}).slices,[]);
});
test("playoff longest-play, defensive and fantasy results are read against the playoff archive only",()=>repo(root=>{
 const H=require("../scripts/dfs-research-history.cjs"),F=require("../scripts/independent-nfl-fantasy-history.cjs"),seen="2027-01-18T10:00:00Z",made="2027-01-18T10:05:00Z",at="2027-01-18T11:00:00Z";
 const kick={fg_made:1,fg_att:1,pat_made:0,pat_att:0},parts={...kick,fg_made_0_19:0,fg_made_20_29:0,fg_made_30_39:1,fg_made_40_49:0,fg_made_50_59:0,fg_made_60_:0,fg_missed:0,fg_blocked:0,pat_missed:0,pat_blocked:0};
 regular(root);const digest=playoffs(root,seen,true,{playerRows:[stat(WC,19,"KC","BUF",WCAT,80),{...stat(WC,19,"KC","BUF",WCAT,0,"00-0000003"),stats:kick}]});
 const base={gameId:WC,team:"KC",opponent:"BUF",startAt:WCAT},src={season:2026,observedAt:made,sourceUrl:attribution.url,licenseUrl:attribution.licenseUrl};
 const longest=more=>({...src,kind:"independent_nfl_specialist_history_v3",weeklyDigest:digest,rows:[{...base,playerId:"00-0000001",market:"rush_longest",value:30,opportunities:10,opportunityUnit:"carries"}],...more});
 const fantasy=more=>({...src,kind:"independent_nfl_fantasy_components_v1",nativeDigest:digest,sourceDigest:"b".repeat(64),ruleSource:"https://www.prizepicks.com/playbook-article/how-to-play-prizepicks-nfl-fantasy-scoring-system",
  rows:[{...base,playerId:"00-0000003",position:"K",market:"ppKickerFantasyHundredths",value:300,components:parts,participationBasis:"recorded_kick_attempt"}],...more});
 const read=(compact=false)=>[...H.nflSpecialist(root,at,{compact}),...F.load(root,at,{compact})].map(r=>[r.eventId,r.market,r.value]);
 // Unlabelled documents in the playoff folder and labelled ones among the regular season are both ignored.
 put(root,"research/independent-nfl-specialist-v1/postseason",longest());put(root,"research/independent-nfl-specialist-v1",longest({postseason:true}));
 put(root,"research/independent-nfl-fantasy-v1/postseason",fantasy());put(root,"research/independent-nfl-fantasy-v1",fantasy({postseason:true}));
 a.deepEqual(read(),[]);
 put(root,"research/independent-nfl-specialist-v1/postseason",longest({postseason:true}));put(root,"research/independent-nfl-fantasy-v1/postseason",fantasy({postseason:true}));
 const want=[[WC,"rush_longest",30],[WC,"ppKickerFantasyHundredths",300]];a.deepEqual(read(),want);a.deepEqual(read(true),want);
 a.deepEqual(H.nflSpecialist(root,"2027-01-18T10:04:00Z"),[]);
}));
