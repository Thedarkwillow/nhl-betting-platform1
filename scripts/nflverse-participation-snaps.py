#!/usr/bin/env python3
"""Aggregate nflverse participation CSVs (FTN Data via nflverse, CC-BY-SA 4.0) to per-player-game offensive play counts.
The licensed dataset is read from a temporary directory and is never committed. Output is a transient intermediate for evaluation only."""
import csv,sys,json,collections
csv.field_size_limit(10**9)
def aggregate(paths):
    snaps=collections.Counter();plays=collections.Counter()
    for p in paths:
        with open(p,newline='') as f:
            for r in csv.DictReader(f):
                ids=[x for x in (r.get('offense_players') or '').split(';') if x]
                if not ids:continue
                plays[r['nflverse_game_id']]+=1
                for i in ids:snaps[(r['nflverse_game_id'],i)]+=1
    return {'rows':[[g,i,n] for (g,i),n in sorted(snaps.items())],'games':len(plays)}
if __name__=='__main__':
    out=sys.argv[1];json.dump(aggregate(sys.argv[2:]),open(out,'w'))
    print(json.dumps({'games':len(json.load(open(out))['rows'])}))
