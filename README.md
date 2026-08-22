# dsh-tool-probe

`dsh-tool-probe` runs explicit, fixture-driven checks against tools already composed in a DeepSeek Harness profile. It calls `ctx.tools.execute()` rather than invoking a tool body directly, so input validation, policy wrappers, output validation and rendering, error normalization, cancellation, and timeout policy behavior remain in the tested path.

Probe is a one-shot developer utility. It never asks an LLM for calls and `--all` means every tool named in the fixture, not every tool registered in the profile. This allowlist rule avoids accidentally running write, messaging, payment, or deletion tools.

## Install and run

Install the published bundle into a dedicated profile that also composes the target tool bundle and the normal DSH tools/timeout-policy services:

```text
dsh plugin --profile probe add dsh-tool-probe
dsh plugin --profile probe add ./path/to/the-tool-plugin
```

To test an unpublished development snapshot instead, replace `dsh-tool-probe`
with the checkout path, such as `./path/to/dsh-tool-probe`.

Run one fixture-declared tool or the fixture's complete allowlist:

```text
dsh --profile probe --fixture ./probe.fixture.json search_user
dsh --profile probe --fixture ./probe.fixture.json --all
```

The package also installs a convenience wrapper. It only moves `--profile` into the launcher position; the same installed profile and bundle are required:

```text
dsh-probe --profile probe --fixture ./probe.fixture.json search_user
```

The packaged `examples/probe.fixture.json` targets DSH's built-in `read` tool
and can be run from a project directory containing `package.json` as an
installation smoke test:

```text
dsh --profile probe --fixture ./node_modules/dsh-tool-probe/examples/probe.fixture.json read
```

A failed applicable check or invalid fixture exits with code 1. Skipped checks do not fail the process. `--help` and command-line errors are handled by the DSH launcher's bounded `appExit` path.

After printing a report, Probe asks the launcher for graceful disposal. Because
DSH rc.7 can leave a fast one-shot boot await or watcher pending, Probe also
enforces the launcher's five-second shutdown ceiling and preserves the report's
exit code instead of allowing Node's unsettled-top-level-await code 13 to leak.

## Fixture v1

The parser rejects unknown fields, non-JSON values, duplicate case names within a check list, invalid timing bounds, and empty tool declarations. `settleWithinMs` defaults to 10000 and can be overridden on ordinary and presentation cases. Cancellation and timeout cases must provide their own bound.

```json
{
  "version": 1,
  "settleWithinMs": 5000,
  "tools": {
    "search_user": {
      "cases": [
        {
          "name": "valid Alice",
          "kind": "success",
          "arguments": { "name": "Alice" },
          "expectedValue": { "users": [] }
        },
        {
          "name": "missing name",
          "kind": "invalid-input",
          "arguments": {},
          "expectedCode": "INVALID_ARGS"
        },
        {
          "name": "backend failure",
          "kind": "error",
          "arguments": { "name": "trigger-error" },
          "expectedCode": "SEARCH_FAILED",
          "messageIncludes": "backend"
        },
        {
          "name": "cooperative cancellation",
          "kind": "cancel",
          "arguments": { "name": "slow" },
          "abortAfterMs": 10,
          "settleWithinMs": 500,
          "expectedCode": "ABORTED"
        },
        {
          "name": "declared timeout",
          "kind": "timeout",
          "arguments": { "name": "timeout" },
          "settleWithinMs": 1500,
          "expectedCode": "TOOL_TIMEOUT"
        }
      ],
      "presentation": [
        {
          "name": "Alice presentation",
          "arguments": { "name": "Alice" }
        }
      ],
      "concurrency": [
        {
          "name": "read is parallel-safe",
          "arguments": { "name": "Alice" },
          "expected": "parallel"
        }
      ]
    }
  }
}
```

A `success` check proves that the complete registry pipeline accepted the value under the tool's declared output schema and renderer. `invalid-input`, `error`, `cancel`, and `timeout` assert normalized failures by code and optionally by message substring. A timeout check is skipped when the tool declares no `timeoutMs`; a declared timeout still fails if the active profile does not mount the timeout policy or the tool does not cooperate with its signal.

The presentation check executes its arguments once, then repeats `output.render`, `output.presentationMeta`, `presentCall`, and `presentResult` where applicable with frozen inputs. It detects throws, mutation attempts, lossy output, and differing repeated results. It cannot prove that a presenter performs no I/O or reads no ambient state. Missing optional UI presenters are legal; the mandatory output renderer is still checked after a successful execution.

The concurrency check calls `ctx.tools.executionMode()` and compares its fail-closed classification. It does not launch siblings and cannot prove absence of shared-state races or parent-session mutation.

## Cancellation containment limit

DSH cancellation and `timeoutMs` are cooperative. The tool registry waits for a started body to reach quiescence and cannot kill same-process code. Probe places a wall-clock bound around each fixture execution so it can report a non-settling tool, but the abandoned body still exists in that Probe process and can delay shutdown or continue side effects. Certifying hostile or intentionally non-cooperative implementations requires running each case in an OS child process or container and hard-killing that isolated process after the bound. V0 does not provide per-case process isolation; use a dedicated one-shot profile and do not treat its cancellation result as containment proof.

## Bundle entries

`dsh-tool-probe/startup` owns the profile's app arguments through `cmdlineArgs` and publishes `probeStartup`. The main `dsh-tool-probe` row waits for the real Loader tree to settle before resolving tools, emits the report to stdout, and requests exit through `appExit`. The bundle does not alter DSH's top-level CLI grammar.

## Development

Development and CI use the published DeepSeek Harness `0.1.0-rc.7` package set,
so no sibling Harness checkout is required. Install the locked dependency graph
and run the complete release gate:

```text
pnpm install --frozen-lockfile
pnpm verify
```

`pnpm pack` runs the build through `prepack`. Generated files under `lib/` are
kept in version control so a checkout and the published package expose the same
entry points. `prepublishOnly` runs the same `verify` gate before an npm publish.
See [TESTING.md](./TESTING.md) for the behavior matrix and individual test
commands, and [CHANGELOG.md](./CHANGELOG.md) for release notes.
