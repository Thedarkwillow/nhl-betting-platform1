"use strict";
// Owner-authorized news context (Dec 9, 2026 PT): NFL.com official inactives articles and ESPN public news feeds
// for NBA, NHL and NFL. Research context only: exact names, no fuzzy matching, restricted archive.
const NFL={CARDINALS:"ARI",FALCONS:"ATL",RAVENS:"BAL",BILLS:"BUF",PANTHERS:"CAR",BEARS:"CHI",BENGALS:"CIN",BROWNS:"CLE",COWBOYS:"DAL",BRONCOS:"DEN",LIONS:"DET",PACKERS:"GB",
 TEXANS:"HOU",COLTS:"IND",JAGUARS:"JAX",CHIEFS:"KC",RAIDERS:"LV",CHARGERS:"LAC",RAMS:"LAR",DOLPHINS:"MIA",VIKINGS:"MIN",PATRIOTS:"NE",SAINTS:"NO",GIANTS:"NYG",JETS:"NYJ",
 EAGLES:"PHI",STEELERS:"PIT","49ERS":"SF",SEAHAWKS:"SEA",BUCCANEERS:"TB",TITANS:"TEN",COMMANDERS:"WAS"};
const decode=s=>String(s).replace(/&nbsp;/g," ").replace(/&amp;/g,"&").replace(/&#39;|&#x27;|&rsquo;/g,"'").replace(/&quot;/g,'"').replace(/&lt;/g,"<").replace(/&gt;/g,">");
function textLines(html){
 return decode(String(html).replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi,"")
  .replace(/<h[1-6][^>]*>/gi,"\n### ").replace(/<\/h[1-6]>/gi,"\n").replace(/<li[^>]*>/gi,"\n- ").replace(/<\/(li|p|div|ul)>/gi,"\n").replace(/<br\s*\/?>/gi,"\n").replace(/<[^>]+>/g,""))
  .split("\n").map(x=>x.replace(/\s+/g," ").trim()).filter(Boolean);
}
// NFL.com inactives article: "### BEARS" team headings, then "- WR Tyler Scott (note)" bullets.
function parseNflInactives(html){
 const rows=[],teams=new Set(),counts={};let team=null;
 for(const l of textLines(html)){
  const h=/^#{0,3}\s*([A-Z0-9]{4,12})$/.exec(l.replace(/^###\s*/,"").trim());
  if(l.startsWith("###")||h){const k=l.replace(/^###\s*/,"").trim().toUpperCase();team=NFL[k]??(l.startsWith("###")?null:team);if(NFL[k])teams.add(NFL[k]);continue;}
  const m=/^-\s*([A-Z]{1,3})\s+([A-Z][A-Za-z'.\-]+(?:\s[A-Z][A-Za-z'.\-]+){1,3})(?:\s*\(([^)]{1,60})\))?$/.exec(l);
  if(team&&m){rows.push({team,position:m[1],name:m[2],note:m[3]??null});counts[team]=(counts[team]??0)+1;}
 }
 return {rows,teams:[...teams],countsByTeam:counts};
}
function inactiveLinks(html){
 const out=new Set();for(const m of String(html).matchAll(/href="(\/(?:_amp\/|news\/)[a-z0-9-]*inactives[a-z0-9-]*)"/gi))out.add("https://www.nfl.com"+m[1]);
 return [...out].slice(0,6);
}
// ESPN public news feed: headline, description, publication time and tagged athletes/teams.
function parseEspnNews(j){
 if(!Array.isArray(j?.articles))throw Error("news_contract");
 return j.articles.map(a=>({published:a.published??a.lastModified??null,headline:String(a.headline??""),description:String(a.description??""),
  athletes:(a.categories??[]).filter(c=>c.type==="athlete"&&c.description).map(c=>c.description),
  teams:(a.categories??[]).filter(c=>c.type==="team"&&c.description).map(c=>c.description)})).filter(a=>a.published);
}
const STRONG=/\b(ruled out|will not play|won't play|will miss|out for (?:the )?(?:game|tonight|sunday|monday|thursday)|scratched|inactive|did not travel|not expected to play|out indefinitely)\b/i;
const norm=x=>String(x??"").normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase().replace(/[^\p{L}\p{N} ]/gu,"").replace(/\s+/g," ").trim();
// News since `since` that names the player. An injury phrase counts only when it sits in the same sentence as the
// player's full name (headline or description); a tagged athlete alone never inherits a phrase about someone else.
const sentences=t=>String(t).split(/(?<=[.!?;])\s+|\s+[-–—|:]\s+/).map(norm).filter(Boolean);
function newsFor(articles,name,since){
 const n=norm(name);if(n.split(" ").length<2)return null;
 const hits=(articles??[]).filter(a=>Date.parse(a.published)>Date.parse(since)&&(a.athletes.some(x=>norm(x)===n)||norm(a.headline).includes(n)||norm(a.description).includes(n)));
 if(!hits.length)return null;
 const strong=hits.find(a=>[...sentences(a.headline),...sentences(a.description)].some(x=>x.includes(n)&&STRONG.test(x)&&
  // the phrase's subject must be this player: no other tagged athlete's full name in that sentence
  !a.athletes.some(o=>norm(o)!==n&&x.includes(norm(o)))));
 return {status:strong?"news_ruled_out":"news_mentioned",articles:hits.length,latest:hits.map(a=>a.published).sort().at(-1)};
}
module.exports={parseNflInactives,inactiveLinks,parseEspnNews,newsFor,textLines,NFL,STRONG};
