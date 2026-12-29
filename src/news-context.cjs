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
// Original publication time from the article's own metadata (Open Graph or JSON-LD); null when absent.
function publishedAt(html){const m=/property="article:published_time"\s+content="([^"]+)"|"datePublished"\s*:\s*"([^"]+)"/i.exec(String(html));const t=m?Date.parse(m[1]??m[2]):NaN;return Number.isFinite(t)?new Date(t).toISOString():null;}
function inactiveLinks(html){
 const out=new Set();for(const m of String(html).matchAll(/href="(?:https:\/\/www\.nfl\.com)?(\/(?:_amp\/|news\/)[a-z0-9-]*inactives[a-z0-9-]*)"/gi))out.add("https://www.nfl.com"+m[1]);
 return [...out].slice(0,6);
}
// ESPN public news feed: headline, description, publication time and tagged athletes/teams.
function parseEspnNews(j){
 if(!Array.isArray(j?.articles))throw Error("news_contract");
 return j.articles.map(a=>({published:a.published??a.lastModified??null,headline:String(a.headline??""),description:String(a.description??""),
  athletes:(a.categories??[]).filter(c=>c.type==="athlete"&&c.description).map(c=>c.description),
  teams:(a.categories??[]).filter(c=>c.type==="team"&&c.description).map(c=>c.description)})).filter(a=>a.published);
}
const STRONG=/\b(ruled out|will not play|won'?t play|will miss|out for (?:the )?(?:game|tonight|sunday|monday|thursday)|scratched|inactive|did not travel|not expected to play|out indefinitely)\b/i;
// Left during a game and did not come back. Not proof of missing the next one, so it is reported as questionable.
const EXIT=/\b(left (?:the |[a-z]+s )?(?:[a-z]+ )?game|leaves (?:the )?game|exit(?:s|ed)\b.*\bgame|(?:will|did|does) not return|(?:won'?t|didn'?t) return|ruled out for the (?:rest|remainder) of the game)\b/gi;
const LEFT_GAME="questionable_left_last_game",RETURNED=/\b(returned to (?:the )?(?:game|ice|court|field)|back in the game)\b/i;
const norm=x=>String(x??"").normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase().replace(/[^\p{L}\p{N} ]/gu,"").replace(/\s+/g," ").trim();
// News since `since` that names the player. An injury phrase counts only when it sits in the same sentence as the
// player's full name (headline or description); a tagged athlete alone never inherits a phrase about someone else.
const sentences=t=>String(t).split(/(?<=[.!?;])\s+|\s+[-–—|:]\s+/).map(norm).filter(Boolean);
// Negations ("not ruled out", "won't miss"), clearances and corrections are handled; with conflicting reports the
// newest article that speaks to the player's availability decides.
const NEGATED=/\b(not (?:been )?ruled out|won'?t miss|will not miss|not expected to miss|no longer (?:out|inactive)|not inactive|isn'?t out|is not out)\b/i;
const CLEARED=/\b(will play|expected to play|is active|has been activated|activated|cleared to play|cleared|returns?|upgraded to (?:probable|available)|good to go|in the lineup|will start|set to start|available)\b/i;
const CORRECTION=/\b(correction|corrected|earlier report (?:was|is) (?:wrong|incorrect)|clarif)/i;
function newsFor(articles,name,since){
 const n=norm(name);if(n.split(" ").length<2)return null;
 const hits=(articles??[]).filter(a=>Date.parse(a.published)>Date.parse(since)&&(a.athletes.some(x=>norm(x)===n)||norm(a.headline).includes(n)||norm(a.description).includes(n)))
  .sort((x,y)=>Date.parse(y.published)-Date.parse(x.published));
 if(!hits.length)return null;
 const own=(a,x)=>x.includes(n)&&!a.athletes.some(o=>norm(o)!==n&&x.includes(norm(o)));
 let verdict=null;
 for(const a of hits){ // newest first
  const ss=[...sentences(a.headline),...sentences(a.description)].filter(x=>own(a,x));
  const exits=ss.filter(x=>x.search(EXIT)>=0);
  if(exits.length&&!ss.some(x=>RETURNED.test(x)||NEGATED.test(x))&&!ss.some(x=>STRONG.test(x.replace(EXIT," ")))&&!CORRECTION.test(a.headline+" "+a.description)){verdict=LEFT_GAME;break;}
  const out=ss.some(x=>STRONG.test(x)&&!NEGATED.test(x)),clear=ss.some(x=>NEGATED.test(x)||(CLEARED.test(x.replace(EXIT," "))&&!STRONG.test(x)));
  if(out&&!clear&&!CORRECTION.test(a.headline+" "+a.description)){verdict="news_ruled_out";break;}
  if(clear){verdict="news_cleared";break;}
 }
 return {status:verdict??"news_mentioned",articles:hits.length,latest:hits[0].published};
}
module.exports={publishedAt,parseNflInactives,inactiveLinks,parseEspnNews,newsFor,textLines,NFL,STRONG,LEFT_GAME};
