#!/usr/bin/env node
/** 只读检查非规范视频工作表，不联网、不处理媒体、不调用供应商。 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseJsonStrict } from "./parse-json.mjs";
import { validateAudioReturns } from "./check-audio-returns.mjs";

export const FORMAT = "cineweave-video-workbook/v1";
export const NODE_TAGS = Object.freeze({
  brief: ["项目", "目标", "约束"],
  storyboard: ["分镜", "时间线", "衔接"],
  character_image: ["主体", "外观", "构图", "光线", "质感"],
  scene_image: ["场景", "空间", "构图", "光线", "材质"],
  prop_image: ["主体", "形制", "材质", "构图", "光线"],
  reference_map: ["参考", "排除"],
  first_frame: ["参考", "首帧", "构图", "光线"],
  last_frame: ["参考", "尾帧", "构图", "光线"],
  video_t2v: ["起态", "动作", "运镜", "终态", "时长", "剪辑余量"],
  video_i2v: ["参考", "首帧", "动作", "运镜", "终态", "时长", "剪辑余量"],
  video_flf: ["参考", "首帧", "尾帧", "动作", "运镜", "时长", "剪辑余量"],
  video_reference: ["参考", "起态", "动作", "运镜", "终态", "时长", "剪辑余量"],
  video_extend: ["参考", "延长边界", "动作", "运镜", "终态", "时长", "剪辑余量"],
  video_edit: ["参考", "修改范围", "保留", "验收"],
  dialogue: ["台词", "声线", "语气", "情绪", "时间线"],
  sound: ["音效", "空间", "时间线"],
  edit: ["时间线", "衔接", "字幕"],
  review: ["证据", "验收"],
});
const COMMON = ["节点", "目标", "约束"];
export const TAGS = new Set([...COMMON, ...Object.values(NODE_TAGS).flat(),
  "情绪", "表情", "眼神", "表演", "特效", "环境", "声音", "对白", "台词",
  "声线", "语气", "节奏", "字幕", "平台", "模式", "景别", "焦点", "身份",
  "服装", "发型", "妆容", "画幅", "排除", "保留", "验收", "版本"]);
export const ROLES = new Set(["identity", "appearance", "costume", "scene", "prop", "style",
  "first_frame", "last_frame", "storyboard", "performance", "camera", "voice", "audio_timing", "vfx", "source_clip"]);
const VIDEO_MODES = Object.freeze({ video_t2v: "t2v", video_i2v: "i2v", video_flf: "first_last",
  video_reference: "multimodal", video_extend: "extend", video_edit: "video_edit" });
const TRACKS = new Set(["subject", "camera", "focus", "environment", "light", "vfx", "dialogue", "sound", "edit"]);
const issue = (code, message, nodeId = null) => ({ code, message, nodeId });
const own = (x, k) => Object.hasOwn(x, k);
const plain = (x) => x !== null && typeof x === "object" && !Array.isArray(x);
const record = (x) => plain(x) && [Object.prototype, null].includes(Object.getPrototypeOf(x));
const text = (x) => typeof x === "string" && x.trim().length > 0;
const integer = (x, positive = false) => Number.isSafeInteger(x) && (positive ? x > 0 : x >= 0);
// Calendar validity only; a well-formed declaration is not external evidence.
function calendarDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/u.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return year > 0 && month >= 1 && month <= 12 && day >= 1 && day <= days[month - 1];
}
const sumSafe = (numbers) => numbers.reduce((a, b) => a + BigInt(b), 0n);
function safeNumber(n) {
  if (n > BigInt(Number.MAX_SAFE_INTEGER) || n < 0n) throw new Error("Arithmetic result is outside the safe integer range");
  return Number(n);
}
const ceilDiv = (a, b) => (a + b - 1n) / b;
export function escapeTagText(s) {
  if (typeof s !== "string") throw new TypeError("Tag text must be a string");
  return s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}
function decode(s) { return s.replace(/&(amp|lt|gt);/gu, (_, e) => ({ amp: "&", lt: "<", gt: ">" }[e])); }
export function parseTaggedPrompt(prompt) {
  const errors = [], values = Object.create(null);
  if (!text(prompt)) return { values, errors: [issue("EMPTY_PROMPT", "A tagged prompt is required")] };
  const pattern = /<([^<>\s/]+)>([^<>]*)<\/\1>/gu;
  let cursor = 0, match;
  while ((match = pattern.exec(prompt)) !== null) {
    if (prompt.slice(cursor, match.index).trim()) errors.push(issue("TAG_SYNTAX", "Unwrapped text, nested tags, or mismatched tag pairs"));
    const [, tag, body] = match;
    if (!TAGS.has(tag)) errors.push(issue("UNKNOWN_TAG", `Unknown worksheet tag: ${tag}`));
    if (own(values, tag)) errors.push(issue("DUPLICATE_TAG", `Repeated tag: ${tag}; combine its entries in one block`));
    if (!body.trim()) errors.push(issue("EMPTY_TAG", `Empty tag: ${tag}`));
    if (/&(?!amp;|lt;|gt;)/u.test(body)) errors.push(issue("TAG_ESCAPE", `Escape literal ampersands in ${tag}`));
    values[tag] = decode(body);
    cursor = pattern.lastIndex;
  }
  if (prompt.slice(cursor).trim()) errors.push(issue("TAG_SYNTAX", "Unwrapped or malformed trailing text"));
  return { values, errors };
}
/** 保留所有标签内容的审阅预览，不是供应商载荷。 */
export function plainTextPreview(prompt) {
  const parsed = parseTaggedPrompt(prompt);
  if (parsed.errors.length) throw new Error(parsed.errors.map((e) => e.code).join(", "));
  return Object.entries(parsed.values).map(([k, v]) => `${k}：${v}`).join("\n");
}
/** 输入区间使用声明的有理数时基与左闭右开帧边界。 */
export function planTiming(timing, frameRate, durationPolicy = null) {
  const errors = [], warnings = [];
  if (!plain(frameRate) || !integer(frameRate.numerator, true) || !integer(frameRate.denominator, true))
    return { valid: false, errors: [issue("FRAME_RATE", "Use positive integer numerator/denominator")], warnings };
  if (!plain(timing) || !["editFrames", "headFrames", "tailFrames"].every((k) => integer(timing[k], k === "editFrames")))
    return { valid: false, errors: [issue("TIMING_FIELDS", "Positive editFrames and nonnegative integer headFrames/tailFrames are required")], warnings };
  try {
    const n = BigInt(frameRate.numerator), d = BigInt(frameRate.denominator);
    const required = sumSafe([timing.headFrames, timing.editFrames, timing.tailFrames]);
    const requiredFrames = safeNumber(required);
    const requiredDurationMs = safeNumber(ceilDiv(required * d * 1000n, n));
    const result = { valid: true, errors, warnings, requiredFrames, requiredDurationMs,
      editWindow: [timing.headFrames, safeNumber(sumSafe([timing.headFrames, timing.editFrames]))],
      selectedDurationMs: null, plannedFrameCapacity: null, extraTailFrames: null,
      durationSelection: "unresolved", capabilityVerified: false };
    if (durationPolicy === null || durationPolicy === undefined || durationPolicy.status === "unknown") {
      warnings.push(issue("DURATION_UNKNOWN", "Supply the selected model/surface duration policy; no duration was invented"));
      return result;
    }
    if (!plain(durationPolicy) || !["documented", "user_supplied", "fixture"].includes(durationPolicy.status)) {
      errors.push(issue("DURATION_POLICY", "Invalid duration-policy declaration")); return { ...result, valid: false };
    }
    if (!text(durationPolicy.source) || !calendarDate(durationPolicy.checkedAt)) {
      errors.push(issue("DURATION_EVIDENCE", "A source and dated check declaration are required")); return { ...result, valid: false };
    }
    const hasList = own(durationPolicy, "allowedMs"), hasRange = own(durationPolicy, "rangeMs");
    if (hasList === hasRange) {
      errors.push(issue("DURATION_POLICY", "Supply exactly one of allowedMs or rangeMs")); return { ...result, valid: false };
    }
    let selected = null;
    if (hasList) {
      const list = durationPolicy.allowedMs;
      if (!Array.isArray(list) || !list.length || !list.every((v) => integer(v, true)) || new Set(list).size !== list.length) {
        errors.push(issue("DURATION_POLICY", "allowedMs must contain unique positive integer milliseconds"));
        return { ...result, valid: false };
      }
      selected = [...list].sort((a, b) => a - b).find((v) => BigInt(v) * n >= required * d * 1000n) ?? null;
    } else {
      const r = durationPolicy.rangeMs;
      if (!plain(r) || !["min", "max", "step"].every((k) => integer(r[k], true)) || r.max < r.min) {
        errors.push(issue("DURATION_POLICY", "rangeMs needs positive min/max/step and max >= min"));
        return { ...result, valid: false };
      }
      const base = BigInt(r.min), step = BigInt(r.step), need = BigInt(requiredDurationMs);
      const candidate = base + (need <= base ? 0n : ceilDiv(need - base, step)) * step;
      if (candidate <= BigInt(r.max)) selected = safeNumber(candidate);
    }
    if (selected === null) {
      errors.push(issue("DURATION_NO_FIT", "No supported duration contains the required handles and edit window; do not clamp or speed up dialogue"));
      return { ...result, valid: false, durationSelection: "no_fit" };
    }
    const capacity = safeNumber(BigInt(selected) * n / (d * 1000n));
    const extra = capacity - requiredFrames;
    if (extra > timing.editFrames / 2) warnings.push(issue("LARGE_PADDING", "Rounding adds more than half the edit duration; review another supported duration/mode or redesign"));
    warnings.push(issue("CAPABILITY_UNVERIFIED", "Arithmetic uses a supplied policy; this utility does not verify its source or account controls"));
    return { ...result, selectedDurationMs: selected, plannedFrameCapacity: capacity, extraTailFrames: extra,
      durationSelection: "selected_from_declaration", policyStatus: durationPolicy.status };
  } catch (error) { return { valid: false, errors: [issue("ARITHMETIC_RANGE", error.message)], warnings }; }
}

