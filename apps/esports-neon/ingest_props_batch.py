"""Insert a verified restricted player-prop batch (scripts/neon-props-batch.cjs) into schema props.

Owner: claude-models (handoff cg-2026-12-12-neon-staging-writer-ready). Staging only, on a pinned host, as a role that
can INSERT/SELECT but not UPDATE. Every write is ON CONFLICT DO NOTHING, so reruns are idempotent and nothing archived is
changed; the schema's triggers refuse UPDATE/DELETE/TRUNCATE and non-pregame predictions. Prints counts only.
"""
import argparse
import json
import os
import re
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo

import psycopg
from psycopg.conninfo import conninfo_to_dict
from psycopg.types.json import Jsonb

MODELS = {"v1", "v2", "v3", "v4", "v5"}


def protected_window(now=None):
    t = now or datetime.now(ZoneInfo("America/Los_Angeles"))
    minute = t.hour * 60 + t.minute
    return 350 <= minute <= 460 or 530 <= minute <= 640


def okey(x):
    return (x["platform"], x["offer_id"], x["as_of"])


def load_batch(path):
    d = json.loads(Path(path).read_text())
    if d.get("kind") != "restricted_neon_props_batch_v2" or d.get("paidRequests") != 0:
        raise ValueError("unverified batch")
    c, docs = d["counts"], d["documents"]
    if len(docs) != c["snapshot_documents"] or len({x["snapshot_document"]["r2_key"] for x in docs}) != len(docs):
        raise ValueError("document count or duplicate")
    for k in ("offers", "predictions", "grades"):
        if sum(len(x[k]) for x in docs) != c[k]:
            raise ValueError("count mismatch: " + k)
    for x in docs:
        offers = {okey(o) for o in x["offers"]}
        if len(offers) != len(x["offers"]):
            raise ValueError("duplicate offer in document")
        seen = set()
        for p in x["predictions"]:
            u = (tuple(p["offer"]), p["model"])
            if tuple(p["offer"]) not in offers or p["model"] not in MODELS or not 0 < p["p_higher"] < 1 or u in seen:
                raise ValueError("invalid prediction")
            seen.add(u)
        if any(tuple(g["offer"]) not in offers for g in x["grades"]) or len({tuple(g["offer"]) for g in x["grades"]}) != len(x["grades"]):
            raise ValueError("invalid grade")
        for g in x["grades"]:
            alternatives = g.get("alternate_evidence", [])
            if not isinstance(alternatives, list):
                raise ValueError("invalid alternate grade receipts")
            for e in alternatives:
                if not isinstance(e, dict) or set(e) != {"settlement_r2_key", "settlement_sha256", "graded_at"}:
                    raise ValueError("invalid alternate grade receipt fields")
                if not isinstance(e["settlement_r2_key"], str) or not re.fullmatch(r"morning/paper-cal-v1/assessments/[A-Za-z0-9_-]+\.json", e["settlement_r2_key"]):
                    raise ValueError("invalid alternate grade receipt key")
                if not isinstance(e["settlement_sha256"], str) or not re.fullmatch(r"[0-9a-f]{64}", e["settlement_sha256"]):
                    raise ValueError("invalid alternate grade receipt digest")
                if not isinstance(e["graded_at"], str) or datetime.fromisoformat(e["graded_at"].replace("Z", "+00:00")).tzinfo is None:
                    raise ValueError("invalid alternate grade receipt clock")
    return d


