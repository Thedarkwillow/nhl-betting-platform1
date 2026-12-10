"use strict";
// Official NBA injury report (league PDF, published every 15 minutes, ET-stamped URLs). Parses `pdftotext -layout`
// text. Names are "Last, First" in the source; teams by full name. "NOT YET SUBMITTED" teams are recorded so a player
// absent from the report is never treated as healthy for those teams.
const TEAMS={"Atlanta Hawks":"ATL","Boston Celtics":"BOS","Brooklyn Nets":"BKN","Charlotte Hornets":"CHA","Chicago Bulls":"CHI","Cleveland Cavaliers":"CLE",
 "Dallas Mavericks":"DAL","Denver Nuggets":"DEN","Detroit Pistons":"DET","Golden State Warriors":"GSW","Houston Rockets":"HOU","Indiana Pacers":"IND",
 "LA Clippers":"LAC","Los Angeles Lakers":"LAL","Memphis Grizzlies":"MEM","Miami Heat":"MIA","Milwaukee Bucks":"MIL","Minnesota Timberwolves":"MIN",
 "New Orleans Pelicans":"NOP","New York Knicks":"NYK","Oklahoma City Thunder":"OKC","Orlando Magic":"ORL","Philadelphia 76ers":"PHI","Phoenix Suns":"PHX",
 "Portland Trail Blazers":"POR","Sacramento Kings":"SAC","San Antonio Spurs":"SAS","Toronto Raptors":"TOR","Utah Jazz":"UTA","Washington Wizards":"WAS"};
const STATUS="Out|Doubtful|Questionable|Probable|Available";
// Report URLs for the last `n` quarter hours before `t` (ET clock), newest first.
function candidates(t,n=8){
 const out=[];
 for(let i=0;i<n;i++){
  const d=new Date(t-i*15*60000),p=Object.fromEntries(new Intl.DateTimeFormat("en-US",{timeZone:"America/New_York",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hour12:true}).formatToParts(d).map(x=>[x.type,x.value]));
  const m=String(Math.floor(Number(p.minute)/15)*15).padStart(2,"0"),h=p.hour.padStart(2,"0"),ap=p.dayPeriod.toUpperCase();
  const url="https://ak-static.cms.nba.com/referee/injury/Injury-Report_"+p.year+"-"+p.month+"-"+p.day+"_"+h+"_"+m+ap+".pdf";
  if(!out.includes(url))out.push(url);
 }
 return out;
}
function displayName(src){const [last,first]=src.split(/,\s*/);if(!first)return null;const suffix=/^(.*?)\s+(Jr\.|Sr\.|II|III|IV)$/.exec(last);return suffix?first+" "+suffix[1]+" "+suffix[2]:first+" "+last;}
function parse(text){
 const names=Object.keys(TEAMS).sort((a,b)=>b.length-a.length),rows=[],notSubmitted=new Set();let team=null;
 const player=new RegExp("([A-Z][A-Za-z'’.\\-]+(?:\\s[A-Z][A-Za-z'’.\\-]+)*(?:\\s(?:Jr\\.|Sr\\.|II|III|IV))?,\\s[A-Z][A-Za-z'’.\\-]+(?:\\s[A-Z][A-Za-z'’.\\-]+)?)\\s+("+STATUS+")\\b","g");
 for(const line of String(text).split(/\r?\n/)){
  if(/^\s*Injury Report:|Page \d+ of \d+|Game Date\s+Game Time/.test(line))continue;
  let idx=-1,found=null;for(const n of names){const i=line.indexOf(n);if(i>=0&&(idx<0||i<idx)){idx=i;found=n;}}
  if(found){team=TEAMS[found];if(/NOT YET SUBMITTED/.test(line.slice(idx))){notSubmitted.add(team);continue;}}
  if(!team)continue;
  for(const m of (found?line.slice(idx+found.length):line).matchAll(player)){const name=displayName(m[1].trim());if(name)rows.push({team,name,status:m[2]});}
 }
 return {rows,notSubmitted:[...notSubmitted]};
}
module.exports={parse,candidates,displayName,TEAMS};
