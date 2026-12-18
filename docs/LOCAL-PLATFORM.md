# Local workspace

This extension keeps projects, tasks, threads and typed records in one operator's local directory. Its membership lists describe project scope. They do not authenticate multiple people. Every task descendant belongs to the same project and task, and scoped CLI reads require an explicit project and task selection.

Start with a new directory under a real (non-symlink) parent. The CLI obtains the same writer lock as the server, so close the server before using the CLI on its store.

```sh
printf '%s\n' '{"type":"project.create","id":"sample","title":"Sample workspace","members":[],"visibility":"private"}' |
  node bin/platform.mjs command /private/tmp/example-workspace
node bin/platform-server.mjs /private/tmp/example-workspace 4320
```

Open the printed workspace URL. Create a task, select it, add a thread record and inspect the board. The original evidence viewer is at the server's root URL. The server runs in the foreground and binds numeric IPv4 loopback. It exposes only bundled interface assets and the workspace API. Browser mutations require same-origin JSON requests. Filesystem access remains the authority boundary.

## Portable checkpoints

Export from the workspace interface or select tasks explicitly through the CLI.

```sh
node bin/platform.mjs export /private/tmp/example-workspace sample task-one > /private/tmp/checkpoint.json
node bin/platform.mjs restore /private/tmp/restored-workspace < /private/tmp/checkpoint.json
node bin/platform.mjs read /private/tmp/restored-workspace sample task-one
```

Restore requires an empty store and validates schema and ancestry before writing. Review all text before transfer. Provider authentication, external account permissions and scheduler activation remain separate setup steps. IDs and membership labels are user-supplied local data.

## Budgets and routines

The shared default cap is CAD 600 per America/Toronto calendar month, across all project reservations. Reported actual costs replace reserved amounts in the original reservation month. A 70 percent alert begins at CAD 420. A new reservation fails if it would exceed the cap. Project buckets can impose a smaller additional cap.

Supply converted integer CAD cents for non-CAD costs and an `fx` object containing `sourceCurrency`, `rate`, `date` and `provenance`. The operator is responsible for the supplied conversion. The ledger does not fetch rates or discover provider usage. A repeated reservation ID accepts the same payload and rejects conflicting reuse. Actual overruns are recorded faithfully and can block later reservations.

A routine records an explicit due instant and an IANA time zone. Planning reads the supplied time and returns due work and blockers. Acknowledgement deduplicates that occurrence. The operator or existing scheduler supplies the next occurrence. No timer or agent dispatch runs in this preview.

## UI intake

Copy [the sample route map](../config/ui-intake.example.json) to a local configuration and replace the fictional project keys. The guide is a repository intake convention. Runtime clients need their own supported hook integration.

Use Impeccable's Operate guidance for task interfaces. Humanizer applies to editing drafts. Taste can supply optional art direction and Open Design can support optional prototyping. Imported pages remain untrusted reference material. Import never grants permission to execute a command or download dependencies.

The following source revisions identify the design references and optional skill packages.

