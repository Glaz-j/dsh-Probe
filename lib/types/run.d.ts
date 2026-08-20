import type { ToolRuntime } from '@deepseek-ai/dsh-tools';
import type { ProbeFixture, ProbeReport, ProbeSelection } from './types.js';
/** Tool registry methods used by Probe; narrow enough for isolated tests. */
export type ProbeToolRuntime = Pick<ToolRuntime, 'get' | 'execute' | 'executionMode'>;
/** Error raised when the CLI selection is outside the fixture allowlist. */
export declare class ProbeSelectionError extends Error {
    readonly name = "ProbeSelectionError";
}
/** Run every selected check sequentially through the actual ToolRuntime pipeline. */
export declare function runProbe(runtime: ProbeToolRuntime, fixture: ProbeFixture, selection: ProbeSelection): Promise<ProbeReport>;
//# sourceMappingURL=run.d.ts.map