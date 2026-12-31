import { createHash } from "node:crypto";

import { canonicalize } from "../skills/cineweave-director/scripts/parse-json.mjs";
export { canonicalize, parseJsonStrict } from "../skills/cineweave-director/scripts/parse-json.mjs";

export function sha256Canonical(value) {
  return `sha256:${createHash("sha256").update(canonicalize(value), "utf8").digest("hex")}`;
}

export function sha256Bytes(value) {
  return `sha256:${createHash("sha256").update(value).digest("hex")}`;
}
