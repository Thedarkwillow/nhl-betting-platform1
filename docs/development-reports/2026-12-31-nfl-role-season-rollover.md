# NFL role season rollover — December 31, 2026

Related to Models #1826 and handoff cm-20261231-nfl-native-guard; complementary to #1827. Three claimed role paths still selected calendar years. At midnight UTC, the historical completed-QB schedule would drop 2022; at midnight Pacific, both live role consumers would ask for 2026/2027 instead of 2025/2026. This is a code-level upcoming regression, not evidence that January production has already lost rows.

Use the existing NFL Pacific August–July season helper from #1826 for both role archive consumers and the historical schedule. Exact source acceptance, dates, future exclusion, archive cutoffs/digests and existing no-opportunity/request guards are unchanged. Neither source availability nor a starter schedule is interpreted as current participation.

Offline: new test failed against the original schedule at the UTC boundary and now passes across UTC and Pacific boundaries. It uses digest-addressed synthetic native archives with a late replacement, future season and future kickoff to verify unchanged 2025/2026 selection and completed 2022 schedule coverage. Fifteen isolated parser/schedule tests passed; one existing collector integration test could not run in the minimal scratch checkout due to missing transitive modules. Both modified caller scripts pass node --check; full hosted suites required before merging. No actual provider request, frozen prediction change, model-weight change or production acceptance.

After merge verify ordinary role and fresh-context runs on exact new code and separately observe the first regular January clock; do not claim new current role or full-context qualification from fixture counts or code deployment.
