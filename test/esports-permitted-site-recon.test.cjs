"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {shape,site}=require("../scripts/esports-permitted-site-recon.cjs");

test("shape reports structure only: data keys, table headers, API hosts and link templates",()=>{
 const html='<html><script id="__NEXT_DATA__" type="application/json">{"page":"/match/[slug]","props":{"pageProps":{"match":{"id":1,"games":[{"map":"x"}]}}},"buildId":"b"}</script>'+
  '<table><tr><th>Player</th><th>K</th><th>D</th></tr><tr><td>secret-name</td><td>20</td><td>10</td></tr></table>'+
  '<a href="/matches/team-a-vs-team-b-07-12-2026">m</a><a href="/game/stats/12345/page-game/">g</a><script src="https://cdn.example.com/a.js"></script>'+
  '<script>fetch("https://api.example.gg/api/v1/matches/987")</script></html>';
 const s=shape(html,"https://example.gg");
 assert.equal(s.nextData.page,"/match/[slug]");
 assert.ok(s.nextData.pagePropsKeys.match);
 assert.deepEqual(s.tableHeaders,[["Player","K","D"]]);
 assert.deepEqual(s.apiReferences,["api.example.gg/api/vN/matches/N"]);
 assert.ok(s.linkPatterns.some(([p])=>p==="/game/stats/N/page-game"));
 assert.ok(s.linkPatterns.some(([p])=>p==="/matches/SLUG"));
 assert.doesNotMatch(JSON.stringify(s),/secret-name/);
});

test("site stops on 429, honors robots disallow and caps requests",async()=>{
 const calls=[];
 const res=(status,body,type="text/html")=>({status,url:"",headers:{get:()=>type},arrayBuffer:async()=>Buffer.from(body)});
 const client=async u=>{calls.push(u);if(u.endsWith("/robots.txt"))return res(200,"User-agent: *\nDisallow: /private\n","text/plain");if(u.endsWith("/a"))return res(429,"");return res(200,"<html></html>");};
 const r=await site("x",{origin:"https://x.gg",seeds:["/private/p","/a","/b"]},client);
 assert.equal(r.pages[0].skipped,"robots_disallow");
 assert.equal(r.stopped,"http_429");
 assert.equal(calls.length,2);
});

test("robots rules apply only from the User-agent * group, with its crawl delay",()=>{
 const {robotsStar}=require("../scripts/esports-permitted-site-recon.cjs");
 const r=robotsStar("User-agent: GPTBot\nDisallow: /\n\nUser-agent: *\nDisallow: /raw/\nCrawl-delay: 30\nSitemap: https://x/s.xml\n");
 assert.deepEqual(r,{disallow:["/raw/"],crawlDelay:30,sitemaps:1});
});

test("chains follow the first matching same-site link per step",async()=>{
 const res=(status,body,type="text/html")=>({status,url:"",headers:{get:()=>type},arrayBuffer:async()=>Buffer.from(body)});
 const seen=[];
 const client=async u=>{seen.push(new URL(u).pathname);if(u.endsWith("/robots.txt"))return res(404,"","text/plain");
  if(u.endsWith("/list"))return res(200,'<a href="/other">o</a><a href="/match/42">m</a>');return res(200,"<html>match</html>");};
 const r=await site("x",{origin:"https://x.gg",seeds:[],chains:[{start:"/list",steps:["^/match/\\d+$"]}]},client);
 assert.deepEqual(seen,["/robots.txt","/list","/match/42"]);
 assert.equal(r.pages[1].path,"/match/42");
});

test("relative links resolve against the page path",()=>{
 const s=shape('<a href="../team-stats/3108/split-ALL/">t</a>',"https://gol.gg",{base:"https://gol.gg/teams/list/season-S16/"});
 assert.ok(s.linkPatterns.some(([p])=>p==="/teams/list/team-stats/N/split-ALL"));
});

test("a base href decides how relative links resolve",()=>{
 const s=shape('<base href="https://gol.gg/teams/"><a href="./team-stats/3108/split-ALL/">t</a>',"https://gol.gg",{base:"https://gol.gg/teams/list/season-S16/"});
 assert.ok(s.linkPatterns.some(([p])=>p==="/teams/team-stats/N/split-ALL"));
});

test("row labels come only from stat-per-row tables and never linked cells",()=>{
 const s=shape('<table><tr><td>Gold</td><td>12000</td></tr><tr><td><a href="/players/1/">Faker</a></td><td>1</td></tr><tr><td>Damage dealt</td><td>9</td></tr></table>',"https://x.gg");
 assert.deepEqual(s.tableRowLabels,[["Gold","Damage dealt"]]);
});