# Canonical evidence columns compared on every key collision (generated ids and ingested_at excluded).
DOC_COLS = ("r2_key", "index_sha256", "document_key", "sha256", "snapshot_at", "completed_at", "readback_at", "model_revisions")
OFFER_COLS = ("platform", "sport", "tier", "market", "offer_id", "as_of", "line", "start_at", "event_id", "player_id", "secondary_source", "native_offer_verified")
PRED_COLS = ("model", "model_revision", "frozen", "predicted_at", "p_higher", "historical_higher")
GRADE_VALUE_COLS = ("outcome", "actual", "final_source", "settlement_rule")
GRADE_EVIDENCE_COLS = ("settlement_r2_key", "settlement_sha256", "graded_at")
GRADE_COLS = GRADE_VALUE_COLS + GRADE_EVIDENCE_COLS
TEMP = """
CREATE TEMP TABLE IF NOT EXISTS t_offers (platform text, sport text, tier text, market text, offer_id text, as_of timestamptz, line numeric,
  start_at timestamptz, event_id text, player_id text, secondary_source boolean, native_offer_verified boolean) ON COMMIT DELETE ROWS;
CREATE TEMP TABLE IF NOT EXISTS t_preds (platform text, offer_id text, as_of timestamptz, model text, model_revision text,
  frozen boolean, predicted_at timestamptz, p_higher numeric, historical_higher numeric) ON COMMIT DELETE ROWS;
CREATE TEMP TABLE IF NOT EXISTS t_grades (platform text, offer_id text, as_of timestamptz, outcome text, actual numeric, final_source text,
  settlement_rule text, settlement_r2_key text, settlement_sha256 text, graded_at timestamptz) ON COMMIT DELETE ROWS;
CREATE TEMP TABLE IF NOT EXISTS t_grade_evidence (platform text, offer_id text, as_of timestamptz,
  settlement_r2_key text, settlement_sha256 text, graded_at timestamptz) ON COMMIT DELETE ROWS;
CREATE INDEX IF NOT EXISTS t_grade_evidence_offer_idx ON t_grade_evidence(platform, offer_id, as_of);
"""


class Conflict(Exception):
    def __init__(self, reason, **details):
        super().__init__(reason)
        self.details = details


def diff(cols, a="t", b="x"):
    return " OR ".join(f"{a}.{c} IS DISTINCT FROM {b}.{c}" for c in cols)


def numeric_text(v):
    # PostgreSQL casts float8 to numeric with 15 significant digits, and every stored row was written through that cast.
    # COPY parses text straight into numeric, so apply the same rounding or an unchanged row would look like a conflict.
    return format(v, ".15g") if isinstance(v, float) else v


def copy_rows(cur, table, rows):
    """Bulk-load a scratch table. COPY gets one server reply in total; row-by-row INSERTs get one per row, and those
    replies used up Neon's monthly outbound-transfer allowance."""
    with cur.copy(f"COPY {table} FROM STDIN") as copy:
        for row in rows:
            copy.write_row([numeric_text(v) for v in row])


