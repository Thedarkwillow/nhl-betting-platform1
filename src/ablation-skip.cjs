"use strict";
// The frozen apply functions finish by refitting every market without each feature group. That only fills the ablation
// table of their return value and takes most of the V3 and V4 time. A caller that discards the table can run them with
// an empty group list: every probability is written before that step. The lists are always restored, and the frozen
// files are unchanged. Synchronous only.
const GROUP_LISTS={v1:require("./full-context-distribution.cjs").GROUPS,v2:require("./full-context-v2.cjs").GROUPS,
 v3:require("./full-context-v3.cjs").GROUPS,v4:require("./full-context-v4.cjs").GROUPS};
function withoutAblation(names,fn){return withAblationGroups(Object.fromEntries([names].flat().map(n=>[n,[]])),fn);}
// keep = {model: group names to refit}. Every group is refitted from the same fitted base, so a report can divide its
// groups over parallel jobs and join the tables afterwards.
function withAblationGroups(keep,fn){
 const saved=Object.keys(keep).map(n=>{const g=Object.hasOwn(GROUP_LISTS,n)&&GROUP_LISTS[n];if(!g)throw Error("ablation_skip_unknown_model");
  if(!keep[n].every(k=>Object.hasOwn(g,k)))throw Error("ablation_unknown_group");return [g,Object.entries(g),new Set(keep[n])];});
 try{for(const [g,xs,on] of saved)for(const [k] of xs)if(!on.has(k))delete g[k];return fn();}
 finally{for(const [g,xs] of saved){for(const k of Object.keys(g))delete g[k];for(const [k,v] of xs)g[k]=v;}}
}
// Share i of n (counted from 1): every n-th group, so the shares are disjoint and together cover the list.
function shareGroups(name,[i,n]){return Object.keys(GROUP_LISTS[name]).filter((_,k)=>k%n===i-1);}
module.exports={GROUP_LISTS,withoutAblation,withAblationGroups,shareGroups};
