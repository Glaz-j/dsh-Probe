import { spawn } from 'node:child_process'
import { chmod, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'

const bin = fileURLToPath(new URL('../bin/dsh-probe.js', import.meta.url))
const temporaryRoots: string[] = []

interface RunResult {
  readonly code: number | null
  readonly stdout: string
  readonly stderr: string
}

async function run(args: readonly string[], path = process.env.PATH ?? ''): Promise<RunResult> {
  return await new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [bin, ...args], {
      env: { ...process.env, PATH: path },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let stdout = ''
    let stderr = ''
    child.stdout.setEncoding('utf8').on('data', chunk => { stdout += chunk })
    child.stderr.setEncoding('utf8').on('data', chunk => { stderr += chunk })
    child.once('error', reject)
    child.once('exit', code => { resolve({ code, stdout, stderr }) })
  })
}

afterEach(async () => {
  await Promise.all(temporaryRoots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

describe('dsh-probe wrapper', () => {
  it('moves the profile into launcher position and preserves a spaced fixture argument', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-probe-bin-'))
    temporaryRoots.push(root)
    const launcher = join(root, process.platform === 'win32' ? 'dsh.cmd' : 'dsh')
    if (process.platform === 'win32') {
      await writeFile(launcher, [
        '@echo off',
        ':next',
        'if "%~1"=="" goto done',
        'echo [%~1]',
        'shift',
        'goto next',
        ':done',
        '',
      ].join('\r\n'))
    } else {
      await writeFile(launcher, '#!/bin/sh\nfor argument do\n  printf \'[%s]\\n\' "$argument"\ndone\n')
      await chmod(launcher, 0o755)
    }
    const fixture = join(root, 'fixture with spaces.json')

    const result = await run(
      ['--fixture', fixture, 'read', '--profile', 'probe-profile'],
      `${root}${delimiter}${process.env.PATH ?? ''}`,
    )

    expect(result.code).toBe(0)
    expect(result.stderr).toBe('')
    expect(result.stdout.trim().split(/\r?\n/u)).toEqual([
      '[--profile]',
      '[probe-profile]',
      '[--fixture]',
      `[${fixture}]`,
      '[read]',
    ])
  })

  it('fails with usage before launching when --profile is absent', async () => {
    const result = await run(['--fixture', 'probe.json', 'read'])
    expect(result.code).toBe(1)
    expect(result.stderr).toContain('Usage: dsh-probe --profile')
  })

  it('propagates the launcher exit code', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-probe-bin-'))
    temporaryRoots.push(root)
    const launcher = join(root, process.platform === 'win32' ? 'dsh.cmd' : 'dsh')
    if (process.platform === 'win32') {
      await writeFile(launcher, '@exit /b 7\r\n')
    } else {
      await writeFile(launcher, '#!/bin/sh\nexit 7\n')
      await chmod(launcher, 0o755)
    }

    const result = await run(
      ['--profile', 'probe-profile', '--fixture', 'probe.json', 'read'],
      `${root}${delimiter}${process.env.PATH ?? ''}`,
    )
    expect(result.code).toBe(7)
  })
})
