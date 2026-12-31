/** Shared, synchronous JSON Schema value checks. All references are resolved
 * before walking the supplied payload. No input value selects a schema path. */
import {lstatSync, readFileSync} from "node:fs";
import {canonicalize, parseJsonStrict} from "./parse-json.mjs";

const isObject = value => value !== null && typeof value === "object" && !Array.isArray(value);

function unicodeLength(value) {
  return Array.from(value).length;
}

export function deepEqual(a, b) {
  return canonicalize(a) === canonicalize(b);
}

function typeMatches(value, expected) {
  if (Array.isArray(expected)) return expected.some((item) => typeMatches(value, item));
  switch (expected) {
    case "object": return isObject(value);
    case "array": return Array.isArray(value);
    case "string": return typeof value === "string";
    case "number": return typeof value === "number" && Number.isFinite(value);
    case "integer": return Number.isInteger(value);
    case "boolean": return typeof value === "boolean";
    case "null": return value === null;
    default: return false;
  }
}

export function pointerGet(document, pointer) {
  if (!pointer || pointer === "#") return document;
  if (!pointer.startsWith("#/")) throw new Error(`Unsupported JSON pointer: ${pointer}`);
  return pointer.slice(2).split("/").reduce((current, token) => {
    if (/~(?:[^01]|$)/u.test(token)) throw new Error(`Invalid JSON pointer escape: ${pointer}`);
    const key = token.replace(/~1/gu, "/").replace(/~0/gu, "~");
    if (current === undefined || current === null || !Object.hasOwn(Object(current), key)) {
      throw new Error(`Unresolved JSON pointer: ${pointer}`);
    }
    return current[key];
  }, document);
}

