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
const heldReasons=new Set(["duplicate_or_invalid_play_id","unverified_explicit_attribution","roster_unverified","plays_unavailable","structured_type_unverified","foul_text_unavailable","explicit_sentence_unverified","committer_name_unmatched","committer_name_ambiguous","drawer_name_unmatched","drawer_name_ambiguous","same_team_attribution","participants_unverified","source_team_unmatched","source_team_conflict"]);
function parseEvent(p,ix,teamCodes=null,diagnose=()=>{}){
 const hold=k=>{diagnose(k);return null;};
 const playId=id(p.id),t=typeOf(p.type?.text),text=p.text;
 if(!playId)return hold("duplicate_or_invalid_play_id");
 if(!candidate(t))return hold("structured_type_unverified");
 if(typeof text!=="string"||text.length>240)return hold("foul_text_unavailable");
 const m=explicit.exec(text.trim());if(!m)return hold("explicit_sentence_unverified");
 const fouler=ix.byName.get(norm(m[1])),drawer=ix.byName.get(norm(m[2]));
 if(!fouler?.length)return hold("committer_name_unmatched");
 if(fouler.length!==1)return hold("committer_name_ambiguous");
 if(!drawer?.length)return hold("drawer_name_unmatched");
 if(drawer.length!==1)return hold("drawer_name_ambiguous");
 if(fouler[0].team===drawer[0].team)return hold("same_team_attribution");
 const a=fouler[0],b=drawer[0],parts=Array.isArray(p.participants)?p.participants.map(q=>id(q?.athlete?.id)):[];
 if(parts.length!==2||new Set(parts).size!==2||!parts.includes(a.eid)||!parts.includes(b.eid))return hold("participants_unverified");
 const teamId=p.team?.id,sourceTeam=teamId!==undefined&&teamId!==null?teamCodes?.[id(teamId)]:p.sourceTeam??null;
 if(p.team!=null&&!sourceTeam)return hold("source_team_unmatched");
 if(sourceTeam!==null&&sourceTeam!==a.team)return hold("source_team_conflict");
 return {playId,type:p.type.text,text,participants:parts,committerId:a.pid,drawerId:b.pid,sourceTeam};
}
function inspect(plays,players,names,teamCodes=null){
 const ix=roster(players,names),events=[],observedNames={},held={};let candidatePlays=0;
 const hold=k=>{held[k]=(held[k]??0)+1;};
 if(!ix||!Array.isArray(plays)||!plays.length){hold(!ix?"roster_unverified":"plays_unavailable");return {kind:KIND,status:"unavailable",candidatePlays:0,events,observedNames,held};}
 const ids=new Map();for(const p of plays){const k=id(p?.id);if(k)ids.set(k,(ids.get(k)??0)+1);}
 for(const p of plays){
  const t=typeOf(p?.type?.text);
  // A foul-looking text with no structured type is not silently accepted.
  if(!candidate(t)&&!(t===""&&/\bfoul\b/i.test(p?.text??"")))continue;
  candidatePlays++;
  if(!id(p.id)||ids.get(id(p.id))!==1){hold("duplicate_or_invalid_play_id");continue;}
  const e=parseEvent(p,ix,teamCodes,hold);if(!e)continue;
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
// Counts-only disposition of existing immutable normalized evidence. A stored
// claim or partial observation is not proof of a complete player rate.
function auditEvidence(e,verified,report){
 const count=k=>{report.byStatus[k]=(report.byStatus[k]??0)+1;};
 if(e===undefined){count("legacy_no_evidence");return;}
 if(!e||e.kind!==KIND||!["unavailable","explicit_observations_only","complete_box_reconciled"].includes(e.status)||
    !Array.isArray(e.events)||!integer(e.candidatePlays)||e.events.length>e.candidatePlays||!e.held||typeof e.held!=="object"||Array.isArray(e.held)||
    !Object.values(e.held).every(integer)||e.status!=="unavailable"&&!integer(e.expectedPersonalFouls)){
  count("invalid_evidence_contract");return;
 }
 report.candidatePlays+=e.candidatePlays;report.observedAttributedEvents+=e.events.length;
 if(integer(e.expectedPersonalFouls))report.expectedPersonalFouls+=e.expectedPersonalFouls;
 for(const [k,n] of Object.entries(e.held)){
  const key=heldReasons.has(k)?k:"legacy_or_unverified_reason";
  report.held[key]=(report.held[key]??0)+n;
 }
 if(e.status==="complete_box_reconciled")count(verified?"complete_replay_verified":"complete_replay_rejected");
 else if(e.status==="unavailable")count("source_unavailable");
 else count(e.events.length?"partial_attribution":"no_explicit_attribution");
}
module.exports={KIND,inspect,completeDraws,auditEvidence};
