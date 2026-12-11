# Prop Nexus Step 4
Uses the Step 1 esports schema from the conversation; no database migrations.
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
