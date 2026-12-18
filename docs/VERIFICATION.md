# Verification method

The harness and PStack were measured separately. PStack is an optional workflow tool and is not required by this repository.

| Check | Result | Environment |
|---|---|---|
| `npm run check` for the harness | 26 tests passed and the CLI smoke passed | Node.js 20.18.1, harness commit [44a3209](https://github.com/ayaancodes/agent-engineering-harness/commit/44a3209966e81d69b17e492cf8ec32d552d9fb28) |
| PStack offline suite | 99 tests passed | PStack for Codex 0.4.0, Node.js 24.24.0 |
| PStack Bun suite | 73 tests passed | PStack for Codex 0.4.0, Bun 1.5.0 |
| PStack typecheck and compatibility check | Both passed | Isolated copy with test dependencies |
| PStack install smoke | Passed | Disposable Codex CLI profile |

## What the checks exercise

The harness smoke advances a synthetic task through initial scope, a real local check, a simulated reviewer record and a local decision. It then edits the workspace and verifies that the older evidence is stale. The regression suite also covers same-source reruns and replacement reviews, cases that require an exact run ID or review ID in addition to a SHA-256 fingerprint. An independent check recomputed each file digest and the task fingerprint through the public CLI, then confirmed that editing a fixture made its prior check inapplicable.

PStack runs its offline tests, Bun tests, type checks, compatibility validation, and install smoke. The last check validates the plugin in a disposable Codex profile and removes that installation. It does not validate live connector permission, which model was served, or whether a production session is carrying sticky Poteto hook state. The installed Bun 1.1.42 could not read the package lockfile. A compatible runtime and test dependencies were installed only in the verification workspace.

## Reproduce

Inspect the repository and check scripts before execution. Run `npm run check` from the harness checkout. To repeat the optional PStack checks, use a disposable copy of that plugin with the compatible runtimes and dev dependencies, then run its `npm run verify:release` script. Keep the separate results and toolchain versions with the revision tested.
