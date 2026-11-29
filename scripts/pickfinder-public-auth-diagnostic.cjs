'use strict';
const {openHostedBoard,RunnerStageError}=require('./pickfinder-unattended-runner.cjs');
const {preflight}=require('./pickfinder-public-morning-preflight.cjs');

function readSignals(){
 const visible=e=>Boolean(e&&e.getClientRects().length&&getComputedStyle(e).visibility==='visible');
 const any=s=>Array.from(document.querySelectorAll(s)).some(visible);
 const body=document.body?.innerText?.slice(0,12000)||'';
 const notice=Array.from(document.querySelectorAll('[role=alert],[aria-live=assertive],[data-error=true]')).filter(visible).map(e=>e.innerText).join(' ').slice(0,4000);
 const onPickFinder=location.origin==='https://www.pickfinder.app';
 return {
  route:!onPickFinder?'other_origin':/^\/(sign-in|sign-up)(\/|$)/.test(location.pathname)?'sign_in':location.pathname==='/props'?'props':'other_same_origin',
  accountMenu:any('button[aria-label="Open user menu"]'),
  passwordField:any('input[type=password]'),
  codeField:any('input[autocomplete="one-time-code"]'),
  challengeFrame:any('iframe[src*="challenges.cloudflare.com"],iframe[src*="hcaptcha.com"],iframe[src*="recaptcha"]'),
  verificationText:/verify (?:your (?:email|identity)|you are human)|enter (?:the |your )?(?:verification|security) code|check your (?:email|inbox)|two[- ](?:factor|step) verification/i.test(body),
  credentialsRejected:/incorrect (?:password|email)|invalid (?:email or password|credentials)|password is incorrect|wrong password/i.test(notice),
  rateLimited:/too many attempts|rate limit|try again later/i.test(notice),
  genericError:notice.trim().length>0
 };
}

function interpret(s){
 if(!s)return 'post_login_state_unavailable';
 if(s.accountMenu)return 'account_menu_visible';
 if(s.credentialsRejected)return 'credential_error_visible';
 if(s.rateLimited)return 'rate_limit_notice_visible';
 if(s.codeField||s.challengeFrame||s.verificationText)return 'verification_surface_visible';
 if(s.route==='other_origin')return 'off_origin_navigation_observed';
 if(s.route==='sign_in'&&s.passwordField)return s.genericError?'password_form_with_unclassified_notice':'password_form_still_visible';
 return 'no_classified_completion_signal';
}

// Passive metadata only. Never read request headers, bodies, response bodies or errors.
function observeSubmit(page,finish){
 const requests=new Map();
 let dropped=0;
 const onRequest=req=>{
  if(req.method()!=='POST'||!['fetch','xhr','document'].includes(req.resourceType()))return;
  if(requests.size>=32){dropped++;return;}
  let kind='other_post';
  try{
   const path=new URL(req.url()).pathname;
   if(/(?:^|\/)sign[_-]?ins?(?:\/|$)|(?:^|\/)attempt[_-](?:first|second)[_-]factor(?:\/|$)|(?:^|\/)login(?:\/|$)/i.test(path))kind='sign_in_route';
  }catch{}
  requests.set(req,{kind,status:null,failedBeforeResponse:false});
 };
 const onResponse=res=>{
  const rec=requests.get(res.request()),code=res.status();
  if(rec&&Number.isInteger(code)&&code>=100&&code<=599)rec.status=code;
 };
 const onFailed=req=>{const rec=requests.get(req);if(rec&&rec.status===null)rec.failedBeforeResponse=true;};
 const hooks=[['request',onRequest],['response',onResponse],['requestfailed',onFailed]];
 for(const [name,fn] of hooks)page.on(name,fn);
 return ()=>{
  for(const [name,fn] of hooks)page.off(name,fn);
  finish({postCount:requests.size+dropped,dropped,posts:[...requests.values()]});
  requests.clear();
 };
}

async function main(env=process.env){
 if(env.GITHUB_REF!=='refs/heads/main'||!['push','workflow_dispatch'].includes(env.GITHUB_EVENT_NAME)||
    env.PICKFINDER_AUTOMATION_AUTHORIZED!=='1')throw Error('diagnostic_invocation_refused');
 if(!preflight(env).proceed){console.log(JSON.stringify({diagnostic:'protected_morning_hour',providerRequests:0}));return;}
 let observed,submitNetwork;
 try{
  const {chromium}=require('playwright');
  const {context}=await openHostedBoard(chromium,env,undefined,{diagnose:async page=>{observed=await page.evaluate(readSignals);},observePasswordSubmit:page=>observeSubmit(page,report=>{submitNetwork=report;})});
  await context.close();
  console.log(JSON.stringify({diagnostic:'premium_session_verified',submitNetwork:submitNetwork??null,collectionStarted:false,paidApiRequests:0}));
 }catch(e){
  const stage=e instanceof RunnerStageError&&/^[a-z_]{1,90}$/.test(e.stage)?e.stage:'unclassified';
  console.log(JSON.stringify({diagnostic:interpret(observed),stage,authMode:env.PICKFINDER_STORAGE_STATE?'existing_state':'password',
   signals:observed??null,submitNetwork:submitNetwork??null,collectionStarted:false,paidApiRequests:0,rawContentLogged:false}));
 }
}
module.exports={readSignals,interpret,observeSubmit};
if(require.main===module)main().catch(()=>{console.error('PickFinder diagnostic refused');process.exitCode=1;});
