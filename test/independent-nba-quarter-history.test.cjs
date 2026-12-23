"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {rowsFromBook}=require("../scripts/independent-nba-quarter-history.cjs");
const h="a".repeat(64);
const row=(o)=>({appeared:true,identityVerified:true,officialGameFinalVerified:true,gameId:"0022601211",home:true,playerId:1,gameDate:"2026-12-06",team:"DEN",opponent:"SAC",...o});
const book=(rows)=>({kind:"nba_official_web_final_history_v1",source:"nba.com official game box score",officialFinalClockVerified:true,sourceResponseSha256:h,gameId:"0022601211",rows});

test("unreconciled gamebooks report the failing stage instead of one generic code",()=>{
 let why={};assert.deepEqual(rowsFromBook({kind:"other"},"",why),[]);assert.equal(why.reason,"native_record_invalid");
 why={};assert.deepEqual(rowsFromBook(book([row(),row({playerId:2,gameDate:"2026-12-07"})]),"x",why),[]);assert.equal(why.reason,"native_dates_2");
 why={};assert.deepEqual(rowsFromBook(book([row()]),"   ",why),[]);assert.equal(why.reason,"gamebook_text_empty");
 why={};assert.deepEqual(rowsFromBook(book([row()]),"not a gamebook",why),[]);assert.equal(why.reason,"sections:no_scorer_report_pages");assert.deepEqual(why.header,["not a gamebook"]);
 // The reason argument is optional.
 assert.deepEqual(rowsFromBook({kind:"other"},""),[]);
});

