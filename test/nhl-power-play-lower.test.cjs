"use strict";
const {test}=require("node:test"),a=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {reconcile,recover,index}=require("../src/nhl-power-play-history.cjs");
const {save}=require("../scripts/independent-traditional-history-recovery.cjs");
const {fromPartner}=require("../scripts/morning-paper-research.cjs");
const {COLUMNS}=require("../src/partner-prizepicks-board.cjs");
const {tierResearch}=require("../src/archived-tier-threshold-research.cjs");
const {rankTier}=require("../scripts/independent-nhl-ranking-recovery-dec03.cjs");
const {attach,rankShadow}=require("../scripts/archived-all-tier-context.cjs");
const {namedPartnerRows}=require("../scripts/multisport-board-model-intake.cjs");
const {goblinWatchlist}=require("../scripts/discord-bot-destinations.cjs");
const {gradePicks}=require("../scripts/goblin-watchlist-record.cjs");
const obs="2026-12-18T17:00:00Z",start="2026-12-19T02:00:00Z",source="partner-api.prizepicks.com";
function fixture(){
 const rows=Array.from({length:12},(_,i)=>({playerId:String(i+1),appeared:true,team:i<6?"AAA":"BBB",
  listedGamePosition:"D",toi:"15:00",stats:{points:+(i<3),goals:+(i===0),assists:+(i===1||i===2)}}));
 const event={namespace:"nhl:official",completed:true,status:"post",startAt:"2026-12-16T03:00:00Z",eventId:"2026020001",
  teams:[{abbr:"AAA",homeAway:"home"},{abbr:"BBB",homeAway:"away"}]};
 const scoring=[1,2,3].map(number=>({periodDescriptor:{number,periodType:"REG"},goals:[]}));
 scoring[1].goals.push({playerId:1,teamAbbrev:{default:"AAA"},eventId:45,strength:"pp",assists:[{playerId:2},{playerId:3}]});
 return {g:{event,rows,sourceDigest:"a".repeat(64),observedAt:"2026-12-16T06:00:00Z"},
 d:{id:2026020001,gameType:2,startTimeUTC:event.startAt,gameState:"OFF",homeTeam:{abbrev:"AAA",score:1},awayTeam:{abbrev:"BBB",score:0},summary:{scoring}}};
}
test("credit both assists and scorer, distinguish explicit zero, reject missing or conflicting attribution",()=>{
 const {g,d}=fixture();a.deepEqual(Object.values(reconcile(g,d)).slice(0,4),[1,1,1,0]);
 const goal=d.summary.scoring[1].goals[0];goal.strength="ev";a.equal(reconcile(g,d)[1],0);
 goal.strength=null;a.throws(()=>reconcile(g,d));goal.strength="pp";
 goal.assists.pop();a.throws(()=>reconcile(g,d));goal.assists.push({playerId:2});a.throws(()=>reconcile(g,d));
 d.summary.scoring=[];a.throws(()=>reconcile(g,d));
});
test("digest verified history respects receipt time, idempotency and exact box identity",async()=>{
 const {g,d}=fixture(),root=fs.mkdtempSync(path.join(os.tmpdir(),"pp-history-"));
 try{
  g.rows[0].stats.powerPlayPoints=1;
  const b=Buffer.from(JSON.stringify(d)),digest=require("node:crypto").createHash("sha256").update(b).digest("hex");
  const result=await recover(root,[g],obs,async()=>({b,digest,at:obs}),save);
  a.equal(result.verified,1);a.equal(index(root,g.observedAt)(g),undefined);
  a.equal(index(root,obs)(g).values["4"],0);a.equal(index(root,obs)({...g,sourceDigest:"b".repeat(64)}),undefined);
  a.equal((await recover(root,[g],obs,()=>a.fail("duplicate fetch"),save)).attempted,0);
  save(root,"research/pickfinder-public-identity-v1/nhl-final-stat-facts",
   {kind:"nhl_official_recent_final_stats_v1",observedAt:g.observedAt,games:[g]});
  const git=(...args)=>require("node:child_process").execFileSync("git",args,{cwd:root,stdio:"pipe"});
  git("init","-q");git("add","-f","research");
  git("-c","user.name=Fixture","-c","user.email=test@example.invalid","commit","-qm","fixture");
  const {history}=require("../scripts/morning-paper-research.cjs"),{load}=require("../scripts/dfs-research-history.cjs");
  const onlyPP=x=>x.market==="powerPlayPoints";
  a.equal(history(root,g.observedAt,{sport:"NHL"}).filter(onlyPP).length,0);
  a.equal(history(root,obs,{sport:"NHL"}).filter(onlyPP).length,12);
  const dfs=load(root,obs,"NHL").filter(onlyPP);
  a.equal(dfs.length,12);a.equal(Date.parse(dfs.find(x=>x.playerId==="1").availableAt),Date.parse(g.observedAt));
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});
for(const [sport,market,canonical] of [["NHL","Power Play Points","powerPlayPoints"],["NHL","Assists","assists"],["NBA","Points","points"],["NFL","Rush Yards","rushing_yards"]])test(sport+" "+market+" Lower is side-scored, routed once and graded only from a matching final",async()=>{
 const raw={projectionId:"p",providerPlayerId:"skater",providerGameId:"game",player:"Test Player",team:"AAA",opponent:"BBB",
  market,line:.5,period:"Full",tier:"demon",offeredWagerTypes:"under_or_over",combo:false,status:"pre_game",eventStartsAt:start,lineUpdatedAt:obs};
 const tuple=COLUMNS.map(k=>raw[k]??null),offers=fromPartner(sport,[tuple],obs,{allTiers:true}),o=offers[0];
 a.equal(o.market,canonical);a.equal(o.sideTiers.Lower,"goblin");
 const exact={...o,sport,platform:"PrizePicks",eventId:"e",playerId:"1",team:"AAA",opponent:"BBB",startAt:start};
 const h=Array.from({length:10},(_,i)=>({officialFinal:true,playerId:"1",eventId:String(i),sport,market:o.market,team:"AAA",opponent:"BBB",
  startAt:new Date(Date.parse(obs)-(i+2)*86400000).toISOString(),availableAt:obs,value:+(i===0)}));
 const score=(x,at=obs)=>tierResearch([x],h,at).rows;
 a.equal(score({...exact,sideTiers:undefined}).length,0);
 a.equal(score({...exact,sideTiers:{Higher:"demon",Lower:"demon"}}).length,0);
 a.equal(score({...exact,sides:["Lower"]}).length,1);
 a.equal(score({...exact,sides:["Higher"]})[0].tier,"demon");
 const rows=score(exact);a.equal(rows.length,2);
 await attach(null,{sport,observedAt:obs},rows,[],h,{prepareContext:()=>({})});
 const ranked=rankTier(rows,"goblin");rankShadow(ranked);a.equal(ranked.length,1);a.equal(ranked[0].side,"Lower");
 a.equal(ranked[0].rawOutcomeMass,ranked[0].estimatedOutcomeMass.lower);
 const x={sport,platform:"PrizePicks",d:{source,rows:[tuple]},r:{observedAt:obs,sha256:"c".repeat(64)}};
 const report={kind:"public_multisport_board_model_research_v1",ownerApprovedDerivedPartnerPublication:true,researchOnly:true,rawRowsPublished:0,
  results:[{sport,platform:x.platform,source,observedAt:obs,sourceDigest:x.r.sha256,status:"evaluated",identityDiagnostics:{localStatus:"verified",archiveStatus:"verified"}}],
  rows:namedPartnerRows(x,ranked,offers,obs)};
 const build=posted=>goblinWatchlist(report,[x],Date.parse(obs)+60000,fromPartner,{posted}).items;
 const [item]=build([]);a.equal(item.dest,"goblinWatchlist");a.match(item.content,/Lower 0\.5/);a.doesNotMatch(item.content,/Higher/);
 a.match(item.content,/L10 90%/);a.equal(build(item.members).length,0);
 const ids=new Map([["p",exact]]),final={...h[0],eventId:"e",startAt:start,availableAt:"2026-12-19T06:00:00Z",value:0};
 const grade=vs=>gradePicks(item.members,ids,vs,Date.parse(final.availableAt))[0].outcome;
 a.equal(grade([]),"pending");a.equal(grade([final]),"hit");a.equal(grade([{...final,value:1}]),"miss");
 a.equal(grade([final,{...final,value:1}]),"pending");
 tuple[COLUMNS.indexOf("offeredWagerTypes")]="over";a.equal(build([]).length,0);
});

test("verified alternate Lower tier works across every supported traditional market",()=>{
 const {splitVerifiedAlternateSides:split}=require("../src/archived-tier-threshold-research.cjs");
 const {categories}=require("../src/morning-prop-market-history.cjs");
 for(const [sport,markets] of Object.entries(categories))for(const market of markets){
  const o={sport,market,platform:"PrizePicks",tier:"demon",sides:["Higher","Lower"],sideTiers:{Higher:"demon",Lower:"goblin"}};
  a.equal(split(o,obs)[1].tier,"goblin");a.deepEqual(split(o,obs)[1].sides,["Lower"]);
  a.equal(split({...o,sideTiers:undefined},obs),null);a.equal(split(o,"2026-12-13T08:00:00Z"),null);
  a.equal(split({...o,platform:"Underdog"},obs),null);
 }
});
