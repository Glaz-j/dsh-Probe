import { afterEach, describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { internals, provideCmdline } from '@deepseek-ai/dsh-cmdline'
import { apply } from '../src/startup.ts'

afterEach(() => {
  internals.stdout = process.stdout
  internals.stderr = process.stderr
})

describe('probe startup parser', () => {
  it('publishes single-tool and all-fixture selections', () => {
    const ctx = new Context()
    provideCmdline(ctx, { args: ['--fixture', 'probe.json', 'echo'], exit: () => {} })
    apply(ctx)
    expect(ctx.get('probeStartup')).toEqual({
      fixturePath: 'probe.json',
      selection: { kind: 'tool', name: 'echo' },
    })

    const allCtx = new Context()
    provideCmdline(allCtx, { args: ['--fixture', 'probe.json', '--all'], exit: () => {} })
    apply(allCtx)
    expect(allCtx.get('probeStartup')).toEqual({
      fixturePath: 'probe.json',
      selection: { kind: 'all' },
    })
  })

  it('routes an invalid mixed selection through appExit without publishing startup', () => {
    const ctx = new Context()
    const exits: number[] = []
    let stderr = ''
    internals.stderr = { write: chunk => { stderr += chunk; return true } }
    provideCmdline(ctx, { args: ['--fixture', 'probe.json', '--all', 'echo'], exit: code => void exits.push(code) })
    apply(ctx)
    expect(ctx.get('probeStartup')).toBeUndefined()
    expect(exits).toEqual([1])
    expect(stderr).toContain('choose either --all or one <tool>')
  })
})
