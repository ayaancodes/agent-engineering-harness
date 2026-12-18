# Agent Engineering Harness

A small local CLI for taking a scoped engineering task through mechanical checks, independent review, and a human release decision. It works with Codex, Claude Code, other clients, or a human using files. The baseline needs Node.js 20+ and Git for source control, with no model service, network connection, credentials, or dependencies.

This is a usable coordination tool for trusted collaborators. Its `ready` state means the recorded local checks passed, an independent reviewer label attested to review of those results, and a human label approved the same fingerprint. It does not publish, deploy, send messages, install hooks, authenticate people, or enforce an operating-system sandbox.

## Try it in two minutes

From this repository:

```sh
node --version
npm run check
```

No `npm install` is needed. `npm test` exercises the contracts, state transitions, stale failures, timeout/output limits, symlink rejection, concurrency lock, and CLI exits. `npm run smoke` creates a new disposable task, runs the real CLI, supplies a **simulated** reviewer attestation, records a local decision, and proves that editing the source makes evidence stale. It removes only its own generated scratch directory. It does not claim an actual independent reviewer participated in that demonstration.

For an interactive walkthrough, run these commands from the repository root in a POSIX shell. They create a new directory under the system's physical temporary path. On macOS the physical path matters because `/tmp` and `/var` can be symlinks.

```sh
demo_parent="$(node -e 'const fs=require("fs"),os=require("os"),path=require("path"); console.log(fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()),"harness-walkthrough-")))')"
task_dir="$demo_parent/task"
node bin/harness.mjs init "$task_dir" --task examples/task.json --profile examples/generic.profile.json
cp examples/fixture/*.mjs "$task_dir/workspace/"
node bin/harness.mjs inspect "$task_dir"
node bin/harness.mjs handoff "$task_dir" > "$demo_parent/brief.json"
```

Read `task.json`, `profile.json`, and both workspace scripts before continuing. JavaScript checks are **trusted local code**, run with the current user's filesystem/network permissions. They can import other code, spawn processes, and make external changes. The CLI is not a sandbox or authority proof. An empty child environment avoids automatically inheriting shell credentials, but it does not prevent reading credentials from disk or contacting the network. Use a disposable OS/container environment for code you do not trust.

After inspecting the code, capture and approve that exact fingerprint:

```sh
fingerprint="$(node bin/harness.mjs status "$task_dir" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(JSON.parse(s).fingerprint))')"
node bin/harness.mjs check "$task_dir" --approve "$fingerprint" --execute
node bin/harness.mjs status "$task_dir"
```

Give a **different reviewer** the brief, workspace, relevant diff, and `.harness/state.json` check evidence. Ask it to inspect correctness, requested scope, and security. The reviewer returns this JSON, with the current fingerprint and exact run ID substituted, saved outside `workspace` as `$demo_parent/review.json`:

```json
{
  "version": 1,
  "fingerprint": "REPLACE_WITH_CURRENT_64_CHARACTER_SHA256",
  "runId": "REPLACE_WITH_RUN_ID_FROM_CHECK_RESULTS",
  "reviewer": "independent-reviewer",
  "verdict": "pass",
  "scope": ["correctness", "scope", "security"],
  "findings": []
}
```

The example is a contract, not a pre-approved review. Do not import it until review actually occurs. Findings use `{ "severity": "high", "text": "explanation" }`; severity is `info`, `low`, `medium`, `high`, or `critical`. A passing review cannot contain high or critical findings. A review must name the exact check run ID, so the same review cannot be replayed onto a new run with identical source. The reviewer label must differ from the task author. This catches accidental self-review labels; it cannot establish who actually reviewed the work.

After reading the review, the human operator performs:

```sh
node bin/harness.mjs review "$task_dir" --file "$demo_parent/review.json"
node bin/harness.mjs note "$task_dir" --operator human --message 'Reviewed acceptance and local evidence'
node bin/harness.mjs status "$task_dir"
# Copy the runId and reviewId you actually inspected from the output.
run_id='REPLACE_WITH_INSPECTED_RUN_ID'
review_id='REPLACE_WITH_INSPECTED_REVIEW_ID'
node bin/harness.mjs decide "$task_dir" --operator human --approve "$fingerprint" --run "$run_id" --review "$review_id" --verdict approve
```

Use `--verdict hold` to withhold release. The local `ready` result performs no external release. Edit a workspace file and run `status` again to see `stale`. Rerun checks and obtain a fresh independent review and decision after changes. Save generated review/brief files **outside** `workspace`, otherwise they intentionally change the code fingerprint.

## The data model

