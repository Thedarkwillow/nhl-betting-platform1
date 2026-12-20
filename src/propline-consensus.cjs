"use strict";
// Internal benchmark from real comparable sportsbook O/U prices. Not a
// pick'em payout forecast. Never infer side availability or model calibration.
const S=require("./propline-lineup-source.cjs"),dt=Date.parse,H=3600000;
const hash=x=>/^[a-f0-9]{64}$/.test(x??"");
const norm=x=>typeof x==="string"?x.normalize("NFC").trim().replace(/\s+/g," ").toLowerCase():null;
const BOOKS=["draftkings","fanduel","betmgm","caesars","fanatics","betrivers","hardrock"];
const MARKET={
 NBA:{player_points:"points",player_rebounds:"rebounds",player_assists:"assists",player_threes:"threePointersMade",player_steals:"steals",player_blocks:"blocks",player_turnovers:"turnovers",player_points_rebounds_assists:"pra",player_points_rebounds:"pr",player_points_assists:"pa",player_rebounds_assists:"ra"},
 NHL:{player_goals:"goals",player_assists:"assists",player_points:"points",player_shots_on_goal:"sog",player_blocked_shots:"blockedShots",player_hits:"hits",goalie_saves:"saves",player_power_play_points:"powerPlayPoints"},
 NFL:{player_pass_yds:"passing_yards",player_pass_attempts:"passing_attempts",player_pass_completions:"passing_completions",player_rush_yds:"rushing_yards",player_rush_attempts:"rushing_attempts",player_reception_yds:"receiving_yards",player_receptions:"receptions",player_field_goals_made:"fg_made",player_extra_points_made:"pat_made",player_kicking_points:"kicking_points"}
};
function endpoint(sport){const u=new URL("https://api.prop-line.com/v1/sports/"+S.sportKeys[sport]+"/odds");
 u.searchParams.set("markets",Object.keys(MARKET[sport]).join(","));u.searchParams.set("bookmakers",BOOKS.join(","));u.searchParams.set("max_age","1800");return u.toString();
}
const decimal=p=>Number.isSafeInteger(p)&&Math.abs(p)>=100&&Math.abs(p)<=100000?(p>0?1+p/100:1+100/(-p)):null;
const half=x=>Number.isFinite(x)&&Number.isSafeInteger(x*2)&&!Number.isInteger(x);
const validTime=(x,at)=>(dt(x)<=dt(at)&&dt(at)-dt(x)<=30*60000);
const pair=(event,side,name)=>event.teams.filter(t=>t.homeAway===side&&t.aliases?.some(a=>norm(a)===norm(name))).length===1;
function exact(g,sport,events,nfl,at){
 if(g?.sport_key!==S.sportKeys[sport]||g.live!==false||g.is_outright===true||typeof g.id!=="string"||!norm(g.home_team)||!norm(g.away_team)||norm(g.home_team)===norm(g.away_team)||!(dt(at)+900000<dt(g.commence_time)&&dt(g.commence_time)<=dt(at)+6*H))return null;
 const m=events.filter(e=>e.sport===sport&&String(e.eventId)&&e.teams?.length===2&&Array.isArray(e.roster)&&e.identityProofs?.length>=2&&e.identityProofs.every(hash)&&new Set(e.identityProofs).size>=2&&dt(e.observedAt)<=dt(at)&&dt(e.startAt)===dt(g.commence_time)&&pair(e,"home",g.home_team)&&pair(e,"away",g.away_team));
 if(m.length!==1)return null;const event=m[0];if(sport!=="NFL")return {event};
 const cross=nfl.flatMap(x=>hash(x.digest)&&dt(x.doc?.observedAt)<=dt(at)?(x.doc.games??[]).filter(z=>String(z.gameId)===String(event.eventId)&&dt(z.startAt)===dt(event.startAt)&&z.completedScoreObserved===false&&event.teams.every(t=>S.team(sport,t.code)===S.team(sport,t.homeAway==="home"?z.home:z.away))).map(z=>({event,nflGame:z,nfl:x})):[]);
 return cross.length===1?cross[0]:null;
}
const k=(x)=>JSON.stringify([String(x.eventId),String(x.playerId),x.team,x.market,x.line]);
function normalize(doc,sport,events,nfl,at){
 if(!Array.isArray(doc)||doc.length>300)throw Error("propline_odds_schema");
 const rows=[],matches=new Map();
 for(const g of doc){const bind=exact(g,sport,events,nfl,at);if(!bind)continue;const id=String(bind.event.eventId);if(matches.has(id))matches.set(id,null);else matches.set(id,{g,bind});}
 for(const item of matches.values()){
  if(!item)continue;const {g,bind}=item,e=bind.event;if(!Array.isArray(g.bookmakers)||g.bookmakers.length>100)continue;
  const bookGroups=new Map(),invalid=new Set();
  for(const b of g.bookmakers){
   if(!BOOKS.includes(b.key)||g.bookmakers.filter(x=>x.key===b.key).length!==1||!Array.isArray(b.markets))continue;
   for(const m of b.markets){
    const market=MARKET[sport][m.key];if(!market||m.period!=null||m.suspended_at!=null||!["main","alternate"].includes(m.line_type)||!validTime(m.last_update,at)||!Array.isArray(m.outcomes))continue;
    for(const q of m.outcomes){
     if(!["Over","Under"].includes(q.name)||!half(q.point)||q.line_type==="milestone"||dt(q.last_seen_at)!==dt(m.last_update)||!decimal(q.price)||!norm(q.description))continue;
     const side=q.player_team===g.home_team?"home":q.player_team===g.away_team?"away":null;if(!side)continue;
     const tm=e.teams.find(t=>t.homeAway===side).code,player=S.exactPlayer(sport,{player_id:q.player_id,player_name:q.description},S.team(sport,tm),bind);
     if(!player)continue;
     const row={sport,eventId:String(e.eventId),startAt:e.startAt,team:tm,playerId:String(player.playerId),market,line:q.point,book:b.key,sourceUpdatedAt:m.last_update,providerEventId:g.id,identityDigests:e.identityProofs,...(bind.nfl?{nflIdentityDigest:bind.nfl.digest}:{})};
     const key=JSON.stringify([k(row),b.key]),v=bookGroups.get(key)??{row,Over:null,Under:null};
     if(v[q.name]!==null||v.row.sourceUpdatedAt!==m.last_update){invalid.add(key);continue;}
     v[q.name]=decimal(q.price);bookGroups.set(key,v);
    }
   }
  }
  for(const [key,v] of bookGroups)if(!invalid.has(key)&&v.Over&&v.Under){const h=1/v.Over,l=1/v.Under;if(h+l>=.95&&h+l<=1.30)rows.push({...v.row,higherDecimal:v.Over,lowerDecimal:v.Under});}
 }
 return {rows,matched:[...matches.values()].filter(Boolean).length,sourceGames:doc.length,sourcePlayers:null};
}
function forOffer(rows,o,at){
 if(!half(o.line)||!(dt(at)<dt(o.startAt)-900000)||!(o.period==null||["full","full_game","game"].includes(o.period)))return null;
 const xs=rows.filter(x=>x.sport===o.sport&&k(x)===k(o)&&dt(x.startAt)===dt(o.startAt)&&validTime(x.sourceUpdatedAt,at)&&dt(x.sourceUpdatedAt)<=dt(x.retainedAt)&&dt(x.retainedAt)<=dt(at)&&hash(x.digest)&&BOOKS.includes(x.book)&&[x.higherDecimal,x.lowerDecimal].every(v=>Number.isFinite(v)&&v>1));
 if(xs.length<2||new Set(xs.map(x=>x.book)).size!==xs.length)return null;
 const fair=xs.map(q=>(1/q.higherDecimal)/(1/q.higherDecimal+1/q.lowerDecimal)).sort((a,b)=>a-b);
 const mid=Math.floor(fair.length/2),prob=fair.length%2?fair[mid]:(fair[mid-1]+fair[mid])/2;
 return {kind:"exact_line_two_sided_sportsbook_benchmark_v1",observedAt:at,bookCount:xs.length,probabilityHigher:prob,quotes:xs.map(q=>({book:q.book,higherDecimal:q.higherDecimal,lowerDecimal:q.lowerDecimal,observedAt:q.sourceUpdatedAt,digest:q.digest})),fit:null,method:"median_of_book_no_vig_binary_probabilities",approved:false,calibrated:false};
}
module.exports={normalize,endpoint,forOffer,BOOKS,MARKET,decimal};