// 同帧开口保留原表顺序。ID 和说话人只用于核对，不作为口播正文。
function spokenTurns(cues) {
  return cues.filter(c => plain(c) && c.track === "dialogue")
    .sort((a,b) => (integer(a.startFrame) ? a.startFrame : Infinity) - (integer(b.startFrame) ? b.startFrame : Infinity));
}

export function projectDialogue(cues) {
  const seen = new Set();
  const dialogueProjection = spokenTurns(cues).map(c => {
    if (!text(c.id) || seen.has(c.id) || !text(c.speaker) || !integer(c.startFrame) ||
        !text(c.authoritativeText) || c.text !== c.authoritativeText) {
      throw new TypeError("每句须有唯一 ID、说话人、起帧和与权威原文一致的台词。");
    }
    seen.add(c.id);
    return { cueId: c.id, speaker: c.speaker, text: c.authoritativeText };
  });
  const body = dialogueProjection.map(row => row.speaker + "：" + row.text).join("\n");
  return { dialogueProjection, body, tag: body ? "<台词>" + escapeTagText(body) + "</台词>" : "" };
}

function checkDialogue(node, speech, body, errors, pending) {
  const fail = (code, message) => errors.push(issue(code, message, node.id));
  if (own(node, "dialogueProjection")) {
    let projected;
    try { projected = projectDialogue(speech); }
    catch (error) { fail("DIALOGUE_PROJECTION", error.message); return; }
    const rows = node.dialogueProjection, expected = projected.dialogueProjection;
    if (!Array.isArray(rows) || rows.length !== expected.length || expected.some(({cueId,speaker,text}, i) =>
      !record(rows[i]) || Object.keys(rows[i]).length !== 3 || rows[i].cueId !== cueId ||
      rows[i].speaker !== speaker || rows[i].text !== text)) {
      fail("DIALOGUE_PROJECTION", "按起帧核对每句 cueId、说话人和准确台词，不能漏句、错序或重复使用同一条。");
    }
    if ((body ?? "") !== projected.body) fail("DIALOGUE_TAG", "台词标签与逐句投射不一致。");
    return;
  }
  if (!speech.length) {
    if (body !== undefined) pending.push(issue("DIALOGUE_AUTHORITY", "标签有台词，尚无对应的逐句声明。", node.id));
    return;
  }
  if (body === undefined) { fail("DIALOGUE_TAG", "缺少台词标签。"); return; }
  // 兼容旧稿的裸句及「说话人：原文」。只接受完整的行，不从长句中截取匹配。
  const rows = speech.length === 1 ? [body] : body.split(/\r?\n/u);
  if (rows.length !== speech.length) {
    fail("DIALOGUE_TAG", "台词条数与对白声明不一致；含换行的多句请使用 dialogueProjection。"); return;
  }
  const speakers = new Set(speech.map(c => c.speaker));
  speech.forEach((cue, i) => {
    const row = rows[i];
    if (row === cue.text) {
      if (speakers.size > 1) pending.push(issue("DIALOGUE_SPEAKER_UNVERIFIED", `${cue.id} 缺少说话人标签。`, node.id));
      return;
    }
    const labeled = /^([^：:\r\n]+)[：:][ \t]?([\s\S]*)$/u.exec(row);
    if (!labeled || labeled[2] !== cue.text || (speakers.has(labeled[1]) && labeled[1] !== cue.speaker)) {
      fail("DIALOGUE_TAG", `第 ${i+1} 句与 ${cue.id} 的说话人或准确台词不一致。`);
    } else if (labeled[1] !== cue.speaker) {
      pending.push(issue("DIALOGUE_SPEAKER_UNVERIFIED", `${cue.id} 的旧稿称呼和说话人标识尚未核对。`, node.id));
    }
  });
}

/** 仅当节点同时声明成片位置时核对两种时间坐标。单独的生成计划不要求排片。 */
function checkCut(node, timing, errors, pending) {
  if (!own(node,"editMapping") && (!own(node,"shotId") || (!own(node,"startFrame") && !own(node,"endFrame")))) return null;
  const fail = (code, message) => errors.push(issue(code, message, node.id));
  const {shotId,startFrame,endFrame,editMapping} = node;
  if (!text(shotId) || !integer(startFrame) || !integer(endFrame,true) || endFrame <= startFrame) {
    fail("CUT_RANGE", "成片位置须有镜号和完整的正时长整数帧区间。"); return null;
  }
  if (!timing?.valid || !timing.editWindow) {
    if (own(node,"editMapping")) fail("EDIT_MAPPING", "裁切或变速须先提供有效 timing。");
    return null;
  }
  const [a, b] = timing.editWindow;
  let start = a, end = b;
  if (own(node,"editMapping")) {
    const range = editMapping?.sourceRange;
    if (!record(editMapping) || Object.keys(editMapping).length !== 2 || !["trim","retime"].includes(editMapping.mode) ||
        !record(range) || Object.keys(range).length !== 2 || !integer(range.startFrame) || !integer(range.durationFrames,true) ||
        range.startFrame < a || range.durationFrames > b - range.startFrame) {
      fail("EDIT_MAPPING", `${shotId} 的 sourceRange 必须位于可用剪辑窗口内，mode 仅支持 trim 或 retime。`);
      return null;
    }
    start = range.startFrame; end = start + range.durationFrames;
  }
  if (editMapping?.mode === "retime") {
    pending.push(issue("RETIME_REVIEW", `${shotId} 声画与变速后的同步须另行复查。`, node.id));
  } else if (end - start !== endFrame - startFrame) {
    fail("EDIT_DURATION_MISMATCH", `${shotId} 源采用 ${end-start} 帧，成片 ${endFrame-startFrame} 帧。请核对明确裁切或变速。`);
  }
  return {shotId, startFrame, endFrame, sourceWindow:[start,end], mode:editMapping?.mode ?? "direct"};
}

