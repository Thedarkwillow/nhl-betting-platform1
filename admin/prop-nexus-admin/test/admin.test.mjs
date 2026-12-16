import test from "node:test";
import assert from "node:assert/strict";
import {verifyAccess,render,teamOk} from "../src/index.mjs";
import worker from "../src/index.mjs";
const {subtle}=globalThis.crypto;
const b64u=b=>Buffer.from(b).toString("base64url");
const team="fixture-team.cloudflareaccess.com",aud="a".repeat(64);
const pair=await subtle.generateKey({name:"RSASSA-PKCS1-v1_5",modulusLength:2048,publicExponent:new Uint8Array([1,0,1]),hash:"SHA-256"},true,["sign","verify"]);
const jwk={...(await subtle.exportKey("jwk",pair.publicKey)),kid:"k1"};
const certsClient=async url=>{assert.equal(url,"https://"+team+"/cdn-cgi/access/certs");return {ok:true,json:async()=>({keys:[jwk]})};};
async function token(claims,{kid="k1",key=pair.privateKey}={}){
 const h=b64u(JSON.stringify({alg:"RS256",kid})),p=b64u(JSON.stringify(claims));
 const sig=await subtle.sign("RSASSA-PKCS1-v1_5",key,new TextEncoder().encode(h+"."+p));
 return h+"."+p+"."+b64u(sig);
}
const req=t=>new Request("https://admin.example/",{headers:t?{"Cf-Access-Jwt-Assertion":t}:{}});
const env={ACCESS_TEAM_DOMAIN:team,ACCESS_AUD:aud};
const now=Date.parse("2026-12-16T01:00:00Z"),good={aud:[aud],iss:"https://"+team,exp:now/1000+600};
test("fails closed until Access is configured, and without a token",async()=>{
 assert.equal((await verifyAccess(req(await token(good)),{ACCESS_TEAM_DOMAIN:"",ACCESS_AUD:""},{client:certsClient,now})).reason,"access_not_configured");
 assert.equal((await verifyAccess(req(await token(good)),{ACCESS_TEAM_DOMAIN:"evil.example.com",ACCESS_AUD:aud},{client:certsClient,now})).reason,"access_not_configured");
 assert.equal((await verifyAccess(req(null),env,{client:certsClient,now})).reason,"missing_access_token");
 assert.equal(teamOk(team),true);
 const res=await worker.fetch(req(null),{});assert.equal(res.status,403);assert.equal(res.headers.get("Cache-Control"),"no-store");
});
test("accepts only a correctly signed, unexpired token for this audience and team",async()=>{
 assert.deepEqual(await verifyAccess(req(await token(good)),env,{client:certsClient,now}),{ok:true});
 assert.equal((await verifyAccess(req(await token({...good,aud:["b".repeat(64)]})),env,{client:certsClient,now})).reason,"wrong_audience");
 assert.equal((await verifyAccess(req(await token({...good,iss:"https://other.cloudflareaccess.com"})),env,{client:certsClient,now})).reason,"wrong_issuer");
 assert.equal((await verifyAccess(req(await token({...good,exp:now/1000-1})),env,{client:certsClient,now})).reason,"expired");
 assert.equal((await verifyAccess(req(await token(good,{kid:"nope"})),env,{client:certsClient,now})).reason,"unknown_key");
 const other=await subtle.generateKey({name:"RSASSA-PKCS1-v1_5",modulusLength:2048,publicExponent:new Uint8Array([1,0,1]),hash:"SHA-256"},true,["sign","verify"]);
 assert.equal((await verifyAccess(req(await token(good,{key:other.privateKey})),env,{client:certsClient,now})).reason,"bad_signature");
 const t=await token(good),[h,p,s]=t.split(".");
 assert.equal((await verifyAccess(req(h+"."+b64u(JSON.stringify({...good,aud:[aud,"x"]}))+"."+s),env,{client:certsClient,now})).reason,"bad_signature");
 assert.equal((await verifyAccess(req("x.y"),env,{client:certsClient,now})).reason,"malformed_token");
});
test("render escapes values and shows counts only",()=>{
 const html=render({workflows:{generatedAt:"2026-12-16T00:50:00Z",results:{nhlCapture:{runs:[{conclusion:"failure",event:"schedule",createdAt:"2026-12-16T00:30:00Z"}]},"<x>":{runs:[]}}},collection:{pacificDate:"2026-12-15",slots:{"06:00":{status:"verified_full_capture",nhlOffers:12,nflOffers:3}}},qualification:{slices:[1,2,3],qualifiedSlices:[]}},now);
 assert.match(html,/class='bad'>failure/);assert.match(html,/&lt;x&gt;/);assert.doesNotMatch(html,/<x>/);
 assert.match(html,/Model groups evaluated<\/td><td>3/);assert.match(html,/Independently qualified<\/td><td class='warn'>0/);
 assert.match(html,/noindex/);
 const empty=render({},now);assert.match(empty,/unavailable/);
});
