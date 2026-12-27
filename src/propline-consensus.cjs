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
const pair=(event,side,name)=>Array.isArray(event.teams)&&event.teams.filter(t=>t?.homeAway===side&&Array.isArray(t.aliases)&&t.aliases.some(a=>norm(a)===norm(name))).length===1;
const validTeams=e=>Array.isArray(e.teams)&&e.teams.length===2&&e.teams.every(t=>t&&Array.isArray(t.aliases));
// Exact league-wide NBA aliases only. The repository registry already
// verifies provider abbreviations. Official franchise nicknames are unique
// (NBA.com/stats/teams); no city prefixes, fuzzy names or player-derived teams.
const NBA_TEAMS=require("../config/team-identity-registry.json").sports.NBA;
const NBA_NICKNAMES=Object.freeze({
 hawks:"ATL",celtics:"BOS",nets:"BKN",hornets:"CHA",bulls:"CHI",cavaliers:"CLE",
 mavericks:"DAL",nuggets:"DEN",pistons:"DET",warriors:"GSW",rockets:"HOU",pacers:"IND",
 clippers:"LAC",lakers:"LAL",grizzlies:"MEM",heat:"MIA",bucks:"MIL",timberwolves:"MIN",
 pelicans:"NOP",knicks:"NYK",thunder:"OKC",magic:"ORL","76ers":"PHI",suns:"PHX",
 "trail blazers":"POR",kings:"SAC",spurs:"SAS",raptors:"TOR",jazz:"UTA",wizards:"WAS"
});
function nbaTeamCode(label){
 const n=norm(label)?.toUpperCase();
 return NBA_TEAMS.canonical.includes(n)?n:Object.hasOwn(NBA_TEAMS.aliases,n)?NBA_TEAMS.aliases[n]:null;
}
function nbaTeamAlias(label,event){
 const code=nbaTeamCode(label),nickname=Object.hasOwn(NBA_NICKNAMES,label)?NBA_NICKNAMES[label]:null;
 const canonical=code??nickname;
 if(!canonical)return null;
 const codes=event.teams.map(t=>nbaTeamCode(t.code));
 // Both independently evidenced event participants must have distinct
 // actual league codes. A known alias for the other team still fails the
 // exact native player-id/name/roster check below.
 if(codes.some(x=>!x)||new Set(codes).size!==2||codes.filter(x=>x===canonical).length!==1)return null;
 return {team:event.teams[codes.indexOf(canonical)],reason:code?"player_team_nba_registry_alias_matched":"player_team_nba_nickname_matched"};
}
// Same narrow fallback for the NFL: the existing code registry and exact,
// unique official franchise nicknames (https://www.nfl.com/teams/).
// A bare LA is not safe across providers (Rams/Chargers); only an explicit
// independently retained event alias may resolve it through the normal path.
const NFL_TEAMS=require("../config/team-identity-registry.json").sports.NFL;
const NFL_NICKNAMES=Object.freeze({
 cardinals:"ARI",falcons:"ATL",ravens:"BAL",bills:"BUF",panthers:"CAR",bears:"CHI",
 bengals:"CIN",browns:"CLE",cowboys:"DAL",broncos:"DEN",lions:"DET",packers:"GB",
 texans:"HOU",colts:"IND",jaguars:"JAX",chiefs:"KC",chargers:"LAC",rams:"LAR",
 raiders:"LV",dolphins:"MIA",vikings:"MIN",patriots:"NE",saints:"NO",giants:"NYG",
 jets:"NYJ",eagles:"PHI",steelers:"PIT",seahawks:"SEA","49ers":"SF",
 buccaneers:"TB",titans:"TEN",commanders:"WAS"
});
function nflTeamCode(label){
 const n=norm(label)?.toUpperCase();
 return NFL_TEAMS.canonical.includes(n)?n:Object.hasOwn(NFL_TEAMS.aliases,n)?NFL_TEAMS.aliases[n]:null;
}
function nflTeamAlias(label,event){
 const code=label==="la"?null:nflTeamCode(label),nickname=Object.hasOwn(NFL_NICKNAMES,label)?NFL_NICKNAMES[label]:null;
 const canonical=code??nickname;
 if(!canonical)return null;
 const codes=event.teams.map(t=>nflTeamCode(t.code));
 if(codes.some(x=>!x)||new Set(codes).size!==2||codes.filter(x=>x===canonical).length!==1)return null;
 return {team:event.teams[codes.indexOf(canonical)],reason:code?"player_team_nfl_registry_alias_matched":"player_team_nfl_nickname_matched"};
}

