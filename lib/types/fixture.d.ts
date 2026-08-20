import type { ProbeFixture } from './types.js';
/** Error raised when a fixture is not strict Probe fixture v1 data. */
export declare class ProbeFixtureError extends Error {
    readonly name = "ProbeFixtureError";
}
/** Read and strictly validate a Probe fixture JSON file. */
export declare function readProbeFixture(path: string): Promise<ProbeFixture>;
/** Strictly validate an already parsed Probe fixture v1 value. */
export declare function parseProbeFixture(value: unknown): ProbeFixture;
//# sourceMappingURL=fixture.d.ts.map