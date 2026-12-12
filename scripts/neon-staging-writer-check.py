"""Read-only check of the restricted Neon staging writer connections. Never writes, never logs credentials."""
import json, os
from psycopg.conninfo import conninfo_to_dict
import psycopg

WRITERS = {
    "esports": ("ESPORTS_NEON_STAGING_WRITER_DATABASE_URL", "pn_esports_archive_ingest", "esports_archive"),
    "props": ("PROPS_NEON_STAGING_WRITER_DATABASE_URL", "pn_props_ingest", "props"),
}
PINNED = os.environ.get("ESPORTS_NEON_STAGING_HOST", "")

def check(secret, user, schema):
    dsn = os.environ.get(secret, "")
    r = {"secretPresent": bool(dsn)}
    if not dsn:
        return r
    try:
        p = conninfo_to_dict(dsn)
    except Exception:
        r["parse"] = "invalid"; return r
    host = p.get("host") or ""
    r.update({"userMatches": p.get("user") == user, "dbname": p.get("dbname") == "neondb",
              "hostNeon": host.endswith(".neon.tech"), "hostMatchesPinned": bool(PINNED) and host == PINNED,
              "hostRegionOhio": ".us-east-2." in host, "passwordInUrl": bool(p.get("password"))})
    try:
        with psycopg.connect(dsn, sslmode="verify-full", sslrootcert="/etc/ssl/certs/ca-certificates.crt",
                             channel_binding="require", connect_timeout=15) as c:
            c.read_only = True
            with c.cursor() as cur:
                cur.execute("select current_user, current_database(), current_setting('server_version'), (select ssl from pg_stat_ssl where pid=pg_backend_pid())")
                u, d, v, ssl = cur.fetchone()
                cur.execute("""select count(*) filter (where has_table_privilege(c.oid,'INSERT')),
                                      count(*) filter (where has_table_privilege(c.oid,'SELECT')),
                                      count(*) filter (where has_table_privilege(c.oid,'UPDATE') or has_table_privilege(c.oid,'DELETE') or has_table_privilege(c.oid,'TRUNCATE')),
                                      count(*)
                               from pg_class c join pg_namespace n on n.oid=c.relnamespace
                               where n.nspname=%s and c.relkind='r'""", (schema,))
                ins, sel, mut, tables = cur.fetchone()
                cur.execute("""select count(*) from pg_namespace n where n.nspname in ('esports','esports_archive','props','public_research')
                               and n.nspname<>%s and has_schema_privilege(n.oid,'USAGE')""", (schema,))
                other = cur.fetchone()[0]
            r.update({"connected": True, "currentUserMatches": u == user, "database": d == "neondb", "serverVersion": v.split()[0],
                      "tls": bool(ssl), "tables": tables, "insertTables": ins, "selectTables": sel,
                      "mutateTables": mut, "otherSchemaUsage": other})
            r["restricted"] = mut == 0 and other == 0 and ins == tables and tables > 0
    except psycopg.OperationalError as e:
        msg = str(e).lower()
        r["connected"] = False
        r["error"] = ("password_authentication_failed" if "password authentication failed" in msg else
                      "ssl" if "ssl" in msg else "connection_failed")
    except Exception:
        r["connected"] = False; r["error"] = "check_failed"
    return r

out = {"kind": "neon_staging_writer_check_v1", "writes": 0, "pinnedHostSet": bool(PINNED),
       "writeEnabled": os.environ.get("ESPORTS_NEON_STAGING_WRITE_ENABLED") == "1",
       "writers": {k: check(*v) for k, v in WRITERS.items()}}
print(json.dumps(out))
