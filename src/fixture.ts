import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import type { JsonValue } from '@deepseek-ai/dsh-tools'
import type {
  CancelCase,
  ConcurrencyCase,
  ErrorCase,
  InvalidInputCase,
  PresentationCase,
  ProbeCase,
  ProbeFixture,
  ProbeToolFixture,
  SuccessCase,
  TimeoutCase,
} from './types.js'

const DEFAULT_SETTLE_WITHIN_MS = 10_000

/** Error raised when a fixture is not strict Probe fixture v1 data. */
export class ProbeFixtureError extends Error {
  override readonly name = 'ProbeFixtureError'
}

/** Read and strictly validate a Probe fixture JSON file. */
export async function readProbeFixture(path: string): Promise<ProbeFixture> {
  const absolutePath = resolve(path)
  let source: string
  try {
    source = await readFile(absolutePath, 'utf8')
  } catch (error: unknown) {
    throw new ProbeFixtureError(`cannot read fixture ${JSON.stringify(absolutePath)}: ${errorMessage(error)}`)
  }
  let value: unknown
  try {
    value = JSON.parse(source)
  } catch (error: unknown) {
    throw new ProbeFixtureError(`fixture ${JSON.stringify(absolutePath)} is not valid JSON: ${errorMessage(error)}`)
  }
  return parseProbeFixture(value)
}

/** Strictly validate an already parsed Probe fixture v1 value. */
export function parseProbeFixture(value: unknown): ProbeFixture {
  const root = record(value, '$')
  unknownKeys(root, ['version', 'settleWithinMs', 'tools'], '$')
  if (root.version !== 1) fail('$.version', 'must be exactly 1')
  const settleWithinMs = root.settleWithinMs === undefined
    ? DEFAULT_SETTLE_WITHIN_MS
    : positiveInteger(root.settleWithinMs, '$.settleWithinMs')
  const rawTools = record(root.tools, '$.tools')
  const entries = Object.entries(rawTools)
  if (entries.length === 0) fail('$.tools', 'must declare at least one tool')
  const tools: Record<string, ProbeToolFixture> = Object.create(null) as Record<string, ProbeToolFixture>
  for (const [toolName, rawTool] of entries) {
    if (toolName.trim() === '') fail('$.tools', 'tool names must not be blank')
    tools[toolName] = parseTool(rawTool, `$.tools[${JSON.stringify(toolName)}]`)
  }
  return Object.freeze({ version: 1, settleWithinMs, tools: Object.freeze(tools) })
}

function parseTool(value: unknown, path: string): ProbeToolFixture {
  const tool = record(value, path)
  unknownKeys(tool, ['cases', 'presentation', 'concurrency'], path)
  const cases = arrayOrEmpty(tool.cases, `${path}.cases`).map((entry, index) => parseCase(entry, `${path}.cases[${index}]`))
  const presentation = arrayOrEmpty(tool.presentation, `${path}.presentation`)
    .map((entry, index) => parsePresentation(entry, `${path}.presentation[${index}]`))
  const concurrency = arrayOrEmpty(tool.concurrency, `${path}.concurrency`)
    .map((entry, index) => parseConcurrency(entry, `${path}.concurrency[${index}]`))
  uniqueNames(cases, `${path}.cases`)
  uniqueNames(presentation, `${path}.presentation`)
  uniqueNames(concurrency, `${path}.concurrency`)
  if (cases.length + presentation.length + concurrency.length === 0) {
    fail(path, 'must declare at least one case, presentation check, or concurrency check')
  }
  return Object.freeze({
    cases: Object.freeze(cases),
    presentation: Object.freeze(presentation),
    concurrency: Object.freeze(concurrency),
  })
}