def write_document(cur, x):
    """One snapshot document, all-or-nothing. Returns rows inserted per table."""
    # The per-document savepoints run inside one session transaction, so ON COMMIT DELETE ROWS never fires between
    # documents. Clear the scratch tables explicitly so one document never sees another document's rows.
    for t in ("t_offers", "t_preds", "t_grades", "t_grade_evidence"):
        cur.execute("DELETE FROM " + t)
    d = x["snapshot_document"]
    n = dict.fromkeys(("snapshot_documents", "offers", "predictions", "grades"), 0)
    cur.execute("SELECT " + ",".join(DOC_COLS) + " FROM props.snapshot_documents WHERE r2_key=%s OR document_key=%s", (d["r2_key"], d["document_key"]))
    rows = cur.fetchall()
    want = (d["r2_key"], d["index_sha256"], d["document_key"], d["sha256"], d["snapshot_at"], d["completed_at"], d["readback_at"], Jsonb(d["model_revisions"]))
    if rows:
        cur.execute("SELECT count(*) FROM props.snapshot_documents x, (SELECT %s::text r2_key,%s::text index_sha256,%s::text document_key,%s::text sha256,"
                    "%s::timestamptz snapshot_at,%s::timestamptz completed_at,%s::timestamptz readback_at,%s::jsonb model_revisions) t "
                    "WHERE (x.r2_key=t.r2_key OR x.document_key=t.document_key) AND (" + diff(DOC_COLS) + ")", want)
        if cur.fetchone()[0] or len(rows) != 1:
            raise Conflict("snapshot_document_mismatch")
    else:
        cur.execute("INSERT INTO props.snapshot_documents(" + ",".join(DOC_COLS) + ") VALUES (%s,%s,%s,%s,%s,%s,%s,%s)", want)
        n["snapshot_documents"] = 1
    cur.execute("SELECT id FROM props.snapshot_documents WHERE r2_key=%s", (d["r2_key"],))
    snap_pk = cur.fetchone()[0]
    copy_rows(cur, "t_offers", (tuple(o[c] for c in OFFER_COLS) for o in x["offers"]))
    copy_rows(cur, "t_preds", ((*p["offer"], *(p[c] for c in PRED_COLS)) for p in x["predictions"]))
    copy_rows(cur, "t_grades", ((*g["offer"], *(g[c] for c in GRADE_COLS)) for g in x["grades"]))
    copy_rows(cur, "t_grade_evidence", ((*g["offer"], *(e[c] for c in GRADE_EVIDENCE_COLS))
                                        for g in x["grades"] for e in g.get("alternate_evidence", [])))
    key = "(x.platform,x.offer_id,x.as_of)=(t.platform,t.offer_id,t.as_of)"
    cur.execute(f"SELECT count(*) FROM t_offers t JOIN props.offers x ON {key} WHERE " + diff(OFFER_COLS))
    if cur.fetchone()[0]:
        raise Conflict("offer_mismatch")
    cur.execute(f"INSERT INTO props.offers(" + ",".join(OFFER_COLS) + ") SELECT " + ",".join("t." + c for c in OFFER_COLS) +
                f" FROM t_offers t WHERE NOT EXISTS (SELECT 1 FROM props.offers x WHERE {key})")
    n["offers"] = cur.rowcount
    cur.execute(f"""SELECT count(*) FROM t_preds t JOIN props.offers o ON (o.platform,o.offer_id,o.as_of)=(t.platform,t.offer_id,t.as_of)
                   JOIN props.predictions x ON x.offer_pk=o.id AND x.snapshot_pk=%s AND x.model=t.model WHERE """ + diff(PRED_COLS), (snap_pk,))
    if cur.fetchone()[0]:
        raise Conflict("prediction_mismatch")
    # Counts-only clock precheck (mirrors trigger check_pregame) so a rejected document reports why, without row data.
    cur.execute("""SELECT count(*) FILTER (WHERE t.predicted_at IS DISTINCT FROM s.snapshot_at),
                          count(*) FILTER (WHERE o.as_of > t.predicted_at),
                          extract(epoch FROM max(o.as_of - t.predicted_at)),
                          extract(epoch FROM max(t.predicted_at - s.snapshot_at))
                   FROM t_preds t JOIN props.offers o ON (o.platform,o.offer_id,o.as_of)=(t.platform,t.offer_id,t.as_of)
                   JOIN props.snapshot_documents s ON s.id=%s""", (snap_pk,))
    clock_mismatch, offer_after, max_after, max_shift = cur.fetchone()
    if clock_mismatch or offer_after:
        raise Conflict(f"pregame_clock: predicted_ne_snapshot={clock_mismatch} offer_after_prediction={offer_after} "
                       f"max_offer_lead_s={max_after} max_pred_shift_s={max_shift}")
    cur.execute(f"""INSERT INTO props.predictions(offer_pk,snapshot_pk,{",".join(PRED_COLS)})
                   SELECT o.id,%s,{",".join("t." + c for c in PRED_COLS)} FROM t_preds t JOIN props.offers o ON (o.platform,o.offer_id,o.as_of)=(t.platform,t.offer_id,t.as_of)
                   WHERE NOT EXISTS (SELECT 1 FROM props.predictions x WHERE x.offer_pk=o.id AND x.snapshot_pk=%s AND x.model=t.model)""", (snap_pk, snap_pk))
    n["predictions"] = cur.rowcount
    # An existing immutable grade may reference an earlier receipt for the same exact result.
    # Require byte-digest/key/clock equality with an independently reread matching archive receipt;
    # equal outcomes alone never excuse a mismatch. Never update an existing grade.
    value_diff = "(" + diff(GRADE_VALUE_COLS) + ")"
    prior = ("EXISTS (SELECT 1 FROM t_grade_evidence e WHERE "
             "(e.platform,e.offer_id,e.as_of)=(t.platform,t.offer_id,t.as_of) "
             "AND e.graded_at >= o.start_at AND NOT (" + diff(GRADE_EVIDENCE_COLS, "e", "x") + "))")
    cur.execute(f"""SELECT count(*) FILTER (WHERE {value_diff}),
                   count(*) FILTER (WHERE NOT {value_diff} AND NOT {prior}),
                   count(*) FILTER (WHERE NOT {value_diff} AND {prior})
                   FROM t_grades t JOIN props.offers o ON (o.platform,o.offer_id,o.as_of)=(t.platform,t.offer_id,t.as_of)
                   JOIN props.grades x ON x.offer_pk=o.id WHERE """ + diff(GRADE_COLS))
    changed_value, unverified_receipt, verified_prior = cur.fetchone()
    if changed_value or unverified_receipt:
        raise Conflict("grade_mismatch", changed_value=changed_value, unverified_receipt=unverified_receipt)
    n["verified_prior_grade_receipts"] = verified_prior
    cur.execute(f"""INSERT INTO props.grades(offer_pk,{",".join(GRADE_COLS)})
                   SELECT o.id,{",".join("t." + c for c in GRADE_COLS)} FROM t_grades t JOIN props.offers o ON (o.platform,o.offer_id,o.as_of)=(t.platform,t.offer_id,t.as_of)
                   WHERE NOT EXISTS (SELECT 1 FROM props.grades x WHERE x.offer_pk=o.id)""")
    n["grades"] = cur.rowcount
    return n


