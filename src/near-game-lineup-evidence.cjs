"use strict";
// Confirmed pregame lineups (retained PropLine rows, already admitted by role-propline-archive-reader, with free feeds
// for the teams PropLine does not confirm, see scripts/collect-free-lineups.cjs) merged with the
// held availability decision of one offer. Exact sport, game, start clock, team and player ID only. Rules:
//  - a confirmed inactive or scratch, or a reported "out", adds an absence; it never removes one;
//  - an existing out or doubtful status is never overturned by a lineup listing;
//  - a reported "out" that the same source also lists as dressed or starting is a conflict and changes nothing;
//  - a questionable teammate confirmed as dressed or starting is no longer treated as questionable;
//  - expected or projected lineups are not used. A listing is a pregame report, not proof of participation.
const {team}=require("./propline-lineup-source.cjs"),dt=Date.parse;
const RULED_OUT=/^(out|inactive|doubtful|news_ruled_out)$/i;
const STARTER=new Set(["nba_published_starter","announced_starter","announced_qb"]),DRESSED=new Set([...STARTER,"available","nba_not_listed_starter","confirmed_goalie"]);
const teamKey=(sport,eventId,startAt,code)=>JSON.stringify([sport,String(eventId),dt(startAt),team(sport,code)]);
function index(rows,at){
 const teams=new Map();
 for(const x of rows??[]){
  if(!x?.playerId||!x.eventId||!x.team||!Number.isFinite(dt(x.startAt))||!(dt(x.retainedAt)<=dt(at)))continue;
  const k=teamKey(x.sport,x.eventId,x.startAt,x.team),t=teams.get(k)??{lineup:false,retainedAt:null,digests:new Set(),players:new Map()};teams.set(k,t);
  const id=String(x.playerId),p=t.players.get(id)??{};t.players.set(id,p);t.digests.add(x.digest);
  if(x.reportScope){if(x.kind==="out")p.reportedOut=true;continue;}
  if(x.providerStatus!=="confirmed")continue;
  // A confirmed goalie alone, or scratches filed before the full list, is not a confirmed team lineup.
  if(x.kind!=="confirmed_goalie"&&!x.partial)t.lineup=true;if(!t.retainedAt||dt(x.retainedAt)>dt(t.retainedAt))t.retainedAt=x.retainedAt;
  if(x.kind==="out")p.scratched=true;
  if(DRESSED.has(x.kind))p.dressed=true;
  if(STARTER.has(x.kind))p.starter=true;
  if(x.kind==="nba_not_listed_starter")p.bench=true;
  if(x.kind==="confirmed_goalie")p.goalie=true;
 }
 return teams;
}
const ruledOut=p=>!!p&&!p.dressed&&!!(p.scratched||p.reportedOut);
// regular(team, playerId): whether an added absence is of a player who recently played. A routine scratch who was
// not playing anyway says nothing new, and would only empty the with/without comparison of the regulars.
function merge(g,decision,teams,{regular=()=>true}={}){
 const own=teams.get(teamKey(g.sport,g.eventId,g.startAt,g.team))??null,opp=teams.get(teamKey(g.sport,g.eventId,g.startAt,g.opponent))??null;
 if(!own&&!opp)return {decision,lineup:null};
 const self=own?.players.get(String(g.playerId))??null,ids=decision?.availabilityIds??{},added={teammates:0,opponents:0,resolved:0};
 const absences=(side,code,existing,skip,count)=>{
  const out=new Set((existing??[]).map(String));
  for(const [id,p] of side?.players??[])if(id!==skip&&ruledOut(p)&&!out.has(id)&&regular(code,id)){out.add(id);added[count]++;}
  return [...out];
 };
 const teammatesOut=absences(own,g.team,ids.teammatesOut,String(g.playerId),"teammates"),opponentOut=absences(opp,g.opponent,ids.opponentOut,null,"opponents");
 const teammatesQuestionable=(ids.teammatesQuestionable??[]).filter(x=>{
  const p=own?.players.get(String(x.id));if(p?.dressed&&!p.reportedOut&&!p.scratched){added.resolved++;return false;}
  return !teammatesOut.includes(String(x.id));
 });
 const goalieOf=side=>{const a=[...side?.players??[]].filter(([,p])=>p.goalie);return a.length===1?a[0][0]:null;};
 const ownGoalie=g.sport==="NHL"?goalieOf(own):null,opponentGoalie=g.sport==="NHL"?goalieOf(opp):null;
 const otherGoalieStarts=g.sport==="NHL"&&g.market==="saves"&&ownGoalie!==null&&ownGoalie!==String(g.playerId);
 const selfOut=ruledOut(self),already=RULED_OUT.test(decision?.injuryStatus??"");
 const role=selfOut?"out":self?.goalie?"starting_goalie":self?.starter?"starter":self?.bench?"bench":self?.dressed?"dressed":null;
 return {
  decision:{...decision,...(selfOut&&!already?{injuryStatus:self.scratched?"inactive":"out"}:{}),availabilityIds:{...ids,teammatesOut,teammatesQuestionable,opponentOut}},
  lineup:{teamConfirmed:!!own?.lineup,opponentConfirmed:!!opp?.lineup,role,ownGoalie,opponentGoalie,otherGoalieStarts,
   newlyRuledOut:(selfOut||otherGoalieStarts)&&!already,addedTeammatesOut:added.teammates,addedOpponentsOut:added.opponents,resolvedQuestionable:added.resolved,
   retainedAt:own?.retainedAt??opp?.retainedAt??null,digests:[...new Set([...(own?.digests??[]),...(opp?.digests??[])])].sort()}};
}
module.exports={index,merge};
