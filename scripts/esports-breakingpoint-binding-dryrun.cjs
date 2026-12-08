"use strict";
// DRY RUN (counts only): could today's Underdog CS2 offers be bound to independent BreakingPoint evidence without
// guessing? An offer binds only when (1) its matchup's two team labels each match exactly one BreakingPoint team of a
// single upcoming CS2 match starting within 90 minutes of the offer's start, and (2) its player label matches exactly
// one player tag seen on that team in archived BreakingPoint history. Nothing is written; no names are printed.
const {archiveFrom}=require("./morning-board-identity-join.cjs");
const {matchupLabel}=require("./underdog-native-morning.cjs");
const ORIGIN="https://www.breakingpoint.gg",UA="nhl-betting-platform1-research/1.0 (owner-permitted statistics research)";
const BP_CS2="morning/esports-breakingpoint-cs2-v1";
const dt=Date.parse;
const norm=s=>String(s??"").toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g,"").replace(/\b(team|esports?|gaming|club|gg)\b/g,"").replace(/[^a-z0-9]/g,"");

function teamNames(m){
 const t1=m?.team1??m?.team_1??m?.homeTeam,t2=m?.team2??m?.team_2??m?.awayTeam;
 const nm=t=>typeof t==="string"?[t]:[t?.name,t?.shortName,t?.short_name,t?.tag,t?.abbreviation].filter(x=>typeof x==="string"&&x);
 const id=(t,k)=>Number.isSafeInteger(t?.id)?t.id:Number.isSafeInteger(m?.[k])?m[k]:null;
 return [{id:id(t1,"team_1_id"),names:nm(t1).map(norm).filter(Boolean)},{id:id(t2,"team_2_id"),names:nm(t2).map(norm).filter(Boolean)}];
}
// Pure matcher, exported for tests.
function bindOffers(offers,upcoming,rosters){
 const c={offers:offers.length,noMatchupLabel:0,noEventWithin90Minutes:0,ambiguousEvent:0,eventMatched:0,playerTeamUnknown:0,noRosterForTeam:0,playerNotOnRoster:0,ambiguousPlayer:0,bound:0};
 for(const o of offers){
  const labels=(o.matchup?.sides??[]).map(norm);
  if(labels.length!==2||labels.some(x=>!x)){c.noMatchupLabel++;continue;}
  const ev=upcoming.filter(u=>Math.abs(dt(u.startAt)-dt(o.startAt))<=90*60000).filter(u=>{const [a,b]=u.teams;
   return (a.names.includes(labels[0])&&b.names.includes(labels[1]))||(a.names.includes(labels[1])&&b.names.includes(labels[0]));});
  if(!ev.length){c.noEventWithin90Minutes++;continue;}if(ev.length>1){c.ambiguousEvent++;continue;}
  c.eventMatched++;
  const tag=norm(o.player);const hits=[];
  for(const t of ev[0].teams){const r=rosters.get(t.id);if(!r)continue;for(const p of r)if(norm(p)===tag)hits.push(t.id);}
  if(!ev[0].teams.some(t=>rosters.has(t.id))){c.noRosterForTeam++;continue;}
  if(!hits.length){c.playerNotOnRoster++;continue;}if(hits.length>1){c.ambiguousPlayer++;continue;}
  c.bound++;
 }
 return c;
}
async function run(a,{date,slot,client=fetch}){
 const {discover}=require("./multisport-board-model-intake.cjs");
 const inputs=await discover(a,date,new Date().toISOString());
 const all=inputs.filter(i=>i.platform==="Underdog"&&i.sport==="CS2"&&i.d&&i.r).sort((p,q)=>dt(q.r.observedAt)-dt(p.r.observedAt));
 const x=all.find(i=>!slot||String(i.r.observedAt).slice(11,13)===({"06":"14","09":"17"}[slot]??""))??all[0];
 if(!x)return {status:"no_underdog_cs2_board",date,slot};
 const offers=(x.d.rows??[]).filter(r=>r.native).map(r=>({player:r.native.player,startAt:r.native.startAt,matchup:matchupLabel("CS2",r.native.eventLabel)}));
 const get=async(proc,json)=>{const r=await client(ORIGIN+"/api/trpc/"+proc+"?input="+encodeURIComponent(JSON.stringify({json})),{headers:{"User-Agent":UA,Accept:"application/json"},signal:AbortSignal.timeout(30000)});
  if(r.status!==200)return {status:"http_"+r.status,data:[]};const d=JSON.parse(await r.text())?.result?.data?.json;return {status:"ok",data:Array.isArray(d)?d:d?.data??[]};};
 const up=await get("cached.matches.fetchUpcomingMatches",{seeOnlyCDL:false,slug:"cs2"});
 await new Promise(r=>setTimeout(r,3000));
 const done=await get("cached.matches.fetchCompletedMatches",{seeOnlyCDL:false,slug:"cs2"});
 const upcoming=up.data.map(m=>({startAt:m?.datetime??m?.startAt??m?.start_time,teams:teamNames(m)})).filter(u=>Number.isFinite(dt(u.startAt)));
 // Rosters: player tags per BreakingPoint team id from archived completed matches (last 120 days).
 const rosters=new Map();let docs=0;
 for(const m of done.data){const id=m?.id;if(!Number.isSafeInteger(id))continue;
  const mk=await a.read(BP_CS2+"/done/"+id+".json",{missingOk:true});if(!mk)continue;
  const b=await a.read(JSON.parse(mk.toString()).key,{missingOk:true});if(!b)continue;const d=JSON.parse(b.toString());docs++;
  if(!(dt(d.match?.datetime)>Date.now()-120*86400000))continue;
  for(const p of d.players??[])if(Number.isSafeInteger(p.teamId)&&p.playerTag){const s=rosters.get(p.teamId)??rosters.set(p.teamId,new Set()).get(p.teamId);s.add(p.playerTag);}}
 const shape=up.data[0]?Object.keys(up.data[0]).slice(0,30):[];
 return {status:"dry_run",date,observedAt:x.r.observedAt,sources:{upcoming:up.status,upcomingMatches:upcoming.length,completedListing:done.status,archivedCompletedDocs:docs,rosterTeams:rosters.size,upcomingFieldNames:shape},
  counts:bindOffers(offers,upcoming,rosters),written:0,namesPrinted:0};
}
if(require.main===module)(async()=>{
 const [date,slot]=process.argv.slice(2);if(!/^\d{4}-\d{2}-\d{2}$/.test(date??""))throw Error("invalid_date");
 console.log(JSON.stringify(await run(archiveFrom(process.env),{date,slot})));
})().catch(e=>{console.error(JSON.stringify({status:"binding_dryrun_failed",reason:/^[a-z_]+$/.test(e?.message)?e.message:"unclassified"}));process.exitCode=1;});
module.exports={bindOffers,teamNames,norm,run};
