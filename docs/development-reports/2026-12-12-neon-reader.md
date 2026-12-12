# ESPORTS-NEON-STEP4 · 2026-12-12 UTC

- #1064 (39081beb) installed the application and migration in main. Tested in an expiring Neon branch before production. Eight tables verified. The reader lacks write privileges across all eight tables and cannot read private player IDs.
- [First live check](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/48904736207) failed with no root certificate. #1072 (e6eb68d3) tried system roots, but [certificate verification failed](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/48905588699).
- #1073 (6c8fb060) supplied Ubuntu's CA file. [Live run](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/48906276672) verified TLS 1.3, reader permissions and HTTP 200 for upcoming, finished and accuracy. Each returned zero rows. The job failed after those checks when Bash interpreted a trailing Python assertion.
- [Neon documents proxy termination](https://neon.com/docs/connect/connect-securely). Keep the backend SSL flag diagnostic. Require certificate and hostname verification, channel binding, authenticated client settings, a verified trust store and permission checks. Run a standalone Python file compiled by CI.
- Pending populated results, live match detail, hosting and final acceptance. Claude lanes should coordinate any approved writers separately. No model or prediction changes.
