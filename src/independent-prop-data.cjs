"use strict";

const SPORTS = new Set(["NBA", "NHL", "NFL", "CS2", "DOTA2"]);
const BOOKS = new Set(["PrizePicks", "Underdog"]);
const ESPORTS = new Set(["CS2", "DOTA2"]);
const SIDES = new Set(["higher", "lower"]);
const iso = (v) => typeof v === "string" && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(v) ? Date.parse(v) : NaN;
const id = (v) => typeof v === "string" && v.length > 0 && v.trim() === v;
const digest = (v) => typeof v === "string" && /^[a-f0-9]{64}$/.test(v);
const key = (...parts) => JSON.stringify(parts);
const qualified = (r, type) => r?.sourceClass === type && r.identityVerified === true &&
  r.scopeVerified === true && id(r.source) && digest(r.receipt);
const arrays = (v) => Array.isArray(v) ? v : [];

function scope(r, eventBound) {
  if (!SPORTS.has(r?.sport) || ![r.market, r.period, r.rulesId].every(id)) return null;
  if (!ESPORTS.has(r.sport)) {
    if (r.segment != null) return null;
    return [r.sport, r.market, r.period, r.rulesId];
  }
  const s = r.segment;
  if (!s || !["map", "series"].includes(s.kind) || !id(s.ordinalScope) ||
      (eventBound && !id(s.id))) return null;
  return [r.sport, r.market, r.period, r.rulesId, s.kind, s.ordinalScope, eventBound ? s.id : null];
}

function identities(r) {
  return [r?.eventId, r?.playerId, r?.teamId, r?.opponentId].every(id) &&
    r.teamId !== r.opponentId && Number.isFinite(iso(r.startAt));
}

function offerValid(r, t) {
  return (qualified(r, "operator_native") || qualified(r, "operator_partner")) &&
    BOOKS.has(r.platform) && id(r.offerId) && id(r.variant) && SIDES.has(r.side) &&
    Number.isFinite(r.line) && identities(r) && scope(r, true) &&
    iso(r.observedAt) <= t && iso(r.observedAt) < iso(r.startAt);
}

function finalValid(r, t) {
  return qualified(r, "independent_result") && r.final === true && identities(r) && scope(r, true) &&
    iso(r.startAt) < iso(r.finishedAt) && iso(r.finishedAt) <= iso(r.observedAt) &&
    iso(r.observedAt) <= t && (r.played === false || (r.played === true && Number.isFinite(r.value)));
}

const exact = (r) => key(scope(r, true), r.eventId, r.playerId, r.teamId, r.opponentId, iso(r.startAt));
const origin = (r) => key(r.sourceClass, r.source, r.platform, r.offerId, r.side);
const cross = (r) => key(exact(r), r.variant, r.side);

function push(map, k, v) {
  if (!map.has(k)) map.set(k, []);
  map.get(k).push(v);
}

function distinct(rows, semanticKey) {
  return [...new Map(rows.map((r) => [semanticKey(r), r])).values()];
}

function cleanOffers(rows, t) {
  const histories = new Map();
  let rejected = 0, conflicts = 0;
  for (const r of arrays(rows)) {
    if (!offerValid(r, t)) { rejected++; continue; }
    push(histories, origin(r), r);
  }
  const tracks = [];
  for (const group of histories.values()) {
    if (distinct(group,r=>key(exact(r),r.variant)).length!==1) { conflicts++; continue; }
    const at = new Map();
    for (const r of group) push(at, iso(r.observedAt), r);
    const observations = [...at.entries()].sort((a, b) => a[0] - b[0])
      .map(([, rows]) => distinct(rows, r => key(r.line, r.available === true)));
    if (observations.some(rows => rows.length > 1)) { conflicts++; continue; }
    const ordered = observations.map(rows => rows[0]);
    tracks.push({ latest: ordered.at(-1), observed: ordered.length, firstLine: ordered[0].line,
      thresholdChanges: ordered.slice(1).filter((r, i) => r.line !== ordered[i].line).length });
  }
  return { tracks, rejected, conflicts };
}

