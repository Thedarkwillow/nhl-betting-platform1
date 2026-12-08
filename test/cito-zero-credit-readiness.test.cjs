"use strict";
const t=require("node:test"),a=require("node:assert/strict"),{healthSummary,schema,run}=require("../scripts/cito-zero-credit-readiness.cjs");
t("healthy response only returns allowed plan and numeric quota",()=>{a.deepEqual(healthSummary({status:"healthy",key:{valid:true,tier:"FREE",secret:"never"},rateLimit:{monthly:{limit:500,used:5,remaining:495}}}),{keyValid:true,tier:"FREE",monthlyLimit:500,monthlyUsed:5,monthlyRemaining:495});a.equal(healthSummary({status:"healthy"}).keyValid,false);});
t("header rejects JSON and arbitrary values",()=>{a.deepEqual(schema("id,player_id,kills\nsecret,row,5"),["id","player_id","kills"]);a.throws(()=>schema('{"error":"not CSV"}'));});
t("only health receives credentials; no metered endpoints",async()=>{let n=0;const x=await run("fixture-key",async(url,opts)=>{n++;if(url.endsWith("/health")){a.equal(opts.headers["x-api-key"],"fixture-key");return new Response(JSON.stringify({status:"healthy",key:{valid:true,tier:"FREE"}}));}a.ok(url.includes("/exports/sample/"));a.equal(opts.headers["x-api-key"],undefined);return new Response("id,kills\nfixture,3");});a.equal(n,11);a.equal(x.documentedMeteredDataCalls,0);a.equal(x.previews.length,10);a.ok(!JSON.stringify(x).includes("fixture"));});

t("credential readiness cannot pass on public schema success alone",()=>{const {credentialReady}=require("../scripts/cito-zero-credit-readiness.cjs");a.equal(credentialReady({health:{configured:false,keyValid:false},previews:[{http:200}]}),false);a.equal(credentialReady({health:{configured:true,keyValid:false}}),false);a.equal(credentialReady({health:{configured:true,keyValid:true}}),true);});

t("existing CITO_API secret alias is accepted without exposing its value",()=>{const {configuredKey}=require("../scripts/cito-zero-credit-readiness.cjs");a.equal(configuredKey({CITO_API:"fixture-key"}),"fixture-key");a.equal(configuredKey({CITO_API_KEY:"canonical",CITO_API:"alias"}),"canonical");a.equal(configuredKey({CITO_KEY:"legacy"}),"legacy");a.equal(configuredKey({}),undefined);});

t("health shape keeps structure and status words but hides other strings",()=>{const {shapeOf}=require("../scripts/cito-zero-credit-readiness.cjs");
 a.deepEqual(shapeOf({status:"healthy",key:{valid:false,id:"sk_live_secret",tier:"FREE"},rateLimit:{monthly:{limit:500}}}),{status:"healthy",key:{valid:false,id:"string",tier:"FREE"},rateLimit:{monthly:{limit:500}}});});

t("documented auth forms are tried in order until one confirms the key",async()=>{const forms=[];
 const x=await run("fixture-key",async(url,opts)=>{if(/\/health$/.test(url)){forms.push(opts.headers.Authorization?"bearer":"x-api-key");const ok=!!opts.headers.Authorization;return new Response(JSON.stringify(ok?{status:"healthy",key:{valid:true,tier:"FREE"},rateLimit:{monthly:{limit:500,used:0,remaining:500}}}:{status:"healthy"}),{status:200});}return new Response("id,name\n1,x",{status:200});});
 a.deepEqual(forms,["x-api-key","bearer"]);a.equal(x.health.keyValid,true);a.equal(x.health.authForm,"bearer /api/v1");a.equal(x.health.monthlyLimit,500);});
