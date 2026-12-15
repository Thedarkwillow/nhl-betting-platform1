"use strict";
// Verifies the DEPLOYED website at representative Android viewports with a real browser.
// Counts-only receipt; screenshots are uploaded as workflow artifacts (public site content only).
const URL_ROOT=process.env.SITE_URL||"https://thedarkwillow.github.io/nhl-betting-platform1/";
const VIEWPORTS=[{name:"android_small_360x640",width:360,height:640},{name:"pixel_5_393x851",width:393,height:851},{name:"galaxy_s20_412x915",width:412,height:915}];
const UA="Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36";
async function checkViewport(browser,vp,dir){
 const ctx=await browser.newContext({viewport:{width:vp.width,height:vp.height},userAgent:UA,isMobile:true,hasTouch:true,deviceScaleFactor:2}),page=await ctx.newPage();
 const consoleErrors=[],failedRequests=[];let siteServerErrors=0;
 page.on("console",m=>{if(m.type()==="error")consoleErrors.push(m.text().slice(0,120));});
 page.on("requestfailed",r=>failedRequests.push(r.url().replace(/\?.*/,"").slice(-80)));
 page.on("response",r=>{if(r.status()>=500&&isSiteUrl(r.url()))siteServerErrors++;if(r.status()>=400)failedRequests.push(r.status()+" "+r.url().replace(/\?.*/,"").slice(-80));});
 await page.goto(URL_ROOT+"?mobile="+Date.now(),{waitUntil:"networkidle",timeout:60000});
 const r={viewport:vp.name};
 r.horizontalOverflowPx=await page.evaluate(()=>Math.max(0,document.documentElement.scrollWidth-window.innerWidth));
 r.navLinks=await page.locator('nav[aria-label="Main sections"] a').count();
 // Navigation: tapping a main-section link scrolls to its anchor.
 const first=page.locator('nav[aria-label="Main sections"] a').first();
 if(r.navLinks){const href=await first.getAttribute("href");await first.tap().catch(()=>first.click());r.navAnchorExists=!!href&&await page.locator(href).count()>0;}
 // Published data panels loaded and not stuck on the loading placeholder.
 for(const [key,id] of [["gradePanel","paperGradePerformance"],["secondaryPanel","nbaSecondaryPerformance"],["modelPanel","modelChallengers"],["revisionsPanel","modelRevisions"]]){
  const loc=page.locator("#"+id);r[key+"Present"]=await loc.count()>0;
  r[key+"Loaded"]=r[key+"Present"]&&!/Loading/.test(await loc.innerText());
  r[key+"HorizontalOverflow"]=r[key+"Present"]?await loc.evaluate(el=>el.scrollWidth>el.clientWidth+1&&getComputedStyle(el).overflowX==="visible"):null;
 }
 r.revisionsPanelShowsGate=/Untouched slates/.test(await page.locator("#modelRevisions").innerText().catch(()=>""));
 r.modelPanelShowsFullContext=/Full-context/.test(await page.locator("#modelChallengers").innerText().catch(()=>""));
 // Player profiles: list loads, a profile opens, tier tabs switch, prop cards expand, and nothing overflows.
 const pp=page.locator("#playerProfiles");r.playerProfilesPresent=await pp.count()>0;
 if(r.playerProfilesPresent){
  r.playerProfilesListed=await page.locator("#playerProfiles .pp-player").count().catch(()=>0);
  if(r.playerProfilesListed){const press=l=>l.evaluate(e=>e.click());await press(page.locator("#playerProfiles .pp-player").first());await page.waitForTimeout(400);
   r.playerProfileProps=await page.locator("#ppProfile .pp-prop").count();
   const card=page.locator("#ppProfile .pp-prop summary").first();if(await card.count()){await press(card);r.playerProfileCardExpanded=await page.locator("#ppProfile .pp-prop[open]").count()>0;}
   const tabs=page.locator("#ppProfile .pp-tab");r.playerProfileTierTabs=await tabs.count();
   if(r.playerProfileTierTabs>1){await press(tabs.nth(1));await page.waitForTimeout(200);r.playerProfileTabSwitched=true;}
   r.playerProfileHistoryLabelled=/past results, not probabilities/.test(await pp.innerText());}
  else{
   // An empty list is only acceptable when the deployed board itself has zero rows (before the
   // day's first capture) and the page says so; a list that is empty while rows exist still fails.
   r.publishedBoardRows=await page.evaluate(async()=>{try{const x=await fetch("./data/multisport-board-model-research.json?v="+Date.now(),{cache:"no-store"});if(!x.ok)return null;const d=await x.json();return Array.isArray(d.rows)?d.rows.length:null;}catch{return null;}});
   const fresh=await page.locator("#ppFreshness").innerText().catch(()=>"");
   r.playerProfilesEmptyStateShown=/\b0 players\b/.test(fresh)&&/No players match/.test(await page.locator("#ppList").innerText().catch(()=>""));
  }
  r.playerProfilesHorizontalOverflow=await pp.evaluate(el=>el.scrollWidth>el.clientWidth+1);
 }
 // Research lineup check: panel present, runs, shows the worst-case headline, no horizontal overflow.
 r.lineupCheckPresent=await page.locator("#lineupResearchCheck").count()>0;
 if(r.lineupCheckPresent){await page.evaluate(()=>{document.querySelector("#lineupResearchCheck details").open=true;document.getElementById("lrcRun").click();});
  r.lineupCheckRan=await page.waitForSelector("#lineupResearchCheck .lrc-ev",{timeout:30000}).then(()=>true).catch(()=>false);
  r.lineupCheckWorstCase=r.lineupCheckRan&&/worst case/.test(await page.locator("#lineupResearchCheck .lrc-ev").innerText());
  r.lineupCheckOverflow=await page.locator("#lineupResearchCheck").evaluate(el=>el.scrollWidth>el.clientWidth+1);}
 r.gradePanelShowsExcludingDemons=/Excluding Demons/.test(await page.locator("#paperGradePerformance").innerText().catch(()=>""));
 // Filters respond: the tier selector exists and accepts a change without console errors.
 const tier=page.locator("#tier");r.tierFilterPresent=await tier.count()>0;
 if(r.tierFilterPresent){const opts=await tier.locator("option").allTextContents();r.tierOptions=opts.length;r.tierOptionsNamed=["goblin","demon","standard"].filter(k=>opts.some(o=>o.toLowerCase().includes(k))).length;
  if(opts.length>1)await tier.selectOption({index:1}).catch(()=>{});}
 r.sportOrBoardControls=await page.locator("#boardMode").count();
 // Tap targets: visible buttons/links under 24px high are reported.
 const small=await page.evaluate(()=>[...document.querySelectorAll("a,button,select,input")].filter(e=>{const b=e.getBoundingClientRect();return b.width>0&&b.height>0&&b.height<24&&getComputedStyle(e).visibility!=="hidden";}).map(e=>e.tagName.toLowerCase()+(e.type?"["+e.type+"]":"")+(e.closest("nav")?"@nav":e.closest("[id]")?"@"+e.closest("[id]").id.slice(0,30):"")));
 r.smallTapTargets=small.length;r.smallTapTargetGroups=small.reduce((o,k)=>{o[k]=(o[k]||0)+1;return o;},{});
 await page.waitForTimeout(3000);
 r.liveScoreboardStatus=await page.locator("[data-event-status]").first().innerText().then(t=>/Checking/.test(t)?"stuck_checking":/unavailable|could not|failed|offline/i.test(t)?"reported_unavailable":"ok").catch(()=>"absent");
 r.consoleErrors=consoleErrors.length;r.failedRequests=failedRequests.length;r.failedRequestSamples=failedRequests.slice(0,5);r.siteServerErrors=siteServerErrors;
 if(dir)await page.screenshot({path:dir+"/"+vp.name+".png",fullPage:false});
 await ctx.close();return r;
}
// A viewport whose own GitHub Pages assets returned 5xx is re-checked once; the retry must pass on its own.
function isSiteUrl(u){try{return new URL(u).hostname==="thedarkwillow.github.io";}catch{return false;}}
function shouldRetry(r){return (r.siteServerErrors||0)>0&&problemsFor([r]).length>0;}
function emptyBoardAccepted(r){return !r.playerProfilesListed&&r.publishedBoardRows===0&&r.playerProfilesEmptyStateShown===true;}
function problemsFor(results){
 const problems=[];
 for(const r of results){
  if(r.horizontalOverflowPx>1)problems.push(r.viewport+": page scrolls horizontally by "+r.horizontalOverflowPx+"px");
  if(!r.navAnchorExists)problems.push(r.viewport+": main navigation anchor missing");
  if(!r.gradePanelLoaded)problems.push(r.viewport+": graded performance panel not loaded");
  if(r.playerProfilesPresent&&!r.playerProfilesListed&&!emptyBoardAccepted(r))problems.push(r.viewport+": player profiles list empty");
  if(r.playerProfilesPresent&&r.playerProfilesListed&&!r.playerProfileProps)problems.push(r.viewport+": player profile did not open");
  if(r.playerProfilesPresent&&r.playerProfileProps&&!r.playerProfileCardExpanded)problems.push(r.viewport+": profile prop card does not expand");
  if(r.playerProfilesPresent&&r.playerProfilesHorizontalOverflow)problems.push(r.viewport+": player profiles overflow horizontally");
  if(r.playerProfilesPresent&&r.playerProfilesListed&&!r.playerProfileHistoryLabelled)problems.push(r.viewport+": profile history not labelled as past results");
  if(r.lineupCheckPresent&&!r.lineupCheckWorstCase)problems.push(r.viewport+": lineup research check did not run");
  if(r.lineupCheckPresent&&r.lineupCheckOverflow)problems.push(r.viewport+": lineup research check overflows");
  if(!r.tierFilterPresent)problems.push(r.viewport+": tier filter missing");
  if(((r.smallTapTargetGroups||{})["a@nav"]??0)>0)problems.push(r.viewport+": navigation links below 24px tall ("+r.smallTapTargetGroups["a@nav"]+")");
 }
 return problems;
}
async function main(){
 const {chromium}=require("playwright"),dir=process.env.SHOT_DIR||null;
 if(dir)require("fs").mkdirSync(dir,{recursive:true});
 const browser=await chromium.launch(),results=[];
 try{for(const vp of VIEWPORTS){let r=await checkViewport(browser,vp,dir);
  if(shouldRetry(r)){const first={siteServerErrors:r.siteServerErrors,problems:problemsFor([r]),failedRequestSamples:r.failedRequestSamples};r=await checkViewport(browser,vp,dir);r.retriedAfterSiteServerError=first;}
  results.push(r);}}finally{await browser.close();}
 const problems=problemsFor(results);
 console.log(JSON.stringify({kind:"mobile_site_verification_v1",site:"deployed_github_pages",viewports:results,problems,ok:problems.length===0}));
 if(problems.length)process.exitCode=1;
}
if(require.main===module)main().catch(e=>{console.log(JSON.stringify({kind:"mobile_site_verification_v1",ok:false,error:String(e?.message||e).slice(0,200)}));process.exitCode=1;});
module.exports={VIEWPORTS,checkViewport,problemsFor,emptyBoardAccepted,shouldRetry,isSiteUrl};
