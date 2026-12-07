"use strict";
// One-shot, counts-only probe of which esports leagues the PrizePicks partner endpoint serves.
// Uses the same unauthenticated partner endpoint as the NHL/NFL collector. Never stores or prints rows,
// player names, offer ids or raw bodies. At most 1 + 8 requests, paced 3 s apart; never inside the morning windows.
const TITLES=[["CS2",/^(cs2|csgo|cs:?go|counter.?strike)/i],["Valorant",/^val(orant)?$/i],["Dota 2",/^dota ?2?$/i],["League of Legends",/^(lol|league of legends)$/i],["Call of Duty",/^(cod|call of duty)/i]];
const BASE="https://partner-api.prizepicks.com";
const pacific=t=>{const p=Object.fromEntries(new Intl.DateTimeFormat("en-US",{timeZone:"America/Los_Angeles",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(t).map(x=>[x.type,x.value]));return Number(p.hour)*60+Number(p.minute);};
const protectedWindow=t=>{const m=pacific(t);return (m>=350&&m<460)||(m>=530&&m<640);};
async function get(client,url){
 const r=await client(url,{headers:{Accept:"application/json","User-Agent":"NHL-NFL-private-research-collector/1.0"},signal:AbortSignal.timeout(30000)});
 return {status:r.status,doc:r.ok?await r.json():null};
}
function classify(leagues){
 const out=[];
 for(const l of leagues??[]){
  const name=String(l?.attributes?.name??l?.attributes?.league??"").trim();
  const title=TITLES.find(([,re])=>re.test(name));
  if(title)out.push({title:title[0],leagueName:name,leagueId:String(l.id),active:l?.attributes?.active??null,projectionsCount:Number.isInteger(l?.attributes?.projections_count)?l.attributes.projections_count:null});
 }
 return out;
}
async function probe({client=fetch,now=()=>new Date(),pause=ms=>new Promise(r=>setTimeout(r,ms))}={}){
 if(protectedWindow(now()))return {status:"skipped_protected_morning_window",requests:0};
 let requests=1;const l=await get(client,BASE+"/leagues");
 if(!l.doc)return {status:"leagues_unavailable",httpStatus:l.status,requests};
 const esports=classify(l.doc.data).slice(0,8);
 for(const e of esports){
  await pause(3000);requests++;
  const p=await get(client,BASE+"/projections?league_id="+encodeURIComponent(e.leagueId)+"&per_page=250&single_stat=true");
  e.httpStatus=p.status;
  e.projectionRows=Array.isArray(p.doc?.data)?p.doc.data.length:null;
  e.preGameRows=Array.isArray(p.doc?.data)?p.doc.data.filter(x=>x?.attributes?.status==="pre_game").length:null;
  e.statTypes=Array.isArray(p.doc?.data)?[...new Set(p.doc.data.map(x=>x?.attributes?.stat_type).filter(s=>typeof s==="string"))].sort().slice(0,30):[];
 }
 return {kind:"partner_esports_entitlement_probe_v1",status:"probed",leaguesListed:Array.isArray(l.doc.data)?l.doc.data.length:0,esports,requests,
  rowsStored:0,paidCredits:0,nativeOfferVerified:false};
}
if(require.main===module)probe().then(x=>console.log(JSON.stringify(x))).catch(()=>{console.error("Partner esports probe stopped safely");process.exitCode=1;});
module.exports={probe,classify,protectedWindow};
