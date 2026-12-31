"use strict";
// Official final Event Summary: exact skater total and PP/SH/EV time.
// Official final gamecenter box and landing: exact player IDs and PP goals/assists.
const dt=Date.parse,canon=x=>String(x??"").normalize("NFD").replace(/\p{M}/gu,"").toUpperCase().replace(/[^A-Z0-9]/g,"");
const clean=x=>x.replace(/<[^>]*>/g,"").replace(/&nbsp;|&#160;/gi," ").replace(/&amp;/gi,"&").trim();
// Decode only genuine team-heading text references, once. The final
// comparison remains the same exact canonical official box team name;
// no abbreviations, nickname aliases, or inferred teams are introduced.
function summaryTeamHeading(raw){
 const named={nbsp:" ",amp:"&",apos:"'",eacute:"é",Eacute:"É"};
 let out="",end=0;
 for(const m of raw.matchAll(/&(?:#(x[0-9a-f]+|[0-9]+)|([a-z][a-z0-9]*));/gi)){
  const prefix=raw.slice(end,m.index);if(prefix.includes("&"))return null;
  let c;
  if(m[1]){
   const token=m[1],n=token.toLowerCase().startsWith("x")?Number.parseInt(token.slice(1),16):Number(token);
   if(!Number.isSafeInteger(n)||n<1||n>0x10ffff)return null;
   c=String.fromCodePoint(n);
   // Letters, marks, digits and ordinary visible name punctuation only.
   // Control, format, markup and non-name entity escapes remain held.
   if(!/^[\p{L}\p{M}\p{Nd}\p{Zs}.'&-]$/u.test(c))return null;
  }else{
   const k=/^(?:nbsp|amp)$/i.test(m[2])?m[2].toLowerCase():m[2];
   if(!Object.hasOwn(named,k))return null;c=named[k];
  }
  out+=prefix+c;end=m.index+m[0].length;
 }
 const rest=raw.slice(end);if(rest.includes("&"))return null;
 return out+rest;
}
const cells=s=>[...s.matchAll(/<td\b[^>]*>(.*?)<\/td>/gis)].map(m=>clean(m[1]));
const time=s=>{const m=String(s??"").match(/^(\d{1,2}):([0-5]\d)$/);return m?60*Number(m[1])+Number(m[2]):null;};
const rows=s=>[...s.matchAll(/<tr(?:\s[^>]*)?>((?:(?!<tr\b).)*?)<\/tr>/gis)].map(m=>m[1]);
const final=d=>["OFF","FINAL"].includes(d?.gameState);
// Fixed categorical details only; no player, team, event or raw field values.
const positionCodes=new Set(["C","L","R","D","G","F","W","LW","RW"]);
const forward=new Set(["C","L","R"]),samePosition=(a,b)=>a===b||forward.has(a)&&forward.has(b);
const positionBucket=x=>positionCodes.has(x)?x.toLowerCase():"other";
function diagnosticError(code,detail){const e=Error(code);e.failureDetail=detail;return e;}
const goalRosterDetails=new Set(["scorer","assist"].flatMap(role=>["id_invalid","other_skater_team","same_team_goalie_box","other_team_goalie_box","goalie_box_ambiguous","unlisted"].map(reason=>"goal_"+role+"_"+reason)));
// A box-only goalie claim is not an independent goalie identity/TOI proof.
// Keep held unless the separately verified summary proof below exists.
function goalRosterDetail(box,byId,id,team,role){
 const why=reason=>"goal_"+role+"_"+reason;
 if(!Number.isSafeInteger(id)||id<=0)return why("id_invalid");
 if(byId.has(id))return why("other_skater_team");
 const claims=[];
 for(const side of ["away","home"]){
  const rows=box.playerByGameStats?.[side+"Team"]?.goalies;
  if(Array.isArray(rows))for(const p of rows)if(p?.playerId===id)claims.push(box[side+"Team"]?.abbrev);
 }
 if(claims.length>1)return why("goalie_box_ambiguous");
 if(claims.length===1)return why(claims[0]===team?"same_team_goalie_box":"other_team_goalie_box");
 return why("unlisted");
}
// The summary must explicitly label G/A/P, independently match the box
// goalie identity and positive workload, and enumerate all scoring credits.
// A verified goalie credit never becomes a skater point or workload row.
function verifiedGoalieCredit(box,byId,summaries,id,team,strength,role,reason=()=>{}){
 const held=k=>{reason(k);return null;};
 if(goalRosterDetail(box,byId,id,team,role)!=="goal_"+role+"_same_team_goalie_box")return null;
 const side=["away","home"].find(s=>box[s+"Team"]?.abbrev===team);
 const p=box.playerByGameStats[side+"Team"].goalies.find(x=>x.playerId===id);
 const source=summaries.get(team);
 if(!source||!source.scoringColumns)return held("goalie_summary_scoring_columns");
 if(p.position!==undefined&&p.position!=="G")return held("goalie_box_position");
 if(!Number.isSafeInteger(p.sweaterNumber)||p.sweaterNumber<1||p.sweaterNumber>99)return held("goalie_box_sweater");
 const candidates=source.table.filter(r=>Number(r[0])===p.sweaterNumber);
 if(candidates.length!==1||candidates[0][1]!=="G")return held("goalie_summary_sweater_position");
 const r=candidates[0],parts=r[2].split(","),name=canon(p.name?.default);
 if(!name||parts.length!==2||!canon(parts[0])||!canon(parts[1])||canon(parts[1])[0]+canon(parts[0])!==name)return held("goalie_summary_name");
 // Narrow, independently checkable omissions: a goalie scorer may have
 // an empty assist cell, or an assisting goalie an empty goal cell. Require
 // explicit equal positive points and the credited statistic, not a default
 // zero. Later reconcile every skater's box/summary credits with the complete
 // ordinary scoring list and final scores before admitting either shape.
 const creditCells=[r[3],r[4],r[5]],creditFields=["goals","assists","points"];
 const blanks=creditCells.map((x,i)=>x===""?i:-1).filter(i=>i>=0);
 if(blanks.length===3)return held("goalie_summary_credit_all_blank");
 const equalPositive=(a,b)=>/^\d+$/.test(a)&&/^\d+$/.test(b)&&Number(a)>0&&Number(a)===Number(b);
 const blankGoal=role==="assist"&&blanks.length===1&&blanks[0]===0&&equalPositive(r[4],r[5]);
 const blankAssist=role==="scorer"&&blanks.length===1&&blanks[0]===1&&equalPositive(r[3],r[5]);
 let omission=blankGoal?"goal":blankAssist?"assist":null;
 if(blanks.length&&!omission)return held("goalie_summary_credit_blank_"+(blanks.length>1?"multiple":creditFields[blanks[0]]));
 if(!creditCells.every((x,i)=>blankGoal&&i===0||blankAssist&&i===1||/^\d+$/.test(x)))return held("goalie_summary_credit_invalid");
 const points=Number(r[5]),goals=blankGoal?points-Number(r[4]):Number(r[3]),assists=blankAssist?points-goals:Number(r[4]);
 if(![goals,assists,points].every(Number.isSafeInteger)||goals+assists!==points||!(role==="scorer"?goals>0:assists>0))return held("goalie_summary_credit_inconsistent");
 if(omission&&[["goals",goals],["assists",assists],["points",points]].some(([k,v])=>Object.hasOwn(p,k)&&p[k]!==v))return held("goalie_blank_"+omission+"_box_credit_conflict");
 const rawClocks=[r[9],r[12],r[13],r[14]],clockFields=["total","pp","sh","ev"],[publishedTotal,pp,sh,ev]=rawClocks.map(time),official=time(p.toi);
 // A credited goalie's blank total is redundant ONLY when all
 // published strength clocks sum exactly to the independent positive box
 // clock. Never infer a missing strength clock or accept approximate sums.
 const totalOmission=rawClocks[0]===""&&official!==null&&official>0&&[pp,sh,ev].every(x=>x!==null)&&pp+sh+ev===official;
 // When the total is blank, diagnose the exact failed prerequisite for
 // the redundant-total proof, rather than always blaming the total itself.
 // This only labels already rejected rows; the acceptance predicate above
 // and explicit-strength requirement are unchanged.
 if(rawClocks[0]===""&&!totalOmission){
  const badStrength=[pp,sh,ev].findIndex(x=>x===null);
  if(badStrength>=0)return held("goalie_blank_total_"+clockFields[badStrength+1]+(rawClocks[badStrength+1]===""?"_blank":"_invalid"));
  if(official===null)return held(p.toi==null||p.toi===""?"goalie_blank_total_box_clock_missing":"goalie_blank_total_box_clock_invalid");
  if(official===0)return held("goalie_blank_total_box_clock_zero");
  if(pp+sh+ev===0)return held("goalie_blank_total_strength_zero");
  return held("goalie_blank_total_strength_mismatch");
 }
 const total=totalOmission?official:publishedTotal;
 if(totalOmission){
  if([["goals",goals],["assists",assists],["points",points]].some(([k,v])=>Object.hasOwn(p,k)&&p[k]!==v))return held("goalie_blank_total_box_credit_conflict");
  omission=omission??"total"; // Require all ordinary skater credit proof.
 }
 // Identify the held field without printing values or treating blanks as
 // zero seconds. Independent box time remains mandatory.
 const bad=[total,pp,sh,ev].findIndex(x=>x===null);
 if(bad>=0)return held("goalie_summary_clock_"+clockFields[bad]+(rawClocks[bad]===""?"_blank":"_invalid"));
 if(official===null)return held(p.toi==null||p.toi===""?"goalie_box_clock_missing":"goalie_box_clock_invalid");
 if(total<=0||official<=0)return held("goalie_summary_total_zero");
 if(Math.abs(total-official)>1)return held("goalie_summary_total_mismatch");
 if(Math.abs(total-pp-sh-ev)>1)return held("goalie_summary_strength_mismatch");
 if(!({pp,sh,ev}[strength]>0))return held("goalie_summary_strength_zero");
 return {goals,assists,omission};
}
const strengthDetails=new Set(["strength_roster_count","strength_reconstruction_issues","strength_player_missing","strength_team_conflict","strength_position_conflict","strength_clock_invalid","strength_total_mismatch","strength_pp_mismatch","strength_pk_mismatch","strength_ev_mismatch","strength_shift_team_conflict"]);
// A structural match alone is never enough: the marker can be excluded only
// if every skater’s independently published ordinary G/A/P also reconciles.
function shootoutProofDetail(box,byId,goals){
 if(goals.length!==1)return "shootout_fifth_multiple_rows";
 const r=goals[0];
 if(!r||typeof r!=="object"||Array.isArray(r))return "shootout_fifth_single_row_invalid";
 if(!Array.isArray(r.assists))return "shootout_fifth_single_assists_missing";
 if(r.assists.length)return "shootout_fifth_single_assists_present";
 const a=box.awayTeam,h=box.homeTeam;
 const winner=Number.isSafeInteger(a.score)&&Number.isSafeInteger(h.score)?a.score===h.score+1?a.abbrev:h.score===a.score+1?h.abbrev:null:null;
 if(!winner||r.teamAbbrev?.default!==winner)return "shootout_fifth_single_team_not_final_winner";
 if(byId.get(r.playerId)!==winner)return "shootout_fifth_single_skater_unverified";
 const strength=r.strength===undefined||r.strength===null?"missing":["so","ev"].includes(r.strength)?r.strength:"other";
 return "shootout_fifth_single_winner_skater_no_assists_"+strength;
}
const skaterCreditStages=["summary_columns","summary_row_missing","summary_credit_blank","summary_credit_invalid","summary_credit_mismatch","box_credit_invalid","box_credit_mismatch"];
const goalieProofDetails=new Set([...["pp","sh","ev"].flatMap(k=>["blank","invalid"].map(v=>"goalie_blank_total_"+k+"_"+v)),"goalie_blank_total_box_clock_missing","goalie_blank_total_box_clock_invalid","goalie_blank_total_box_clock_zero","goalie_blank_total_strength_zero","goalie_blank_total_strength_mismatch",...["goal","assist","total"].flatMap(kind=>[...skaterCreditStages.map(k=>"goalie_blank_"+kind+"_"+k),"goalie_blank_"+kind+"_box_credit_conflict"]),...["goals","assists","points","multiple"].map(k=>"goalie_summary_credit_blank_"+k),...["total","pp","sh","ev"].flatMap(k=>["blank","invalid"].map(v=>"goalie_summary_clock_"+k+"_"+v)),"goalie_box_clock_missing","goalie_box_clock_invalid","goalie_summary_scoring_columns","goalie_box_position","goalie_box_sweater","goalie_summary_sweater_position","goalie_summary_name","goalie_summary_credit_all_blank","goalie_summary_credit_blank","goalie_summary_credit_invalid","goalie_summary_credit_inconsistent","goalie_summary_clock_invalid","goalie_summary_total_zero","goalie_summary_total_mismatch","goalie_summary_strength_mismatch","goalie_summary_strength_zero"]);
const markerProofStages=skaterCreditStages.map(k=>"shootout_fifth_ev_marker_"+k);
const shootoutProofDetails=new Set([...markerProofStages,"shootout_fifth_multiple_rows","shootout_fifth_single_row_invalid","shootout_fifth_single_assists_missing","shootout_fifth_single_assists_present","shootout_fifth_single_team_not_final_winner","shootout_fifth_single_skater_unverified",...["so","ev","missing","other"].map(x=>"shootout_fifth_single_winner_skater_no_assists_"+x)]);
function countFailureDetail(counts,e,proofCounts){
 const k=e.failureDetail;
 if(typeof k!=="string")return;
 if(e.message==="nhl_pp_sweater_name_identity_position"&&/^position_(c|l|r|d|g|f|w|lw|rw|other)_vs_(c|l|r|d|g|f|w|lw|rw|other)$/.test(k)||
    e.message==="nhl_pp_shootout_periods_count"&&/^shootout_period_count_(0|1|2|3|5|six_or_more|not_array)$/.test(k)||
    e.message==="nhl_pp_shootout_fifth_bucket"&&/^shootout_fifth_(metadata|goals_missing|goals_nonempty)$/.test(k)||
    e.message==="nhl_pp_goal_identity_roster"&&goalRosterDetails.has(k)||
    e.message==="fallback_strength_reconcile"&&strengthDetails.has(k))counts[k]=(counts[k]??0)+1;
 const detail=e.proofDetail;
 if(proofCounts&&(e.message==="nhl_pp_goal_identity_roster"&&["goal_scorer_same_team_goalie_box","goal_assist_same_team_goalie_box"].includes(k)&&goalieProofDetails.has(detail)||
   e.message==="nhl_pp_shootout_fifth_bucket"&&k==="shootout_fifth_goals_nonempty"&&shootoutProofDetails.has(detail)))proofCounts[detail]=(proofCounts[detail]??0)+1;
}
function parse(html,box,landing,expected){
 const id=String(expected.eventId),start=expected.startAt;
 const boxPeriod=box?.periodDescriptor?.periodType,landPeriod=landing?.periodDescriptor?.periodType;
 const shootout=boxPeriod==="SO"&&landPeriod==="SO";
 // Treat the final-score tiebreaker as a team result, never a player goal.
 // Both official final feeds must explicitly agree on the ending period.
 const shootoutMentioned=[boxPeriod,landPeriod,box?.gameOutcome?.lastPeriodType,landing?.gameOutcome?.lastPeriodType].includes("SO");
 if(shootoutMentioned&&(!shootout||[box,landing].some(d=>d.gameOutcome?.lastPeriodType!==undefined&&d.gameOutcome.lastPeriodType!=="SO")))throw Error("nhl_pp_final_identity");

 if(!/^\d{4}02\d{4}$/.test(id)||String(box?.id)!==id||String(landing?.id)!==id||!final(box)||!final(landing)||dt(box.startTimeUTC)!==dt(start)||dt(landing.startTimeUTC)!==dt(start)||
    box.gameDate!==landing.gameDate)throw Error("nhl_pp_final_identity");
 if(typeof html!=="string"||html.length>2000000||!html.includes("Event Summary")||!new RegExp("Game\\s+(?:0*)"+Number(id.slice(-4))+"<","i").test(html)||!/>\s*Final\s*</i.test(html))throw Error("nhl_pp_summary_identity");
 const date=new Date(box.gameDate+"T12:00:00Z").toLocaleDateString("en-US",{timeZone:"UTC",weekday:"long",month:"long",day:"numeric",year:"numeric"});
 if(!html.includes(date))throw Error("nhl_pp_summary_date");
 const sides=["away","home"],points=new Map(),goals=new Map(),byId=new Map(),summaries=new Map(),goalieCredits=new Map(),result=[];
 for(const side of sides){
  const tm=box[side+"Team"],lt=landing[side+"Team"],opp=box[(side==="away"?"home":"away")+"Team"],ps=box.playerByGameStats?.[side+"Team"];
  if(tm?.abbrev!==lt?.abbrev||tm?.score!==lt?.score||!expected.teams.includes(tm.abbrev)||!expected.teams.includes(opp.abbrev)||tm.abbrev===opp.abbrev||!Array.isArray(ps?.forwards)||!Array.isArray(ps?.defense))throw Error("nhl_pp_team_identity");
  const skaters=[...ps.forwards,...ps.defense];
  if(skaters.length!==18||new Set(skaters.map(p=>p.playerId)).size!==18||new Set(skaters.map(p=>p.sweaterNumber)).size!==18)throw Error("nhl_pp_incomplete_skaters");
  for(const p of skaters){if(!Number.isSafeInteger(p.playerId)||byId.has(p.playerId))throw Error("nhl_pp_duplicate_player");byId.set(p.playerId,tm.abbrev);points.set(p.playerId,0);goals.set(p.playerId,0);}
  const cls=side==="away"?"visitorsectionheading":"homesectionheading",marker=new RegExp('<td[^>]*colspan="3"[^>]*rowspan="2"[^>]*'+cls+'[^>]*>([^<]+)</td>','gi');
  const marks=[...html.matchAll(marker)];
  if(marks.length!==1)throw Error("nhl_pp_summary_team_marker");
  const teamHeading=summaryTeamHeading(marks[0][1]),place=tm.placeName?.default,common=tm.commonName?.default;
  if(teamHeading===null||typeof place!=="string"||typeof common!=="string"||!canon(place)||!canon(common)||canon(teamHeading)!==canon(place+" "+common))throw Error("nhl_pp_summary_team_name");
  const body=html.slice(marks[0].index),headingEnd=body.indexOf("</tr>"),header=rows(body.slice(headingEnd+5))[0];
  if(JSON.stringify(cells(header??""))!==JSON.stringify(["TOT","SHF","AVG","PP","SH","EV"]))throw Error("nhl_pp_summary_columns");
  const end=body.indexOf("TEAM TOTALS");if(end<0)throw Error("nhl_pp_summary_totals");
  const all=rows(body.slice(0,end)).map(cells).filter(r=>r.length===25&&/^\d{1,2}$/.test(r[0]));
  const heading=cells(body.slice(0,headingEnd));
  summaries.set(tm.abbrev,{table:all,scoringColumns:JSON.stringify(heading.slice(1,4))===JSON.stringify(["G","A","P"])});
  const table=all.filter(r=>r[1]!=="G");
  if(table.length!==18||new Set(table.map(r=>r[0])).size!==18)throw Error("nhl_pp_summary_skaters");
  for(const p of skaters){
   const r=table.find(x=>Number(x[0])===p.sweaterNumber),bname=canon(p.name?.default),nameParts=r?.[2].split(",")??[];
   // Counts-only fault categories, preserving the exact identity gate.
   if(!r)throw Error("nhl_pp_sweater_name_identity_sweater");
   // The summary and the box list some forwards at a different forward spot (C/L/R). Sweater number and full name below
   // still have to match exactly; a forward listed as a defenseman or goalie stays rejected. The box position is kept.
   if(!samePosition(r[1],p.position))throw diagnosticError("nhl_pp_sweater_name_identity_position","position_"+positionBucket(r[1])+"_vs_"+positionBucket(p.position));
   if(nameParts.length!==2||!canon(nameParts[1]))throw Error("nhl_pp_sweater_name_identity_format");
   if(canon(nameParts[1])[0]+canon(nameParts[0])!==bname)throw Error("nhl_pp_sweater_name_identity_name");
   const [total,pp,sh,ev]=[r[9],r[12],r[13],r[14]].map(time),boxTotal=time(p.toi);
   // Null is not zero seconds: JS subtraction would coerce a missing
   // independent boxscore value to zero and accept a one-second summary.
   if(boxTotal===null)throw Error("nhl_pp_toi_box_clock");
   if([total,pp,sh,ev].some(x=>x===null)||total<=0||Math.abs(total-(pp+sh+ev))>1||Math.abs(total-boxTotal)>1)throw Error("nhl_pp_toi_reconcile");
   result.push({eventId:id,playerId:String(p.playerId),team:tm.abbrev,opponent:opp.abbrev,startAt:start,position:p.position,totalSeconds:total,ppSeconds:pp,shSeconds:sh,evSeconds:ev,powerPlayGoals:p.powerPlayGoals});
  }
 }
 const scored=new Map(sides.map(s=>[box[s+"Team"].abbrev,0])),ordinaryGoals=new Map(),ordinaryAssists=new Map();let shootoutMarker=false,markerError,blankGoalieProofError;
 const periods=landing.summary?.scoring??[];
 // Shootout must follow three regulation periods and a scoreless overtime.
 // Require explicit period metadata; do not count shootout attempts as goals.
 if(shootout){
  if(!Array.isArray(periods)||![4,5].includes(periods.length))throw diagnosticError("nhl_pp_shootout_periods_count","shootout_period_count_"+(!Array.isArray(periods)?"not_array":periods.length>=6?"six_or_more":periods.length));
  if(periods.slice(0,4).some((p,i)=>p.periodDescriptor?.number!==i+1||p.periodDescriptor?.periodType!==(i===3?"OT":"REG")||!Array.isArray(p.goals)))throw Error("nhl_pp_shootout_periods_metadata");
  if(periods[3].goals.length!==0)throw Error("nhl_pp_shootout_periods_overtime_goal");
  // A fifth SO bucket is not ordinary scoring. A single exact EV winner
  // marker is eligible for separate full box/summary G/A/P proof below.
  // Unknown shapes stay held; never grant a player goal for the marker.
  if(periods.length===5){
   const p=periods[4];
   if(box.periodDescriptor?.number!==5||landing.periodDescriptor?.number!==5||p?.periodDescriptor?.number!==5||p.periodDescriptor?.periodType!=="SO")throw diagnosticError("nhl_pp_shootout_fifth_bucket","shootout_fifth_metadata");
   if(!Array.isArray(p.goals))throw diagnosticError("nhl_pp_shootout_fifth_bucket","shootout_fifth_goals_missing");
   if(p.goals.length){
    const error=diagnosticError("nhl_pp_shootout_fifth_bucket","shootout_fifth_goals_nonempty");
    error.proofDetail=shootoutProofDetail(box,byId,p.goals);if(error.proofDetail!=="shootout_fifth_single_winner_skater_no_assists_ev")throw error;shootoutMarker=true;markerError=error;
   }
  }
 }
 for(const period of shootoutMarker?periods.slice(0,4):periods){
  if(!Array.isArray(period.goals))throw Error("nhl_pp_goal_rows");
  for(const g of period.goals){
   const tm=g.teamAbbrev?.default,ids=[g.playerId,...(g.assists??[]).map(a=>a.playerId)];
   if(!scored.has(tm))throw Error("nhl_pp_goal_identity_team");
   if(new Set(ids).size!==ids.length)throw Error("nhl_pp_goal_identity_duplicate");
   if(!["pp","ev","sh"].includes(g.strength))throw Error("nhl_pp_goal_identity_strength");
   for(const [i,p] of ids.entries()){
    if(byId.get(p)===tm)continue;
    const role=i===0?"scorer":"assist";let detail;
    const proof=verifiedGoalieCredit(box,byId,summaries,p,tm,g.strength,role,x=>{detail=x;});
    if(!proof){
     const error=diagnosticError("nhl_pp_goal_identity_roster",goalRosterDetail(box,byId,p,tm,role));
     if(detail)error.proofDetail=detail;throw error;
    }
    if(proof.omission&&!blankGoalieProofError){blankGoalieProofError=diagnosticError("nhl_pp_goal_identity_roster",goalRosterDetail(box,byId,p,tm,role));blankGoalieProofError.omission=proof.omission;}
    const old=goalieCredits.get(p);
    goalieCredits.set(p,{expectedGoals:proof.goals,expectedAssists:proof.assists,
      observedGoals:(old?.observedGoals??0)+(i===0?1:0),observedAssists:(old?.observedAssists??0)+(i>0?1:0)});
   }
   ordinaryGoals.set(g.playerId,(ordinaryGoals.get(g.playerId)??0)+1);for(const p of ids.slice(1))ordinaryAssists.set(p,(ordinaryAssists.get(p)??0)+1);scored.set(tm,scored.get(tm)+1);
   if(g.strength==="pp"){for(const p of ids)if(byId.has(p))points.set(p,points.get(p)+1);if(byId.has(g.playerId))goals.set(g.playerId,goals.get(g.playerId)+1);}
  }
 }
 // For this newly supported explicit scoreboard-marker shape, require all
 // ordinary scoring credits to agree independently with box and summary.
 if(shootoutMarker||blankGoalieProofError){
  // Both exceptional paths require full skater G/A/P proof. Preserve the
  // marker diagnostics; a goalie omission gets a separate bounded substage.
  const reject=stage=>{const e=shootoutMarker?markerError:blankGoalieProofError;e.proofDetail=(shootoutMarker?"shootout_fifth_ev_marker_":"goalie_blank_"+blankGoalieProofError.omission+"_")+stage;throw e;};
  for(const side of sides){
   const tm=box[side+"Team"],ps=box.playerByGameStats[side+"Team"],summary=summaries.get(tm.abbrev);
   if(!summary?.scoringColumns)reject("summary_columns");
   for(const p of [...ps.forwards,...ps.defense]){
    const r=summary.table.find(x=>Number(x[0])===p.sweaterNumber),g=ordinaryGoals.get(p.playerId)??0,a=ordinaryAssists.get(p.playerId)??0;
    if(!r)reject("summary_row_missing");
    const creditCells=[r[3],r[4],r[5]],ordinary=[g,a,g+a];
    // An omitted Event Summary cell is not a zero count. All positive
    // credits still must be explicitly published and every displayed count
    // must match. Only an explicitly zero official box count, corroborated
    // by the complete ordinary scoring list (and final score below), can
    // carry a zero-credit cell that the summary leaves blank.
    if(creditCells.some((x,i)=>x===""&&ordinary[i]!==0))reject("summary_credit_blank");
    if(!creditCells.every(x=>x===""||/^\d+$/.test(x)))reject("summary_credit_invalid");
    if(creditCells.some((x,i)=>x!==""&&Number(x)!==ordinary[i]))reject("summary_credit_mismatch");
    if(![p.goals,p.assists,p.points].every(Number.isSafeInteger))reject("box_credit_invalid");
    if(p.goals!==g||p.assists!==a||p.points!==g+a)reject("box_credit_mismatch");
   }
  }
 }
 if([...goalieCredits.values()].some(g=>g.expectedGoals!==g.observedGoals||g.expectedAssists!==g.observedAssists))throw Error("nhl_pp_goalie_credit_count");
 if(shootout){
  const a=box.awayTeam,h=box.homeTeam,ga=scored.get(a.abbrev),gh=scored.get(h.abbrev);
  if(ga!==gh||!Number.isSafeInteger(a.score)||!Number.isSafeInteger(h.score)||
     !((a.score===ga+1&&h.score===gh)||(a.score===ga&&h.score===gh+1)))throw Error("nhl_pp_shootout_score_reconcile");
 }else for(const side of sides)if(scored.get(box[side+"Team"].abbrev)!==box[side+"Team"].score)throw Error("nhl_pp_score_reconcile");
 for(const r of result){const id=Number(r.playerId);if(!Number.isSafeInteger(r.powerPlayGoals)||goals.get(id)!==r.powerPlayGoals||points.get(id)>0&&r.ppSeconds===0)throw Error("nhl_pp_points_reconcile");r.powerPlayPoints=points.get(id);}
 return result;
}
module.exports={samePosition,parse,time,diagnosticError,countFailureDetail};


