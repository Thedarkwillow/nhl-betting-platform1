"""Normalize existing free nflverse weekly team stats against the same retained native schedule.
Source-side history only, not independent official settlement or current availability."""
from collections import Counter,defaultdict
from datetime import datetime,timezone
import argparse,csv,hashlib,io,json,math,re,runpy,subprocess,sys,urllib.request
from pathlib import Path
from zoneinfo import ZoneInfo

def team(t):
    t=str(t or "").upper()
    return {"LA":"LAR","JAC":"JAX","WSH":"WAS","AZ":"ARI"}.get(t,t)
def stamp(s):
    try:
        d=datetime.fromisoformat(s.replace("Z","+00:00"))
        return d.timestamp() if d.tzinfo else None
    except (ValueError,AttributeError):return None
def integer(x):
    return type(x) in (int,float) and math.isfinite(x) and int(x)==x and x>=0
def eligible_finals(native,observed):
    cutoff=stamp(observed)
    if cutoff is None or native.get("kind")!="nflverse_public_native_history_v1" or native.get("season")!=2026:
        raise ValueError("native_team_scope")
    native_at=stamp(native.get("observedAt"))
    if native_at is None or native_at>cutoff:raise ValueError("native_team_clock")
    matches=defaultdict(list)
    for g in native.get("games",[]):
        if g.get("season")==2026 and isinstance(g.get("gameId"),str):matches[g["gameId"]].append(g)
    finals={}
    for k,group in matches.items():
        if len(group)!=1:continue
        g=group[0];start=stamp(g.get("startAt"));a,h=team(g.get("away")),team(g.get("home"))
        if (g.get("completedScoreObserved") is True and type(g.get("week")) is int and 1<=g["week"]<=18 and
            start is not None and start<native_at and a!=h and all(re.fullmatch("[A-Z]{2,3}",x) for x in (a,h)) and
            re.fullmatch(r"2026_\d{2}_[A-Z]{2,3}_[A-Z]{2,3}",k) is not None and
            int(k.split("_")[1])==g["week"] and [team(x) for x in k.split("_")[2:]]==[a,h]):
            finals[k]=(g,a,h)
    return finals

