"""Append-only intake of explicitly allowed, already public aggregate reports."""
import argparse
import hashlib
import json
import os
from datetime import datetime, timezone
from pathlib import Path

REPORTS = {
    "model-qualification.json": "public_model_qualification_v1",
    "pending-backlog.json": "public_pending_backlog_v1",
    "paper-grade-performance.json": "public_paper_grade_performance_v1",
    "context-holds-research.json": "public_context_holds_research_v1",
}
DDL = """
CREATE TABLE IF NOT EXISTS public.pn_public_report_snapshots (
    kind text NOT NULL,
    generated_at timestamptz NOT NULL,
    sha256 text NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
    document jsonb NOT NULL,
    ingested_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (kind, generated_at, sha256)
);
"""
INSERT = """
INSERT INTO public.pn_public_report_snapshots
(kind, generated_at, sha256, document)
VALUES (%s, %s, %s, %s::jsonb)
ON CONFLICT (kind, generated_at, sha256) DO NOTHING
"""

def read_reports(root):
    rows = []
    for filename, kind in REPORTS.items():
        raw = (root / "data" / filename).read_bytes()
        if len(raw) > 16 * 1024 * 1024:
            raise ValueError("Report exceeds size limit")
        doc = json.loads(raw)
        if doc.get("kind") != kind or doc.get("researchOnly") is not True:
            raise ValueError("Unrecognized report contract")
        clock = doc["generatedAt"]
        if not isinstance(clock, str) or not clock.endswith("Z"):
            raise ValueError("Report clock must be UTC")
        generated = datetime.fromisoformat(clock[:-1] + "+00:00")
        if generated > datetime.now(timezone.utc):
            raise ValueError("Future report clock")
        canonical = json.dumps(doc, sort_keys=True, separators=(",", ":"), allow_nan=False)
        rows.append((kind, generated, hashlib.sha256(canonical.encode()).hexdigest(), canonical))
    return rows

def check_host(url, expected):
    """Refuse to connect anywhere but the pinned host (staging). An empty pin is refused too."""
    from urllib.parse import urlsplit
    if not expected or urlsplit(url).hostname != expected:
        raise ValueError("Host pin mismatch")

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--root", type=Path, default=Path("."))
    parser.add_argument("--apply", action="store_true", help="Insert into a pre-provisioned table")
    parser.add_argument("--init", action="store_true", help="Provision the table (explicit admin action)")
    args = parser.parse_args()
    if args.init and not args.apply:
        parser.error("--init requires --apply")
    try:
        rows = read_reports(args.root)
        if not args.apply:
            print(json.dumps({"mode": "dry_run", "validated": len(rows)}))
            return
        import psycopg
        url = os.environ["NEON_DATABASE_URL"]
        check_host(url, os.environ.get("NEON_EXPECTED_HOST", ""))
        with psycopg.connect(url, sslmode="verify-full", sslrootcert="/etc/ssl/certs/ca-certificates.crt", connect_timeout=15) as conn:
            with conn.cursor() as cur:
                if args.init:
                    cur.execute(DDL)
                inserted = 0
                for row in rows:
                    cur.execute(INSERT, row)
                    inserted += cur.rowcount
        print(json.dumps({"mode": "apply", "validated": len(rows), "inserted": inserted}))
    except Exception as e:
        # Class name only: never log credentials or documents.
        raise SystemExit("Report intake failed (" + type(e).__name__ + "); inspect configuration without logging credentials or documents") from None

if __name__ == "__main__":
    main()
