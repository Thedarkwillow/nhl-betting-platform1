(function(root){
'use strict';
const number=(x,label)=>{
 if((typeof x!=='string'&&typeof x!=='number')||String(x).trim()===''||!Number.isFinite(Number(x)))throw Error('Enter a valid '+label+'.');
 return Number(x);
};
function decimal(x){
 const s=String(x??'').trim();
 if(!/^[+-]?\d+(?:\.\d+)?$/.test(s))throw Error('Use decimal odds or signed American odds.');
 const n=number(s,'odds');
 if(/^[+-]/.test(s)){
  if(!Number.isSafeInteger(n)||Math.abs(n)<100)throw Error('American odds must be a signed integer of at least 100 in magnitude.');
  return n>0?1+n/100:1+100/(-n);
 }
 if(n<=1)throw Error('Decimal odds must be above 1.');
 return n;
}
function fairEstimate(a,b,offered){
 const probabilities=[1/decimal(a),1/decimal(b)],sum=probabilities[0]+probabilities[1];
 const p=probabilities[0]/sum,x=decimal(offered);
 return {fair:p,oppositeFair:1-p,margin:sum-1,breakEven:1/x,expectedReturn:p*x-1};
}
function total(x){
 const n=number(x,'stake');
 if(n<=0||n>1e8||Math.abs(n*100-Math.round(n*100))>1e-5)throw Error('Use a positive stake with at most two decimal places, up to 100 million.');
 return n;
}
function pairedReturns(a,b,stake){
 const x=decimal(a),y=decimal(b),s=total(stake);
 const aStake=Math.round(s*y/(x+y)*100)/100,bStake=Math.round((s-aStake)*100)/100;
 if(aStake<=0||bStake<=0)throw Error('Each side must have at least a cent.');
 return {aStake,bStake,aOnly:aStake*x-s,bOnly:bStake*y-s,bothWin:aStake*x+bStake*y-s,minimum:Math.min(aStake*x-s,bStake*y-s)};
}
function middle(lo,hi,a,b,stake){
 const l=number(lo,'over threshold'),h=number(hi,'under threshold');
 const half=n=>n>=0&&n<=1e6&&n%1===0.5;
 if(!half(l)||!half(h)||h-l<1)throw Error('Use overlapping half-point thresholds for an integer stat, with the Over threshold lower than Under.');
 return {...pairedReturns(a,b,stake),winFrom:Math.ceil(l),winThrough:Math.floor(h)};
}
function payout(stake,multiplier){
 const s=total(stake),m=number(multiplier,'return multiplier');
 if(m<0||m>1e5)throw Error('Enter a gross-return multiplier from 0 to 100,000.');
 return {gross:s*m,net:s*(m-1)};
}
function movement(d){
 const time=x=>typeof x==='string'?Date.parse(x):NaN;
 if(d?.kind!=='public_safe_nhl_nfl_board_line_movement_counts_v1'||d?.originalOffersFromPartnerSourceNotVerifiedPrizePicksApp!==true||
    d?.removedOfferNotProvenByMissingSourceID!==true||d.rawLinesPublished!==0)throw Error('Movement evidence unavailable.');
 const a=time(d.earlierCaptureAt),b=time(d.laterCaptureAt),g=time(d.generatedAt);
 if(![a,b,g].every(Number.isFinite)||a>=b||b>g)throw Error('Invalid archive clocks.');
 const keys=['firstObserved','secondObserved','newSourceOfferIDs','existingLineChanged','noLongerSeenSourceIDsUnverified'];
 return {earlier:d.earlierCaptureAt,later:d.laterCaptureAt,rows:['NHL','NFL'].map(sport=>{
  const s=d.sports?.[sport];
  if(!s||keys.some(k=>!Number.isSafeInteger(s[k])||s[k]<0)||s.newSourceOfferIDs>s.secondObserved||
    s.existingLineChanged>Math.min(s.firstObserved,s.secondObserved)||s.noLongerSeenSourceIDsUnverified>s.firstObserved)throw Error('Invalid archive counts.');
  return [sport,...keys.map(k=>s[k])];
 })};
}
const api={decimal,fairEstimate,pairedReturns,middle,payout,movement};
if(typeof module==='object'&&module.exports)module.exports=api;
if(!root?.document)return;
const doc=root.document,container=doc.getElementById('independent-research');
if(!container)return;
const pct=x=>(x*100).toFixed(2)+'%';
const money=x=>x.toLocaleString('en-US',{maximumFractionDigits:2,minimumFractionDigits:2});
const outcomes=r=>'Side A stake '+money(r.aStake)+' · Side B stake '+money(r.bStake)+' · Net if only A wins '+money(r.aOnly)+' · Net if only B wins '+money(r.bOnly);
const calculators={
 ev:v=>{const r=fairEstimate(v.a,v.b,v.offer);return 'Fair estimate '+pct(r.fair)+' · Break-even '+pct(r.breakEven)+' · Estimated net return '+pct(r.expectedReturn)+' · Reference overround '+pct(r.margin);},
 paired:v=>{const r=pairedReturns(v.a,v.b,v.stake);return outcomes(r)+' · Lower of the two net outcomes '+money(r.minimum);},
 middle:v=>{const r=middle(v.lo,v.hi,v.a,v.b,v.stake);return outcomes(r)+' · Both win at '+r.winFrom+'–'+r.winThrough+' · Net if both win '+money(r.bothWin);},
 payout:v=>{const r=payout(v.stake,v.multiplier);return 'Gross return '+money(r.gross)+' · Net return '+money(r.net);}
};
for(const form of container.querySelectorAll('form[data-research-calc]'))form.addEventListener('submit',e=>{
 e.preventDefault();
 const target=form.querySelector('output');
 try{target.textContent=calculators[form.dataset.researchCalc](Object.fromEntries(new FormData(form)));}
 catch(err){target.textContent=err.message;}
});
const status=container.querySelector('[data-rp-movement-state]'),tbody=container.querySelector('[data-rp-movement-rows]');
const pacific=new Intl.DateTimeFormat('en-US',{timeZone:'America/Los_Angeles',dateStyle:'medium',timeStyle:'short'});
root.fetch('./data/source-line-movement.json',{cache:'no-cache'}).then(r=>{
 if(!r.ok)throw Error('Published archive unavailable.');
 return r.json();
}).then(d=>{
 const v=movement(d);
 status.textContent='Historical partner-source observations · '+pacific.format(new Date(v.earlier))+' to '+pacific.format(new Date(v.later))+' Pacific. Not live availability or proof of removal.';
 for(const row of v.rows){
  const tr=doc.createElement('tr');
  row.forEach((v,i)=>{const cell=doc.createElement(i?'td':'th');if(!i)cell.scope='row';cell.textContent=String(v);tr.append(cell);});
  tbody.append(tr);
 }
 tbody.closest('table').hidden=false;
}).catch(()=>{status.textContent='Published movement evidence is unavailable.';});
})(typeof window==='object'?window:null);
