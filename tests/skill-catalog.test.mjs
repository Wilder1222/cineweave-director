import test from "node:test";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { parseJsonStrict } from "../scripts/canonical-json.mjs";
import {
  PRODUCTION_FILES, createSkillExportPlan, loadSkillCatalog, resolveImplementationOwner, validateSkillCatalog,
} from "../scripts/skill-catalog.mjs";
import { validateRepositoryArtifacts, validateRepositoryArtifactTrees } from "../scripts/validate-repository.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const NAMES = ["cineweave-director", "cineweave-platform", "cineweave-reference", "cineweave-review"];
const [DIRECTOR, PLATFORM, REFERENCE, REVIEW] = NAMES;
const CORE = `skills/${DIRECTOR}`;
const PROJECTION = "cineweave_codex_prompt_projection_plan";
const HELPERS = [
  "adapt-studio-input.mjs",
  "check-delivery.mjs", "check-video-plan.mjs", "check-audio-returns.mjs",
  "check-shot-review.mjs", "check-change-impact.mjs", "check-handoff.mjs", "editorial-timeline.mjs", "contract-shape.mjs",
  "parse-json.mjs", "read-style-card.mjs",
];
const sort = (values) => [...values].sort((left, right) => left.localeCompare(right, "en"));
const clone = (value) => structuredClone(value);

const [sourceCatalog, contracts, lifecycle, index] = await Promise.all([
  loadSkillCatalog(ROOT),
  readFile(join(ROOT, CORE, "contracts.json"), "utf8").then(parseJsonStrict),
  readFile(join(ROOT, CORE, "reference-lifecycle.json"), "utf8").then(parseJsonStrict),
  readFile(join(ROOT, CORE, "resources/contracts/index.json"), "utf8").then(parseJsonStrict),
]);
const authority = { contracts, lifecycle, index };

