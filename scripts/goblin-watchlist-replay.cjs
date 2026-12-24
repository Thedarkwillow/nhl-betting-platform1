"use strict";
// Read-only replay of the Goblin research watchlist over existing committed public reports and their archived
// partner captures. No Discord, provider or paid requests: archive reads only, an in-memory delivery ledger and a
// fake Discord client that echoes messages. Logs fixed counts only, never names or channel IDs.
const {createHash}=require("node:crypto");
const {productionWatchlists,deliver,config}=require("./discord-bot-destinations.cjs");
const REPO="Thedarkwillow/nhl-betting-platform1",PATH="data/multisport-board-model-research.json";
const day=t=>new Intl.DateTimeFormat("en-CA",{timeZone:"America/Los_Angeles",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date(t));
// One immediate retry on a GitHub 5xx only; the reason names the stage (commits list or raw report) that failed.
async function json(url,headers={}){
 const stage=url.startsWith("https://api.github.com/")?"commits":"raw";
 for(let attempt=0;;attempt++){
  const r=await fetch(url,{headers,redirect:"follow",signal:AbortSignal.timeout(60000)});
  if(r.ok)return r.json();
  if(attempt<1&&r.status>=500)continue;
  throw Error("fetch_failed_"+stage+"_"+r.status);
 }
}
// Commits that changed the public report in the window, oldest first.
async function revisions(hours,max){
 const since=new Date(Date.now()-hours*3600000).toISOString(),headers={Accept:"application/vnd.github+json",...(process.env.GITHUB_TOKEN?{Authorization:"Bearer "+process.env.GITHUB_TOKEN}:{})};
 const list=await json("https://api.github.com/repos/"+REPO+"/commits?path="+PATH+"&since="+since+"&per_page=100",headers);
 const revs=list.map(c=>({sha:c.sha,at:Date.parse(c.commit.committer.date)})).filter(x=>/^[a-f0-9]{40}$/.test(x.sha)&&Number.isFinite(x.at)).sort((a,b)=>a.at-b.at);
 // Keep the latest revision per hour so the replay follows the 15-minute schedule without reading every commit.
 const byHour=new Map();for(const r of revs)byHour.set(Math.floor(r.at/3600000),r);
 return [...byHour.values()].slice(-max);
}
async function replay({archive,revs,load,discover,convert}){
 const store=new Map(),ledger={putIfAbsent:async(k,v)=>store.has(k)?false:(store.set(k,v),true),read:async k=>store.get(k)??null};
 const env={DISCORD_BOT_TOKEN:"replay",ELITE_STRIKERS_DISCORD_ROUTES:JSON.stringify({guildId:"111111111111111111",ownerConfirmed:true,channels:{"new-props":"211111111111111111","line-changes":"311111111111111111",recommendations:"411111111111111111"}}),PROJECT_DISCORD_GUILD_ID:"511111111111111111",ELITE_STRIKERS_GOBLIN_WATCHLIST_CHANNEL_ID:"611111111111111111"};
 const cfg=config(env);let n=0;
 const client=async(u,o)=>({status:200,json:async()=>({id:String(700000000000000000+ ++n),channel_id:u.split("/channels/")[1].split("/")[0],author:{id:"811111111111111111"},content:JSON.parse(o.body).content})});
 const out=[];
 for(const rev of revs){
  const report=await load(rev),now=rev.at+5*60000;
  const priorRuns=(report?.results??[]).filter(r=>r.lane==="manual"&&/^\d+$/.test(r.sourceRun??"")).map(r=>r.sourceRun);
  const inputs=await discover(archive,day(now),new Date(now).toISOString(),null,priorRuns);
  const {goblin:{items,stats}}=await productionWatchlists(archive,report,inputs,now,convert,[],{goblinWatchlist:"verified"});
  const oldMovement=(report?.movement??[]).filter(m=>m?.platform==="PrizePicks"&&now-Date.parse(m.laterObservedAt)<15*60000).length;
  // Delivery runs outside protected windows only, as in production; the replay clock is the report commit clock.
  const sim=await deliver(ledger,env,cfg,items,client,{now:()=>now,botId:"811111111111111111",production:true});
  out.push({rev:rev.sha.slice(0,9),at:new Date(rev.at).toISOString(),pacificDay:day(now),previousMovementEntriesWithin15Min:oldMovement,snapshots:stats.snapshots,offers:stats.offers,batches:stats.batches,excluded:stats.excluded,status:stats.status??"ok",
   simulated:{sent:sim.sent,alreadyClaimed:sim.alreadyClaimed,expired:sim.expired,fullContextHeld:sim.fullContextHeld??0,protectedWindow:sim.protectedWindow===true,maxContentLength:Math.max(0,...items.map(x=>x.content.length))},
   distinctBatchIds:new Set(items.map(x=>x.id)).size,contentDigest:createHash("sha256").update(items.map(x=>x.id).join()).digest("hex").slice(0,12)});
 }
 return out;
}
module.exports={replay,revisions};
if(require.main===module)(async()=>{
 const e=process.env;
 if(!e.MORNING_R2_ACCESS_KEY_ID||!e.MORNING_R2_SECRET_ACCESS_KEY||!e.MORNING_R2_BUCKET){console.log(JSON.stringify({status:"replay_skipped_no_archive_credentials"}));return;}
 const {archiveFrom}=require("./morning-board-identity-join.cjs"),{discover}=require("./multisport-board-model-intake.cjs"),{fromPartner}=require("./morning-paper-research.cjs");
 const revs=await revisions(Number(e.WATCHLIST_REPLAY_HOURS||48),Number(e.WATCHLIST_REPLAY_MAX||16));
 const load=rev=>json("https://raw.githubusercontent.com/"+REPO+"/"+rev.sha+"/"+PATH);
 const results=await replay({archive:archiveFrom(e),revs,load,discover,convert:fromPartner});
 for(const r of results)console.log(JSON.stringify(r));
 const offers=results.reduce((s,r)=>s+r.offers,0),sent=results.reduce((s,r)=>s+r.simulated.sent,0);
 console.log(JSON.stringify({status:offers?"replay_candidates_found":"replay_no_candidates",revisions:results.length,offerObservations:offers,simulatedSends:sent,maxContentLength:Math.max(0,...results.map(r=>r.simulated.maxContentLength)),discordRequests:0,paidRequests:0}));
 if(results.some(r=>r.simulated.maxContentLength>1900))process.exitCode=1;
})().catch(err=>{console.error(JSON.stringify({status:"replay_failed",reason:String(err?.message||"error").replace(/[^a-z0-9_ ]/gi,"").slice(0,80)}));process.exitCode=1;});
