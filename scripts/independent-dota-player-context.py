"""Reconcile no-key OpenDota player stats to public, digest-verified final game receipts."""
import json
import runpy
import time
import urllib.error
from pathlib import Path
from esports_context_models import evaluate
from free_dota_completed_games import download, normalized

helpers = runpy.run_path(str(Path(__file__).with_name("independent-esports-context.py")))
markets = ("kills","deaths","assists","last_hits")


def replay(docs, client=download, sleep=time.sleep):
    games, conflicts = {}, set()
    for doc in docs:
        if doc.get("kind")!="opendota_index_detail_reconciliation_v1" or not helpers["HASH"].fullmatch(doc["indexDigest"]):
            continue
        for receipt in doc["finals"]:
            g=receipt["game"]
            if g["provider"]!="opendota" or g["title"]!="DOTA2" or not str(g["providerGameId"]).isdigit() or receipt["playerCount"]!=10 or not helpers["HASH"].fullmatch(receipt["sourceDigest"]) or g["providerReportedFinal"] is not True:
                continue
            helpers["record"](games,conflicts,g["providerGameId"],g)
    rows, failures, attempts = [], {}, 0
    for g in sorted((g for k,g in games.items() if k not in conflicts),key=lambda g:g["startAt"],reverse=True)[:28]:
        if attempts: sleep(1.3)
        attempts+=1
        try:
            mid=int(g["providerGameId"])
            radiant,dire=map(int,g["teamIds"])
            expected={"match_id":mid,"start_time":int(helpers["clock"](g["startAt"]).timestamp()),"duration":g["durationSeconds"],
                      "leagueid":int(g["leagueId"]),"radiant_team_id":radiant,"dire_team_id":dire,"radiant_win":g["winnerTeamId"]==str(radiant)}
            actual=client("/matches/"+str(mid),6_000_000)
            if [actual.get("radiant_score"),actual.get("dire_score")]!=g["teamScores"] or str(actual.get("series_id"))!=g["providerSeriesId"]:
                raise ValueError("final disagreement")
            checked=normalized(expected,actual,time.time())
            if not checked or any(p["account_id"]==4294967295 or type(p.get("hero_id")) is not int or p["hero_id"]<=0 for p in actual["players"]):
                raise ValueError("incomplete player evidence")
            roles={str(p["account_id"]):(str(p["hero_id"]),int(p["player_slot"]>=128)) for p in actual["players"]}
            for p in checked["playerRows"]:
                hero,side=roles[p["playerId"]]
                rows.append(dict(event=str(mid),player=p["playerId"],date=g["startAt"][:10],hero=hero,team=g["teamIds"][side],
                                 opponent=g["teamIds"][1-side],**{m:p[m] for m in markets}))
        except urllib.error.HTTPError as exc:
            reason="http_"+str(exc.code)
            failures[reason]=failures.get(reason,0)+1
            if exc.code in (401,403,429):break
        except (OSError,ValueError,TypeError,KeyError) as exc:
            reason=type(exc).__name__
            failures[reason]=failures.get(reason,0)+1
    return {"source":"OpenDota independent game detail","requests":attempts,"failed":failures,"conflictingReceipts":len(conflicts),
            "verifiedGameCount":len(rows)//10,"playerGameRows":len(rows),"historical":evaluate(rows,markets,["hero","team","opponent"]),
            "mapOrdinalVerified":False,"originalOffersVerified":0,"modelApproved":False}


if __name__=="__main__":
    print(json.dumps(replay(helpers["receipts"]("dota-match-receipts")),allow_nan=False))
