import type { JsonValue } from '@deepseek-ai/dsh-tools';
/** A fixture document understood by Probe V0. */
export interface ProbeFixture {
    /** Fixture format discriminator. */
    readonly version: 1;
    /** Default wall-clock bound for executions that do not override it. */
    readonly settleWithinMs: number;
    /** Explicit allowlist of tools Probe may execute. */
    readonly tools: Readonly<Record<string, ProbeToolFixture>>;
}
/** Contract checks declared for one registered tool. */
export interface ProbeToolFixture {
    /** Full-pipeline execution checks. */
    readonly cases: readonly ProbeCase[];
    /** Replay-safety checks for output and UI projections. */
    readonly presentation: readonly PresentationCase[];
    /** Pure scheduling-classifier checks. */
    readonly concurrency: readonly ConcurrencyCase[];
}
interface NamedCase {
    /** Human-readable case identity, unique within its list. */
    readonly name: string;
    /** Parsed JSON arguments passed to the tool registry. */
    readonly arguments: JsonValue;
}
interface SettledCase extends NamedCase {
    /** Optional per-case wall-clock execution bound. */
    readonly settleWithinMs?: number;
}
/** A successful execution whose declared output is validated by the registry. */
export interface SuccessCase extends SettledCase {
    readonly kind: 'success';
    /** Optional exact canonical value assertion. */
    readonly expectedValue?: JsonValue;
}
/** An argument set expected to fail input validation. */
export interface InvalidInputCase extends SettledCase {
    readonly kind: 'invalid-input';
    /** Normalized Harness error code; defaults to `INVALID_ARGS`. */
    readonly expectedCode: string;
    /** Optional required substring of the normalized message. */
    readonly messageIncludes?: string;
}
/** An execution expected to settle as a normalized error. */
export interface ErrorCase extends SettledCase {
    readonly kind: 'error';
    /** Optional normalized Harness error code. */
    readonly expectedCode?: string;
    /** Optional required substring of the normalized message. */
    readonly messageIncludes?: string;
}
/** An execution aborted by Probe after dispatch begins. */
export interface CancelCase extends NamedCase {
    readonly kind: 'cancel';
    /** Delay before Probe aborts the caller-owned signal. */
    readonly abortAfterMs: number;
    /** Maximum time allowed for cooperative quiescence. */
    readonly settleWithinMs: number;
    /** Expected normalized code; defaults to `ABORTED`. */
    readonly expectedCode: string;
    /** Optional required substring of the normalized message. */
    readonly messageIncludes?: string;
}
/** An execution expected to be stopped by the profile timeout policy. */
export interface TimeoutCase extends NamedCase {
    readonly kind: 'timeout';
    /** Maximum time allowed for the policy and tool to reach quiescence. */
    readonly settleWithinMs: number;
    /** Expected normalized code; defaults to `TOOL_TIMEOUT`. */
    readonly expectedCode: string;
    /** Optional required substring of the normalized message. */
    readonly messageIncludes?: string;
}
/** One full-pipeline contract case. */
export type ProbeCase = SuccessCase | InvalidInputCase | ErrorCase | CancelCase | TimeoutCase;
/** One execution used to exercise replay-safe render projections. */
export interface PresentationCase extends SettledCase {
}
/** Expected result of the tool's concurrency classifier. */
export interface ConcurrencyCase extends NamedCase {
    readonly expected: 'parallel' | 'exclusive';
}
/** Which fixture-declared tools one invocation selects. */
export type ProbeSelection = {
    readonly kind: 'all';
} | {
    readonly kind: 'tool';
    readonly name: string;
};
/** Machine-readable status of one check. */
export type ProbeStatus = 'PASS' | 'FAIL' | 'SKIP';
/** One independently reported Probe check. */
export interface ProbeCheck {
    readonly tool: string;
    readonly category: 'tool' | ProbeCase['kind'] | 'presentation' | 'concurrency';
    readonly caseName: string;
    readonly status: ProbeStatus;
    readonly detail: string;
    readonly durationMs: number;
}
/** Complete result of one fixture invocation. */
export interface ProbeReport {
    readonly checks: readonly ProbeCheck[];
    readonly summary: {
        readonly pass: number;
        readonly fail: number;
        readonly skip: number;
        readonly applicable: number;
    };
}
export {};
//# sourceMappingURL=types.d.ts.map