A task is a directory with two versioned inputs, a source workspace, and generated history:

```text
task/
  task.json                 goal, author, acceptance, check definitions
  profile.json              portable role and work boundaries
  workspace/                code and check scripts being reviewed
  .harness/
    state.json              runs, reviews, decisions, decision notes
    lock/                   exists only while a writer owns the task
```

The runtime contract is implemented in [`lib/contracts.mjs`](lib/contracts.mjs). Unknown/missing fields and unsupported input versions are rejected; there is no silent migration. IDs allow ASCII letters/digits/underscore/hyphen, at most 64 characters. Text fields have a 4,000-character cap. Task checks are explicit relative `.mjs` scripts; there are 1–8 checks, each with a 50–30,000 ms timeout. No free-form shell command is accepted. See [`examples/task.json`](examples/task.json) and the two profile JSON files for complete valid inputs.

A run records UUID, timestamp, input fingerprint, per-check exit code/signal/error, timeout and overflow flags, combined output, and overall success. A review records its run ID and fingerprint along with reviewer, scope, verdict, and findings. A human decision records its run ID, review ID, fingerprint, operator, and approve/hold verdict. Decision notes record operator, message, fingerprint, and timestamp. All records are local structured artifacts; no delivery receipt is fabricated.

Profile boundaries are plain language policy. The tool includes them in the handoff but does not mechanically enforce their meaning. The generic profile is suitable for a new user. The operator-led profile illustrates a single implementation owner, acceptance criteria, a separate reviewer, and explicit approval. Adapt a profile by writing a new version-1 JSON file rather than editing global client settings.

## State transitions and evidence validity

```mermaid
stateDiagram-v2
    [*] --> draft
    draft --> checked: approved checks pass
    draft --> checks_failed: checks fail
    checks_failed --> checked: new checks pass
    checked --> reviewed: independent label + passing review
    checked --> review_failed: failing review
    review_failed --> reviewed: repaired review for current run
    reviewed --> ready: human approves current fingerprint
    reviewed --> held: human holds
    ready --> stale: inputs change
    held --> stale: inputs change
    checked --> stale: inputs change
    stale --> checked: new approved checks pass
```

The SHA-256 fingerprint covers validated task/profile JSON plus the sorted relative names and byte hashes of every workspace file, including dotfiles and untracked files. Whitespace in task/profile JSON does not change the parsed input object; workspace bytes do. Version 1 uses deterministic traversal and JavaScript property order for these input objects, so key reordering may conservatively invalidate checks. Evidence files live outside `workspace` so writing a run does not invalidate itself. Node version, host environment, code imported from outside the workspace, and the harness implementation itself are not in the task fingerprint. Pin those separately in a controlled environment when reproducibility requires it.

Only the latest run, latest review, and latest decision participate. A new run invalidates the previous review and decision even when source bytes are unchanged. A new review invalidates the prior decision. Decision commands explicitly name the run and review IDs the human inspected, preventing a delayed approval from approving a replacement review. A fingerprint mismatch makes old results stale. Before executing a new attempt the tool persists an unsuccessful attempt, preventing a crash from leaving a prior successful run as the latest result. If the workspace changes while checks run, the attempted evidence remains unsuccessful and final results are discarded.

## Concurrency, filesystem and execution boundaries

Each task writer acquires an exclusive directory lock and replaces state through a temporary file and atomic rename. A second writer fails immediately instead of overwriting evidence. Reads observe complete state files, but brief/inspection reads are not a transaction across concurrent external source edits. Stop workspace edits while inspecting, checking, and reviewing. Files are hashed again after checks; this detects ordinary changes, not an adversarial change-and-restore race.

Task paths cannot have symlink ancestors; workspace symlinks and special files are rejected. Bounds are 256 files, 512 total directory entries, 1 MiB per file/JSON document, and 8 MiB workspace bytes. The small workspace scope is deliberate. It prevents accidentally ingesting a home directory, large repository, `node_modules`, or private session history. This is a task capsule, not a whole-monorepo scanner. Directory names are included through file paths; empty directories are not part of the fingerprint.

Checks use the current Node executable with `shell: false`, no stdin, an empty environment, an explicit working directory, a per-check timeout, and a 64 KiB combined output cap. POSIX process groups receive a kill on timeout, output overflow, and completion. Detached/reparented children can evade that cleanup; Windows cleanup kills only the direct process. Process/resource isolation requires an actual sandbox supplied by the operator. A task may take up to eight times its configured per-check timeout. Do not approve checks from untrusted sources on a sensitive host.

