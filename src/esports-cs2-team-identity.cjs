"use strict";
// CS2 team continuity across source team ids (RP-CS2-SOURCE-93). In Kaggle dataset v16 almost every match carries its own team
// ids (10,214 ids for about 626 teams, run 51099257896) while player ids stay the same. This resolver links ids; it never
// reads kills, scores or offers, and the source records are not modified.
//  - A team id already seen always stays with its own team.
//  - A new id joins an earlier team only when the source team label is exactly the same (case, spaces and the word "esport(s)"
//    ignored: the dataset writes some teams both ways, run 51925865252), at least
//    3 of the 5 players in its first match were in that team's most recent earlier lineup, that lineup is at most 90 days
//    old, and exactly one earlier team fits. scripts/cs2_team_identity.py uses the same rule on the full label.
//  - Two sides of one match never join the same team; both then keep their own ids.
// Only matches strictly before the match being resolved are used. The team keeps the first id it was seen with.
const DAY=86400000,MAX_AGE=90*DAY,MIN_SHARED=3,RULE="same_label_ignoring_esports_and_prior_lineup_3_of_5_within_90_days";
const label=s=>{const full=String(s??"").normalize("NFKC").trim().toLowerCase().replace(/\s+/g," ");return full.split(" ").filter(w=>!/^e-?sports?$/.test(w)).join(" ")||full;};
const labelKey=(matchId,teamId)=>matchId+"|"+teamId;
// records: per-map records of collect-kaggle-cs2.cjs; labels: Map labelKey(matchId,teamId) -> source team label.
function resolve(records,labels=new Map()){
 const by=new Map(),alias=new Map(),teams=new Map(),counts={ids:0,linked:0,ambiguous:0,noLabel:0,noContinuity:0,sameTeamBothSides:0};
 for(const r of records){const t=Date.parse(r.startAt),m=by.get(r.matchId);if(!m||t<m.t||t===m.t&&Number(r.gameId)<Number(m.r.gameId))by.set(r.matchId,{t,r});}
 const list=[...by.values()].sort((a,b)=>a.t-b.t||Number(a.r.matchId)-Number(b.r.matchId));
 for(let i=0;i<list.length;){
  let j=i;while(j<list.length&&list[j].t===list[i].t)j++;
  const updates=[];
  for(const {t,r} of list.slice(i,j)){
   const sides=[r.team1Id,r.team2Id].map(id=>{const lineup=new Set(r.players.filter(p=>p.teamId===id).map(p=>p.playerId)),name=label(labels.get(labelKey(r.matchId,id)));
    if(alias.has(id))return {id,lineup,name,team:alias.get(id)};
    if(!name)return {id,lineup,name,team:id,fresh:"noLabel"};
    const fit=[...teams].filter(([,x])=>x.name===name&&x.t<t&&t-x.t<=MAX_AGE&&[...lineup].filter(p=>x.lineup.has(p)).length>=MIN_SHARED).map(([k])=>k);
    return fit.length===1?{id,lineup,name,team:fit[0],fresh:"linked"}:{id,lineup,name,team:id,fresh:fit.length?"ambiguous":"noContinuity"};});
   if(sides[0].team===sides[1].team)for(const s of sides)if(s.fresh==="linked"){s.team=s.id;s.fresh="sameTeamBothSides";}
   for(const s of sides)updates.push({...s,t});
  }
  // Matches that start together never inform each other. An id resolved differently by two of them keeps its own identity.
  const first=new Map();
  for(const s of updates)if(s.fresh){const x=first.get(s.id);if(!x)first.set(s.id,{team:s.team,fresh:s.fresh});else if(x.team!==s.team)first.set(s.id,{team:s.id,fresh:"ambiguous"});}
  for(const [id,x] of first){alias.set(id,x.team);counts.ids++;counts[x.fresh]++;}
  for(const s of updates)teams.set(alias.get(s.id),{t:s.t,lineup:s.lineup,name:s.name});
  i=j;
 }
 const canon=id=>alias.get(String(id))??String(id);
 return {canon,counts:{...counts,teams:new Set(alias.values()).size}};
}
// Copies of the records with every team id replaced by the team's first id.
function apply(records,{canon}){
 return records.map(r=>({...r,team1Id:canon(r.team1Id),team2Id:canon(r.team2Id),players:r.players.map(p=>({...p,teamId:canon(p.teamId),...(p.opponentTeamId===undefined?{}:{opponentTeamId:canon(p.opponentTeamId)})}))}));
}
module.exports={RULE,label,labelKey,resolve,apply};
