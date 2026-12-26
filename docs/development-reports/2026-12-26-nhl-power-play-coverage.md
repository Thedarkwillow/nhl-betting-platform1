# NHL power-play coverage (December 26, 2026)

Owner request: "What about power-play" (coverage of the V5 power-play factor was 68–73% of the props it applies to).

## Cause (read-only run 51922283717, 4,848 open NHL props)

- The factor read only games in the special-teams archive, which needs the league's shift charts. For recent games these are unpublished, so the archive holds 167 of 217 October games, 74 of 206 November games and 0 of 170 December games of the committed finals. The factor was therefore stale as well as incomplete.
- It read power-play time through the offered market's own history. Defensemen often have few committed goals, points or shots finals, although their power-play time is known from assists.
- Players with ten or more games averaging under 30 seconds have no power-play role. They were counted as missing.

## Change (V5 only; frozen V1–V4 inputs are unchanged)

- `scripts/nhl-power-play-history.cjs` and `nhl-power-play-history.yml` collect power-play seconds from the official Event Summary, box score and landing page. A game is kept only when all three agree. Free, no key, at most one attempt per game and day, nothing inside protected windows. Sources already held by the pregame role collector are reused without a request.
- The deciding shootout attempt, listed by the league as a fifth-period goal, is left out before the score check. The check still requires a tied score plus one.
- The factor counts a player's power-play games from every market and from the new archive, each at its own archive clock. The ten-game minimum is unchanged.
- The snapshot log adds `v5.coverageBySport.NHL.powerPlay` with `trend` and fixed reasons, including `no_power_play_role`.

The factor keeps weight 0 until it is validated, so picks do not change.

## Acceptance

- [ ] First collection run on main stores the missing games.
- [ ] Read-only measurement on current props after that run.
- [ ] The next 07:45 PT snapshot log shows the coverage.