function parseCase(value: unknown, path: string): ProbeCase {
  const item = record(value, path)
  const kind = nonEmptyString(item.kind, `${path}.kind`)
  switch (kind) {
    case 'success': return parseSuccess(item, path)
    case 'invalid-input': return parseInvalidInput(item, path)
    case 'error': return parseError(item, path)
    case 'cancel': return parseCancel(item, path)
    case 'timeout': return parseTimeout(item, path)
    default: fail(`${path}.kind`, 'must be one of success, invalid-input, error, cancel, timeout')
  }
}

function parseSuccess(item: Record<string, unknown>, path: string): SuccessCase {
  unknownKeys(item, ['name', 'kind', 'arguments', 'settleWithinMs', 'expectedValue'], path)
  const expectedValue = item.expectedValue === undefined ? undefined : jsonValue(item.expectedValue, `${path}.expectedValue`)
  return Object.freeze({
    name: nonEmptyString(item.name, `${path}.name`),
    kind: 'success',
    arguments: jsonValue(item.arguments, `${path}.arguments`),
    ...optionalPositiveInteger(item.settleWithinMs, `${path}.settleWithinMs`),
    ...(expectedValue === undefined ? {} : { expectedValue }),
  })
}

function parseInvalidInput(item: Record<string, unknown>, path: string): InvalidInputCase {
  unknownKeys(item, ['name', 'kind', 'arguments', 'settleWithinMs', 'expectedCode', 'messageIncludes'], path)
  return Object.freeze({
    name: nonEmptyString(item.name, `${path}.name`),
    kind: 'invalid-input',
    arguments: jsonValue(item.arguments, `${path}.arguments`),
    expectedCode: optionalString(item.expectedCode, `${path}.expectedCode`) ?? 'INVALID_ARGS',
    ...optionalStringField('messageIncludes', item.messageIncludes, `${path}.messageIncludes`),
    ...optionalPositiveInteger(item.settleWithinMs, `${path}.settleWithinMs`),
  })
}

function parseError(item: Record<string, unknown>, path: string): ErrorCase {
  unknownKeys(item, ['name', 'kind', 'arguments', 'settleWithinMs', 'expectedCode', 'messageIncludes'], path)
  return Object.freeze({
    name: nonEmptyString(item.name, `${path}.name`),
    kind: 'error',
    arguments: jsonValue(item.arguments, `${path}.arguments`),
    ...optionalStringField('expectedCode', item.expectedCode, `${path}.expectedCode`),
    ...optionalStringField('messageIncludes', item.messageIncludes, `${path}.messageIncludes`),
    ...optionalPositiveInteger(item.settleWithinMs, `${path}.settleWithinMs`),
  })
}

function parseCancel(item: Record<string, unknown>, path: string): CancelCase {
  unknownKeys(item, ['name', 'kind', 'arguments', 'abortAfterMs', 'settleWithinMs', 'expectedCode', 'messageIncludes'], path)
  const abortAfterMs = nonNegativeInteger(item.abortAfterMs, `${path}.abortAfterMs`)
  const settleWithinMs = positiveInteger(item.settleWithinMs, `${path}.settleWithinMs`)
  if (abortAfterMs >= settleWithinMs) fail(`${path}.abortAfterMs`, 'must be less than settleWithinMs')
  return Object.freeze({
    name: nonEmptyString(item.name, `${path}.name`),
    kind: 'cancel',
    arguments: jsonValue(item.arguments, `${path}.arguments`),
    abortAfterMs,
    settleWithinMs,
    expectedCode: optionalString(item.expectedCode, `${path}.expectedCode`) ?? 'ABORTED',
    ...optionalStringField('messageIncludes', item.messageIncludes, `${path}.messageIncludes`),
  })
}

function parseTimeout(item: Record<string, unknown>, path: string): TimeoutCase {
  unknownKeys(item, ['name', 'kind', 'arguments', 'settleWithinMs', 'expectedCode', 'messageIncludes'], path)
  return Object.freeze({
    name: nonEmptyString(item.name, `${path}.name`),
    kind: 'timeout',
    arguments: jsonValue(item.arguments, `${path}.arguments`),
    settleWithinMs: positiveInteger(item.settleWithinMs, `${path}.settleWithinMs`),
    expectedCode: optionalString(item.expectedCode, `${path}.expectedCode`) ?? 'TOOL_TIMEOUT',
    ...optionalStringField('messageIncludes', item.messageIncludes, `${path}.messageIncludes`),
  })
}

