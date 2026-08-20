import { isDeepStrictEqual } from 'node:util';
import { CallId } from '@deepseek-ai/dsh-llm';
import { createProbeReport } from './report.js';
/** Error raised when the CLI selection is outside the fixture allowlist. */
export class ProbeSelectionError extends Error {
    name = 'ProbeSelectionError';
}
/** Run every selected check sequentially through the actual ToolRuntime pipeline. */
export async function runProbe(runtime, fixture, selection) {
    const toolNames = selectedTools(fixture, selection);
    const checks = [];
    let sequence = 0;
    const nextCallId = () => CallId(`probe-${++sequence}`);
    for (const toolName of toolNames) {
        const declared = fixture.tools[toolName];
        if (declared === undefined)
            throw new ProbeSelectionError(`tool ${JSON.stringify(toolName)} is not declared by the fixture`);
        const definition = runtime.get(toolName);
        if (definition === undefined) {
            checks.push(...missingToolChecks(toolName, declared));
            continue;
        }
        for (const probeCase of declared.cases) {
            checks.push(await runExecutionCase(runtime, definition, toolName, probeCase, fixture.settleWithinMs, nextCallId()));
        }
        for (const presentation of declared.presentation) {
            checks.push(await runPresentationCase(runtime, definition, toolName, presentation, fixture.settleWithinMs, nextCallId()));
        }
        for (const concurrency of declared.concurrency) {
            checks.push(runConcurrencyCase(runtime, toolName, concurrency, nextCallId()));
        }
    }
    return createProbeReport(checks);
}
function selectedTools(fixture, selection) {
    if (selection.kind === 'all')
        return Object.keys(fixture.tools);
    if (!Object.hasOwn(fixture.tools, selection.name)) {
        throw new ProbeSelectionError(`tool ${JSON.stringify(selection.name)} is not declared by the fixture; Probe never expands a selection to unlisted profile tools`);
    }
    return [selection.name];
}
function missingToolChecks(tool, fixture) {
    const names = [
        ...fixture.cases.map(item => ({ category: item.kind, caseName: item.name })),
        ...fixture.presentation.map(item => ({ category: 'presentation', caseName: item.name })),
        ...fixture.concurrency.map(item => ({ category: 'concurrency', caseName: item.name })),
    ];
    if (names.length === 0)
        names.push({ category: 'tool', caseName: 'registered' });
    return names.map(({ category, caseName }) => ({
        tool,
        category,
        caseName,
        status: 'FAIL',
        detail: 'tool is not visible in the global profile scope',
        durationMs: 0,
    }));
}
async function runExecutionCase(runtime, definition, tool, probeCase, defaultBoundMs, callId) {
    if (probeCase.kind === 'timeout' && definition.timeoutMs === undefined) {
        return check(tool, probeCase.kind, probeCase.name, 'SKIP', 'tool declares no timeoutMs metadata', 0);
    }
    if (probeCase.kind === 'timeout' && definition.timeoutMs !== undefined
        && probeCase.settleWithinMs <= definition.timeoutMs) {
        return check(tool, probeCase.kind, probeCase.name, 'FAIL', `settleWithinMs ${probeCase.settleWithinMs} must exceed declared timeoutMs ${definition.timeoutMs}`, 0);
    }
    const controller = new AbortController();
    const boundMs = probeCase.settleWithinMs ?? defaultBoundMs;
    let abortTimer;
    if (probeCase.kind === 'cancel') {
        abortTimer = setTimeout(() => { controller.abort(new Error('Probe cancellation check')); }, probeCase.abortAfterMs);
    }
    try {
        const outcome = await executeWithin(runtime, {
            callId,
            name: tool,
            arguments: probeCase.arguments,
            signal: controller.signal,
        }, boundMs);
        if (!outcome.settled) {
            controller.abort(new Error(`Probe wall-clock bound exceeded after ${boundMs} ms`));
            return check(tool, probeCase.kind, probeCase.name, 'FAIL', `execution did not reach quiescence within ${boundMs} ms`, outcome.elapsedMs);
        }
        if (outcome.value.kind === 'throw') {
            return check(tool, probeCase.kind, probeCase.name, 'FAIL', `ToolRuntime.execute unexpectedly threw: ${errorMessage(outcome.value.error)}`, outcome.elapsedMs);
        }
        return evaluateExecution(tool, probeCase, outcome.value.result, outcome.elapsedMs);
    }
    finally {
        if (abortTimer !== undefined)
            clearTimeout(abortTimer);
    }
}
function evaluateExecution(tool, probeCase, result, elapsedMs) {
    if (probeCase.kind === 'success') {
        if (result.isError) {
            return check(tool, probeCase.kind, probeCase.name, 'FAIL', `expected success, got ${describeFailure(result)}`, elapsedMs);
        }
        if (probeCase.expectedValue !== undefined && !isDeepStrictEqual(result.value, probeCase.expectedValue)) {
            return check(tool, probeCase.kind, probeCase.name, 'FAIL', `canonical value differs: expected ${json(probeCase.expectedValue)}, got ${json(result.value)}`, elapsedMs);
        }
        return check(tool, probeCase.kind, probeCase.name, 'PASS', 'execution, output schema, and output render passed', elapsedMs);
    }
    if (!result.isError) {
        return check(tool, probeCase.kind, probeCase.name, 'FAIL', `expected a normalized error, got value ${json(result.value)}`, elapsedMs);
    }
    const mismatch = expectedFailureMismatch(result, probeCase.expectedCode, probeCase.messageIncludes);
    return mismatch === undefined
        ? check(tool, probeCase.kind, probeCase.name, 'PASS', `normalized error matched (${describeFailure(result)})`, elapsedMs)
        : check(tool, probeCase.kind, probeCase.name, 'FAIL', mismatch, elapsedMs);
}
async function runPresentationCase(runtime, definition, tool, fixture, defaultBoundMs, callId) {
    const controller = new AbortController();
    const outcome = await executeWithin(runtime, {
        callId,
        name: tool,
        arguments: fixture.arguments,
        signal: controller.signal,
    }, fixture.settleWithinMs ?? defaultBoundMs);
    if (!outcome.settled) {
        controller.abort(new Error('Probe presentation wall-clock bound exceeded'));
        return check(tool, 'presentation', fixture.name, 'FAIL', 'presentation fixture execution did not reach quiescence', outcome.elapsedMs);
    }
    if (outcome.value.kind === 'throw') {
        return check(tool, 'presentation', fixture.name, 'FAIL', `ToolRuntime.execute unexpectedly threw: ${errorMessage(outcome.value.error)}`, outcome.elapsedMs);
    }
    try {
        const details = [];
        const args = deepFreeze(structuredClone(fixture.arguments));
        const result = outcome.value.result;
        if (!result.isError) {
            const value = deepFreeze(structuredClone(result.value));
            assertDeterministic('output.render', () => definition.output.render(args, value));
            details.push('output.render');
            if (definition.output.presentationMeta !== undefined) {
                assertDeterministic('output.presentationMeta', () => definition.output.presentationMeta?.(args, value));
                details.push('output.presentationMeta');
            }
        }
        if (definition.presentCall !== undefined) {
            assertDeterministic('presentCall', () => definition.presentCall?.(args));
            details.push('presentCall');
        }
        if (definition.presentResult !== undefined) {
            const presenterResult = deepFreeze(structuredClone({
                content: result.content,
                isError: result.isError,
                ...(result.meta === undefined ? {} : { meta: result.meta }),
            }));
            assertDeterministic('presentResult', () => definition.presentResult?.(args, presenterResult));
            details.push('presentResult');
        }
        if (details.length === 0) {
            return check(tool, 'presentation', fixture.name, 'SKIP', 'execution failed and the tool declares no UI presenters', outcome.elapsedMs);
        }
        return check(tool, 'presentation', fixture.name, 'PASS', `${details.join(', ')} returned lossless, deterministic data without mutating frozen inputs`, outcome.elapsedMs);
    }
    catch (error) {
        return check(tool, 'presentation', fixture.name, 'FAIL', errorMessage(error), outcome.elapsedMs);
    }
}
function runConcurrencyCase(runtime, tool, fixture, callId) {
    const started = performance.now();
    let mode;
    try {
        mode = runtime.executionMode({
            callId,
            name: tool,
            arguments: fixture.arguments,
            signal: new AbortController().signal,
        });
    }
    catch (error) {
        return check(tool, 'concurrency', fixture.name, 'FAIL', `executionMode threw: ${errorMessage(error)}`, elapsed(started));
    }
    return mode.kind === fixture.expected
        ? check(tool, 'concurrency', fixture.name, 'PASS', `classifier returned ${mode.kind}`, elapsed(started))
        : check(tool, 'concurrency', fixture.name, 'FAIL', `expected ${fixture.expected}, got ${mode.kind}`, elapsed(started));
}
async function executeWithin(runtime, input, boundMs) {
    const started = performance.now();
    const execution = Promise.resolve()
        .then(() => runtime.execute(input))
        .then((result) => ({ kind: 'result', result }), (error) => ({ kind: 'throw', error }));
    let timer;
    const timeout = new Promise(resolveTimeout => {
        timer = setTimeout(() => resolveTimeout({ settled: false, elapsedMs: elapsed(started) }), boundMs);
    });
    const settled = execution.then(value => ({
        settled: true,
        value,
        elapsedMs: elapsed(started),
    }));
    const outcome = await Promise.race([settled, timeout]);
    if (timer !== undefined)
        clearTimeout(timer);
    return outcome;
}
function expectedFailureMismatch(result, expectedCode, messageIncludes) {
    const code = failureCode(result);
    if (expectedCode !== undefined && code !== expectedCode) {
        return `expected error code ${JSON.stringify(expectedCode)}, got ${JSON.stringify(code)} (${result.error.message})`;
    }
    if (messageIncludes !== undefined && !result.error.message.includes(messageIncludes)) {
        return `expected error message to include ${JSON.stringify(messageIncludes)}, got ${JSON.stringify(result.error.message)}`;
    }
    return undefined;
}
function failureCode(result) {
    const info = result.error.info;
    if (typeof info !== 'object' || info === null || Array.isArray(info))
        return undefined;
    const code = info.code;
    return typeof code === 'string' ? code : undefined;
}
function describeFailure(result) {
    const code = failureCode(result);
    return `${code === undefined ? 'unstructured error' : code}: ${result.error.message}`;
}
function assertDeterministic(label, project) {
    const first = project();
    const second = project();
    assertLosslessJsonOrUndefined(first, label);
    assertLosslessJsonOrUndefined(second, label);
    if (!isDeepStrictEqual(first, second))
        throw new Error(`${label} returned different values for identical frozen inputs`);
}
function assertLosslessJsonOrUndefined(value, label) {
    if (value === undefined)
        return;
    try {
        const encoded = JSON.stringify(value);
        if (encoded === undefined)
            throw new Error('not JSON');
        const decoded = JSON.parse(encoded);
        if (!isDeepStrictEqual(decoded, value))
            throw new Error('lossy JSON');
    }
    catch (error) {
        throw new Error(`${label} did not return lossless JSON or undefined: ${errorMessage(error)}`);
    }
}
function deepFreeze(value) {
    if (typeof value !== 'object' || value === null || Object.isFrozen(value))
        return value;
    for (const child of Object.values(value))
        deepFreeze(child);
    return Object.freeze(value);
}
function check(tool, category, caseName, status, detail, durationMs) {
    return Object.freeze({ tool, category, caseName, status, detail, durationMs });
}
function elapsed(started) {
    return Math.max(0, Math.round(performance.now() - started));
}
function json(value) {
    try {
        return JSON.stringify(value);
    }
    catch {
        return '<non-JSON value>';
    }
}
function errorMessage(error) {
    return error instanceof Error ? error.message : String(error);
}
//# sourceMappingURL=run.js.map