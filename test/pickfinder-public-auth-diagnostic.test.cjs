'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {interpret,observeSubmit}=require('../scripts/pickfinder-public-auth-diagnostic.cjs');
test('classifies visible post-login evidence without inventing a cause',()=>{
 assert.equal(interpret({route:'sign_in',passwordField:true}),'password_form_still_visible');
 assert.equal(interpret({route:'sign_in',passwordField:true,genericError:true}),'password_form_with_unclassified_notice');
 assert.equal(interpret({credentialsRejected:true}),'credential_error_visible');
 assert.equal(interpret({challengeFrame:true}),'verification_surface_visible');
 assert.equal(interpret({codeField:true}),'verification_surface_visible');
 assert.equal(interpret({route:'other_origin'}),'off_origin_navigation_observed');
 assert.equal(interpret({}),'no_classified_completion_signal');
 assert.equal(interpret(null),'post_login_state_unavailable');
});

test('passes through only classifications and status codes for POSTs observed around submit',()=>{
 const {EventEmitter}=require('node:events'),page=new EventEmitter();
 let report;
 const stop=observeSubmit(page,value=>{report=value;});
 const request=(path,method='POST',resource='xhr')=>({method:()=>method,resourceType:()=>resource,url:()=>`https://example.test/${path}?secret=fixture-only`});
 const login=request('v1/client/sign_ins/opaque/attempt_first_factor');
 const telemetry=request('v1/events');
 const failed=request('login');
 const ignored=request('sign-in','GET');
 for(const req of [login,telemetry,failed,ignored])page.emit('request',req);
 page.emit('response',{request:()=>login,status:()=>422});
 page.emit('response',{request:()=>telemetry,status:()=>204});
 page.emit('requestfailed',failed);
 stop();
 assert.deepEqual(report,{postCount:3,dropped:0,posts:[{kind:'sign_in_route',status:422,failedBeforeResponse:false},
  {kind:'other_post',status:204,failedBeforeResponse:false},{kind:'sign_in_route',status:null,failedBeforeResponse:true}]});
 assert.doesNotMatch(JSON.stringify(report),/example|secret|opaque|first_factor/);
 assert.equal(page.listenerCount('request'),0);
});

test('only the exact HTTPS Google Accounts destination counts',()=>{
 const {routeCategory}=require('../scripts/pickfinder-public-auth-diagnostic.cjs');
 assert.equal(routeCategory('https://accounts.google.com/o/oauth2/auth?fixture=yes'),'google_accounts');
 assert.equal(routeCategory('https://accounts.google.com.example.test/sign-in'),'other');
 assert.equal(routeCategory('http://accounts.google.com/sign-in'),'other');
 assert.equal(routeCategory('https://www.pickfinder.app/sign-in'),'pickfinder_sign_in');
});
