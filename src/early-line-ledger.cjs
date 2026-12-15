"use strict";
// Early-line (new prop) ledger: owner request Dec 14 2026 UTC. Pure functions only (no network, no archive).
// A separate labelled slice: it never changes the 6/9 AM freezes, frozen models, snapshots or qualification.
//
// State is keyed by original offer ID. Each poll compares the current pregame board of every scope that was
// fetched successfully against the state and emits events:
//   new_offer    an offer ID never seen before (newFamily=true when its player/game/market/tier was never seen either,
//                i.e. a genuine opening line; false for an added alternate rung or a repost under a new ID)
//   line_change  the same offer ID now shows a different line
//   removed      the offer ID is no longer on a successfully fetched board
//   reposted     a removed offer ID is back
// A scope whose fetch failed emits nothing: a failed request is never evidence that an offer was removed.
const dt=Date.parse;
const KIND_EVENTS="restricted_early_line_events_v1",KIND_BASE="restricted_early_line_base_v1";
const familyKey=o=>JSON.stringify([o.platform,o.sport,o.providerPlayerId,o.providerEventId,o.market,o.tier]);
const offerKey=o=>JSON.stringify([o.platform,o.sport,o.offerId]);
const scopeOf=o=>o.platform+"|"+o.sport;

// PrizePicks partner tuple (COLUMNS order) -> observation. Pregame, single-player, non-live offers only.
function fromPartnerTuple(sport,tuple,columns,at){
 if(!Array.isArray(tuple)||tuple.length!==columns.length)return null;
 const r=Object.fromEntries(columns.map((k,i)=>[k,tuple[i]]));
 if(typeof r.projectionId!=="string"||!r.projectionId||r.status!=="pre_game"||r.inGame===true||r.isLive===true||r.combo===true||
  !Number.isFinite(r.line)||!Number.isFinite(dt(r.eventStartsAt))||!(dt(r.eventStartsAt)>dt(at)))return null;
 return {platform:"PrizePicks",sport,offerId:r.projectionId,providerPlayerId:r.providerPlayerId??null,providerEventId:r.providerGameId??null,
  player:r.player??null,market:r.market??null,period:r.period??null,tier:r.tier??null,line:r.line,startAt:new Date(dt(r.eventStartsAt)).toISOString(),
  boardTime:r.boardTime??null,lineUpdatedAt:r.lineUpdatedAt??null,source:tuple};
}
// Underdog decoded entry (scripts/underdog-native-morning.cjs decode) -> observation.
function fromUnderdogEntry(sport,e,at){
 const n=e?.native;
 if(!n||typeof e.offerId!=="string"||!Number.isFinite(n.threshold)||!Number.isFinite(dt(n.startAt))||!(dt(n.startAt)>dt(at)))return null;
 return {platform:"Underdog",sport,offerId:e.offerId,providerPlayerId:e.providerPlayerId??null,providerEventId:e.providerEventId??null,
  player:n.player??null,market:n.sourceMarket??null,period:e.scope?.period??null,tier:n.lineType??null,line:n.threshold,startAt:new Date(dt(n.startAt)).toISOString(),
  boardTime:null,lineUpdatedAt:n.updatedAt??null,source:e};
}

// Empty state, or the carried-over state of a previous day. Offers whose games have started are dropped.
function prune(state,at){
 const offers={},families={},scopes=[...(state?.scopes??[])];
 for(const [k,o] of Object.entries(state?.offers??{}))if(dt(o.startAt)>dt(at))offers[k]=o;
 for(const o of Object.values(offers))families[o.family]??=state.families?.[o.family]??o.firstSeenAt;
 return {offers,families,scopes};
}

// Seed a state from a board without calling anything "new" (first run or a gap): first-seen times are unknown.
function seed(observations,at,okScopes=[...new Set(observations.map(scopeOf))]){
 const state={offers:{},families:{},scopes:[...okScopes]};
 for(const o of observations){const f=familyKey(o);
  state.offers[offerKey(o)]={family:f,platform:o.platform,sport:o.sport,offerId:o.offerId,line:o.line,firstLine:null,firstSeenAt:null,
   lastSeenAt:at,startAt:o.startAt,removedAt:null,seededAt:at};
  state.families[f]??=null;}
 return state;
}

