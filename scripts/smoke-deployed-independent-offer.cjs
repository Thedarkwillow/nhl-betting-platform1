'use strict';
// Exercise the deployed viewer with an in-memory synthetic offer and public native data.
const {spawn} = require('node:child_process');
const {mkdtempSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join} = require('node:path');
const assert = require('node:assert/strict');
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
async function run() {
  const profile = mkdtempSync(join(process.env.RUNNER_TEMP || tmpdir(),'offer-smoke-'));
  const browser = spawn('google-chrome',['--headless','--no-sandbox','--disable-dev-shm-usage','--remote-debugging-port=9333','--user-data-dir='+profile,'about:blank'],{stdio:'ignore'});
  let ws;
  try {
    let target;
    for(let i=0;i<40&&!target;i++){
      await delay(250);
      target=await fetch('http://127.0.0.1:9333/json/list').then(r=>r.json()).then(xs=>xs.find(x=>x.type==='page')).catch(()=>null);
    }
    assert.ok(target,'Chrome startup');
    ws=new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((resolve,reject)=>{ws.onopen=resolve;ws.onerror=reject;});
    let next=0;
    const pending=new Map();
    ws.onmessage=e=>{const m=JSON.parse(e.data);if(pending.has(m.id)){pending.get(m.id)(m);pending.delete(m.id);}};
    const call=async(method,params)=>{
      const id=++next;
      const result=new Promise(resolve=>pending.set(id,resolve));
      ws.send(JSON.stringify({id,method,params}));
      const reply=await result;
      if(reply.error)throw Error(reply.error.message);
      return reply.result;
    };
    await call('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
    const url='https://thedarkwillow.github.io/nhl-betting-platform1/';
    await call('Page.navigate',{url});
    const evaluate=async(expression)=>{
      const r=await call('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});
      if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);
      return r.result.value;
    };
    let ready=false;
    for(let i=0;i<50&&!ready;i++){await delay(500);ready=await evaluate("document.readyState==='complete' && !!document.querySelector('[data-frozen-file]')");}
    assert.ok(ready,'Deployed frozen-file control');
    const result=await evaluate('('+browserCheck.toString()+')()');
    assert.equal(result.line,'0.5');
    assert.equal(result.side,'higher');
    assert.equal(result.rows,4);
    assert.ok(result.matches);
    console.log('Deployed mobile import opened the synthetic threshold for the matching public player and rendered four historical windows.');
  } finally {
    ws?.close();
    const exited=new Promise(resolve=>browser.once('exit',resolve));
    browser.kill();
    await Promise.race([exited,delay(2000)]);
    // The hosted runner removes RUNNER_TEMP after all Chrome subprocesses exit.
  }
}
async function browserCheck(){
  const p=await fetch('./data/independent-nfl-receiving-history.json').then(r=>r.json());
  const native=p.rows[0];
  const trial={kind:'independent_nfl_screenshot_trial_v1',clock:p.observedAt,sourceDigests:[p.sourceDigest],rows:[{
    market:'receiving',name:'Synthetic fixture',team:'TEST',opponent:'TEST2',playerId:native.playerId,
    line:0.5,side:'Higher',startAt:new Date(Date.parse(p.observedAt)+86400000).toISOString()
  }]};
  const input=document.querySelector('[data-frozen-file]');
  const transfer=new DataTransfer();
  transfer.items.add(new File([JSON.stringify(trial)],'fixture.json',{type:'application/json'}));
  input.files=transfer.files;input.dispatchEvent(new Event('change'));
  const box=document.querySelector('#rp-player-history');
  for(let i=0;i<100&&!box.querySelector('[data-history-windows] tbody tr');i++)await new Promise(resolve=>setTimeout(resolve,100));
  const form=box.querySelector('form');
  return {line:form.elements.line.value,side:form.elements.side.value,matches:form.elements.scope.value.includes(native.playerId),
    rows:box.querySelectorAll('[data-history-windows] tbody tr').length};
}
run().catch(e=>{console.error(e);process.exitCode=1;});