Locks serialize cooperating writers, not hostile processes. Anyone with write access to the task can forge/edit state, impersonate labels, or alter checks. A check has the same user privileges as this CLI and can write outside `workspace`. Hashes are freshness tools, not signatures or proof of authority. This program is designed for honest collaborators and operator-reviewed code. Do not treat its `ready` output as sufficient authorization for production actions.

## Agents and humans communicate through a portable exchange

1. A human defines the goal, acceptance, author, check list, and profile.
2. `handoff` emits a scoped JSON brief. The operator supplies it through stdin/files/attachments or an explicitly authorized native message in the chosen client.
3. A builder edits the isolated workspace. A dispatch acknowledgment means only that a task was dispatched; it does not mean code ran.
4. The operator inspects the scripts and fingerprint and explicitly executes checks. Their results, rather than a narrative pass, become run evidence.
5. A separate reviewer reads the current code, check evidence, and acceptance, then returns a review bound to the same fingerprint.
6. The human reads that review and records a local approve/hold decision. Publication, deployment, emailing, or submission requires a separate relevant authorization and tool.

The [Codex adapter](adapters/codex.md) and [Claude Code adapter](adapters/claude-code.md) describe the same protocol without assuming shared session storage or a specific model. No API, MCP server, hidden worker, queue poller, callback watcher, daemon, or scheduled sender runs here. Native client permission checks remain separate. A project coordinator may manually receive the handoff and state evidence, verify it, and update its own task board; the CLI does not synchronize boards.

## CLI reference

All commands emit JSON except help. Errors go to stderr and exit 1. Failed checks also exit 1; status itself exits 0 even when its reported task state is failing, so automation must inspect `state`.

| Command | Purpose |
|---|---|
| `init DIR --task FILE --profile FILE` | Validate inputs and create a **new** task directory; refuses existing paths |
| `inspect DIR` | Return fingerprint, file digest manifest, task, profile; does not execute code |
| `handoff DIR` | Return the scoped brief and current evidence references; does not send it |
| `status DIR` | Derive state from current inputs and latest evidence |
| `check DIR --approve SHA --execute` | Explicitly approve current inputs and execute the bounded JavaScript scripts |
| `review DIR --file FILE` | Import an independent reviewer attestation for the current passing run |
| `decide DIR --operator ID --approve SHA --run UUID --review UUID --verdict approve\|hold` | Record a human decision after passing review |
| `note DIR --operator ID --message TEXT` | Append a dated fingerprint-bound decision note |

## Failure recovery and limitations

- A timeout or output overflow records a failed check. Repair the source/check and rerun with a fresh inspection and explicit approval. Do not raise limits to conceal an unexplained failure.
- If the process crashes, a task lock may remain. Inspect running processes and history first. Only after the operator establishes no writer is alive should they remove the empty `.harness/lock` directory. The CLI never steals a lock based on elapsed time.
- A missing/invalid state file fails closed. Back up the task, inspect the records, and restore a known local backup or create a fresh task. Do not forge a passing record.
- State grows to a 1 MiB cap. At that point preserve it and start a new task capsule. Atomic rename avoids torn JSON but does not promise crash durability against power loss or a distributed filesystem.
- Raw check output can contain secrets emitted by trusted code. Keep task capsules private and inspect before sharing. There is no comprehensive content redaction or secret scanner.
- No native hooks, client model routing, reviewer authentication, OS sandbox, automatic retries, unattended guarantee, or external release integration is installed.

## Design tradeoffs and stack

Node ESM and its built-in filesystem, crypto, process, and test libraries keep this dependency-free and inspectable. JSON is the interchange format because both humans and agents can produce it, and common clients can attach it without a custom transport. A compact runtime validator gives precise version and field rejection without introducing a schema package; validation behavior is covered by tests.

The task capsule deliberately limits code size and command syntax. Arbitrary shell commands would broaden accidental execution risk and weaken portability. Explicit Node scripts still provide enough room for meaningful local assertions, while preserving the operator's ability to read exactly what runs. For a larger project, create a reviewed task-specific verification script and copy only the required source, or extend the contract in a future version with a separately reviewed runner.

One task history with atomic replacement is simpler than a database for small local workflows. Its exclusive lock makes concurrent writes visible as errors. Signed attestations, authenticated actors, database transactions, immutable event storage, distributed locks, and host policy enforcement are future extensions, not implied capabilities.

This is an original, [MIT-licensed](LICENSE) implementation. The npm package is marked private to prevent accidental registry publication. See [design references](docs/DESIGN-REFERENCES.md) for how published engineering practices map to the CLI.