def team_yards(native,source,observed):
    finals=eligible_finals(native,observed)
    rows=defaultdict(list); reasons=Counter()
    for s in source:
        k=s.get("game_id")
        if k not in finals:
            reasons["not_exact_retained_completed_game"]+=1;continue
        # Retain invalid candidates for an exact game as hard rejection, not a valid-looking subset.
        g,a,h=finals[k];t,o=team(s.get("team")),team(s.get("opponent_team"))
        y=[s.get("passing_yards"),s.get("rushing_yards")]
        if s.get("season")!=2026 or s.get("season_type")!="REG" or s.get("week")!=g["week"] or t==o or {t,o}!={a,h} or not all(integer(x) for x in y):
            rows[k].append(None);reasons["team_week_or_yards_unverified"]+=1;continue
        rows[k].append([k,t,o,*map(int,y)])
    out=[]
    for k,(g,a,h) in sorted(finals.items()):
        v=rows.get(k,[])
        if len(v)!=2 or any(x is None for x in v) or {x[1] for x in v}!={a,h}:
            reasons["missing_ambiguous_or_invalid_team_pair"]+=1;continue
        out.extend(sorted(v,key=lambda x:x[1]))
    return out,{"eligibleFinals":len(finals),"matchedFinals":len(out)//2,"sourceRows":len(source),"rejected":dict(reasons)}

# The existing freely licensed weekly team-stat release used by the original
# desk. No new subscription, no prop-board call and no retry on denial.
URL="https://github.com/nflverse/nflverse-data/releases/download/stats_team/stats_team_week_2026.csv"
ROOT=Path(__file__).resolve().parents[1]
BASE=Path("research/pickfinder-public-nfl-v1")
CLAIMS=BASE/"team-yards-attempts"
RESULTS=BASE/"team-yards-results"
DOCS=BASE/"team-yards"
MAX=4*1024*1024
PT=ZoneInfo("America/Los_Angeles")
FIELDS=("season","season_type","game_id","week","team","opponent_team","passing_yards","rushing_yards")
def now():return datetime.now(timezone.utc).isoformat().replace("+00:00","Z")
def pacific(at):return datetime.fromtimestamp(stamp(at),PT)
def day(at):return pacific(at).date().isoformat()
def safe(at):
    # Only the already scheduled post-morning slots, with a small day-end margin.
    t=pacific(at)
    return 641<=t.hour*60+t.minute<1437
def sha(raw):return hashlib.sha256(raw).hexdigest()
def valid_digest(d):return isinstance(d,str) and re.fullmatch("[a-f0-9]{64}",d) is not None
def bytes_for(doc):return (json.dumps(doc,sort_keys=True,separators=(",",":"),allow_nan=False)+"\n").encode()
def read(root,path):return (root/path).read_bytes()
def write(root,path,doc):
    p=root/path;p.parent.mkdir(parents=True,exist_ok=True)
    raw=bytes_for(doc)
    with p.open("xb") as f:f.write(raw)
    if p.read_bytes()!=raw:raise ValueError("team_yards_local_readback")
    return sha(raw)
def parse(raw):
    if not isinstance(raw,bytes) or not 0<len(raw)<=MAX:raise ValueError("team_yards_size")
    r=csv.DictReader(io.StringIO(raw.decode("utf-8-sig")),strict=True)
    if not r.fieldnames or len(r.fieldnames)!=len(set(r.fieldnames)) or not set(FIELDS)<=set(r.fieldnames):
        raise ValueError("team_yards_columns")
    out=[]
    for row in r:
        if None in row or any(row[k] is None for k in FIELDS):raise ValueError("team_yards_csv_row")
        n={k:row[k] for k in FIELDS}
        for k in ("season","week","passing_yards","rushing_yards"):
            # Explicit integers only; negative team totals remain ineligible
            # under the existing consuming contract. Never turn blanks into zero.
            val=n[k]
            n[k]=int(val) if re.fullmatch(r"-?\d{1,8}",val) else None
        out.append(n)
        if len(out)>1500:raise ValueError("team_yards_row_bound")
    return out
def download():
    req=urllib.request.Request(URL,headers={"User-Agent":"PropNexus public historical research"})
    with urllib.request.urlopen(req,timeout=40) as response:
        if response.status!=200:raise ValueError("team_yards_http")
        return response.read(MAX+1)
def native_at(root,ref,digest):
    if not valid_digest(digest):raise ValueError("team_yards_native_digest")
    raw=subprocess.check_output(["git","show",ref+":"+str(BASE/"season"/(digest+".json"))],cwd=root)
    if sha(raw)!=digest:raise ValueError("team_yards_native_digest")
    return json.loads(raw)
def retained_coverage(root,at):
    # Used only to avoid unnecessary downloads. Exact normalized bytes and
    # own claim must verify. Failed attempts do not pretend to be coverage.
    dates=sorted((root/RESULTS).glob("????-??-??.json"),reverse=True) if (root/RESULTS).exists() else []
    for f in dates:
        r=json.loads(f.read_bytes())
        if r.get("status")!="retained":continue
        cd=r.get("claimDigest");dg=r.get("archiveDigest")
        if r.get("kind")!="nfl_team_yards_result_v1" or not valid_digest(cd) or not valid_digest(dg) or stamp(r.get("observedAt")) is None or stamp(r["observedAt"])>stamp(at):
            raise ValueError("team_yards_prior_receipt")
        cb=read(root,CLAIMS/f.name);raw=read(root,DOCS/(dg+".json"))
        if sha(cb)!=cd or sha(raw)!=dg:raise ValueError("team_yards_prior_digest")
        d=json.loads(raw)
        if d.get("kind")!="nflverse_weekly_team_yards_v1" or d.get("claimDigest")!=cd or d.get("observedAt")!=r["observedAt"] or d.get("sourceDigest")!=r.get("sourceDigest") or d.get("nativeDigest")!=r.get("nativeDigest"):
            raise ValueError("team_yards_prior_scope")
        # There must be two measured sides per retained event.
        c=json.loads(cb);nd=d.get("nativeDigest")
        if not valid_digest(nd) or c.get("kind")!="nfl_team_yards_attempt_v1" or c.get("nativeDigest")!=nd or c.get("sourceUrl")!=URL:
            raise ValueError("team_yards_prior_scope")
        nr=read(root,BASE/"season"/(nd+".json"))
        if sha(nr)!=nd:raise ValueError("team_yards_prior_native_digest")
        native=json.loads(nr);eligible=eligible_finals(native,d["observedAt"])
        if native["observedAt"]!=d.get("nativeObservedAt") or c.get("nativeObservedAt")!=native["observedAt"] or c.get("eligibleFinals")!=len(eligible):
            raise ValueError("team_yards_prior_native_scope")
        pairs=defaultdict(list)
        for row in d["rows"]:
            if not isinstance(row,list) or len(row)!=5 or row[0] not in eligible or not all(integer(x) for x in row[3:]):
                raise ValueError("team_yards_prior_pairs")
            _,a,h=eligible[row[0]]
            if row[1]==row[2] or {row[1],row[2]}!={a,h}:raise ValueError("team_yards_prior_pairs")
            pairs[row[0]].append(row[1])
        if any(len(v)!=2 or len(set(v))!=2 for v in pairs.values()) or len(pairs)!=d["counts"]["matchedFinals"]:
            raise ValueError("team_yards_prior_pairs")
        return set(pairs)
    return set()
def plan(root,native,digest,run_id,at):
    if not safe(at):return None,"protected_or_early_slot"
    if not valid_digest(digest) or not re.fullmatch(r"\d+-\d+",run_id):raise ValueError("team_yards_claim_input")
    path=CLAIMS/(day(at)+".json")
    if (root/path).exists():return None,"already_claimed_no_refetch"
    eligible=eligible_finals(native,at)
    if not eligible:return None,"no_eligible_finals"
    if set(eligible)<=retained_coverage(root,at):return None,"all_current_finals_retained_no_refetch"
    write(root,path,dict(kind="nfl_team_yards_attempt_v1",day=day(at),startedAt=at,runId=run_id,
        nativeDigest=digest,nativeObservedAt=native["observedAt"],eligibleFinals=len(eligible),sourceUrl=URL))
    return path,"claimed"
def capture(root,path,native,run_id,at,client=download,clock=now):
    cb=read(root,path);c=json.loads(cb);cd=sha(cb)
    if (c.get("kind")!="nfl_team_yards_attempt_v1" or c.get("runId")!=run_id or c.get("sourceUrl")!=URL or
        path!=CLAIMS/(c.get("day","")+".json") or c["day"]!=day(at) or not valid_digest(c.get("nativeDigest")) or
        c.get("nativeObservedAt")!=native.get("observedAt") or stamp(c.get("startedAt")) is None or stamp(c["startedAt"])>stamp(at) or
        c.get("eligibleFinals")!=len(eligible_finals(native,at))):
        raise ValueError("team_yards_claim_scope")
    target=RESULTS/(c["day"]+".json")
    if (root/target).exists():raise ValueError("team_yards_already_completed")
    rr=dict(kind="nfl_team_yards_result_v1",day=c["day"],claimDigest=cd,nativeDigest=c["nativeDigest"],paidRequests=0,requests=0)
    if not safe(at):
        rr.update(status="protected_or_early_slot",observedAt=at)
    else:
        try:
            rr["requests"]=1
            raw=client()
            observed=clock()
            if stamp(observed)<stamp(at) or day(observed)!=c["day"]:raise ValueError("team_yards_response_clock")
            source=parse(raw);rows,counts=team_yards(native,source,observed)
            sd=sha(raw)
            rr.update(observedAt=observed,sourceDigest=sd,counts=counts)
            if rows:
                doc=dict(kind="nflverse_weekly_team_yards_v1",season=2026,observedAt=observed,
                    sourceDigest=sd,nativeDigest=c["nativeDigest"],nativeObservedAt=c["nativeObservedAt"],claimDigest=cd,
                    sourceUrl=URL,attribution={"source":"nflverse contributors, NFL team weekly stats (nflverse-data)","license":"CC BY 4.0","licenseUrl":"https://creativecommons.org/licenses/by/4.0/","changes":"Selected paired regular-season passing/rushing team totals with exact native schedule identity."},
                    independentOfficialFinalVerified=False,pregameRosterStatusVerified=False,counts=counts,rows=rows)
                dg=sha(bytes_for(doc));doc_path=DOCS/(dg+".json")
                if (root/doc_path).exists():
                    if sha(read(root,doc_path))!=dg:raise ValueError("team_yards_existing_digest")
                else:write(root,doc_path,doc)
                rr.update(status="retained",archiveDigest=dg)
            else:rr.update(status="no_verified_team_pairs")
        except Exception as e:
            # Counts only; no untrusted provider response or exception detail.
            reason=str(e) if isinstance(e,ValueError) and re.fullmatch(r"team_yards_[a-z_]+",str(e)) else type(e).__name__
            rr.update(status="source_or_receipt_unverified",observedAt=clock(),reason=reason)
    write(root,target,rr)
    return target,rr
def main():
    p=argparse.ArgumentParser()
    p.add_argument("mode",choices=("plan","capture"));p.add_argument("--run-id",required=True)
    p.add_argument("--claim",type=Path);args=p.parse_args()
    at=now()
    if args.mode=="plan":
        if not safe(at):print(json.dumps({"status":"protected_or_early_slot"}),file=sys.stderr);return
        helper=runpy.run_path(str(ROOT/"scripts/build-nfl-prop-detail.py"))
        native,digest,_=helper["read_current_native"](ROOT,"HEAD",at,lambda root,path,ref,dg:native_at(root,ref,dg))
        path,status=plan(ROOT,native,digest,args.run_id,at)
        print(json.dumps({"status":status,"paidRequests":0}),file=sys.stderr)
        if path:print(path)
    else:
        if not args.claim or not re.fullmatch(r"research/pickfinder-public-nfl-v1/team-yards-attempts/\d{4}-\d{2}-\d{2}\.json",str(args.claim)):
            raise ValueError("team_yards_claim_path")
        # The remote readback is independently checked before the only request.
        claim=read(ROOT,args.claim)
        remote=subprocess.check_output(["git","show","origin/main:"+str(args.claim)],cwd=ROOT)
        if remote!=claim:raise ValueError("team_yards_remote_claim_digest")
        c=json.loads(claim);native=native_at(ROOT,"origin/main",c["nativeDigest"])
        target,r=capture(ROOT,args.claim,native,args.run_id,at)
        print(json.dumps(r),file=sys.stderr)
        print(target)
        if r.get("status")=="retained":print(DOCS/(r["archiveDigest"]+".json"))
if __name__=="__main__":main()
