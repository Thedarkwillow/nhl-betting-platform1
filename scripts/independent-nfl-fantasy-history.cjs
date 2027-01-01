"use strict";
// Independently recompute signed integer-hundredth research scores. No native
// offer mapping: public scoring guide and observed historical action only.
const fs=require("node:fs"),path=require("node:path");
const {sha}=require("./morning-board-identity-join.cjs");
const {withoutRepeats}=require("../src/repeated-observations.cjs"),{nativeSource}=require("../src/nfl-postseason.cjs");
const dt=Date.parse,hash=x=>/^[a-f0-9]{64}$/.test(x??""),count=x=>Number.isSafeInteger(x)&&x>=0;
const core=["attempts","carries","targets","receptions","passing_yards","rushing_yards","receiving_yards","passing_tds","rushing_tds","receiving_tds","passing_interceptions"];
const extra=["sack_fumbles_lost","rushing_fumbles_lost","receiving_fumbles_lost","fumbles_lost_total","passing_2pt_conversions","rushing_2pt_conversions","receiving_2pt_conversions","fumble_recovery_tds","special_teams_tds","def_tds"];
const kick=["fg_made","fg_att","pat_made","pat_att"],buckets=["fg_made_0_19","fg_made_20_29","fg_made_30_39","fg_made_40_49","fg_made_50_59","fg_made_60_"];
const roles=new Set(["QB","RB","FB","WR","TE"]);
const sum=(s,a)=>a.reduce((n,k)=>n+s[k],0);
function score(r,native){
 const s=r.components??{},keys=r.market==="ppOffensiveFantasyHundredths"?core:kick;
 if(!keys.every(k=>Number.isSafeInteger(s[k])&&(k.endsWith("_yards")||s[k]>=0)&&native[k]===s[k]))return null;
 if(r.market==="ppOffensiveFantasyHundredths"){
  if(!roles.has(r.position)||r.participationBasis!=="recorded_offensive_opportunity"||!["attempts","carries","targets","receptions"].some(k=>s[k]>0)||!extra.every(k=>count(s[k])))return null;
  const lost=sum(s,extra.slice(0,3));if(lost!==s.fumbles_lost_total||sum(s,extra.slice(7))!==0)return null;
  return 4*s.passing_yards+400*s.passing_tds-100*s.passing_interceptions+10*s.rushing_yards+600*s.rushing_tds+100*s.receptions+10*s.receiving_yards+600*s.receiving_tds-100*lost+200*sum(s,extra.slice(4,7));
 }
 if(r.market!=="ppKickerFantasyHundredths"||r.position!=="K"||r.participationBasis!=="recorded_kick_attempt"||s.fg_att+s.pat_att<=0||![...buckets,"fg_missed","fg_blocked","pat_missed","pat_blocked"].every(k=>count(s[k]))||s.fg_blocked||s.pat_blocked||sum(s,buckets)!==s.fg_made||s.fg_made+s.fg_missed!==s.fg_att||s.pat_made+s.pat_missed!==s.pat_att)return null;
 return 100*(3*sum(s,buckets.slice(0,3))+4*s[buckets[3]]+5*sum(s,buckets.slice(4))+s.pat_made-s.fg_missed-s.pat_missed);
}
function load(root,at,{compact=false}={}){if(compact)return withoutRepeats(out=>read(root,at,out));const out=[];read(root,at,out);return out;}
function read(root,at,out){for(const post of [false,true])readPart(root,at,out,post);}
function readPart(root,at,out,post){
 const dir=path.join(root,"research/independent-nfl-fantasy-v1",post?"postseason":""),native=nativeSource(post);
 if(!fs.existsSync(dir))return;
 for(const f of fs.readdirSync(dir)){if(!f.endsWith(".json")||!hash(f.slice(0,-5)))continue;const b=fs.readFileSync(path.join(dir,f));if(sha(b)!==f.slice(0,-5))throw Error("fantasy_component_digest");
  const d=JSON.parse(b);if(d.kind!=="independent_nfl_fantasy_components_v1"||d.sourceUrl!=="https://github.com/nflverse/nflverse-data"||d.licenseUrl!=="https://creativecommons.org/licenses/by/4.0/"||d.ruleSource!=="https://www.prizepicks.com/playbook-article/how-to-play-prizepicks-nfl-fantasy-scoring-system"||!hash(d.sourceDigest)||!hash(d.nativeDigest)||(d.postseason===true)!==post||!(dt(d.observedAt)<=dt(at)))continue;
  const raw=fs.readFileSync(path.join(root,native.dir,d.nativeDigest+".json"));if(sha(raw)!==d.nativeDigest)throw Error("fantasy_native_digest");const n=JSON.parse(raw);
  if(!native.accepts(n,d.season)||!(dt(n.observedAt)<=dt(d.observedAt)))continue;
  const games=new Map(n.games.filter(g=>g.completedScoreObserved===true).map(g=>[g.gameId,g])),players=new Map(),seen=new Set();
  for(const p of n.playerRows){const k=JSON.stringify([p.gameId,p.playerId]);players.set(k,players.has(k)?null:p);}
  for(const r of d.rows??[]){const k=JSON.stringify([r.gameId,r.playerId]),g=games.get(r.gameId),p=players.get(k);if(seen.has(k))throw Error("fantasy_duplicate");seen.add(k);
   if(!g||!p||g.startAt!==r.startAt||p.gameStartAt!==r.startAt||p.team!==r.team||p.opponent!==r.opponent||p.week!==g.week||!(dt(g.startAt)<dt(d.observedAt))||!Number.isSafeInteger(r.value)||score(r,p.stats)!==r.value)continue;
   out.push({sport:"NFL",market:r.market,playerId:r.playerId,eventId:r.gameId,startAt:r.startAt,availableAt:d.observedAt,value:r.value,officialFinal:true,season:d.season,team:r.team,opponent:r.opponent,workload:null,formulaRevision:"pp_published_offense_kicker_research_v1",participationBasis:r.participationBasis});
  }
  out.endDocument?.(d);
 }
}
module.exports={score,load};