// Compare one poll with the state. okScopes lists "Platform|Sport" scopes fetched successfully at `at`.
function diff(state,observations,okScopes,at,{afterGapMinutes=null}={}){
 const ok=new Set(okScopes),next={offers:{...state.offers},families:{...state.families},scopes:[...new Set([...(state.scopes??[]),...okScopes])]},events=[],seen=new Set();
 for(const o of observations){
  if(!ok.has(scopeOf(o)))continue;
  const k=offerKey(o);if(seen.has(k))continue;seen.add(k);
  const f=familyKey(o),prev=next.offers[k];
  if(!prev){
   const newFamily=!Object.hasOwn(next.families,f);
   events.push({type:"new_offer",newFamily,...(afterGapMinutes?{afterGapMinutes}:{}),at,platform:o.platform,sport:o.sport,offerId:o.offerId,family:f,player:o.player,market:o.market,
    tier:o.tier,line:o.line,startAt:o.startAt,observedAt:o.observedAt??at,boardTime:o.boardTime,lineUpdatedAt:o.lineUpdatedAt,source:o.source});
   if(newFamily)next.families[f]=at;
   next.offers[k]={family:f,platform:o.platform,sport:o.sport,offerId:o.offerId,line:o.line,firstLine:o.line,firstSeenAt:at,lastSeenAt:at,
    startAt:o.startAt,removedAt:null,newFamily};
   continue;
  }
  const cur={...prev,lastSeenAt:at,startAt:o.startAt};
  if(prev.removedAt){events.push({type:"reposted",at,platform:o.platform,sport:o.sport,offerId:o.offerId,family:f,removedAt:prev.removedAt,
   previousLine:prev.line,line:o.line});cur.removedAt=null;}
  else if(prev.line!==o.line)events.push({type:"line_change",at,platform:o.platform,sport:o.sport,offerId:o.offerId,family:f,
   previousLine:prev.line,line:o.line,firstLine:prev.firstLine,firstSeenAt:prev.firstSeenAt,lineUpdatedAt:o.lineUpdatedAt});
  cur.line=o.line;next.offers[k]=cur;
 }
 for(const [k,o] of Object.entries(next.offers)){
  if(seen.has(k)||o.removedAt||!ok.has(o.platform+"|"+o.sport)||!(dt(o.startAt)>dt(at)))continue;
  events.push({type:"removed",at,platform:o.platform,sport:o.sport,offerId:o.offerId,family:o.family,line:o.line});
  next.offers[k]={...o,removedAt:at};
 }
 return {state:next,events};
}

// Rebuild state from a day's base plus its event docs (in order).
function replay(base,eventDocs){
 let state={offers:{...(base?.state?.offers??{})},families:{...(base?.state?.families??{})},scopes:[...(base?.state?.scopes??[])]};
 for(const d of eventDocs){
  state.scopes=[...new Set([...state.scopes,...(d.okScopes??[]),...(d.seededScopes??[])])];
  // Scopes first fetched successfully after the base was written are seeded silently (first-seen unknown).
  for(const o of d.seededOffers??[]){const k=JSON.stringify([o.platform,o.sport,o.offerId]);
   if(!state.offers[k])state.offers[k]={family:o.family,platform:o.platform,sport:o.sport,offerId:o.offerId,line:o.line,firstLine:null,firstSeenAt:null,
    lastSeenAt:d.at,startAt:o.startAt,removedAt:null,seededAt:d.at};
   if(!Object.hasOwn(state.families,o.family))state.families[o.family]=null;}
  for(const e of d.events??[]){
   const k=JSON.stringify([e.platform,e.sport,e.offerId]),prev=state.offers[k];
   if(e.type==="new_offer"){if(e.newFamily||!Object.hasOwn(state.families,e.family))state.families[e.family]=e.at;
    state.offers[k]={family:e.family,platform:e.platform,sport:e.sport,offerId:e.offerId,line:e.line,firstLine:e.line,firstSeenAt:e.at,lastSeenAt:e.at,
     startAt:e.startAt,removedAt:null,newFamily:e.newFamily};}
   else if(prev&&e.type==="line_change")state.offers[k]={...prev,line:e.line,lastSeenAt:e.at};
   else if(prev&&e.type==="removed")state.offers[k]={...prev,removedAt:e.at};
   else if(prev&&e.type==="reposted")state.offers[k]={...prev,line:e.line,removedAt:null,lastSeenAt:e.at};
  }
  // lastSeenAt for unchanged offers is not tracked per poll (it would make every doc as large as the board).
 }
 return state;
}

// Counts only (safe to log publicly).
function summarize(events){
 const out={};
 for(const e of events){const k=e.platform+"|"+e.sport,s=out[k]??={new_offer:0,newFamily:0,line_change:0,removed:0,reposted:0};
  s[e.type]++;if(e.type==="new_offer"&&e.newFamily)s.newFamily++;}
 return out;
}
module.exports={KIND_EVENTS,KIND_BASE,familyKey,offerKey,fromPartnerTuple,fromUnderdogEntry,prune,seed,diff,replay,summarize};
