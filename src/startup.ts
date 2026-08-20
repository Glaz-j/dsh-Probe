import { Command } from 'commander'
import type { Context } from '@deepseek-ai/cordis'
import { parseCmdline } from '@deepseek-ai/dsh-cmdline'
import type { ProbeSelection } from './types.js'

/** Parsed one-shot Probe invocation published before the runner row mounts. */
export interface ProbeStartup {
  readonly fixturePath: string
  readonly selection: ProbeSelection
}

declare module '@deepseek-ai/cordis' {
  interface Context {
    /** Parsed Probe arguments for this profile invocation. */
    probeStartup?: ProbeStartup
  }
}

/** Cordis plugin name. */
export const name = 'dsh-tool-probe-startup'
/** Launcher command-line handoff required by this provider. */
export const inject = ['cmdlineArgs']

/** Parse Probe's app-owned flags and publish them for the runner row. */
export function apply(ctx: Context): void {
  const program = new Command()
    .name('dsh-probe')
    .description('Run fixture-declared contract checks against tools in this DSH profile')
    .requiredOption('--fixture <path>', 'Probe fixture v1 JSON file')
    .option('--all', 'run every tool explicitly declared by the fixture')
    .argument('[tool]', 'one fixture-declared tool name')

  program.action((tool: string | undefined, options: { fixture: string; all?: boolean }) => {
    if (options.all === true && tool !== undefined) {
      program.error('error: choose either --all or one <tool>, not both')
    }
    if (options.all !== true && tool === undefined) {
      program.error('error: one <tool> or --all is required')
    }
    const selection: ProbeSelection = options.all === true
      ? { kind: 'all' }
      : { kind: 'tool', name: tool as string }
    ctx.provide('probeStartup', Object.freeze({ fixturePath: options.fixture, selection }))
  })
  parseCmdline(ctx, program)
}
