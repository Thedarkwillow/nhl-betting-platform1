"use strict";
const {NFL_STATS}=require("../assets/current-prop-research.js");
const NBA_FIELDS={points:"points",rebounds:"rebounds",assists:"assists",threePointersMade:"threePointersMade",
 blocks:"blocks",steals:"steals",turnovers:"turnovers"};
const NBA_SUMS={pra:["points","rebounds","assists"],pr:["points","rebounds"],pa:["points","assists"],ra:["rebounds","assists"]};
const NHL_FIELDS={sog:"sog",goals:"goals",assists:"assists",points:"points",blockedShots:"blockedShots",hits:"hits"};
const categories={NFL:new Set(Object.keys(NFL_STATS)),NBA:new Set([...Object.keys(NBA_FIELDS),...Object.keys(NBA_SUMS)]),
 NHL:new Set([...Object.keys(NHL_FIELDS),"saves","powerPlayPoints"])};
const courtIce={NBA:new Set(categories.NBA),NHL:new Set(Object.keys(NHL_FIELDS))};
const count=x=>Number.isSafeInteger(x)&&x>=0;
function operatorLabel(sport,label){
 if(sport!=="NBA"||typeof label!=="string")return label;
 const k=label.toLowerCase().replace(/[^a-z0-9]+/g," ").trim();
 return ({"pts rebs asts":"points rebounds assists","pts rebs":"points rebounds","pts asts":"points assists","rebs asts":"rebounds assists"})[k]??label;
}
function values(sport,r){
 if(sport==="NBA"){
  const a={};for(const [m,k] of Object.entries(NBA_FIELDS))if(count(r[k]))a[m]=r[k];
  for(const [m,parts] of Object.entries(NBA_SUMS))if(parts.every(k=>count(a[k])))a[m]=parts.reduce((s,k)=>s+a[k],0);
  return a;
 }
 if(sport==="NHL")return Object.fromEntries(Object.entries(NHL_FIELDS).flatMap(([m,k])=>count(r.stats?.[k])?[[m,r.stats[k]]]:[]));
 const s=r.stats??{},a={};
 const played=["attempts","carries","targets","receptions"].some(k=>count(s[k])&&s[k]>0);
 const kicked=["fg_att","pat_att"].some(k=>count(s[k])&&s[k]>0);
 for(const [m,[field]] of Object.entries(NFL_STATS)){
  const kick=m.startsWith("fg_")||m.startsWith("pat_")||m==="kicking_points";
  if(kick?!kicked:!played)continue;
  if(m==="kicking_points"){
   if(["fg_made","fg_att","pat_made","pat_att"].every(k=>count(s[k]))&&s.fg_made<=s.fg_att&&s.pat_made<=s.pat_att)
    a[m]=3*s.fg_made+s.pat_made;
  }else if(Number.isSafeInteger(s[field])&&(s[field]>=0||m.endsWith("_yards"))){
   const max={fg_made:"fg_att",pat_made:"pat_att",passing_completions:"attempts",receptions:"targets"}[m];
   if(!max||count(s[max])&&s[field]<=s[max])a[m]=s[field];
  }
 }
 return a;
}
// Keep rare counts responsive without treating fractional outcomes as observed.
function scaleMass(rows,line,factor){
 const a={higher:1,lower:1,tie:Number.isInteger(line)?.25:0};
 const add=(x,w)=>{a[x>line?"higher":x<line?"lower":"tie"]+=w;};
 for(const [i,r] of rows.entries()){
  const v=r.value*factor,k=Math.floor(v),d=v-k,w=2**(-i/8);
  add(k,w*(1-d));if(d>0)add(k+1,w*d);
 }
 const n=a.higher+a.lower+a.tie;
 return Object.fromEntries(Object.entries(a).map(([k,v])=>[k,v/n]));
}
module.exports={categories,courtIce,operatorLabel,values,scaleMass};
