// Shared strict JSON parsing for bundled worksheets and development contracts.
export function assertUnicodeScalar(value, label = "string") {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = value.charCodeAt(index + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) throw new TypeError(`${label} contains an unpaired high surrogate`);
      index += 1;
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      throw new TypeError(`${label} contains an unpaired low surrogate`);
    }
  }
}

export function parseJsonStrict(text) {
  let cursor = 0;
  const source = String(text);
  const fail = (message) => { throw new SyntaxError(`${message} at offset ${cursor}`); };
  const whitespace = () => { while (/[\u0009\u000a\u000d\u0020]/u.test(source[cursor] || "")) cursor += 1; };

  const parseString = () => {
    if (source[cursor] !== '"') fail("Expected JSON string");
    const start = cursor;
    cursor += 1;
    let escaped = false;
    while (cursor < source.length) {
      const character = source[cursor];
      if (!escaped && character === '"') {
        cursor += 1;
        const value = JSON.parse(source.slice(start, cursor));
        assertUnicodeScalar(value);
        return value;
      }
      if (!escaped && character.charCodeAt(0) < 0x20) fail("Unescaped control character in JSON string");
      if (!escaped && character === "\\") escaped = true;
      else escaped = false;
      cursor += 1;
    }
    fail("Unterminated JSON string");
  };

  const parseNumber = () => {
    const match = source.slice(cursor).match(/^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/);
    if (!match) fail("Invalid JSON number");
    cursor += match[0].length;
    const value = Number(match[0]);
    if (!Number.isFinite(value)) fail("JSON number is outside the finite IEEE-754 range");
    return value;
  };

  const parseValue = () => {
    whitespace();
    const character = source[cursor];
    if (character === '"') return parseString();
    if (character === "{") {
      cursor += 1;
      whitespace();
      const result = Object.create(null);
      const keys = new Set();
      if (source[cursor] === "}") { cursor += 1; return result; }
      while (cursor < source.length) {
        whitespace();
        const key = parseString();
        if (keys.has(key)) fail(`Duplicate object key ${JSON.stringify(key)}`);
        keys.add(key);
        whitespace();
        if (source[cursor] !== ":") fail("Expected colon after object key");
        cursor += 1;
        result[key] = parseValue();
        whitespace();
        if (source[cursor] === "}") { cursor += 1; return result; }
        if (source[cursor] !== ",") fail("Expected comma between object members");
        cursor += 1;
      }
      fail("Unterminated JSON object");
    }
    if (character === "[") {
      cursor += 1;
      whitespace();
      const result = [];
      if (source[cursor] === "]") { cursor += 1; return result; }
      while (cursor < source.length) {
        result.push(parseValue());
        whitespace();
        if (source[cursor] === "]") { cursor += 1; return result; }
        if (source[cursor] !== ",") fail("Expected comma between array items");
        cursor += 1;
      }
      fail("Unterminated JSON array");
    }
    if (source.startsWith("true", cursor)) { cursor += 4; return true; }
    if (source.startsWith("false", cursor)) { cursor += 5; return false; }
    if (source.startsWith("null", cursor)) { cursor += 4; return null; }
    return parseNumber();
  };

  const value = parseValue();
  whitespace();
  if (cursor !== source.length) fail("Unexpected trailing JSON content");
  return value;
}

// Inspect descriptors without executing accessors, then work on a plain JSON-data snapshot.
// Frozen enumerable data is accepted; hidden fields cannot disappear during no-op comparison.
export function snapshotJsonData(value, location = "worksheet", ancestors = new Set()) {
  const fail = (message, at = location) => ({ error: {message, location:at} });
  if (value === null || typeof value === "boolean") return { value };
  if (typeof value === "number") return Number.isFinite(value) ? { value } : fail("JSON data must use finite numbers");
  if (typeof value === "string") {
    try { assertUnicodeScalar(value); return { value }; } catch (error) { return fail(error.message); }
  }
  const array = Array.isArray(value);
  if (!(array ? Object.getPrototypeOf(value) === Array.prototype : value !== null && typeof value === "object" && [Object.prototype, null].includes(Object.getPrototypeOf(value)))) return fail("Use only plain JSON objects, arrays and scalar values");
  if (ancestors.has(value)) return fail("JSON data must not contain cycles");
  const descriptors = Object.getOwnPropertyDescriptors(value), keys = Reflect.ownKeys(descriptors);
  if (keys.some((key) => typeof key !== "string")) return fail("JSON data must not contain symbol fields");
  if (array) {
    const length = descriptors.length.value;
    if (keys.length !== length + 1 || keys.some((key) => key !== "length"
        && (!/^(?:0|[1-9]\d*)$/u.test(key) || Number(key) >= length))) return fail("JSON arrays must be dense and have no extra fields");
  }
  for (const key of keys) {
    if (array && key === "length") continue;
    const at = array ? `${location}[${key}]` : `${location}.${key}`, descriptor = descriptors[key];
    if (!descriptor.enumerable || !Object.hasOwn(descriptor, "value")) return fail("JSON fields must be enumerable own data properties, without accessors or hidden fields", at);
    try { assertUnicodeScalar(key); } catch (error) { return fail(error.message, at); }
  }
  const snapshot = array ? [] : Object.create(null);
  ancestors.add(value);
  for (const key of keys) {
    if (array && key === "length") continue;
    const at = array ? `${location}[${key}]` : `${location}.${key}`;
    const child = snapshotJsonData(descriptors[key].value, at, ancestors);
    if (child.error) { ancestors.delete(value); return child; }
    snapshot[key] = child.value;
  }
  ancestors.delete(value);
  return { value: snapshot };
}

function compareUtf16(left, right) {
  if (left < right) return -1;
  if (left > right) return 1;
  return 0;
}

export function canonicalize(value) {
  if (value === null) return "null";
  if (typeof value === "boolean") return value ? "true" : "false";
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new TypeError("JCS only accepts finite JSON numbers");
    return JSON.stringify(value);
  }
  if (typeof value === "string") {
    assertUnicodeScalar(value);
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    if (Object.getOwnPropertySymbols(value).length) throw new TypeError("JCS does not accept symbol keys");
    const keys = Object.getOwnPropertyNames(value).filter((key) => key !== "length");
    for (const key of keys) {
      const index = Number(key);
      if (!Number.isSafeInteger(index) || index < 0 || index >= value.length || String(index) !== key) {
        throw new TypeError("JCS does not accept non-index array property: " + key);
      }
    }
    if (keys.length !== value.length) throw new TypeError("JCS does not accept sparse arrays");
    return `[${value.map((item) => canonicalize(item)).join(",")}]`;
  }
  if (typeof value === "object") {
    const prototype = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== null) throw new TypeError("JCS accepts plain JSON objects only");
    if (Object.getOwnPropertySymbols(value).length) throw new TypeError("JCS does not accept symbol keys");
    const keys = Object.keys(value).sort(compareUtf16);
    return `{${keys.map((key) => {
      assertUnicodeScalar(key, "object key");
      const child = value[key];
      if (child === undefined || typeof child === "function" || typeof child === "symbol" || typeof child === "bigint") {
        throw new TypeError(`Object key ${JSON.stringify(key)} contains a non-JSON value`);
      }
      return `${JSON.stringify(key)}:${canonicalize(child)}`;
    }).join(",")}}`;
  }
  throw new TypeError(`Unsupported JSON value type: ${typeof value}`);
}