SLICE_COLS = ("model", "model_revision", "frozen", "platform", "sport", "tier", "market", "slates", "graded_rows", "brier",
              "historical_brier", "calibration_error", "brier_diff_ci_high", "qualified")


def write_qualification(cur, q):
    cur.execute("SELECT id, report_sha256, rule FROM props.qualification_runs WHERE generated_at=%s", (q["generated_at"],))
    row = cur.fetchone()
    if row and (row[1], row[2]) != (q["report_sha256"], q["rule"]):
        raise Conflict("qualification_run_mismatch")
    if not row:
        cur.execute("INSERT INTO props.qualification_runs(generated_at,report_sha256,rule) VALUES (%s,%s,%s) RETURNING id", (q["generated_at"], q["report_sha256"], q["rule"]))
        run_pk, new = cur.fetchone()[0], len(q["slices"])
        cur.executemany("INSERT INTO props.qualification_slices(run_pk," + ",".join(SLICE_COLS) + ") VALUES (%s" + ",%s" * len(SLICE_COLS) + ")",
                        [(run_pk, *(s[c] for c in SLICE_COLS)) for s in q["slices"]])
        return {"qualification_runs": 1, "qualification_slices": new}
    # Existing run: its stored slices must equal the report's exactly (two-way set difference).
    cur.execute("CREATE TEMP TABLE IF NOT EXISTS t_slices (model text, model_revision text, frozen boolean, platform text, sport text, tier text, market text,"
                " slates int, graded_rows int, brier numeric, historical_brier numeric, calibration_error numeric, brier_diff_ci_high numeric, qualified boolean) ON COMMIT DELETE ROWS")
    cur.executemany("INSERT INTO t_slices VALUES (" + ",".join("%s" for _ in SLICE_COLS) + ")", [tuple(s[c] for c in SLICE_COLS) for s in q["slices"]])
    cols = ",".join(SLICE_COLS)
    cur.execute(f"SELECT (SELECT count(*) FROM (SELECT {cols} FROM t_slices EXCEPT SELECT {cols} FROM props.qualification_slices WHERE run_pk=%s) a)"
                f" + (SELECT count(*) FROM (SELECT {cols} FROM props.qualification_slices WHERE run_pk=%s EXCEPT SELECT {cols} FROM t_slices) b)", (row[0], row[0]))
    if cur.fetchone()[0]:
        raise Conflict("qualification_slice_mismatch")
    return {"qualification_runs": 0, "qualification_slices": 0}