test("Kling 4.5 routes resolve separately from 4.0 and anime examples close their shot and image budgets", async () => {
  const guide = "video-model-practices-2026-10.md";
  const source = await readFile(join(ROOT, CORE, "references/optional", guide), "utf8");
  const section = source.match(/^### Kling 4\.5 Preview\r?\n([\s\S]*?)(?=^### )/m)?.[1];
  assert.ok(section && /^### Kling 4\.0\r?$/m.test(source));
  for (const file of [
    `${CORE}/SKILL.md`, `skill-sources/${PLATFORM}/SKILL.md`,
    `${CORE}/references/routes/storyboard-rhythm.md`, `${CORE}/references/routes/review-repair.md`,
    `${CORE}/references/optional/video-platform-adaptation.md`,
  ]) {
    assert.ok((await readFile(join(ROOT, file), "utf8")).includes(guide + "#kling-45-preview"), file);
  }
  const examples = section.split(/^#### /m).filter(part => part.startsWith("条件稿 "));
  const modes = new Set();
  for (const example of examples) {
    const [, mode, seconds] = example.match(/^条件稿 .*?｜(.+?)，(\d+) 秒/) ?? [];
    assert.ok(Number(seconds) >= 3 && Number(seconds) <= 45, example.split("\n")[0]);
    modes.add(mode);
    const body = example.match(/\*\*视频复制稿\*\*\s+```text\s+([\s\S]*?)```/)?.[1];
    assert.ok(body?.startsWith(seconds + " 秒"), mode);
    let cursor = 0;
    for (const [, start, end] of body.matchAll(/^(\d+)–(\d+) 秒｜/gm)) {
      assert.equal(Number(start), cursor, mode);
      assert.ok(Number(end) > cursor, mode);
      cursor = Number(end);
    }
    assert.equal(cursor, Number(seconds), mode);
    const ids = [...example.matchAll(/^\| \d+ \| `([\w-]+)` \|/gm)].map(match => match[1]);
    assert.equal(ids.length, new Set(ids).size);
    if (mode === "API 多图") {
      assert.ok(ids.length >= 1 && ids.length <= 9);
      assert.ok(example.includes(`duration=${seconds}`));
    }
    if (mode === "网页首帧") assert.equal(ids.length, 0);
    assert.deepEqual(new Set([...body.matchAll(/@([\w-]+)/g)].map(match => match[1])), new Set(ids));
  }
  assert.ok(modes.has("网页首帧") && modes.has("API 多图"));
});

test("film reference library exposes exactly twelve live directions separately from animation and method cards", async () => {
  const optional = join(ROOT, CORE, "references/optional");
  const [entry, live, animation, skill, style, reference] = await Promise.all([
    readFile(join(optional, "film-television-reference-library.md"), "utf8"),
    readFile(join(optional, "live-action-reference-directions.md"), "utf8"),
    readFile(join(optional, "animation-reference-directions.md"), "utf8"),
    readFile(join(ROOT, CORE, "SKILL.md"), "utf8"),
    readFile(join(ROOT, CORE, "references/routes/style.md"), "utf8"),
    readFile(join(ROOT, CORE, "references/routes/reference-evidence.md"), "utf8"),
  ]);
  const liveIds = [
    "live-youth-friends", "live-urban-family", "live-workplace-ensemble", "live-town-rural",
    "live-grounded-suspense", "live-republican-street", "live-war-field", "live-song-everyday",
    "live-song-court", "live-ming-court", "live-ming-jianghu", "live-natural-xianxia",
  ];
  const animationIds = ["anim-2d-everyday", "anim-2d-fantasy", "anim-ink-line", "anim-3d-eastern-fantasy"];
  assert.deepEqual([...live.matchAll(/^## (live-[a-z-]+)$/gm)].map((match) => match[1]), liveIds);
  assert.deepEqual([...animation.matchAll(/^## (anim-[a-z0-9-]+)$/gm)].map((match) => match[1]), animationIds);
  for (const id of liveIds) assert.ok(entry.includes(`live-action-reference-directions.md#${id}`));
  for (const id of animationIds) assert.ok(entry.includes(`animation-reference-directions.md#${id}`));
  for (const card of live.split(/^## live-[a-z-]+$/m).slice(1)) {
    for (const field of ["题材与时代", "参考作品与范围", "美术", "光线与摄影", "服装妆造", "情绪与用途", "禁用与验收"]) {
      assert.ok(card.includes(`**${field}：**`), `live direction needs ${field}`);
    }
  }
  for (const text of [skill, style, reference]) assert.ok(text.includes("film-television-reference-library.md"));
  for (const name of ["film-television-reference-library", "live-action-reference-directions", "animation-reference-directions"]) {
    const registration = lifecycle.references.find((value) => value.path === `references/optional/${name}.md`);
    assert.equal(registration?.lifecycle, "optional");
    assert.ok(registration.loadContexts.includes("style") && registration.loadContexts.includes("reference_evidence"));
  }
  const methods = await readFile(join(optional, "master-style-presets.md"), "utf8");
  const methodIds = [
    "hitchcock-suspense", "kurosawa-ensemble", "wong-withheld-intimacy", "anderson-tableau",
    "cuaron-lubezki-immersion", "deakins-source-led", "martel-sonic-space", "varda-essay-observation",
  ];
  assert.deepEqual([...methods.matchAll(/^\| `([a-z-]+)` \|/gm)].map((match) => match[1]), methodIds);
  for (const id of methodIds) assert.ok(entry.includes(`\`${id}\``), `compatibility record needs ${id}`);
});

function catalogAtStage(source, stage) {
  const selected = clone(source);
  for (const [position, name] of NAMES.entries()) selected.skills[name].enabled = position < stage;
  return selected;
}

// Negative cases and stage fixtures start from explicit P1 flags even after a
// later production stage is enabled. Kind ownership still comes from source.
const catalog = catalogAtStage(sourceCatalog, 1);

// This reviewed profile comes only from the three canonical manifests and the
// fixed entry/helper inventory. No test or implementation scans directories.
function profileFiles(documents = authority) {
  return sort([
    ".codex-plugin/plugin.json", "LICENSE", `${CORE}/SKILL.md`, `${CORE}/agents/openai.yaml`,
    `${CORE}/contracts.json`, `${CORE}/reference-lifecycle.json`, `${CORE}/resources/contracts/index.json`,
    `${CORE}/resources/style-index.json`, `${CORE}/resources/story-styles.tsv`, `${CORE}/assets/adaptation-example.html`,
    ...PRODUCTION_FILES.map((path) => `${CORE}/${path}`),
    ...HELPERS.map((name) => `${CORE}/scripts/${name}`),
    ...documents.lifecycle.references.map((entry) => `${CORE}/${entry.path}`),
    ...documents.index.contracts.flatMap((entry) => [
      `${CORE}/resources/contracts/${entry.schema}`, `${CORE}/resources/contracts/${entry.example}`,
    ]),
    ...documents.index.supportSchemas.map((entry) => `${CORE}/resources/contracts/${entry.schema}`),
  ]);
}

function fixture(stage = 1, baseline = catalog) {
  const selected = catalogAtStage(baseline, stage);
  const documents = clone(authority);
  return { catalog: selected, ...documents, files: profileFiles(documents) };
}

function plan(value = fixture(), target) {
  const model = validateSkillCatalog(value.catalog, value);
  return createSkillExportPlan(ROOT, model, value, target);
}

async function temporarySource(t, text = JSON.stringify(catalog)) {
  const source = await mkdtemp(join(tmpdir(), "cineweave-catalog-"));
  t.after(async () => {
    const local = relative(resolve(tmpdir()), resolve(source));
    assert.ok(local !== "" && local !== ".." && !local.startsWith(`..${sep}`), "fixture cleanup stays inside tmpdir");
    await rm(source, { recursive: true, force: true });
  });
  await writeFile(join(source, "skill-catalog.json"), text, "utf8");
  return source;
}

test("production catalog preserves canonical authorities and derives its actual enabled owners", () => {
  const before = JSON.stringify({ sourceCatalog, ...authority });
  const model = validateSkillCatalog(sourceCatalog, authority);
  const enabled = NAMES.filter((name) => sourceCatalog.skills[name].enabled);
  assert.deepEqual(model.enabledSkills, enabled);
  assert.equal(Object.keys(model.targetKindOwners).length, 52);
  assert.equal(Object.keys(model.actualKindOwners).length, 52);
  for (const kind of contracts.contractKinds) {
    const target = sourceCatalog.targetKindOwners[kind];
    const implementation = enabled.includes(target) ? target : DIRECTOR;
    assert.equal(model.actualKindOwners[kind], implementation);
    assert.deepEqual(resolveImplementationOwner(model, kind), { targetSkill: target, implementationSkill: implementation });
  }
  assert.deepEqual(Object.values(model.targetKindOwners).reduce((totals, name) => {
    totals[name] = (totals[name] ?? 0) + 1;
    return totals;
  }, {}), { [DIRECTOR]: 43, [REFERENCE]: 4, [PLATFORM]: 1, [REVIEW]: 4 });
  for (const key of ["contracts", "lifecycle", "index"]) assert.equal(model[key], authority[key]);
  assert.deepEqual(resolveImplementationOwner(model, PROJECTION), { targetSkill: PLATFORM, implementationSkill: enabled.includes(PLATFORM) ? PLATFORM : DIRECTOR });
  for (const kind of contracts.routes.production_plan.produces) {
    assert.deepEqual(resolveImplementationOwner(model, kind), { targetSkill: DIRECTOR, implementationSkill: DIRECTOR });
  }
  assert.equal(JSON.stringify({ sourceCatalog, ...authority }), before, "catalog derivation is read-only");
});

test("legal stages derive enabled target owners without registering another current owner table", async (t) => {
  const syntheticP4Catalog = fixture(4).catalog;
  const before = JSON.stringify(syntheticP4Catalog);
  const independentP1 = fixture(1, syntheticP4Catalog);
  assert.deepEqual(validateSkillCatalog(independentP1.catalog, independentP1).enabledSkills, [DIRECTOR]);
  assert.deepEqual(independentP1.catalog.skills, catalog.skills, "P1 baseline resets all specialist flags even from a P4 catalog");
  assert.deepEqual(independentP1.catalog.targetKindOwners, clone(sourceCatalog.targetKindOwners), "stage reset preserves canonical target ownership");
  assert.equal(JSON.stringify(syntheticP4Catalog), before, "fixture construction preserves the supplied P4 catalog");
  const expected = [
    { [DIRECTOR]: 52 },
    { [DIRECTOR]: 51, [PLATFORM]: 1 },
    { [DIRECTOR]: 47, [REFERENCE]: 4, [PLATFORM]: 1 },
    { [DIRECTOR]: 43, [REFERENCE]: 4, [PLATFORM]: 1, [REVIEW]: 4 },
  ];
  for (let stage = 1; stage <= 4; stage += 1) {
    await t.test(`stage ${stage}`, () => {
      const value = fixture(stage, syntheticP4Catalog);
      const model = validateSkillCatalog(value.catalog, value);
      assert.deepEqual(model.enabledSkills, NAMES.slice(0, stage));
      assert.deepEqual(Object.values(model.actualKindOwners).reduce((totals, name) => {
        totals[name] = (totals[name] ?? 0) + 1;
        return totals;
      }, {}), expected[stage - 1]);
      for (const kind of contracts.contractKinds) {
        const resolved = resolveImplementationOwner(model, kind);
        assert.equal(resolved.targetSkill, catalog.targetKindOwners[kind]);
        assert.equal(resolved.implementationSkill, model.enabledSkills.includes(resolved.targetSkill) ? resolved.targetSkill : DIRECTOR);
      }
    });
  }
});

test("catalog rejects unknown fields, identities, owner changes, and skipped stages", async (t) => {
  const cases = [
    ["unknown catalog field", (value) => { value.catalog.actualKindOwners = {}; }, /Skill catalog fields mismatch/],
    ["wrong format", (value) => { value.catalog.format = "cineweave-skill-catalog/v2"; }, /format must be/],
    ["unknown identity", (value) => { value.catalog.skills["cineweave-extra"] = { enabled: false }; }, /skills fields mismatch/],
    ["missing identity", (value) => { delete value.catalog.skills[REVIEW]; }, /skills fields mismatch/],
    ["unknown skill field", (value) => { value.catalog.skills[PLATFORM].sourceRoot = "outside"; }, /fields mismatch/],
    ["non boolean", (value) => { value.catalog.skills[PLATFORM].enabled = "false"; }, /enabled must be boolean/],
    ["disabled director", (value) => { value.catalog.skills[DIRECTOR].enabled = false; }, /must always be enabled/],
    ["reference before platform", (value) => { value.catalog.skills[REFERENCE].enabled = true; }, /requires cineweave-platform/],
    ["review before reference", (value) => { value.catalog.skills[PLATFORM].enabled = true; value.catalog.skills[REVIEW].enabled = true; }, /requires cineweave-platform and cineweave-reference/],
    ["review before platform", (value) => { value.catalog.skills[REVIEW].enabled = true; }, /requires cineweave-platform and cineweave-reference/],
    ["missing kind", (value) => { delete value.catalog.targetKindOwners[PROJECTION]; }, /Catalog target root kinds mismatch.*missing/],
    ["unknown kind", (value) => { value.catalog.targetKindOwners.unknown = DIRECTOR; }, /Catalog target root kinds mismatch.*extra/],
    ["unknown owner", (value) => { value.catalog.targetKindOwners[PROJECTION] = "cineweave-extra"; }, /Unknown target Skill owner/],
    ["wrong projection owner", (value) => { value.catalog.targetKindOwners[PROJECTION] = DIRECTOR; }, /Target Skill owner.*must be cineweave-platform/],
    ["wrong prompt owner", (value) => { value.catalog.targetKindOwners.cineweave_codex_prompt_record = PLATFORM; }, /Target Skill owner.*must be cineweave-director/],
    ["wrong production owner", (value) => { value.catalog.targetKindOwners[contracts.routes.production_plan.produces[0]] = PLATFORM; }, /Target Skill owner.*must be cineweave-director/],
    ["wrong reference owner", (value) => { value.catalog.targetKindOwners[contracts.routes.reference_evidence.produces[0]] = DIRECTOR; }, /Target Skill owner.*must be cineweave-reference/],
    ["wrong review owner", (value) => { value.catalog.targetKindOwners[contracts.routes.review_repair.produces[0]] = DIRECTOR; }, /Target Skill owner.*must be cineweave-review/],
  ];
  for (const [label, mutate, error] of cases) {
    await t.test(label, () => {
      const value = fixture();
      mutate(value);
      assert.throws(() => validateSkillCatalog(value.catalog, value), error);
    });
  }
});

test("catalog requires unique and consistent roots across canonical routes and index", async (t) => {
  const cases = [
    ["wrong namespace", (value) => { value.index.skill = PLATFORM; }, /protocol namespace/],
    ["missing root", (value) => { value.contracts.contractKinds.pop(); }, /exactly 52 root kinds/],
    ["duplicate root", (value) => { value.contracts.contractKinds[0] = value.contracts.contractKinds[1]; }, /contains duplicates/],
    ["unknown route", (value) => { value.contracts.routes.other = value.contracts.routes.story; }, /contracts.routes fields mismatch/],
    ["duplicate route owner", (value) => { value.contracts.routes.story.produces.push(value.contracts.routes.brief_world.produces[0]); }, /owned by multiple routes/],
    ["unrouted kind", (value) => { value.contracts.routes.story.produces.pop(); }, /Route-produced root kinds mismatch/],
    ["unknown produced kind", (value) => { value.contracts.routes.story.produces.push("unknown"); }, /Route-produced root kinds mismatch/],
    ["wrong lifecycle route", (value) => { value.lifecycle.contextCatalog.route.pop(); }, /Lifecycle routes mismatch/],
    ["duplicate index kind", (value) => { value.index.contracts[0] = clone(value.index.contracts[1]); }, /Index root kinds contains duplicates/],
    ["missing index kind", (value) => { value.index.contracts.pop(); }, /Index root kinds mismatch/],
    ["unknown index kind", (value) => { value.index.contracts[0].kind = "unknown"; }, /Index domain does not match route owner/],
    ["wrong index domain", (value) => { value.index.contracts[0].domain = "story"; }, /Index domain does not match route owner/],
    ["support role as root", (value) => { value.index.contracts[0].role = "support"; }, /must have role root/],
  ];
  for (const [label, mutate, error] of cases) {
    await t.test(label, () => {
      const value = fixture();
      mutate(value);
      assert.throws(() => validateSkillCatalog(value.catalog, value), error);
    });
  }
});

test("strict catalog loading rejects duplicate JSON keys at every catalog level", async (t) => {
  const serialized = JSON.stringify(catalog);
  const cases = [
    ["top level", serialized.replace('"format":', '"format":"shadow","format":')],
    ["skill identity", serialized.replace('"skills":{', `"skills":{"${DIRECTOR}":{"enabled":false},`)],
    ["enabled flag", serialized.replace('"enabled":true', '"enabled":false,"enabled":true')],
    ["kind owner", serialized.replace('"targetKindOwners":{', `"targetKindOwners":{"${PROJECTION}":"${DIRECTOR}",`)],
  ];
  for (const [label, text] of cases) {
    await t.test(label, async (child) => {
      const source = await temporarySource(child, text);
      await assert.rejects(() => loadSkillCatalog(source), /Duplicate object key/);
    });
  }
});

test("temporary catalogs load exact identities and reject filesystem-controlled catalog fields", async (t) => {
  const source = await temporarySource(t);
  assert.deepEqual(clone(await loadSkillCatalog(source)), catalog);
  const changed = clone(catalog);
  changed.skills[PLATFORM].root = "../../outside";
  await writeFile(join(source, "skill-catalog.json"), JSON.stringify(changed), "utf8");
  await assert.rejects(() => loadSkillCatalog(source), /fields mismatch/);
});

test("P1 plugin contains the registered 220 files; director leaf contains 219 files", () => {
  const value = fixture();
  const plugin = plan(value);
  assert.equal(plugin.files.length, 220);
  assert.ok(plugin.files.includes(`${CORE}/production/cineweave-3d/scripts/cw.py`));
  assert.ok(plugin.files.includes(`${CORE}/production/cineweave-3d/scripts/proof.py`));
  assert.ok(plugin.files.includes(`${CORE}/production/cineweave-3d/scripts/production.py`));
  assert.ok(plugin.files.includes(`${CORE}/production/cineweave-3d/scripts/screening.html`));
  assert.ok(plugin.files.includes(`${CORE}/production/cineweave-3d/scripts/screening.py`));
  assert.ok(plugin.files.includes(`${CORE}/production/cineweave-3d/scripts/candidate_cut.py`));
  assert.ok(plugin.files.includes(`${CORE}/production/cineweave-houdini/guide.md`));
  assert.equal(plugin.files.filter((f) => f.endsWith("/SKILL.md")).length, 1);
  assert.equal(plugin.sourceFiles.length, 220);
  assert.deepEqual(plugin.files, value.files);
  assert.deepEqual(plugin.exports.map((entry) => entry.source), value.files);
  assert.ok(plugin.exports.every((entry) => entry.source === entry.destination));
  assert.deepEqual(plugin.skills.map((skill) => skill.name), [DIRECTOR]);
  assert.equal(plugin.skills[0].files.length, 218);
  assert.equal(plugin.skills[0].root, CORE);
  assert.equal(plugin.skills[0].sourceRoot, CORE);
  assert.equal(plugin.skills[0].destinationRoot, CORE);
  assert.equal(plugin.skills[0].actualKinds.length, 52);
  assert.equal(plugin.skills[0].targetKinds.length, 43);

  const leaf = plan(value, { type: "skill", name: DIRECTOR });
  assert.equal(leaf.files.length, 219);
  assert.equal(leaf.sourceFiles.length, 219);
  assert.equal(leaf.skills[0].root, ".");
  assert.equal(leaf.skills[0].destinationRoot, ".");
  assert.ok(leaf.files.includes("SKILL.md") && leaf.files.includes("LICENSE"));
  assert.ok(!leaf.files.includes(".codex-plugin/plugin.json"));
  assert.ok(leaf.files.every((path) => !path.startsWith("skills/")));
  assert.deepEqual(leaf.skills[0].files, sort(value.files.filter((path) => path.startsWith(`${CORE}/`)).map((path) => path.slice(CORE.length + 1))));
});

test("enabled specialists reuse all 183 core files and replace only their two authoring surfaces", async (t) => {
  for (let stage = 2; stage <= 4; stage += 1) {
    await t.test(`stage ${stage}`, () => {
      const value = fixture(stage);
      const exported = plan(value);
      assert.equal(exported.files.length, 37 + 183 * stage);
      assert.equal(exported.sourceFiles.length, 220 + 2 * (stage - 1));
      assert.equal(exported.exports.length, exported.files.length, "one source may have several destinations");
      assert.deepEqual(exported.skills.map((skill) => skill.name), NAMES.slice(0, stage));
      for (const skill of exported.skills) {
        assert.equal(skill.files.length, skill.name === DIRECTOR ? 218 : 183);
        assert.equal(skill.exports.length, skill.name === DIRECTOR ? 218 : 183);
        assert.equal(skill.sourceRoot, skill.name === DIRECTOR ? CORE : `skill-sources/${skill.name}`);
        for (const key of ["contracts", "lifecycle", "index"]) assert.equal(skill[key], value[key]);
        assert.deepEqual(skill.actualKinds, contracts.contractKinds.filter((kind) => {
          const target = catalog.targetKindOwners[kind];
          return (NAMES.slice(0, stage).includes(target) ? target : DIRECTOR) === skill.name;
        }));
        assert.deepEqual(skill.targetKinds, contracts.contractKinds.filter((kind) => catalog.targetKindOwners[kind] === skill.name));
        for (const entry of skill.exports) {
          const local = entry.destination.slice(skill.destinationRoot.length + 1);
          const ownEntry = skill.name !== DIRECTOR && ["SKILL.md", "agents/openai.yaml"].includes(local);
          assert.equal(entry.source, `${ownEntry ? skill.sourceRoot : CORE}/${local}`);
        }
        const leaf = plan(value, { type: "skill", name: skill.name });
        assert.equal(leaf.files.length, skill.name === DIRECTOR ? 219 : 184);
        assert.deepEqual(leaf.exports, sort([...skill.exports.map((entry) => entry.destination.slice(skill.destinationRoot.length + 1)), "LICENSE"]).map((destination) => ({
          source: destination === "LICENSE" ? "LICENSE" : skill.exports.find((entry) => entry.destination === `${skill.destinationRoot}/${destination}`).source,
          destination,
        })));
      }
    });
  }
});

test("export plan does not discover or create authoring roots from disk", async (t) => {
  const value = fixture(2);
  const source = await temporarySource(t, JSON.stringify(value.catalog));
  await mkdir(join(source, "skills", "cineweave-extra"), { recursive: true });
  await writeFile(join(source, "skills", "cineweave-extra", "rogue.md"), "must not export", "utf8");
  const model = validateSkillCatalog(await loadSkillCatalog(source), value);
  const exported = createSkillExportPlan(source, model, value);
  assert.equal(exported.files.length, 403);
  assert.ok(exported.sourceFiles.includes(`skill-sources/${PLATFORM}/SKILL.md`));
  assert.ok(!exported.files.some((path) => path.includes("cineweave-extra")));
  assert.deepEqual(sort(await readdir(source)), ["skill-catalog.json", "skills"]);
  await assert.rejects(() => readdir(join(source, "skill-sources")), /ENOENT/);
});

test("export targets are explicit and disabled leaves cannot be built", async (t) => {
  const cases = [
    ["disabled platform", { type: "skill", name: PLATFORM }, /Leaf Skill is disabled/],
    ["disabled reference", { type: "skill", name: REFERENCE }, /Leaf Skill is disabled/],
    ["disabled review", { type: "skill", name: REVIEW }, /Leaf Skill is disabled/],
    ["unknown name", { type: "skill", name: "cineweave-extra" }, /Unknown leaf Skill/],
    ["missing leaf name", { type: "skill" }, /Export target fields mismatch/],
    ["unknown target type", { type: "directory", name: DIRECTOR }, /Unknown export target type/],
    ["extra plugin root", { type: "plugin", root: "outside" }, /Export target fields mismatch/],
    ["extra leaf root", { type: "skill", name: DIRECTOR, root: "outside" }, /Export target fields mismatch/],
  ];
  for (const [label, target, error] of cases) await t.test(label, () => assert.throws(() => plan(fixture(), target), error));
});

test("unreviewed, missing, duplicate, and colliding canonical inventory paths fail before export", async (t) => {
  const cases = [
    ["extra file", (value) => { value.files.push(`${CORE}/references/rogue.md`); }, /Canonical profile files mismatch.*extra/],
    ["missing helper", (value) => { value.files = value.files.filter((path) => path !== `${CORE}/scripts/check-audio-returns.mjs`); }, /Canonical profile files mismatch.*missing/],
    ["duplicate destination", (value) => { value.files.push(value.files[0]); }, /contains duplicate paths/],
    ["file case collision", (value) => { value.files.push(`${CORE}/skill.md`); }, /case-colliding path/],
    ["directory case collision", (value) => { value.files.push(`${CORE}/References/other.md`); }, /case-colliding path/],
    ["file directory collision", (value) => { value.files.push("LICENSE/extra.md"); }, /file\/directory collision/],
    ["absolute path", (value) => { value.files.push("/outside/extra.md"); }, /must be relative/],
    ["parent escape", (value) => { value.files.push("../outside.md"); }, /not normalized or escapes/],
    ["non normalized path", (value) => { value.files.push(`${CORE}/references/../extra.md`); }, /not normalized or escapes/],
    ["Windows separators", (value) => { value.files.push("skills\\outside.md"); }, /safe forward-slash paths/],
    ["Windows drive", (value) => { value.files.push("C:/outside.md"); }, /safe forward-slash paths|must be relative/],
    ["Windows reserved name", (value) => { value.files.push(`${CORE}/references/CON.md`); }, /unsafe Windows path segment/],
    ["trailing dot", (value) => { value.files.push(`${CORE}/references/name./extra.md`); }, /unsafe Windows path segment/],
    ["alternate stream", (value) => { value.files.push(`${CORE}/references/file.md:stream`); }, /safe forward-slash paths/],
  ];
  for (const [label, mutate, error] of cases) {
    await t.test(label, () => {
      const value = fixture();
      mutate(value);
      assert.throws(() => plan(value), error);
    });
  }
});

test("manifest paths and resource counts cannot silently expand or shrink the shared profile", async (t) => {
  const cases = [
    ["missing reference", (value) => { value.lifecycle.references.pop(); }, /exactly 56 references/],
    ["extra reference", (value) => { value.lifecycle.references.push({ path: "references/extra.md" }); }, /exactly 56 references/],
    ["missing support schema", (value) => { value.index.supportSchemas.pop(); }, /exactly 4 support schemas/],
    ["duplicate reference", (value) => { value.lifecycle.references[0].path = value.lifecycle.references[1].path; }, /contains duplicate paths/],
    ["duplicate schema", (value) => { value.index.contracts[0].schema = value.index.contracts[1].schema; }, /contains duplicate paths/],
    ["duplicate example", (value) => { value.index.contracts[0].example = value.index.contracts[1].example; }, /contains duplicate paths/],
    ["reference escape", (value) => { value.lifecycle.references[0].path = "../outside.md"; }, /not normalized or escapes/],
    ["schema escape", (value) => { value.index.contracts[0].schema = "schemas/../../outside.json"; }, /not normalized or escapes/],
    ["example escape", (value) => { value.index.contracts[0].example = "../outside.json"; }, /not normalized or escapes/],
    ["reference extension", (value) => { value.lifecycle.references[0].path = "references/other.json"; }, /must be Markdown/],
    ["schema directory", (value) => { value.index.contracts[0].schema = "examples/wrong.json"; }, /schema must be under schemas/],
    ["example directory", (value) => { value.index.contracts[0].example = "schemas/wrong.json"; }, /example must be under examples/],
    ["reference case collision", (value) => { value.lifecycle.references[0].path = value.lifecycle.references[1].path.toUpperCase().replace(/^REFERENCES/, "references").replace(/\.MD$/, ".md"); }, /case-colliding path/],
  ];
  for (const [label, mutate, error] of cases) {
    await t.test(label, () => {
      const value = fixture();
      mutate(value);
      // Keep the caller inventory fixed so the plan validates manifest paths
      // independently, rather than trusting matching malformed declarations.
      assert.throws(() => plan(value), error);
    });
  }
});

test("owner resolution and plans reject forged derived maps or a second canonical authority", () => {
  const value = fixture();
  const model = validateSkillCatalog(value.catalog, value);
  assert.throws(() => resolveImplementationOwner(model, "unknown"), /Unknown root kind/);
  assert.throws(() => resolveImplementationOwner(model, "toString"), /Unknown root kind/);
  for (const key of ["enabledSkills", "targetKindOwners", "actualKindOwners"]) {
    const forged = clone(model);
    if (key === "enabledSkills") forged[key].push(PLATFORM);
    else forged[key][PROJECTION] = REVIEW;
    assert.throws(() => resolveImplementationOwner(forged, PROJECTION), /does not match its catalog/);
    assert.throws(() => createSkillExportPlan(ROOT, forged, value), /does not match its catalog/);
  }
  for (const key of ["contracts", "lifecycle", "index"]) {
    const conflicting = clone(value);
    conflicting[key].skillVersion = "conflicting-authority";
    assert.throws(() => createSkillExportPlan(ROOT, model, conflicting), /does not match catalog authority/);
  }
});

const artifactManifest = (directories = {}) => ({ format: "cineweave-repository-artifacts/v1", directories });

test("repository record declarations remain explicit and do not mutate their source", () => {
  const document = artifactManifest({
    ".codex": ["hooks.json"],
    "studio-review": ["nested/review.json", "summary.md"],
    "tests/evaluations/baby-animation-production": ["README.md"],
  });
  const before = clone(document);
  const checked = validateRepositoryArtifacts(document);
  assert.deepEqual(new Set(checked.directories["studio-review"]), new Set(document.directories["studio-review"]));
  assert.deepEqual(document, before);
  assert.deepEqual(validateRepositoryArtifacts(artifactManifest()).directories, {});
});

test("repository record declarations reject widened roots, escapes, duplicates and environment configuration", async (t) => {
  const cases = [
    ["unsupported root", artifactManifest({ research: ["notes.md"] }), /Unsupported repository artifact root/u],
    ["parent escape", artifactManifest({ "studio-review": ["../outside.md"] }), /not normalized or escapes/u],
    ["absolute path", artifactManifest({ "studio-review": ["/outside.md"] }), /must be relative/u],
    ["backslash path", artifactManifest({ "studio-review": ["nested\\review.md"] }), /must use forward slashes/u],
    ["dot segment", artifactManifest({ "studio-review": ["nested/./review.md"] }), /not normalized or escapes/u],
    ["duplicate path", artifactManifest({ "studio-review": ["review.md", "review.md"] }), /duplicate paths/u],
    ["case collision", artifactManifest({ "studio-review": ["Review.md", "review.md"] }), /case-colliding path/u],
    ["environment-specific MCP config", artifactManifest({ ".codex": ["config.toml"] }), /hooks\.json|inventory|mismatch/u],
    ["undeclared top-level field", { ...artifactManifest(), discover: true }, /fields mismatch/u],
  ];
  for (const [label, document, error] of cases) {
    await t.test(label, () => assert.throws(() => validateRepositoryArtifacts(document), error));
  }
});

test("repository record trees reject unlisted files, missing files, empty directories and junctions", async (t) => {
  const source = await temporarySource(t);
  const empty = artifactManifest();
  await assert.doesNotReject(validateRepositoryArtifactTrees(source, empty));
  const records = join(source, "studio-review");
  await mkdir(records);
  await writeFile(join(records, "review.md"), "# Explicit authored record\n");
  await assert.rejects(validateRepositoryArtifactTrees(source, empty), /Unregistered repository artifact root/u);
  const declared = artifactManifest({ "studio-review": ["review.md"] });
  await assert.doesNotReject(validateRepositoryArtifactTrees(source, declared));
  await writeFile(join(records, "unlisted.md"), "unlisted\n");
  await assert.rejects(validateRepositoryArtifactTrees(source, declared), /mismatch.*extra:.*unlisted\.md/u);
  await rm(join(records, "unlisted.md"));
  await assert.rejects(validateRepositoryArtifactTrees(source, artifactManifest({ "studio-review": ["review.md", "missing.md"] })), /mismatch.*missing:.*missing\.md/u);
  await mkdir(join(records, "undeclared-empty"));
  await assert.rejects(validateRepositoryArtifactTrees(source, declared), /Unexpected directory/u);
  await rm(join(records, "undeclared-empty"), { recursive: true });
  const outside = join(source, "outside");
  await mkdir(outside);
  await writeFile(join(outside, "secret.md"), "must not follow a link\n");
  await symlink(outside, join(records, "redirect"), process.platform === "win32" ? "junction" : "dir");
  await assert.rejects(validateRepositoryArtifactTrees(source, artifactManifest({ "studio-review": ["review.md", "redirect/secret.md"] })), /Symbolic links and junctions are not allowed/u);
  assert.equal(await readFile(join(outside, "secret.md"), "utf8"), "must not follow a link\n");
});

test("repository record manifest loading rejects duplicate JSON keys before tree validation", async (t) => {
  const source = await temporarySource(t);
  await writeFile(join(source, "repository-artifacts.json"), '{"format":"cineweave-repository-artifacts/v1","directories":{},"directories":{}}');
  await assert.rejects(validateRepositoryArtifactTrees(source), /Duplicate object key/u);
});

const routeNames = Object.keys(contracts.routes);
for (const [i, route] of routeNames.entries()) {
  test(`route dependency boundary: ${route}`, () => {
    const model = validateSkillCatalog(sourceCatalog, authority);
    const [guide] = model.dependencies[route].filter(path => path.startsWith("references/routes/"));
    assert.deepEqual(lifecycle.references.find(r => r.path === guide).loadContexts, [route]);
    const bad = clone(authority);
    bad.contracts.routes[route].references = contracts.routes[routeNames[(i+1)%routeNames.length]].references;
    assert.throws(() => validateSkillCatalog(sourceCatalog, bad), new RegExp(route + "[.]references"));
    const misrouted = clone(authority);
    misrouted.lifecycle.references.find(r => r.path === guide).loadContexts = ["multi_route"];
    assert.throws(() => validateSkillCatalog(sourceCatalog, misrouted), /invalid lifecycle binding/);
  });
}
