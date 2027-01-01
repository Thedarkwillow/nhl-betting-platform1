"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),S=require("../src/nfl-lineup-role-source.cjs");
const at="2026-12-20T14:00:00Z",startAt="2026-12-20T20:00:00Z",url="https://www.jaguars.com/news/quarterback-update";
const event={sport:"NFL",eventId:"2026_16_HOU_JAX",observedAt:"2026-12-20T10:00:00Z",startAt,teams:[{code:"JAX"},{code:"HOU"}],roster:[{team:"JAX",playerId:"00-0000001",name:"Example Quarterback",position:"QB"},{team:"JAX",playerId:"00-0000002",name:"Example Runner",position:"RB"}]};
const make=(body,pub="2026-12-19T22:00:00Z")=>S.article('<meta property="article:published_time" content="'+pub+'"><h1>Jaguars vs Texans</h1><p>'+body+'</p>',url,at);
test("explicit QB announcement and ruled-out report bind only to exact roster and event",()=>{
 const events=S.exactEvents([event],at);assert.equal(events.length,1);
 const x=S.claims(make("Example Quarterback will start against the Texans. Example Runner has been ruled out."),events);
 assert.deepEqual(new Set(x.map(r=>r.kind)),new Set(["announced_qb","reported_out"]));
 assert.ok(x.every(r=>r.eventId===event.eventId&&r.sourceSha256.length===64));
});
test("conditional/negated, future and wrong opponent reports fail closed",()=>{
 const ev=S.exactEvents([event],at);
 assert.equal(S.claims(make("Example Quarterback could start if the Jaguars need him against the Texans."),ev).length,0);
 assert.equal(S.claims(make("Example Quarterback will not start against the Texans."),ev).length,0);
 assert.equal(make("Example Quarterback will start.","2026-12-20T15:00:00Z"),null);
 assert.equal(S.claims(make("Example Quarterback will start against the Texans."),S.exactEvents([{...event,teams:[{code:"JAX"},{code:"TEN"}]}],at)).length,0);
});
test("historical schedule uses completed games only, never a future starter",()=>{
 const headers=["season","game_type","week","game_id","gameday","gametime","home_team","away_team","home_score","away_score","home_qb_id","away_qb_id"];
 const old=["2026","REG","15","2026_15_HOU_JAX","2026-12-13","13:00","JAX","HOU","21","20","00-0000001","00-0000003"];
 const future=["2026","REG","16","2026_16_HOU_JAX","2026-12-20","13:00","JAX","HOU","","","00-0000001","00-0000003"];
 assert.equal(S.scheduleRows({headers,rows:[old,future]},at).length,1);
});
test("league active-to-start statement is explicit current role evidence, not a complete active roster",()=>{
 const clock="2026-12-20T18:30:00Z",pub="2026-12-20T18:15:00Z",ev=S.exactEvents([event],clock);
 const makeLeague=(body,publication=pub)=>S.article('<meta property="article:published_time" content="'+publication+'"><h1>Jaguars vs Texans</h1><p>'+body+'</p>',"https://www.nfl.com/news/jaguars-qb-active-sunday-texans",clock);
 const claims=S.claims(makeLeague("Example Quarterback is active to start for the Jaguars against the Texans."),ev);
 assert.deepEqual(new Set(claims.map(r=>r.kind)),new Set(["explicit_active","announced_qb"]));
 assert.ok(claims.every(r=>r.playerId==="00-0000001"&&r.team==="JAX"&&r.opponent==="HOU"&&r.positiveParticipationVerified===undefined));
 assert.equal(S.claims(makeLeague("Example Quarterback is expected to be active for the Jaguars against the Texans."),ev).length,0);
 assert.equal(S.claims(makeLeague("Example Quarterback is not active for the Jaguars against the Texans."),ev).length,0);
 assert.equal(S.claims(makeLeague("Example Quarterback is active for the Jaguars against the Titans."),ev).length,0);
 assert.equal(S.claims(makeLeague("Example Quarterback is active to start for the Jaguars against the Texans.","2026-12-20T10:00:00Z"),ev).length,0);
});
test("discovery retains active/QB slugs, rejects unrelated hosts, prioritizes near-game exact team tokens without inventing claims",()=>{
 const index="https://www.nfl.com/news/",links=S.links('<a href="/news/cowboys-quarterback-injury">other</a><a href="/news/jaguars-qb-example-active-texans">active</a><a href="/news/running-back-news">generic</a><a href="https://bad.example/news/jaguars-qb-active-texans">bad</a>',index);
 assert.equal(links.length,3);assert.equal(S.prioritizeLinks(links,S.exactEvents([event],at),at)[0],"https://www.nfl.com/news/jaguars-qb-example-active-texans");
});
test("raw first-party article evidence must match bytes, parsed clock and exact body",()=>{
 const raw=Buffer.from('<meta property="article:published_time" content="2026-12-20T13:55:00Z"><h1>Jaguars vs Texans</h1><p>Example Quarterback is active to start for the Jaguars against the Texans.</p>');
 const article=S.article(raw.toString("utf8"),"https://www.nfl.com/news/jaguars-qb-active-texans",at);
 assert.equal(S.verifyRawArticle(raw,article),true);
 assert.equal(S.verifyRawArticle(Buffer.concat([raw,Buffer.from("changed")]),article),false);
 assert.equal(S.verifyRawArticle(raw,{...article,paragraphs:["Claim was edited."]}),false);
 assert.equal(S.verifyRawArticle(raw,{...article,publishedAt:"2026-12-20T13:54:00Z"}),false);
 assert.equal(S.verifyRawArticle(null,article),false);
});
test("club discovery keeps both imminent-game teams within the original four-team cap",()=>{
 const games=[{teams:["NE","KC"],startAt:"2026-12-20T14:40:00Z"},{teams:["ARI","ATL"],startAt:"2026-12-22T00:00:00Z"},{teams:["BAL","BUF"],startAt:"2026-12-22T01:00:00Z"},{teams:["JAX","HOU"],startAt:"2026-12-20T12:00:00Z"}];
 const teams=S.targetTeams(games,at);
 assert.equal(teams.length,4);assert.deepEqual(new Set(teams.slice(0,2)),new Set(["NE","KC"]));assert.ok(!teams.includes("HOU"));
});


