#!/usr/bin/env node

import { lstat, readFile, realpath } from "node:fs/promises";
import { dirname, isAbsolute, relative, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  canonicalize,
  parseJsonStrict,
  sha256Bytes,
} from "./canonical-json.mjs";
import { findExactRegistryMatches, resolveExactArtifact, validateCapabilityResolutionContext } from "./contract-context.mjs";
import { validateProjectionIntegrity } from "./validate-prompt-projection.mjs";
import { validateShotCompilerContext } from "./validate-shot-compiler.mjs";

import { validateStudioInput, validateStudioTask, checkTaskFreshness } from '../skills/cineweave-director/scripts/adapt-studio-input.mjs';

const scriptDirectory = dirname(fileURLToPath(import.meta.url));
const SUPPORTED_DIALECT = "https://json-schema.org/draft/2020-12/schema";
const SUPPORTED_FORMATS = new Set(["date", "date-time", "uri"]);
const JSON_SCHEMA_TYPES = new Set(["array", "boolean", "integer", "null", "number", "object", "string"]);
const SUPPORTED_SCHEMA_KEYWORDS = new Set([
  "$schema", "$id", "$ref", "$defs", "$comment",
  "title", "description", "default", "examples", "deprecated", "readOnly", "writeOnly",
  "type", "enum", "const",
  "allOf", "anyOf", "oneOf", "not", "if", "then", "else",
  "multipleOf", "maximum", "exclusiveMaximum", "minimum", "exclusiveMinimum",
  "maxLength", "minLength", "pattern", "format",
  "maxItems", "minItems", "uniqueItems", "maxContains", "minContains", "items", "prefixItems", "contains",
  "maxProperties", "minProperties", "required", "properties", "additionalProperties", "patternProperties", "dependentRequired",
]);
const SINGLE_SUBSCHEMA_KEYWORDS = ["not", "if", "then", "else", "items", "contains", "additionalProperties"];
const ARRAY_SUBSCHEMA_KEYWORDS = ["allOf", "anyOf", "oneOf", "prefixItems"];
const MAP_SUBSCHEMA_KEYWORDS = ["$defs", "properties", "patternProperties"];

const contractsCache = new Map();

function usage() {
  console.error("用法：node scripts/validate-output.mjs <schema.json> <payload.json> [--artifacts registry.json]");
}

function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isWithin(root, candidate) {
  const rel = relative(root, candidate);
  return rel === "" || (rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel));
}

function unicodeLength(value) {
  return Array.from(value).length;
}

function deepEqual(a, b) {
  return canonicalize(a) === canonicalize(b);
}

