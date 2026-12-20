import type { JsonObject, JsonValue } from 'gimble/connector';
import type { Generated } from './generate.js';

// How the live suite compares what it wrote with what the CRM gives back: text exactly, decimals by value, enums by
// option key, dates by date. Only what was written is compared; the record may hold more.

type Scalar = string | number | boolean | null;

interface Pair {
  readonly path: string;
  readonly expected: JsonValue;
  readonly actual: JsonValue | undefined;
}

const decimal = /^(-?)0*(\d+?)(?:\.(\d*?)0*)?$/;
const instant = /^\d{4}-\d{2}-\d{2}T/;

export function isList(value: JsonValue | undefined): value is readonly JsonValue[] {
  return Array.isArray(value);
}

export function isObject(value: JsonValue | undefined): value is JsonObject {
  return typeof value === 'object' && value !== null && !isList(value);
}

function isScalar(value: JsonValue | undefined): value is Scalar {
  return value !== undefined && typeof value !== 'object';
}

function decimalKey([, sign = '', whole = '', fraction = '']: RegExpExecArray): string {
  const zero = whole === '0' && fraction === '';
  return `${zero ? '' : sign}${whole}${fraction === '' ? '' : `.${fraction}`}`;
}

/** One spelling for each value: "12.50" and 12.5 are the same decimal, two spellings of one time the same time. */
function keyOf(value: Scalar): string {
  const text = typeof value === 'number' ? String(value) : value;
  if (typeof text !== 'string') return JSON.stringify(text);
  const number = decimal.exec(text);
  if (number !== null) return decimalKey(number);
  const time = instant.test(text) ? Date.parse(text) : Number.NaN;
  return Number.isNaN(time) ? JSON.stringify(text) : `@${String(time)}`;
}

function childPath(path: string, key: string): string {
  return path === '' ? key : `${path}.${key}`;
}

function sameScalars(expected: readonly Scalar[], actual: readonly JsonValue[]): boolean {
  const keys = (list: readonly Scalar[]) => list.map(keyOf).sort().join('\n');
  const scalars = actual.filter(isScalar);
  return scalars.length === actual.length && expected.length === actual.length && keys(expected) === keys(scalars);
}

/** Compares one pair, and puts the parts of an object or a list on the stack. */
function compare({ path, expected, actual }: Pair, stack: Pair[]): boolean {
  if (isList(expected)) {
    if (!isList(actual)) return false;
    if (expected.every(isScalar)) return sameScalars(expected, actual);
    if (expected.length !== actual.length) return false;
    expected.forEach((item, index) => {
      stack.push({ path: `${path}[${String(index)}]`, expected: item, actual: actual[index] });
    });
    return true;
  }
  if (isObject(expected)) {
    if (!isObject(actual)) return false;
    Object.entries(expected).forEach(([key, item]) => {
      stack.push({ path: childPath(path, key), expected: item, actual: actual[key] });
    });
    return true;
  }
  return isScalar(actual) && keyOf(expected) === keyOf(actual);
}

/** Where the record differs from what was written, one sentence per field, sorted. */
export function differences(expected: JsonObject, actual: JsonValue): readonly string[] {
  const found: string[] = [];
  const stack: Pair[] = [{ path: '', expected, actual }];
  for (let pair = stack.pop(); pair !== undefined; pair = stack.pop()) {
    if (pair.actual === undefined) found.push(`${pair.path} is missing.`);
    else if (!compare(pair, stack)) {
      found.push(`${pair.path} is ${JSON.stringify(pair.actual)}, expected ${JSON.stringify(pair.expected)}.`);
    }
  }
  return found.sort();
}

function customOf(record: JsonObject): JsonObject {
  const custom = record['customFields'];
  return isObject(custom) ? custom : {};
}

function withCustom(record: JsonObject, custom: JsonObject): JsonObject {
  const { customFields: _, ...unified } = record;
  return Object.keys(custom).length === 0 ? unified : { ...unified, customFields: custom };
}

/** A custom reference is compared by id: a record may leave out the object type it points at. */
export function comparable(input: JsonObject): JsonObject {
  const entries = Object.entries(customOf(input)).map(([key, value]): [string, JsonValue] => {
    if (!isObject(value) || value['type'] !== 'reference' || !isObject(value['value'])) return [key, value];
    return [key, { type: 'reference', value: { id: value['value']['id'] ?? null } }];
  });
  return withCustom(input, Object.fromEntries(entries));
}

const isClear = (value: JsonValue): boolean => isObject(value) && value['type'] === 'clear';

/** What the record holds after the update, and the paths of the fields the update empties. */
export function afterUpdate(created: JsonObject, { changes, clear }: Generated['update']) {
  const changed = Object.entries(customOf(changes));
  const custom = { ...customOf(created), ...Object.fromEntries(changed) };
  const kept = Object.entries(custom).filter(([, value]) => !isClear(value));
  const merged = withCustom({ ...created, ...changes }, Object.fromEntries(kept));
  const expected = Object.fromEntries(Object.entries(merged).filter(([name]) => !clear.includes(name)));
  const emptied = changed.filter(([, value]) => isClear(value)).map(([key]) => `customFields.${key}`);
  return { expected, cleared: [...clear, ...emptied] };
}

function isEmpty(value: JsonValue | undefined): boolean {
  return value === undefined || value === null || value === '' || (isList(value) && value.length === 0);
}

/** One sentence for each field the update should have emptied and that still holds a value. */
export function stillHeld(value: JsonValue, cleared: readonly string[]): readonly string[] {
  const record = isObject(value) ? value : {};
  return cleared.flatMap((path) => {
    const [first = '', key = ''] = path.split('.');
    const value = first === 'customFields' && path !== first ? customOf(record)[key] : record[path];
    return isEmpty(value) ? [] : [`${path} should be empty and is ${JSON.stringify(value)}.`];
  });
}