test("an explicitly invalid or conflicting modification clock cannot fall back to publication time",()=>{
 const pub='<meta property="article:published_time" content="2026-12-20T13:00:00Z">';
 const body='<h1>Jaguars vs Texans</h1><p>Example Quarterback will start against the Texans.</p>';
 const mod=x=>'<meta property="article:modified_time" content="'+x+'">';
 const read=m=>S.article(pub+m+body,url,at);
 assert.equal(read("").modifiedAt,"2026-12-20T13:00:00.000Z");
 assert.equal(read(mod("2026-12-20T13:15:00Z")).modifiedAt,"2026-12-20T13:15:00.000Z");
 assert.equal(read(mod("2026-12-20T13:15:00Z")+mod("2026-12-20T08:15:00-05:00")).modifiedAt,"2026-12-20T13:15:00.000Z");
 for(const bad of [
  mod("2026-12-20T13:15:00Z")+mod("2026-12-20T15:00:00Z"),
  mod("not-a-clock"),
  mod("2026-12-20T13:15:00Z")+mod("not-a-clock"),
  '<meta property="article:modified_time">',
  '<script type="application/ld+json">{"dateModified":null}</script>',
  '<script type="application/ld+json">{"dateModified":"2026-12-20T15:00:00Z"}</script>'+mod("2026-12-20T13:15:00Z")
 ]) {
  assert.equal(read(bad),null);
  assert.equal(S.verifyRawArticle(Buffer.from(pub+bad+body),{...read(""),sourceSha256:S.sha(Buffer.from(pub+bad+body))}),false);
 }
});

