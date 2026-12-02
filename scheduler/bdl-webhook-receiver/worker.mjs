import {Buffer} from "node:buffer";
import inbox from "../../src/bdl-webhook-inbox.cjs";
const {receive}=inbox;
const cutoff=Date.parse("2026-12-07T08:00:00Z");
export const types=["nba.game.started","nba.game.ended","nhl.game.started","nhl.game.ended","nfl.game.started","nfl.game.ended"];
const base="morning/bdl-webhooks/v1/";
const json=(status,body)=>Response.json(body,{status,headers:{"Cache-Control":"no-store"}});
export async function handle(req,env,clock=Date.now){
 const u=new URL(req.url),stop=Math.min(cutoff,Date.parse(env.BDL_STOP_AT??""));
 if(u.pathname==="/health"&&req.method==="GET")return json(200,{service:"bdl-receiver-v1",accepting:Number.isFinite(stop)&&clock()<stop&&!!env.BDL_SIGNING_SECRET&&!!env.ARCHIVE});
 if(u.pathname!=="/webhooks/bdl"||req.method!=="POST")return json(404,{ok:false});
 if(!Number.isFinite(stop)||clock()>=stop)return json(410,{ok:false});
 if(!env.ARCHIVE||typeof env.BDL_SIGNING_SECRET!=="string")return json(503,{ok:false});
 if(!req.headers.get("content-type")?.toLowerCase().startsWith("application/json")||!req.body)return json(400,{ok:false});
 let raw;try{const reader=req.body.getReader(),chunks=[];let n=0;for(;;){const {done,value}=await reader.read();if(done)break;n+=value.length;if(n>1000000){await reader.cancel();return json(413,{ok:false});}chunks.push(Buffer.from(value));}raw=Buffer.concat(chunks);}catch{return json(400,{ok:false});}
 let doc;try{doc=JSON.parse(raw);}catch{return json(400,{ok:false});}
 const type=doc?.type??doc?.event_type;
 if(!types.includes(type)&&!(type==="test"&&doc.sport==="test"))return json(400,{ok:false});
 if(doc?.type&&doc?.event_type&&doc.type!==doc.event_type)return json(400,{ok:false});
 const archive={putIfAbsent:async(k,v)=>!!(await env.ARCHIVE.put(k,v,{onlyIf:{etagDoesNotMatch:"*"}})),read:async k=>{const x=await env.ARCHIVE.get(k);return x?Buffer.from(await x.arrayBuffer()):null;}};
 const result=await receive({raw,headers:req.headers,secret:env.BDL_SIGNING_SECRET,archive,clock});
 if(result.status!==200)return json(result.status,{ok:false});
 if(type==="test"){
  const key=base+"provider-test-receipt.json";
  const receipt=Buffer.from(JSON.stringify({kind:"bdl_signed_test_v1",receiptDigest:result.receiptDigest,observedAt:new Date(clock()).toISOString(),syntheticProviderTest:true,gradingTriggered:false})+"\n");
  try{await archive.putIfAbsent(key,receipt);const b=await archive.read(key);const v=b&&JSON.parse(b);if(v?.kind!=="bdl_signed_test_v1"||!await archive.read(base+v.receiptDigest+".json"))return json(503,{ok:false});}catch{return json(503,{ok:false});}
 }
 return json(200,{ok:true,duplicate:result.duplicate});
}
export default {fetch(req,env){return handle(req,env);}};
