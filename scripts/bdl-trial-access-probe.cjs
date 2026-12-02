"use strict";
const {setTimeout:pause}=require("node:timers/promises");
const {createHash}=require("node:crypto");
const targets=[
 ["nba_shots","/nba/v1/shot_charts?game_ids[]=21717855&per_page=1",["game_id","player_id","team_id","made","shot_value","coordinate_x","coordinate_y"]],
 ["nba_lineups","/nba/v1/lineups?game_ids=21718030&per_page=1",["game_id","player","starter"]],
 ["nba_defense","/nba/v1/stats/defense?game_ids[]=21718043&type=overall&per_page=1",["player_id","game_id"]],
 ["nba_matchups","/nba/v1/matchups?game_ids[]=21718043&per_page=1",["player_id","opponent_player_id"]],
 ["nba_projected_lineups","/nba/v1/projected_lineups?dates[]=2026-12-01&per_page=1",["status","updated_at"]],
 ["storystats_nba_games","/stories/nba/games?date=2026-12-01&timezone=America%2FLos_Angeles",[]]
];
async function probe(key,{client=fetch,wait=pause,clock=()=>new Date().toISOString()}={}){
 const out={kind:"bdl_trial_access_probe_v1",observedAt:clock(),credentialConfigured:typeof key==="string"&&key.trim().length>0,requests:0,results:[],rawRowsPublished:0,modelApproved:false};
 if(!out.credentialConfigured)return {...out,status:"missing_secret"};
 for(const [name,path,expected] of targets){
  if(out.requests)await wait(16000);
  out.requests++;
  let resp;
  try{resp=await client(new URL(path,"https://api.balldontlie.io"),{headers:{Authorization:name.startsWith("storystats")?"Bearer "+key:key,Accept:"application/json"},redirect:"error",signal:AbortSignal.timeout(20000)});}catch{out.results.push({name,status:"transport_unavailable"});break;}
  const entry={name,httpStatus:resp.status,observedAt:clock()};
  if(!resp.ok){out.results.push(entry);if([403,429].includes(resp.status))break;continue;}
  try{
   const raw=Buffer.from(await resp.arrayBuffer());if(raw.length>2000000)throw Error("size");
   const doc=JSON.parse(raw);const rows=Array.isArray(doc.data)?doc.data:Array.isArray(doc.games)?doc.games:null;
   entry.rows=rows?.length??null;entry.shape=rows?"array":"unverified";
   entry.expectedFieldsPresent=Object.fromEntries(expected.map(k=>[k,!!rows?.length&&rows.every(x=>Object.hasOwn(x,k))]));
   entry.digest=createHash("sha256").update(raw).digest("hex");
   entry.rateLimit=Number(resp.headers.get("x-ratelimit-limit"))||null;
  }catch{entry.shape="unverified";}
  out.results.push(entry);
 }
 return {...out,status:out.results.some(x=>x.httpStatus===200&&x.shape==="array"&&x.rows>0)?"sample_access_observed":"no_nonempty_sample_verified"};
}
if(require.main===module)probe(process.env.BALLDONTLIE).then(r=>{console.log(JSON.stringify(r));if(r.status!=="sample_access_observed")process.exitCode=1;}).catch(()=>{console.error("BDL probe stopped safely");process.exitCode=1;});
module.exports={probe,targets};
