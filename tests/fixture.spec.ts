import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { ProbeFixtureError, parseProbeFixture, readProbeFixture } from '../src/fixture.ts'

const temporaryRoots: string[] = []

afterEach(async () => {
  await Promise.all(temporaryRoots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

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

  it('reads valid fixture files and contextualizes malformed or missing files', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-probe-fixture-'))
    temporaryRoots.push(root)
    const validPath = join(root, 'valid.json')
    const malformedPath = join(root, 'malformed.json')
    const missingPath = join(root, 'missing.json')
    await writeFile(validPath, JSON.stringify({
      version: 1,
      tools: { echo: { cases: [{ name: 'ok', kind: 'success', arguments: {} }] } },
    }))
    await writeFile(malformedPath, '{"version":1,')

    await expect(readProbeFixture(validPath)).resolves.toMatchObject({ version: 1, settleWithinMs: 10_000 })
    await expect(readProbeFixture(malformedPath)).rejects.toThrow(/malformed\.json.*not valid JSON/)
    await expect(readProbeFixture(missingPath)).rejects.toThrow(/cannot read fixture.*missing\.json/)
  })
})
