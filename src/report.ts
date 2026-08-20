import type { ProbeCheck, ProbeReport, ProbeStatus } from './types.js'

/** Build immutable totals from individual checks. */
export function createProbeReport(checks: readonly ProbeCheck[]): ProbeReport {
  const count = (status: ProbeStatus): number => checks.filter(check => check.status === status).length
  const pass = count('PASS')
  const fail = count('FAIL')
  const skip = count('SKIP')
  return Object.freeze({
    checks: Object.freeze([...checks]),
    summary: Object.freeze({ pass, fail, skip, applicable: pass + fail }),
  })
}

/** Render a stable human-readable report for stdout. */
export function renderProbeReport(report: ProbeReport): string {
  const groups = new Map<string, ProbeCheck[]>()
  for (const check of report.checks) {
    const group = groups.get(check.tool)
    if (group === undefined) groups.set(check.tool, [check])
    else group.push(check)
  }
  const lines: string[] = ['DSH Tool Probe']
  for (const [tool, checks] of groups) {
    lines.push('', `Tool: ${tool}`)
    for (const check of checks) {
      const duration = check.durationMs === 0 ? '' : ` (${check.durationMs} ms)`
      lines.push(`  ${check.status.padEnd(4)} ${check.category}/${check.caseName}${duration} - ${check.detail}`)
    }
  }
  const { pass, fail, skip, applicable } = report.summary
  lines.push('', `Summary: ${pass}/${applicable} applicable checks PASS; ${fail} FAIL; ${skip} SKIP`)
  return `${lines.join('\n')}\n`
}