function parsePresentation(value: unknown, path: string): PresentationCase {
  const item = record(value, path)
  unknownKeys(item, ['name', 'arguments', 'settleWithinMs'], path)
  return Object.freeze({
    name: nonEmptyString(item.name, `${path}.name`),
    arguments: jsonValue(item.arguments, `${path}.arguments`),
    ...optionalPositiveInteger(item.settleWithinMs, `${path}.settleWithinMs`),
  })
}

function parseConcurrency(value: unknown, path: string): ConcurrencyCase {
  const item = record(value, path)
  unknownKeys(item, ['name', 'arguments', 'expected'], path)
  const expected = item.expected
  if (expected !== 'parallel' && expected !== 'exclusive') fail(`${path}.expected`, 'must be parallel or exclusive')
  return Object.freeze({
    name: nonEmptyString(item.name, `${path}.name`),
    arguments: jsonValue(item.arguments, `${path}.arguments`),
    expected,
  })
}

function record(value: unknown, path: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) fail(path, 'must be an object')
  return value as Record<string, unknown>
}

function jsonValue(value: unknown, path: string): JsonValue {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) fail(path, 'numbers must be finite')
    return value
  }
  if (Array.isArray(value)) return value.map((entry, index) => jsonValue(entry, `${path}[${index}]`))
  if (typeof value === 'object') {
    const output: Record<string, JsonValue> = {}
    for (const [key, entry] of Object.entries(value)) {
      Object.defineProperty(output, key, {
        value: jsonValue(entry, `${path}[${JSON.stringify(key)}]`),
        enumerable: true,
        configurable: true,
        writable: true,
      })
    }
    return output
  }
  fail(path, 'must be lossless JSON')
}

function arrayOrEmpty(value: unknown, path: string): unknown[] {
  if (value === undefined) return []
  if (!Array.isArray(value)) fail(path, 'must be an array')
  return value
}

function unknownKeys(value: Record<string, unknown>, allowed: readonly string[], path: string): void {
  const allowedKeys = new Set(allowed)
  const unknown = Object.keys(value).filter(key => !allowedKeys.has(key))
  if (unknown.length > 0) fail(path, `contains unknown field ${JSON.stringify(unknown[0])}`)
}

function uniqueNames(values: readonly { readonly name: string }[], path: string): void {
  const seen = new Set<string>()
  for (const value of values) {
    if (seen.has(value.name)) fail(path, `contains duplicate case name ${JSON.stringify(value.name)}`)
    seen.add(value.name)
  }
}

function nonEmptyString(value: unknown, path: string): string {
  if (typeof value !== 'string' || value.trim() === '') fail(path, 'must be a non-empty string')
  return value
}

function optionalString(value: unknown, path: string): string | undefined {
  return value === undefined ? undefined : nonEmptyString(value, path)
}

function optionalStringField<K extends string>(key: K, value: unknown, path: string): { [P in K]?: string } {
  const parsed = optionalString(value, path)
  return parsed === undefined ? {} : { [key]: parsed } as { [P in K]?: string }
}

function positiveInteger(value: unknown, path: string): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value <= 0) fail(path, 'must be a positive safe integer')
  return value
}

function nonNegativeInteger(value: unknown, path: string): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) fail(path, 'must be a non-negative safe integer')
  return value
}

function optionalPositiveInteger(value: unknown, path: string): { settleWithinMs?: number } {
  return value === undefined ? {} : { settleWithinMs: positiveInteger(value, path) }
}

function fail(path: string, message: string): never {
  throw new ProbeFixtureError(`${path} ${message}`)
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
