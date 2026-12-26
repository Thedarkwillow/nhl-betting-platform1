"use strict";
// V5-only game conditions: rest and schedule, travel, teammates out, an unusually short last game, and (when an archived
// packet holds them) spread, total, weather and officials. Each condition is a small bucket. Its effect is measured over
// all players of the sport as actual production against the player's own average before that game, so a player does not
// need his own back-to-back history. Only finals archived before the offer count, and every packet has its own clock.
// Research factors with weight 0 until validated; no finals row and no frozen model input is changed.
const {canonicalTeam}=require("./team-identity-registry.cjs");
const dt=Date.parse,finite=Number.isFinite,HOUR=3600000,DAY=24*HOUR,mean=a=>a.reduce((s,x)=>s+x,0)/a.length;
const median=a=>{const b=[...a].sort((x,y)=>x-y),i=b.length>>1;return b.length?(b.length%2?b[i]:(b[i-1]+b[i])/2):null;};
const key=(...a)=>a.join("|");
// Arena cities (latitude, longitude), only to tell a long trip from a short one.
const CITY={
 NBA:{ATL:[33.8,-84.4],BKN:[40.7,-74],BOS:[42.4,-71.1],CHA:[35.2,-80.8],CHI:[41.9,-87.7],CLE:[41.5,-81.7],DAL:[32.8,-96.8],DEN:[39.7,-105],DET:[42.3,-83.1],GSW:[37.8,-122.4],HOU:[29.8,-95.4],IND:[39.8,-86.2],LAC:[33.9,-118.3],LAL:[34,-118.3],MEM:[35.1,-90.1],MIA:[25.8,-80.2],MIL:[43,-87.9],MIN:[45,-93.3],NOP:[29.9,-90.1],NYK:[40.8,-74],OKC:[35.5,-97.5],ORL:[28.5,-81.4],PHI:[39.9,-75.2],PHX:[33.4,-112.1],POR:[45.5,-122.7],SAC:[38.6,-121.5],SAS:[29.4,-98.4],TOR:[43.6,-79.4],UTA:[40.8,-111.9],WAS:[38.9,-77]},
 NHL:{ANA:[33.8,-117.9],BOS:[42.4,-71.1],BUF:[42.9,-78.9],CAR:[35.8,-78.7],CBJ:[40,-83],CGY:[51,-114.1],CHI:[41.9,-87.7],COL:[39.7,-105],DAL:[32.8,-96.8],DET:[42.3,-83.1],EDM:[53.5,-113.5],FLA:[26.2,-80.3],LAK:[34,-118.3],MIN:[44.9,-93.1],MTL:[45.5,-73.6],NJD:[40.7,-74.2],NSH:[36.2,-86.8],NYI:[40.7,-73.7],NYR:[40.8,-74],OTT:[45.3,-75.9],PHI:[39.9,-75.2],PIT:[40.4,-80],SEA:[47.6,-122.4],SJS:[37.3,-121.9],STL:[38.6,-90.2],TBL:[27.9,-82.5],TOR:[43.6,-79.4],UTA:[40.8,-111.9],VAN:[49.3,-123.1],VGK:[36.1,-115.2],WPG:[49.9,-97.1],WSH:[38.9,-77]},
 NFL:{ARI:[33.5,-112.3],ATL:[33.8,-84.4],BAL:[39.3,-76.6],BUF:[42.8,-78.8],CAR:[35.2,-80.9],CHI:[41.9,-87.6],CIN:[39.1,-84.5],CLE:[41.5,-81.7],DAL:[32.7,-97.1],DEN:[39.7,-105],DET:[42.3,-83],GB:[44.5,-88.1],HOU:[29.7,-95.4],IND:[39.8,-86.2],JAX:[30.3,-81.6],KC:[39,-94.5],LAC:[33.9,-118.3],LAR:[33.9,-118.3],LV:[36.1,-115.2],MIA:[26,-80.2],MIN:[45,-93.3],NE:[42.1,-71.3],NO:[30,-90.1],NYG:[40.8,-74.1],NYJ:[40.8,-74.1],PHI:[39.9,-75.2],PIT:[40.4,-80],SEA:[47.6,-122.3],SF:[37.4,-122],TB:[28,-82.5],TEN:[36.2,-86.8],WAS:[38.9,-76.9]}};
