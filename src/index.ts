/** Fixture-driven DSH tool contract runner and Cordis one-shot app plugin. */

import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/cordis-plugin-loader'
import type { AppExit } from '@deepseek-ai/dsh-cmdline'
import type {} from '@deepseek-ai/dsh-tools'
import { readProbeFixture } from './fixture.js'
import { renderProbeReport } from './report.js'
import { runProbe } from './run.js'
import type {} from './startup.js'

export { ProbeFixtureError, parseProbeFixture, readProbeFixture } from './fixture.js'
export { createProbeReport, renderProbeReport } from './report.js'
export { ProbeSelectionError, runProbe } from './run.js'
export type { ProbeToolRuntime } from './run.js'
export type {
  CancelCase,
  ConcurrencyCase,
  ErrorCase,
  InvalidInputCase,
  PresentationCase,
  ProbeCase,
  ProbeCheck,
  ProbeFixture,
  ProbeReport,
  ProbeSelection,
  ProbeStatus,
  ProbeToolFixture,
  SuccessCase,
  TimeoutCase,
} from './types.js'

/** Cordis plugin name. */
export const name = 'dsh-tool-probe'
/** Services required by the one-shot runner. */
export const inject = ['probeStartup', 'tools']

/** Wait for complete Loader composition, run Probe once, print, and request bounded app exit. */
export function apply(ctx: Context): void {
  const exit = ctx.get('appExit')
  if (exit === undefined) throw new Error('dsh-tool-probe: the launcher must provide ctx.appExit before the tree mounts')
  void runApplication(ctx).catch((error: unknown) => {
    process.stderr.write(`dsh-probe: FAIL - ${errorMessage(error)}\n`)
    requestExit(exit, 1)
  })
}

async function runApplication(ctx: Context): Promise<void> {
  await ctx.get('loader')?.await()
  const startup = ctx.get('probeStartup')
  const tools = ctx.get('tools')
  const exit = ctx.get('appExit')
  if (startup === undefined || tools === undefined || exit === undefined) {
    throw new Error('required probeStartup, tools, or appExit service is unavailable')
  }
  const fixture = await readProbeFixture(startup.fixturePath)
  const report = await runProbe(tools, fixture, startup.selection)
  process.stdout.write(renderProbeReport(report))
  const code = report.summary.fail === 0 ? 0 : 1
  // appExit owns graceful disposal. On rc.7 a very fast one-shot can finish
  // while the launcher is still opening its config watchers; closing such a
  // watcher can leave the launcher's top-level boot await pending even though
  // the event loop is otherwise empty, and Node would replace our result with
  // its unsettled-TLA exit code 13. At beforeExit there is no live work left;
  // force only the already-decided code so this CLI remains deterministic.
  requestExit(exit, code)
}

function requestExit(exit: AppExit, code: number): void {
  const force = (): never => process.exit(code)
  process.once('beforeExit', force)
  // Keep the host's graceful path authoritative, but do not let a leaked HMR
  // watcher or other ref'ed handle keep this one-shot developer command alive.
  // The timer is unref'ed: an already-quiescent process takes beforeExit now;
  // a process with residual handles is hard-stopped after the same five-second
  // grace used by the rc.7 launcher.
  setTimeout(force, 5_000).unref()
  exit(code)
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