export function validateVideoWorkbook(book, options = {}) {
  const errors = [], warnings = [], pending = [], nodeResults = [];
  const add = (list, code, message, id = null) => list.push(issue(code, message, id));
  const validOptions = record(options), evaluationDate = validOptions ? options.evaluationDate : undefined;
  if (!validOptions) add(errors, "EVALUATION_OPTIONS", "Optional evaluation context must be a record with an optional evaluationDate");
  if (!plain(book) || book.format !== FORMAT || !Array.isArray(book.nodes) || !book.nodes.length) {
    add(errors, "WORKBOOK", `Use ${FORMAT} with a nonempty nodes array`);
    return { valid: false, errors, warnings, pending, nodes: [], audioReturnChecks: [],
      capabilityVerified: false, measurementVerified: false, mediaVerified: false, providerExecution: false };
  }
  const hasEvaluationDate = evaluationDate !== undefined;
  const validEvaluationDate = hasEvaluationDate && calendarDate(evaluationDate);
  if (validOptions && !hasEvaluationDate) add(warnings, "DATE_COMPARISON_UNVERIFIED", "Supply an explicit evaluationDate to compare checkedAt declarations; no system clock was read");
  else if (hasEvaluationDate && !validEvaluationDate) add(errors, "EVALUATION_DATE", "evaluationDate must be a valid calendar date YYYY-MM-DD");
  if (own(book, "kind") || own(book, "contractVersion")) add(errors, "NONCANONICAL", "This worksheet is not a canonical root contract");
  const ids = new Set();
  for (const node of book.nodes) {
    if (!plain(node) || !text(node.id)) { add(errors, "NODE_ID", "Every node needs an id"); continue; }
    if (ids.has(node.id)) add(errors, "DUPLICATE_NODE", "Duplicate node id", node.id);
    ids.add(node.id);
  }
  const adjacency = new Map();
  for (const node of book.nodes) {
    if (!plain(node) || !text(node.id)) continue;
    const id = node.id;
    if (validEvaluationDate) for (const field of ["capability", "durationPolicy", "referenceLimits"]) {
      const declaration = node[field];
      if (plain(declaration) && calendarDate(declaration.checkedAt) && declaration.checkedAt > evaluationDate)
        add(errors, "FUTURE_CHECK_DATE", `${field}.checkedAt ${declaration.checkedAt} is after evaluationDate ${evaluationDate}`, id);
    }
    if (!own(NODE_TAGS, node.type ?? "")) { add(errors, "NODE_TYPE", "Unknown node type", id); continue; }
    const parsed = parseTaggedPrompt(node.prompt);
    errors.push(...parsed.errors.map((e) => ({ ...e, nodeId: id })));
    for (const tag of new Set([...COMMON, ...NODE_TAGS[node.type]])) if (!own(parsed.values, tag)) add(errors, "MISSING_TAG", `Required <${tag}> block is missing`, id);
    if (own(parsed.values, "节点") && parsed.values["节点"].trim() !== id) add(errors, "NODE_LABEL", "The 节点 block must equal the worksheet node id", id);
    const deps = node.dependsOn ?? [];
    if (!Array.isArray(deps) || !deps.every(text) || new Set(deps).size !== deps.length) add(errors, "DEPENDENCIES", "Dependencies must be unique node IDs", id);
    else {
      adjacency.set(id, deps);
      for (const dep of deps) if (!ids.has(dep)) add(errors, "MISSING_DEPENDENCY", `Unknown dependency ${dep}`, id);
    }
    const refs = node.references ?? [], aliases = new Set(), roles = new Set();
    if (!Array.isArray(refs)) add(errors, "REFERENCES", "references must be an array", id);
    else for (const ref of refs) {
      if (!plain(ref) || !text(ref.alias) || !["image", "video", "audio"].includes(ref.mediaType) || !Array.isArray(ref.roles) || !ref.roles.length) {
        add(errors, "REFERENCE_SHAPE", "References need alias, mediaType and nonempty roles", id); continue;
      }
      if (aliases.has(ref.alias)) add(errors, "DUPLICATE_ALIAS", ref.alias, id);
      aliases.add(ref.alias);
      if (new Set(ref.roles).size !== ref.roles.length) add(errors, "DUPLICATE_ROLE", ref.alias, id);
      for (const role of ref.roles) {
        if (!ROLES.has(role)) add(errors, "REFERENCE_ROLE", `Unknown role ${role}`, id);
        roles.add(role);
        if (["first_frame", "last_frame"].includes(role) && ref.mediaType !== "image") add(errors, "FRAME_MEDIA", `${role} requires an image`, id);
        if (role === "storyboard" && ref.mediaType !== "image") add(errors, "STORYBOARD_MEDIA", "A storyboard image reference requires image media", id);
        if (["voice", "audio_timing"].includes(role) && !(ref.mediaType === "audio" || (ref.mediaType === "video" && ref.useAudioTrack === true))) add(errors, "AUDIO_MEDIA", `${role} requires audio or an explicitly scoped video audio track`, id);
        if (role === "source_clip" && ref.mediaType !== "video") add(errors, "CLIP_MEDIA", "source_clip requires video", id);
      }
      if (!text(ref.source) || !text(ref.version) || !["bound", "fixture", "unresolved"].includes(ref.status)) add(pending, "REFERENCE_UNRESOLVED", `Bind exact source/version/status for ${ref.alias}`, id);
      else if (ref.status !== "bound") add(pending, "REFERENCE_NOT_BOUND", `${ref.alias} is ${ref.status}, not an actual verified input`, id);
      if (!text(ref.transfer) || !text(ref.exclude)) add(errors, "REFERENCE_SCOPE", `State transfer and exclusion for ${ref.alias}`, id);
    }
    if (node.type === "video_t2v" && Array.isArray(refs) && refs.length) add(errors, "T2V_REFERENCE_MODE", "Text-to-video has no media conditioning; select a reference-based mode for bound media", id);
    const isVideo = own(VIDEO_MODES, node.type);
    if (isVideo) {
      const requiredRole = { video_i2v: ["first_frame"], video_flf: ["first_frame", "last_frame"], video_extend: ["source_clip"], video_edit: ["source_clip"] }[node.type] ?? [];
      for (const role of requiredRole) if (!roles.has(role)) add(errors, "MISSING_REFERENCE_ROLE", role, id);
      if (node.type !== "video_t2v" && (!Array.isArray(refs) || refs.length === 0)) add(errors, "MISSING_REFERENCE", "This video node requires at least one reference", id);
      for (const role of ["first_frame", "last_frame", "source_clip"]) {
        if (Array.isArray(refs) && refs.filter((r) => Array.isArray(r?.roles) && r.roles.includes(role)).length > 1) add(errors, "CONFLICTING_ANCHORS", `More than one ${role} assignment`, id);
      }
      const capability = node.capability;
      const capabilityVersionSupplied = plain(capability) && own(capability, "modelVersion");
      const capabilityVersionValid = capabilityVersionSupplied && text(capability.modelVersion);
      if (capabilityVersionSupplied && !capabilityVersionValid) add(errors, "MODEL_VERSION_INVALID", "capability.modelVersion must be a nonempty string when supplied", id);
      if (!plain(capability) || !["platform", "model", "surface", "evidence"].every((k) => text(capability[k])) || !calendarDate(capability.checkedAt) || capability.mode !== VIDEO_MODES[node.type])
        add(pending, "CAPABILITY_SCOPE", "Resolve platform/model/surface/mode and dated evidence separately", id);
      if (capability?.status === "unsupported") add(errors, "UNSUPPORTED_MODE", "Selected surface explicitly does not support this mode", id);
      else if (capability?.status !== "documented") add(pending, "MODE_UNKNOWN", "Mode support remains unresolved or a fixture", id);
      // Keep duration/reference declarations tied to the selected model and surface.
      for (const [label, declaration] of [["DURATION", node.durationPolicy], ["REFERENCE", node.referenceLimits]]) {
        const versionScope = plain(declaration) ? declaration.scope : undefined;
        const scopeVersionSupplied = plain(versionScope) && own(versionScope, "modelVersion");
        const scopeVersionValid = scopeVersionSupplied && text(versionScope.modelVersion);
        if (scopeVersionSupplied && !scopeVersionValid) add(errors, "MODEL_VERSION_INVALID", `${label.toLowerCase()} scope.modelVersion must be a nonempty string when supplied`, id);
        if (capabilityVersionValid && scopeVersionValid) {
          if (capability.modelVersion !== versionScope.modelVersion) add(errors, `${label}_VERSION_MISMATCH`, "Policy modelVersion differs from the selected capability declaration", id);
        } else if (capabilityVersionValid || scopeVersionValid)
          add(warnings, "VERSION_COMPARISON_UNVERIFIED", `${label.toLowerCase()} modelVersion comparison is one-sided; supply both exact versions without inferring the missing value`, id);
        if (!declaration || declaration.status === "unknown") continue;
        const scope = declaration.scope;
        if (!plain(scope) || !["platform", "model", "surface", "mode"].every((k) => text(scope[k])))
          add(pending, `${label}_SCOPE`, `Bind the ${label.toLowerCase()} policy to an exact model/surface/mode`, id);
        else if (plain(capability) && ["platform", "model", "surface", "mode"].some((k) => scope[k] !== capability[k]))
          add(errors, `${label}_SCOPE_MISMATCH`, "A policy from another model/surface/mode cannot be reused silently", id);
      }
      if (node.referenceLimits && node.referenceLimits.status !== "unknown") {
        const limit = node.referenceLimits;
        if (!plain(limit) || !["documented", "user_supplied", "fixture"].includes(limit.status) || !text(limit.source) || !calendarDate(limit.checkedAt) || !plain(limit.caps) ||
            !Object.keys(limit.caps).length || Object.entries(limit.caps).some(([k, v]) => !["image", "video", "audio", "total"].includes(k) || !integer(v)))
          add(errors, "REFERENCE_LIMITS", "Reference limits need dated evidence and nonnegative integer media/total caps", id);
        else if (Array.isArray(refs)) {
          const counts = { image: 0, video: 0, audio: 0, total: refs.length };
          for (const ref of refs) if (plain(ref) && own(counts, ref.mediaType) && ref.mediaType !== "total") counts[ref.mediaType]++;
          for (const [key, cap] of Object.entries(limit.caps)) if (counts[key] > cap) add(errors, "REFERENCE_LIMIT_EXCEEDED", `${key}: ${counts[key]} exceeds declared ${cap}`, id);
        }
      } else if (node.type === "video_reference") add(pending, "REFERENCE_LIMITS_UNKNOWN", "Do not infer current multimodal limits from another model", id);
      if (node.cameraControl) {
        const c = node.cameraControl;
        if (!plain(c) || !["text", "ui", "reference"].includes(c.owner) || !Array.isArray(c.active) || c.active.length !== 1 || c.active[0] !== c.owner)
          add(errors, "CAMERA_CONTROL_CONFLICT", "Select one authoritative camera-control channel; remove conflicting duplicates", id);
      }
    }
    let timing = null;
    if (node.timing || (isVideo && node.type !== "video_edit")) {
      timing = planTiming(node.timing, book.frameRate, node.durationPolicy ?? null);
      errors.push(...timing.errors.map((e) => ({ ...e, nodeId: id })));
      warnings.push(...timing.warnings.map((e) => ({ ...e, nodeId: id })));
      if (timing.selectedDurationMs === null) add(pending, "DURATION_SELECTION", "No generation duration selected", id);
      if (node.type === "video_flf" && node.timing?.tailFrames > 0) {
        if (node.endpointPolicy !== "hold_before_cut") add(errors, "ENDPOINT_HANDLE_CONFLICT", "A terminal-only last frame cannot establish the state before a trimmed tail; request a pre-cut hold or revise anchors", id);
        else add(warnings, "ENDPOINT_HOLD_UNVERIFIED", "Pre-cut hold is requested, not guaranteed; inspect returned frames before trimming", id);
      }
    }
    const cut = checkCut(node, timing, errors, pending);
    const cues = own(node,"cues") ? node.cues : [];
    if (!Array.isArray(cues)) add(errors, "CUES", "cues must be an array", id);
    else {
      const cueIds = new Set();
      for (const cue of cues) {
        if (!plain(cue) || !text(cue.id) || cueIds.has(cue.id) || !TRACKS.has(cue.track) || !integer(cue.startFrame) || !integer(cue.endFrame, true) || cue.endFrame <= cue.startFrame) {
          add(errors, "CUE_SHAPE", "Cue id/track or half-open frame range is invalid", id); continue;
        }
        cueIds.add(cue.id);
        if (timing?.valid && timing.editWindow) {
          const [a, b] = timing.editWindow;
          if ((cue.startFrame < a || cue.endFrame > b) && cue.allowHandle !== true) add(errors, "CUE_OUTSIDE_EDIT", `${cue.id} would be cut; move the cue or explicitly document a sound bridge/handle use`, id);
          const [start,end] = cut?.sourceWindow ?? [a,b];
          if (cue.startFrame < start || cue.endFrame > end) {
            if (cue.allowHandle === true) add(pending, "HANDLE_REVIEW", `${cue.id} 使用剪辑区间外的内容，请确认声桥或另行采用的实际位置。`,id);
            else if (cut) add(errors, "CUE_OUTSIDE_CUT", `${cut.shotId} 的裁切将丢失 ${cue.id}，请核对采用区间。`, id);
          }
          if (timing.plannedFrameCapacity !== null && cue.endFrame > timing.plannedFrameCapacity) add(errors, "CUE_OUTSIDE_GENERATION", cue.id, id);
        }
        if (cue.track === "dialogue") {
          if (!text(cue.speaker) || !text(cue.text) || !["on_screen", "off_screen", "voiceover"].includes(cue.delivery)) add(errors, "DIALOGUE_FIELDS", "Dialogue needs speaker, exact text and delivery type", id);
          if (typeof cue.authoritativeText !== "string") add(pending, "DIALOGUE_AUTHORITY", `Supply authoritativeText for ${cue.id}`, id);
          else if (cue.text !== cue.authoritativeText) add(errors, "DIALOGUE_CHANGED", `Exact copy changed in ${cue.id}`, id);
          if (cue.delivery === "on_screen" && typeof cue.lipSyncRequired !== "boolean") add(errors, "LIP_SYNC_SCOPE", "Declare whether visible speech requires lip sync", id);
          add(warnings, "SPEECH_TIMING_UNVERIFIED", `The frame window for ${cue.id} does not measure actual speech duration`, id);
        }
      }
      const speech = spokenTurns(cues.filter(c=>plain(c) && text(c.id) && integer(c.startFrame) && integer(c.endFrame,true)));
      checkDialogue(node, speech, parsed.values["台词"], errors, pending);
      for (let i = 0; i < speech.length; i++) for (let j = i + 1; j < speech.length; j++) {
        const a = speech[i], b = speech[j];
        if (a.speaker === b.speaker && a.startFrame < b.endFrame && b.startFrame < a.endFrame && !(a.overlapAuthorized === true && b.overlapAuthorized === true)) add(errors, "SPEAKER_OVERLAP", `Overlapping speech for ${a.speaker}`, id);
      }
    }
    nodeResults.push({ id, type: node.type, timing, ...(cut ? {cut} : {}), plainTextPreview: parsed.errors.length ? null : plainTextPreview(node.prompt) });
  }
  const visited = new Set(), visiting = new Set();
  function visit(id) {
    if (visiting.has(id)) { add(errors, "DEPENDENCY_CYCLE", `Cycle through ${id}`, id); return; }
    if (visited.has(id)) return;
    visiting.add(id);
    for (const dep of adjacency.get(id) ?? []) if (ids.has(dep)) visit(dep);
    visiting.delete(id); visited.add(id);
  }
  for (const id of ids) visit(id);
  const audio = validateAudioReturns(book, nodeResults);
  errors.push(...audio.errors); warnings.push(...audio.warnings);
  return { valid: errors.length === 0, errors, warnings, pending, nodes: nodeResults, audioReturnChecks: audio.checks,
    declarationComplete: errors.length === 0 && pending.length === 0,
    capabilityVerified: false, measurementVerified: false, mediaVerified: false, providerExecution: false,
    scope: "Worksheet syntax, declared bindings, caller-supplied date comparisons and exact timing arithmetic only. Returned duration, provenance and authorization are declarations. No capability, consent, measurement, semantic, media or platform-import verification." };
}

