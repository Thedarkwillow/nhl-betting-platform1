"use strict";
// Append-only terminal row receipts. A pending sibling cannot suppress an exact,
// independently resolved grade. No new network or qualification policy.
const {createHash}=require("node:crypto");
const hash=x=>createHash("sha256").update(x).digest("hex"),dt=Date.parse;
const idOK=x=>typeof x==="string"&&x.trim().length>0||Number.isSafeInteger(x);
const key=(base,forecastKey,id)=>base+"/grades/partial/"+hash(forecastKey).slice(0,32)+"/"+hash(JSON.stringify(id))+".json";
const sourceFor={DOTA2:["offerId","opendota"],CS2:["offerKey","kaggle:ektarr/counter-strike-pro-matches"]};
function identity(sport,row){
 const [id]=sourceFor[sport]??[];
 if(!id||!idOK(row[id])||!Number.isFinite(row.line)||!Number.isFinite(dt(row.startAt))||typeof row.market!=="string"||!Array.isArray(row.maps)||!row.maps.length||row.maps.some(x=>!Number.isSafeInteger(x)||x<1)||new Set(row.maps).size!==row.maps.length)return null;
 const player=sport==="DOTA2"?row.accountId:row.bp?.playerId,event=sport==="DOTA2"?row.providerEventId:row.providerGameId;
 if(!idOK(player)||!idOK(event))return null;
 return {id:row[id],player,event,line:row.line,market:row.market,maps:row.maps,startAt:row.startAt,tier:row.tier??null};
}
function valid({sport,forecastKey,raw,row,receipt,now}){
 const ident=identity(sport,row),[id,source]=sourceFor[sport]??[],g=receipt?.result,digest=hash(raw);
 return Boolean(ident&&forecastKey.endsWith("-"+digest.slice(0,24)+".json")&&receipt?.kind==="restricted_esports_grade_row_v1"&&receipt.sport===sport&&receipt.forecastKey===forecastKey&&receipt.forecastSha256===digest&&JSON.stringify(receipt.identity)===JSON.stringify(ident)&&dt(ident.startAt)<dt(receipt.gradedAt)&&dt(receipt.gradedAt)<=now&&g?.[id]===ident.id&&g.status==="graded"&&g.source===source&&Number.isFinite(g.actual)&&g.outcome===(g.actual>row.line?"higher":g.actual<row.line?"lower":"push")&&dt(g.resolvedAt)===dt(receipt.gradedAt));
}
async function read(a,{base,sport,forecastKey,raw,row,now}){
 const ident=identity(sport,row);if(!ident)return null;
 const b=await a.read(key(base,forecastKey,ident.id),{missingOk:true});if(!b)return null;
 const receipt=JSON.parse(b.toString());if(!valid({sport,forecastKey,raw,row,receipt,now}))throw Error("esports_grade_row_invalid");return receipt;
}
async function write(a,{base,sport,forecastKey,raw,row,result,gradedAt}){
 const ident=identity(sport,row);if(!ident)return false;
 const receipt={kind:"restricted_esports_grade_row_v1",sport,forecastKey,forecastSha256:hash(raw),identity:ident,gradedAt,result};
 if(!valid({sport,forecastKey,raw,row,receipt,now:dt(gradedAt)}))throw Error("esports_grade_row_invalid");
 const bytes=Buffer.from(JSON.stringify(receipt)+"\n"),k=key(base,forecastKey,ident.id);
 const written=await a.putIfAbsent(k,bytes),got=await read(a,{base,sport,forecastKey,raw,row,now:dt(gradedAt)});
 if(!got||got.result.actual!==result.actual||got.result.outcome!==result.outcome||got.result.source!==result.source)throw Error("esports_grade_row_conflict");
 if(written&&!bytes.equals(Buffer.from(await a.read(k))))throw Error("esports_grade_row_readback");
 return written;
}
module.exports={read,write,key,identity};
