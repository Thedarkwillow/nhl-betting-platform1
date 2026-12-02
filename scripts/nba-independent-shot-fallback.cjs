"use strict";
// ESPN's own public play log, independently reconciled to retained official NBA boxes.
// Coordinate geometry is separately checked using the reported shot distances.
// No NBA access-control circumvention and no publication of raw ESPN data.
const {sha}=require("./morning-board-identity-join.cjs");
const {zone,validate}=require("./nba-shot-zone-paper.cjs");
const dt=Date.parse,canon=x=>String(x??"").normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase().replace(/[^a-z0-9]/g,"");
const alias=x=>({NY:"NYK",GS:"GSW",NO:"NOP",SA:"SAS",WSH:"WAS",UTAH:"UTA"}[x]??x);
const n=x=>Number.isSafeInteger(x)&&x>=0;
const statLine=x=>{const m=/^(\d+)-(\d+)$/.exec(String(x));return m&&+m[1]<=+m[2]?[+m[1],+m[2]]:null;};
function matchHeader(comp,d){
 const h=d.rows.find(p=>p.home===true),a=d.rows.find(p=>p.home===false);
 if(!h||!a||comp?.status?.type?.completed!==true||dt(comp.date)!==dt(d.startAt)||comp.competitors?.length!==2)return false;
 return [[h.team,"home",true],[a.team,"away",false]].every(([t,side,home])=>comp.competitors.some(x=>x.homeAway===side&&alias(x.team?.abbreviation)===t&&Number(x.score)===d.rows.filter(p=>p.home===home).reduce((s,p)=>s+p.points,0)));
}
function reconcile(raw,expected,at){
 const d=expected.doc,s=JSON.parse(raw),c=s.header?.competitions?.[0];
 if(String(s.header?.id)!==String(expected.espnId)||!matchHeader(c,d)||!Array.isArray(s.plays)||s.plays.length<50||s.plays.length>2500||!Array.isArray(s.boxscore?.players)||s.boxscore.players.length!==2)throw Error("espn_game_unverified");
 const id=String(d.gameId).padStart(10,"0"),rows=new Map(),nbaIds=new Set();
 for(const t of s.boxscore.players){
  const team=alias(t.team?.abbreviation),native=d.rows.filter(p=>p.team===team&&p.appeared===true&&p.identityVerified===true&&p.officialGameFinalVerified===true);
  const blocks=t.statistics?.filter(b=>Array.isArray(b.labels)&&b.labels.includes("FG")&&b.labels.includes("3PT")&&b.labels.includes("FT")&&b.labels.includes("PTS"));
  if(native.length<5||blocks?.length!==1)throw Error("espn_box_scope");
  const block=blocks[0],idx=k=>block.labels.indexOf(k);
  for(const p of block.athletes??[]){
   if(p.didNotPlay===true)continue;
   const found=native.filter(r=>canon(r.player)===canon(p.athlete?.displayName));
   if(found.length!==1)throw Error("espn_player_identity");
   const r=found[0],k=String(p.athlete?.id),fg=statLine(p.stats?.[idx("FG")]),three=statLine(p.stats?.[idx("3PT")]),ft=statLine(p.stats?.[idx("FT")]);
   if(!/^\d+$/.test(k)||rows.has(k)||nbaIds.has(r.playerId)||!fg||!three||!ft||
    ![r.fieldGoalsMade,r.fieldGoalsAttempted,r.threePointersMade,r.threePointersAttempted,r.freeThrowsMade,r.points].every(n)||
    fg[0]!==r.fieldGoalsMade||fg[1]!==r.fieldGoalsAttempted||three[0]!==r.threePointersMade||three[1]!==r.threePointersAttempted||ft[0]!==r.freeThrowsMade||Number(p.stats[idx("PTS")])!==r.points)throw Error("espn_box_totals");
   nbaIds.add(r.playerId);rows.set(k,{playerId:String(r.playerId),team,teamId:String(t.team.id),opponent:r.opponent,ft:r.freeThrowsMade,points:r.points,threes:r.threePointersMade,zones:Array.from({length:5},()=>[0,0]),fg,three});
  }
 }
 if(nbaIds.size!==d.rows.filter(p=>p.appeared===true).length)throw Error("espn_incomplete_box");
 const names=["rim","paint","midrange","corner3","other3"],seen=new Set();let measured=0,within=0;
 for(const p of s.plays){
  if(p.shootingPlay!==true||/free throw/i.test(p.text??""))continue;
  const k=String(p.id),v=p.pointsAttempted,x=p.coordinate?.x,y=p.coordinate?.y,first=p.participants?.[0]?.athlete?.id,r=rows.get(String(first));
  if(!/^\d+$/.test(k)||seen.has(k)||!r||String(p.team?.id)!==r.teamId||![2,3].includes(v)||typeof p.scoringPlay!=="boolean"||![x,y].every(Number.isFinite)||x<0||x>50||y< -3||y>48||p.scoreValue!==(p.scoringPlay?v:0))throw Error("espn_shot_unverified");
  seen.add(k);const dist=Math.hypot(x-25,y-1),m=/(\d+)[ -]foot/i.exec(p.text??"");
  if(m){measured++;within+=Number(Math.abs(+m[1]-dist)<=3);}
  if(v===3&&dist<20||v===2&&dist>26)throw Error("espn_coordinate_scope");
  const z=names.indexOf(zone({xLegacy:(x-25)*10,yLegacy:(y-1)*10,shotDistance:dist,shotValue:v}));if(z<0)throw Error("espn_coordinate_scope");
  r.zones[z][0]++;r.zones[z][1]+=Number(p.scoringPlay);
 }
 if(measured<20||within/measured<.90)throw Error("espn_coordinate_frame_unverified");
 const out=[];
 for(const {teamId,fg,three,...r} of rows.values()){
  const sum=(i,j)=>r.zones.slice(i).reduce((s,z)=>s+z[j],0);
  if(sum(0,0)!==fg[1]||sum(0,1)!==fg[0]||sum(3,0)!==three[1]||sum(3,1)!==three[0])throw Error("espn_shot_box_disagree");out.push(r);
 }
 const g={eventId:id,startAt:d.startAt,home:d.rows.find(p=>p.home===true).team,away:d.rows.find(p=>p.home===false).team,officialDigest:sha(expected.raw),independentDigest:sha(raw),source:"ESPN play-by-play reconciled to independent retained NBA official final",coordinateFrame:"espn_halfcourt_checked_shot_distances_v1",rows:out};
 validate({kind:"nba_box_reconciled_shot_zone_packet_v1",observedAt:at,games:[g]});return g;
}
async function collectFallback(targets,get,now){
 const dates=new Map(),games=[],failures={};let denied=false,requests=0;
 for(const t of targets.filter(t=>t.doc?.rows?.every(p=>Number.isSafeInteger(p.fieldGoalsAttempted)&&Number.isSafeInteger(p.threePointersAttempted))).slice(0,8)){
  if(denied)break;
  try{const date=t.doc.rows[0].gameDate.replaceAll("-","");if(!/^\d{8}$/.test(date))throw Error("espn_date");
   if(!dates.has(date)){requests++;dates.set(date,JSON.parse(await get("https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard?dates="+date+"&limit=100")));}
   const events=dates.get(date).events?.filter(e=>matchHeader(e.competitions?.[0],t.doc))??[];
   if(events.length!==1||!/^\d+$/.test(String(events[0].id)))throw Error("espn_event_identity");
   requests++;const espnId=String(events[0].id),raw=await get("https://site.api.espn.com/apis/site/v2/sports/basketball/nba/summary?event="+espnId);
   games.push(reconcile(raw,{...t,espnId},now()));
  }catch(e){const k=/^(espn_[a-z_]+|source_http_\d+)$/.test(e.message)?e.message:"espn_schema_or_transport";failures[k]=(failures[k]??0)+1;if(/^source_http_(401|403|429)$/.test(k))denied=true;}
 }
 return {games,failures,requests,denied};
}
module.exports={reconcile,matchHeader,collectFallback};
