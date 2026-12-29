"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const N=require("../src/news-context.cjs");
test("NFL.com inactives article parsing",()=>{
 const html=`<h1>Week 13 Thursday inactives</h1><h3><strong>BEARS</strong></h3><ul><li>WR Tyler Scott</li><li>OL Kiran Amegadjie</li></ul><p>AT</p><h3>GIANTS</h3><ul><li>QB Tommy DeVito (emergency third QB)</li></ul><a href="/news/week-14-2026-sunday-inactives-early-games">x</a>`;
 const r=N.parseNflInactives(html);
 a.deepEqual(r.rows.map(x=>[x.team,x.name]),[["CHI","Tyler Scott"],["CHI","Kiran Amegadjie"],["NYG","Tommy DeVito"]]);a.equal(r.rows[2].note,"emergency third QB");
 a.deepEqual(r.teams,["CHI","NYG"]);a.deepEqual(N.inactiveLinks('<a href="https://www.nfl.com/news/week-16-monday-night-inactives-a-at-b"><a href="https://example.com/news/x-inactives">'),["https://www.nfl.com/news/week-16-monday-night-inactives-a-at-b"]);a.deepEqual(N.inactiveLinks(html),["https://www.nfl.com/news/week-14-2026-sunday-inactives-early-games"]);
});
test("ESPN news: strong availability news after the freeze only",()=>{
 const arts=N.parseEspnNews({articles:[{published:"2026-12-10T20:00:00Z",headline:"Jalen Smith ruled out vs. Suns",description:"",categories:[{type:"athlete",description:"Jalen Smith"}]},
  {published:"2026-12-10T10:00:00Z",headline:"Other Player will miss game",categories:[{type:"athlete",description:"Other Player"}]},
  {published:"2026-12-10T21:00:00Z",headline:"Trade rumors swirl",description:"Mentions Other Player",categories:[{type:"athlete",description:"Other Player"}]}]});
 a.equal(N.newsFor(arts,"Jalen Smith","2026-12-10T14:00:00Z").status,"news_ruled_out");
 a.equal(N.newsFor(arts,"Other Player","2026-12-10T14:00:00Z").status,"news_mentioned");
 const multi=N.parseEspnNews({articles:[{published:"2026-12-10T20:00:00Z",headline:"With Luka Doncic out, Austin Reaves takes over",description:"",categories:[{type:"athlete",description:"Luka Doncic"},{type:"athlete",description:"Austin Reaves"}]}]});
 a.equal(N.newsFor(multi,"Austin Reaves","2026-12-10T14:00:00Z").status,"news_mentioned");
 a.equal(N.newsFor(arts,"Nobody","2026-12-10T14:00:00Z"),null);
});
test("negation, clearance and newest-report-wins",()=>{
 const N2=require("../src/news-context.cjs");
 const art=(t,h)=>({published:t,headline:h,description:"",categories:[{type:"athlete",description:"Ja Morant"}]});
 const f=x=>N2.newsFor(N2.parseEspnNews({articles:x}),"Ja Morant","2026-12-10T14:00:00Z")?.status;
 a.equal(f([art("2026-12-10T20:00:00Z","Ja Morant not ruled out for Friday")]),"news_cleared");
 a.equal(f([art("2026-12-10T19:00:00Z","Ja Morant ruled out vs. Lakers"),art("2026-12-10T21:00:00Z","Ja Morant will play after all, coach says")]),"news_cleared");
 a.equal(f([art("2026-12-10T21:00:00Z","Ja Morant ruled out vs. Lakers"),art("2026-12-10T19:00:00Z","Ja Morant expected to play")]),"news_ruled_out");
 a.equal(f([art("2026-12-10T21:00:00Z","Correction: Ja Morant ruled out report was premature")]),"news_mentioned");
});
test("publication time from article metadata",()=>{
 const N3=require("../src/news-context.cjs");
 a.equal(N3.publishedAt('<meta property="article:published_time" content="2026-12-13T11:31:00-05:00">'),"2026-12-13T16:31:00.000Z");
 a.equal(N3.publishedAt('{"datePublished": "2026-12-13T16:31:00Z"}'),"2026-12-13T16:31:00.000Z");a.equal(N3.publishedAt("<p>none</p>"),null);
});
test("leaving a game is questionable, not cleared by the word return and not ruled out",()=>{
 const N=require("../src/news-context.cjs"),A=require("node:assert/strict"),art=(headline,description="")=>[{published:"2026-12-26T05:00:00Z",headline,description,athletes:["Jane Doe"],teams:[]}],s=x=>N.newsFor(art(...x),"Jane Doe","2026-12-25T00:00:00Z").status;
 A.equal(s(["Jane Doe left the game with a knee injury and will not return"]),N.LEFT_GAME);
 A.equal(s(["Jane Doe exited Friday's game","Jane Doe (ankle) won't return."]),N.LEFT_GAME);
 A.equal(s(["Jane Doe left the game but returned to the ice"]),"news_mentioned");
 A.equal(s(["Jane Doe won't play Saturday"]),"news_ruled_out");A.equal(s(["Jane Doe returns to practice"]),"news_cleared");
 A.equal(s(["Jane Doe left the game and will miss Saturday"]),"news_ruled_out");
});
