import { spawn } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')

interface PackFile {
  readonly path: string
}

interface PackResult {
  readonly name: string
  readonly version: string
  readonly files: readonly PackFile[]
}

async function npmPackDryRun(): Promise<PackResult> {
  return await new Promise((resolvePack, reject) => {
    const [command, args] = process.platform === 'win32'
      ? [process.env.ComSpec ?? 'cmd.exe', ['/d', '/s', '/v:off', '/c', 'npm pack --dry-run --json --ignore-scripts']]
      : ['npm', ['pack', '--dry-run', '--json', '--ignore-scripts']]
    const child = spawn(command, args, {
      cwd: repositoryRoot,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let stdout = ''
    let stderr = ''
    child.stdout.setEncoding('utf8').on('data', chunk => { stdout += chunk })
    child.stderr.setEncoding('utf8').on('data', chunk => { stderr += chunk })
    child.once('error', reject)
    child.once('exit', code => {
      if (code !== 0) {
        reject(new Error(`npm pack --dry-run exited ${String(code)}: ${stderr}`))
        return
      }
      try {
        const results = JSON.parse(stdout) as PackResult[]
        const result = results[0]
        if (result === undefined) throw new Error('npm returned an empty pack result')
        resolvePack(result)
      } catch (error: unknown) {
        reject(new Error(`cannot parse npm pack JSON: ${error instanceof Error ? error.message : String(error)}`))
      }
    })
  })
}

describe('published package surface', () => {
  it('loads both built exports and declares registry-only release metadata', async () => {
    const publicEntry = await import('dsh-tool-probe')
    const startupEntry = await import('dsh-tool-probe/startup')
    const manifest = JSON.parse(await readFile(resolve(repositoryRoot, 'package.json'), 'utf8')) as {
      name: string
      version: string
      bin: Record<string, string>
      publishConfig: { access: string; registry: string }
    }
    const lockfile = await readFile(resolve(repositoryRoot, 'pnpm-lock.yaml'), 'utf8')
    const workspaceConfig = await readFile(resolve(repositoryRoot, 'pnpm-workspace.yaml'), 'utf8')
    const changelog = await readFile(resolve(repositoryRoot, 'CHANGELOG.md'), 'utf8')
    const overrideVersions = [...workspaceConfig.matchAll(/^\s+'@deepseek-ai\/dsh-[^']+':\s+(\S+)$/gmu)]
      .map(match => match[1])
    const escapedVersion = manifest.version.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')

    expect(publicEntry).toMatchObject({ name: 'dsh-tool-probe' })
    expect(typeof publicEntry.runProbe).toBe('function')
    expect(startupEntry).toMatchObject({ name: 'dsh-tool-probe-startup' })
    expect(manifest).toMatchObject({
      name: 'dsh-tool-probe',
      version: '0.1.0',
      bin: { 'dsh-probe': 'bin/dsh-probe.js' },
      publishConfig: { access: 'public', registry: 'https://registry.npmjs.org/' },
    })
    expect(lockfile).not.toMatch(/(?:specifier|version):\s*(?:link|file):/u)
    expect(lockfile).not.toMatch(/@deepseek-ai\/dsh-[^\s'()]+@0\.1\.0-rc\.(?!7\b)\d+/u)
    expect(workspaceConfig).not.toMatch(/(?:link|file):/u)
    expect(overrideVersions.length).toBeGreaterThan(0)
    expect(overrideVersions.every(version => version === '0.1.0-rc.7')).toBe(true)
    expect(changelog).toMatch(new RegExp(`^## \\[${escapedVersion}\\] - \\d{4}-\\d{2}-\\d{2}$`, 'mu'))
  })

  it('packs the executable wrapper, built entries, fixture, and release documentation only', async () => {
    const result = await npmPackDryRun()
    const paths = result.files.map(file => file.path)
    const wrapper = await readFile(resolve(repositoryRoot, 'bin/dsh-probe.js'), 'utf8')

    expect(result).toMatchObject({ name: 'dsh-tool-probe', version: '0.1.0' })
    expect(paths).toEqual(expect.arrayContaining([
      'CHANGELOG.md',
      'README.md',
      'bin/dsh-probe.js',
      'cordis.patch.yml',
      'examples/probe.fixture.json',
      'lib/types/index.js',
      'lib/types/index.d.ts',
      'package.json',
    ]))
    expect(paths.some(path => path.startsWith('tests/') || path === 'pnpm-lock.yaml')).toBe(false)
    expect(wrapper.startsWith('#!/usr/bin/env node\n')).toBe(true)
  })
})
