/** 剪辑计划的跨字段检查。Schema 由共享校验器处理，引用内容由仓库 validate-output 核对。 */
const positive = n => Number.isSafeInteger(n) && n > 0;
const frame = n => Number.isSafeInteger(n) && n >= 0;
const label = s => typeof s === "string" && s.trim() === s && s.length > 0;
const range = r => frame(r?.startFrame) && positive(r.durationFrames) && Number.isSafeInteger(r.startFrame + r.durationFrames);
const end = r => r.startFrame + r.durationFrames;
const list = a => Array.isArray(a) ? a : [];

export function sameFrameRate(a, b) {
  return [a,b].every(r => positive(r?.numerator) && positive(r.denominator)) &&
    BigInt(a.numerator) * BigInt(b.denominator) === BigInt(b.numerator) * BigInt(a.denominator);
}

export function checkEditorialTimeline(plan) {
  const errors = [];
  const fail = (code, path, message) => errors.push({code, path, message});
  const root = plan?.timelineRange;
  if (plan?.kind !== "cineweave_codex_editorial_timeline_plan" || plan.contractVersion !== "2.5.0" ||
      !["planned","partial","conformed"].includes(plan.conformStatus) ||
      !list(plan.tracks).length || !Array.isArray(plan.transitions) || !Array.isArray(plan.markers)) {
    fail("TIMELINE_FORMAT", "$", "需要现有 EditorialTimelinePlan 的轨道、转场、标记及套底状态。");
  }
  if (!sameFrameRate(plan?.frameRate,plan?.frameRate) || typeof plan?.frameRate?.dropFrame !== "boolean")
    fail("FRAME_RATE", "$.frameRate", "帧率须为正整数之比并声明 dropFrame。");
  if (!range(root)) fail("TIMELINE_RANGE", "$.timelineRange", "总区间须为非负起帧和正时长，终点必须是安全整数。");
  if (errors.length) return {valid:false,errors};

  const tracks = new Set(), orders = new Set(), segments = new Map(), refs = new Map();
  for (const [i,track] of plan.tracks.entries()) {
    const path = `$.tracks[${i}]`;
    if (!label(track?.trackId) || tracks.has(track.trackId) || !positive(track.order) || orders.has(track.order) ||
        !["picture","overlay"].includes(track.trackType) || !list(track.segments).length) {
      fail("TRACK_ID",path,"轨道 ID 与次序须唯一，并提供画面或叠加轨片段。"); continue;
    }
    tracks.add(track.trackId); orders.add(track.order);
    let cursor = root.startFrame;
    for (const [j,s] of track.segments.entries()) {
      const at = `${path}.segments[${j}]`, r = s?.timelineRange;
      if (!label(s?.segmentId) || segments.has(s.segmentId)) {
        fail("SEGMENT_ID",at,"片段 ID 须全片唯一。"); continue;
      }
      if (!range(r) || r.startFrame < root.startFrame || end(r) > end(root)) {
        fail("SEGMENT_RANGE",at,"片段须在计划区间内。"); continue;
      }
      if (r.startFrame < cursor || (track.trackType === "picture" && r.startFrame !== cursor))
        fail("SEGMENT_ORDER",at,`片段重叠、乱序或主画面未显式声明空段。前一终点为 ${cursor}。`);
      cursor = end(r);
      segments.set(s.segmentId,{trackId:track.trackId,index:j,range:r});
      if (!["media","placeholder","gap"].includes(s.segmentType)) {
        fail("SEGMENT_TYPE",at,"未知片段类型。"); continue;
      }
      if (s.segmentType === "media") {
        if (!label(s.mediaId) || !range(s.sourceRange)) fail("SOURCE_RANGE",at,"媒体片段须有媒体 ID 和有效源区间。");
      } else if ("mediaId" in s || "sourceRange" in s) fail("SOURCE_RANGE",at,"空段或占位不能携带媒体和源区间。");
      if (s.segmentType === "gap") {
        if ("shotId" in s || "shotSpecRef" in s || "temporalSpecRef" in s) fail("GAP_SHOT",at,"空段不能冒充镜头。");
        continue;
      }
      if (s.segmentType === "placeholder" && plan.conformStatus === "conformed")
        fail("PLACEHOLDER_CONFORM",at,"仍有占位，不能声明套底完成。");
      const ref = s.shotSpecRef;
      if (!label(s.shotId) || ref?.kind !== "cineweave_codex_shot_spec" || !label(ref.id) ||
          !positive(ref.version) || !/^sha256:[0-9a-f]{64}$/u.test(typeof ref.contentHash === "string" ? ref.contentHash : "")) {
        fail("SHOT_REFERENCE",at,"每段须有镜号与精确镜头规格引用。"); continue;
      }
      const previous = refs.get(s.shotId);
      if (previous && ["id","version","contentHash"].some(k=>previous[k] !== ref[k]))
        fail("SHOT_REFERENCE",at,`同镜 ${s.shotId} 的多个片段引用了不同的镜头规格。`);
      refs.set(s.shotId,ref);
    }
    if (track.trackType === "picture" && cursor !== end(root)) fail("TRACK_RANGE",path,"主画面轨须闭合到计划终点。");
  }
  const ids = new Set(), seams = new Set();
  for (const [i,t] of plan.transitions.entries()) {
    const from = segments.get(t?.fromSegmentId), to = segments.get(t?.toSegmentId);
    if (!label(t?.transitionId) || ids.has(t.transitionId) || !from || !to ||
        from.trackId !== t.trackId || to.trackId !== t.trackId || from.index+1 !== to.index ||
        seams.has(t.fromSegmentId) || t.atFrame !== end(from.range) || t.atFrame !== to.range.startFrame ||
        !(t.type === "cut" ? t.durationFrames === 0 :
          ["dissolve","wipe","fade_to_black"].includes(t.type) && positive(t.durationFrames) &&
          t.durationFrames <= from.range.durationFrames + to.range.durationFrames))
      fail("TRANSITION_ANCHOR",`$.transitions[${i}]`,"转场须唯一指向同轨相邻片段的实际切点，并有匹配的类型和时长。");
    ids.add(t?.transitionId); seams.add(t?.fromSegmentId);
  }
  const markers = new Set();
  for (const [i,m] of plan.markers.entries()) {
    if (!label(m?.markerId) || markers.has(m.markerId) || !frame(m.frame) || m.frame < root.startFrame ||
        m.frame >= end(root) || ("shotId" in m && !refs.has(m.shotId)))
      fail("MARKER_RANGE",`$.markers[${i}]`,"标记须有唯一 ID，落在半开区间内，引用的镜号须存在。");
    markers.add(m?.markerId);
  }
  return {valid:!errors.length,errors};
}

const isObject = value => value !== null && typeof value === "object" && !Array.isArray(value);

export function validateSequenceRhythmSpecSemantics(payload, errors) {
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
