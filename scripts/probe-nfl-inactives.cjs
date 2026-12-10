"use strict";
// Read-only probe: does ESPN's public NFL game summary carry game-day inactives? Counts and key names only;
// nothing archived, no player names printed. Used to verify a permitted inactives source before building on it.
const dates=(process.argv[2]??"").split(",").filter(x=>/^\d{8}$/.test(x));
(async()=>{
 const out={dates,events:0,summaries:0,keysWithInactive:{},statusCounts:{},topLevelKeys:{}};
 for(const d of dates){
  const sb=await (await fetch("https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard?dates="+d,{signal:AbortSignal.timeout(20000)})).json();
  for(const e of sb.events??[]){out.events++;
   const r=await fetch("https://site.api.espn.com/apis/site/v2/sports/football/nfl/summary?event="+e.id,{signal:AbortSignal.timeout(20000)});if(!r.ok)continue;out.summaries++;
   const j=await r.json();for(const k of Object.keys(j))out.topLevelKeys[k]=(out.topLevelKeys[k]??0)+1;
   const walk=(x,path)=>{if(Array.isArray(x)){x.forEach(y=>walk(y,path+"[]"));return;}if(!x||typeof x!=="object")return;
    for(const [k,v] of Object.entries(x)){const p=path+"."+k;if(/inactive/i.test(k))out.keysWithInactive[p]=(out.keysWithInactive[p]??0)+1;
     if(k==="status"&&typeof v==="string"&&/inactive|out|questionable|doubtful/i.test(v))out.statusCounts[path+"="+v]=(out.statusCounts[path+"="+v]??0)+1;
     if(typeof v==="string"&&/^inactive$/i.test(v))out.keysWithInactive[p+"=Inactive"]=(out.keysWithInactive[p+"=Inactive"]??0)+1;
     walk(v,p);}};
   walk(j,"");}}
 console.log(JSON.stringify(out));
})().catch(e=>{console.error(JSON.stringify({status:"probe_failed"}));process.exitCode=1;});
