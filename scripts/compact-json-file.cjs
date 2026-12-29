"use strict";
// Rewrites one JSON file without whitespace, only when that reproduces the same document. Prints nothing from the file.
const fs=require("node:fs");
function compactJson(text){
 const compact=JSON.stringify(JSON.parse(text));
 // The writer's own layout must come back exactly, so no number, key order or duplicate key was changed by parsing.
 for(const indent of [undefined,1,2])if(JSON.stringify(JSON.parse(compact),null,indent)===text.trimEnd())return compact+"\n";
 throw Error("json_layout_not_reproducible");
}
function compactFile(file){const text=fs.readFileSync(file,"utf8"),out=compactJson(text);if(out.length<text.length)fs.writeFileSync(file,out);}
module.exports={compactJson};
if(require.main===module)try{compactFile(process.argv[2]);}catch(e){console.error("::warning::NHL grade file was not compacted: "+(/^[a-z_]+$/.test(e?.message)?e.message:e?.name));}
