"use strict";
// The append-only NFL archives add a new document several times a day, and each one repeats every earlier player-game.
// This collector takes rows document by document and keeps one copy of a player-game's rows when a later document repeats
// them unchanged. The copy stays where the rows first appeared and carries the earliest availability. A player-game whose
// rows differ in any field other than availability is kept as its own version, so conflicting facts stay visible.
//
// For a reader that takes the earliest availability of each fact and excludes conflicting ones, the result is the same as
// reading every copy. Rows of one player-game are kept or dropped together, so totals built from rows that share an
// availability clock are unchanged too. That needs each clock to belong to one document: `ambiguous` reports a repeat.
// Rows of one player-game are placed together, so floating-point sums over the result can differ in the last digit.
function collector(){
 const groups=[],seen=new Map(),clocks=new Set();let pending=[],ambiguous=false;
 return {
  push(r){pending.push(r);},
  endDocument(d){
   const clock=d.season+"|"+Date.parse(d.observedAt);if(clocks.has(clock))ambiguous=true;clocks.add(clock);
   const games=new Map();
   for(const r of pending){const k=JSON.stringify([r.playerId,r.eventId]),g=games.get(k);if(g)g.push(r);else games.set(k,[r]);}
   pending=[];
   for(const rows of games.values()){
    if(rows.some(r=>r.availableAt!==d.observedAt))throw Error("repeated_observation_clock");
    const k=JSON.stringify(rows.map(({availableAt,...r})=>r)),old=seen.get(k);
    if(!old){const g={rows};seen.set(k,g);groups.push(g);}
    else if(Date.parse(d.observedAt)<Date.parse(old.rows[0].availableAt))old.rows=rows;
   }
  },
  get ambiguous(){return ambiguous;},
  rows(){if(pending.length)throw Error("repeated_observation_document_open");return groups.flatMap(g=>g.rows);}
 };
}
// read(out) pushes rows and calls out.endDocument?.(document) after each document. Reads every copy when a clock repeats.
function withoutRepeats(read){const c=collector();read(c);if(!c.ambiguous)return c.rows();const all=[];read(all);return all;}
module.exports={collector,withoutRepeats};
