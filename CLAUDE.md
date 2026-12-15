# Prop Nexus session startup

Before starting or resuming Models, Esports or Infrastructure work, check the current public `Thedarkwillow/nhl-betting-platform1` main branch for handoffs. A prior session may have stopped before posting its final update.

1. Read `AGENTS.md`, `PROP_NEXUS_MASTER_INSTRUCTIONS.md`, `docs/MASTER_BETTING_PLATFORM_ROADMAP.md`, `coordination/HANDOFFS.md`, all `coordination/*.json` files and relevant development reports. Follow the coordination protocol below.
2. Identify your assigned lane. Check open handoffs addressed to it, including the `COORDINATION-CONTINUITY` request in `coordination/chatgpt.json`. Compare the handoff with open PRs, changed paths, active jobs and the latest verified work on main.
3. Acknowledge each new handoff ID once in your own lane file at the next permitted update. Record resumption after a pause. If ChatGPT or another lane has taken on the work, reconcile ownership before editing or dispatching anything. Continue independent work while an overlap is unresolved.

## Leave a checkpoint before an interruption

At each normal progress update, record the task, exact paths, branch or PR, last verified result, jobs still running and next safe step in your own lane file. Keep it useful even if the session ends without warning.

If a usage limit will interrupt work and a write is still possible, open a handoff to `chatgpt` using the existing format. Specify exactly what is released, what is still running and what evidence would confirm recovery. If already blocked, stop. Do not start another session, enable extra usage or rely on the owner to relay the interruption.

Use public-safe details only. Respect protected Pacific windows even for status updates. During a read-only window, defer writes until the next allowed update.

@AGENT_COORDINATION.md