/** 中文 CLI 展示层：保留原始返回值和稳定错误码，不修改输入结果。 */
export function withChineseVideoSummary(result) {
  const messages = {
    "T2V_REFERENCE_MODE": "文生视频节点不绑定媒体条件；需要图片或其他媒体约束时请选择对应参考模式。",
    "EMPTY_PROMPT": "需要非空的类型化标签提示词。",
    "TAG_SYNTAX": "存在标签外文字、嵌套标签、配对错误或格式错误。",
    "UNKNOWN_TAG": "存在未支持的工作表标签，请使用节点规范中的标签。",
    "DUPLICATE_TAG": "标签重复，请将同类条目合并到一个标签块。",
    "EMPTY_TAG": "标签内容不能为空。",
    "TAG_ESCAPE": "标签内容的 &、<、> 必须按规范转义。",
    "FRAME_RATE": "帧率分子、分母必须是正的安全整数。",
    "TIMING_FIELDS": "时长字段须为合法整数帧，有效区间须大于零。",
    "DURATION_UNKNOWN": "尚未提供目标模型／界面的时长政策，不会编造时长。",
    "DURATION_POLICY": "时长档位或步长声明不合法，不能同时声明两种形式。",
    "DURATION_EVIDENCE": "时长政策需提供来源与检查日期。",
    "DURATION_NO_FIT": "没有档位能容纳完整有效区间及余量；不能自动截台词或加速。",
    "LARGE_PADDING": "凑档余量较大，请审阅模式、长度或镜头计划。",
    "CAPABILITY_UNVERIFIED": "只按给定政策计算，未核验来源或账号控制。",
    "ARITHMETIC_RANGE": "算术结果超出安全整数范围。",
    "WORKBOOK": "工作簿格式或节点数组不合法。",
    "NONCANONICAL": "必须明确这是非规范工作表，不能冒充根契约。",
    "NODE_ID": "节点需要合法且唯一的标识符。",
    "NODE_TYPE": "节点类型不支持，请使用既有类型词汇。",
    "DUPLICATE_NODE": "节点标识符重复。",
    "NODE_LABEL": "<节点> 与工作表节点 ID 不一致。",
    "MISSING_TAG": "当前节点类型缺少必要标签。",
    "DEPENDENCIES": "依赖应为不含重复的合法 ID 数组。",
    "MISSING_DEPENDENCY": "依赖的节点不存在。",
    "DEPENDENCY_CYCLE": "节点依赖存在环。",
    "REFERENCES": "参考必须是数组。",
    "REFERENCE_SHAPE": "参考记录缺少必要标识或媒体类型等字段。",
    "DUPLICATE_ALIAS": "参考别名重复。",
    "DUPLICATE_ROLE": "同一参考的职责重复。",
    "REFERENCE_ROLE": "参考职责不受支持。",
    "REFERENCE_SCOPE": "需明确参考的允许迁移、排除范围，以及政策的精确平台绑定。",
    "DURATION_SCOPE": "时长政策需绑定精确平台、模型、界面及模式。",
    "REFERENCE_UNRESOLVED": "参考仍未解析，不能称为已完成绑定。",
    "REFERENCE_NOT_BOUND": "参考未出现在指定节点的实际绑定中。",
    "MISSING_REFERENCE": "缺少此模式所需的参考。",
    "MISSING_REFERENCE_ROLE": "缺少此模式要求的参考职责。",
    "CONFLICTING_ANCHORS": "边界锚点冲突，必须明确首帧与尾帧。",
    "FRAME_MEDIA": "首尾帧必须绑定适当的图像媒介。",
    "STORYBOARD_MEDIA": "分镜参考板必须使用图像媒介；动态预演应按视频的表演或运镜职责绑定。",
    "AUDIO_MEDIA": "声线或时序参考必须具有可用的音频媒介／音轨。",
    "CLIP_MEDIA": "来源片段需要视频媒介。",
    "CAPABILITY_SCOPE": "平台、模型、界面或模式声明仍不完整。",
    "MODE_UNKNOWN": "目标模式支持未知。",
    "UNSUPPORTED_MODE": "所选界面明确不支持所需模式。",
    "REFERENCE_LIMITS": "参考数量政策需有效上限、来源和检查日期。",
    "REFERENCE_LIMIT_EXCEEDED": "参考数量超过声明上限，具体计数见原始诊断。",
    "REFERENCE_LIMITS_UNKNOWN": "全能参考的当前数量限制未知，不沿用其他模型限制。",
    "CAMERA_CONTROL_CONFLICT": "主要运镜需选择一个权威通道，去除冲突指令。",
    "DURATION_SELECTION": "尚未选择可用生成时长。",
    "ENDPOINT_HANDLE_CONFLICT": "只约束最终帧不能保证剪辑出点前已到达终态；需提前到位保持或修订锚点。",
    "ENDPOINT_HOLD_UNVERIFIED": "已请求出点前保持，但未证明实现，裁切前检查实际帧。",
    "CUES": "时间提示必须是数组。",
    "CUE_SHAPE": "时间提示 ID、轨道或左闭右开区间不合法。",
    "CUE_OUTSIDE_EDIT": "提示超出有效剪辑区间，会被裁掉；应修正或明确声音桥／余量用途。",
    "CUE_OUTSIDE_GENERATION": "提示超出规划生成容量。",
    "CUT_RANGE": "须明确镜头 ID、成片入点和不含尾帧的出点。",
    "EDIT_MAPPING": "须明确裁切或变速，所用源段须位于有效窗口内。",
    "EDIT_DURATION_MISMATCH": "源采用时长与成片时长不同，需核对裁切或变速。",
    "CUE_OUTSIDE_CUT": "该时间提示会在实际采用段中被裁掉。",
    "HANDLE_REVIEW": "已指明使用余量，仍需核对它在成片中的实际位置。",
    "RETIME_REVIEW": "请听看变速后的动作、口型和声画同步。",
    "DIALOGUE_FIELDS": "台词需说话人、准确原文及画内／画外／旁白类别。",
    "DIALOGUE_AUTHORITY": "尚未提供台词权威原文。",
    "DIALOGUE_CHANGED": "台词与权威原文不一致，不能无授权改写。",
    "DIALOGUE_TAG": "<台词> 标签中必须保留准确口播文字。",
    "DIALOGUE_PROJECTION": "逐句核对说话人、台词 ID、顺序和原文。",
    "DIALOGUE_SPEAKER_UNVERIFIED": "旧稿的称呼与说话人身份尚未对齐。",
    "LIP_SYNC_SCOPE": "画内说话必须明确是否要求口型同步。",
    "SPEECH_TIMING_UNVERIFIED": "帧窗口是计划，不是对实际语音时长的测量。",
    "SPEAKER_OVERLAP": "同一说话人的台词区间重叠且未明确授权。",
    "DURATION_SCOPE_MISMATCH": "时长政策属于其他模型、界面或模式，不能无声沿用。",
    "REFERENCE_SCOPE_MISMATCH": "参考数量政策属于其他模型、界面或模式，不能无声沿用。",
    "DATE_COMPARISON_UNVERIFIED": "未提供评估日期，只检查日期格式与历法，不读取系统今天或推断过期。",
    "EVALUATION_DATE": "评估日期须为有效公历日期 YYYY-MM-DD。",
    "EVALUATION_OPTIONS": "可选评估上下文须为包含可选 evaluationDate 的记录对象。",
    "FUTURE_CHECK_DATE": "声明检查日期晚于显式评估日期，请核对来源或评估上下文。",
    "MODEL_VERSION_INVALID": "明确提供的模型版本须为非空字符串。",
    "DURATION_VERSION_MISMATCH": "时长政策的模型版本与选定能力声明不同。",
    "REFERENCE_VERSION_MISMATCH": "参考政策的模型版本与选定能力声明不同。",
    "VERSION_COMPARISON_UNVERIFIED": "只提供了一侧模型版本，保持比较未核验，不推断缺失版本。",
    "AUDIO_RETURNS": "提供 audioReturns 时须使用数组。",
    "AUDIO_RETURN_ID": "返回素材 ID 缺失或重复。",
    "AUDIO_RETURN_MEDIA": "返回素材须为音频，或明确使用音轨的视频。",
    "AUDIO_RETURN_SOURCE": "返回素材需准确来源、版本和候选 ID。",
    "AUDIO_RETURN_DURATION": "返回时长须为正的安全整数毫秒。",
    "AUDIO_RETURN_CONFLICT": "同一准确来源、版本与候选的总时长声明相互冲突。",
    "AUDIO_NODE_RESULTS": "内部节点结果须为包含节点 ID 的记录数组。",
    "AUDIO_MEASUREMENT": "需声明提供方元数据、本地探测或用户提供的测量来源；计划提示长度不是实测。",
    "AUDIO_MEASUREMENT_UNVERIFIED": "时长、来源及授权只完成声明，不证明音频、同意或同步已验证。",
    "AUDIO_FRAME_RATE": "返回音频换算需合法的有理数帧率。",
    "AUDIO_BINDINGS": "返回音频需明确采用到哪些节点和声音提示。",
    "AUDIO_BINDING_ID": "采用绑定 ID 缺失或重复。",
    "AUDIO_NODE_BINDING": "采用绑定未准确解析到一个节点。",
    "AUDIO_CUE_BINDING": "采用绑定未解析到该节点内一个合法提示区间。",
    "AUDIO_CUE_TRACK": "返回音频只能绑定对白或声音提示轨。",
    "AUDIO_SOURCE_RANGE": "来源采用区间须为正长度的左闭右开区间，且在声明返回时长内。",
    "AUDIO_USAGE": "采用方式须明确为完整、摘录或循环。",
    "AUDIO_FULL_RANGE": "完整采用不能暗中缩短来源区间；摘录须单独声明。",
    "AUDIO_DIALOGUE_EXCERPT": "对白摘录需对当前提示的明确授权声明。",
    "AUDIO_DIALOGUE_LOOP": "不能循环对白来填满时窗。",
    "AUDIO_SYNC": "同步锚点须位于所选来源和目标提示的左闭右开区间内。",
    "AUDIO_DUPLICATE_BINDING": "相同来源到提示的采用映射重复，换 ID 不会改变映射。",
    "AUDIO_DURATION_FIT": "返回音频采用长度超过提示时窗；应调整方案，不自动加速或截台词。",
    "AUDIO_SYNC_WINDOW": "同步锚点映射使声音越过采用区间，请调整或明确声音桥。",
    "AUDIO_ARITHMETIC": "返回音频换算超出安全整数范围。",
    "AUDIO_PAIRING": "仅在明确声明逐块旁白模板时使用有序配对。",
    "AUDIO_PAIRING_SCOPE": "配对范围须明确命名不重复的真实视频节点。",
    "AUDIO_PAIRING_COMPLETENESS": "显式块范围内的旁白采用需完整且每块一条。",
    "AUDIO_PAIRING_DUPLICATE": "显式配对不能重复采用绑定 ID。",
    "AUDIO_PAIRING_BINDING": "显式配对引用了未登记的采用绑定。",
    "AUDIO_PAIRING_ORDER": "配对绑定不属于声明顺序中的对应视频块。",
    "AUDIO_PAIRING_TRACK": "逐块旁白配对须绑定对白轨，环境声层不能冒充旁白。"
};
  const convert = (items) => (items ?? []).map((item) => ({
    code: item.code, nodeId: item.nodeId ?? null,
    message: messages[item.code] ?? "未识别的诊断，请核对原始代码与细节。",
    detail: item.message,
  }));
  return { ...result, localization: {
    locale: "zh-CN",
    summary: result.valid ? "结构与算术检查通过；仍需核验未决声明和实际媒体。" : "检查未通过，请先修正错误。",
    errors: convert(result.errors), warnings: convert(result.warnings), pending: convert(result.pending),
    scope: "仅检查工作表语法、声明绑定、显式评估日期和精确时间算术；返回时长及授权仍是声明，不核验平台能力、同意、实测、语义、媒体或导入。",
  } };
}

