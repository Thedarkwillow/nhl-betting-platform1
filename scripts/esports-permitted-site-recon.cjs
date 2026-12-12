"use strict";
// Structure-only reconnaissance of owner-permitted esports statistics sites (bo3.gg, gol.gg, BreakingPoint; HLTV and
// VLR.gg after the owner's 2026-12-10 permission report).
// Logs page shape (status, embedded data keys, table headers, API hosts, link patterns), never page content.
// Bounded: at most 8 requests per site, 2 seconds apart; stops a site on 401/403/429.
const {createHash}=require("node:crypto");
const SITES={
 bo3:{origin:"https://bo3.gg",seeds:["/matches/finished","/matches/current","/teams","/players"]},
 golgg:{origin:"https://gol.gg",seeds:["/game/stats/80283/page-fullstats/"],chains:[]},
 breakingpoint:{origin:"https://www.breakingpoint.gg",seeds:[],chains:[{start:"/matches",steps:["trpc:completedMatch"]}]},
 hltv:{origin:"https://www.hltv.org",seeds:["/results","/stats/players"]},
 vlr:{origin:"https://www.vlr.gg",seeds:[],chains:[{start:"/matches/results",steps:["^/\\d+/[a-z0-9-]+$"]}]},
 // CS2 alternatives to bo3.gg and HLTV (owner direction 2026-12-10): structure only.
 egw:{origin:"https://egamersworld.com",seeds:["/counterstrike/matches/history"]},
 escorenews:{origin:"https://escorenews.com",seeds:["/en/csgo/matches"]},
 liquipedia:{origin:"https://liquipedia.net",seeds:["/counterstrike/Liquipedia:Matches"]},
 // More CS2 per-map player stat candidates (owner direction 2026-12-12: "pull off website", no paid source). Structure only.
 draft5:{origin:"https://draft5.gg",seeds:[],chains:[{start:"/resultados",steps:["^/partida/\\d+-"]}]},
 gosugamers:{origin:"https://www.gosugamers.net",seeds:[],chains:[{start:"/counterstrike/matches/results",steps:["^/counterstrike/tournaments/[^/]+/matches/[^/]+$"]}]},
 cybersport:{origin:"https://www.cybersport.ru",seeds:[],chains:[{start:"/matches/cs2",steps:["^/matches/[^/]*\\d{3,}"]}]},
 strafe:{origin:"https://www.strafe.com",seeds:[],chains:[{start:"/csgo",steps:["^/match/"]}],deepPaths:["legacyMatch.live","legacyMatch.header.players"]}
};
const UA="nhl-betting-platform1-research/1.0 (owner-permitted statistics research; github.com/Thedarkwillow/nhl-betting-platform1)";
const MAX=12,GAP=2000,sleep=ms=>new Promise(r=>setTimeout(r,ms));
const sha=b=>createHash("sha256").update(b).digest("hex");
function keysOf(v,depth=2){
 if(!v||typeof v!=="object"||depth<0)return Array.isArray(v)?"array("+v.length+")":typeof v;
 if(Array.isArray(v))return ["array("+v.length+")",v.length?keysOf(v[0],depth-1):null];
 return Object.fromEntries(Object.keys(v).slice(0,25).map(k=>[k,depth?keysOf(v[k],depth-1):typeof v[k]]));
}
function baseOf(html,page){const m=/<base[^>]+href=["']([^"']+)["']/i.exec(html);try{return m?new URL(m[1],page).href:page;}catch{return page;}}
function robotsStar(text){
 const out={disallow:[],crawlDelay:null,sitemaps:0};let star=false,inGroup=false;
 for(const raw of text.split("\n")){const line=raw.replace(/#.*/,"").trim();if(!line)continue;const [k,...v]=line.split(":");const key=k.trim().toLowerCase(),val=v.join(":").trim();
  if(key==="sitemap"){out.sitemaps++;continue;}
  if(key==="user-agent"){if(!inGroup)star=false;inGroup=true;if(val==="*")star=true;continue;}
  inGroup=false;if(!star)continue;
  if(key==="disallow"&&val)out.disallow.push(val);
  if(key==="crawl-delay"&&Number.isFinite(Number(val)))out.crawlDelay=Number(val);}
 out.disallow=out.disallow.slice(0,40);return out;
}
function shape(html,origin,{deep=false,base=origin,deepPaths=[]}={}){
 base=baseOf(html,base);
 const out={};
 const next=/<script[^>]*id=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/i.exec(html);
 if(next){try{const d=JSON.parse(next[1]);out.nextData={page:d.page??null,pagePropsKeys:keysOf(d.props?.pageProps,deep?4:2),buildIdPresent:!!d.buildId};if(deep&&deepPaths.length)out.nextDataDeep=Object.fromEntries(deepPaths.map(k=>[k,keysOf(k.split(".").reduce((v,x)=>v?.[x],d.props?.pageProps),6)]));}catch{out.nextData="unparsable";}}
 if(deep&&next){try{const d=JSON.parse(next[1]),q=d.props?.pageProps?.trpcState?.json?.queries??[];out.trpcQueries=q.slice(0,20).map(x=>({key:JSON.stringify(x.queryKey).replace(/\d{3,}/g,"N").slice(0,120),data:keysOf(x.state?.data,3)}));}catch{}}
 out.nuxt=/window\.__NUXT__|__NUXT_DATA__/.test(html);
 out.nextFlight=/self\.__next_f\.push/.test(html);
 out.jsonLd=(html.match(/application\/ld\+json/g)||[]).length;
 const tables=[...html.matchAll(/<table[\s\S]*?<\/table>/gi)].slice(0,6);
 out.tables=(html.match(/<table/gi)||[]).length;
 out.tableHeaders=tables.map(t=>[...t[0].matchAll(/<th[^>]*>([\s\S]*?)<\/th>/gi)].slice(0,20).map(m=>m[1].replace(/<[^>]+>/g,"").replace(/\s+/g," ").trim().slice(0,30)));
 const apis=new Set();for(const m of html.matchAll(/https?:\/\/([a-z0-9.-]*api[a-z0-9.-]*)(\/[A-Za-z0-9_\/.-]{0,60})?/gi))apis.add(m[1]+(m[2]||"").replace(/\d+/g,"N"));
 // Row labels (first cell of each row) describe stat-per-row tables; labels only, never values.
 // Only for tables without a Player header, and never linked cells (player and team names are linked).
 out.tableRowLabels=tables.map(t=>/<th[^>]*>\s*Player\s*<\/th>/i.test(t[0])?[]:[...t[0].matchAll(/<tr[^>]*>\s*<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].filter(m=>!/<a\s/i.test(m[1])).slice(0,45).map(m=>m[1].replace(/<[^>]+>/g,"").replace(/\s+/g," ").trim().slice(0,30)).filter(x=>x&&!/^\d/.test(x)));
 out.apiReferences=[...apis].slice(0,15);
 // Class-name frequencies for statistics-like elements (structure only, no text).
 const cls=new Map();for(const m of html.matchAll(/class=["']([^"']+)["']/gi))for(const c of m[1].split(/\s+/))if(/stat|game|map|player|team|score|table|mod-/i.test(c))cls.set(c,(cls.get(c)||0)+1);
 out.classCounts=[...cls].sort((a,b)=>b[1]-a[1]).slice(0,40);
 out.tablesAnyCase=(html.match(/<table\b/gi)||[]).length;
 // Masked markup skeleton around the first statistics block (deep pages only): tags and classes kept, every text run
 // replaced by N (number-like) or T (other text), attributes other than class dropped. No names or values survive.
 if(deep){const i=html.search(/class=["'][^"']*(ovw-table|vm-stats-game|wf-table-inset)/i);
  if(i>=0){const start=html.lastIndexOf("<",i),chunk=html.slice(start,start+60000);
   out.skeleton=chunk.replace(/<script[\s\S]*?<\/script>/gi,"").replace(/<(\/?)([a-z0-9]+)([^>]*)>/gi,(m,sl,tag,attrs)=>{const c=/class=["']([^"']*)["']/i.exec(attrs);return "<"+sl+tag.toLowerCase()+(c?" ."+c[1].trim().split(/\s+/).join("."):"")+">";})
    .replace(/>([^<]+)</g,(m,t)=>{const x=t.trim();return ">"+(x?(/^[-+]?[\d.,%:\/ ]+$/.test(x)?"N":"T"):"")+"<";}).replace(/\s+/g," ").slice(0,12000);}}
 const host=new URL(origin).host,links=new Map();
 for(const m of html.matchAll(/href=["']([^"'#?]+)["']/gi)){
  let u;try{u=new URL(m[1],base);}catch{continue;}
  if(u.host!==host)continue;
  // Names never appear: the slug after a leading numeric id or a player/team id is masked.
  const t=u.pathname.replace(/^(\/(?:players?|teams?)?\/?\d+)\/[^/]+/,"$1/SLUG").replace(/^\/\/+/,"/").replace(/\/\d+(?=\/|$)/g,"/N").replace(/\/[a-z0-9]+(-[a-z0-9]+){2,}(?=\/|$)/g,"/SLUG").replace(/(.)\/$/,"$1");
  links.set(t,(links.get(t)||0)+1);
 }
 out.linkPatterns=[...links].sort((a,b)=>b[1]-a[1]).slice(0,20);
 // Counts of per-player stat tokens anywhere in the page (including streamed Next.js data): shows whether a match page
 // carries player rows without logging any value.
 out.statTokens=Object.fromEntries(["kills","deaths","assists","adr","kast","rating","headshot","firstKills","player_stats","playerStats"].map(k=>[k,(html.match(new RegExp("\\b"+k+"\\b","gi"))||[]).length]));
 out.scriptSrcHosts=[...new Set([...html.matchAll(/<script[^>]+src=["']([^"']+)["']/gi)].map(m=>{try{return new URL(m[1],origin).host;}catch{return null;}}).filter(Boolean))].slice(0,8);
 return out;
}
async function site(name,{origin,seeds,chains=[],deepPaths=[]},client=fetch){
 const r={site:name,requests:0,robots:null,pages:[],stopped:null};let gap=GAP;
 const get=async path=>{
  if(r.requests>=MAX||r.stopped)return null;
  if(r.requests)await sleep(gap);
  r.requests++;
  const res=await client(origin+path,{headers:{"User-Agent":UA,Accept:"text/html,application/json;q=0.9,*/*;q=0.5"},redirect:"follow",signal:AbortSignal.timeout(20000)});
  const b=Buffer.from(await res.arrayBuffer());
  if([401,403,429].includes(res.status))r.stopped="http_"+res.status;
  return {status:res.status,type:res.headers.get("content-type"),bytes:b.length,digest:sha(b),finalPath:new URL(res.url||origin+path).pathname,body:b.toString("utf8")};
 };
 try{
  const rb=await get("/robots.txt");
  if(rb){r.robots={status:rb.status,...robotsStar(rb.status===200?rb.body:"")};if(r.robots.crawlDelay)gap=Math.max(gap,r.robots.crawlDelay*1000);}
  const allowed=path=>!(r.robots?.disallow??[]).some(d=>d&&(d.includes("*")?new RegExp("^"+d.replace(/[.+?^${}()|[\]\\]/g,"\\$&").replace(/\*/g,".*")).test(path):path.startsWith(d)));
  // Chains follow the first same-site link matching each step, to reach match and game pages.
  for(const c of chains){
   let path=c.start;
   for(let i=0;i<=c.steps.length;i++){
    if(!allowed(path)){r.pages.push({path,skipped:"robots_disallow"});break;}
    const p=await get(path);if(!p)break;
    const html=p.status===200&&/html/.test(p.type??"")?p.body:"";
    r.pages.push({path,chainStep:i,status:p.status,type:p.type,bytes:p.bytes,digest:p.digest,...(html?shape(html,origin,{deep:true,base:origin+path,deepPaths}):{})});
    if(i===c.steps.length||!html)break;
    let next=null;
    // Special step: a completed match id from BreakingPoint's embedded match list.
    if(c.steps[i]==="trpc:completedMatch"){try{const d=JSON.parse(/<script[^>]*id=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/i.exec(html)[1]);const q=(d.props.pageProps.trpcState.json.queries||[]).find(x=>JSON.stringify(x.queryKey).includes("fetchCompletedMatches"));const id=q?.state?.data?.[0]?.id;if(Number.isSafeInteger(id))next="/match/"+id;}catch{}}
    const re=new RegExp(c.steps[i]),pageBase=baseOf(html,origin+path);
    if(!next)for(const m of html.matchAll(/href=["']([^"'#]+)["']/gi)){let u;try{u=new URL(m[1],pageBase);}catch{continue;}if(u.origin===new URL(origin).origin&&re.test(u.pathname)){next=u.pathname+u.search;break;}}
    if(!next){r.pages.push({path,followFailed:c.steps[i]});break;}
    path=next;
   }
  }
  for(const s of seeds){
   if(!allowed(s)){r.pages.push({path:s,skipped:"robots_disallow"});continue;}
   const p=await get(s);if(!p)break;
   r.pages.push({path:s,status:p.status,type:p.type,bytes:p.bytes,digest:p.digest,finalPath:p.finalPath,...(p.status===200&&/html/.test(p.type??"")?shape(p.body,origin):{})});
  }
 }catch(e){r.error=String(e?.name||"error");}
 return r;
}
async function run(names=Object.keys(SITES),client=fetch){
 const out={kind:"esports_permitted_site_recon_v1",observedAt:new Date().toISOString(),sites:[]};
 for(const n of names)out.sites.push(await site(n,SITES[n],client));
 return out;
}
if(require.main===module)run(process.argv.slice(2).length?process.argv.slice(2):undefined).then(r=>{for(const s of r.sites)console.log(JSON.stringify(s));});
module.exports={run,shape,site,SITES,robotsStar,baseOf};
