# Prop Nexus Step 4
For an empty prop_nexus database, apply sql/001_esports.sql once with psql -1 -v ON_ERROR_STOP=1 as owner. Test on a Neon branch first. Existing tables or roles require review before migration.
Use a dedicated ordinary login that inherits pn_website_read only. Keep the pooled TLS connection string in ESPORTS_NEON_READONLY_DATABASE_URL for the main-branch Actions readback and DATABASE_URL for the private API. Never supply the owner URL. The group cannot read jobs, player identifiers, veto logs or side splits. Detail publication requires separate grant review.
check_api.py uses only disposable local PostgreSQL fixtures in CI. Never load fixtures into Neon.
Requires Python 3.11+, Node 20.9+, and provisioned read-only Neon permissions.
Run backend from this directory:
```sh
python -m pip install -r backend/requirements.txt
export DATABASE_URL='postgresql://...?...sslmode=require'
uvicorn backend.api:app --host 127.0.0.1 --port 8000
```
In another terminal:
```sh
cd frontend
npm install
BACKEND_URL=http://127.0.0.1:8000 npm run dev
```
Open localhost:3000. For production set server-only BACKEND_URL and DATABASE_URL; keep backend private.
Set ESPORTS_DETAIL_PUBLICATION_APPROVED=true only after verifying redistribution rights for every map/player source exposed. Until then those details remain unavailable. Current Elo is labeled as current, not historical pregame Elo. Accuracy is per exact model/version, latest genuine pregame prediction per match, and excludes ungraded records from metrics.
No production deployment or live database verification is included.
