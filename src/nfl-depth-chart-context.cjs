"use strict";
// Team-published depth charts are role evidence, not confirmed starters/actives.
// Research challenger only: no qualification or frozen-model mutation.
const {createHash}=require("node:crypto");
const HOSTS=Object.freeze({ARI:"azcardinals.com",ATL:"atlantafalcons.com",BAL:"baltimoreravens.com",BUF:"buffalobills.com",CAR:"panthers.com",CHI:"chicagobears.com",CIN:"bengals.com",CLE:"clevelandbrowns.com",DAL:"dallascowboys.com",DEN:"denverbroncos.com",DET:"detroitlions.com",GB:"packers.com",HOU:"houstontexans.com",IND:"colts.com",JAX:"jaguars.com",KC:"chiefs.com",LAC:"chargers.com",LAR:"therams.com",LV:"raiders.com",MIA:"miamidolphins.com",MIN:"vikings.com",NE:"patriots.com",NO:"neworleanssaints.com",NYG:"giants.com",NYJ:"newyorkjets.com",PHI:"philadelphiaeagles.com",PIT:"steelers.com",SEA:"seahawks.com",SF:"49ers.com",TB:"buccaneers.com",TEN:"tennesseetitans.com",WAS:"commanders.com"});
const canon=t=>({LA:"LAR",JAC:"JAX",WSH:"WAS",AZ:"ARI"}[t]??t);
const hash=b=>createHash("sha256").update(b).digest("hex");
const digest=s=>typeof s==="string"&&/^[a-f0-9]{64}$/.test(s);
const dt=Date.parse, mean=a=>a.reduce((s,x)=>s+x,0)/a.length;
const norm=s=>String(s??"").normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase().replace(/[^a-z0-9]/g,"");
const text=s=>String(s).replace(/<[^>]*>/g," ").replace(/&nbsp;|&#160;/gi," ").replace(/&amp;/gi,"&").replace(/&(?:apos|#39|#x27|rsquo);/gi,"'").replace(/&#(\d+);/g,(_,x)=>+x<0x10ffff?String.fromCodePoint(+x):"").replace(/\s+/g," ").trim();
const rank=(s)=>["first","second","third","fourth","fifth","sixth","seventh","eighth"].indexOf(s.toLowerCase())+1||Number(/^(\d)(?:st|nd|rd|th)$/i.exec(s)?.[1]??0);
const pos=s=>/^(?:[A-Z]{1,5}|[1-9]T)$/.test(s);
const group=s=>/^(?:LWR|RWR|SLWR|SWR|WR)$/.test(s)?"WR":/^(?:HB|TB|RB)$/.test(s)?"RB":/^(?:TE|LTE|RTE)$/.test(s)?"TE":s;
const cells=s=>[...s.matchAll(/<t[hd]\b[^>]*>([\s\S]*?)<\/t[hd]\s*>/gi)].map(m=>m[1]);
function parse(html,{allowRepeatedPlayerHeader=false}={}){
 const rows=[];
 for(const tbl of html.matchAll(/<table\b[^>]*>([\s\S]*?)<\/table\s*>/gi)){
  const trs=[...tbl[1].matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr\s*>/gi)].map(m=>cells(m[1]));
  const labels=r=>{const a=r.slice(1).map(text);while(a.length&&!a.at(-1))a.pop();return a;};
  const hi=trs.findIndex(r=>/^(?:position|pos)$/i.test(text(r[0]??""))&&labels(r).length>=2&&(labels(r).every((s,i)=>rank(s)===i+1)||(allowRepeatedPlayerHeader&&labels(r).every(s=>/^player$/i.test(s)))));
  if(hi<0)continue;
  for(const r of trs.slice(hi+1)){
   const position=text(r[0]??"").toUpperCase();if(!pos(position)||r.length!==trs[hi].length)continue;
   const n=labels(trs[hi]).length;
   if(r.slice(n+1).some(x=>text(x)))continue;
   const slots=[];let valid=true;
   for(let i=1;i<=n;i++){
    const raw=r[i],names=[];
    for(const x of raw.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a\s*>/gi)){
     const href=/\bhref\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(x[1]);const url=href?.[1]??href?.[2]??"";
     if(!/\/team\/players-roster\/[a-z0-9-]+(?:\/|$|\?)/i.test(url))continue;
     const name=text(x[2]);if(!norm(name)||name.length>80||!/\s/.test(name)){valid=false;break;}
     if(!names.some(n=>norm(n)===norm(name)))names.push(name);
    }
    if(!valid)break;
    if(!names.length&&text(raw)&&!/^[-–—]+$/.test(text(raw))){valid=false;break;}
    // Unexpected unlinked text beside named players is ambiguous, not a co-starter.
    const remainder=text(raw.replace(/<a\b[^>]*>[\s\S]*?<\/a\s*>/gi,""));
    if(names.length&&remainder&&!/^[-–—/,;]+$/.test(remainder)){valid=false;break;}
    slots.push({rank:i,names});
   }
   if(valid&&slots[0]?.names.length)rows.push({position,slot:rows.length+1,slots});
  }
 }
 if(rows.length<10||!rows.some(r=>r.position==="QB")||!rows.some(r=>group(r.position)==="RB"))throw Error("depth_chart_unrecognized");
 return rows;
}
function lookup(chart,player,position){
 if(!chart||!Array.isArray(chart.rows)||!digest(chart.sha256)||!norm(player))return {status:"missing_chart"};
 const hits=chart.rows.flatMap(r=>r.slots.flatMap(s=>s.names.filter(n=>norm(n)===norm(player)).map(()=>({position:r.position,slot:r.slot,rank:s.rank,coRank:s.names.length,higher:r.slots.filter(x=>x.rank<s.rank).flatMap(x=>x.names)}))));
 if(!hits.length)return {status:"player_not_listed"};
 const matching=hits.filter(x=>!position||group(x.position)===group(position));
 if(!matching.length)return {status:"position_conflict"};
 // A player may cover multiple WR/OL positions. Preserve all entries; do not invent a unique rank.
 const ranks=[...new Set(matching.map(x=>x.rank))];
 if(ranks.length!==1)return {status:"multiple_depth_ranks",assignments:matching};
 return {status:"verified_listed_role",rank:ranks[0],assignments:matching,coRank:matching.some(x=>x.coRank>1)};
}
const expectedUnit=m=>m.startsWith("passing_")||m==="interceptions_thrown"?"attempts":m.startsWith("rushing_")?"carries":m.startsWith("receiving_")||m==="receptions"?"targets":m.startsWith("fg_")?"fg_att":m.startsWith("pat_")?"pat_att":null;
function priorRows(history,offer,at){
 const unit=expectedUnit(offer.market);if(!unit)return [];
 const unique=new Map(),bad=new Set();
 for(const r of history){
  if(r.sport!=="NFL"||String(r.playerId)!==String(offer.playerId)||canon(r.team)!==canon(offer.team)||r.market!==offer.market||r.officialFinal!==true||
    typeof r.eventId!=="string"||!Number.isFinite(dt(r.startAt))||!(dt(r.startAt)<dt(r.availableAt)&&dt(r.availableAt)<=dt(at)&&dt(r.startAt)<dt(offer.startAt))||
    !Number.isSafeInteger(r.value)||r.workload?.unit!==unit||!Number.isSafeInteger(r.workload.value)||r.workload.value<0)continue;
  const old=unique.get(r.eventId);
  if(old&&(old.value!==r.value||old.workload.value!==r.workload.value||old.startAt!==r.startAt)){bad.add(r.eventId);continue;}
  if(!old||dt(r.availableAt)<dt(old.availableAt))unique.set(r.eventId,r);
 }
 return [...unique].filter(([k])=>!bad.has(k)).map(([,r])=>r).sort((a,b)=>dt(b.startAt)-dt(a.startAt)).slice(0,20);
}
const mass=(rows,line,weights)=>{
 const counts={higher:1,lower:1,push:Number.isInteger(line)?.25:0};
 for(let i=0;i<rows.length;i++)counts[rows[i].value>line?"higher":rows[i].value<line?"lower":"push"]+=weights[i];
 const n=counts.higher+counts.lower+counts.push;
 return Object.fromEntries(Object.entries(counts).map(([k,v])=>[k,v/n]));
};
function score(history,offer,at,role){
 if(role?.status!=="verified_listed_role")return {status:role?.status??"role_missing",approved:false};
 if(!Number.isFinite(offer.line)||!Number.isFinite(dt(at))||!(dt(at)<dt(offer.startAt)))return {status:"invalid_clock_or_line",approved:false};
 return compareWorkloads(priorRows(history,offer,at),offer.line,role,expectedUnit(offer.market));
}
function compareWorkloads(rows,line,role,unit){
 if(role?.status!=="verified_listed_role"||!Number.isFinite(line)||!Array.isArray(rows)||rows.some(r=>!Number.isSafeInteger(r.value)||!Number.isSafeInteger(r.workload?.value)||r.workload.value<0))return {status:"invalid_research_input",approved:false};
 if(rows.length<8)return {status:"insufficient_verified_workload",n:rows.length,approved:false};
 const last=rows.slice(0,3),older=rows.slice(3),recent=mean(last.map(x=>x.workload.value)),previous=mean(older.map(x=>x.workload.value));
 if(previous<=0)return {status:"no_comparable_prior_workload",n:rows.length,approved:false};
 // Candidate conditions on observed same-player opportunity, not an arbitrary RB2 penalty.
 // The similarity kernel is an unfitted research candidate; no extrapolation by depth rank.
 const weights=rows.map(r=>1/(1+Math.abs(r.workload.value-recent)/Math.max(1,recent)));
 // Normalize the effective mass to the same sample count as the unweighted reference.
 const total=weights.reduce((s,x)=>s+x,0),w=weights.map(x=>x*rows.length/total);
 const baseline=mass(rows,line,w.map(()=>1)),context=mass(rows,line,w);
 return {status:"depth_and_workload_research_only",approved:false,n:rows.length,unit,rank:role.rank,coRank:role.coRank===true,
  meanRecent:recent,meanPrevious:previous,workloadRatio:recent/previous,baseline,context,deltaHigher:context.higher-baseline.higher,
  risk:role.rank>1?"reserve_role_needs_confirmed_workload":role.coRank?"shared_starter_role":"listed_starter_not_confirmed"};
}
module.exports={HOSTS,canon,hash,digest,norm,parse,lookup,priorRows,score,compareWorkloads,expectedUnit};