const km=(a,b)=>{if(!a||!b)return null;const r=Math.PI/180,h=Math.sin((b[0]-a[0])*r/2)**2+Math.cos(a[0]*r)*Math.cos(b[0]*r)*Math.sin((b[1]-a[1])*r/2)**2;return 12742*Math.asin(Math.sqrt(h));};
const MINUTES={NBA:"minutes",NHL:"ice_minutes"},ROLE={NBA:15,NHL:10};
// Conditions read from an archived packet: a past game's packet counts only from the packet's own clock.
const PACKET=new Set(["gameSpread","gameTotal","gameWeather","officials"]);
const minutesOf=(sport,r)=>MINUTES[sport]&&r.workload?.unit===MINUTES[sport]?r.workload.value:null;
// How rested a team is before `start`. games: earlier games of the team, newest first. A long gap may only mean a game we
// have not archived yet, so it gives no answer rather than "well rested".
function rest(sport,games,start){
 const last=games[0];if(!last)return null;
 const hours=(start-last.start)/HOUR;
 if(sport==="NFL")return hours>16*24?null:hours<6*24?"short":hours>9*24?"long":"normal";
 if(hours>6*24)return null;
 if(hours<30)return "back_to_back";
 return games.filter(x=>start-x.start<5.5*DAY).length>=3?"third_plus_in_six":"normal";
}
function travel(sport,games,home){
 const d=games[0]?.home&&home?km(CITY[sport]?.[games[0].home],CITY[sport]?.[home]):null;
 return d===null?null:d<200?"stayed":d<1600?"trip":"long_trip";
}
// Spread and total as the player's team sees them.
function script(sport,fact,team){
 if(!fact)return {};
 const line=finite(fact.homeSpread)?(team===fact.home?fact.homeSpread:-fact.homeSpread):null,big={NBA:9,NHL:1.5,NFL:7}[sport],small={NBA:3.5,NHL:0,NFL:3}[sport];
 const out={};
 // A negative spread is the favorite. NHL spreads are always 1.5, so only the side counts there.
 if(line!==null)out.spread=sport==="NHL"?(line<0?"favorite":"underdog"):line<=-big?"big_favorite":line<=-small?"favorite":line<small?"even":line<big?"underdog":"big_underdog";
 if(finite(fact.total)){const [lo,hi]={NBA:[224,236],NHL:[5.75,6.25],NFL:[42.5,47.5]}[sport];out.total=fact.total<lo?"low":fact.total>hi?"high":"middle";}
 return out;
}
function weather(fact){
 if(!fact)return null;if(fact.indoor===true)return "indoor";
 if(!finite(fact.wind))return null;
 return fact.wind>=15?"windy":finite(fact.temperature)&&fact.temperature<=32?"freezing":"calm";
}
// idx: the deduplicated official finals index of V5. events: archived upcoming and recent games with home/away and their
// own clock. facts: [{sport,home,start,knownAt,homeSpread,total,officials,wind,temperature,indoor}].
function build(idx,{events=[],facts=[],days=420,now=Infinity}={}){
 const teams=new Map(),minutes=new Map(),factsAt=new Map(),players=new Map();
 for(const f of facts){const home=canonicalTeam(f.sport,f.home),away=canonicalTeam(f.sport,f.away);if(home&&away&&home!==away&&finite(f.start)&&finite(f.knownAt)){const k=key(f.sport,home,away);(factsAt.get(k)??factsAt.set(k,[]).get(k)).push({...f,home,away});}}
 for(const xs of factsAt.values())xs.sort((a,b)=>a.knownAt-b.knownAt);
 // Everything known about the game by the clock; a newer packet replaces only what it actually holds.
 const factOf=(sport,home,away,start,clock)=>{let out=null;for(const f of factsAt.get(key(sport,home,away))??[]){if(f.knownAt>clock)break;if(f.start!==start)continue;
  out={...out,...Object.fromEntries(Object.entries(f).filter(([,v])=>v!=null&&!(Array.isArray(v)&&!v.length)))};}return out;};
 const addGame=(sport,team,x)=>{const k=key(sport,team),m=teams.get(k)??teams.set(k,new Map()).get(k),id=x.id,old=m.get(id);
  if(!old)m.set(id,x);else{old.known=Math.min(old.known,x.known);old.home??=x.home;}};
 const newest=finite(now)?now-days*DAY:-Infinity;
 for(const [k,games] of idx){const rows=[];
  for(const r of games.values()){
   if(!r||!r.team||!r.opponent)continue;const start=dt(r.startAt);if(!(start>newest))continue;
   const team=canonicalTeam(r.sport,r.team),opp=canonicalTeam(r.sport,r.opponent);if(!team||!opp)continue;
   const v=r.venue??r.venueV2,home=v==="home"?team:v==="away"?opp:null,known=dt(r.availableAt),id=String(r.eventId);
   addGame(r.sport,team,{id,start,known,opp,home});
   if(finite(minutesOf(r.sport,r))){const mk=key(r.sport,team),m=minutes.get(mk)??minutes.set(mk,new Map()).get(mk);(m.get(id)??m.set(id,new Map()).get(id)).set(String(r.playerId),r.workload.value);}
   rows.push({r,team,opp,start,known,id});
  }
  if(rows.length>5)players.set(k,rows.sort((a,b)=>a.start-b.start));
 }
 for(const e of events){const start=dt(e.startAt),known=dt(e.observedAt),home=canonicalTeam(e.sport,e.teams?.find(t=>t.homeAway==="home")?.code),away=canonicalTeam(e.sport,e.teams?.find(t=>t.homeAway==="away")?.code);
  if(!home||!away||!finite(start)||!finite(known))continue;
  for(const [t,o] of [[home,away],[away,home]])addGame(e.sport,t,{id:String(e.eventId),start,known,opp:o,home});}
 const schedule=new Map([...teams].map(([k,m])=>[k,[...m.values()].sort((a,b)=>b.start-a.start)]));
 const before=(sport,team,start,clock,id)=>{const out=[];for(const x of schedule.get(key(sport,team))??[]){if(x.id===id||x.start>=start-3*HOUR||x.known>clock)continue;out.push(x);if(out.length===8)break;}return out;};
 // Regulars: played in at least three of the team's last five games. Share of their minutes that is missing.
 const vacated=(sport,past,team,absent)=>{const m=minutes.get(key(sport,team));if(!m)return null;
  const last=past.map(x=>m.get(x.id)).filter(Boolean).slice(0,5);if(last.length<5)return null;
  const by=new Map();for(const g of last)for(const [p,v] of g)(by.get(p)??by.set(p,[]).get(p)).push(v);
  let all=0,out=0;for(const [p,v] of by){if(v.length<3)continue;const x=mean(v);all+=x;if(absent(p))out+=x;}
  if(!(all>0))return null;const share=out/all;return share<.04?"none":share<.1?"one_regular":"several_regulars";};
 const teamCache=new Map();
 function gameConditions(sport,team,opp,id,start,clock,home,absent,cacheable){
  const k=key(sport,team,id);if(cacheable&&teamCache.has(k))return teamCache.get(k);
  const past=before(sport,team,start,clock,id),other=before(sport,opp,start,clock,id),out={};
  const own=rest(sport,past,start),opponent=rest(sport,other,start),tired=x=>["back_to_back","short"].includes(x);
  if(own&&opponent)out.restSchedule=own+(tired(opponent)?"_vs_tired":"");
  const trip=travel(sport,past,home);if(trip)out.travel=trip;
  if(absent){const v=vacated(sport,past,team,absent);if(v)out.teammatesOut=v;}
  const away=home===team?opp:home===opp?team:null,fact=home&&away?factOf(sport,home,away,start,clock):null,s=script(sport,fact,team);if(fact)out.factKnownAt=fact.knownAt;
  if(s.spread)out.gameSpread=s.spread;if(s.total)out.gameTotal=s.total;
  const w=sport==="NFL"?weather(fact):null;if(w)out.gameWeather=w;
  if(fact?.officials?.length)out.officials=fact.officials;
  if(cacheable)teamCache.set(k,out);return out;
 }
 // Effects: sums of actual and expected production per market, condition and bucket, ordered by when they became known.
 const effects=new Map(),push=(k,t,v,e,game)=>(effects.get(k)??effects.set(k,[]).get(k)).push([t,v,e,game]);
 for(const [k,rows] of players){const [sport,market]=JSON.parse(k);let known=-Infinity;const values=[],work=[];
  for(const x of rows){
   if(values.length>=5){
    const expected=mean(values.slice(-20));known=Math.max(known,x.known);
    if(expected>0){
     const played=minutes.get(key(sport,x.team))?.get(x.id),home=(schedule.get(key(sport,x.team))??[]).find(g=>g.id===x.id)?.home??null;
     const c=gameConditions(sport,x.team,x.opp,x.id,x.start,Infinity,home,played?p=>!played.has(p):null,true);
     push(key(sport,market,"all"),known,x.r.value,expected,x.id);
     for(const [name,b] of Object.entries(c))if(name!=="factKnownAt")for(const one of Array.isArray(b)?b:[b])push(key(sport,market,name,one),PACKET.has(name)?Math.max(known,c.factKnownAt):known,x.r.value,expected,x.id);
     if(shortLast(sport,work))push(key(sport,market,"shortLastGame","yes"),known,x.r.value,expected,x.id);
    }
   }else known=Math.max(known,x.known);
   values.push(x.r.value);work.push(minutesOf(sport,x.r));
  }
 }
 for(const [k,xs] of effects){xs.sort((a,b)=>a[0]-b[0]);const t=[],v=[],e=[],n=[],seen=new Set();let sv=0,se=0;
  for(const x of xs){sv+=x[1];se+=x[2];seen.add(x[3]);t.push(x[0]);v.push(sv);e.push(se);n.push(seen.size);}effects.set(k,{t,v,e,n});}
 const known=(k,clock)=>{const x=effects.get(k);if(!x)return null;let lo=0,hi=x.t.length;while(lo<hi){const i=(lo+hi)>>1;if(x.t[i]<=clock)lo=i+1;else hi=i;}
  return lo?{rows:lo,ratio:x.v[lo-1]/x.e[lo-1],games:x.n[lo-1]}:null;};
 // Bucket ratio against all games of the market, shrunk toward no effect.
 function effect(sport,market,name,bucket,clock,{rows=150,games=10}={}){
  const b=known(key(sport,market,name,bucket),clock),all=known(key(sport,market,"all"),clock);
  if(!b||!all||b.rows<rows||b.games<games||!(all.ratio>0))return null;
  return Math.max(.75,Math.min(1.25,1+(b.ratio/all.ratio-1)*b.rows/(b.rows+300)));
 }
 // out: the archived pregame report ids of teammates ruled out, or null when there is no report.
 function forOffer(g,rows,out=null){
  const clock=dt(g.asOf),start=dt(g.startAt),team=canonicalTeam(g.sport,g.team),opp=canonicalTeam(g.sport,g.opponent),ratios={},buckets={};
  if(!team||!opp||!finite(clock)||!(clock<start))return {ratios,buckets};
  const own=(schedule.get(key(g.sport,team))??[]).find(x=>x.known<=clock&&Math.abs(x.start-start)<3*HOUR&&x.opp===opp),home=own?.home??(g.venue==="home"?team:g.venue==="away"?opp:null);
  const missing=out?new Set(out.map(String)):null,c=gameConditions(g.sport,team,opp,String(g.eventId),start,clock,home,missing?p=>missing.has(p):null,false);
  for(const [name,b] of Object.entries(c)){
   if(name==="factKnownAt")continue;
   if(name==="officials"){const xs=b.map(o=>effect(g.sport,g.market,name,o,clock,{rows:80,games:5})).filter(finite);if(xs.length){ratios[name]=mean(xs);buckets[name]="assigned";}continue;}
   buckets[name]=b;const x=effect(g.sport,g.market,name,b,clock);if(finite(x))ratios[name]=x;
  }
  const work=rows.slice(0,11).reverse().map(r=>minutesOf(g.sport,r));
  if(shortLast(g.sport,work)){buckets.shortLastGame="yes";const x=effect(g.sport,g.market,"shortLastGame","yes",clock,{rows:80});if(finite(x))ratios.shortLastGame=x;}
  return {ratios,buckets};
 }
 return {forOffer,effect,counts:{teamGames:[...teams.values()].reduce((s,m)=>s+m.size,0),facts:facts.length,effects:effects.size}};
}
// A regular whose last game was under 55% of his usual time: an early exit, benching or foul trouble. The box score does
// not say which, so this is never reported as an injury.
function shortLast(sport,work){
 const usual=work.slice(-11,-1).filter(finite),last=work.at(-1);
 if(!ROLE[sport]||usual.length<5||!finite(last))return false;const m=median(usual);return m>=ROLE[sport]&&last<.55*m;
}
module.exports={build,rest,travel,script,weather,shortLast,CITY};

