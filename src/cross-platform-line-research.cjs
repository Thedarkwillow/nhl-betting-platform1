"use strict";
// Cross-platform line discrepancy research on graded Standard forecasts (research only).
// Pairs PrizePicks and Underdog Standard offers for the same sport, event, player, market and period. When the lines
// differ, the "easier" side on each platform is Higher on the lower line and Lower on the higher line. If one platform
// lags the other, those sides hit above 50%. Also reports which platform's line sat closer to the outcome median
// (share of Higher outcomes at each line; 50% is a perfectly central line). Wilson 95% intervals. No identifiers.
const pk=r=>JSON.stringify([r.sport,r.eventId,r.playerId,r.market,r.period]);
function wilson(k,n){if(!n)return null;const z=1.96,p=k/n,d=1+z*z/n,c=(p+z*z/(2*n))/d,h=z*Math.sqrt(p*(1-p)/n+z*z/(4*n*n))/d;return [Math.round((c-h)*1e4)/1e4,Math.round((c+h)*1e4)/1e4];}
const rate=(k,n)=>({n,hits:k,hitRate:n?Math.round(k/n*1e4)/1e4:null,ci95:wilson(k,n)});
function pairs(grades){
 const by=new Map();
 for(const r of grades){if((r.tier??"standard")!=="standard"||!["higher","lower","tie"].includes(r.outcome)||!Number.isFinite(r.line))continue;
  const k=pk(r),m=by.get(k)??by.set(k,{}).get(k),o=m[r.platform];if(!o||Date.parse(r.asOf)<Date.parse(o.asOf))m[r.platform]=r;}
 return [...by.values()].filter(m=>m.PrizePicks&&m.Underdog).map(m=>({pp:m.PrizePicks,ud:m.Underdog}));
}
function study(grades){
 const ps=pairs(grades),cells=new Map(),cell=k=>cells.get(k)??cells.set(k,{pairs:0,same:0,differ:0,easy:[0,0],easyLowLine:[0,0],easyHighLine:[0,0],ppHigher:[0,0],udHigher:[0,0],gap:{}}).get(k);
 for(const {pp,ud} of ps)for(const k of ["all",pp.sport,pp.sport+"|"+pp.market]){const c=cell(k);c.pairs++;
  for(const [r,acc] of [[pp,c.ppHigher],[ud,c.udHigher]])if(r.outcome!=="tie"){acc[1]++;if(r.outcome==="higher")acc[0]++;}
  if(pp.line===ud.line){c.same++;continue;}c.differ++;const g=Math.abs(pp.line-ud.line);c.gap[g]=(c.gap[g]??0)+1;
  const low=pp.line<ud.line?pp:ud,high=low===pp?ud:pp;
  // Easier side on each platform: Higher at the lower line, Lower at the higher line (pushes excluded).
  if(low.outcome!=="tie"){c.easy[1]++;c.easyLowLine[1]++;if(low.outcome==="higher"){c.easy[0]++;c.easyLowLine[0]++;}}
  if(high.outcome!=="tie"){c.easy[1]++;c.easyHighLine[1]++;if(high.outcome==="lower"){c.easy[0]++;c.easyHighLine[0]++;}}}
 const out={};
 for(const [k,c] of [...cells].sort()){if(c.pairs<5)continue;out[k]={pairs:c.pairs,sameLine:c.same,differentLine:c.differ,gaps:c.gap,
  easierSide:rate(...c.easy),higherAtLowerLine:rate(...c.easyLowLine),lowerAtHigherLine:rate(...c.easyHighLine),
  lineCentrality:{prizePicksHigherShare:rate(...c.ppHigher),underdogHigherShare:rate(...c.udHigher)}};}
 return {pairs:ps.length,cells:out};
}
function report(grades,{generatedAt}){
 return {kind:"public_cross_platform_line_research_v1",generatedAt,researchOnly:true,modelApproved:false,paidRequests:0,
  method:"PrizePicks vs Underdog Standard lines on the same player, event, market and period; earliest frozen offer per platform; easier side = Higher on the lower line and Lower on the higher line; Wilson 95% intervals; pushes excluded from rates",
  caution:"Hit rates on easier sides are not payouts: each pick still pays at its own platform's terms. Small samples; prospective confirmation required.",
  ...study(grades)};
}
function validatePublic(x){if(x?.kind!=="public_cross_platform_line_research_v1"||x.modelApproved!==false||x.paidRequests!==0||/"(playerId|eventId|offerId|player|team)"/.test(JSON.stringify(x)))throw Error("cross_platform_contract");return true;}
module.exports={pairs,study,report,validatePublic,wilson};
