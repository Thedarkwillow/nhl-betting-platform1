#!/usr/bin/env python3
"""Read-only final gamebook audit. A broad POS label is never an exact role."""
import argparse, hashlib, json, re, subprocess
from pathlib import Path

def audit(text):
    if "OFFICIAL SCORER'S REPORT" not in text or "FINAL BOX" not in text:
        raise ValueError("not an official final-box page")
    heads=list(re.finditer(r"(?m)^\s*(VISITOR|HOME):\s+([^\n]+)",text))
    if [x[1] for x in heads]!=["VISITOR","HOME"]:raise ValueError("ambiguous team headings")
    sides=[]
    for i,h in enumerate(heads):
        section=text[h.end():heads[i+1].start() if i+1<len(heads) else len(text)]
        if "POS" not in section or "MIN" not in section:raise ValueError("missing position or minute column")
        rows=re.findall(r"(?m)^[ \t]*(\d{1,2})[ \t]+[^\n]+?[ \t]{2,}(PG|SG|SF|PF|G|F|C)[ \t]+(\d{1,2}:[0-5]\d)[ \t]+\d+\b",section)
        if len(rows)!=5 or len({x[0] for x in rows})!=5:raise ValueError("not a unique set of five position-labelled appearances")
        counts={p:len([x for x in rows if x[1]==p]) for p in sorted({x[1] for x in rows})}
        sides.append(dict(side=h[1].lower(),listedStarters=5,positionCounts=counts,
                          fullExactFive=set(counts)=={"PG","SG","SF","PF","C"}))
    return dict(kind="nba_final_gamebook_position_coverage_v1",sides=sides,
                exactFivePositionSides=sum(x["fullExactFive"] for x in sides),
                projectedRolesPromoted=False,rawRowsPublished=0)
def main():
    p=argparse.ArgumentParser()
    p.add_argument("pdf",type=Path)
    args=p.parse_args()
    pdf=args.pdf.read_bytes()
    out=subprocess.check_output(["pdftotext","-f","1","-l","1","-layout",str(args.pdf),"-"],text=True,timeout=15)
    print(json.dumps(dict(pdfSha256=hashlib.sha256(pdf).hexdigest(),**audit(out))))
if __name__=="__main__":main()
