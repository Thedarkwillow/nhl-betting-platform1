"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),{createHash}=require("node:crypto");
const R=require("../scripts/collect-nfl-lineup-role-evidence.cjs"),S=require("../src/nfl-lineup-role-source.cjs");
const sha=b=>createHash("sha256").update(b).digest("hex"),bytes=x=>Buffer.from(JSON.stringify(x)+"\n");
const at="2026-12-24T23:35:00Z",observedAt="2026-12-24T23:30:00Z",readbackAt="2026-12-24T23:31:00Z",startAt="2026-12-25T01:15:00Z";
const root="morning/nfl-lineup-role-evidence-v1/",hkind="restricted_nfl_historical_starting_qb_v1",nkind="restricted_nfl_explicit_role_news_v1",scheduleUrl="https://raw.githubusercontent.com/nflverse/nfldata/master/data/games.csv";
function fixture(){
 const m=new Map(),failing=new Set(),put=(key,doc)=>{
  const b=bytes(doc),digest=sha(b);
  m.set(key+"/"+digest+".json",b);m.set(key+"/receipt.json",bytes({kind:doc.kind+"_receipt",digest,readbackAt}));
 };
 const raw=Buffer.from("fixture prior completed QB history"),digest=sha(raw),historyKey=root+"raw/"+digest+".csv";
 m.set(historyKey,raw);
 put(root+"historical-qb/2026-12-24",{kind:hkind,observedAt,sourceUrl:scheduleUrl,sourceSha256:digest,rows:[],finalHistoryOnly:true});
 const body=Buffer.from('<meta property="article:published_time" content="2026-12-24T23:20:00Z"><h1>Eagles vs Texans</h1><p>Example Quarterback will start against the Texans. Example Runner has been ruled out.</p>');
 const article=S.article(body.toString("utf8"),"https://www.philadelphiaeagles.com/news/quarterback-update",observedAt);
 assert.ok(article);
 const events=S.exactEvents([{sport:"NFL",eventId:"2026_16_HOU_PHI",observedAt:"2026-12-24T20:00:00Z",startAt,teams:[{code:"PHI"},{code:"HOU"}],roster:[{team:"PHI",playerId:"00-0000001",name:"Example Quarterback",position:"QB"},{team:"PHI",playerId:"00-0000002",name:"Example Runner",position:"RB"}]}],observedAt);
 const rows=S.claims(article,events);assert.deepEqual(rows.map(x=>x.kind).sort(),["announced_qb","reported_out"]);
 const newsKey=root+"raw/"+article.sourceSha256+".html";m.set(newsKey,body);
 put(root+"news/2026-12-24/23",{kind:nkind,observedAt,rows,articles:[article],rawSourceReadback:true,positiveParticipationByOmission:false});
 return {m,failing,historyKey,newsKey,a:{read:async k=>{if(failing.has(k))throw Error("fixture_transport_failure");return m.get(k)??null;}}};
}
test("intact independent historical and news records retain exact current claims",async()=>{
 const {a}=fixture(),out=await R.read(a,at);
 assert.ok(out.history);assert.deepEqual(out.claims.map(x=>x.kind).sort(),["announced_qb","reported_out"]);assert.ok(out.claims.every(x=>x.rawSourceReadback===true));
});
test("a historical QB raw archive read error cannot erase separately verified current NFL role reports",async()=>{
 const {a,failing,historyKey}=fixture();failing.add(historyKey);
 const out=await R.read(a,at);assert.equal(out.history,null);
 assert.deepEqual(out.claims.map(x=>x.kind).sort(),["announced_qb","reported_out"]);
 assert.ok(out.claims.every(x=>x.rawSourceReadback===true));
});
test("no current role claim survives an independently invalid article even if historical QB archive is readable",async()=>{
 const {a,m,newsKey}=fixture();m.set(newsKey,Buffer.from("wrong bytes"));
 const out=await R.read(a,at);assert.ok(out.history);assert.deepEqual(out.claims,[]);
});
test("later receipts never appear in earlier fresh offers",async()=>{
 const {a}=fixture(),out=await R.read(a,"2026-12-24T23:29:00Z");
 assert.equal(out.history,null);assert.deepEqual(out.claims,[]);
});
