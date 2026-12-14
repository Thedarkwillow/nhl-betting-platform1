# Payout automation source audit

December 13, 2026 Pacific · RP-10 · Research only

| Existing source | Verified integration scope | Adjusted entry quote status |
|---|---|---|
| [PrizePicks partner board](../../src/partner-prizepicks-board.cjs) | Individual projections, tier and offer metadata. | No exact final lineup quote in the board integration. |
| [Underdog native board](../../scripts/underdog-native-morning.cjs) | Individual offers with side-level multipliers when supplied. | A side modifier does not establish the entry payout. The [operator documents](https://help.underdogsports.com/en/articles/13780101-pick-em-standard-flex-entry-payouts) correlated adjustments and miss-specific Flex outcomes. |
| [Exact-offer proof](../../src/exact-offer-payout-settlement-proof-v1.cjs) | Validator for an authenticated, dated receipt with exact selections, format and payout terms. | This validator needs an actual receipt. It is not an acquisition path. |

The audit used current public repository code and operator documentation. It found no documented, authorized read-only endpoint in the existing integration for the exact candidate-lineup quote, and did not probe the app or dispatch a provider pull. A supported first-party receipt export or documented partner quote capability remains the dependency for unattended adjusted-line pricing.

Prop Nexus can calculate Standard reference returns and equal-per-pick break-even from first-party base schedules. The browser quote checker computes entered outcomes and automatically compares a checked quote with locally saved quotes with the same platform, date, format, stake and pick count when exactly one leg description differs. Use complete, consistent leg descriptions for matching. It reports only outcomes recorded in both quotes. For all-or-nothing entries it shows the required all-hit probability. Custom Flex quotes can depend on which selection misses, so hit-count rows alone are insufficient for a break-even estimate.

Reference math and manually checked local quotes do not establish offer eligibility, production availability, calibrated probability, official settlement or approved recommendations.