test("article parsing attributes missing versus invalid clocks and missing content without publishing source data",()=>{
 const pub='<meta property="article:published_time" content="2026-12-20T13:00:00Z">';
 const body='<h1>Jaguars vs Texans</h1><p>Example Quarterback will start against the Texans.</p>';
 for(const [html,reason] of [
  [body,"publication_missing"],
  ['<meta property="article:published_time" content="not-a-clock">'+body,"publication_invalid"],
  [pub+'<meta property="article:modified_time" content="not-a-clock">'+body,"modification_invalid"],
  ['<meta property="article:published_time" content="2026-12-20T15:00:00Z">'+body,"clock_order_or_future"],
  ['<meta property="article:published_time" content="2026-12-15T13:00:00Z">'+body,"publication_stale"],
  [pub+'<p>Example Quarterback will start.</p>',"headline_missing"],
  [pub+'<h1>Jaguars versus Texans</h1>',"body_missing"]
 ]) {
  const reasons=[];assert.equal(S.article(html,url,at,x=>reasons.push(x)),null);assert.deepEqual(reasons,[reason]);
 }
 const reasons=[];assert.ok(S.article(pub+body,url,at,x=>reasons.push(x)));assert.deepEqual(reasons,[]);
});

test("real news collector retains counts-only article exclusions and one exact role receipt",async()=>{
 const {collectNews}=require("../scripts/collect-nfl-lineup-role-evidence.cjs"),map=new Map();
 const archive={read:async k=>map.get(k)??null,putIfAbsent:async(k,b)=>{if(map.has(k))return false;map.set(k,b);return true;}};
 const clock=()=>"2026-12-20T19:00:00Z";
 const pub='<meta property="article:published_time" content="2026-12-20T18:00:00Z">';
 const body='<h1>Jaguars vs Texans</h1><p>Example Quarterback will start against the Texans.</p>';
 const calls=[];
 const r=await collectNews(archive,{clock,identity:async()=>[event],seeds:[],sourceRead:async u=>{
  calls.push(u);
  if(u==="https://www.nfl.com/news/")return Buffer.from('<a href="/news/jaguars-quarterback-texans-missing">one</a><a href="/news/jaguars-quarterback-texans-invalid">two</a><a href="/news/jaguars-quarterback-texans-current">three</a>');
  if(u.endsWith("/news/"))return Buffer.from("<h1>Index</h1>");
  if(u.endsWith("-missing"))return Buffer.from(body);
  if(u.endsWith("-invalid"))return Buffer.from(pub+'<meta property="article:modified_time" content="invalid">'+body);
  return Buffer.from(pub+body);
 }});
 assert.equal(r.status,"archived_readback");assert.equal(r.claims,1);
 assert.equal(r.failures.article_clock_or_body_unverified,2);
 assert.deepEqual(r.articleFailureReasons,{publication_missing:1,modification_invalid:1});
 assert.equal(r.requests,calls.length);assert.equal(r.sourceArticles,1);
 assert.ok(!JSON.stringify(r).includes("Example Quarterback"));
});


test("club discovery never spends the four-team cap on later kickoffs instead of earlier eligible games",()=>{
 const games=[
  {teams:["NE","KC"],startAt:"2026-12-20T14:40:00Z"},
  {teams:["SF","SEA"],startAt:"2026-12-20T14:45:00Z"},
  {teams:["ARI","ATL"],startAt:"2026-12-20T19:30:00Z"},
  {teams:["BAL","BUF"],startAt:"2026-12-20T19:45:00Z"}
 ];
 assert.deepEqual(new Set(S.targetTeams(games,at)),new Set(["NE","KC","SF","SEA"]));
});
test("known wrong-week headlines never displace current-week exact-game status links",()=>{
 const base="https://www.nfl.com/news/",ev=S.exactEvents([event],at);
 const wrong=base+"jaguars-texans-week-15-quarterback-active",current=base+"jaguars-texans-week-16-inactives",unclear=base+"jaguars-texans-quarterback-update";
 assert.deepEqual(S.prioritizeLinks([wrong,unclear,current],ev,at),[current,unclear,wrong]);
});

