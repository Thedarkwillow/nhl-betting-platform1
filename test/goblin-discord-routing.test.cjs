"use strict";
const test=require("node:test"),a=require("node:assert/strict");
const R=require("../src/goblin-discord-routing.cjs");
const routes={NFL:"111111111111111111",NHL:"222222222222222222",NBA:"333333333333333333",results:"444444444444444444"};
const ok=Object.fromEntries(R.KEYS.map(k=>[k,"verified"]));
test("all four unique configured text-channel identifiers required; never fallback on invalid config",()=>{
 a.equal(R.parseRoutes("").status,"legacy");
 for(const raw of ["{",JSON.stringify({...routes,NBA:routes.NHL}),JSON.stringify({...routes,results:"x"}),JSON.stringify({...routes,other:routes.NFL}),JSON.stringify({NFL:routes.NFL})])a.equal(R.parseRoutes(raw).status,"invalid_goblin_routes");
 a.equal(R.parseRoutes(JSON.stringify(routes),[routes.results]).status,"invalid_goblin_routes");
 const c=R.parseRoutes(JSON.stringify(routes));a.equal(c.status,"configured");
 a.equal(R.activateRoutes(c,{...ok,NHL:"unverified"}).status,"goblin_routes_unverified");
 a.equal(R.activateRoutes(c,ok).status,"verified");
});
test("sport batches and historical results have distinct routes and immutable existing message ids",()=>{
 const active=R.activateRoutes(R.parseRoutes(JSON.stringify(routes)),ok);
 const batch={dest:"goblinWatchlist",deliveryType:"watchlistBatch",id:"a".repeat(64)};
 for(const sport of R.SPORTS)a.deepEqual(R.selectRoute({...batch,members:[{sport},{sport,tier:"goblin"}]},active),{status:"routed",key:sport,channel:routes[sport],id:batch.id});
 a.deepEqual(R.selectRoute({...batch,deliveryType:"watchlistRecord"},active),{status:"routed",key:"results",channel:routes.results,id:batch.id});
 a.equal(R.selectRoute({...batch,members:[{sport:"NBA"},{sport:"NHL"}]},active).status,"blocked");
 a.equal(R.selectRoute({...batch,members:[{sport:"NBA",tier:"standard"}]},active).status,"blocked");
 a.equal(R.selectRoute({...batch,members:[{sport:"NBA"}]},R.activateRoutes(R.parseRoutes(JSON.stringify(routes)),{})).status,"blocked");
 a.equal(R.selectRoute(batch,R.parseRoutes("")).status,"legacy");
 a.equal(R.selectRoute({...batch,dest:"standardWatchlist"},active).status,"standard_suppressed");
 a.equal(R.selectRoute({...batch,dest:"standardWatchlist",deliveryType:"watchlistRecord"},active).status,"unrelated");
});
