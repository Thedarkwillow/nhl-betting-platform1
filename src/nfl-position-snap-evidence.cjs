"use strict";
// Source: nflverse/PFR snap counts and nflverse player ID crosswalk, CC BY
// 4.0. Restricted derivative only. Never join by name or assume omitted
// snap rows are zero merely because a player was listed on a weekly roster.
const dt=Date.parse,key=(...x)=>JSON.stringify(x),gsis=x=>/^00-\d{7}$/.test(x??""),digest=x=>/^[a-f0-9]{64}$/.test(x??"");
const canon=t=>({LA:"LAR",JAC:"JAX",WSH:"WAS",AZ:"ARI"}[t]??t);
const team=t=>/^[A-Z]{2,3}$/.test(t??"");
const id=x=>typeof x==="string"&&/^[A-Za-z0-9]{5,12}$/.test(x);
const num=x=>typeof x==="string"&&/^\d+$/.test(x)?Number(x):null;
const unit=x=>["offense","defense","st"].map(s=>x[s+"_snaps"]);
const fields=(parsed,needed)=>{
 if(!needed.every(k=>parsed.headers.includes(k))||new Set(parsed.headers).size!==parsed.headers.length)throw Error("snap_columns");
 const indexes=needed.map(k=>parsed.headers.indexOf(k));return parsed.rows.map(a=>Object.fromEntries(needed.map((k,i)=>[k,a[indexes[i]]])));
};

function parseCsv(text){
 if(typeof text!=="string"||text.length<10||text.length>20000000)throw Error("snap_csv_size");
 const rows=[];let rec=[],field="",quoted=false;
 for(let i=0;i<text.length;i++){
  const c=text[i];
  if(quoted){if(c==='"'&&text[i+1]==='"'){field+='"';i++;}else if(c==='"')quoted=false;else field+=c;}
  else if(c==='"'){if(field)throw Error("snap_csv_quote");quoted=true;}
  else if(c===","){rec.push(field);field="";}
  else if(c==="\n"){rec.push(field.replace(/\r$/,""));if(rec.some(x=>x!==""))rows.push(rec);field="";rec=[];}
  else field+=c;
 }
 if(quoted)throw Error("snap_csv_unterminated");
 if(field||rec.length){rec.push(field.replace(/\r$/,""));rows.push(rec);}
 const headers=rows.shift()?.map(x=>x.replace(/^\uFEFF/,"").trim())??[];
 if(!headers.length||!rows.length||rows.some(x=>x.length!==headers.length))throw Error("snap_csv_width");
 return {headers,rows};
}

function crosswalk(parsed){
 const entries=fields(parsed,["pfr_id","gsis_id"]),a=new Map(),b=new Map();
 for(const r of entries)if(id(r.pfr_id)&&gsis(r.gsis_id)){
  if(a.has(r.pfr_id)&&a.get(r.pfr_id)!==r.gsis_id)a.set(r.pfr_id,null);else if(!a.has(r.pfr_id))a.set(r.pfr_id,r.gsis_id);
  if(b.has(r.gsis_id)&&b.get(r.gsis_id)!==r.pfr_id)b.set(r.gsis_id,null);else if(!b.has(r.gsis_id))b.set(r.gsis_id,r.pfr_id);
 }
 return new Map([...a].filter(([p,g])=>g&&b.get(g)===p));
}
function parseSnaps(parsed,ids,season){
 const columns=["game_id","season","game_type","week","pfr_player_id","position","team","opponent","offense_snaps","defense_snaps","st_snaps"];
 const raw=fields(parsed,columns),m=new Map();
 for(const r of raw){
  const g=r.game_id,tm=canon(r.team),opp=canon(r.opponent),p=ids.get(r.pfr_player_id),n=unit(r).map(num),week=num(r.week),parts=String(g).split("_");
  if(!p||r.game_type!=="REG"||num(r.season)!==season||!Number.isInteger(week)||week<1||week>18||!team(tm)||!team(opp)||tm===opp||parts.length!==4||Number(parts[0])!==season||Number(parts[1])!==week||![canon(parts[2]),canon(parts[3])].includes(tm)||![canon(parts[2]),canon(parts[3])].includes(opp)||
     !n.every(v=>Number.isSafeInteger(v)&&v>=0&&v<=150)||!n.some(v=>v>0)||!/^[A-Z]{1,4}$/.test(r.position))continue;
  const k=key(g,p);m.set(k,m.has(k)?null:[g,tm,opp,p,r.position,...n]);
 }
 return [...m.values()].filter(Boolean);
}
function build(doc,at,nflDocs){
 const out=new Map(),sides=new Map(),rosters=new Map(),games=new Map(),conflicts=new Set();
 if(doc?.kind!=="restricted_nfl_position_snap_evidence_v1"||!digest(doc.packetDigest)||!(dt(doc.observedAt)<=dt(doc.readbackAt)&&dt(doc.readbackAt)<=dt(at))||!Array.isArray(doc.rows))return {out,sides,rosters,games};
 for(const x of nflDocs??[]){
  const d=x.doc;if(!digest(x.digest)||!(dt(d?.observedAt)<=dt(at)))continue;
  for(const g of d.games??[])if(g.completedScoreObserved===true&&dt(g.startAt)<dt(d.observedAt)){
   const v={startAt:g.startAt,team:[canon(g.home),canon(g.away)],season:d.season,week:Number(g.week)},old=games.get(g.gameId);
   if(old&&JSON.stringify(old)!==JSON.stringify(v))conflicts.add(g.gameId);else games.set(g.gameId,v);
  }
  for(const p of d.rosters??[]){const id=String(p.playerId??p.gsisId);if(gsis(id))rosters.set(key(d.season,Number(p.week),canon(p.team),id),true);}
 }
 for(const row of doc.rows){
  if(!Array.isArray(row)||row.length!==8)continue;
  const [g,tm,opp,id,position,...n]=row,s=games.get(g);
  if(!s||conflicts.has(g)||!gsis(id)||!s.team.includes(tm)||!s.team.includes(opp)||tm===opp||!rosters.has(key(s.season,s.week,tm,id))||!n.every(v=>Number.isSafeInteger(v)&&v>=0&&v<=150)||!n.some(v=>v>0))continue;
  const k=key(g,tm,id);if(out.has(k)){out.set(k,null);continue;}out.set(k,{position,snaps:n.reduce((a,b)=>a+b),offense:n[0],defense:n[1],special:n[2],digest:doc.packetDigest});
 }
 // Only exact observed participation is accepted from this source. A missing
 // player NEVER becomes an inferred zero snap game. Historical explicit
 // inactive records are handled separately.
 return {out,sides,rosters,games};
}
module.exports={crosswalk,parseSnaps,build,parseCsv};