test("same-kickoff club selection rotates whole games across run hours under unchanged index cap",()=>{
 const games=[["ARI","ATL"],["BAL","BUF"],["NE","KC"]].map(teams=>({teams,startAt:"2026-12-20T20:00:00Z"}));
 const first=S.targetTeams(games,at),second=S.targetTeams(games,"2026-12-20T15:00:00Z");
 for(const actual of [first,second]){
  assert.equal(actual.length,4);
  assert.equal(games.filter(g=>g.teams.every(t=>actual.includes(t))).length,2);
 }
 assert.notDeepEqual(new Set(first),new Set(second));
});

test("allowlisted first-party apex and www aliases are deduplicated without fetching cross-host or unrelated paths",()=>{
 const base="https://www.jaguars.com/news/";
 const html='<a href="https://jaguars.com/news/jaguars-texans-inactives/">a</a><a href="/news/jaguars-texans-inactives">b</a><a href="https://www.houstontexans.com/news/texans-inactives">c</a><a href="/news/jaguars-starter">d</a>';
 assert.deepEqual(S.links(html,base),["https://www.jaguars.com/news/jaguars-texans-inactives","https://www.jaguars.com/news/jaguars-starter"]);
 assert.deepEqual(S.links('<a href="https://jaguars.com/news/jaguars-texans-inactives">a</a>',base),["https://jaguars.com/news/jaguars-texans-inactives"]);
});

test("nearest exact kickoff articles outrank equal-scope later-game articles under the same fetch cap",()=>{
 const base="https://www.nfl.com/news/";
 const events=[{eventId:"2026_16_JAX_HOU",teams:["JAX","HOU"],startAt:"2026-12-20T14:40:00Z"},{eventId:"2026_16_BUF_KC",teams:["BUF","KC"],startAt:"2026-12-20T19:30:00Z"}];
 const late=base+"bills-chiefs-week-16-inactives",early=base+"jaguars-texans-week-16-inactives",wrong=base+"jaguars-texans-week-15-inactives";
 assert.deepEqual(S.prioritizeLinks([late,wrong,early],events,at),[early,late,wrong]);
});

test("NFL role archive and historical starter schedule preserve the active season across both New Year cutoffs",()=>{
 const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),{createHash}=require("node:crypto");
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"nfl-role-season-"));
 try{
  const dir=path.join(root,"research/pickfinder-public-nfl-v1/season");fs.mkdirSync(dir,{recursive:true});
  const add=(season,observedAt,complete)=>{
   const doc={kind:"nflverse_public_native_history_v1",season,observedAt,attribution:{url:"https://github.com/nflverse/nflverse-data",licenseUrl:"https://creativecommons.org/licenses/by/4.0/"},completeHistoricalSeason:complete,games:[],playerRows:[]};
   const raw=JSON.stringify(doc);fs.writeFileSync(path.join(dir,createHash("sha256").update(raw).digest("hex")+".json"),raw);
  };
  add(2025,"2026-11-01T00:00:00Z",true);
  add(2026,"2026-12-29T00:00:00Z",false);
  add(2026,"2027-01-02T00:00:00Z",false);
  add(2027,"2027-01-02T00:00:00Z",false);
  const clocks=["2026-12-31T23:59:00Z","2027-01-01T00:01:00Z","2027-01-01T07:59:00Z","2027-01-01T08:01:00Z"];
  const headers=["season","game_type","week","game_id","gameday","gametime","home_team","away_team","home_score","away_score","home_qb_id","away_qb_id"];
  const rows=[
   ["2022","REG","15","2022_15_HOU_JAX","2022-12-18","13:00","JAX","HOU","21","20","00-0000001","00-0000003"],
   ["2026","REG","18","2026_18_HOU_JAX","2027-01-10","13:00","JAX","HOU","21","20","00-0000001","00-0000003"]
  ];
  for(const clock of clocks)assert.deepEqual(S.scheduleRows({headers,rows},clock).map(x=>x.season),[2022]);
  const before=S.readRoleHistory(root,clocks[0]);
  assert.deepEqual(before.map(x=>x.doc.season),[2025,2026]);
  for(const clock of clocks)assert.deepEqual(S.readRoleHistory(root,clock),before);
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});
