# Testing dsh-tool-probe

Probe's test set is organized around behavior that can break users or make a release unsafe. It intentionally avoids one-test-per-schema-field repetition.

## Commands

```text
pnpm test:unit
pnpm test:package
pnpm verify
```

- `test:unit` exercises fixture parsing, the contract runner, startup argument ownership, and the CLI wrapper.
- `test:package` builds the package, imports both public export paths, checks release metadata and the registry-only lockfile, and inspects npm's actual dry-run packlist.
- `verify` starts from a clean TypeScript build and runs every test, typecheck, Publint, and a final package dry run. `prepublishOnly` invokes this same gate.

## Coverage matrix

| Contract boundary | Evidence |
| --- | --- |
| Fixture v1 allowlist and defaults | Strict parser accepts only explicitly declared tools and freezes the fixture structure. |
| Fixture file failures | Valid disk input loads; missing and malformed JSON errors retain the failing path and cause. |
| Registry execution | Success, normalized input/backend errors, cancellation, timeout, presentation, and concurrency all use the runtime interface. |
| Safety bounds | A non-settling execution is reported and aborted; timeout checks skip without metadata and reject an unobservable bound. |
| Presentation replay safety | Frozen input mutation and non-deterministic projections fail the check. |
| CLI ownership | Startup accepts one tool or `--all`, rejects mixed selection, and the wrapper preserves arguments and child exit codes. |
| Published surface | Built root/startup exports load, metadata is public-registry safe, and the npm packlist contains the required runtime files without tests or lockfiles. |

## Deliberate limits

These tests do not claim that same-process cancellation can contain a hostile tool, or that a presenter's ambient I/O is deterministic. Those limits are documented in the README and require process/container isolation or external integration tests.
