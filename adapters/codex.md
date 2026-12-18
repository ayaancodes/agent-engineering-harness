# Codex operator adapter

1. The human selects a task directory and reviews its task/profile JSON and workspace.
2. Run `node bin/harness.mjs handoff TASK_DIR` and attach the JSON to the existing authorized builder chat. A native message is an explicit operator action subject to that app's permission checks; the CLI never sends it.
3. Builder works only in `TASK_DIR/workspace` and reports changed files. The human reviews `inspect`, checks the actual scripts, then explicitly runs `check` with the current fingerprint and `--execute`.
4. Give another reviewer the same brief, workspace, relevant diff, and check results. It returns the exact review JSON contract in the [operator walkthrough](../docs/ONBOARDING.md#5-obtain-a-real-independent-review). Never count a dispatched message or a self-written pass as an independent review.
5. Import the review, inspect its findings, and let the human use `decide`. Any actual Git push, deployment, email, or submission is a separate action outside this program.

No model names, hook trust, credentials, session paths, or native message permissions are configured. Operator-provided reviewer labels are attestations, not authenticated identities.

Review JSON must include the exact `runId` from the check evidence. Human decision commands must include the inspected `--run` and `--review` UUIDs along with the fingerprint; do not automatically substitute newer evidence without inspecting it.
