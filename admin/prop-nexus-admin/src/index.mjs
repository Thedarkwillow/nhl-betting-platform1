/**
 * Prop Nexus private admin console, v1 (read-only). Owner decision 2026-12-15: protected by Cloudflare Access.
 * Defense in depth: the Worker itself verifies the Access JWT (RS256, team certs, audience, expiry) and refuses
 * everything else, so the page stays private even if the Access application were removed. It holds no secrets
 * and makes no writes; it reads only counts-only status files already published in the public repository.
 */
export const RAW="https://raw.githubusercontent.com/Thedarkwillow/nhl-betting-platform1/main/";
export const FILES=Object.freeze({workflows:"data/roadmap-workflow-health.json",collection:"data/collection-health.json",qualification:"data/model-qualification.json"});
const b64u=s=>Uint8Array.from(atob(s.replace(/-/g,"+").replace(/_/g,"/").padEnd(Math.ceil(s.length/4)*4,"=")),c=>c.charCodeAt(0));
const json=s=>JSON.parse(new TextDecoder().decode(b64u(s)));
export const teamOk=t=>typeof t==="string"&&/^[a-z0-9-]{1,63}\.cloudflareaccess\.com$/.test(t);
let certCache=null;
async function certs(team,client){
 if(certCache&&certCache.team===team&&Date.now()-certCache.at<3600000)return certCache.keys;
 const r=await client("https://"+team+"/cdn-cgi/access/certs");
 if(!r?.ok)throw Error("certs_unavailable");
 const keys=(await r.json())?.keys;if(!Array.isArray(keys))throw Error("certs_invalid");
 certCache={team,at:Date.now(),keys};return keys;
}
export async function verifyAccess(request,env,{client=fetch,now=Date.now(),subtle=crypto.subtle}={}){
 const team=env?.ACCESS_TEAM_DOMAIN,aud=env?.ACCESS_AUD;
 if(!teamOk(team)||typeof aud!=="string"||!/^[0-9a-f]{32,128}$/.test(aud))return {ok:false,reason:"access_not_configured"};
 const token=request.headers.get("Cf-Access-Jwt-Assertion");
 if(!token)return {ok:false,reason:"missing_access_token"};
 const parts=token.split(".");if(parts.length!==3)return {ok:false,reason:"malformed_token"};
 let head,body;try{head=json(parts[0]);body=json(parts[1]);}catch{return {ok:false,reason:"malformed_token"};}
 if(head.alg!=="RS256"||typeof head.kid!=="string")return {ok:false,reason:"unsupported_token"};
 const jwk=(await certs(team,client)).find(k=>k.kid===head.kid&&k.kty==="RSA");
 if(!jwk)return {ok:false,reason:"unknown_key"};
 const key=await subtle.importKey("jwk",{kty:"RSA",n:jwk.n,e:jwk.e,alg:"RS256",ext:true},{name:"RSASSA-PKCS1-v1_5",hash:"SHA-256"},false,["verify"]);
 const good=await subtle.verify("RSASSA-PKCS1-v1_5",key,b64u(parts[2]),new TextEncoder().encode(parts[0]+"."+parts[1]));
 if(!good)return {ok:false,reason:"bad_signature"};
 const auds=Array.isArray(body.aud)?body.aud:[body.aud];
 if(!auds.includes(aud))return {ok:false,reason:"wrong_audience"};
 if(body.iss!=="https://"+team)return {ok:false,reason:"wrong_issuer"};
 if(!(Number(body.exp)*1000>now)||(body.nbf!==undefined&&Number(body.nbf)*1000>now+60000))return {ok:false,reason:"expired"};
 return {ok:true};
}
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#39;"})[c]);
const ago=(t,now)=>{const m=Math.round((now-Date.parse(t))/60000);return Number.isFinite(m)?(m<120?m+" min ago":Math.round(m/60)+" h ago"):"unknown";};
export function render({workflows,collection,qualification},now=Date.now()){
 const rows=Object.entries(workflows?.results??{}).map(([k,v])=>{const r=(v?.runs??[])[0];
  const c=r?(r.conclusion??r.status):"no runs";const cls=c==="success"?"ok":["failure","startup_failure","timed_out"].includes(c)?"bad":"warn";
  return "<tr><td>"+esc(k)+"</td><td class='"+cls+"'>"+esc(c)+"</td><td>"+esc(r?.event)+"</td><td>"+esc(r?ago(r.createdAt,now):"")+"</td></tr>";}).join("");
 const slots=Object.entries(collection?.slots??{}).map(([s,v])=>"<tr><td>"+esc(s)+" PT</td><td class='"+(String(v?.status).startsWith("verified")?"ok":"warn")+"'>"+esc(v?.status)+"</td><td>"+esc(v?.nhlOffers??"")+"</td><td>"+esc(v?.nflOffers??"")+"</td></tr>").join("");
 const q=qualification??{},qs=Array.isArray(q.qualifiedSlices)?q.qualifiedSlices.length:0,sl=Array.isArray(q.slices)?q.slices.length:0;
 return "<!doctype html><html lang=en><meta charset=utf-8><meta name=viewport content='width=device-width,initial-scale=1'><meta name=robots content=noindex><title>Prop Nexus admin</title>"+
 "<style>body{font:15px system-ui,sans-serif;margin:16px;max-width:900px;color:#1d2433}h1{font-size:20px}h2{font-size:16px;margin-top:24px}table{border-collapse:collapse;width:100%}td,th{padding:6px 8px;border-bottom:1px solid #e3e6eb;text-align:left}.ok{color:#17803d}.bad{color:#b42318;font-weight:600}.warn{color:#9a6700}small{color:#5b6475}</style>"+
 "<h1>Prop Nexus admin <small>read-only</small></h1><small>Rendered "+esc(new Date(now).toISOString())+". Sources: counts-only status files on main; no secrets, no writes.</small>"+
 "<h2>Workflow health <small>(file "+esc(workflows?.generatedAt?ago(workflows.generatedAt,now):"unavailable")+")</small></h2><table><tr><th>Lane</th><th>Latest</th><th>Trigger</th><th>Started</th></tr>"+(rows||"<tr><td colspan=4>unavailable</td></tr>")+"</table>"+
 "<h2>Morning captures "+esc(collection?.pacificDate??"")+"</h2><table><tr><th>Slot</th><th>Status</th><th>NHL offers</th><th>NFL offers</th></tr>"+(slots||"<tr><td colspan=4>unavailable</td></tr>")+"</table>"+
 "<h2>Qualification <small>(file "+esc(q.generatedAt?ago(q.generatedAt,now):"unavailable")+")</small></h2><table><tr><td>Model groups evaluated</td><td>"+sl+"</td></tr><tr><td>Independently qualified</td><td class='"+(qs?"ok":"warn")+"'>"+qs+"</td></tr></table></html>";
}
export default {
 async fetch(request,env){
  const sec={"Cache-Control":"no-store","X-Robots-Tag":"noindex","X-Frame-Options":"DENY","Referrer-Policy":"no-referrer","Content-Security-Policy":"default-src 'none'; style-src 'unsafe-inline'"};
  let auth;try{auth=await verifyAccess(request,env);}catch{auth={ok:false,reason:"access_check_failed"};}
  if(!auth.ok)return new Response("Forbidden: "+auth.reason+"\n",{status:403,headers:{...sec,"Content-Type":"text/plain"}});
  if(request.method!=="GET")return new Response("Method not allowed\n",{status:405,headers:sec});
  const load=async f=>{try{const r=await fetch(RAW+f,{cf:{cacheTtl:60}});return r.ok?await r.json():null;}catch{return null;}};
  const [workflows,collection,qualification]=await Promise.all(Object.values(FILES).map(load));
  return new Response(render({workflows,collection,qualification}),{headers:{...sec,"Content-Type":"text/html; charset=utf-8"}});
 }
};
