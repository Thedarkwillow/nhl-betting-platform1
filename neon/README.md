# Neon public report intake

Phase 1 only: copy four already-published aggregate reports to a dedicated append-only table, without touching existing models, raw R2 archives, offers, results or snapshots. PostgreSQL stays a structured index; R2 remains canonical for immutable raw evidence. An exact canonical digest and report timestamp form the idempotency key; different versions remain separately traceable.

Run `python -m unittest discover -s neon -v` and `python neon/report_intake.py` from the repo root. No network or secrets are needed for dry runs.

Before enabling writes, a database administrator must review the table DDL and provision it in the existing project using `--apply --init` with an admin connection; then grant a dedicated service role INSERT only (and SELECT to website/research roles as appropriate). Use a verified SSL connection, store the service URL only as a repository secret, and enable NEON_PUBLIC_REPORT_INTAKE_ENABLED only after a staging insert, repeat run, and readback confirm integrity and quota compatibility. Do not use the admin connection in GitHub Actions. The schedule is UTC, outside both protected PT capture windows year-round. No paid provider requests. If credentials or SSL configuration are unavailable, leave writes disabled.

This does not yet synchronize restricted player-level historical stats, immutable forecasts, or official finals; those require approved archive contracts, stable identity, least-privilege roles and separate integrity/readback testing. No master roadmap checkoff is justified by this stage alone.

**Staging wiring (Dec 13 2026, owner-approved, staging only):** the ingest job writes to the pinned staging host (`vars.ESPORTS_NEON_STAGING_HOST`) as the insert-only `pn_props_ingest` login (`secrets.PROPS_NEON_STAGING_WRITER_DATABASE_URL`). `pn_props_writer` holds INSERT/SELECT on `public.pn_public_report_snapshots` in staging. One owner flag, `PROPS_NEON_STAGING_WRITE_ENABLED=1`, turns on both this feed and the props feed. Production needs separate owner approval.
