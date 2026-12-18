# Run your first task capsule

[Project overview](../README.md) · [CLI and recovery reference](REFERENCE.md)

This walkthrough uses the supplied greeting fixture in a new disposable task directory. It works from a fresh checkout with Node.js 20+, npm, and a POSIX shell. It does not install dependencies or modify client settings.

## 1. Check the checkout

If you have not cloned the repository, start with the README's fresh-checkout commands. Checks execute trusted local JavaScript with your user permissions. Inspect the scripts before execution; the runner is not an OS sandbox. Use an actual disposable container or VM for unfamiliar code. From the inspected repository root, run:

```sh
node --version
npm run check
```

The test suite checks the protocol's failure paths as well as success. The smoke workflow uses simulated reviewer/operator records solely to demonstrate the state machine. For your own work, review the real source and obtain independent review before recording approval.

## 2. Create a new capsule

Use Node to create a unique parent under the physical system temporary path. The task directory itself must not exist before `init` runs.

```sh
demo_parent="$(node -e 'const fs=require("fs"),os=require("os"),path=require("path"); console.log(fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()),"harness-onboarding-")))')"
task_dir="$demo_parent/task"
node bin/harness.mjs init "$task_dir" --task examples/task.json --profile examples/generic.profile.json
cp examples/fixture/*.mjs "$task_dir/workspace/"
node bin/harness.mjs status "$task_dir"
```

Expected state: `draft`. The physical temporary path avoids macOS aliases such as `/tmp` and `/var`, because the harness rejects symlink ancestors. The fixture and its evidence are disposable; the CLI does not automatically delete an operator-created capsule.

The generic profile describes a minimal local workflow. To try the stricter sample policy later, initialize a different capsule using [`examples/operator-led.profile.json`](../examples/operator-led.profile.json). Profiles provide plain-language context, not technical enforcement of every listed boundary.

## 3. Inspect the inputs and share a scoped brief

```sh
cat "$task_dir/task.json"
cat "$task_dir/profile.json"
cat "$task_dir/workspace/greet.mjs"
cat "$task_dir/workspace/verify.mjs"
node bin/harness.mjs inspect "$task_dir"
node bin/harness.mjs handoff "$task_dir" > "$demo_parent/brief.json"
cat "$demo_parent/brief.json"
```

The fixture asserts one deterministic result: `greet('Ada')` returns `Hello, Ada!`. A new task should replace this goal, acceptance, and verification with its own narrowly scoped work. The operator shares the brief and selected files through the client's approved file or message workflow. `handoff` itself only prints JSON and grants no authority to another actor.

Keep the brief, review files, and any other generated evidence outside `workspace`. Every workspace file contributes to the source fingerprint; adding a report there changes what is being checked.

## 4. Execute the check you inspected

Checks are trusted JavaScript executed as your user. The supplied fixture is small enough to read in full. For unfamiliar code, use an actual disposable container or VM; the CLI's timeout and output limits are not filesystem or network isolation.

After inspection, capture the current fingerprint and explicitly approve execution:

```sh
fingerprint="$(node bin/harness.mjs status "$task_dir" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(JSON.parse(s).fingerprint))')"
node bin/harness.mjs check "$task_dir" --approve "$fingerprint" --execute
node bin/harness.mjs status "$task_dir"
```

Expected result: a passing check with exit code `0` and state `checked`. The check returns a unique run ID. Keep it with the source fingerprint. State is derived from the recorded run, not from a message saying the task is done.

A failed command exits nonzero and leaves failing evidence. Inspect the result before repair. `status` reports the state in JSON but exits zero when that state can be read, even if the state is `checks_failed`; scripts must inspect the returned `state` value.

## 5. Obtain a real independent review

Give a different reviewer the current brief, workspace, acceptance criteria, relevant diff, and check evidence from `.harness/state.json`. Ask for correctness, requested-scope, and security review. Do not include unrelated conversation history or credentials.

The reviewer should return this version-1 shape, with the **actual** fingerprint and run ID from the evidence:

```json
{
  "version": 1,
  "fingerprint": "REPLACE_WITH_CURRENT_64_CHARACTER_SHA256",
  "runId": "REPLACE_WITH_REVIEWED_RUN_UUID",
  "reviewer": "independent-reviewer",
  "verdict": "pass",
  "scope": ["correctness", "scope", "security"],
  "findings": []
}
```

This is a format example, not a passing review. The reviewer chooses `pass` or `fail` after inspection. A finding contains `severity` and `text`; severities are `info`, `low`, `medium`, `high`, and `critical`. A `pass` cannot contain high or critical findings. The reviewer label must differ from the author, but the CLI does not authenticate that label or establish independence.

Save the actual returned JSON as `$demo_parent/review.json`. Read it, then import it:

```sh
node bin/harness.mjs review "$task_dir" --file "$demo_parent/review.json"
node bin/harness.mjs status "$task_dir"
```

A passing imported review moves the state to `reviewed` and returns a new review ID. A failing review gives `review_failed`; repair the work and repeat checks/review. Even if source bytes remain unchanged, a new run requires review of that exact new run ID.

## 6. Record the human decision

Read the actual review and current status. Copy the run/review IDs you inspected into these variables; the placeholders below deliberately cannot approve anything.

```sh
run_id='REPLACE_WITH_INSPECTED_RUN_UUID'
review_id='REPLACE_WITH_INSPECTED_REVIEW_UUID'
node bin/harness.mjs note "$task_dir" --operator human --message 'Inspected acceptance, current check evidence, and independent review'
node bin/harness.mjs decide "$task_dir" --operator human --approve "$fingerprint" --run "$run_id" --review "$review_id" --verdict approve
```

Use `--verdict hold` to record a hold instead. Expected state after valid approval: `ready`; after hold: `held`. Both are local records. No code is published and no deployment, message, or submission occurs.

If the source, run, or review changed since inspection, the command rejects the old references. Inspect the new evidence rather than substituting new IDs into an old approval automatically.

### Share the local evidence summary

```sh
node bin/harness.mjs receipt "$task_dir" > "$demo_parent/receipt.json"
cat "$demo_parent/receipt.json"
```

The receipt contains the derived state/fingerprint, latest check outcomes, review verdict/severity counts, decision verdict, and exact evidence IDs. Each record's `applicable` flag tells you whether it still participates in the current evidence chain; it does not mean a failed check passed. The command only reads local data and prints JSON. Redirection above writes a new summary file outside `workspace`.

Task text, actor identities, review free text, decision notes, raw logs, source, and workspace filenames are omitted. Inspect remaining identifiers and dates before sharing through your client's approved workflow. This does not automatically send anything. After a source edit or new run/review, generate and inspect another receipt; an old summary cannot observe later changes.

## 7. Observe stale evidence

The following appends an inert newline to the disposable greeting fixture:

```sh
node -e 'require("fs").appendFileSync(require("path").join(process.argv[1],"workspace","greet.mjs"),"\n")' "$task_dir"
node bin/harness.mjs status "$task_dir"
```

Expected state: `stale`. The old evidence remains in history, but it no longer applies to the current source fingerprint. Inspect the edit, obtain a new fingerprint, run checks, and obtain fresh review and approval before using the capsule's readiness again.

## After the example

For a real task, create a fresh directory with its own task/profile and meaningful check scripts. Keep the source set bounded, keep exported reports outside the workspace, and protect the local evidence as private work material. See the [reference](REFERENCE.md) before recovering a crash lock or expanding the runner.

There is no additional installer to maintain. Dependency installation, model login, global instruction changes, message delivery, and production release all remain explicit concerns of the chosen client and operating environment.