// Fixed counts-only bins, provider clock minus independently retained clock.
// No raw clocks, IDs, names or near-clock admission. Require one proven pair.
function clockOffset(g,pairs,at,proof,count){
 if(pairs.length!==1){count("event_clock_offset_ambiguous");return;}
 const e=pairs[0],delta=dt(g.commence_time)-dt(e.startAt);
 if(!Array.isArray(e.roster)||!proof(e)||!(dt(e.observedAt)<=dt(at))||!Number.isFinite(delta)||delta===0){
  count("event_clock_offset_unverified");return;
 }
 const m=Math.abs(delta)/60000,bin=m===10?"10m":m<=1?"le1m":m<=5?"le5m":m<=15?"le15m":m<=60?"le60m":"gt60m";
 count("event_clock_offset_provider_"+(delta<0?"earlier_":"later_")+bin);
}
// PropLine documents that the lineup event_id is the same identifier used
// by /odds (https://prop-line.com/docs#starting-lineups). A verified lineup
// also carries the official NBA source_game_id. This is an exact ID bridge,
// never a nearest-clock join. Limit to the observed NBA +10m discrepancy;
// all cutoffs, including the six-hour horizon, use the independent start.
const nbaNativeId=x=>{const s=typeof x==="string"||Number.isSafeInteger(x)?String(x):"";return /^(?:00)?[26]\d{7}$/.test(s)?s.replace(/^0+/,""):null;};
const providerId=x=>{const s=typeof x==="string"||Number.isSafeInteger(x)?String(x):"";return /^[1-9]\d{0,15}$/.test(s)&&Number.isSafeInteger(Number(s))?s:null;};
const sameProofs=(a,b)=>Array.isArray(a)&&Array.isArray(b)&&a.length>=2&&b.length>=2&&a.every(hash)&&b.every(hash)&&new Set(a).size>=2&&new Set(b).size>=2&&JSON.stringify([...new Set(a)].sort())===JSON.stringify([...new Set(b)].sort());
function nbaClockBridge(g,x,evidence,at){
 const p=evidence?.packet,r=evidence?.receipt,raw=evidence?.raw,official=nbaNativeId(x.eventId),id=providerId(g?.id);
 const start=dt(x.startAt),cut=dt(at),listed=dt(g?.commence_time);
 if(!official||!id||typeof g.id!=="string"||g.sport_key!==S.sportKeys.NBA||g.live!==false||g.is_outright===true||
    !(cut+900000<start&&start<=cut+6*H&&listed-start===600000)||!hash(r?.digest)||!hash(p?.sourceDigest)||
    !(dt(p.observedAt)<=dt(r.retainedAt)&&dt(r.retainedAt)<=cut&&cut-dt(r.retainedAt)<=15*60000&&cut-dt(p.observedAt)<=15*60000)||
    raw?.sport!==S.sportKeys.NBA||!Array.isArray(raw.games)||!Array.isArray(p.rows))return null;
 const provider=raw.games.filter(v=>providerId(v?.event_id)===id),native=raw.games.filter(v=>nbaNativeId(v?.source_game_id)===official);
 if(provider.length!==1||native.length!==1||provider[0]!==native[0])return null;
 const l=provider[0],ts=l.teams;
 if(l.game_date!==new Intl.DateTimeFormat("en-CA",{timeZone:"America/New_York",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date(start))||
    !Array.isArray(ts)||ts.length!==2||ts.filter(t=>t?.home===true).length!==1||ts.filter(t=>t?.home===false).length!==1)return null;
 const home=ts.find(t=>t.home===true),away=ts.find(t=>t.home===false);
 const hc=S.team("NBA",home.team_abbr),ac=S.team("NBA",away.team_abbr);
 if(!hc||!ac||hc===ac||!norm(home.team)||!norm(away.team)||norm(home.team)!==norm(g.home_team)||norm(away.team)!==norm(g.away_team))return null;
 if(x.team!=null&&![hc,ac].includes(S.team("NBA",x.team)))return null;
 if(x.teams&&(!Array.isArray(x.teams)||x.teams.length!==2||x.teams.some(t=>!t||!["home","away"].includes(t.homeAway)||S.team("NBA",t.code)!==(t.homeAway==="home"?hc:ac))))return null;
 const rows=p.rows.filter(q=>nbaNativeId(q?.eventId)===official||nbaNativeId(q?.sourceGameId)===official);
 if(!rows.length||rows.some(q=>q.sport!=="NBA"||String(q.eventId)!==String(x.eventId)||nbaNativeId(q.sourceGameId)!==official||
   dt(q.startAt)!==start||q.observedAt!==p.observedAt||!(dt(q.reportedAt)<=dt(p.observedAt))||
   ![hc,ac].includes(S.team("NBA",q.team))||!sameProofs(q.identityDigests,x.identityDigests)))return null;
 return {kind:"nba_exact_lineup_event_id_clock_bridge_v1",providerStartAt:g.commence_time,lineupDigest:r.digest,lineupSourceDigest:p.sourceDigest,lineupRetainedAt:r.retainedAt};
}
function exact(g,sport,events,nfl,at,count=()=>{},lineup=null){
 const contract=g?.sport_key!==S.sportKeys[sport]?"sport":
  g.live!==false?"live_unverified":g.is_outright===true?"outright":typeof g.id!=="string"?"provider_id_type":
  !norm(g.home_team)||!norm(g.away_team)||norm(g.home_team)===norm(g.away_team)?"team_labels":null;
 if(contract){count("event_contract");count("event_contract_"+contract);return null;}
 if(!(dt(at)+900000<dt(g.commence_time)&&dt(g.commence_time)<=dt(at)+6*H)){
  count("event_outside_pregame_horizon");if(!Number.isFinite(dt(g.commence_time)))count("event_clock_invalid");return null;
 }
 const proof=e=>Array.isArray(e.identityProofs)&&e.identityProofs.length>=2&&e.identityProofs.every(hash)&&new Set(e.identityProofs).size>=2;
 const m=events.filter(e=>e.sport===sport&&String(e.eventId)&&validTeams(e)&&Array.isArray(e.roster)&&proof(e)&&dt(e.observedAt)<=dt(at)&&dt(e.startAt)===dt(g.commence_time)&&pair(e,"home",g.home_team)&&pair(e,"away",g.away_team));
 if(!m.length&&sport==="NBA"&&lineup){
  const pairs=events.filter(e=>e.sport===sport&&String(e.eventId)&&validTeams(e)&&Array.isArray(e.roster)&&proof(e)&&dt(e.observedAt)<=dt(at)&&pair(e,"home",g.home_team)&&pair(e,"away",g.away_team));
  if(pairs.length===1){
   const event=pairs[0],bridge=nbaClockBridge(g,{eventId:event.eventId,startAt:event.startAt,teams:event.teams,identityDigests:event.identityProofs},lineup,at);
   if(bridge){count("event_nba_lineup_id_clock_bridge");return {event,bridge};}
  }
 }
 if(m.length!==1){
  count(m.length?"event_identity_ambiguous":"event_identity_or_clock_unmatched");
  // Counts only, after the unchanged acceptance predicate rejects. Separate
  // a schedule/alias gap from missing independent proof; never substitute
  // a near clock, unmatched team, or incomplete roster.
  if(!m.length){
   const sportEvents=events.filter(e=>e.sport===sport);
   const clock=e=>dt(e.startAt)===dt(g.commence_time);
   const teams=e=>validTeams(e)&&pair(e,"home",g.home_team)&&pair(e,"away",g.away_team);
   const pairs=sportEvents.filter(teams),both=pairs.filter(clock),rosters=both.filter(e=>Array.isArray(e.roster)),proofs=rosters.filter(proof);
   const detail=!sportEvents.length?"no_sport_receipts":!pairs.length?(sportEvents.some(clock)?"clock_team_pair_mismatch":"no_exact_team_pair_or_clock"):
    !both.length?"team_pair_clock_mismatch":!rosters.length?"roster_unverified":!proofs.length?"proofs_unverified":
    !proofs.some(e=>dt(e.observedAt)<=dt(at))?"receipt_clock_unverified":"contract_unverified";
   count("event_identity_"+detail);
   if(detail==="team_pair_clock_mismatch")clockOffset(g,pairs,at,proof,count);
  }
  return null;
 }const event=m[0];if(sport!=="NFL")return {event};
 const cross=nfl.flatMap(x=>hash(x.digest)&&dt(x.doc?.observedAt)<=dt(at)?(x.doc.games??[]).filter(z=>String(z.gameId)===String(event.eventId)&&dt(z.startAt)===dt(event.startAt)&&z.completedScoreObserved===false&&event.teams.every(t=>S.team(sport,t.code)===S.team(sport,t.homeAway==="home"?z.home:z.away))).map(z=>({event,nflGame:z,nfl:x})):[]);
 if(cross.length!==1){count(cross.length?"nfl_crosswalk_ambiguous":"nfl_crosswalk_missing");return null;}return cross[0];
}
const dimensions=x=>[String(x.eventId),String(x.playerId),x.team,x.market,x.line],k=x=>JSON.stringify(dimensions(x));
function normalize(doc,sport,events,nfl,at,{lineup=null}={}){
 if(!Array.isArray(doc)||doc.length>300)throw Error("propline_odds_schema");
 const rows=[],matches=new Map(),diagnostics={},byMarket={};
 const count=(reason,market=null)=>{diagnostics[reason]=(diagnostics[reason]??0)+1;
  if(market){const a=byMarket[market]??={};a[reason]=(a[reason]??0)+1;}};
 for(const g of doc){const bind=exact(g,sport,events,nfl,at,count,lineup);if(!bind)continue;const id=String(bind.event.eventId);if(bind.bridge&&doc.filter(v=>v?.id===g.id).length!==1){count("event_nba_lineup_id_duplicate_odds_event");continue;}if(matches.has(id)){count("duplicate_event");matches.set(id,null);}else matches.set(id,{g,bind});}
 for(const item of matches.values()){
  if(!item)continue;const {g,bind}=item,e=bind.event;if(!Array.isArray(g.bookmakers)||g.bookmakers.length>100){count("book_array_unverified");continue;}
  const bookGroups=new Map(),invalid=new Set();
  for(const b of g.bookmakers){
   if(!BOOKS.includes(b.key)||g.bookmakers.filter(x=>x.key===b.key).length!==1||!Array.isArray(b.markets)){count("book_identity_or_schema");continue;}
   for(const m of b.markets){
    const market=Object.hasOwn(MARKET[sport],m.key)?MARKET[sport][m.key]:null;if(!market){count("unsupported_market");continue;}
    if(m.period!=null){count("period_not_full_game",market);continue;}
    if(m.suspended_at!=null){count("suspended_market",market);continue;}
    if(!["main","alternate"].includes(m.line_type)){count("line_type_unverified",market);count(m.line_type==="milestone"?"line_type_milestone":m.line_type==null?"line_type_missing":"line_type_other",market);continue;}
    if(!validTime(m.last_update,at)){count("market_clock_stale_or_invalid",market);continue;}
    if(!Array.isArray(m.outcomes)){count("outcome_array_unverified",market);continue;}
    for(const q of m.outcomes){
     if(!["Over","Under"].includes(q.name)||!half(q.point)||q.line_type==="milestone"){count("side_or_half_point_unverified",market);continue;}
     if(dt(q.last_seen_at)!==dt(m.last_update)){count("outcome_clock_mismatch",market);continue;}
     if(!decimal(q.price)||!norm(q.description)){count("price_or_player_label_unverified",market);continue;}
     // The outcome can use a code or a retained exact alias instead of the
     // event's full team label. Resolve only within the independently bound
     // event; do not infer a missing team from a player or fuzzy-match labels.
     const label=norm(q.player_team),teamMatches=label?e.teams.filter(t=>[t.code,...(t.aliases??[])].some(x=>norm(x)===label)):[];
     // An explicit ambiguous event alias remains a hard hold. Only an
     // otherwise unmatched explicit label may use an exact league alias.
     // Exact player identity (including NFL weekly ESPN/GSIS proof) is
     // still required; missing and ambiguous labels remain held.
     const alternate=label&&teamMatches.length===0?(sport==="NBA"?nbaTeamAlias(label,e):sport==="NFL"?nflTeamAlias(label,e):null):null;
     if(teamMatches.length!==1&&!alternate){count("player_team_unmatched",market);count(!label?"player_team_missing":teamMatches.length?"player_team_alias_ambiguous":"player_team_label_unrecognized",market);continue;}
     const tm=(alternate?.team??teamMatches[0]).code,player=S.exactPlayer(sport,{player_id:q.player_id,player_name:q.description},S.team(sport,tm),bind,reason=>count(reason,market));
     if(!player){count("exact_player_identity_unmatched",market);continue;}
     if(alternate)count(alternate.reason,market);
     if(q.player_team!==g.home_team&&q.player_team!==g.away_team)count("player_team_exact_alias_matched",market);
     const row={sport,eventId:String(e.eventId),startAt:e.startAt,team:tm,playerId:String(player.playerId),market,line:q.point,book:b.key,sourceUpdatedAt:m.last_update,providerEventId:g.id,identityDigests:e.identityProofs,...(bind.bridge?{providerClockBridge:bind.bridge}:{}),...(bind.nfl?{nflIdentityDigest:bind.nfl.digest}:{})};
     const key=JSON.stringify([k(row),b.key]),v=bookGroups.get(key)??{row,Over:null,Under:null};
     if(v[q.name]!==null||v.row.sourceUpdatedAt!==m.last_update){count("conflicting_quote",market);invalid.add(key);continue;}
     v[q.name]=decimal(q.price);bookGroups.set(key,v);
    }
   }
  }
  for(const [key,v] of bookGroups){
   if(invalid.has(key)){count("conflicted_pair",v.row.market);continue;}
   if(!v.Over||!v.Under){count("missing_two_sided_pair",v.row.market);continue;}
   const h=1/v.Over,l=1/v.Under;if(h+l>=.95&&h+l<=1.30){rows.push({...v.row,higherDecimal:v.Over,lowerDecimal:v.Under});count("verified_quote_pair",v.row.market);}
   else count("overround_unverified",v.row.market);
  }
 }
 return {rows,matched:[...matches.values()].filter(Boolean).length,sourceGames:doc.length,sourcePlayers:null,diagnostics:{counts:diagnostics,byMarket}};
}
const eligibleOffer=(o,at)=>half(o.line)&&dt(at)<dt(o.startAt)-900000&&(o.period==null||["full","full_game","game"].includes(o.period));
function finishOffer(rows,o,at,count=()=>{}){
 const xs=rows.filter(x=>dt(x.startAt)===dt(o.startAt)&&validTime(x.sourceUpdatedAt,at)&&dt(x.sourceUpdatedAt)<=dt(x.retainedAt)&&dt(x.retainedAt)<=dt(at)&&hash(x.digest)&&BOOKS.includes(x.book)&&[x.higherDecimal,x.lowerDecimal].every(v=>Number.isFinite(v)&&v>1));
 if(!xs.length){count("clock_or_receipt_unverified");return null;}
 if(new Set(xs.map(x=>x.book)).size!==xs.length){count("duplicate_book");return null;}
 if(xs.length<2){count("insufficient_distinct_books");return null;}
 const fair=xs.map(q=>(1/q.higherDecimal)/(1/q.higherDecimal+1/q.lowerDecimal)).sort((a,b)=>a-b);
 const mid=Math.floor(fair.length/2),prob=fair.length%2?fair[mid]:(fair[mid-1]+fair[mid])/2;
 count("matched");
 return {kind:"exact_line_two_sided_sportsbook_benchmark_v1",observedAt:at,bookCount:xs.length,probabilityHigher:prob,quotes:xs.map(q=>({book:q.book,higherDecimal:q.higherDecimal,lowerDecimal:q.lowerDecimal,observedAt:q.sourceUpdatedAt,digest:q.digest})),fit:null,method:"median_of_book_no_vig_binary_probabilities",approved:false,calibrated:false};
}
function forOffer(rows,o,at){
 if(!eligibleOffer(o,at))return null;
 return finishOffer(rows.filter(x=>x.sport===o.sport&&k(x)===k(o)),o,at);
}
// Build once per verified receipt, not once per offer. Exact tuple equality,
// input order, per-offer clocks, unique books and no-vig calculation unchanged.
function prepareOfferLookup(rows){
 const sports=new Map(),levels=[1,3,4];
 for(const x of rows){
  let v=sports.get(x.sport);if(!v){v={prefixes:levels.map(()=>new Set()),exact:new Map()};sports.set(x.sport,v);}
  const a=dimensions(x),key=JSON.stringify(a),group=v.exact.get(key)??[];
  group.push(x);v.exact.set(key,group);
  levels.forEach((n,i)=>v.prefixes[i].add(JSON.stringify(a.slice(0,n))));
 }
 return (o,at,count=()=>{})=>{
  if(!eligibleOffer(o,at)){count("offer_contract");return null;}
  const v=sports.get(o.sport);if(!v){count("source_no_sport_rows");return null;}
  const key=k(o),xs=v.exact.get(key);
  if(xs)return finishOffer(xs,o,at,count);
  const a=dimensions(o),reasons=["event_unmatched","player_team_unmatched","market_unmatched"];
  for(let i=0;i<levels.length;i++)if(!v.prefixes[i].has(JSON.stringify(a.slice(0,levels[i])))){count(reasons[i]);return null;}
  count("line_unmatched");return null;
 };
}
module.exports={normalize,endpoint,forOffer,prepareOfferLookup,BOOKS,MARKET,decimal,nbaClockBridge};