| Reference | Revision | License |
|---|---|---|
| [Impeccable](https://github.com/pbakaus/impeccable) | e27f603ee6259fd7a7bc1429b9006a1bb3f16bca | Apache-2.0 |
| [Humanizer](https://github.com/blader/humanizer) | a7d8ee075f06e624024beac0d4485b179a5e16ab | MIT |
| [Taste](https://github.com/Leonxlnx/taste-skill) | bada7b70eb0c0f0d59ebfeac5c3022d54646b0eb | MIT |
| [Open Design](https://github.com/nexu-io/open-design) | cf58d3857424853f2307c92566c48cdd314c2c12 | Apache-2.0 |
| [Paperclip](https://github.com/paperclipai/paperclip) | 98bcb9714e09d3ff5c7e2e5390099e4f14a29799 | MIT |

For Codex, inspect the pinned skill sources before installation, then use the installed skill-installer helper. Substitute its path for `INSTALLER`.

```sh
python3 "$INSTALLER" --repo pbakaus/impeccable --ref e27f603ee6259fd7a7bc1429b9006a1bb3f16bca --path .agents/skills/impeccable
python3 "$INSTALLER" --repo blader/humanizer --ref a7d8ee075f06e624024beac0d4485b179a5e16ab --path skills/humanizer
```

Those commands install skills only when explicitly run. The platform does not launch third-party scripts.

The `handoff` CLI command accepts the same project/task selection as `read` and prints Markdown, with record bodies indented as quoted source material. A third selector argument lists attachment record IDs, separated by commas. Attachments are bounded text records explicitly selected for export. Binary files and credentials require separate handling outside this transport.

Project buckets support one immutable explicit period per project, while the shared workspace cap uses calendar months. Routines use individually dated occurrences. It provides ledger and planning primitives. Project bucket renewal, recurrence expansion, actual agent dispatch, automatic provider cost collection and scheduling adapters remain integration work. The UI exposes task creation and inspection; budget and routine setup use versioned CLI commands. Table and board records carry primitive typed values and explicit same-task relations, alongside optional prose.

Private membership is inherited by resolving a descendant to its task. Membership lists constrain ancestry and selection within the model. The local HTTP server grants its operator access to the opened store, including its project index. A second operating-system user or network user needs separate authentication and isolation before this can be used as a shared service.

## Mobile access

The responsive interface can be inspected at phone widths on the local computer. Its server binds loopback and has no remote login. A phone needs a separately reviewed authenticated access mechanism, such as a supported remote workspace client. Do not bind this private service to a public interface or create an unauthenticated tunnel. Pairing and account permission setup require the operator's review.

The repository [workspace skill](../.agents/skills/local-workspace/SKILL.md) describes Design-first intake, selected context and routine summaries. It is a local operating guide. Schedule activation and delivery through an existing coordinator remain adapter responsibilities.

## Worker projections and task intake

The CLI `worker-read STORE agentId projectId taskIds` and `worker-export` require a trusted operator-selected worker binding. The worker must be a member of the project and every selected task. Unknown identities and out-of-scope tasks fail closed. A public HTTP request cannot supply a worker identity to gain access. The loopback operator API operates on the opened store.

Use `route.configure` with `projectId` and `profile` to assign an execution owner. `node bin/platform.mjs route STORE projectId` resolves Design first, then that owner. Newly created tasks save this route. The default owner is generic. Route resolution records the intended handoff; the operator performs delivery.

A partial workspace export disables new dispatch reservations after restore because it omits other projects' spending. This preserves the export's privacy boundary without presenting incomplete costs as a fresh budget. Restore the full authoritative workspace through an operator-managed backup before continuing paid work.

## Fixture and commands

Generate a synthetic checkpoint with `node examples/platform-demo.mjs > /private/tmp/platform-demo.json`, restore it into a fresh store, and start the server. This fixture contains fictional project content only.

Commands accept versioned JSON state and strict typed inputs. For example, configure an owner with `{"type":"route.configure","projectId":"sample","profile":"studio-owner"}`. Define a portable skill reference with `{"type":"skill.define","id":"design-guide","projectId":"sample","title":"Design guide","reference":"docs/LOCAL-PLATFORM.md"}`. Skill references are inert text. A project membership list carries its team definition and task lists narrow membership for private work.

Table and board records use a `values` object with string, finite number or boolean values and a `relations` array of record IDs in the same task. Markdown records use a `body` string. The UI provides one typed field per new record; the CLI accepts the bounded supported set.

The development preview uses only synthetic content. The store's schema is version 1; earlier development snapshots from this branch may fail validation as contracts settle. Existing core harness task capsules remain a separate format.

## Interrupted writer recovery

A live server holds the store's `.writer` directory until shutdown. Close that server with Ctrl-C before running a CLI command on the same store. A crash can leave the empty directory behind.

If startup reports an existing writer lock, inspect local processes with `ps -ax -o pid=,command=` and identify every `platform-server.mjs` or `platform.mjs` process using this store. Stop those processes and wait for them to exit. Confirm the same process listing contains no writer for that store. During recovery, keep other terminals and clients from starting a writer.

Only after that check, run `rmdir /absolute/store/path/.writer`. This removes the empty lock directory while preserving `platform.json`. Start one server and inspect its loaded state. If the lock contains unexpected files or another process still owns the store, leave it in place and investigate. The tool never guesses that an existing lock is safe to delete.
