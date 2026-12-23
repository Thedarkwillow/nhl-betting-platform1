"use strict";
// Independent official scorer gamebooks; only positive quarter participation
// and reconciled final-box identities, no platform settlement assumption.
const fs=require("node:fs"),path=require("node:path"),{execFileSync}=require("node:child_process");
const {sha}=require("./morning-board-identity-join.cjs");
const {sourceUrl,sections,calculate}=require("./nba-official-gamebook-periods.cjs");
const {save}=require("./independent-traditional-history-recovery.cjs");
const dt=Date.parse,dir="research/independent-traditional-history/nba-periods",native="research/pickfinder-public-validation-v1/nba-final-history";
const hash=x=>/^[a-f0-9]{64}$/.test(x??"");
const HOLD_MS=86400000,ATTEMPT="independent_nba_quarter_attempt_v1",SOURCE="NBA official scorer game book";
const attemptKey=(eventId,startAt,url)=>[String(eventId),dt(startAt),url].join("|");
const actualPdfRejection=x=>typeof x==="string"&&/^unreconciled:[a-z0-9_:]+$/.test(x);
const decodePdfDefault=b=>execFileSync("pdftotext",["-layout","-","-"],{input:b,encoding:"utf8",timeout:6000,maxBuffer:2e6});
function rowsFromBook(d,text,why={}){
 const no=k=>{why.reason=k;return [];};
 if(d?.kind!=="nba_official_web_final_history_v1"||d.source!=="nba.com official game box score"||d.officialFinalClockVerified!==true||!hash(d.sourceResponseSha256)||!Array.isArray(d.rows))return no("native_record_invalid");
 const rows=d.rows.filter(p=>p.appeared===true&&p.identityVerified===true&&p.officialGameFinalVerified===true&&p.gameId===d.gameId&&typeof p.home==="boolean"&&Number.isSafeInteger(p.playerId));
 const dates=new Set(rows.map(p=>p.gameDate));if(dates.size!==1)return no("native_dates_"+dates.size);
 const date=[...dates][0],sw={},parsed=sections(text,date,sw);if(!parsed){why.header=sw.header;why.unknownScopes=sw.unknownScopes;why.tableLine=sw.tableLine;return no(/\S/.test(text)?"sections:"+(sw.reason??"no_scorer_report_pages"):"gamebook_text_empty");}
 const out=[];
 for(const side of ["home","away"]){
  const rs=rows.filter(p=>p.home===(side==="home")),t=parsed.final[side].total;
  if(rs.length<5)return no("native_"+side+"_players_"+rs.length);
  const bad=["points","rebounds","assists","steals","blocks","threePointersMade"].find(k=>rs.reduce((n,p)=>n+p[k],0)!==t?.[k]);if(bad)return no("total_mismatch_"+bad);
  for(const p of rs){const q=calculate(parsed,p,"1st_quarter_player_points");if(!q)continue;out.push({playerId:String(p.playerId),team:p.team,opponent:p.opponent,seconds:q.seconds,stats:{points_q1:q.stats.points,rebounds_q1:q.stats.rebounds,assists_q1:q.stats.assists}});}
 }
 if(!out.length)return no("no_quarter_participation");
 return out;
}
async function run(root,{client=fetch,now=()=>new Date().toISOString(),decodePdf=decodePdfDefault}={}){
 const at=now(),folder=path.join(root,native),known=new Set(),targets=[],failures={},attempts=[];let requests=0,rows=0,games=0,headerSample=null,heldTargets=0,duplicateTargets=0,attemptReceipts=0;
 const fdir=path.join(root,dir);
 if(fs.existsSync(fdir))for(const f of fs.readdirSync(fdir)){if(!hash(f.slice(0,-5)))continue;const raw=fs.readFileSync(path.join(fdir,f));if(sha(raw)!==f.slice(0,-5))throw Error("quarter_digest");const d=JSON.parse(raw);if(d.kind==="independent_nba_quarter_facts_v1")known.add(String(d.eventId));else if(d.kind===ATTEMPT)attempts.push(d);}
 for(const f of fs.readdirSync(folder)){if(!hash(f.slice(0,-5)))continue;const raw=fs.readFileSync(path.join(folder,f));if(sha(raw)!==f.slice(0,-5))continue;const d=JSON.parse(raw);if(d.kind!=="nba_official_web_final_history_v1"||!d.officialFinalClockVerified||dt(d.capturedAt)>dt(at)||!String(d.gameId).padStart(10,"0").startsWith("002")||known.has(String(d.gameId)))continue;
  const h=d.rows.find(p=>p.home===true),a=d.rows.find(p=>p.home===false);if(!h||!a||h.team!==a.opponent||a.team!==h.opponent||h.gameDate!==a.gameDate)continue;const url=sourceUrl(h.gameDate,a.team,h.team);if(url)targets.push({d,url,digest:sha(raw),key:attemptKey(d.gameId,d.startAt,url)});}
 // A rejection is a source attempt, not a quarter statistic. Only exact immutable
 // receipts for a real bounded PDF response can hold the same event/clock/URL.
 // Keep a corrected native document eligible after the finite source hold expires.
 const byDigest=new Map(targets.map(t=>[t.digest,t])),held=new Set();
 for(const a of attempts){
  const t=byDigest.get(a.nativeDigest),observed=dt(a.observedAt);
  if(!t||a.source!==SOURCE||!hash(a.sourceDigest)||a.modelApproved!==false||Object.hasOwn(a,"rows")||
   !actualPdfRejection(a.reason)||a.eventId!==String(t.d.gameId)||dt(a.startAt)!==dt(t.d.startAt)||a.sourceUrl!==t.url||
   !(dt(t.d.startAt)<dt(t.d.capturedAt)&&dt(t.d.capturedAt)<=observed&&observed<=dt(at)&&dt(at)-observed<HOLD_MS))continue;
  held.add(t.key);
 }
 targets.sort((a,b)=>dt(b.d.startAt)-dt(a.d.startAt)||dt(b.d.capturedAt)-dt(a.d.capturedAt)||a.digest.localeCompare(b.digest));
 const unique=[],seen=new Set();
 for(const t of targets){if(seen.has(t.key)){duplicateTargets++;continue;}seen.add(t.key);if(held.has(t.key)){heldTargets++;continue;}unique.push(t);}
 for(const t of unique){if(requests>=12||games>=8)break;if(known.has(String(t.d.gameId)))continue;requests++;
  try{const r=await client(t.url,{redirect:"error",signal:AbortSignal.timeout(15000),headers:{Accept:"application/pdf"}});if(!r.ok){failures["http_"+r.status]=(failures["http_"+r.status]??0)+1;if([401,403,429].includes(r.status))break;continue;}const b=Buffer.from(await r.arrayBuffer());if(b.length>3e6||b.subarray(0,5).toString()!=="%PDF-")throw Error("invalid_pdf");
   const text=decodePdf(b),why={},rws=rowsFromBook(t.d,text,why);if(!rws.length){const k="unreconciled:"+(why.reason??"unknown");failures[k]=(failures[k]??0)+1;if(why.header&&!headerSample)headerSample={header:why.header,unknownScopes:why.unknownScopes??[],tableLine:why.tableLine??null};const observedAt=now();if(actualPdfRejection(k)&&dt(t.d.startAt)<dt(t.d.capturedAt)&&dt(t.d.capturedAt)<=dt(observedAt)&&dt(at)<=dt(observedAt)){save(root,dir,{kind:ATTEMPT,source:SOURCE,sourceUrl:t.url,sourceDigest:sha(b),nativeDigest:t.digest,eventId:String(t.d.gameId),startAt:t.d.startAt,observedAt,reason:k,modelApproved:false});attemptReceipts++;}continue;}
   save(root,dir,{kind:"independent_nba_quarter_facts_v1",source:"NBA official scorer game book",sourceUrl:t.url,sourceDigest:sha(b),nativeDigest:t.digest,eventId:String(t.d.gameId),startAt:t.d.startAt,observedAt:now(),period:"q1",rows:rws,modelApproved:false});known.add(String(t.d.gameId));games++;rows+=rws.length;
  }catch(e){const k=["invalid_pdf","unreconciled_gamebook"].includes(e.message)?e.message:"source_or_parser_unavailable";failures[k]=(failures[k]??0)+1;}
 }
 return {kind:"independent_nba_quarter_history_report_v1",requests,games,rows,failures,headerSample,heldTargets,duplicateTargets,attemptReceipts,paidRequests:0,rawRowsPublished:0,modelApproved:false};
}
if(require.main===module)run(process.cwd()).then(r=>console.log(JSON.stringify(r))).catch(()=>{console.error("NBA quarter source unverified");process.exitCode=1;});
module.exports={run,rowsFromBook};