function indexFinals(rows, t) {
  let rejected = 0, conflicts = 0;
  const grouped = new Map(), result = new Map();
  for (const r of arrays(rows)) {
    if (!finalValid(r, t)) { rejected++; continue; }
    push(grouped, exact(r), r);
  }
  for (const [k, group] of grouped) {
    if (distinct(group, r => key(r.played, r.played ? r.value : null)).length > 1) { conflicts++; continue; }
    // Corroborating results may disagree about optional metadata. Preserve that as unknown.
    const base = group[0], agreed = (f) => id(base[f]) && group.every(r => r[f] === base[f]) ? base[f] : null;
    result.set(k, { ...base, role: agreed("role"), roleSource: agreed("roleSource"),
      hero: agreed("hero"), map: agreed("map"), patch: agreed("patch"),
      won: typeof base.won === "boolean" && group.every(r => r.won === base.won) ? base.won : null,
      evidence: group.map(r => ({ source: r.source, observedAt: iso(r.observedAt) })) });
  }
  return { result, rejected, conflicts };
}

function gapReport(tracks, t, maxAgeMs) {
  const groups = new Map(), gaps = [];
  let ambiguous = 0;
  for (const {latest:r} of tracks) {
    if (r.sourceClass !== "operator_native" || r.available !== true || t >= iso(r.startAt) ||
        t - iso(r.observedAt) > maxAgeMs) continue;
    push(groups, cross(r), r);
  }
  for (const rows of groups.values()) {
    const pp = rows.filter(r => r.platform === "PrizePicks"), ud = rows.filter(r => r.platform === "Underdog");
    if (!pp.length || !ud.length) continue;
    if (pp.length !== 1 || ud.length !== 1) { ambiguous++; continue; }
    const [p] = pp, [u] = ud;
    gaps.push({sport:p.sport,eventId:p.eventId,playerId:p.playerId,market:p.market,period:p.period,
      segment:p.segment ?? null,variant:p.variant,side:p.side,prizePicksLine:p.line,underdogLine:u.line,
      absoluteGap:Math.abs(p.line-u.line),payoutComparable:false});
  }
  return { gaps, ambiguous };
}

const american = (n) => Number.isSafeInteger(n) && Math.abs(n) >= 100;
const implied = (n) => n < 0 ? -n / (100 - n) : 100 / (n + 100);
const mean = (sum,n) => n ? sum / n : null;
function priceIndex(rows, t) {
  const events = new Map();
  let rejected = 0;
  for (const r of arrays(rows)) {
    if (!(qualified(r, "sportsbook_quote") && SPORTS.has(r.sport) && id(r.eventId) && id(r.book) &&
        ["full_game","series"].includes(r.period) && r.market === "moneyline_two_way" &&
        Array.isArray(r.teams) && r.teams.length === 2 && r.teams.every(x=>id(x?.teamId)&&american(x.odds)) &&
        r.teams[0].teamId !== r.teams[1].teamId && iso(r.quotedAt) <= iso(r.observedAt) &&
        iso(r.observedAt) < iso(r.startAt) && iso(r.observedAt) <= t)) { rejected++; continue; }
    const teams = [...r.teams].sort((a,b) => a.teamId.localeCompare(b.teamId));
    push(events,key(r.sport,r.eventId,iso(r.startAt),teams.map(x=>x.teamId)),{ ...r, teams });
  }
  return { events, rejected };
}

