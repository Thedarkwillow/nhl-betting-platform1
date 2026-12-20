"use strict";
// Secondary lineup facts only. No PropLine odds/projections. Documented contract:
// https://prop-line.com/docs#starting-lineups ; https://prop-line.com/terms
const sportKeys={NBA:"basketball_nba",NFL:"football_nfl",NHL:"hockey_nhl"};
const dt=Date.parse,hash=x=>/^[a-f0-9]{64}$/.test(x??"");
const eastern=new Intl.DateTimeFormat("en-CA",{timeZone:"America/New_York",year:"numeric",month:"2-digit",day:"2-digit"});
const team=(s,t)=>(s==="NFL"?{LA:"LAR",JAC:"JAX",WSH:"WAS",AZ:"ARI"}:s==="NBA"?{NY:"NYK",GS:"GSW",NO:"NOP",SA:"SAS",UTAH:"UTA",WSH:"WAS",PHO:"PHX",BRK:"BKN"}:s==="NHL"?{TB:"TBL",LA:"LAK",NJ:"NJD",SJ:"SJS"}:{})[t]??t;
const canonName=x=>typeof x==="string"?x.normalize("NFC").trim().replace(/\s+/g," ").toLowerCase():null;
const ids=(s,x)=>s==="NBA"&&/^00[26]\d{7}$/.test(String(x))?String(x).replace(/^0+/,""):String(x);
function exactEvent(g,sport,events,nfl,at){
 if(!g||!g.source_game_id||!/^\d+$/.test(String(g.source_game_id))||!/^\d{4}-\d{2}-\d{2}$/.test(g.game_date??"")||!Array.isArray(g.teams)||g.teams.length!==2||g.teams.filter(t=>t.home===true).length!==1||g.teams.filter(t=>t.home===false).length!==1)return null;
 const pair=side=>team(sport,g.teams.find(t=>t.home===side).team_abbr);
 const matches=events.filter(e=>e.sport===sport&&Array.isArray(e.roster)&&e.teams?.length===2&&e.identityProofs?.length>=2&&e.identityProofs.every(hash)&&new Set(e.identityProofs).size>=2&&dt(e.observedAt)<=dt(at)&&dt(at)<dt(e.startAt)-900000&&eastern.format(new Date(e.startAt))===g.game_date&&["home","away"].every(side=>team(sport,e.teams.find(t=>t.homeAway===side)?.code)===pair(side==="home")));
 const possible=matches.flatMap(e=>{
  if(sport!=="NFL")return ids(sport,e.eventId)===ids(sport,g.source_game_id)?[{event:e,nflGame:null,nfl:null}]:[];
  const found=nfl.flatMap(x=>hash(x.digest)&&dt(x.doc?.observedAt)<=dt(at)?(x.doc.games??[]).filter(z=>String(z.espnEventId)===String(g.source_game_id)&&String(z.gameId)===String(e.eventId)&&dt(z.startAt)===dt(e.startAt)&&z.completedScoreObserved===false&&team(sport,z.home)===pair(true)&&team(sport,z.away)===pair(false)).map(z=>({event:e,nflGame:z,nfl:x})):[]);
  return found.length===1?found:[];
 });
 return possible.length===1?possible[0]:null;
}
function exactPlayer(sport,p,t,match){
 const {event:e,nflGame:game,nfl}=match,source=String(p.player_id??"");
 const base=sport==="NBA"?/^nba:(\d+)$/:sport==="NHL"?/^nhl:(\d+)$/:/^espn(?:\.nfl)?:(\d+)$/;
 const m=source.match(base);if(!m||!canonName(p.player_name))return null;
 let pid=m[1];
 if(sport==="NFL"){
  const rows=(nfl.doc.rosters??[]).filter(r=>String(r.espnId)===pid&&Number(r.week)===Number(game.week)&&team(sport,r.team)===t&&/^00-\d{7}$/.test(r.gsisId??"")&&canonName(r.name)===canonName(p.player_name));
  const ids=new Set(rows.map(r=>r.gsisId));if(ids.size!==1)return null;pid=[...ids][0];
 }
 const rs=e.roster.filter(x=>String(x.playerId)===pid&&team(sport,x.team)===t&&canonName(x.name)===canonName(p.player_name));
 return rs.length===1&&e.roster.filter(x=>String(x.playerId)===pid).length===1?rs[0]:null;
}
function normalize(doc,sport,events,nfl,at){
 if(doc?.sport!==sportKeys[sport]||!Array.isArray(doc.games)||doc.games.length>100)throw Error("propline_schema");
 const rows=[],seen=new Set();let matched=0;
 // Reject duplicated source games rather than choosing arbitrary revisions.
 for(const g of doc.games){
  const match=exactEvent(g,sport,events,nfl,at);if(!match)continue;
  const e=match.event,id=String(e.eventId);
  if(doc.games.filter(x=>String(x?.source_game_id)===String(g.source_game_id)).length!==1||seen.has(id))continue;seen.add(id);matched++;
  for(const t of g.teams){
   const tm=team(sport,t.team_abbr);
   if(!["expected","confirmed"].includes(t.status)||!Array.isArray(t.players)||t.players.length>150||!(dt(t.updated_at)<=dt(at)))continue;
   const entries=t.players.flatMap(p=>{
    if(!["expected","confirmed"].includes(p.status)||typeof p.role!=="string"||!(dt(p.since)<=dt(at)&&dt(p.since)<=dt(t.updated_at)))return [];
    const player=exactPlayer(sport,p,tm,match);if(!player)return [];
    if(t.players.filter(x=>x.player_id===p.player_id).length!==1)return [];
    return [{p,player}];
   });
   const five=entries.filter(x=>x.p.role==="starter"&&x.p.status==="confirmed");
   const completeFive=sport==="NBA"&&t.status==="confirmed"&&five.length===5&&t.players.filter(x=>x.role==="starter").length===5&&new Set(five.map(x=>x.player.playerId)).size===5;
   const goalie=entries.filter(x=>["starting_goalie","starter"].includes(x.p.role)&&x.p.status==="confirmed"&&String(x.player.position).toUpperCase()==="G");
   for(const {p,player} of entries){
    const confirmed=t.status==="confirmed"&&p.status==="confirmed",pos=String(player.position??"").toUpperCase();
    let kind=null,role=null;
    // Provider documents explicit confirmed NBA/NFL starters and bench,
    // and NHL dressed active roster and starter goalie. This verifies a
    // pregame roster report, not minutes played or injury clearance.
    const rosterAvailable=confirmed&&(sport==="NHL"?["active","starting_goalie","starter"].includes(p.role):["starter","bench","active"].includes(p.role));
    if(confirmed&&["inactive","scratch","scratched","out"].includes(p.role))kind="out";
    if(confirmed&&sport==="NBA"&&completeFive&&p.role==="starter"){kind="nba_published_starter";role="starter";}
    if(confirmed&&sport==="NBA"&&completeFive&&p.role==="bench"){kind="nba_not_listed_starter";role="nonstarter";}
    if(confirmed&&sport==="NFL"&&p.role==="starter"&&pos&&((pos==="QB")===(String(p.position??"").toUpperCase()==="QB"))){kind=pos==="QB"?"announced_qb":"announced_starter";}
    if(confirmed&&sport==="NHL"&&goalie.length===1&&goalie[0].player===player){kind="confirmed_goalie";}
    if(!kind&&rosterAvailable)kind="available";
    rows.push({sport,eventId:id,startAt:e.startAt,team:tm,playerId:String(player.playerId),position:player.position??null,providerRole:p.role,providerStatus:confirmed?"confirmed":"expected",kind,role,positivePregameRosterVerified:rosterAvailable,positiveParticipationVerified:false,reportedAt:p.since,observedAt:at,sourceGameId:String(g.source_game_id),identityDigests:e.identityProofs,...(match.nfl?{nflIdentityDigest:match.nfl.digest}:{})});
   }
  }
 }
 return {rows,matched,sourceGames:doc.games.length};
}
module.exports={normalize,sportKeys,team};
