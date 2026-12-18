# Agent Engineering Harness

**A local evidence protocol for agent-assisted engineering.**

Give a coding agent a small task and write down how you will check the result. Run the checks, ask a second agent or person to review the work, then record your decision. The harness makes clear which files, test run, and review you approved, and flags old evidence when something changes.

Node.js 20+ · zero runtime dependencies · versioned JSON · explicit local execution · MIT licensed

[Start with the demo](#start-from-a-fresh-checkout) · [Walk through a real task](docs/ONBOARDING.md) · [Read the protocol](#the-protocol) · [CLI reference](docs/REFERENCE.md) · [Design references](docs/DESIGN-REFERENCES.md)

## Local project workspace

Create tasks, record thread handoffs, inspect budget reservations and plan due routines in a local workspace. Follow the [workspace guide](docs/LOCAL-PLATFORM.md) for startup and checkpoint restore.

## Open the run terminal

Run `npm run preview` and open the loopback URL printed in your terminal. The viewer opens with a synthetic handoff replay. To inspect real check, review and decision records, import the JSON produced by `node bin/harness.mjs receipt DIR`. Import stays in browser memory. [Preview guide and data contract](docs/RUN-TERMINAL.md).

## Why evidence needs an identity

A check can pass and still be the wrong evidence for a decision. The source may have changed. The checks may have been run again. A reviewer may have issued a replacement assessment. A source hash alone cannot distinguish those last two cases.

The harness carries three references through the workflow:

| Reference | What it identifies | What invalidates its use |
|---|---|---|
| Source fingerprint | Parsed task/profile inputs and all workspace file paths/bytes | A relevant input changes |
| Run ID | One explicit mechanical check attempt | A newer run becomes current, even on identical source |
| Review ID | One assessment of a specific passing run | A replacement review becomes current |

A release decision names all three. The CLI rejects an old review for a newer run and rejects an approval for a replacement review. These are freshness guarantees among cooperating local users. Actor labels remain attestations, and a writable state file is not a signed audit log.

## Start from a fresh checkout

You need Git, Node.js 20 or newer, and npm (normally included with Node).

The check scripts execute trusted local JavaScript with your user permissions. Read them before running them. The CLI limits accidental command execution and bounds output/time, but it is not an OS sandbox. Use an actual disposable container or VM for code you do not trust.

Clone the source below, inspect its scripts, then run the verification commands:

```sh
git clone https://github.com/ayaancodes/agent-engineering-harness.git
cd agent-engineering-harness
node --version
npm run check
```

There is no dependency installation, account connection, API key, model selection, or global configuration step. Git cloning needs network access; the checks run locally. Once this follow-up is merged, the default branch contains this documentation. Until then, the branch under review has the same core commands.

`npm run check` runs the behavioral test suite and the disposable CLI smoke workflow. The smoke creates a task, executes the supplied greeting assertion, imports a **simulated** reviewer record, records a **simulated** operator approval, and edits the source to demonstrate `stale`. It cleans up only its own temporary directory. The simulation verifies the protocol; it does not count as independent human or model review.


For a task with a real reviewer, follow [the operator walkthrough](docs/ONBOARDING.md). It starts with a new task directory, shows what to inspect before execution, and stops at real review and approval checkpoints rather than manufacturing a passing attestation.

## The protocol

![Four stages from writing the brief to recording an approval, with rules for stale evidence](docs/assets/Harness-Evidence-Flow.png)

The harness coordinates artifacts. Your client supplies the agent interaction, and your operator supplies the authority to execute and release.

```mermaid
sequenceDiagram
    actor Operator
    participant CLI as Local harness CLI
    participant Builder
    participant Reviewer
    Operator->>CLI: init task and profile
    Operator->>CLI: handoff
    CLI-->>Operator: Scoped JSON brief
    Operator->>Builder: Share brief through approved client
    Builder-->>Operator: Workspace changes
    Operator->>CLI: inspect workspace and fingerprint
    Operator->>CLI: check with explicit fingerprint approval
    CLI-->>Operator: Run ID and mechanical evidence
    Operator->>Reviewer: Share source, acceptance, and run evidence
    Reviewer-->>Operator: Review JSON with exact fingerprint and run ID
    Operator->>CLI: Import review
    CLI-->>Operator: Review ID
    Operator->>CLI: decide with fingerprint, run ID, and review ID
    CLI-->>Operator: Local ready or held state
    Note over Operator,CLI: External release is a separate operator action
```

One task capsule separates inputs, source, and evidence:

```text
task/
├── task.json              # Goal, author, acceptance, explicit check scripts
├── profile.json           # Reusable work boundaries
├── workspace/             # The source and verification code being reviewed
└── .harness/
    ├── state.json         # Runs, reviews, decisions, and durable notes
    └── lock/              # Present only while a cooperative writer owns the task
```

The [Codex](adapters/codex.md) and [Claude Code](adapters/claude-code.md) adapters describe how to exchange these files. Neither requires a provider API or access to conversation storage. `handoff` emits a brief; it does not dispatch a message or start a background agent.

## How state is derived

Readiness is computed from current inputs and the latest recorded evidence. It is not a manually editable success flag.

```mermaid
flowchart TD
    S[Read current inputs and latest history] --> R{Any check run?}
    R -- No --> D[draft]
    R -- Yes --> F{Run fingerprint matches current inputs?}
    F -- No --> ST[stale]
    F -- Yes --> P{Latest run passed?}
    P -- No --> CF[checks_failed]
    P -- Yes --> RV{Latest review names this run and fingerprint?}
    RV -- No --> C[checked]
    RV -- Yes --> V{Review verdict passes?}
    V -- No --> RF[review_failed]
    V -- Yes --> DC{Latest decision names this review, run, and fingerprint?}
    DC -- No --> RD[reviewed]
    DC -- Yes --> A{Approve or hold?}
    A -- Approve --> OK[ready]
    A -- Hold --> H[held]
```

Starting another check attempt first persists an unsuccessful run. A crash therefore cannot leave an older successful attempt as the current result. A source change makes old evidence stale; a fresh run requires fresh review even when source bytes are unchanged. A new review requires another explicit operator decision. The actual [derivation](lib/harness.mjs) and [replay regression tests](test/harness.test.mjs) are small enough to inspect together.

`ready` records local evidence approval. It does not authenticate identities, prove acceptance criteria were individually evaluated, or perform a push, deployment, email, or submission. Those actions remain outside this CLI.

## Verification and operating boundaries

![Local verification results with 26 harness, 99 PStack offline, and 73 PStack Bun tests passing](docs/assets/Harness-Verification-Results.png)

The harness run used Node.js 20.18.1 at [commit 44a3209](https://github.com/ayaancodes/agent-engineering-harness/commit/44a3209966e81d69b17e492cf8ec32d552d9fb28). The separate PStack for Codex 0.4.0 verification used Node.js 24.24.0 and Bun 1.5.0 in an isolated copy. Counts describe test executions. The install smoke creates and removes a disposable Codex profile. See [the verification method](docs/VERIFICATION.md) for passing gates and limits.

| Mechanism | What the implementation does | What the operator still owns |
|---|---|---|
| Check approval | Requires `--execute` and the current fingerprint | Inspect the scripts and imported code before approval |
| Bounded runner | Launches Node without a shell or inherited environment; limits time and captured output | Filesystem/network isolation and any external effects of the code |
| Workspace fingerprint | Hashes all files in the capsule, including dotfiles and untracked files | Pin dependencies, runtime, and imports outside the workspace separately |
| Independent review | Requires a reviewer label different from the author and an exact run ID | Ensure a genuinely separate reviewer inspected the actual work |
| Local history | Uses an exclusive writer lock and atomic state replacement | Protect file access, retain backups, and inspect a leftover crash lock |
| Human decision | Requires exact run/review IDs and fingerprint | Inspect that evidence and authorize any actual external release |

The [full reference](docs/REFERENCE.md) documents file limits, timeouts, process cleanup, lock recovery, error exits, and the threat model. The tool assumes trusted collaborators. A process with write access can forge state; an approved JavaScript check has your local privileges. An empty environment does not prevent reading credentials from disk.

## Share a compact receipt

```sh
node bin/harness.mjs receipt /physical/path/to/task
```

`receipt` emits a version-1 `task_receipt` with the derived state/fingerprint, latest run and check outcomes, latest review verdict and severity counts, and latest decision verdict. Each evidence record has IDs and an `applicable` flag. A current failed run is applicable failure evidence; it is not success. A changed source, new run, or replacement review makes affected historical records inapplicable.

The default receipt omits task IDs, goal/acceptance text, profile boundaries, actor identities, review text, decision notes, workspace filenames, source, and raw check output. This is a fixed field allowlist, not a general secret scrubber: record/check IDs or timestamps may still be sensitive. Inspect the JSON before sharing it. The command reads local files without executing checks, acquiring a writer lock, modifying state, or sending a message. It is a snapshot rather than a live update or a signed attestation. See the [receipt contract](docs/REFERENCE.md#compact-receipt-contract).

## Adapt the workflow

Choose a [generic profile](examples/generic.profile.json) for a minimal policy or the [operator-led profile](examples/operator-led.profile.json) for a single implementation owner, a separate reviewer, and explicit approval. Create a new profile for your team without copying personal task state or global client settings.

For a new task, define a narrow goal, written acceptance, and one to eight local `.mjs` check scripts. The task capsule is intentionally bounded to a small source set. It is useful for reviewing a focused change or a reproducible fixture; it does not automatically ingest an existing monorepo or select meaningful checks on your behalf.

An example review checklist:

- [ ] Goal and acceptance criteria are written before implementation.
- [ ] Workspace contains only the intended source and check scripts.
- [ ] Operator inspected the exact code before approving execution.
- [ ] Passing results belong to the current fingerprint and latest run ID.
- [ ] A separate reviewer inspected correctness, requested scope, and security.
- [ ] Operator inspected the exact review ID before recording approve or hold.
- [ ] Any external release has its own explicit authorization.

## Compatibility

| Surface | Status |
|---|---|
| Node.js | Requires 20+; baseline checks exercised on Node 20.18.1 on macOS |
| npm | Used only to invoke repository scripts; no packages are downloaded |
| macOS | Local CLI and disposable fixture exercised; physical temp paths avoid symlink aliases |
| Linux | Uses Node/POSIX primitives; not independently validated in this documentation pass |
| Windows | CLI uses Node APIs; process cleanup only kills the direct child. POSIX shell walkthrough needs adaptation; not validated here |
| Agent clients | File-based adapters for Codex and Claude Code; no model/runtime integration is installed |
| Browser/dashboard | Not part of the committed core workflow described here |

The fresh-checkout verification for this documentation uses a new local clone of the candidate branch and runs the same repository commands. Remote repository availability, managed workspace policies, and other operating systems require their own checks.

## Engineering choices and further reading

Node ESM and built-in filesystem, process, crypto, and test APIs keep the baseline dependency-free. JSON makes the protocol easy to attach or inspect in different clients. A compact runtime contract rejects unknown fields and unsupported versions. One local history file is sufficient for bounded tasks; stronger identity, distributed locking, and durable signed attestations would require a different trust architecture.

The design uses written acceptance before implementation, small task-specific context, separate outcome and run evidence, and constrained interfaces. The [public reference map](docs/DESIGN-REFERENCES.md) ties each implemented pattern to published engineering guidance and states its limits. The [operating reference](docs/REFERENCE.md) describes the actual code, not an aspirational autonomous system.

This original implementation is [MIT licensed](LICENSE). The package is private to prevent accidental npm publication. Source review and a local `ready` decision remain separate from any release destination.
