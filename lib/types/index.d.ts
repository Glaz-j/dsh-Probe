/** Fixture-driven DSH tool contract runner and Cordis one-shot app plugin. */
import type { Context } from '@deepseek-ai/cordis';
export { ProbeFixtureError, parseProbeFixture, readProbeFixture } from './fixture.js';
export { createProbeReport, renderProbeReport } from './report.js';
export { ProbeSelectionError, runProbe } from './run.js';
export type { ProbeToolRuntime } from './run.js';
export type { CancelCase, ConcurrencyCase, ErrorCase, InvalidInputCase, PresentationCase, ProbeCase, ProbeCheck, ProbeFixture, ProbeReport, ProbeSelection, ProbeStatus, ProbeToolFixture, SuccessCase, TimeoutCase, } from './types.js';
/** Cordis plugin name. */
export declare const name = "dsh-tool-probe";
/** Services required by the one-shot runner. */
export declare const inject: string[];
/** Wait for complete Loader composition, run Probe once, print, and request bounded app exit. */
export declare function apply(ctx: Context): void;
//# sourceMappingURL=index.d.ts.map