function matchOdds(index, r, cutoff, preferred) {
  if (!preferred || !id(preferred.source) || !id(preferred.book)) return null;
  const period = ESPORTS.has(r.sport) ? "series" : "full_game";
  const candidates = (index.get(key(r.sport,r.eventId,iso(r.startAt),[r.teamId,r.opponentId].sort((a,b)=>a.localeCompare(b)))) ?? [])
    .filter(q => q.source === preferred.source && q.book === preferred.book && q.period === period && iso(q.observedAt) <= cutoff);
  if (!candidates.length) return null;
  const byClock = new Map();
  for (const q of candidates) push(byClock, iso(q.quotedAt), q);
  const pairs = [...byClock].sort((a,b)=>a[0]-b[0]).map(([,rows])=>distinct(rows,q=>key(q.teams.map(a=>a.odds))));
  if (pairs.some(q=>q.length!==1)) return null;
  const first=pairs[0][0], last=pairs.at(-1)[0], probs=last.teams.map(x=>implied(x.odds));
  const teamIndex=last.teams.findIndex(x=>x.teamId===r.teamId);
  return { firstObservedOdds:first.teams[teamIndex].odds, latestOdds:last.teams[teamIndex].odds,
    firstQuoteAt:first.quotedAt, latestQuoteAt:last.quotedAt, observedPairs:pairs.length,
    book:last.book, source:last.source, marketScope:period, teamImpliedNoVig:probs[teamIndex]/(probs[0]+probs[1]),
    trueMarketOpenVerified:false, trueMarketCloseVerified:false };
}

function split(rows, group, line) {
  const out = new Map();
  for (const r of rows) {
    const label = group(r);
    if (label === null) continue;
    const v = out.get(label) ?? { label, n:0, higher:0, equal:0, lower:0, sum:0 };
    v.n++; v.sum += r.value; v[r.value>line?"higher":r.value<line?"lower":"equal"]++; out.set(label,v);
  }
  return [...out.values()].map(({sum,...x})=>({...x,mean:mean(sum,x.n)}));
}

function draftIndex(rows, t) {
  const groups = new Map();
  let rejected = 0, conflicts = 0;
  for (const d of arrays(rows)) {
    if (!(qualified(d, "independent_draft") && ESPORTS.has(d.sport) && id(d.eventId) &&
        id(d.teamId) && id(d.item) && Number.isSafeInteger(d.actionIndex) && d.actionIndex >= 0 &&
        ["pick","ban"].includes(d.action) && iso(d.startAt) <= iso(d.observedAt) &&
        iso(d.observedAt) <= t && (d.sport === "CS2" || id(d.patch)))) { rejected++; continue; }
    push(groups,key(d.sport,d.eventId,d.actionIndex),d);
  }
  const byTeam = new Map();
  for (const batch of groups.values()) {
    if (distinct(batch,d=>key(d.teamId,d.action,d.item,d.patch??null,d.startAt)).length !== 1) { conflicts++; continue; }
    const d=batch.reduce((a,b)=>iso(a.observedAt)<=iso(b.observedAt)?a:b);
    push(byTeam,key(d.sport,d.teamId),d);
  }
  return {byTeam,rejected,conflicts};
}

function draftHistory(byTeam, offer, cutoff, teamId) {
  const rows=(byTeam.get(key(offer.sport,teamId))??[]).filter(d=>d.eventId!==offer.eventId&&
    d.source!==offer.source&&iso(d.startAt)<cutoff&&iso(d.observedAt)<=cutoff);
  const sampleByPatch=new Map();
  for(const d of rows) {
    const patch=d.sport==="CS2"?null:d.patch;
    if(!sampleByPatch.has(patch))sampleByPatch.set(patch,{events:new Set(),items:new Map()});
    const g=sampleByPatch.get(patch);
    g.events.add(d.eventId);
    if(!g.items.has(d.item))g.items.set(d.item,{pick:0,ban:0});
    g.items.get(d.item)[d.action]++;
  }
  return [...sampleByPatch].map(([patch,g])=>({patch,sampledEvents:g.events.size,
    items:[...g.items].map(([item,v])=>({item,...v}))}));
}

