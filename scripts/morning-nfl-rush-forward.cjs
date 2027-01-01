"use strict";
const {archiveFrom,immutable,sha}=require("./morning-board-identity-join.cjs");
const {ROOT,readDocs,nflSeason}=require("./build-current-prop-nfl-rush-context.cjs");
const {build}=require("./build-current-prop-identity-context.cjs");
const {kickoff}=require("./collect-nfl-nws-weather.cjs");
const {parseCsv}=require("../src/nhl-approved-source-adapters.cjs");
const {valid:validWeather}=require("./morning-nfl-weather-paper.cjs");
const {scaleMass}=require("../src/morning-prop-market-history.cjs");
const exec=require("node:util").promisify(require("node:child_process").execFile);
const REV="nfl_rush_efficiency_forward_shadow_v1",dt=Date.parse,H=3600000,D=24*H,now=()=>new Date().toISOString();
const dig=x=>/^[a-f0-9]{64}$/.test(x??""),n=x=>Number.isSafeInteger(x),num=Number.isFinite;
const k=(...a)=>JSON.stringify(a),sum=(a,f)=>a.reduce((s,x)=>s+f(x),0),mean=(a,f)=>sum(a,f)/a.length;
const limit=(v,a,b)=>Math.min(b,Math.max(a,v));
const stable=t=>({JAC:"JAX",LA:"LAR",WSH:"WAS",AZ:"ARI"})[t]??t;
const teams=(a,b)=>[stable(a),stable(b)].sort().join("|"),bytes=x=>Buffer.from(JSON.stringify(x)+"\n"),json=b=>JSON.parse(b.toString());
const day=at=>"morning/nfl-rush-script-v1/"+at.slice(0,10);
const markets=new Set(["rushing_attempts","rushing_yards"]);
function scriptRows(raw,documents,events,at){
 const {headers,rows}=parseCsv(raw.toString());
 const fields=["season","game_type","week","game_id","gameday","gametime","home_team","away_team","home_score","away_score"];
 if(!fields.every(x=>headers.includes(x))||new Set(headers).size!==headers.length)throw Error("invalid_schedule_fields");
 const native=new Map(),conflicts=new Set(),results=new Map();
 for(const {doc} of documents)for(const g of doc.games??[])if(dt(doc.observedAt)<=dt(at)&&g.completedScoreObserved===true){
  const old=native.get(g.gameId);
  if(old&&(old.startAt!==g.startAt||teams(old.home,old.away)!==teams(g.home,g.away)))conflicts.add(g.gameId);
  native.set(g.gameId,g);
 }
 for(const row of rows){
  const o=Object.fromEntries(fields.map(x=>[x,row[headers.indexOf(x)]])),id=o.game_id,g=native.get(id);
  if(!["REG","WC","DIV","CON","SB"].includes(o.game_type)||!g||conflicts.has(id)||+o.season!==g.season||+o.week!==g.week||
   !/^\d{1,2}$/.test(o.home_score)||!/^\d{1,2}$/.test(o.away_score)||!(dt(g.startAt)<dt(at))||
   stable(o.home_team)!==stable(g.home)||stable(o.away_team)!==stable(g.away)||dt(kickoff(o))!==dt(g.startAt))continue;
  if(results.has(id))results.set(id,null);else results.set(id,{id,week:g.week,season:g.season,startAt:g.startAt,
   home:stable(g.home),away:stable(g.away),homeMargin:+o.home_score- +o.away_score});
 }
 const finals=[...results.values()].filter(Boolean).sort((a,b)=>dt(b.startAt)-dt(a.startAt)),out=[];
 for(const e of events){
  if(e.sport!=="NFL"||!(dt(e.observedAt)<=dt(at)&&dt(e.startAt)>dt(at)+900000&&dt(e.startAt)<=dt(at)+3*D)||e.teams?.length!==2)continue;
  const id=/^(20\d{2})_(\d{2})_/.exec(e.eventId??"");if(!id)continue;
  const [a,b]=e.teams.map(x=>stable(x.code)).sort();if(!a||!b||a===b)continue;
  const side=t=>finals.filter(g=>g.season===+id[1]&&g.week<+id[2]&&(g.home===t||g.away===t)).slice(0,8);
  const aa=side(a),bb=side(b);if(min(aa.length,bb.length)<5)continue;
  const avg=(arr,t)=>sum(arr,x=>(x.home===t?1:-1)*x.homeMargin)/(arr.length+4);
  const priorMargin=limit(avg(aa,a)-avg(bb,b),-14,14);
  out.push({eventId:e.eventId,teamA:a,teamB:b,startAt:e.startAt,priorMargin,sampleA:aa.length,sampleB:bb.length});
 }
 return out.filter(r=>out.filter(x=>x.eventId===r.eventId).length===1);
}
const min=Math.min;
async function collect(a,{clock=now,schedule=async()=>(await exec("curl",["-fsS","--max-time","25","--max-filesize","4000000",
 "https://raw.githubusercontent.com/nflverse/nfldata/master/data/games.csv"],{maxBuffer:4100000,encoding:"buffer"})).stdout,
 sources=at=>({documents:readDocs(ROOT,[nflSeason(at)-1,nflSeason(at)],{notAfter:at,allowMissing:true}),events:build(ROOT,at).events})}={}){
 const t=clock(),base=day(t);if(await a.read(base+"/receipt.json",{missingOk:true}))return {status:"existing_rush_script_packet"};
 const raw=await schedule(),{documents,events}=sources(t),rows=scriptRows(raw,documents,events,t);
 if(!rows.length)return {status:"no_eligible_pregame_rush_script_matches",games:0};
 const p=bytes({kind:"restricted_nfl_rush_script_v1",observedAt:t,scheduleHash:sha(raw),rows}),digest=sha(p);
 await immutable(a,base+"/"+digest+".json",p);
 const readbackAt=clock();if(!(dt(readbackAt)>=dt(t)))throw Error("invalid_script_clock");
 await immutable(a,base+"/receipt.json",bytes({kind:"nfl_rush_script_receipt_v1",digest,readbackAt}));
 return {status:"rush_script_readback_verified",games:rows.length,readbackAt,digest};
}
async function readScript(a,at){
 for(let i=0;i<=1;i++){
  const t=new Date(dt(at)-i*D).toISOString(),base=day(t),raw=await a.read(base+"/receipt.json",{missingOk:true});
  if(!raw)continue;
  const r=json(raw);if(r.kind!=="nfl_rush_script_receipt_v1"||!dig(r.digest)||!num(dt(r.readbackAt)))throw Error("invalid_script_receipt");
  if(dt(r.readbackAt)>dt(at))continue;
  const b=await a.read(base+"/"+r.digest+".json");
  if(!b||sha(b)!==r.digest)throw Error("invalid_script_digest");
  const p=json(b);if(p.kind!=="restricted_nfl_rush_script_v1"||!dig(p.scheduleHash)||day(p.observedAt)!==base||
   !(dt(p.observedAt)<=dt(r.readbackAt))||!Array.isArray(p.rows)||new Set(p.rows.map(x=>x.eventId)).size!==p.rows.length)
    throw Error("invalid_script_packet");
  if(dt(at)-dt(p.observedAt)>36*H)continue;
  return {...p,receipt:r.digest,readbackAt:r.readbackAt};
 }
 return null;
}
function findWeather(packets,o,at){
 const t=dt(at),rows=packets.flatMap(p=>dig(p.hash)&&dt(p.readbackAt)<=t?p.rows.filter(w=>validWeather(w)&&w.gameId===o.eventId&&
  dt(w.eventStartsAt)===dt(o.startAt)&&teams(w.team,w.opponent)===teams(o.team,o.opponent)&&
  dt(w.observedAt)<=dt(p.readbackAt)&&t-dt(w.issuedAt)<=24*H).map(w=>({w,p})):[])
  .sort((a,b)=>dt(b.w.issuedAt)-dt(a.w.issuedAt)||dt(b.p.readbackAt)-dt(a.p.readbackAt));
 if(!rows.length)return null;
 const {w,p}=rows[0];
 const wind=w.windMinMph>=20,wet=["rain","wintry"].includes(w.precipitationType)&&w.precipitationProbabilityPct>=70;
 const cold=w.temperatureF!==null&&w.temperatureF<=20;
 // Deliberately modest hypothesis for run-rate volume only, not fitted YPC.
 const windSignal=limit(((w.windMinMph+w.windMaxMph)/2-12)/18,0,1);
 const wetSignal=wet?(w.precipitationProbabilityPct-55)/45:0;
 const delta=limit(.02*windSignal+.012*wetSignal+(cold?.004:0),0,.03);
 return {packet:p.hash,knownThrough:p.readbackAt,issuedAt:w.issuedAt,severe:wind||wet||cold,
  highWind:wind,wet,cold,runRateDelta:delta};
}
function prepare(teamPacket,script,weather,hist,identities,at){
 const t=dt(at);
 if(!teamPacket||!script||![teamPacket.receipt,script.receipt].every(dig)||
  ![teamPacket.readbackAt,script.readbackAt].every(x=>dt(x)<=t))return ()=>null;
 const data=teamPacket.data,teamRows=new Map(),playerHist=new Map();
 for(const [id,start,sides,seen] of data.teamGames)if(dt(start)<dt(seen)&&dt(seen)<=t)for(const [tm,v] of sides)teamRows.set(k(id,tm),v[1]);
 for(const h of hist)if(h.sport==="NFL"&&markets.has(h.market)&&h.officialFinal===true&&n(h.value)&&
  dt(h.startAt)<dt(h.availableAt)&&dt(h.availableAt)<=t){
  const token=k(h.playerId,h.market),map=playerHist.get(token)??new Map(),p=map.get(h.eventId);
  if(!map.has(h.eventId))map.set(h.eventId,h);
  else if(!p||p.value!==h.value||dt(p.startAt)!==dt(h.startAt))map.set(h.eventId,null);
  playerHist.set(token,map);
 }
 const all=data.players.filter(r=>dt(r.start)<t&&Array.isArray(r.rush)&&sum(r.rush,a=>a[1])>0).sort((a,b)=>dt(b.start)-dt(a.start));
 return o=>{
  if(o.sport!=="NFL"||o.period!=="full_game"||!markets.has(o.market)||!num(o.line)||!(dt(o.startAt)>t+900000))return null;
  const tm=stable(o.team),opp=stable(o.opponent),games=all.filter(r=>r.id!==o.eventId);
  const identity=identities.filter(e=>e.sport==="NFL"&&e.eventId===o.eventId&&dt(e.startAt)===dt(o.startAt)&&dt(e.observedAt)<=t&&
   e.teams?.length===2&&teams(...e.teams.map(z=>z.code))===teams(tm,opp));
  const role=identity.length===1?identity[0].roster.filter(e=>e.playerId===o.playerId&&stable(e.team)===tm):[];
  if(role.length!==1||role[0].position!=="RB")return null; // No QB scrambles modeled as RB volume.
  const s=script.rows.find(x=>x.eventId===o.eventId&&dt(x.startAt)===dt(o.startAt)&&teams(x.teamA,x.teamB)===teams(tm,opp));
  if(!s||!num(s.priorMargin)||min(s.sampleA,s.sampleB)<5)return null;
  const own=games.filter(g=>g.team===tm).slice(0,8),def=games.filter(g=>g.opp===opp&&n(teamRows.get(k(g.id,g.team)))).slice(0,8);
  const league=games.filter(g=>g.opp!==opp&&n(teamRows.get(k(g.id,g.team))));
  const selected=own.filter(r=>r.rush.some(a=>a[0]===o.playerId));if(selected.length<5||def.length<5||league.length<24)return null;
  const p=playerHist.get(k(o.playerId,o.market)),yards=playerHist.get(k(o.playerId,"rushing_yards")),carries=playerHist.get(k(o.playerId,"rushing_attempts"));
  const exact=selected.filter(g=>{
   const a=carries?.get(g.id),b=yards?.get(g.id),official=g.rush.find(x=>x[0]===o.playerId)?.[1];
   return a?.value===official&&a.value>0&&n(b?.value)&&dt(a.startAt)===dt(g.start)&&dt(b.startAt)===dt(g.start);
  });
  const prior=[...(p?.values()??[])].filter(x=>x&&x.eventId!==o.eventId&&dt(x.startAt)<t).sort((a,b)=>dt(b.startAt)-dt(a.startAt)).slice(0,20);
  if(exact.length<5||prior.length<7)return null;
  const total=a=>sum(a,r=>sum(r.rush,x=>x[1]));
  const playerCarries=sum(exact,g=>carries.get(g.id).value),den=total(own);
  const share=playerCarries/den;if(playerCarries<25||!num(share)||share<=0||share>1)return null;
  const pace=mean(own,g=>g.pass+g.run),runRate=sum(own,g=>g.run)/sum(own,g=>g.pass+g.run);
  const margin=tm===s.teamA?s.priorMargin:-s.priorMargin;
  const scriptRate=limit(runRate+.003*margin,.22,.70);
  const incidental=limit((total(own)-sum(own,g=>g.run))/own.length,0,12);
  const expectedCarries=(pace*scriptRate+incidental)*share;
  const rate=a=>(sum(a,g=>teamRows.get(k(g.id,g.team)))+35*4.3)/(total(a)+35);
  const playerYpc=(sum(exact,g=>yards.get(g.id).value)+35*4.3)/(playerCarries+35);
  const oppYpc=rate(def),leagueYpc=rate(league);
  const scriptYpc=limit(playerYpc+.30*(oppYpc-leagueYpc)+.012*margin,1.5,7);
  const wx=findWeather(weather,o,at),wxCarries=wx?expectedCarries+pace*share*(limit(scriptRate+wx.runRateDelta,.22,.70)-scriptRate):null;
  const empirical=mean(prior,x=>x.value);if(!(empirical>0))return null;
  const prob=(count,ypc)=>scaleMass(prior,o.line,limit(count*(o.market==="rushing_yards"?ypc:1)/empirical,.65,1.35));
  return {revision:REV,knownThrough:new Date(Math.max(dt(teamPacket.readbackAt),dt(script.readbackAt),wx?dt(wx.knownThrough):0)).toISOString(),
   receipts:[teamPacket.receipt,script.receipt],approved:false,researchOnly:true,context:{pace,runRate,scriptRate,priorMargin:margin,
    playerShare:share,expectedCarries,playerYpc,oppYpc,leagueYpc,scriptYpc,historyGames:prior.length,efficiencyGames:exact.length,defenseGames:def.length},
   base:prob(expectedCarries,playerYpc),probability:prob(expectedCarries,scriptYpc),
   weather:wx?{...wx,expectedCarries:wxCarries,probability:prob(wxCarries,scriptYpc)}:null};
 };
}
if(require.main===module)(async()=>{
 const r=await collect(archiveFrom(process.env));console.log(JSON.stringify({...r,paidRequests:0,rawRowsPublished:0}));
})().catch(()=>{console.error("NFL rushing game-script input unavailable");process.exitCode=1;});
module.exports={REV,scriptRows,collect,readScript,prepare,findWeather};