const {run}=require("../scripts/independent-nba-quarter-history.cjs"),fs=require("node:fs"),os=require("node:os"),path=require("node:path"),crypto=require("node:crypto");
const sha=b=>crypto.createHash("sha256").update(b).digest("hex");
const native="research/pickfinder-public-validation-v1/nba-final-history",period="research/independent-traditional-history/nba-periods";
function fixture(root,count=14){
 const dir=path.join(root,native);fs.mkdirSync(dir,{recursive:true});
 for(let i=1;i<=count;i++){const date="2026-12-"+String(i).padStart(2,"0"),gameId="002260"+String(1100+i),startAt=date+"T19:00:00Z";const d={...book([]),gameId,startAt,capturedAt:"2026-12-20T00:00:00Z",rows:[row({gameId,gameDate:date}),row({gameId,gameDate:date,playerId:2,home:false,team:"SAC",opponent:"DEN"})]};const raw=Buffer.from(JSON.stringify(d)+"\n");fs.writeFileSync(path.join(dir,sha(raw)+".json"),raw);}
}
// A genuine bounded minimal PDF fixture (not a provider response). The production parser
// rejects its template-only page; tests can also inject a deterministic decoder.
function pdf(){const stream="BT /F1 12 Tf 50 700 Td (placeholder template) Tj ET",objs=["<< /Type /Catalog /Pages 2 0 R >>","<< /Type /Pages /Kids [3 0 R] /Count 1 >>","<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>","<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>","<< /Length "+stream.length+" >>\nstream\n"+stream+"\nendstream"];let s="%PDF-1.4\n",offsets=[0];objs.forEach((o,i)=>{offsets.push(s.length);s+=(i+1)+" 0 obj\n"+o+"\nendobj\n";});const x=s.length;s+="xref\n0 6\n0000000000 65535 f \n"+offsets.slice(1).map(n=>String(n).padStart(10,"0")+" 00000 n \n").join("")+"trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n"+x+"\n%%EOF\n";return Buffer.from(s);}
function receipts(root){const d=path.join(root,period);return fs.existsSync(d)?fs.readdirSync(d).map(f=>{const b=fs.readFileSync(path.join(d,f));assert.equal(sha(b),f.slice(0,-5));return JSON.parse(b);}):[];}
const holdClock="2026-12-23T03:00:00Z",decodePdf=()=>"placeholder template";
test("rejected actual PDF responses receive bounded immutable holds and older targets get a turn",async()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"nba-quarter-hold-"));try{fixture(root);const calls=[],client=async url=>{calls.push(url);return new Response(pdf());};
 const a=await run(root,{client,now:()=>holdClock,decodePdf});assert.equal(a.requests,12);assert.equal(a.games,0);assert.equal(a.failures["unreconciled:sections:no_scorer_report_pages"],12);assert.equal(a.attemptReceipts,12);assert.equal(receipts(root).length,12);assert.ok(receipts(root).every(x=>x.kind==="independent_nba_quarter_attempt_v1"&&x.sourceDigest===sha(pdf())&&x.modelApproved===false&&!Object.hasOwn(x,"rows")));
 const first=calls.slice();const b=await run(root,{client,now:()=>"2026-12-23T04:00:00Z",decodePdf});assert.equal(b.heldTargets,12);assert.equal(b.requests,2);assert.equal(b.games,0);assert.equal(calls.slice(12).filter(x=>first.includes(x)).length,0);
 const c=await run(root,{client,now:()=>"2026-12-24T03:00:00Z",decodePdf});assert.equal(c.heldTargets,2);assert.equal(c.requests,12);assert.equal(c.games,0);
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});
test("an invalid or future attempt cannot suppress an exact target; duplicate native versions cannot repeat a request",async()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"nba-quarter-identity-"));try{fixture(root,1);const fd=path.join(root,native),b=fs.readFileSync(path.join(fd,fs.readdirSync(fd)[0])),d=JSON.parse(b),nd=sha(b);const dupe=Buffer.from(JSON.stringify({...d,capturedAt:"2026-12-21T00:00:00Z"})+"\n");fs.writeFileSync(path.join(fd,sha(dupe)+".json"),dupe);
 const folder=path.join(root,period);fs.mkdirSync(folder,{recursive:true});const sourceUrl="https://statsdmz.nba.com/pdfs/20261201/20261201_SACDEN_book.pdf";for(const doc of [{observedAt:"2026-12-23T04:00:00Z",sourceUrl},{observedAt:"2026-12-23T02:00:00Z",sourceUrl:sourceUrl+"?wrong=1"},{observedAt:"2026-12-23T02:00:00Z",sourceUrl,reason:"fabricated"}]){const p=Buffer.from(JSON.stringify({kind:"independent_nba_quarter_attempt_v1",source:"NBA official scorer game book",sourceDigest:sha(pdf()),nativeDigest:nd,eventId:d.gameId,startAt:d.startAt,reason:"unreconciled:sections:no_scorer_report_pages",modelApproved:false,...doc})+"\n");fs.writeFileSync(path.join(folder,sha(p)+".json"),p);}
 let calls=0;const out=await run(root,{client:async()=>{calls++;return new Response(pdf());},now:()=>holdClock,decodePdf});assert.equal(calls,1);assert.equal(out.heldTargets,0);assert.equal(out.duplicateTargets,1);assert.equal(out.attemptReceipts,1);assert.ok(receipts(root).some(x=>x.observedAt===holdClock&&x.nativeDigest===sha(dupe)));
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});
test("HTTP denial stops the batch and does not fabricate a PDF attempt receipt",async()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"nba-quarter-denial-"));try{fixture(root,4);let calls=0;const out=await run(root,{client:async()=>{calls++;return new Response("",{status:403});},now:()=>holdClock,decodePdf});assert.equal(calls,1);assert.equal(out.failures.http_403,1);assert.equal(out.attemptReceipts,0);assert.deepEqual(receipts(root),[]);}finally{fs.rmSync(root,{recursive:true,force:true});}
});
test("a reconciled scorer report still creates only an exact quarter-fact document and reuses it",async()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"nba-quarter-success-"));try{
 const gameId=22600002,gameDate="2026-10-20",startAt="2026-10-20T19:00:00Z",sides=[false,true];
 const stat={points:19,rebounds:8,assists:6,steals:0,blocks:0,turnovers:0,threePointersMade:3},zero=Object.fromEntries(Object.keys(stat).map(k=>[k,0]));
 const name=(home,i)=>home?"Home Name "+i:"Away Name "+i;
 const rows=sides.flatMap(home=>Array.from({length:5},(_,i)=>row({gameId,gameDate,home,playerId:(home?10:0)+i+1,player:name(home,i),team:home?"DEN":"SAC",opponent:home?"SAC":"DEN",minutes:48,...(!home&&i===0?stat:zero)})));
 const d={...book(rows),gameId,startAt,capturedAt:"2026-10-21T00:00:00Z"},raw=Buffer.from(JSON.stringify(d)+"\n"),nd=path.join(root,native);fs.mkdirSync(nd,{recursive:true});fs.writeFileSync(path.join(nd,sha(raw)+".json"),raw);
 const box=(title,minutes,nums)=>{const [fg,three,reb,ast,pts]=nums,data=[fg,fg,three,three,0,0,0,reb,reb,ast,0,0,0,0,0,pts],z=data.map(()=>0);const side=(home)=>[home?"HOME: DEN":"VISITOR: SAC","POS MIN FG FGA 3P 3PA FT FTA OR DR TOT A PF ST TO BS +/- PTS",...Array.from({length:5},(_,i)=>[i+1,name(home,i),minutes+":00",...(!home&&i===0?data:z)].join(" ")),[5*minutes+":00",...(home?z:data)].join(" ")];return ["NATIONAL BASKETBALL ASSOCIATION OFFICIAL SCORER'S REPORT",title,"Tuesday, October 20, 2026 Arena",...side(false),...side(true)].join("\n");};
 const good=[box("FINAL BOX",48,[8,3,8,6,19]),box("1st QUARTER ONLY",12,[1,1,2,0,3]),box("2nd QUARTER ONLY",12,[3,0,1,0,6])].join("\f");let calls=0;const client=async()=>{calls++;return new Response(pdf());};const out=await run(root,{client,now:()=>holdClock,decodePdf:()=>good});assert.equal(out.games,1);assert.equal(out.rows,10);assert.equal(out.attemptReceipts,0);const [fact]=receipts(root);assert.equal(fact.kind,"independent_nba_quarter_facts_v1");assert.equal(fact.rows.find(x=>x.playerId==="1").stats.points_q1,3);assert.equal(fact.modelApproved,false);const next=await run(root,{client,now:()=>holdClock,decodePdf:()=>good});assert.equal(next.requests,0);assert.equal(calls,1);
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});
