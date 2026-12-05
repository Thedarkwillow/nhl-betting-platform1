"use strict";
const fs=require("node:fs");
const REPO="Thedarkwillow/nhl-betting-platform1",OWNER="Thedarkwillow";
const commands=new Map([["Board request: ALL Both",{sport:"ALL",platform:"Both"}],["Board request: NBA Both",{sport:"NBA",platform:"Both"}],["Board request: NHL Both",{sport:"NHL",platform:"Both"}],["Board request: NFL Both",{sport:"NFL",platform:"Both"}],["Board request: dispatch check",{check:true}]]);
function command(event,env){
 const i=event?.issue,c=commands.get(i?.title);
 if(env.GITHUB_EVENT_NAME!=="issues"||env.GITHUB_REF!=="refs/heads/main"||env.GITHUB_RUN_ATTEMPT!=="1"||event?.action!=="opened"||event.repository?.full_name!==REPO||event.sender?.login!==OWNER||i?.user?.login!==OWNER||i?.author_association!=="OWNER"||i.pull_request||i.body!=="Owner-approved board research request; no new subscriptions."||!Number.isSafeInteger(i.number)||!c)return null;
 return c;
}
async function dispatch(event,env,client=fetch){
 const c=command(event,env);if(!c)return {status:"not_authorized",providerRequests:0};
 const token=env.PUBLIC_GITHUB_DISPATCH_TOKEN;if(!token)throw Error("dispatch credential unavailable");
 const url="https://api.github.com/repos/"+REPO+"/actions/workflows/manual-multisport-archive-capture.yml";
 const headers={Authorization:"Bearer "+token,Accept:"application/vnd.github+json","X-GitHub-Api-Version":"2022-11-28","User-Agent":"owner-board-request/1.0"};
 if(c.check){const x=await client(url,{headers,redirect:"error",signal:AbortSignal.timeout(15000)});if(!x.ok)throw Error("dispatch preflight unavailable");const d=await x.json();return {status:d.state==="active"?"active_workflow_read_verified":"workflow_not_active",providerRequests:0};}
 const x=await client(url+"/dispatches",{method:"POST",headers:{...headers,"Content-Type":"application/json"},redirect:"error",signal:AbortSignal.timeout(15000),body:JSON.stringify({ref:"main",inputs:{approved:"true",sport:c.sport,platform:c.platform}})});
 if(![200,204].includes(x.status))throw Error("dispatch refused HTTP "+x.status);
 return {status:"dispatch_accepted_not_capture_verified",providerRequests:0,sport:c.sport,platform:c.platform,issue:event.issue.number};
}
if(require.main===module)dispatch(JSON.parse(fs.readFileSync(process.env.GITHUB_EVENT_PATH,"utf8")),process.env).then(x=>console.log(JSON.stringify(x))).catch(()=>{console.error("Owner board dispatch failed closed");process.exitCode=1;});
module.exports={command,dispatch};