function formatValid(value, format) {
  if (typeof value !== "string") return true;
  if (format === "date-time") return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/u.test(value) && !Number.isNaN(Date.parse(value));
  if (format === "date") {
    if (!/^\d{4}-\d{2}-\d{2}$/u.test(value)) return false;
    const parsed = new Date(`${value}T00:00:00Z`);
    return !Number.isNaN(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === value;
  }
  if (format === "uri") {
    try {
      const parsed = new URL(value);
      return Boolean(parsed.protocol);
    } catch {
      return false;
    }
  }
  return false;
}

export function validateNode(value, schema, context, path = "$", errors = []) {
  if (schema === true) return errors;
  if (schema === false) { errors.push(`${path} is forbidden by a false schema`); return errors; }
  if (!isObject(schema)) return errors;

  if (schema.$ref !== undefined) {
    const activeReferences = context.activeReferences;
    const referenceKey = `${context.schemaPath}\0${schema.$ref}\0${path}`;
    if (!activeReferences.has(referenceKey)) {
      activeReferences.add(referenceKey);
      try {
        const target = context.targets.get(schema);
        if (!target) throw new Error(`Unresolved schema reference: ${schema.$ref}`);
        validateNode(value, target.schema, { ...context, schemaPath: target.path }, path, errors);
      } finally {
        activeReferences.delete(referenceKey);
      }
    }
  }

  if (schema.allOf) {
    for (const sub of schema.allOf) validateNode(value, sub, context, path, errors);
  }
  if (schema.anyOf) {
    const results = [];
    for (const sub of schema.anyOf) {
      const branch = [];
      validateNode(value, sub, context, path, branch);
      results.push(branch);
    }
    if (!results.some((branch) => branch.length === 0)) errors.push(`${path} must match at least one anyOf branch`);
  }
  if (schema.oneOf) {
    let matches = 0;
    for (const sub of schema.oneOf) {
      const branch = [];
      validateNode(value, sub, context, path, branch);
      if (branch.length === 0) matches += 1;
    }
    if (matches !== 1) errors.push(`${path} must match exactly one oneOf branch (matched ${matches})`);
  }
  if (schema.not) {
    const branch = [];
    validateNode(value, schema.not, context, path, branch);
    if (branch.length === 0) errors.push(`${path} must not match the forbidden schema`);
  }
  if (schema.if) {
    const conditionErrors = [];
    validateNode(value, schema.if, context, path, conditionErrors);
    if (conditionErrors.length === 0 && schema.then) validateNode(value, schema.then, context, path, errors);
    if (conditionErrors.length > 0 && schema.else) validateNode(value, schema.else, context, path, errors);
  }

  if (schema.const !== undefined && !deepEqual(value, schema.const)) {
    errors.push(`${path} must equal ${JSON.stringify(schema.const)}`);
    return errors;
  }
  if (schema.enum && !schema.enum.some((item) => deepEqual(item, value))) {
    errors.push(`${path} must be one of ${schema.enum.map((item) => JSON.stringify(item)).join(", ")}`);
    return errors;
  }
  if (schema.type !== undefined && !typeMatches(value, schema.type)) {
    errors.push(`${path} must be of type ${JSON.stringify(schema.type)}`);
    return errors;
  }

  if (typeof value === "string") {
    const length = unicodeLength(value);
    if (schema.minLength !== undefined && length < schema.minLength) errors.push(`${path} must contain at least ${schema.minLength} characters`);
    if (schema.maxLength !== undefined && length > schema.maxLength) errors.push(`${path} must contain at most ${schema.maxLength} characters`);
    if (schema.pattern !== undefined) {
      const regex = new RegExp(schema.pattern);
      if (!regex.test(value)) errors.push(`${path} must match ${schema.pattern}`);
    }
    if (schema.format && !formatValid(value, schema.format)) errors.push(`${path} must satisfy format ${schema.format}`);
  }

  if (typeof value === "number" && Number.isFinite(value)) {
    if (schema.minimum !== undefined && value < schema.minimum) errors.push(`${path} must be >= ${schema.minimum}`);
    if (schema.maximum !== undefined && value > schema.maximum) errors.push(`${path} must be <= ${schema.maximum}`);
    if (schema.exclusiveMinimum !== undefined && value <= schema.exclusiveMinimum) errors.push(`${path} must be > ${schema.exclusiveMinimum}`);
    if (schema.exclusiveMaximum !== undefined && value >= schema.exclusiveMaximum) errors.push(`${path} must be < ${schema.exclusiveMaximum}`);
    if (schema.multipleOf !== undefined && Math.abs(value / schema.multipleOf - Math.round(value / schema.multipleOf)) > 1e-12) errors.push(`${path} must be a multiple of ${schema.multipleOf}`);
  }

  if (Array.isArray(value)) {
    if (schema.minItems !== undefined && value.length < schema.minItems) errors.push(`${path} must contain at least ${schema.minItems} items`);
    if (schema.maxItems !== undefined && value.length > schema.maxItems) errors.push(`${path} must contain at most ${schema.maxItems} items`);
    if (schema.uniqueItems) {
      const seen = new Set();
      value.forEach((item, index) => {
        const key = canonicalize(item);
        if (seen.has(key)) errors.push(`${path}[${index}] duplicates an earlier item`);
        seen.add(key);
      });
    }
    if (schema.prefixItems) {
      for (let index = 0; index < Math.min(value.length, schema.prefixItems.length); index += 1) {
        validateNode(value[index], schema.prefixItems[index], context, `${path}[${index}]`, errors);
      }
    }
    if (schema.items !== undefined) {
      const start = Array.isArray(schema.prefixItems) ? schema.prefixItems.length : 0;
      for (let index = start; index < value.length; index += 1) {
        validateNode(value[index], schema.items, context, `${path}[${index}]`, errors);
      }
    }
    if (schema.contains !== undefined) {
      let matches = 0;
      for (let index = 0; index < value.length; index += 1) {
        const branch = [];
        validateNode(value[index], schema.contains, context, `${path}[${index}]`, branch);
        if (branch.length === 0) matches += 1;
      }
      const minContains = schema.minContains ?? 1;
      if (matches < minContains) errors.push(`${path} must contain at least ${minContains} item(s) matching contains schema`);
      if (schema.maxContains !== undefined && matches > schema.maxContains) {
        errors.push(`${path} must contain at most ${schema.maxContains} item(s) matching contains schema`);
      }
    }
  }

  if (isObject(value)) {
    const keys = Object.keys(value);
    if (schema.minProperties !== undefined && keys.length < schema.minProperties) errors.push(`${path} must contain at least ${schema.minProperties} properties`);
    if (schema.maxProperties !== undefined && keys.length > schema.maxProperties) errors.push(`${path} must contain at most ${schema.maxProperties} properties`);
    for (const required of schema.required || []) {
      if (!Object.hasOwn(value, required)) errors.push(`${path}.${required} is required`);
    }
    const properties = schema.properties || {};
    for (const [key, child] of Object.entries(value)) {
      const propertyMatched = Object.hasOwn(properties, key);
      if (propertyMatched) validateNode(child, properties[key], context, `${path}.${key}`, errors);

      const patternMatches = schema.patternProperties
        ? Object.entries(schema.patternProperties).filter(([pattern]) => new RegExp(pattern).test(key))
        : [];
      for (const [, sub] of patternMatches) validateNode(child, sub, context, `${path}.${key}`, errors);

      if (!propertyMatched && patternMatches.length === 0) {
        if (schema.additionalProperties === false) errors.push(`${path}.${key} is not allowed`);
        else if (isObject(schema.additionalProperties) || typeof schema.additionalProperties === "boolean") {
          validateNode(child, schema.additionalProperties, context, `${path}.${key}`, errors);
        }
      }
    }
    if (schema.dependentRequired) {
      for (const [key, dependencies] of Object.entries(schema.dependentRequired)) {
        if (Object.hasOwn(value, key)) {
          for (const dependency of dependencies) if (!Object.hasOwn(value, dependency)) errors.push(`${path}.${dependency} is required when ${key} is present`);
        }
      }
    }
  }

  return errors;
}

// Only the bundled, repository-validated schemas used in cross-table handoff.
// Each skill carries these exact files. Never follow paths from a document.
const available = new Set(["editorial-timeline-plan.schema.json", "sequence-rhythm-spec.schema.json"]);
const common = "common.schema.json";
const prepared = new Map();

function prepare(name) {
  if (!available.has(name)) throw new Error("Unsupported handoff schema");
  const entries = new Map(), targets = new WeakMap();
  for (const file of [name,common]) {
    const url = new URL("../resources/contracts/schemas/"+file,import.meta.url);
    if (!lstatSync(url).isFile()) throw new Error("Expected a bundled contract file: "+file);
    const doc = parseJsonStrict(new TextDecoder("utf-8",{fatal:true}).decode(readFileSync(url)));
    if (doc.$id !== "https://cineweave.dev/contracts/"+file) throw new Error("Unexpected bundled schema ID: "+file);
    entries.set(file,doc);
  }
  function link(value,file) {
    if (!value || typeof value!=="object") return;
    if (Object.hasOwn(value,"$ref")) {
      const [path,fragment,extra] = value.$ref.split("#");
      const origin = path || file;
      if (!entries.has(origin) || extra!==undefined) throw new Error("Unexpected bundled schema reference");
      const schema = pointerGet(entries.get(origin), "#"+(fragment ?? ""));
      targets.set(value,{schema,path:origin});
    }
    for (const child of Object.values(value)) link(child,file);
  }
  for (const [file,doc] of entries) link(doc,file);
  return {schema:entries.get(name),targets};
}

export function bundledShapeErrors(name, value) {
  if (!prepared.has(name)) prepared.set(name,prepare(name));
  const {schema,targets} = prepared.get(name);
  return validateNode(value,schema,{targets,schemaPath:name,activeReferences:new Set()});
}
