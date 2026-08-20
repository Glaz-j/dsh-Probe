import { describe, expect, it } from 'vitest'
import { ProbeFixtureError, parseProbeFixture } from '../src/fixture.ts'

describe('parseProbeFixture', () => {
  it('applies v1 defaults and preserves only explicitly declared tools', () => {
    const fixture = parseProbeFixture({
      version: 1,
      tools: {
        echo: {
          cases: [{ name: 'ok', kind: 'success', arguments: { text: 'hi' } }],
        },
      },
    })
    expect(fixture.settleWithinMs).toBe(10_000)
    expect(Object.keys(fixture.tools)).toEqual(['echo'])
    expect(fixture.tools.echo?.presentation).toEqual([])
    expect(Object.isFrozen(fixture.tools)).toBe(true)
  })

  it.each([
    [{ version: 1, extra: true, tools: { echo: { cases: [{ name: 'ok', kind: 'success', arguments: {} }] } } }],
    [{ version: 2, tools: { echo: { cases: [{ name: 'ok', kind: 'success', arguments: {} }] } } }],
    [{ version: 1, tools: {} }],
    [{ version: 1, tools: { echo: { cases: [{ name: 'x', kind: 'cancel', arguments: {}, abortAfterMs: 10, settleWithinMs: 10 }] } } }],
    [{ version: 1, tools: { echo: { cases: [
      { name: 'same', kind: 'success', arguments: {} },
      { name: 'same', kind: 'error', arguments: {} },
    ] } } }],
  ])('rejects invalid strict fixture data', (value) => {
    expect(() => parseProbeFixture(value)).toThrow(ProbeFixtureError)
  })
})
