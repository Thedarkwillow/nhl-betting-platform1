"use strict";
// The frozen apply functions finish by refitting every market without each feature group. That only fills the ablation
// table of their return value and takes most of the V3 and V4 time. A caller that discards the table can run them with
// an empty group list: every probability is written before that step. The lists are always restored, and the frozen
// files are unchanged. Synchronous only.
const GROUP_LISTS={v1:require("./full-context-distribution.cjs").GROUPS,v2:require("./full-context-v2.cjs").GROUPS,
 v3:require("./full-context-v3.cjs").GROUPS,v4:require("./full-context-v4.cjs").GROUPS};
function withoutAblation(names,fn){
 const saved=[names].flat().map(n=>{const g=GROUP_LISTS[n];if(!g)throw Error("ablation_skip_unknown_model");return [g,Object.entries(g)];});
 try{for(const [g,xs] of saved)for(const [k] of xs)delete g[k];return fn();}
 finally{for(const [g,xs] of saved){for(const k of Object.keys(g))delete g[k];for(const [k,v] of xs)g[k]=v;}}
}
module.exports={GROUP_LISTS,withoutAblation};
