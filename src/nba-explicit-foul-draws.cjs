"use strict";
// Restricted ESPN text-attributed personal fouls only. Never infer a beneficiary
// from free throws, participant ordering, player position or absence of a play.
const KIND="espn_explicit_personal_foul_draws_v1",norm=s=>typeof s==="string"?s.normalize("NFKC").trim().replace(/\s+/g," ").toLowerCase():"";
const id=x=>typeof x==="string"&&/^[1-9]\d*$/.test(x)||Number.isSafeInteger(x)&&x>0?String(x):null;
const integer=x=>Number.isSafeInteger(x)&&x>=0;
const typeOf=x=>norm(x);
const isTechnical=t=>/^(?:double )?technical foul$/.test(t)||t==="defensive three seconds";
const candidate=t=>/\bfoul\b/.test(t)&&!isTechnical(t);
const explicit=/^(.+?) (?:personal|shooting|offensive|loose[- ]ball|away[- ]from[- ]play|flagrant(?: [12])?) foul \((.+?) draws the foul\)[.]?$/i;
function roster(players,names){
 const byId=new Map(),byName=new Map(),official=new Set();
 for(const p of players??[]){
  const eid=id(p.espnId),pid=id(p.playerId),name=norm(names?.[eid]);
  if(!eid||!pid||official.has(pid)||byId.has(eid)||!integer(p.pf)||!p.team)return null;
  const x={eid,pid,team:p.team,pf:p.pf,name};
  byId.set(eid,x);official.add(pid);
  if(name){const list=byName.get(name)??[];list.push(x);byName.set(name,list);}
 }
 return {byId,byName};
}
function parseEvent(p,ix,teamCodes=null){
 const playId=id(p.id),t=typeOf(p.type?.text),text=p.text;
 if(!playId||!candidate(t)||typeof text!=="string"||text.length>240)return null;
 const m=explicit.exec(text.trim());if(!m)return null;
 const fouler=ix.byName.get(norm(m[1])),drawer=ix.byName.get(norm(m[2]));
 if(fouler?.length!==1||drawer?.length!==1||fouler[0].team===drawer[0].team)return null;
 const a=fouler[0],b=drawer[0],parts=Array.isArray(p.participants)?p.participants.map(q=>id(q?.athlete?.id)):[];
 if(parts.length!==2||new Set(parts).size!==2||!parts.includes(a.eid)||!parts.includes(b.eid))return null;
 const teamId=p.team?.id,sourceTeam=teamId!==undefined&&teamId!==null?teamCodes?.[id(teamId)]:p.sourceTeam??null;
 if((p.team!=null&&!sourceTeam)||(sourceTeam!==null&&sourceTeam!==a.team))return null;
 return {playId,type:p.type.text,text,participants:parts,committerId:a.pid,drawerId:b.pid,sourceTeam};
}
function inspect(plays,players,names,teamCodes=null){
 const ix=roster(players,names),events=[],observedNames={},held={};let candidatePlays=0;
 const hold=k=>{held[k]=(held[k]??0)+1;};
 if(!ix||!Array.isArray(plays)||!plays.length)return {kind:KIND,status:"unavailable",candidatePlays:0,events,observedNames,held};
 const ids=new Map();for(const p of plays){const k=id(p?.id);if(k)ids.set(k,(ids.get(k)??0)+1);}
 for(const p of plays){
  const t=typeOf(p?.type?.text);
  // A foul-looking text with no structured type is not silently accepted.
  if(!candidate(t)&&!(t===""&&/\bfoul\b/i.test(p?.text??"")))continue;
  candidatePlays++;
  if(!id(p.id)||ids.get(id(p.id))!==1){hold("duplicate_or_invalid_play_id");continue;}
  const e=parseEvent(p,ix,teamCodes);if(!e){hold("unverified_explicit_attribution");continue;}
  events.push(e);for(const k of e.participants)observedNames[k]=names[k];
 }
 const committed=new Map(),expected=[...ix.byId.values()].reduce((n,p)=>n+p.pf,0);
 for(const e of events)committed.set(e.committerId,(committed.get(e.committerId)??0)+1);
 const complete=expected>0&&events.length===candidatePlays&&events.length===expected&&[...ix.byId.values()].every(p=>(committed.get(p.pid)??0)===p.pf);
 return {kind:KIND,status:complete?"complete_box_reconciled":"explicit_observations_only",candidatePlays,expectedPersonalFouls:expected,events,observedNames,held};
}
// Reparse the retained explicit events and reconcile every player's observed
// committed fouls to the same verified box. Missing or partial data is null,
// not a zero rate. Source PF is still not independently measured.
function completeDraws(e,players){
 if(e?.kind!==KIND||e.status!=="complete_box_reconciled"||!Array.isArray(e.events)||!e.observedNames||!integer(e.candidatePlays)||!integer(e.expectedPersonalFouls)||e.expectedPersonalFouls===0||
    e.candidatePlays!==e.events.length||e.expectedPersonalFouls!==e.events.length||!e.held||Object.keys(e.held).length)return null;
 const ix=roster(players,e.observedNames);if(!ix)return null;
 const committed=new Map(),drawn=new Map([...ix.byId.values()].map(p=>[p.pid,0])),seen=new Set();
 for(const x of e.events){
  if(!x||seen.has(x.playId)||!Array.isArray(x.participants))return null;
  const z=parseEvent({id:x.playId,type:{text:x.type},text:x.text,sourceTeam:x.sourceTeam,participants:x.participants.map(k=>({athlete:{id:k}}))},ix);
  if(!z||x.committerId!==z.committerId||x.drawerId!==z.drawerId)return null;
  seen.add(x.playId);committed.set(x.committerId,(committed.get(x.committerId)??0)+1);drawn.set(x.drawerId,drawn.get(x.drawerId)+1);
 }
 return [...ix.byId.values()].every(p=>(committed.get(p.pid)??0)===p.pf)?drawn:null;
}
module.exports={KIND,inspect,completeDraws};