// Opt-in sequence workpaper. Not a root contract or an external render engine.
export const SEQUENCE_FORMAT = "cineweave-sequence-workpaper/v1";
const sequenceRoles = new Set(["identity", "look", "scene", "prop", "performance", "frame", "vfx_texture", "sound"]);
const cueKinds = new Set(["ambience", "foley", "effect", "dialogue", "music", "silence"]);
const evidenceKinds = new Map([
  ["text_only", new Set()], ["local_previs", new Set(["picture", "audio"])],
  ["actual_video", new Set(["picture", "audio"])],
]);
const sha256 = (s) => typeof s === "string" && /^[a-f0-9]{64}$/u.test(s);
const idText = (s) => typeof s === "string" && /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,95}$/u.test(s);
const time = (n) => integer(n) && n <= 10_000_000;
const smallLimit = (n) => integer(n, true) && n <= 10_000;
const phaseSet = new Set(["idle", "motion", "release"]);
const rows = (x) => Array.isArray(x) ? x : [];
const line = (value) => value.trim();

export function compileSequenceWorkpaper(book) {
  const errors = [], warnings = [], pending = [];
  const fail = (code, detail, at = null) => errors.push(issue(code, detail, at));
  const warn = (code, detail, at = null) => warnings.push(issue(code, detail, at));
  const defer = (code, detail, at = null) => pending.push(issue(code, detail, at));
  const finish = (prompts = [], review = [], recommendation = "not_evaluated") => ({
    format: SEQUENCE_FORMAT, valid: !errors.length, status: errors.length ? "invalid" : "design_only",
    mediaVerified: false, productionReady: false, errors, warnings, pending,
    recommendation, prompts: errors.length ? [] : prompts, review: errors.length ? [] : review,
  });
  if (!record(book) || book.format !== SEQUENCE_FORMAT) {
    fail("SEQUENCE_FORMAT", "须提供序列工作纸，而不是原提示词或媒体验收回执。");
    return finish();
  }
  const fps = book.editFps;
  if (!integer(fps, true) || fps > 240) fail("EDIT_FPS", "交付时间基须为 1–240 的整数帧率；非整数帧率沿用已有视频工作表。");
  const clip = record(book.platformLimit) ? book.platformLimit : null;
  const canCheckDuration = clip && clip.status === "documented" && text(clip.source) &&
    [clip.platform, clip.model, clip.surface, clip.mode].every(text) && time(clip.maxFrames) && clip.maxFrames > 0 && clip.editFps === fps;
  if (book.platformLimit !== undefined && !canCheckDuration) fail("PLATFORM_LIMIT_SCOPE", "时长上限须带明确平台、模型、界面、模式、来源和匹配时间基；未知时留空。");
  if (!canCheckDuration) defer("PLATFORM_PENDING", "可输出中立工作稿；外部平台单次时长、参考槽和控制方式待核。");
  const policy = record(book.policy) ? book.policy : {};
  if (!text(policy.look) || !["allowed", "forbidden", "unspecified"].includes(policy.music)) fail("GLOBAL_POLICY", "声明全场视觉基线和音乐策略，不可沿用参考作的风格禁用项。");
  if (policy.hardLocks !== undefined && (!Array.isArray(policy.hardLocks) || !policy.hardLocks.every(text))) fail("GLOBAL_LOCKS", "硬约束列表只能含非空文本。");
  if (policy.aspectRatio !== undefined && (typeof policy.aspectRatio !== "string" || !/^\d{1,5}:\d{1,5}$/u.test(policy.aspectRatio) || policy.aspectRatio.split(":").some(n => Number(n) === 0))) fail("ASPECT_RATIO", "画幅须为非零宽高比。");
  if (policy.maxBeatsPerShot !== undefined && !smallLimit(policy.maxBeatsPerShot)) fail("BEAT_BUDGET", "单镜自定义节拍预算须为正整数。");
  if (!record(book.initialState) || !Object.entries(book.initialState).every(([k,v]) => idText(k) && text(v))) fail("INITIAL_STATE", "需声明可追踪的初态；无连续状态时可传空对象。");
  const state = new Map(Object.entries(record(book.initialState) ? book.initialState : {}));
  const refs = new Map(), shotIds = new Set(), eventIds = new Set(), cueIds = new Set();
  if (!Array.isArray(book.references)) fail("REFERENCE_LIST", "参考表必须是数组，可为空。");
  for (const ref of rows(book.references)) {
    if (!record(ref) || !idText(ref.id) || refs.has(ref.id) || !sequenceRoles.has(ref.role) || !text(ref.use) || !["pending","bound"].includes(ref.binding)) {
      fail("REFERENCE", "参考 ID 不得重复，且需用途、合法职责和绑定状态。"); continue;
    }
    if (ref.binding === "bound" && (!idText(ref.assetId) || !text(ref.version) || !sha256(ref.sha256))) fail("REFERENCE_IDENTITY", "已绑定参考须登记资产 ID、版本和摘要。", ref.id);
    if (ref.binding === "pending") defer("REFERENCE_PENDING", "参考素材尚未绑定；本稿不能声称可直接提交。", ref.id);
    if (ref.role === "vfx_texture" && (!text(ref.exclude) || ref.asFrame !== false)) fail("TEXTURE_ROLE_LEAK", "材质参考必须写排除项且不得成为首帧、过场或独立镜头。", ref.id);
    refs.set(ref.id, ref);
  }
  if (!Array.isArray(book.shots) || book.shots.length === 0) fail("SHOT_LIST", "至少一个镜头。");
  const prompts = [], review = [];
  let cursor = 0, split = false;
  for (const s of rows(book.shots)) {
    if (!record(s) || !idText(s.id) || shotIds.has(s.id) || !time(s.startFrame) || !time(s.endFrame) || s.startFrame !== cursor || s.endFrame <= s.startFrame) {
      fail("SHOT_RANGE", "镜头 ID 须唯一，时间从零开始、连续、正长、左闭右开。", s?.id); continue;
    }
    shotIds.add(s.id); cursor = s.endFrame;
    const local = (n) => time(n) && n < s.endFrame - s.startFrame;
    if (![s.purpose, s.camera, s.entry, s.exit].every(text)) fail("SHOT_DIRECTING", "逐镜声明叙事任务、机位、起态与出态。", s.id);
    if (canCheckDuration && s.endFrame - s.startFrame > clip.maxFrames) {
      split = true; warn("GEN_WINDOW", "单镜超过所给界面上限；须拆生成段并显式锚定承接，不自动裁剧情。", s.id);
    }
    const refIds = rows(s.references).filter(idText);
    if (!Array.isArray(s.references) || refIds.length !== s.references.length || new Set(refIds).size !== refIds.length || !refIds.every(k => refs.has(k))) fail("SHOT_REFERENCE", "镜头参考须唯一且能解析到职责表。", s.id);
    const declared = new Map();
    for (const item of rows(s.carryIn)) {
      if (!record(item) || !idText(item.target) || declared.has(item.target) || !state.has(item.target) ||
          item.state !== state.get(item.target) || !["visible", "offscreen"].includes(item.visibility)) {
        fail("STATE_CONTINUITY", "承接状态漂移、缺初态或重复；画外状态也需声明。", s.id); continue;
      }
      declared.set(item.target, item);
    }
    if (!Array.isArray(s.carryIn) || ![...state.keys()].every(k => declared.has(k))) fail("STATE_COVERAGE", "镜头应列出本场所有已追踪状态，标明画内或画外继承。", s.id);
    const events = new Map(), eventLines = [], cueLines = [];
    let previous = -1;
    if (!Array.isArray(s.beats) || !s.beats.length) fail("BEATS", "至少写一个可见节拍；静止镜头也描述观察或保持。",s.id);
    const beatLimit = smallLimit(policy.maxBeatsPerShot) ? policy.maxBeatsPerShot : 3;
    if (rows(s.beats).length > beatLimit) { split = true; warn("BEAT_DENSITY", "超出本轮导演节拍预算，建议分镜或预演；这不是供应商硬上限。",s.id); }
    for (const b of rows(s.beats)) {
      if (!record(b) || !idText(b.id) || eventIds.has(b.id) || !local(b.frame) || b.frame <= previous || ![b.action, b.visibleResult].every(text)) {
        fail("BEAT", "节拍 ID 须全场唯一，时间递增且在镜内，需动作及可见结果。", s.id); continue;
      }
      previous = b.frame; eventIds.add(b.id); events.set(b.id, b);
      const hasContact = record(b.contact) && [b.contact.source,b.contact.target,b.contact.response].every(text);
      if (b.contact !== undefined && !hasContact) fail("CONTACT", "接触事件须讲清来源、目标及可见反馈。",b.id);
      if (b.stateDelta !== undefined && !Array.isArray(b.stateDelta)) fail("STATE_DELTA", "状态变化列表无效。",b.id);
      const deltas = new Set();
      for (const d of rows(b.stateDelta)) {
        if (!record(d) || !state.has(d.target) || deltas.has(d.target) || state.get(d.target) !== d.from || !text(d.to) || d.to === d.from || !text(d.cause)) {
          fail("STATE_TRANSITION", "状态变化需要准确旧态、新态和明确原因，不能悄悄重置。", b.id); continue;
        }
        deltas.add(d.target); state.set(d.target, d.to);
      }
      const hasVfx = record(b.vfx) && phaseSet.has(b.vfx.phase) && text(b.vfx.anchor) &&
          text(b.vfx.integratesWith) && text(b.vfx.preserve) && idText(b.vfx.reference) &&
          refs.get(b.vfx.reference)?.role === "vfx_texture" && refIds.includes(b.vfx.reference);
      if (b.vfx !== undefined && !hasVfx) {
        fail("VFX_ANCHOR", "特效须按阶段贴附主体或环境，注明与现场材质/光的交互和需保持清晰的目标，只消费已登记材质参考。",b.id);
      }
      eventLines.push([b.frame + "f " + line(b.action) + " → " + line(b.visibleResult),
        hasContact && `接触：${b.contact.source} → ${b.contact.target} → ${b.contact.response}`,
        rows(b.stateDelta).filter(d => record(d) && [d.target,d.from,d.to,d.cause].every(text)).map(d=>`${d.target}: ${d.from} → ${d.to}（${d.cause}）`).join("；"),
        hasVfx && `特效(${b.vfx.phase})贴附 ${b.vfx.anchor}，与${b.vfx.integratesWith}互动，保留${b.vfx.preserve}清晰。`].filter(Boolean).join("｜"));
    }
    if (!Array.isArray(s.sound)) fail("SOUND_LIST", "声轨须明确为空或逐项声明。", s.id);
    for (const cue of rows(s.sound)) {
      if (!record(cue) || !idText(cue.id) || cueIds.has(cue.id) || !cueKinds.has(cue.type) || !local(cue.frame) || !text(cue.description)) {
        fail("SOUND_CUE", "声音 ID 须唯一，声源意图和入点须可检查。", s.id); continue;
      }
      cueIds.add(cue.id);
      if (policy.music === "forbidden" && cue.type === "music") fail("MUSIC_LOCK", "禁止配乐与音乐事件冲突。",cue.id);
      const anchor = idText(cue.anchor) ? events.get(cue.anchor) : null;
      if (cue.anchor !== undefined && !anchor) fail("SOUND_ANCHOR", "锚点须是本镜已登记的画面节拍；跨切声音桥留交付时间线。",cue.id);
      if (anchor && cue.frame !== anchor.frame && !text(cue.offsetReason)) warn("AV_OFFSET_UNEXPLAINED", "声画入点有偏移；检查是否为有意的叙事偏移。",cue.id);
      cueLines.push(`${cue.frame}f ${cue.type}：${cue.description}${anchor ? `（画面锚点 ${anchor.frame}f）` : ""}`);
      if (anchor) review.push({ shotId:s.id, cueId:cue.id, type:"audio_to_picture", frame:s.startFrame+cue.frame,
        anchorFrame:s.startFrame+anchor.frame, status:"pending_media" });
    }
    const confirmedRefs = refIds.map(k => refs.get(k)).filter(Boolean);
    if ([s.purpose,s.camera,s.entry,s.exit,policy.look].every(text)) prompts.push({ shotId:s.id,
      startFrame:s.startFrame, endFrame:s.endFrame, references: confirmedRefs.map(r => ({
        id:r.id, role:r.role, binding:r.binding, use:r.use, ...(text(r.exclude) ? {exclude:r.exclude} : {}),
        ...(r.binding === "bound" ? {assetId:r.assetId, version:r.version, sha256:r.sha256} : {}),
        ...(r.role === "vfx_texture" ? {asFrame:false} : {}),
      })), copyStatus:confirmedRefs.some(r=>r.binding==="pending") ? "conditional" : "neutral_draft",
      prompt: [`交付时间基：${fps}fps${text(policy.aspectRatio) ? ` / ${policy.aspectRatio}` : ""}；本镜 ${s.endFrame-s.startFrame} 帧。`,
        `视觉：${line(policy.look)}。`, `目的与摄影：${line(s.purpose)}；${line(s.camera)}。`,
        ...(policy.music === "forbidden" ? ["声音：无配乐。"] : []),
        ...rows(policy.hardLocks).filter(text), ...confirmedRefs.map(r=>`参考 ${r.id}（${r.role}）：${r.use}${text(r.exclude)? `；不继承${r.exclude}` : ""}${r.role==="vfx_texture" ? "；不得直接入画作首帧或转场" : ""}。`),
        `起态：${line(s.entry)}。`, ...[...declared.values()].map(d=>`承接：${d.target}=${d.state}（${d.visibility==="visible"?"画内":"画外"}）。`),
        ...eventLines, `出态：${line(s.exit)}。`, ...cueLines].join("\n") });
  }
  if (!time(book.totalFrames) || !cursor || book.totalFrames !== cursor) fail("TOTAL_FRAMES", "总帧数应与最后镜头出点一致。");
  const receipts = new Map();
  if (book.evidence !== undefined && !Array.isArray(book.evidence)) fail("EVIDENCE_LIST", "证据声明须为数组。");
  for (const e of rows(book.evidence)) {
    if (!record(e) || !idText(e.id) || receipts.has(e.id) || !evidenceKinds.has(e.kind) || !text(e.source) ||
        (e.kind !== "text_only" && (!idText(e.candidate) || !text(e.version) || !sha256(e.sha256)))) {
      fail("EVIDENCE", "证据需独立来源；媒体声明须绑定候选、版本、摘要。",e?.id); continue;
    }
    receipts.set(e.id,e);
  }
  if (book.observations !== undefined && !Array.isArray(book.observations)) fail("OBSERVATION_LIST", "观察声明须为数组。");
  for (const o of rows(book.observations)) {
    const e = record(o) ? receipts.get(o.evidence) : null;
    const s = record(o) ? rows(book.shots).find(sh=>sh?.id===o.shotId) : null;
    if (!e || !s || !evidenceKinds.get(e.kind).has(o.channel) || o.candidate !== e.candidate ||
        o.version !== e.version || o.sha256 !== e.sha256 || !time(o.frame) || o.frame < s.startFrame || o.frame >= s.endFrame ||
        !["matches","differs","unclear"].includes(o.result) || !text(o.detail)) {
      fail("OBSERVATION_SCOPE", "声画观察须来自相应媒介，绑定同候选和版本并落在镜头时间区间。",o?.shotId); continue;
    }
    review.push({ ...o, status:"declared_only", scope:e.kind });
  }
  // Be explicit: checking declared provenance never decodes bytes.
  defer("MEDIA_NOT_DECODED", "仅检查声明和提示词结构；不读取媒体，不可提升实际效果或生产状态。");
  return finish(prompts, review, split ? "split_or_previs" : canCheckDuration && cursor > clip.maxFrames ? "separate_generation_units" : "use_shot_prompts");
}

