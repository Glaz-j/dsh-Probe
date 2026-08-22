import { describe, expect, it } from 'vitest'
import type {
  ToolDefinition,
  ToolExecutionInput,
  ToolExecutionResult,
  ToolExecutionMode,
} from '@deepseek-ai/dsh-tools'
import { HarnessError } from '@deepseek-ai/dsh-llm'
import { parseProbeFixture } from '../src/fixture.ts'
import { renderProbeReport } from '../src/report.ts'
import { ProbeSelectionError, runProbe, type ProbeToolRuntime } from '../src/run.ts'

class FixtureFailure extends HarnessError {}

const definition: ToolDefinition = {
  name: 'probe_fixture',
  description: 'fixture tool',
  parameters: { type: 'object', properties: {} },
  timeoutMs: 5,
  output: {
    schema: { type: 'object', additionalProperties: true },
    render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }],
    presentationMeta: (_args, value) => ({ value }),
  },
  async execute() { return {} },
  isConcurrencySafe: args => (args as { safe?: boolean }).safe === true,
  presentCall: args => ({ card: 'generic', title: `call:${JSON.stringify(args)}` }),
  presentResult: (_args, result) => ({ card: 'generic', title: 'result', content: result.content }),
}

class FakeRuntime implements ProbeToolRuntime {
  get(name: string): ToolDefinition | undefined {
    return name === definition.name ? definition : undefined
  }

  executionMode(input: ToolExecutionInput): ToolExecutionMode {
    return definition.isConcurrencySafe?.(input.arguments) === true ? { kind: 'parallel' } : { kind: 'exclusive' }
  }

  async execute(input: ToolExecutionInput): Promise<ToolExecutionResult> {
    const mode = (input.arguments as { mode?: string }).mode
    if (mode === 'invalid') return failure(new FixtureFailure('bad arguments', 'INVALID_ARGS'))
    if (mode === 'error') return failure(new FixtureFailure('backend unavailable', 'BACKEND'))
    if (mode === 'cancel') {
      if (!input.signal.aborted) await new Promise<void>(resolve => input.signal.addEventListener('abort', () => resolve(), { once: true }))
      return failure(new FixtureFailure('tool call aborted', 'ABORTED'))
    }
    if (mode === 'timeout') return failure(new FixtureFailure('tool call timed out', 'TOOL_TIMEOUT'))
    const value = { echoed: mode ?? 'ok' }
    return {
      isError: false,
      value,
      content: definition.output.render(input.arguments, value),
      meta: definition.output.presentationMeta?.(input.arguments, value),
    }
  }
}

function failure(error: HarnessError): Extract<ToolExecutionResult, { isError: true }> {
  return {
    isError: true,
    error: { message: error.message, info: { name: error.name, code: error.code } },
    content: [{ type: 'text', text: `Error: ${error.message}` }],
  }
}

const fixture = parseProbeFixture({
  version: 1,
  settleWithinMs: 100,
  tools: {
    probe_fixture: {
      cases: [
        { name: 'success', kind: 'success', arguments: { mode: 'ok' }, expectedValue: { echoed: 'ok' } },
        { name: 'input', kind: 'invalid-input', arguments: { mode: 'invalid' } },
        { name: 'error', kind: 'error', arguments: { mode: 'error' }, expectedCode: 'BACKEND', messageIncludes: 'backend' },
        { name: 'cancel', kind: 'cancel', arguments: { mode: 'cancel' }, abortAfterMs: 1, settleWithinMs: 50 },
        { name: 'timeout', kind: 'timeout', arguments: { mode: 'timeout' }, settleWithinMs: 50 },
      ],
      presentation: [{ name: 'stable', arguments: { mode: 'presentation' } }],
      concurrency: [
        { name: 'safe', arguments: { safe: true }, expected: 'parallel' },
        { name: 'unsafe', arguments: { safe: false }, expected: 'exclusive' },
      ],
    },
  },
})