function sameStringSet(actual, expected) {
  if (!Array.isArray(actual) || actual.some((value) => typeof value !== "string")) return false;
  const left = [...actual].sort();
  const right = [...expected].sort();
  return left.length === right.length && left.every((value, index) => value === right[index]);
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

function pointerGet(document, pointer) {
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

function validateRefSyntax(refValue, path) {
  if (typeof refValue !== "string" || refValue.length === 0) throw new TypeError(`${path} must be a non-empty string`);
  if (refValue.startsWith("#")) {
    if (refValue !== "#" && (!refValue.startsWith("#/") || refValue.includes("%"))) {
      throw new Error(`${path} uses an unsupported local JSON pointer: ${refValue}`);
    }
    return;
  }

  const hashIndex = refValue.indexOf("#");
  if (hashIndex >= 0 && refValue.indexOf("#", hashIndex + 1) >= 0) throw new Error(`${path} contains more than one fragment delimiter`);
  const filePart = hashIndex >= 0 ? refValue.slice(0, hashIndex) : refValue;
  const fragment = hashIndex >= 0 ? refValue.slice(hashIndex + 1) : "";
  if (!filePart || /^[A-Za-z][A-Za-z0-9+.-]*:/u.test(filePart) || filePart.startsWith("//") || isAbsolute(filePart)) {
    throw new Error(`${path} must use a confined relative file reference: ${refValue}`);
  }
  if (filePart.includes("\\") || filePart.includes("?") || filePart.includes("\0") || filePart.split("/").includes("..")) {
    throw new Error(`${path} must use a confined relative file reference: ${refValue}`);
  }
  if (fragment && (!fragment.startsWith("/") || fragment.includes("%"))) {
    throw new Error(`${path} uses an unsupported JSON pointer fragment: ${refValue}`);
  }
}

function validateSchemaDefinition(schema, path = "$schema", allowDocumentId = false) {
  if (schema === true || schema === false) return;
  if (!isObject(schema)) throw new TypeError(`${path} must be an object or boolean schema`);

  for (const keyword of Object.keys(schema)) {
    if (!SUPPORTED_SCHEMA_KEYWORDS.has(keyword)) {
      throw new Error(`${path} contains unsupported schema keyword ${JSON.stringify(keyword)}`);
    }
  }

  for (const keyword of ["$comment", "title", "description"]) {
    if (schema[keyword] !== undefined && (typeof schema[keyword] !== "string" || schema[keyword].length === 0)) {
      throw new TypeError(`${path}.${keyword} must be a non-empty string`);
    }
  }
  if (schema.$id !== undefined) {
    if (!allowDocumentId) throw new Error(`${path} contains unsupported nested $id scope`);
    if (typeof schema.$id !== "string" || schema.$id.length === 0 || /\s|\\/u.test(schema.$id)) throw new TypeError(`${path}.$id must be an absolute URI without whitespace`);
    try { new URL(schema.$id); } catch { throw new Error(`${path}.$id must be an absolute URI: ${schema.$id}`); }
    if (schema.$id.includes("#")) throw new Error(`${path}.$id cannot contain a fragment`);
  }
  if (schema.$schema !== undefined && schema.$schema !== SUPPORTED_DIALECT) {
    throw new Error(`${path} declares unsupported schema dialect ${JSON.stringify(schema.$schema)}`);
  }
  if (schema.$ref !== undefined) validateRefSyntax(schema.$ref, `${path}.$ref`);

  if (schema.type !== undefined) {
    const declaredTypes = Array.isArray(schema.type) ? schema.type : [schema.type];
    if (declaredTypes.length === 0 || declaredTypes.some((value) => typeof value !== "string" || !JSON_SCHEMA_TYPES.has(value))) {
      throw new TypeError(`${path}.type must contain only supported JSON Schema types`);
    }
    if (new Set(declaredTypes).size !== declaredTypes.length) throw new Error(`${path}.type contains duplicate types`);
  }
  if (schema.enum !== undefined) {
    if (!Array.isArray(schema.enum) || schema.enum.length === 0) throw new TypeError(`${path}.enum must be a non-empty array`);
    const values = schema.enum.map((value) => canonicalize(value));
    if (new Set(values).size !== values.length) throw new Error(`${path}.enum contains duplicate values`);
  }
  if (schema.examples !== undefined && !Array.isArray(schema.examples)) throw new TypeError(`${path}.examples must be an array`);
  for (const keyword of ["deprecated", "readOnly", "writeOnly", "uniqueItems"]) {
    if (schema[keyword] !== undefined && typeof schema[keyword] !== "boolean") throw new TypeError(`${path}.${keyword} must be boolean`);
  }

  for (const keyword of ["multipleOf", "maximum", "exclusiveMaximum", "minimum", "exclusiveMinimum"]) {
    if (schema[keyword] !== undefined && (typeof schema[keyword] !== "number" || !Number.isFinite(schema[keyword]))) {
      throw new TypeError(`${path}.${keyword} must be a finite number`);
    }
  }
  if (schema.multipleOf !== undefined && schema.multipleOf <= 0) throw new Error(`${path}.multipleOf must be greater than zero`);
  for (const keyword of ["maxLength", "minLength", "maxItems", "minItems", "maxContains", "minContains", "maxProperties", "minProperties"]) {
    if (schema[keyword] !== undefined && (!Number.isSafeInteger(schema[keyword]) || schema[keyword] < 0)) {
      throw new TypeError(`${path}.${keyword} must be a non-negative integer`);
    }
  }
  if ((schema.minContains !== undefined || schema.maxContains !== undefined) && schema.contains === undefined) {
    throw new Error(`${path} cannot declare minContains or maxContains without contains`);
  }

  if (schema.format !== undefined && (typeof schema.format !== "string" || !SUPPORTED_FORMATS.has(schema.format))) {
    throw new Error(`${path} declares unsupported format ${JSON.stringify(schema.format)}`);
  }
  if (schema.pattern !== undefined) {
    if (typeof schema.pattern !== "string") throw new TypeError(`${path}.pattern must be a string`);
    try { new RegExp(schema.pattern); } catch { throw new Error(`${path} contains invalid pattern ${JSON.stringify(schema.pattern)}`); }
  }
  if (schema.required !== undefined) {
    if (!Array.isArray(schema.required) || schema.required.some((value) => typeof value !== "string")) throw new TypeError(`${path}.required must be an array of strings`);
    if (new Set(schema.required).size !== schema.required.length) throw new Error(`${path}.required contains duplicates`);
  }
  if (schema.dependentRequired !== undefined) {
    if (!isObject(schema.dependentRequired)) throw new TypeError(`${path}.dependentRequired must be an object`);
    for (const [name, dependencies] of Object.entries(schema.dependentRequired)) {
      if (!Array.isArray(dependencies) || dependencies.some((value) => typeof value !== "string")) {
        throw new TypeError(`${path}.dependentRequired[${JSON.stringify(name)}] must be an array of strings`);
      }
      if (new Set(dependencies).size !== dependencies.length) throw new Error(`${path}.dependentRequired[${JSON.stringify(name)}] contains duplicates`);
    }
  }
  if (isObject(schema.patternProperties)) {
    for (const pattern of Object.keys(schema.patternProperties)) {
      try { new RegExp(pattern); } catch { throw new Error(`${path}.patternProperties contains invalid pattern ${JSON.stringify(pattern)}`); }
    }
  }

  for (const keyword of SINGLE_SUBSCHEMA_KEYWORDS) {
    if (schema[keyword] !== undefined) validateSchemaDefinition(schema[keyword], `${path}.${keyword}`);
  }
  for (const keyword of ARRAY_SUBSCHEMA_KEYWORDS) {
    if (schema[keyword] === undefined) continue;
    if (!Array.isArray(schema[keyword]) || schema[keyword].length === 0) throw new TypeError(`${path}.${keyword} must be a non-empty array`);
    schema[keyword].forEach((child, index) => validateSchemaDefinition(child, `${path}.${keyword}[${index}]`));
  }
  for (const keyword of MAP_SUBSCHEMA_KEYWORDS) {
    if (schema[keyword] === undefined) continue;
    if (!isObject(schema[keyword])) throw new TypeError(`${path}.${keyword} must be an object`);
    for (const [name, child] of Object.entries(schema[keyword])) {
      validateSchemaDefinition(child, `${path}.${keyword}[${JSON.stringify(name)}]`);
    }
  }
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

class SchemaLoader {
  constructor(rootSchemaPath) {
    this.rootSchemaPath = resolve(rootSchemaPath);
    this.schemaRoot = dirname(this.rootSchemaPath);
    this.cache = new Map();
  }

  async assertReadableSchemaPath(path) {
    const absolute = resolve(path);
    if (!isWithin(this.schemaRoot, absolute)) throw new Error(`Schema path escapes root: ${absolute}`);
    const stat = await lstat(absolute);
    if (!stat.isFile() || stat.isSymbolicLink()) throw new Error(`Schema must be a regular non-link file: ${absolute}`);
    const [realRoot, realFile] = await Promise.all([realpath(this.schemaRoot), realpath(absolute)]);
    if (!isWithin(realRoot, realFile)) throw new Error(`Resolved schema path escapes root: ${absolute}`);
    return absolute;
  }

  async load(path) {
    const absolute = await this.assertReadableSchemaPath(path);
    if (!this.cache.has(absolute)) {
      const document = parseJsonStrict(await readFile(absolute, "utf8"));
      validateSchemaDefinition(document, `schema(${absolute})`, true);
      this.cache.set(absolute, document);
    }
    return this.cache.get(absolute);
  }

  async assertRefClosure(schema, document, schemaPath, visited = new WeakSet()) {
    if (schema === true || schema === false) return;
    if (!isObject(schema) || visited.has(schema)) return;
    visited.add(schema);

    if (schema.$ref !== undefined) {
      const target = await this.resolveRef(schema.$ref, document, schemaPath);
      await this.assertRefClosure(target.schema, target.document, target.path, visited);
    }
    for (const keyword of SINGLE_SUBSCHEMA_KEYWORDS) {
      if (schema[keyword] !== undefined) await this.assertRefClosure(schema[keyword], document, schemaPath, visited);
    }
    for (const keyword of ARRAY_SUBSCHEMA_KEYWORDS) {
      for (const child of schema[keyword] ?? []) await this.assertRefClosure(child, document, schemaPath, visited);
    }
    for (const keyword of MAP_SUBSCHEMA_KEYWORDS) {
      for (const child of Object.values(schema[keyword] ?? {})) await this.assertRefClosure(child, document, schemaPath, visited);
    }
  }

  async resolveRef(refValue, currentSchema, currentPath) {
    validateRefSyntax(refValue, "$ref");
    if (refValue.startsWith("#")) {
      const schema = pointerGet(currentSchema, refValue);
      validateSchemaDefinition(schema, `resolved $ref ${JSON.stringify(refValue)}`, schema === currentSchema);
      return { schema, document: currentSchema, path: currentPath };
    }

    const hashIndex = refValue.indexOf("#");
    const filePart = hashIndex >= 0 ? refValue.slice(0, hashIndex) : refValue;
    const fragment = hashIndex >= 0 ? refValue.slice(hashIndex + 1) : "";
    const targetPath = resolve(dirname(currentPath), filePart);
    const document = await this.load(targetPath);
    if (currentSchema.$id !== undefined) {
      const expectedId = new URL(filePart, currentSchema.$id).href;
      if (document.$id === undefined || new URL(document.$id).href !== expectedId) {
        throw new Error(`Local $ref target $id does not match ${expectedId}: ${refValue}`);
      }
    }
    const schema = fragment ? pointerGet(document, `#${fragment}`) : document;
    validateSchemaDefinition(schema, `resolved $ref ${JSON.stringify(refValue)}`, schema === document);
    return { schema, document, path: targetPath };
  }
}

async function validateNode(value, schema, context, path = "$", errors = []) {
  if (schema === true) return errors;
  if (schema === false) { errors.push(`${path} is forbidden by a false schema`); return errors; }
  if (!isObject(schema)) return errors;

  if (schema.$ref !== undefined) {
    const activeReferences = context.activeReferences;
    const referenceKey = `${context.schemaPath}\0${schema.$ref}\0${path}`;
    if (!activeReferences.has(referenceKey)) {
      activeReferences.add(referenceKey);
      try {
        const target = await context.loader.resolveRef(schema.$ref, context.document, context.schemaPath);
        await validateNode(value, target.schema, { ...context, document: target.document, schemaPath: target.path }, path, errors);
      } finally {
        activeReferences.delete(referenceKey);
      }
    }
  }

  if (schema.allOf) {
    for (const sub of schema.allOf) await validateNode(value, sub, context, path, errors);
  }
  if (schema.anyOf) {
    const results = [];
    for (const sub of schema.anyOf) {
      const branch = [];
      await validateNode(value, sub, context, path, branch);
      results.push(branch);
    }
    if (!results.some((branch) => branch.length === 0)) errors.push(`${path} must match at least one anyOf branch`);
  }
  if (schema.oneOf) {
    let matches = 0;
    for (const sub of schema.oneOf) {
      const branch = [];
      await validateNode(value, sub, context, path, branch);
      if (branch.length === 0) matches += 1;
    }
    if (matches !== 1) errors.push(`${path} must match exactly one oneOf branch (matched ${matches})`);
  }
  if (schema.not) {
    const branch = [];
    await validateNode(value, schema.not, context, path, branch);
    if (branch.length === 0) errors.push(`${path} must not match the forbidden schema`);
  }
  if (schema.if) {
    const conditionErrors = [];
    await validateNode(value, schema.if, context, path, conditionErrors);
    if (conditionErrors.length === 0 && schema.then) await validateNode(value, schema.then, context, path, errors);
    if (conditionErrors.length > 0 && schema.else) await validateNode(value, schema.else, context, path, errors);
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
        await validateNode(value[index], schema.prefixItems[index], context, `${path}[${index}]`, errors);
      }
    }
    if (schema.items !== undefined) {
      const start = Array.isArray(schema.prefixItems) ? schema.prefixItems.length : 0;
      for (let index = start; index < value.length; index += 1) {
        await validateNode(value[index], schema.items, context, `${path}[${index}]`, errors);
      }
    }
    if (schema.contains !== undefined) {
      let matches = 0;
      for (let index = 0; index < value.length; index += 1) {
        const branch = [];
        await validateNode(value[index], schema.contains, context, `${path}[${index}]`, branch);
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
      if (propertyMatched) await validateNode(child, properties[key], context, `${path}.${key}`, errors);

      const patternMatches = schema.patternProperties
        ? Object.entries(schema.patternProperties).filter(([pattern]) => new RegExp(pattern).test(key))
        : [];
      for (const [, sub] of patternMatches) await validateNode(child, sub, context, `${path}.${key}`, errors);

      if (!propertyMatched && patternMatches.length === 0) {
        if (schema.additionalProperties === false) errors.push(`${path}.${key} is not allowed`);
        else if (isObject(schema.additionalProperties) || typeof schema.additionalProperties === "boolean") {
          await validateNode(child, schema.additionalProperties, context, `${path}.${key}`, errors);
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

function validatePromptProjectionPlanSemantics(payload, errors) {
  if (!isObject(payload)) return;
  const checks = Array.isArray(payload.compatibilityChecks) ? payload.compatibilityChecks.filter(isObject) : [];
  const rightsChecks = checks.filter((check) => check.checkId === "check.rights-licensing");
  const blockers = checks.filter((check) => check.status === "block" || check.status === "unknown");

  if (rightsChecks.length !== 1) {
    errors.push("$.compatibilityChecks must contain exactly one check.rights-licensing check");
  }

  const expectedNoBlockers = blockers.length === 0;
  if (isObject(payload.validation) && payload.validation.noBlockingCompatibilityIssue !== expectedNoBlockers) {
    errors.push(`$.validation.noBlockingCompatibilityIssue must equal ${expectedNoBlockers} for the recorded compatibility checks`);
  }

  const handoff = isObject(payload.manualHandoff) ? payload.manualHandoff : {};
  const rootReady = payload.status === "ready_for_human";
  const handoffReady = handoff.status === "ready";
  if (rootReady !== handoffReady) {
    errors.push("$.status and $.manualHandoff.status must enter readiness together");
  }

  if (rootReady || handoffReady) {
    if (blockers.length > 0) errors.push("$.compatibilityChecks contains a blocking or unknown check for a ready handoff");
    if (rightsChecks[0]?.status !== "pass") errors.push("$.compatibilityChecks check.rights-licensing must pass before handoff readiness");
    const hiddenDefaults = Array.isArray(handoff.hiddenDefaultChecks) ? handoff.hiddenDefaultChecks : [];
    if (hiddenDefaults.some((check) => isObject(check) && check.status === "blocked")) {
      errors.push("$.manualHandoff.hiddenDefaultChecks contains a blocked setting for a ready handoff");
    }
  }
}

function validateCapabilityResolutionPlanSemantics(payload, errors) {
  if (!isObject(payload)) return;
  const requirements = Array.isArray(payload.request?.requirements) ? payload.request.requirements.filter(isObject) : [];
  const candidates = Array.isArray(payload.candidates) ? payload.candidates.filter(isObject) : [];
  const requirementById = new Map();

  for (const [index, requirement] of requirements.entries()) {
    if (typeof requirement.requirementId !== "string") continue;
    if (requirementById.has(requirement.requirementId)) {
      errors.push(`$.request.requirements[${index}].requirementId duplicates ${requirement.requirementId}`);
    } else {
      requirementById.set(requirement.requirementId, requirement);
    }
  }

  const candidateById = new Map();
  for (const [candidateIndex, candidate] of candidates.entries()) {
    if (typeof candidate.candidateId === "string") {
      if (candidateById.has(candidate.candidateId)) errors.push(`$.candidates[${candidateIndex}].candidateId duplicates ${candidate.candidateId}`);
      else candidateById.set(candidate.candidateId, candidate);
    }

    const results = Array.isArray(candidate.capabilityResults) ? candidate.capabilityResults.filter(isObject) : [];
    const resultByRequirement = new Map();
    for (const [resultIndex, result] of results.entries()) {
      const resultPath = `$.candidates[${candidateIndex}].capabilityResults[${resultIndex}]`;
      if (typeof result.requirementId === "string") {
        if (resultByRequirement.has(result.requirementId)) errors.push(`${resultPath}.requirementId duplicates ${result.requirementId}`);
        else resultByRequirement.set(result.requirementId, result);
      }
      const requirement = requirementById.get(result.requirementId);
      if (!requirement) errors.push(`${resultPath}.requirementId does not match a requested requirement`);
      else if (result.capabilityId !== requirement.capabilityId) errors.push(`${resultPath}.capabilityId does not match the requested capability`);
      if (result.support === "unknown" && result.status === "pass") errors.push(`${resultPath} cannot pass unknown support`);
      if (result.support === "unsupported" && result.status !== "fail") errors.push(`${resultPath} must fail unsupported support`);
    }

    for (const [requirementId, requirement] of requirementById) {
      const result = resultByRequirement.get(requirementId);
      if (!result) {
        errors.push(`$.candidates[${candidateIndex}].capabilityResults is missing ${requirementId}`);
        continue;
      }
      if (["eligible", "selected"].includes(candidate.status) && requirement.level === "hard" && (result.support !== "strong" || result.status !== "pass")) {
        errors.push(`$.candidates[${candidateIndex}] cannot be ${candidate.status} because hard requirement ${requirementId} is not strongly supported and passing`);
      }
      if (requirement.level === "hard" && (result.support === "unsupported" || result.status === "fail") && candidate.status !== "blocked") {
        errors.push(`$.candidates[${candidateIndex}] must be blocked for failed hard requirement ${requirementId}`);
      }
    }

    if (Array.isArray(candidate.hardFailures) && candidate.hardFailures.length > 0 && candidate.status !== "blocked") {
      errors.push(`$.candidates[${candidateIndex}] must be blocked when hardFailures is nonempty`);
    }
  }

  const selection = isObject(payload.selection) ? payload.selection : {};
  if (typeof payload.status === "string" && typeof selection.status === "string" && payload.status !== selection.status) {
    errors.push("$.status must match $.selection.status");
  }

  const selectedCandidates = candidates.filter((candidate) => candidate.status === "selected");
  if (payload.status === "selected") {
    if (selectedCandidates.length !== 1) errors.push("$.candidates must contain exactly one selected candidate");
    const selectedCandidate = selectedCandidates[0];
    if (selectedCandidate) {
      if (selection.selectedCandidateId !== selectedCandidate.candidateId) errors.push("$.selection.selectedCandidateId must identify the selected candidate");
      if (!isObject(selection.selectedCapabilityProfileRef) || !isObject(selectedCandidate.capabilityProfileRef) || !deepEqual(selection.selectedCapabilityProfileRef, selectedCandidate.capabilityProfileRef)) {
        errors.push("$.selection.selectedCapabilityProfileRef must equal the selected candidate profile reference");
      }
    }
  } else {
    if (selectedCandidates.length > 0) errors.push("$.candidates cannot mark a candidate selected unless the plan is selected");
    if (selection.selectedCandidateId !== null) errors.push("$.selection.selectedCandidateId must be null unless the plan is selected");
    if (selection.selectedCapabilityProfileRef !== null) errors.push("$.selection.selectedCapabilityProfileRef must be null unless the plan is selected");
  }
  for (const id of Array.isArray(payload.explanation?.fallbackCandidateIds) ? payload.explanation.fallbackCandidateIds : []) {
    const fallback = candidateById.get(id);
    if (!fallback) errors.push(`$.explanation.fallbackCandidateIds references unknown candidate ${id}`);
    else if (["blocked", "selected"].includes(fallback.status)) errors.push(`$.explanation.fallbackCandidateIds cannot include ${fallback.status} candidate ${id}`);
  }
}

function validateShotCompilerPlanSemantics(payload, errors, contracts) {
  if (!isObject(contracts?.routes) || contracts.skill !== "cineweave-director") {
    errors.push("$ ShotCompilerPlan semantic validation requires the matching contracts.json route authority");
    return;
  }
  const objects = (value) => Array.isArray(value) ? value.filter(isObject) : [];
  const indexBy = (items, key, path, ordered = false) => {
    const result = new Map();
    let previous = 0;
    for (const [index, item] of items.entries()) {
      if (result.has(item[key])) errors.push(`${path}[${index}].${key} duplicates ${item[key]}`);
      result.set(item[key], item);
      if (ordered && (!Number.isInteger(item.order) || item.order <= previous)) errors.push(`${path}[${index}].order must be strictly increasing`);
      previous = item.order;
    }
    return result;
  };
  const parameters = indexBy(objects(payload.parameterValues), "parameterId", "$.parameterValues");
  const bindings = indexBy(objects(payload.resolvedBindings), "slotId", "$.resolvedBindings");
  const upstream = objects(payload.upstreamRefs);
  const availableRefs = [...upstream, ...[...bindings.values()].flatMap((binding) => objects(binding.refs))];
  const handoffs = objects(payload.handoffs);
  indexBy(handoffs, "handoffId", "$.handoffs", true);
  const owns = (target, owner, path) => {
    if (!isObject(target)) return;
    if (target.ownerRoute !== owner) errors.push(`${path}.ownerRoute must match its enclosing owner`);
    if (!contracts.routes[owner]?.produces?.includes(target.contractKind)) errors.push(`${path}.contractKind is not owned by ${owner}`);
  };
  const sourceExists = (type, id, path) => {
    if (type === "parameter" && !parameters.has(id)) errors.push(`${path} references unknown parameter ${id}`);
    if (type === "binding_slot" && !bindings.has(id)) errors.push(`${path} references unknown binding slot ${id}`);
    if (type === "upstream_ref" && upstream.filter((ref) => ref.id === id).length !== 1) errors.push(`${path} must identify one unambiguous upstream ref ${id}`);
  };
  const assignmentMatches = (target, type, id) => handoffs.some((handoff) =>
    handoff.contractKind === target?.contractKind && handoff.ownerRoute === target?.ownerRoute && handoff.route === target?.route
    && objects(handoff.fieldAssignments).some((assignment) => assignment.targetPath === target?.fieldPath && assignment.sourceType === type && assignment.sourceId === id));

  for (const [index, binding] of objects(payload.resolvedBindings).entries()) {
    if (binding.source === "asset_alias" && (!binding.alias || !isObject(payload.assetAliasRegistryRef))) errors.push(`$.resolvedBindings[${index}] alias resolution requires an alias and exact registry ref`);
    if (binding.source === "exact_ref" && binding.alias !== undefined) errors.push(`$.resolvedBindings[${index}] exact_ref cannot claim an alias source`);
  }
  for (const [index, handoff] of handoffs.entries()) {
    const path = `$.handoffs[${index}]`;
    owns(handoff, handoff.ownerRoute, path);
    const dependencies = objects(handoff.dependencyRefs);
    for (const ref of dependencies) {
      if (!availableRefs.some((available) => deepEqual(available, ref))) errors.push(`${path}.dependencyRefs contains an undeclared or stale input ref ${ref.id}`);
    }
    const assignedPaths = new Set();
    for (const assignment of objects(handoff.fieldAssignments)) {
      if (assignedPaths.has(assignment.targetPath)) errors.push(`${path}.fieldAssignments duplicates target ${assignment.targetPath}`);
      assignedPaths.add(assignment.targetPath);
      sourceExists(assignment.sourceType, assignment.sourceId, `${path}.fieldAssignments`);
      const sourceRefs = assignment.sourceType === "binding_slot" ? objects(bindings.get(assignment.sourceId)?.refs)
        : assignment.sourceType === "upstream_ref" ? upstream.filter((ref) => ref.id === assignment.sourceId) : [];
      for (const ref of sourceRefs) {
        if (!dependencies.some((dependency) => deepEqual(dependency, ref))) errors.push(`${path}.dependencyRefs must retain exact source ref ${ref.id}`);
      }
    }
  }
  const groups = objects(payload.controlSurface?.groups);
  indexBy(groups, "groupId", "$.controlSurface.groups", true);
  const controls = groups.flatMap((group) => objects(group.controls));
  indexBy(controls, "controlId", "$.controlSurface.controls");
  for (const group of groups) for (const control of objects(group.controls)) {
    const path = `$.controlSurface.controls[${control.controlId}]`;
    owns(control.target, control.ownerRoute, path);
    sourceExists("parameter", control.parameterId, path);
    if (parameters.has(control.parameterId) && !deepEqual(control.value, parameters.get(control.parameterId).value)) errors.push(`${path}.value must equal its resolved parameter value`);
    if (control.domain !== group.domain) errors.push(`${path}.domain must match its group`);
    if (!assignmentMatches(control.target, "parameter", control.parameterId)) errors.push(`${path} requires a matching planned field assignment`);
  }
  const steps = objects(payload.compileTrace?.steps);
  indexBy(steps, "stepId", "$.compileTrace.steps", true);
  for (const [index, step] of steps.entries()) {
    const path = `$.compileTrace.steps[${index}]`;
    owns(step.target, step.ownerRoute, path);
    sourceExists(step.source?.type, step.source?.id, path);
    if (step.operation !== "validate" && !assignmentMatches(step.target, step.source?.type, step.source?.id)) errors.push(`${path} requires a matching planned field assignment`);
  }
}

function validateWorkflowPlanSemantics(payload, errors, contracts) {
  if (!isObject(payload)) return;
  if (!isObject(contracts?.routes) || !Array.isArray(contracts?.contractKinds)) {
    errors.push("$ semantic validation requires the matching contracts.json route authority");
    return;
  }
  if (contracts.skill !== "cineweave-director") {
    errors.push("$ semantic validation requires CineWeave contracts.json route authority");
  }

  const steps = Array.isArray(payload.steps) ? payload.steps.filter(isObject) : [];
  const stepById = new Map();
  for (const [index, step] of steps.entries()) {
    if (typeof step.stepId !== "string") continue;
    if (stepById.has(step.stepId)) errors.push(`$.steps[${index}].stepId duplicates ${step.stepId}`);
    else stepById.set(step.stepId, step);
    if (step.status === "blocked" && (typeof step.blockReason !== "string" || step.blockReason.length === 0)) {
      errors.push(`$.steps[${index}].blockReason is required for a blocked step`);
    }
    if (step.status !== "blocked" && step.blockReason !== undefined) {
      errors.push(`$.steps[${index}].blockReason is only valid for a blocked step`);
    }
  }

  for (const [index, step] of steps.entries()) {
    const dependencies = Array.isArray(step.dependsOn) ? step.dependsOn : [];
    for (const dependency of dependencies) {
      if (!stepById.has(dependency)) errors.push(`$.steps[${index}].dependsOn references missing step ${dependency}`);
      if (dependency === step.stepId) errors.push(`$.steps[${index}].dependsOn cannot reference itself`);
      const dependencyStatus = stepById.get(dependency)?.status;
      if (["in_progress", "ready", "complete"].includes(step.status) && dependencyStatus !== undefined && !["complete", "skipped"].includes(dependencyStatus)) {
        errors.push(`$.steps[${index}] cannot be ${step.status} while dependency ${dependency} is ${dependencyStatus}`);
      }
    }
  }

  const currentGate = isObject(payload.currentGate) ? payload.currentGate : {};
  const blockedSteps = steps.filter((step) => step.status === "blocked");
  const hasBlockedState = blockedSteps.length > 0 || currentGate.status === "blocked";
  if (currentGate.type === "none" && currentGate.status !== "satisfied") {
    errors.push("$.currentGate with type none must be satisfied");
  }
  if (hasBlockedState && payload.status !== "blocked") {
    errors.push("$.status must be blocked while a step or the current gate is blocked");
  }
  if (payload.status === "blocked" && !hasBlockedState) {
    errors.push("$.status cannot be blocked without a blocked step or current gate");
  }
  if (["complete", "archived"].includes(payload.status)) {
    const nonTerminalSteps = steps.filter((step) => !["complete", "skipped"].includes(step.status));
    if (nonTerminalSteps.length > 0) errors.push(`$.status ${payload.status} requires every step to be complete or skipped`);
    if (currentGate.type !== "none" || currentGate.status !== "satisfied") {
      errors.push(`$.status ${payload.status} requires a satisfied currentGate of type none`);
    }
  }

  let hasCycle = false;
  const visitState = new Map();
  const visit = (stepId, stack = []) => {
    const state = visitState.get(stepId) ?? 0;
    if (state === 1) {
      hasCycle = true;
      errors.push(`$.steps dependencies contain a cycle: ${[...stack, stepId].join(" -> ")}`);
      return;
    }
    if (state === 2) return;
    visitState.set(stepId, 1);
    const step = stepById.get(stepId);
    for (const dependency of step?.dependsOn ?? []) if (stepById.has(dependency)) visit(dependency, [...stack, stepId]);
    visitState.set(stepId, 2);
  };
  for (const stepId of stepById.keys()) visit(stepId);

  const knownKinds = new Set(contracts.contractKinds);
  const producersByKind = new Map();
  for (const [index, step] of steps.entries()) {
    const ownedKinds = new Set(contracts.routes[step.route]?.produces ?? []);
    if (!Object.hasOwn(contracts.routes, step.route)) errors.push(`$.steps[${index}].route is not declared by contracts.json`);
    for (const kind of step.inputKinds ?? []) {
      if (!knownKinds.has(kind)) errors.push(`$.steps[${index}].inputKinds contains undeclared contract kind ${kind}`);
    }
    for (const kind of step.outputKinds ?? []) {
      if (!knownKinds.has(kind)) errors.push(`$.steps[${index}].outputKinds contains undeclared contract kind ${kind}`);
      if (!ownedKinds.has(kind)) errors.push(`$.steps[${index}].outputKinds assigns ${kind} to non-owning route ${step.route}`);
      if (step.status !== "skipped") {
        if (!producersByKind.has(kind)) producersByKind.set(kind, []);
        producersByKind.get(kind).push(step.stepId);
      }
    }
  }

  if (!hasCycle) {
    const ancestorMemo = new Map();
    const ancestorsOf = (stepId) => {
      if (ancestorMemo.has(stepId)) return ancestorMemo.get(stepId);
      const ancestors = new Set();
      ancestorMemo.set(stepId, ancestors);
      for (const dependency of stepById.get(stepId)?.dependsOn ?? []) {
        if (!stepById.has(dependency)) continue;
        ancestors.add(dependency);
        if (stepById.get(dependency)?.status === "skipped") continue;
        for (const ancestor of ancestorsOf(dependency)) ancestors.add(ancestor);
      }
      return ancestors;
    };

    for (const [index, step] of steps.entries()) {
      const ancestors = ancestorsOf(step.stepId);
      for (const kind of step.inputKinds ?? []) {
        if (kind === "cineweave_codex_creative_brief" && payload.creativeBriefRef?.kind === kind) continue;
        const producers = producersByKind.get(kind) ?? [];
        if (producers.length === 0) {
          errors.push(`$.steps[${index}].inputKinds consumes ${kind} without an exact root binding or non-skipped in-plan producer`);
        } else if (!producers.some((producerId) => ancestors.has(producerId))) {
          errors.push(`$.steps[${index}].inputKinds consumes ${kind} without depending on an in-plan producer`);
        }
      }
    }
  }

  for (const [index, deliverable] of (payload.deliverables ?? []).entries()) {
    if (!isObject(deliverable)) continue;
    const ownedKinds = new Set(contracts.routes[deliverable.route]?.produces ?? []);
    if (!knownKinds.has(deliverable.kind)) errors.push(`$.deliverables[${index}].kind is not declared by contracts.json`);
    if (!ownedKinds.has(deliverable.kind)) errors.push(`$.deliverables[${index}] assigns ${deliverable.kind} to non-owning route ${deliverable.route}`);
    if (isObject(deliverable.artifactRef) && deliverable.artifactRef.kind !== deliverable.kind) {
      errors.push(`$.deliverables[${index}].artifactRef.kind must match the deliverable kind`);
    }
    if (!isObject(deliverable.artifactRef)) {
      const producerIds = producersByKind.get(deliverable.kind) ?? [];
      if (!producerIds.some((stepId) => stepById.get(stepId)?.route === deliverable.route)) {
        errors.push(`$.deliverables[${index}] has no in-plan producer and no exact artifactRef`);
      }
    }
  }
}

function validatePerformanceTimelineSemantics(payload, errors) {
  const phases = Array.isArray(payload.phases) ? payload.phases : [];
  const ids = new Set();
  let previousEnd = 0;
  for (const [index, phase] of phases.entries()) {
    if (!isObject(phase)) continue;
    const label = `$.phases[${index}]`;
    if (ids.has(phase.phaseId)) errors.push(`${label}.phaseId must be unique`);
    ids.add(phase.phaseId);
    const { startSeconds, endSeconds } = phase;
    if (typeof startSeconds !== "number" || typeof endSeconds !== "number") continue;
    if (startSeconds >= endSeconds) errors.push(`${label} must have positive duration`);
    if (startSeconds < previousEnd) errors.push(`${label} must be ordered and non-overlapping`);
    if (endSeconds > payload.durationSeconds) errors.push(`${label} exceeds durationSeconds`);
    previousEnd = endSeconds;
  }
}

function validateTemporalSpecSemantics(payload, errors) {
  // Tracks may overlap or associate the same event ID across different arrays.
  // Only each track's own event IDs, order and inclusive time bounds are checked.
  for (const field of ["focusTimeline", "actionTimeline", "dynamicLighting"]) {
    const events = Array.isArray(payload[field]) ? payload[field] : [];
    const ids = new Set();
    let previousTime = 0;
    for (const [index, event] of events.entries()) {
      if (!isObject(event)) continue;
      const label = `$.${field}[${index}]`;
      if (typeof event.eventId === "string") {
        if (ids.has(event.eventId)) errors.push(`${label}.eventId must be unique within ${field}`);
        ids.add(event.eventId);
      }
      if (!Number.isFinite(event.timeSeconds)) continue;
      if (event.timeSeconds < previousTime) errors.push(`${label}.timeSeconds must be non-decreasing within ${field}`);
      if (event.timeSeconds < 0 || event.timeSeconds > payload.durationSeconds) {
        errors.push(`${label}.timeSeconds must be within 0..durationSeconds inclusive`);
      }
      previousTime = event.timeSeconds;
    }
  }
}

function validateSequenceRhythmSpecSemantics(payload, errors) {
  const timebase = payload.timebase ?? {};
  if (Number.isSafeInteger(timebase.numerator) && timebase.numerator > 0
      && Number.isSafeInteger(timebase.denominator) && timebase.denominator > 0) {
    let a = timebase.numerator;
    let b = timebase.denominator;
    while (b !== 0) [a, b] = [b, a % b];
    if (a !== 1) errors.push("$.timebase numerator/denominator must be reduced to lowest terms");
  }

  const policy = payload.shotDurationPolicy ?? {};
  if (Number.isSafeInteger(policy.minimumFrames) && Number.isSafeInteger(policy.preferredFrames)
      && Number.isSafeInteger(policy.maximumFrames)
      && !(policy.minimumFrames <= policy.preferredFrames && policy.preferredFrames <= policy.maximumFrames)) {
    errors.push("$.shotDurationPolicy must satisfy minimumFrames <= preferredFrames <= maximumFrames");
  }

  const windows = Array.isArray(payload.shotWindows) ? payload.shotWindows : [];
  const windowById = new Map();
  let previousOrder = 0;
  let previousEnd = -1;
  for (const [index, window] of windows.entries()) {
    if (!isObject(window)) continue;
    const label = `$.shotWindows[${index}]`;
    if (typeof window.shotId === "string") {
      if (windowById.has(window.shotId)) errors.push(`${label}.shotId must be unique`);
      else windowById.set(window.shotId, { window, index });
    }
    if (Number.isSafeInteger(window.order)) {
      if (window.order <= previousOrder) errors.push(`${label}.order must be strictly increasing`);
      previousOrder = window.order;
    }
    if (!Number.isSafeInteger(window.startFrame) || !Number.isSafeInteger(window.endFrame)) continue;
    if (window.startFrame > window.endFrame) errors.push(`${label}.startFrame must not exceed endFrame (inclusive window)`);
    if (index === 0 && window.startFrame !== 0) errors.push(`${label}.startFrame must begin at zero`);
    if (index > 0 && window.startFrame <= previousEnd) errors.push(`${label}.startFrame must follow ordered, non-overlapping windows`);
    else if (index > 0 && window.startFrame !== previousEnd + 1) errors.push(`${label}.startFrame must equal the preceding endFrame + 1 for continuous inclusive windows`);
    // Preferred length expresses a choice; only the declared minimum and maximum
    // constrain a window. Inclusive indexing makes start === end one valid frame.
    const length = window.endFrame - window.startFrame + 1;
    if (length > 0 && Number.isSafeInteger(policy.minimumFrames) && Number.isSafeInteger(policy.maximumFrames)
        && (length < policy.minimumFrames || length > policy.maximumFrames)) {
      errors.push(`${label} inclusive duration must be within shotDurationPolicy minimumFrames..maximumFrames`);
    }
    previousEnd = window.endFrame;
  }

  const phases = Array.isArray(payload.tempoPhases) ? payload.tempoPhases : [];
  const phaseIds = new Set();
  const coveredShotIds = new Set();
  previousOrder = 0;
  for (const [index, phase] of phases.entries()) {
    if (!isObject(phase)) continue;
    const label = `$.tempoPhases[${index}]`;
    if (typeof phase.phaseId === "string") {
      if (phaseIds.has(phase.phaseId)) errors.push(`${label}.phaseId must be unique`);
      phaseIds.add(phase.phaseId);
    }
    if (Number.isSafeInteger(phase.order)) {
      if (phase.order <= previousOrder) errors.push(`${label}.order must be strictly increasing`);
      previousOrder = phase.order;
    }
    for (const [shotIndex, shotId] of (Array.isArray(phase.shotIds) ? phase.shotIds : []).entries()) {
      if (!windowById.has(shotId)) errors.push(`${label}.shotIds[${shotIndex}] references a missing shotWindow ${shotId}`);
      else coveredShotIds.add(shotId);
    }
  }
  for (const [shotId, { index }] of windowById) {
    if (!coveredShotIds.has(shotId)) errors.push(`$.shotWindows[${index}].shotId must be covered by a tempoPhase`);
  }

  for (const [index, point] of (Array.isArray(payload.breathingPoints) ? payload.breathingPoints : []).entries()) {
    if (!isObject(point)) continue;
    const label = `$.breathingPoints[${index}]`;
    const entry = windowById.get(point.shotId);
    if (!entry) errors.push(`${label}.shotId references a missing shotWindow ${point.shotId}`);
    else if (Number.isSafeInteger(point.frame)
        && (point.frame < entry.window.startFrame || point.frame > entry.window.endFrame)) {
      errors.push(`${label}.frame must be within its shotWindow inclusive bounds`);
    }
  }

  for (const [index, transition] of (Array.isArray(payload.transitions) ? payload.transitions : []).entries()) {
    if (!isObject(transition)) continue;
    const label = `$.transitions[${index}]`;
    const from = windowById.get(transition.fromShotId);
    const to = windowById.get(transition.toShotId);
    if (!from) errors.push(`${label}.fromShotId references a missing shotWindow ${transition.fromShotId}`);
    if (!to) errors.push(`${label}.toShotId references a missing shotWindow ${transition.toShotId}`);
    if (from && to && to.index !== from.index + 1) errors.push(`${label} must connect distinct, forward-adjacent shotWindows`);
  }
}

async function validateSequenceRhythmContext(payload, artifacts, loader, errors, unverified) {
  const ref = payload.storyboardRef;
  const coverageLabel = "$.validation.storyboardShotsCovered";
  const unavailable = (reason) => unverified.push(`${coverageLabel}: ${reason}`);
  const matches = findExactRegistryMatches(ref, artifacts);
  if (matches.length !== 1) {
    unavailable("exact storyboard registry binding unavailable or ambiguous; only local phase/window closure was checked");
    if (matches.length > 1) errors.push("$.storyboardRef: ambiguous registry binding");
    return;
  }
  const document = matches[0].document;
  if (!isObject(document) || document.kind !== ref.kind || sha256Bytes(canonicalize(document)) !== ref.contentHash) {
    errors.push("$.storyboardRef: document kind or JCS content hash does not match the exact reference");
    unavailable("the supplied storyboard identity/hash could not be verified");
    return;
  }
  if (document.storyboardId !== ref.id || document.version !== ref.version) {
    errors.push("$.storyboardRef: document storyboardId or version does not match the exact reference");
    unavailable("the supplied storyboard identity/version could not be verified");
    return;
  }

  // Require the actual contract body, rather than trusting a matching-hash summary
  // or its validation booleans. RepairPlan retains its existing context behavior.
  const schemaPath = resolve(dirname(loader.rootSchemaPath), "storyboard-output.schema.json");
  const schema = await loader.load(schemaPath);
  await loader.assertRefClosure(schema, schema, schemaPath);
  const upstreamErrors = [];
  await validateNode(document, schema, { loader, document: schema, schemaPath, activeReferences: new Set() }, "$", upstreamErrors);
  if (upstreamErrors.length) {
    errors.push(...upstreamErrors.map((error) => `$.storyboardRef: upstream document ${error}`));
    unavailable("the supplied storyboard contract body is invalid");
    return;
  }

  const shotIds = document.shots.map((shot) => shot.shotId);
  if (new Set(shotIds).size !== shotIds.length || document.shots.some((shot, index) => shot.order !== index + 1)) {
    errors.push("$.storyboardRef: upstream shots must have unique shotId values and contiguous ordered entries");
    unavailable("the supplied storyboard shot list is ambiguous or unordered");
    return;
  }
  const windowIds = payload.shotWindows.map((window) => window.shotId);
  if (!sameStringSet(windowIds, shotIds)) {
    errors.push("$.shotWindows must cover every exact storyboard shot once, with no missing or extra shots");
  } else if (windowIds.some((shotId, index) => shotId !== shotIds[index])) {
    errors.push("$.shotWindows order must match the exact storyboard shot order");
  }
}

function validateCreativeReviewSemantics(payload, errors) {
  if (!isObject(payload)) return;
  const evidence = Array.isArray(payload.evidence) ? payload.evidence.filter(isObject) : [];
  const findings = Array.isArray(payload.findings) ? payload.findings.filter(isObject) : [];
  const evidenceById = new Map();
  const findingById = new Map();
  const isAccessibleEvidence = (item) => isObject(item?.observationRef) && ["visible", "declared"].includes(item.basis);
  const isVisibleEvidence = (item) => isObject(item?.observationRef) && item.basis === "visible";

  for (const [index, item] of evidence.entries()) {
    if (typeof item.evidenceId !== "string") continue;
    if (evidenceById.has(item.evidenceId)) errors.push(`$.evidence[${index}].evidenceId duplicates ${item.evidenceId}`);
    else evidenceById.set(item.evidenceId, item);
  }
  for (const [index, finding] of findings.entries()) {
    if (typeof finding.findingId === "string") {
      if (findingById.has(finding.findingId)) errors.push(`$.findings[${index}].findingId duplicates ${finding.findingId}`);
      else findingById.set(finding.findingId, finding);
    }
    const evidenceIds = Array.isArray(finding.evidenceIds) ? finding.evidenceIds : [];
    for (const evidenceId of evidenceIds) {
      if (!evidenceById.has(evidenceId)) errors.push(`$.findings[${index}].evidenceIds references missing evidence ${evidenceId}`);
    }
    if (payload.status === "planned" && finding.status !== "unknown") {
      errors.push(`$.findings[${index}].status must remain unknown while the review is planned`);
    }
    if (payload.status === "completed" && finding.status !== "not_applicable" && evidenceIds.length === 0) {
      errors.push(`$.findings[${index}].evidenceIds must bind completed findings to actual evidence`);
    }
    const citedEvidence = evidenceIds.map((id) => evidenceById.get(id)).filter(Boolean);
    const hasGroundedEvidence = citedEvidence.some(isAccessibleEvidence);
    if (["pass", "warn", "fail"].includes(finding.status) && !hasGroundedEvidence) {
      errors.push(`$.findings[${index}].status cannot be ${finding.status} without an accessible visible or declared observation`);
    }
  }

  const blockingFindingIds = findings
    .filter((finding) => finding.severity === "blocking" && !["pass", "not_applicable"].includes(finding.status))
    .map((finding) => finding.findingId)
    .filter((id) => typeof id === "string");
  const decision = isObject(payload.decision) ? payload.decision : {};
  if (!sameStringSet(decision.blockingFindingIds, blockingFindingIds)) {
    errors.push("$.decision.blockingFindingIds must exactly identify every non-passing blocking finding");
  }

  const applicableFindings = findings.filter((finding) => finding.status !== "not_applicable");
  const hasVisibleApplicableFinding = applicableFindings.some((finding) => {
    const evidenceIds = Array.isArray(finding.evidenceIds) ? finding.evidenceIds : [];
    return evidenceIds.some((id) => isVisibleEvidence(evidenceById.get(id)));
  });
  const hasUnknown = applicableFindings.some((finding) => finding.status === "unknown");
  const hasFailure = applicableFindings.some((finding) => finding.status === "fail");
  const hasWarning = applicableFindings.some((finding) => finding.status === "warn");
  const humanReviewStatus = payload.humanReview?.status;
  const humanReviewComplete = humanReviewStatus === "completed";
  if (payload.status === "completed" && !hasVisibleApplicableFinding) {
    errors.push("$.status cannot be completed without visible evidence bound to an applicable finding");
  }
  if (payload.status === "in_review" && !["planned", "in_progress"].includes(humanReviewStatus)) {
    errors.push("$.humanReview.status must be planned or in_progress while the review is in_review");
  }

  const expectedMayAdvance = payload.status === "completed"
    && humanReviewComplete
    && hasVisibleApplicableFinding
    && !hasUnknown
    && !hasFailure
    && blockingFindingIds.length === 0;
  if (decision.mayAdvance !== expectedMayAdvance) {
    errors.push(`$.decision.mayAdvance must equal ${expectedMayAdvance} for the recorded review state`);
  }

  if (payload.status === "planned") {
    if (decision.overallStatus !== "planned") errors.push("$.decision.overallStatus must be planned while the review is planned");
    if (decision.nextAction !== "collect_evidence") errors.push("$.decision.nextAction must collect_evidence while the review is planned");
  } else if (["in_review", "completed"].includes(payload.status)) {
    const expectedOverallStatus = !hasVisibleApplicableFinding || hasUnknown
      ? "blocked"
      : hasFailure || blockingFindingIds.length > 0
        ? "fail"
        : hasWarning
          ? "warn"
          : "pass";
    if (decision.overallStatus !== expectedOverallStatus) {
      errors.push(`$.decision.overallStatus must equal ${expectedOverallStatus} for the recorded findings and evidence`);
    }

    const expectedNextAction = !hasVisibleApplicableFinding || hasUnknown
      ? "collect_evidence"
      : payload.status === "in_review"
        ? "conduct_human_review"
        : hasFailure || blockingFindingIds.length > 0
          ? "repair"
          : "retain_candidate";
    if (decision.nextAction !== expectedNextAction) {
      errors.push(`$.decision.nextAction must equal ${expectedNextAction} for the recorded review state`);
    }
  }
}

function validateRepairPlanSemantics(payload, errors) {
  const gate = payload.humanGate?.status;
  if (payload.status === "approved" && gate !== "approved") errors.push("$.humanGate.status must be approved for an approved repair");
  if (payload.status === "rejected" && gate !== "rejected") errors.push("$.humanGate.status must be rejected for a rejected repair");
  if (gate === "rejected" && !["rejected", "superseded"].includes(payload.status)) errors.push("$.status must be rejected or superseded when the human gate is rejected");
  const path = payload.change?.targetPath;
  if (typeof path === "string" && (!path.startsWith("/") || /~(?:[^01]|$)/u.test(path))) errors.push("$.change.targetPath must be a non-root RFC6901 JSON pointer");
  const ids = (Array.isArray(payload.acceptanceChecks) ? payload.acceptanceChecks : []).map((check) => check?.checkId);
  if (new Set(ids).size !== ids.length) errors.push("$.acceptanceChecks must have unique checkId values");
}

// The supplied registry binds exact refs to documents; hashes use JCS UTF-8,
// independently of the raw-byte distribution index. This does not prove media.
function validateRepairContext(payload, artifacts, errors, unverified) {
  const resolveRef = (ref, label) => {
    const matches = findExactRegistryMatches(ref, artifacts);
    if (matches.length !== 1) {
      unverified.push(`${label}: exact registry binding unavailable or ambiguous`);
      if (matches.length > 1) errors.push(`${label}: ambiguous registry binding`);
      return null;
    }
    const document = matches[0].document;
    if (!isObject(document) || document.kind !== ref.kind || sha256Bytes(canonicalize(document)) !== ref.contentHash) {
      errors.push(`${label}: document kind or JCS content hash does not match the exact reference`);
      return null;
    }
    if (document.version !== undefined && document.version !== ref.version) errors.push(`${label}: document version mismatch`);
    return document;
  };
  const review = resolveRef(payload.sourceReviewRef, "sourceReviewRef");
  const target = resolveRef(payload.targetRef, "targetRef");
  if (review) {
    if (review.reviewId !== payload.sourceReviewRef.id) errors.push("sourceReviewRef: review ID mismatch");
    if (review.status !== "completed") errors.push("sourceReviewRef: repair requires a completed source review");
    const findings = (Array.isArray(review.findings) ? review.findings : []).filter((item) => item?.findingId === payload.findingId);
    if (findings.length !== 1) errors.push("$.findingId must resolve to exactly one source review finding");
    else {
      const finding = findings[0];
      if (!["warn", "fail"].includes(finding.status)) errors.push("$.findingId must identify a warn or fail finding");
      if (finding.domain !== payload.domain) errors.push("$.domain must match the source finding owner");
    }
    if (!(Array.isArray(review.targetRefs) ? review.targetRefs : []).some((ref) => deepEqual(ref, payload.targetRef))) unverified.push("targetRef: upstream repair target relationship to reviewed targets needs domain review");
  }
  if (target) {
    try { pointerGet(target, `#${payload.change.targetPath}`); }
    catch { errors.push("$.change.targetPath does not resolve in the supplied target document"); }
  }
  unverified.push("Observed media, preservation of passing dimensions, registry identity authority, and repair success require evidence review");
}

// Beat order describes the supplied presentation order, not story chronology.
// Keep gaps and flashbacks legal; never reorder or infer missing material.
function validateWritingBeatOrder(beats, errors) {
  if (!Array.isArray(beats)) return;
  let previousOrder;
  beats.forEach((beat, index) => {
    if (!isObject(beat) || !Number.isInteger(beat.order)) return;
    if (previousOrder !== undefined && beat.order <= previousOrder) {
      errors.push(`$.beats[${index}].order must be strictly increasing in presentation order; gaps are allowed`);
    }
    previousOrder = beat.order;
  });
}

function validateScriptSceneSemantics(payload, errors, unverified) {
  const participantIds = new Set();
  for (const [index, participant] of (Array.isArray(payload.participants) ? payload.participants : []).entries()) {
    if (!isObject(participant) || typeof participant.participantId !== "string") continue;
    if (participantIds.has(participant.participantId)) errors.push(`$.participants[${index}].participantId must be unique within participants`);
    participantIds.add(participant.participantId);
  }
  const beatRefs = new Set();
  for (const [index, ref] of (Array.isArray(payload.beatRefs) ? payload.beatRefs : []).entries()) {
    if (beatRefs.has(ref)) errors.push(`$.beatRefs[${index}] must be unique within beatRefs`);
    beatRefs.add(ref);
  }
  validateWritingBeatOrder(payload.beats, errors);
  for (const [index, beat] of (Array.isArray(payload.beats) ? payload.beats : []).entries()) {
    if (!isObject(beat)) continue;
    const hasDialogue = typeof beat.dialogue === "string" && beat.dialogue.trim().length > 0;
    const hasSpeaker = typeof beat.speakerId === "string" && beat.speakerId.trim().length > 0;
    if (beat.speakerId !== undefined && !participantIds.has(beat.speakerId)) {
      errors.push(`$.beats[${index}].speakerId must identify a declared participant`);
    }
    if (beat.type === "dialogue") {
      if (!hasDialogue) errors.push(`$.beats[${index}].dialogue must contain nonblank text for a dialogue beat`);
      if (!hasSpeaker) errors.push(`$.beats[${index}].speakerId is required for a dialogue beat`);
    } else if (hasDialogue && beat.speakerId === undefined) {
      // Legacy mixed action/decision beats may contain dialogue without a speaker.
      // Preserve compatibility while making the unresolved attribution explicit.
      unverified.push(`$.beats[${index}].speakerId: dialogue in a non-dialogue beat has no declared speaker; attribution requires source review and was not inferred`);
    }
  }
}

function validateBeatSheetSemantics(payload, errors) {
  const beatIds = new Set();
  validateWritingBeatOrder(payload.beats, errors);
  for (const [index, beat] of (Array.isArray(payload.beats) ? payload.beats : []).entries()) {
    if (!isObject(beat) || typeof beat.beatId !== "string") continue;
    if (beatIds.has(beat.beatId)) errors.push(`$.beats[${index}].beatId must be unique within beats`);
    beatIds.add(beat.beatId);
  }
  for (const [index, item] of (Array.isArray(payload.setupPayoffs) ? payload.setupPayoffs : []).entries()) {
    if (!isObject(item)) continue;
    for (const field of ["setupBeatId", "payoffBeatId"]) {
      if (!beatIds.has(item[field])) errors.push(`$.setupPayoffs[${index}].${field} must identify an existing beat`);
    }
  }
}

function validateContractSemantics(payload, schema, errors, contracts, unverified) {
  const schemaKind = schema?.properties?.kind?.const;
  if (!isObject(payload) || payload.kind !== schemaKind) return;
  if (schemaKind === "cineweave_codex_script_scene") validateScriptSceneSemantics(payload, errors, unverified);
  if (schemaKind === "cineweave_codex_beat_sheet") validateBeatSheetSemantics(payload, errors);
  if (["cineweave_codex_script_scene", "cineweave_codex_beat_sheet"].includes(schemaKind)) {
    unverified.push("Literary quality, character knowledge, causal logic, spatial coherence, and preservation of locked wording require reading the full text and authoritative sources; local structural checks do not verify them");
  }
  if (schemaKind === "cineweave_codex_prompt_projection_plan") validatePromptProjectionPlanSemantics(payload, errors);
  if (schemaKind === "cineweave_codex_capability_resolution_plan") validateCapabilityResolutionPlanSemantics(payload, errors);
  if (schemaKind === "cineweave_codex_shot_compiler_plan") validateShotCompilerPlanSemantics(payload, errors, contracts);
  if (schemaKind === "cineweave_codex_workflow_plan") validateWorkflowPlanSemantics(payload, errors, contracts);
  if (schemaKind === "cineweave_codex_performance_timeline") validatePerformanceTimelineSemantics(payload, errors);
  if (schemaKind === "cineweave_codex_temporal_spec") validateTemporalSpecSemantics(payload, errors);
  if (schemaKind === "cineweave_codex_sequence_rhythm_spec") validateSequenceRhythmSpecSemantics(payload, errors);
  if (schemaKind === "cineweave_codex_creative_review") validateCreativeReviewSemantics(payload, errors);
  if (schemaKind === "cineweave_codex_repair_plan") validateRepairPlanSemantics(payload, errors);
}

async function loadMatchingContracts(schemaPath) {
  const absoluteSchema = resolve(schemaPath);
  const skillRoot = resolve(dirname(absoluteSchema), "..", "..", "..");
  const resourcesDirectory = resolve(skillRoot, "resources");
  const contractsDirectory = resolve(resourcesDirectory, "contracts");
  const schemaDirectory = resolve(contractsDirectory, "schemas");
  const contractsPath = resolve(skillRoot, "contracts.json");
  for (const directory of [skillRoot, resourcesDirectory, contractsDirectory, schemaDirectory]) {
    const stat = await lstat(directory);
    if (!stat.isDirectory() || stat.isSymbolicLink()) {
      throw new Error(`WorkflowPlan release path must use regular non-link directories: ${directory}`);
    }
  }
  const [realSchema, realSchemaDirectory, realSkillRoot] = await Promise.all([
    realpath(absoluteSchema),
    realpath(schemaDirectory),
    realpath(skillRoot),
  ]);
  const expectedRealSchemaDirectory = resolve(realSkillRoot, "resources", "contracts", "schemas");
  if (realSchemaDirectory !== expectedRealSchemaDirectory || dirname(realSchema) !== realSchemaDirectory) {
    throw new Error(`WorkflowPlan schema is not physically inside its CineWeave release schema directory: ${absoluteSchema}`);
  }
  const stat = await lstat(contractsPath);
  if (!stat.isFile() || stat.isSymbolicLink()) throw new Error(`Matching contracts.json must be a regular non-link file: ${contractsPath}`);
  const realContracts = await realpath(contractsPath);
  if (dirname(realContracts) !== realSkillRoot) throw new Error(`Matching contracts.json escapes the CineWeave release root: ${contractsPath}`);
  if (!contractsCache.has(realContracts)) contractsCache.set(realContracts, parseJsonStrict(await readFile(realContracts, "utf8")));
  return contractsCache.get(realContracts);
}

// Source schemas come from the existing release index. Validate structure only:
// recursively validating contexts would require an unbounded registry graph.
async function validateContextStructure(ref, source, loader) {
  const indexPath = resolve(dirname(loader.rootSchemaPath), "..", "index.json");
  const errors = [];
  try {
    const stat = await lstat(indexPath);
    if (!stat.isFile() || stat.isSymbolicLink()) return { valid: false, errors: ["matching contract index must be a regular non-link file"] };
    const index = parseJsonStrict(await readFile(indexPath, "utf8"));
    const entries = Array.isArray(index.contracts) ? index.contracts.filter((entry) => entry.kind === ref.kind) : [];
    if (index.skill !== "cineweave-director" || entries.length !== 1) return { valid: false, errors: ["source kind must resolve uniquely in the matching contract index"] };
    const schemaPath = resolve(dirname(indexPath), entries[0].schema);
    const schema = await loader.load(schemaPath);
    await loader.assertRefClosure(schema, schema, schemaPath);
    if (schema.properties?.kind?.const !== ref.kind) return { valid: false, errors: ["source schema kind does not match the exact reference"] };
    await validateNode(source, schema, { loader, document: schema, schemaPath, activeReferences: new Set() }, "$", errors);
  } catch (error) {
    errors.push(`source contract structure could not be verified: ${error.message}`);
  }
  return { valid: errors.length === 0, errors };
}

async function validateProjectionContext(payload, artifacts, validateStructure) {
  const errors = [], unverified = [];
  const claimsReadyRights = payload.status === "ready_for_human" || payload.manualHandoff.status === "ready"
    || payload.compatibilityChecks.some((check) => check.checkId === "check.rights-licensing" && check.status === "pass");
  const sources = [
    [payload.sourcePromptRef, "$.sourcePromptRef"],
    [payload.capabilityProfileRef, "$.capabilityProfileRef"],
    [payload.licenseProfileRef, "$.licenseProfileRef"],
  ];
  if (payload.capabilityResolutionPlanRef) sources.push([payload.capabilityResolutionPlanRef, "$.capabilityResolutionPlanRef", "resolutionPlanId"]);
  for (const [ref, label, idField] of sources) {
    const result = await resolveExactArtifact(ref, { artifacts, validateStructure, label, ...(idField ? { idField } : {}) });
    errors.push(...result.errors); unverified.push(...result.unverified);
    if (label === "$.licenseProfileRef" && result.status === "resolved" && claimsReadyRights
        && (["blocked", "expired"].includes(result.document.status) || result.document.assetRights.generationUse === "prohibited")) {
      errors.push(`${label}: blocked/expired source license or assetRights.generationUse=prohibited cannot support a ready handoff or a passing rights check`);
    }
  }
  for (const [index, binding] of payload.referenceBindings.entries()) {
    const label = `$.referenceBindings[${index}].sourceObservationRef`;
    const result = await resolveExactArtifact(binding.sourceObservationRef, { artifacts, validateStructure, label });
    errors.push(...result.errors); unverified.push(...result.unverified);
    if (result.status === "resolved" && result.document.role !== binding.role) errors.push(`$.referenceBindings[${index}].role must match the exact source observation role`);
    if (result.status === "resolved" && result.document.rightsGate.status === "blocked" && claimsReadyRights) {
      errors.push(`${label}: source rightsGate is blocked and cannot support a ready handoff or a passing rights check`);
    }
  }
  unverified.push("Source registry authority, current provider/account support, actual rights and preservation of adapted creative intent require evidence review");
  return { errors, unverified };
}

export async function validatePayload(schemaPath, payload, options = {}) {
  canonicalize(payload);
  const absoluteSchema = resolve(schemaPath);
  const loader = new SchemaLoader(absoluteSchema);
  const document = await loader.load(absoluteSchema);
  await loader.assertRefClosure(document, document, absoluteSchema);
  const errors = [];
  await validateNode(payload, document, {
    loader,
    document,
    schemaPath: absoluteSchema,
    activeReferences: new Set(),
  }, "$", errors);
  if(errors.length===0 && document.$id==='https://cineweave.dev/contracts/studio-director-input.schema.json') { try { validateStudioInput(payload,{projectId:options.projectId??payload.project_id}); } catch(e) { errors.push(e.code??e.message); } }
  if(errors.length===0 && document.$id==='https://cineweave.dev/contracts/studio-shot-task.schema.json') { try { validateStudioTask(payload); } catch(e) { errors.push(e.code??e.message); } }
  const schemaKind = document?.properties?.kind?.const;
  const contracts = options.contracts ?? (["cineweave_codex_workflow_plan", "cineweave_codex_shot_compiler_plan"].includes(schemaKind) ? await loadMatchingContracts(absoluteSchema) : null);
  const unverified = [];
  validateContractSemantics(payload, document, errors, contracts, unverified);
  if (schemaKind === "cineweave_codex_prompt_projection_plan" && errors.length === 0) {
    const integrity = validateProjectionIntegrity(payload);
    errors.push(...integrity.errors); unverified.push(...integrity.unverified);
  }
  if (["cineweave_codex_prompt_projection_plan", "cineweave_codex_capability_resolution_plan", "cineweave_codex_shot_compiler_plan"].includes(schemaKind) && errors.length === 0) {
    const validateStructure = (ref, source) => validateContextStructure(ref, source, loader);
    const result = schemaKind === "cineweave_codex_prompt_projection_plan"
      ? await validateProjectionContext(payload, options.artifacts, validateStructure)
      : schemaKind === "cineweave_codex_capability_resolution_plan"
        ? await validateCapabilityResolutionContext(payload, { artifacts: options.artifacts, validateStructure })
        : await validateShotCompilerContext(payload, { artifacts: options.artifacts, validateStructure });
    errors.push(...result.errors); unverified.push(...result.unverified);
  }
  if (schemaKind === "cineweave_codex_repair_plan" && errors.length === 0) {
    if (options.artifacts !== undefined && !Array.isArray(options.artifacts)) errors.push("artifacts must be an array of exact ref/document bindings");
    else validateRepairContext(payload, options.artifacts ?? [], errors, unverified);
  }
  if (schemaKind === "cineweave_codex_sequence_rhythm_spec" && errors.length === 0) {
    if (options.artifacts !== undefined && !Array.isArray(options.artifacts)) errors.push("artifacts must be an array of exact ref/document bindings");
    else await validateSequenceRhythmContext(payload, options.artifacts ?? [], loader, errors, unverified);
  }
  return { valid: errors.length === 0, errors, unverified, schema: document.$id || absoluteSchema, payload };
}

export async function validateDocument(schemaPath, payloadPath, options = {}) {
  const payload = parseJsonStrict(await readFile(resolve(payloadPath), "utf8"));
  return validatePayload(schemaPath, payload, options);
}

async function main() {
  const [, , schemaPath, payloadPath, flag, registryPath, ...extra] = process.argv;
  if (!schemaPath || !payloadPath || extra.length || (flag !== undefined && (flag !== "--artifacts" || !registryPath))) {
    usage();
    process.exitCode = 2;
    return;
  }
  const options = registryPath ? { artifacts: parseJsonStrict(await readFile(resolve(registryPath), "utf8")) } : {};
  const result = await validateDocument(schemaPath, payloadPath, options);
  if (!result.valid) {
    console.error(JSON.stringify({ valid: false, messageZh: "契约校验未通过，请按 errors 中的字段位置修正；原始诊断保留。", errors: result.errors, unverified: result.unverified }, null, 2));
    process.exitCode = 2;
    return;
  }
  console.log(JSON.stringify({ valid: true, messageZh: result.unverified.length ? "契约校验通过，仍有未核验事项；不能据此认定媒体或权利通过。" : "契约校验通过；不代表媒体、权利或执行成功。", schema: result.schema, payload: resolve(payloadPath), unverified: result.unverified }, null, 2));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error("无法完成契约校验，原始诊断：\n" + (error instanceof Error ? error.stack || error.message : String(error)));
    process.exitCode = 2;
  });
}

/** Validate director-authored design against existing contracts and explicit
 * Studio-instance links. This does not infer performance or inspect media. */
export async function validateStudioShotDesign(task, {shotId,currentInput,bindings=[]}={}) {
 const errors=[],unverified=['Source authenticity requires authenticated Studio retrieval.','Identity and costume visual adherence require media inspection.','No image, video or audio has been generated.'];
 try{
  validateStudioTask(task);
  if(!checkTaskFreshness(task,currentInput).valid)throw Error('SOURCE_STALE');
  const shot=task.shots.find(x=>x.shotId===shotId);
  if(!shot?.design)throw Error('SHOT_DESIGN_REQUIRED');
  // A modern frozen shot's explicit cast is authoritative for that shot, not
  // the whole scene. Legacy shots without an explicit cast retain scene scope.
  const frozenCast=task.sourceInput.structure?.shots.find(s=>s.id===shotId)?.content.spec?.cast;
  const allowedShotCast=Array.isArray(frozenCast)?new Set(frozenCast):null;
  const root=resolve(scriptDirectory,'../skills/cineweave-director/resources/contracts/schemas');
  const checks=[['shot-spec',shot.design]];const seen=new Set(),linked=[];
  for(const entry of bindings){
   const cast=task.sourceRefs.cast.find(x=>x.instance.id===entry.studioInstanceId);
   if(!cast||seen.has(entry.studioInstanceId))throw Error('CAST_BINDING_SCOPE_MISMATCH');
   if(allowedShotCast&&!allowedShotCast.has(entry.studioInstanceId))throw Error('SHOT_CAST_BINDING_SCOPE_MISMATCH');
   seen.add(entry.studioInstanceId);
   const {document,characterSpec,appearanceState,revision}=entry;
   if(!Number.isSafeInteger(revision)||revision<1)throw Error('BINDING_REVISION_REQUIRED');
   checks.push(['character-binding',document],['character-spec',characterSpec],['character-appearance-state',appearanceState]);
   const ch={characterId:characterSpec.characterId,version:characterSpec.version,contentHash:sha256Bytes(canonicalize(characterSpec))};
   const ap={appearanceStateId:appearanceState.appearanceStateId,version:appearanceState.version,contentHash:sha256Bytes(canonicalize(appearanceState))};
   if(!deepEqual(document.characterSpecRef,ch)||!deepEqual(appearanceState.characterSpecRef,ch)||!deepEqual(document.appearanceStateRef,ap))throw Error('DIRECTOR_REFERENCE_MISMATCH');
   const anchors=new Set(characterSpec.identityCore.immutableAnchors.map(x=>x.anchorId));
   if(document.activeAnchorIds.some(x=>!anchors.has(x)))throw Error('IDENTITY_ANCHOR_MISMATCH');
   const ref={kind:'character_binding',id:document.bindingId,version:revision,contentHash:sha256Bytes(canonicalize(document))};
   if(!shot.design.bindings.characters.some(x=>deepEqual(x,ref)))throw Error('SHOT_BINDING_REFERENCE_MISMATCH');
   linked.push({studioInstanceId:entry.studioInstanceId,sourceFingerprint:task.sourceFingerprint,studio:structuredClone(cast),director:ref,characterSpecRef:ch,appearanceStateRef:ap});
  }
  if(allowedShotCast&&seen.size!==allowedShotCast.size)throw Error('SHOT_CAST_BINDINGS_INCOMPLETE');
  if(bindings.length!==shot.design.bindings.characters.length)throw Error('UNRESOLVED_SHOT_CHARACTER_BINDINGS');
  for(const [name,payload] of checks){const r=await validatePayload(resolve(root,name+'.schema.json'),payload);errors.push(...r.errors.map(e=>name+': '+e));unverified.push(...r.unverified);}
  return {valid:errors.length===0,errors,unverified,sourceBindings:linked,taskId:task.taskId,taskRevision:task.revision,sourceFingerprint:task.sourceFingerprint,shotId,shotRevision:shot.revision,designSha256:shot.designSha256,generationStatus:'NOT_EXECUTED',productionReady:false};
 }catch(e){return {valid:false,errors:[...errors,e.code??e.message],unverified,sourceBindings:[],generationStatus:'NOT_EXECUTED',productionReady:false};}
}

/** A previous structural validation is scoped to one exact task/shot revision.
 * It never upgrades approval or establishes transport authority. */
export function isStudioShotValidationCurrent(task, result, {currentInput}={}) {
 try {
  validateStudioTask(task);
  if(!checkTaskFreshness(task,currentInput).valid)return false;
  const shot=task.shots.find(x=>x.shotId===result?.shotId);
  return result?.valid===true && result.taskId===task.taskId && result.taskRevision===task.revision && Boolean(shot) && result.sourceFingerprint===task.sourceFingerprint && result.shotRevision===shot.revision && result.designSha256===shot.designSha256;
 } catch { return false; }
}
