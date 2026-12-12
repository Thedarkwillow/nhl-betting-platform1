"""Manual production reader verification. Never insert fixture rows."""
import os
from fastapi.testclient import TestClient
from backend.api import app
assert os.environ.get("DATABASE_URL"), "Missing read-only Neon connection secret"
import psycopg
import socket, ssl, struct
from psycopg.conninfo import conninfo_to_dict
params = conninfo_to_dict(os.environ["DATABASE_URL"])
assert params["sslmode"] == "verify-full" and params["channel_binding"] == "require"
context = ssl.create_default_context(cafile=os.environ["PGSSLROOTCERT"])
with socket.create_connection((params["host"], 5432), timeout=15) as sock:
    sock.sendall(struct.pack("!II", 8, 80877103))
    assert sock.recv(1) == b"S", "PostgreSQL TLS negotiation failed"
    with context.wrap_socket(sock, server_hostname=params["host"]) as tls:
        print("Verified server certificate", tls.version())
with psycopg.connect(os.environ["DATABASE_URL"]) as conn:
    assert conn.info.get_parameters().get("sslmode") == "verify-full"
    assert conn.info.user == "pn_dashboard" and conn.info.dbname == "prop_nexus"
    assert conn.execute("SELECT pg_has_role(current_user,'pn_website_read','USAGE')").fetchone()[0]
    assert not conn.execute("SELECT bool_or(has_table_privilege(oid,'INSERT,UPDATE,DELETE,TRUNCATE')) FROM pg_class WHERE relnamespace='esports'::regnamespace AND relkind='r'").fetchone()[0]
    assert not conn.execute("SELECT has_column_privilege('esports.players','external_ids','SELECT')").fetchone()[0]
    assert conn.info.get_parameters()["channel_binding"] == "require"
    print("Verified read-only login and required TLS channel binding")
    backend_tls = conn.execute("SELECT ssl FROM pg_stat_ssl WHERE pid=pg_backend_pid()").fetchone()[0]
    # https://neon.com/docs/connect/connect-securely — TLS terminates at Neon’s proxy.
    # Inspect the authenticated client settings, not the proxy-to-compute leg.
    assert conn.info.host == params["host"] and conn.info.host.endswith(".neon.tech")
    assert conn.info.get_parameters()["sslrootcert"] == os.environ["PGSSLROOTCERT"]
    print("Database-side TLS behind pooler:", backend_tls)
with TestClient(app) as client:
    for path in ("matches/upcoming", "matches/finished", "stats/accuracy"):
        response = client.get("/api/" + path)
        assert response.status_code == 200, f"{path}: HTTP {response.status_code}"
        assert isinstance(response.json(), list)
        print(path, "rows:", len(response.json()))
    missing = client.get("/api/matches/-1")
    assert missing.status_code == 404
    print("Missing match returned HTTP 404")
