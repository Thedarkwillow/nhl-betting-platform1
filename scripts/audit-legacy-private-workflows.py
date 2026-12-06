#!/usr/bin/env python3
"""Offline audit of workflows that check out the legacy private repository. Reads only .github/workflows. Counts and names only."""
import json,sys,re,glob,os,collections
import yaml
LEG="Thedarkwillow/nhl-betting-platform"
def triggers(d):
    on=d.get(True,d.get("on"))
    if isinstance(on,str):return {on:None}
    if isinstance(on,list):return {k:None for k in on}
    return on or {}
def uses_legacy(step):
    w=step.get("with") or {}
    return str(step.get("uses","")).startswith("actions/checkout") and str(w.get("repository",""))==LEG
def disabled(v):
    return str(v).replace(" ","") in ("${{false}}","false")
def classify(path):
    d=yaml.safe_load(open(path));t=triggers(d);jobs=d.get("jobs") or {}
    out={"workflow":os.path.basename(path),"scheduled":"schedule" in t,"crons":[c.get("cron") for c in (t.get("schedule") or [])],
         "dispatch":"workflow_dispatch" in t,"workflow_run":"workflow_run" in t,"pushPR":bool({"push","pull_request"}&set(t)),"jobs":[]}
    for jn,j in jobs.items():
        steps=j.get("steps") or []
        if not any(uses_legacy(s) for s in steps):continue
        txt=yaml.dump(j)
        out["jobs"].append({"job":jn,"disabled":disabled(j.get("if","")),
          "pushesToLegacy":bool(re.search(r"git (-C \S+ )?push|git push",txt)) ,
          "usesLegacyTokenSecret":sorted(set(re.findall(r"secrets\.([A-Z0-9_]+)",txt))),
          "readsLegacyPath":sorted(set(re.findall(r"(?:legacy|private|source)[-_/a-z]*/(outputs|research|data)[^\s'\"]*",txt)))[:3]})
    return out
def main():
    base=json.load(open("config/legacy-private-checkout-baseline.json"))["workflows"]
    rows=[classify(".github/workflows/"+n) for n in base]
    summ=collections.Counter()
    for r in rows:
        allDis=all(j["disabled"] for j in r["jobs"]);anyDis=any(j["disabled"] for j in r["jobs"])
        r["state"]="all_jobs_disabled" if allDis else ("partially_disabled" if anyDis else "active")
        r["activeTriggers"]=[k for k,v in (("schedule",r["scheduled"]),("push_pr",r["pushPR"]),("workflow_run",r["workflow_run"]),("dispatch",r["dispatch"])) if v]
        key=r["state"]+("/scheduled" if r["scheduled"] else "/unscheduled");summ[key]+=1
    rep={"kind":"legacy_private_checkout_audit_v1","total":len(rows),"summary":dict(summ),"workflows":rows}
    os.makedirs("research/provenance-audit-v1",exist_ok=True)
    json.dump(rep,open("research/provenance-audit-v1/legacy-private-workflows.json","w"),indent=1)
    print(json.dumps(rep["summary"],indent=1))
    sec=collections.Counter(s for r in rows for j in r["jobs"] if not j["disabled"] for s in j["usesLegacyTokenSecret"])
    print("secrets in active legacy jobs",dict(sec.most_common(8)))
    print("active+pushing",sum(1 for r in rows for j in r["jobs"] if not j["disabled"] and j["pushesToLegacy"]))
main()
