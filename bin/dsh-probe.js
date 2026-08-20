#!/usr/bin/env node

import { spawn } from 'node:child_process'

const argv = process.argv.slice(2)
const profileIndex = argv.indexOf('--profile')
if (profileIndex < 0 || profileIndex + 1 >= argv.length) {
  process.stderr.write('Usage: dsh-probe --profile <probe-profile> --fixture <fixture.json> <tool>\n')
  process.stderr.write('       dsh-probe --profile <probe-profile> --fixture <fixture.json> --all\n')
  process.exitCode = 1
} else {
  const profile = argv[profileIndex + 1]
  const inner = argv.filter((_, index) => index !== profileIndex && index !== profileIndex + 1)
  const dshArgs = ['--profile', profile, ...inner]
  try {
    const child = process.platform === 'win32'
      ? spawnWindowsDsh(dshArgs)
      : spawn('dsh', dshArgs, { stdio: 'inherit' })
    child.on('error', (error) => {
      process.stderr.write(`dsh-probe: could not launch dsh: ${error.message}\n`)
      process.exitCode = 1
    })
    child.on('exit', (code, signal) => {
      if (signal !== null) {
        process.kill(process.pid, signal)
        return
      }
      process.exitCode = code ?? 1
    })
  } catch (error) {
    process.stderr.write(`dsh-probe: could not launch dsh: ${error instanceof Error ? error.message : String(error)}\n`)
    process.exitCode = 1
  }
}

function spawnWindowsDsh(args) {
  const values = ['dsh.cmd', ...args]
  const unsafe = values.find(value => /["&|<>^%\r\n]/u.test(value))
  if (unsafe !== undefined) {
    throw new Error(`Windows wrapper argument contains an unsupported cmd.exe metacharacter: ${JSON.stringify(unsafe)}`)
  }
  const commandLine = values.map(value => `"${value}"`).join(' ')
  return spawn(
    process.env.ComSpec ?? 'cmd.exe',
    ['/d', '/s', '/v:off', '/c', `"${commandLine}"`],
    { stdio: 'inherit', windowsVerbatimArguments: true },
  )
}