def write_batch(conn, d, *, enforce_role=True):
    out = {"inserted": dict.fromkeys(("snapshot_documents", "offers", "predictions", "grades", "qualification_runs", "qualification_slices"), 0),
           "quarantined": {}, "grade_mismatch_details": {}, "verified_prior_grade_receipts": 0, "documents": len(d["documents"])}
    with conn.cursor() as cur:
        if enforce_role:
            cur.execute("SELECT has_table_privilege(current_user,'props.offers','UPDATE'), has_table_privilege(current_user,'props.offers','INSERT')")
            upd, ins = cur.fetchone()
            if upd or not ins:
                raise PermissionError("writer role must be insert-only")
        with conn.transaction():
            cur.execute(TEMP)
        for x in d["documents"]:
            try:
                with conn.transaction():
                    inserted = write_document(cur, x)
                out["verified_prior_grade_receipts"] += inserted.pop("verified_prior_grade_receipts")
                for k, v in inserted.items():
                    out["inserted"][k] += v
            except (Conflict, psycopg.errors.UniqueViolation, psycopg.errors.RaiseException) as e:
                # Trigger messages are fixed strings (no row data), so they are safe to count by text.
                reason = str(e) if isinstance(e, Conflict) else (
                    type(e).__name__ + ": " + (e.diag.message_primary or "")[:120] if isinstance(e, psycopg.errors.RaiseException) else type(e).__name__)
                out["quarantined"][reason] = out["quarantined"].get(reason, 0) + 1
                if isinstance(e, Conflict) and reason == "grade_mismatch":
                    for k, v in e.details.items():
                        out["grade_mismatch_details"][k] = out["grade_mismatch_details"].get(k, 0) + v
        if d.get("qualification"):
            try:
                with conn.transaction():
                    for k, v in write_qualification(cur, d["qualification"]).items():
                        out["inserted"][k] += v
            except (Conflict, psycopg.errors.UniqueViolation, psycopg.errors.CheckViolation) as e:
                reason = str(e) if isinstance(e, Conflict) else type(e).__name__
                out["quarantined"][reason] = out["quarantined"].get(reason, 0) + 1
    return out


def counts(cur):
    out = {}
    for t in ("snapshot_documents", "offers", "predictions", "grades", "qualification_runs", "qualification_slices"):
        cur.execute("SELECT count(*) FROM props." + t)
        out[t] = cur.fetchone()[0]
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("batch")
    args = ap.parse_args()
    d = load_batch(args.batch)
    if protected_window() or os.environ.get("PROPS_NEON_STAGING_WRITE_ENABLED") != "1":
        print(json.dumps({"status": "props_write_skipped", "batch": d["counts"]}))
        return
    dsn = os.environ["PROPS_NEON_STAGING_WRITER_DATABASE_URL"]
    params = conninfo_to_dict(dsn)
    if params.get("host") != os.environ["ESPORTS_NEON_STAGING_HOST"] or params.get("dbname") in (None, ""):
        raise SystemExit("staging host pin mismatch")
    with psycopg.connect(dsn, sslmode="verify-full", sslrootcert="/etc/ssl/certs/ca-certificates.crt",
                         channel_binding="require", connect_timeout=15) as conn:
        result = write_batch(conn, d)
    print(json.dumps({"status": "props_written_staging", **result, "batch": d["counts"]}))
    if result["quarantined"]:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
