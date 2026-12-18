# Run terminal

From the repository root with Node 20 or newer:

```sh
npm run preview
```

Open the printed URL (default `http://127.0.0.1:4317/`). To pick an available port use `npm run preview -- 0`. Stop the foreground server with Ctrl-C.

### Follow a handoff

Step through the synthetic replay, filter the activity tape, and select an entry to inspect its evidence. Route and tool illustrations in the demo come from a fixed example. The viewer never invokes a tool, launches an agent, transmits a handoff, or performs a release.

### Inspect an actual receipt

Use an existing capsule or create one with the [onboarding walkthrough](ONBOARDING.md). From the repository root, with `DIR` set to your capsule path:

```sh
node bin/harness.mjs receipt "$DIR" > /tmp/harness-receipt.json
```

Choose the local JSON using the import control. The viewer checks the version, field allowlist, sizes, applicability flags and consistency of the reported state. Files above 128 KiB are rejected. Import uses the [v1 receipt](REFERENCE.md#compact-receipt-contract), which includes only the *latest* run, review and decision. A rerun can make a previous review inapplicable even when the source fingerprint is identical. A draft can legitimately have an empty tape. Run timestamps belong to run records and do not time individual tools or checks.

The receipt describes the export instant. It carries no signature, live workspace access, complete event history, agent messages or tool-call traces. An operator can edit local records. Importing a receipt does not authenticate the actors or independently verify that a check ran. Generate and import a new receipt to see later work.

### Local access

The foreground preview serves a fixed list of HTML, CSS and JavaScript assets on numeric IPv4 loopback. It loads assets at startup. Restart it after editing the UI. No directory browsing, API, uploads, remote resources or account are required. The browser reads the selected receipt into memory. A receipt can still contain identifying check IDs and timestamps. Choose it locally and inspect before sharing.

### Design references

The radial map represents five workflow roles. The adjacent inspector distinguishes recorded outcomes from the selected record's diagnostic fields. The synthetic replay can illustrate written acceptance and a scoped handoff because its inputs are fictional. An imported receipt omits acceptance text and conversation content by design. See the [engineering references](DESIGN-REFERENCES.md) for the protocol behind those choices. The compact instrument layout takes visual inspiration from [Quant Strategies](https://github.com/Carm1ne6/quant-strategies). The UI, routing diagram and example data were created for this project.
