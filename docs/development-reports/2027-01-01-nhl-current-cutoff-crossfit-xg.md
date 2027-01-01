# NHL as-of-current cross-fit shot quality research — January 1, 2027

Existing claim RP-FULL-CONTEXT-MODEL-78 / RP-CHALLENGER-V5-124, NHL shot-quality retrospective replay. No source collection, scoring, frozen predictions or qualification gates changed.

Timely historical chronological xG profiles were unavailable because large portions of verified historical PBP were acquired after the games. The existing as-of-current retrospective shot model is a different claim from a historical pregame trial. Preserve the genuine historical chronology requirement and add a distinct, feature-only current-cutoff profile using already verified archive records:

- Train on strictly earlier UTC game days (existing minimum 30 games/3,000 shots/10 dates), using only verified bytes retained before the real current cutoff. Never train on the target day/game.
- Include only fully scored games with every goalie identity available and exact roster/team/attempt counts reconciled; zero-attempt skaters are genuinely zero. Require five games per exact player/team.
- Keep currentArchiveCrossFitXgResearch distinct from chronologicalXgPerGame. Stamp actual source cutoff, separate kind, training scope, exact event IDs, historicalPregameEvidence false and modelApproved false. Reader verifies the packet, source clock, event scope and new feature contract; a current future-prop profile may only be read after its actual immutable index timestamp. No old forecast, past cutoff or model accuracy claim is revised. Current feature-only sidecar already carries exact verified player profiles, but no new active numerical weight or qualification is granted.
- Report aggregate cross-fit coverage separately from chronological xG and model performance. No vendor xG label, no raw or named export, no extra provider usage.

Local validation: two new archive-crossfit/readback tests and three existing chronology/retrospective tests passed (5/5); all 12 official shot-quality research tests passed. The broader audit suite passed 21/22 in the sparse local checkout; one unrelated team-matchup integration could not load a repository dependency. Hosted full-repository CI and ordinary on-main receipt readback are required. Actual current-cutoff profile coverage and V5 benefit remain unknown. Goalie announcements and PP usage still require their independent exact evidence, not inference from this profile.