function profile(offer, cutoff, results, prices, book, drafts) {
  const matching = [...results.values()].filter(r=>r.played && key(scope(r,false))===key(scope(offer,false)) &&
    iso(r.finishedAt)<cutoff && r.evidence.some(e=>e.source!==offer.source && e.observedAt<=cutoff) &&
    // Do not pad an as-of profile with optional metadata reconciled only later.
    r.evidence.every(e=>e.observedAt<=cutoff));
  const player = matching.filter(r=>r.playerId===offer.playerId).sort((a,b)=>iso(b.startAt)-iso(a.startAt));
  const below = (upper, lower, p) => p>=lower && p<upper;
  const bands = [[.2,0],[.35,.2],[.5,.35],[.65,.5],[.8,.65],[1,.8]];
  const pct = n => Math.round(n*100);
  return {
    form: [5,10,15].map(n=>({requested:n,summary:split(player.slice(0,n),()=> "recent",offer.line)[0]??null})),
    headToHead:split(player,r=>r.opponentId===offer.opponentId?"same_opponent":null,offer.line)[0]??null,
    draftHistory:ESPORTS.has(offer.sport)?{
      team:draftHistory(drafts,offer,cutoff,offer.teamId),opponent:draftHistory(drafts,offer,cutoff,offer.opponentId),
      predictsFuturePicks:false
    }:null,
    byOutcome:split(player,r=>r.won===null?null:r.won?"win":"loss",offer.line),
    byHeroPatch:split(player,r=>offer.sport==="DOTA2"&&r.hero&&r.patch?key(r.hero,r.patch):null,offer.line),
    byMap:split(player,r=>offer.sport==="CS2"&&r.map?r.map:null,offer.line),
    opponentByRole:split(matching,r=>r.playerId!==offer.playerId&&r.opponentId===offer.opponentId&&r.role&&r.roleSource?key(r.role,r.roleSource):null,offer.line),
    byPregameOdds:split(player,r=>{
      const q=matchOdds(prices,r,iso(r.startAt)-1,book);
      const band=q&&bands.find(([u,l])=>below(u,l,q.teamImpliedNoVig));
      return band?key(pct(band[1]),pct(band[0]),q.source,q.book,q.marketScope):null;
    },offer.line)
  };
}

function report({offers, results, quotes, drafts, asOf, preferredBook, profileOfferIds=[]}={}) {
  const t=iso(asOf);
  if (!Number.isFinite(t)) throw new Error("valid_utc_as_of_required");
  if (!Array.isArray(profileOfferIds) || profileOfferIds.some(x=>!id(x))) throw new Error("invalid_profile_offer_ids");
  const o=cleanOffers(offers,t), f=indexFinals(results,t), p=priceIndex(quotes,t), d=draftIndex(drafts,t);
  const {gaps, ambiguous}=gapReport(o.tracks,t,30*60*1000);
  const rows=[], counts=Object.fromEntries([...SPORTS].map(s=>[s,{native:0,partner:0,exactFinal:0,dnp:0,missingFinal:0,pending:0,matchedOdds:0}]));
  const selected=new Set(profileOfferIds);
  for (const track of o.tracks) {
    const r=track.latest, c=counts[r.sport], final=f.result.get(exact(r));
    c[r.sourceClass==="operator_native"?"native":"partner"]++;
    const validFinal=final?.evidence.some(e=>e.source!==r.source);
    let statisticalResult=t<iso(r.startAt)?"pending":"missing_exact_independent_final";
    let actual=null;
    if (validFinal) {
      if (!final.played) { c.dnp++; statisticalResult="dnp"; }
      else {
        c.exactFinal++; actual=final.value;
        statisticalResult=actual>r.line?"higher":actual<r.line?"lower":"equal";
      }
    } else if (statisticalResult==="pending") c.pending++; else c.missingFinal++;
    const cutoff=iso(r.observedAt);
    const odds=matchOdds(p.events,r,cutoff,preferredBook);
    if(odds)c.matchedOdds++;
    if (selected.has(r.offerId)) rows.push({ ...track, actual, statisticalResult, matchupOdds:odds,
      profile:profile(r,cutoff,f.result,p.events,preferredBook,d.byTeam), settlementVerified:false });
  }
  return { kind:"independent_prop_data_audit_v1",asOf,counts,
    diagnostics:{ rejectedOffers:o.rejected,offerConflicts:o.conflicts,rejectedFinals:f.rejected,
      finalConflicts:f.conflicts,rejectedOdds:p.rejected,rejectedDraftActions:d.rejected,draftConflicts:d.conflicts,ambiguousGapGroups:ambiguous },
    gaps,rows, researchOnly:true, productionEligible:false };
}

module.exports={report};
