import type { ProbeCheck, ProbeReport } from './types.js';
/** Build immutable totals from individual checks. */
export declare function createProbeReport(checks: readonly ProbeCheck[]): ProbeReport;
/** Render a stable human-readable report for stdout. */
export declare function renderProbeReport(report: ProbeReport): string;
//# sourceMappingURL=report.d.ts.map