function main(args) {
  if (args.length === 2 && args[0] === "--sequence") {
    const result = compileSequenceWorkpaper(parseJsonStrict(readFileSync(args[1], "utf8")));
    console.log(JSON.stringify(result, null, 2));
    if (!result.valid) process.exitCode = 1;
    return;
  }
  if (args.length === 1 && args[0] === "--help") { console.log(`用法：node check-video-plan.mjs worksheet.json [--evaluation-date YYYY-MM-DD]\n或：node check-video-plan.mjs --sequence sequence.json\n只读检查 ${FORMAT} 工作表与可选返回音频声明；省略评估日期时不读取系统今天。向标准输出返回 JSON 和中文摘要，不调用平台、不写文件。`); return; }
  let path, evaluationDate;
  for (let index = 0; index < args.length; index++) {
    if (args[index] === "--evaluation-date") {
      if (evaluationDate !== undefined || !args[index + 1] || args[index + 1].startsWith("--")) throw new Error("Provide one --evaluation-date YYYY-MM-DD value");
      evaluationDate = args[++index];
    } else if (args[index].startsWith("--") || path !== undefined) throw new Error("Provide one worksheet path and optional --evaluation-date YYYY-MM-DD, or --help");
    else path = args[index];
  }
  if (path === undefined) throw new Error("Provide one worksheet path or --help");
  const result = validateVideoWorkbook(parseJsonStrict(readFileSync(path, "utf8")), { evaluationDate });
  console.log(JSON.stringify(withChineseVideoSummary(result), null, 2));
  if (!result.valid) process.exitCode = 1;
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { main(process.argv.slice(2)); } catch (error) { console.error(JSON.stringify({ valid: false, error: error.message, messageZh: "无法读取或检查工作表，请核对路径、JSON 格式和参数；原始原因见 error。" })); process.exitCode = 1; }
}
