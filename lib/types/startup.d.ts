import type { Context } from '@deepseek-ai/cordis';
import type { ProbeSelection } from './types.js';
/** Parsed one-shot Probe invocation published before the runner row mounts. */
export interface ProbeStartup {
    readonly fixturePath: string;
    readonly selection: ProbeSelection;
}
declare module '@deepseek-ai/cordis' {
    interface Context {
        /** Parsed Probe arguments for this profile invocation. */
        probeStartup?: ProbeStartup;
    }
}
/** Cordis plugin name. */
export declare const name = "dsh-tool-probe-startup";
/** Launcher command-line handoff required by this provider. */
export declare const inject: string[];
/** Parse Probe's app-owned flags and publish them for the runner row. */
export declare function apply(ctx: Context): void;
//# sourceMappingURL=startup.d.ts.map