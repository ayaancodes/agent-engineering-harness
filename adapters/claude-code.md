# Claude Code operator adapter

Use the same task directory, JSON handoff, explicit check approval, independent review contract, and human decision as the Codex adapter. Share files through the client's normal approved attachment or terminal workflow. Put task context into an explicit prompt; do not silently install a global CLAUDE.md or assume a hook is loaded.

Run checks from this repository with Node 20+. A reviewer must inspect the workspace and actual check results independently and return a fingerprint-bound review JSON. Save the review outside the task workspace so importing the review does not change the code fingerprint. The human imports it and records the release decision. The CLI has no Anthropic API dependency and no ability to verify which model actually served the review.

Review JSON must include the exact `runId` from the check evidence. Human decision commands must include the inspected `--run` and `--review` UUIDs along with the fingerprint; do not automatically substitute newer evidence without inspecting it.