describe('runProbe', () => {
  it('reports all V0 contract categories without enumerating the registry', async () => {
    const report = await runProbe(new FakeRuntime(), fixture, { kind: 'all' })
    expect(report.summary).toEqual({ pass: 8, fail: 0, skip: 0, applicable: 8 })
    expect(report.checks.map(check => check.category)).toEqual([
      'success', 'invalid-input', 'error', 'cancel', 'timeout', 'presentation', 'concurrency', 'concurrency',
    ])
    expect(renderProbeReport(report)).toContain('Summary: 8/8 applicable checks PASS; 0 FAIL; 0 SKIP')
  })

  it('refuses a target outside the fixture before consulting the registry', async () => {
    let reads = 0
    const runtime = new FakeRuntime()
    const guarded: ProbeToolRuntime = {
      ...runtime,
      get(name) { reads += 1; return runtime.get(name) },
      execute: input => runtime.execute(input),
      executionMode: input => runtime.executionMode(input),
    }
    await expect(runProbe(guarded, fixture, { kind: 'tool', name: 'undeclared' }))
      .rejects.toThrow(ProbeSelectionError)
    expect(reads).toBe(0)
  })

  it('fails declared checks when the profile does not expose the tool', async () => {
    const runtime = new FakeRuntime()
    const hidden: ProbeToolRuntime = {
      get: () => undefined,
      execute: input => runtime.execute(input),
      executionMode: input => runtime.executionMode(input),
    }
    const report = await runProbe(hidden, fixture, { kind: 'all' })
    expect(report.summary).toEqual({ pass: 0, fail: 8, skip: 0, applicable: 8 })
    expect(report.checks.every(check => check.detail.includes('not visible'))).toBe(true)
  })

  it('aborts the caller signal when a wall-clock execution bound expires', async () => {
    let observedAbort = false
    const boundedFixture = parseProbeFixture({
      version: 1,
      tools: {
        probe_fixture: {
          cases: [{ name: 'bounded', kind: 'success', arguments: {}, settleWithinMs: 5 }],
        },
      },
    })
    const runtime: ProbeToolRuntime = {
      get: () => definition,
      executionMode: () => ({ kind: 'exclusive' }),
      execute: input => new Promise(resolve => {
        input.signal.addEventListener('abort', () => {
          observedAbort = true
          resolve(failure(new FixtureFailure('aborted after bound', 'ABORTED')))
        }, { once: true })
      }),
    }

    const report = await runProbe(runtime, boundedFixture, { kind: 'all' })
    expect(report.summary.fail).toBe(1)
    expect(report.checks[0]?.detail).toContain('did not reach quiescence')
    expect(observedAbort).toBe(true)
  })

  it('freezes canonical values before exercising presentation projectors', async () => {
    const mutatingDefinition: ToolDefinition = {
      ...definition,
      output: {
        ...definition.output,
        render: (_args, value) => {
          ;(value as { echoed: string }).echoed = 'mutated'
          return []
        },
      },
    }
    const presentationFixture = parseProbeFixture({
      version: 1,
      tools: {
        probe_fixture: {
          presentation: [{ name: 'immutable', arguments: {} }],
        },
      },
    })
    const runtime: ProbeToolRuntime = {
      get: () => mutatingDefinition,
      executionMode: () => ({ kind: 'exclusive' }),
      async execute() {
        return { isError: false, value: { echoed: 'original' }, content: [] }
      },
    }

    const report = await runProbe(runtime, presentationFixture, { kind: 'all' })
    expect(report.summary.fail).toBe(1)
    expect(report.checks[0]?.detail).toMatch(/read only|extensible|frozen/i)
  })

  it('skips timeout checks without metadata and rejects a bound that cannot observe the declared timeout', async () => {
    const timeoutFixture = parseProbeFixture({
      version: 1,
      tools: {
        probe_fixture: {
          cases: [{ name: 'timeout metadata', kind: 'timeout', arguments: {}, settleWithinMs: 5 }],
        },
      },
    })
    let executions = 0
    const runtime = (tool: ToolDefinition): ProbeToolRuntime => ({
      get: () => tool,
      executionMode: () => ({ kind: 'exclusive' }),
      async execute() { executions += 1; return failure(new FixtureFailure('timed out', 'TOOL_TIMEOUT')) },
    })

    const skipped = await runProbe(runtime({ ...definition, timeoutMs: undefined }), timeoutFixture, { kind: 'all' })
    const invalidBound = await runProbe(runtime({ ...definition, timeoutMs: 5 }), timeoutFixture, { kind: 'all' })

    expect(skipped.summary).toEqual({ pass: 0, fail: 0, skip: 1, applicable: 0 })
    expect(invalidBound.checks[0]).toMatchObject({ status: 'FAIL' })
    expect(invalidBound.checks[0]?.detail).toContain('must exceed declared timeoutMs')
    expect(executions).toBe(0)
  })

  it('detects a presentation projector that returns different values for identical inputs', async () => {
    let sequence = 0
    const nondeterministicDefinition: ToolDefinition = {
      ...definition,
      output: {
        ...definition.output,
        render: () => [{ type: 'text', text: String(++sequence) }],
        presentationMeta: undefined,
      },
      presentCall: undefined,
      presentResult: undefined,
    }
    const presentationFixture = parseProbeFixture({
      version: 1,
      tools: { probe_fixture: { presentation: [{ name: 'deterministic', arguments: {} }] } },
    })
    const runtime: ProbeToolRuntime = {
      get: () => nondeterministicDefinition,
      executionMode: () => ({ kind: 'exclusive' }),
      async execute() { return { isError: false, value: {}, content: [] } },
    }

    const report = await runProbe(runtime, presentationFixture, { kind: 'all' })
    expect(report.checks[0]).toMatchObject({ status: 'FAIL' })
    expect(report.checks[0]?.detail).toContain('different values for identical frozen inputs')
  })
})
