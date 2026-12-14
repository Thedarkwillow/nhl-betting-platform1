"use strict";
// Read-only evaluation of how the Goblin watchlist should choose among a player's alternate Goblin lines
// (owner decision Dec 13 PT: "highest line that still scores well"). Replays the morning research report for each
// archived day, grades every verified scored Goblin line on official finals only, and compares line-choice rules.
// Counts only: no names, IDs, Discord, provider or paid requests. Line distance below Standard is a payout proxy
// only; PrizePicks payout multipliers are not in the feed.
const {goblinWatchlist}=require("./discord-bot-destinations.cjs");
const {gradePicks,resolveIdentities}=require("./goblin-watchlist-record.cjs");
const REPO="Thedarkwillow/nhl-betting-platform1",PATH="data/multisport-board-model-research.json";
const dt=x=>Date.parse(x);
const day=t=>new Intl.DateTimeFormat("en-CA",{timeZone:"America/Los_Angeles",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date(t));
const hourPT=t=>Number(new Intl.DateTimeFormat("en-US",{timeZone:"America/Los_Angeles",hour:"2-digit",hourCycle:"h23"}).format(new Date(t)));
// Rules: each returns the chosen row for one player+market group (rows sorted by score, best first).
const RULES={best:g=>g[0]};
for(const r of [0.95,0.9,0.85,0.8,0.75])RULES["ratio_"+r]=g=>g.filter(x=>x.score>=r*g[0].score).sort((a,b)=>b.line-a.line||b.score-a.score)[0];
for(const f of [0.6,0.7,0.8])RULES["floor_"+f]=g=>g.filter(x=>x.score>=f).sort((a,b)=>b.line-a.line||b.score-a.score)[0]??g[0];
function evaluate(rows){
 // rows: {game,key,line,score,std,outcome}; outcome hit/miss/push/pending.
 const groups=new Map();
 for(const x of rows){const k=x.game+"|"+x.key;if(!groups.has(k))groups.set(k,[]);groups.get(k).push(x);}
 const out={};
 for(const [name,rule] of Object.entries(RULES)){
  const all=[...groups.values()].map(g=>rule([...g].sort((a,b)=>b.score-a.score||a.line-b.line)));
  const byGame=new Map();for(const c of all){if(!byGame.has(c.game))byGame.set(c.game,[]);byGame.get(c.game).push(c);}
  const top=[...byGame.values()].flatMap(g=>g.sort((a,b)=>b.score-a.score).slice(0,5));
  const sum=list=>{const c={hit:0,miss:0,push:0,pending:0};let gap=0,n=0,alt=0;for(const x of list){c[x.outcome]++;if(Number.isFinite(x.std)){gap+=x.std-x.line;n++;}if(x.line!==x.bestLine)alt++;}
   return {...c,hitRate:c.hit+c.miss?Math.round(1000*c.hit/(c.hit+c.miss))/10:null,meanStepsBelowStandard:n?Math.round(100*gap/n)/100:null,higherThanSafestLine:alt};};
  out[name]={allGroups:sum(all),top5PerGame:sum(top)};
 }
 return {groups:groups.size,rules:out};
}
module.exports={evaluate,RULES};
async function json(url,headers={}){const r=await fetch(url,{headers,signal:AbortSignal.timeout(60000)});if(!r.ok)throw Error("fetch_failed_"+r.status);return r.json();}
if(require.main===module)(async()=>{
 const e=process.env;
 if(!e.MORNING_R2_ACCESS_KEY_ID||!e.MORNING_R2_SECRET_ACCESS_KEY||!e.MORNING_R2_BUCKET){console.log(JSON.stringify({status:"eval_skipped_no_archive_credentials"}));return;}
 const {archiveFrom}=require("./morning-board-identity-join.cjs"),a=archiveFrom(e);
 const P=require("./morning-paper-research.cjs"),deps={discover:require("./multisport-board-model-intake.cjs").discover,convert:P.fromPartner,exactOffers:P.exactOffers,asOfIdentity:require("./current-independent-identity.cjs").asOfIdentity};
 const root=require("node:path").resolve(__dirname,".."),now=Date.now();
 const headers={Accept:"application/vnd.github+json",...(e.GITHUB_TOKEN?{Authorization:"Bearer "+e.GITHUB_TOKEN}:{})};
 const since=new Date(now-Number(e.LINE_EVAL_DAYS||10)*86400000).toISOString(),commits=[];
 for(let page=1;page<=15;page++){const l=await json("https://api.github.com/repos/"+REPO+"/commits?path="+PATH+"&since="+since+"&per_page=100&page="+page,headers);commits.push(...l);if(l.length<100)break;}
 // Per Pacific day: the last report revision between 09:00 and 10:00 PT (after the 9 AM capture, before 10 AM starts).
 const perDay=new Map();
 for(const c of commits){const t=dt(c.commit.committer.date);if(!/^[a-f0-9]{40}$/.test(c.sha)||hourPT(t)!==9)continue;const d=day(t);if(!perDay.has(d)||perDay.get(d).at<t)perDay.set(d,{sha:c.sha,at:t});}
 const rows=[];
 for(const [date,rev] of [...perDay].sort()){
  if(date>=day(now))continue;
  try{
   const report=await json("https://raw.githubusercontent.com/"+REPO+"/"+rev.sha+"/"+PATH);
   const inputs=await deps.discover(a,date,new Date(rev.at).toISOString(),null,[]);
   const {groups}=goblinWatchlist(report,inputs,rev.at,deps.convert,{candidatesOnly:true});
   const std=new Map();
   for(const x of inputs.filter(x=>x.platform==="PrizePicks"&&Array.isArray(x.d?.rows)))for(const o of deps.convert(x.sport,x.d.rows,x.r?.observedAt??new Date(rev.at).toISOString(),{allTiers:true}))if(o?.tier==="standard"&&o.identity)std.set(JSON.stringify([o.identity.player,o.market,dt(o.identity.startAt)]),o.line);
   const picks=groups.flatMap(g=>g.rows.map(x=>({offerId:x.o.offerId,sport:g.sport,sourceDigest:x.r.sourceDigest,observedAt:x.r.observedAt,market:x.r.market,line:x.r.line,side:x.r.side,gameStartAt:x.r.gameStartAt,
    _game:date+"|"+g.sport+"|"+g.start+"|"+g.pair.join(),_key:JSON.stringify([x.r.player,x.r.market,x.r.side]),_score:x.score,_std:std.get(JSON.stringify([x.r.player,x.r.market,g.start]))??null})));
   const ids=await resolveIdentities(a,picks,deps,date,now);
   const finals=[...new Set(picks.map(p=>p.sport))].flatMap(sport=>P.history(root,new Date(now).toISOString(),{sport}));
   const graded=gradePicks(picks,ids,finals,now);
   const counts={};for(const g of graded)counts[g.outcome]=(counts[g.outcome]??0)+1;
   console.log(JSON.stringify({date,revision:rev.sha.slice(0,9),lines:graded.length,counts}));
   for(const g of graded)rows.push({game:g._game,key:g._key,line:g.line,score:g._score,std:g._std,outcome:g.outcome});
  }catch(err){console.log(JSON.stringify({date,status:"day_failed",reason:String(err?.message||"error").replace(/[^a-z0-9_ ]/gi,"").slice(0,80)}));}
 }
 // Safest line per group, for the "higher than safest" count.
 const best=new Map();for(const x of rows){const k=x.game+"|"+x.key;const b=best.get(k);if(!b||x.score>b.score||x.score===b.score&&x.line<b.line)best.set(k,x);}
 for(const x of rows)x.bestLine=best.get(x.game+"|"+x.key).line;
 console.log(JSON.stringify({status:"line_choice_eval",days:perDay.size,lines:rows.length,...evaluate(rows),providerRequests:0,discordRequests:0,paidRequests:0}));
})().catch(err=>{console.error(JSON.stringify({status:"eval_failed",reason:String(err?.message||"error").replace(/[^a-z0-9_ ]/gi,"").slice(0,80)}));process.exitCode=1;});
