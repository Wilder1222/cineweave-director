import test from "node:test";
import assert from "node:assert/strict";
import { readFile, mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { readStyleCards, recommendStyles, parseStyleDocument, STYLE_DOCUMENTS, VIDEO_MODELS, formatStyleCards } from "../skills/cineweave-director/scripts/read-style-card.mjs";
import { selectSection } from "../scripts/measure-resource-load.mjs";

const root = new URL("../skills/cineweave-director/", import.meta.url);
const documents = await Promise.all(STYLE_DOCUMENTS.map(async path => ({path, text: await readFile(new URL(path, root), "utf8")})));
const inventory = documents.flatMap(doc => parseStyleDocument(doc.text, doc.path));

test("all ID and name selections preserve complete authored formula bytes and exact source lines", async () => {
  assert.equal(inventory.filter(card => /^(CG|MU)/u.test(card.id)).length, 68);
  for (const card of inventory) {
    const selected = await readStyleCards([card.id, card.name]);
    assert.equal(selected.length, 1);
    assert.equal(selected[0].text, card.text);
    const doc = documents.find(value => value.path === card.path).text;
    assert.equal(doc.split("\n").slice(card.startLine - 1, card.endLine).join("\n") + (card.text.endsWith("\n") ? "\n" : ""), card.text);
    assert.ok(card.revision >= 1);
  }
});

test("video presets link three distinct frame times from one source and separate observations from both prompts", async () => {
  const cards = inventory.filter(card => VIDEO_MODELS[card.id.slice(0, 2)]);
  assert.equal(cards.length, 48);
  for (const prefix of Object.keys(VIDEO_MODELS)) {
    assert.deepEqual(cards.filter(card => card.id.startsWith(prefix)).map(card => card.id).sort(),
      Array.from({length:8}, (_, i) => prefix + "0" + (i + 1)));
  }
  const sources = new Set();
  for (const card of cards) {
    const selected = await readStyleCards([card.aliases[1], card.id.toLowerCase() + "@r2"]);
    assert.deepEqual(selected.map(item => item.id), [card.id]);
    const refs = [...card.text.matchAll(/\[([ABC]) ([\d.]+)s\]\((https:\/\/[^)]+\.mp4)#t=([\d.]+)\)/gu)];
    assert.deepEqual(refs.map(ref => ref[1]), ["A", "B", "C"]);
    assert.equal(new Set(refs.map(ref => ref[3])).size, 1);
    sources.add(refs[0][3]);
    let previous = -1;
    for (const [,label,seconds,,fragment] of refs) {
      assert.equal(seconds, fragment);
      assert.ok(Number(seconds) > previous);
      previous = Number(seconds);
      assert.ok(card.text.includes("- " + label + "　"));
    }
    const prompts = [...card.text.matchAll(/```text\n([\s\S]*?)\n```/gu)];
    assert.equal(prompts.length, 2);
    const motion = prompts[1][1];
    if (card.id.startsWith("MG")) assert.match(motion, /^主体　.*\n场景　.*\n动作　.*\n光线　.*\n镜头　.*\n声音　.*no music/u);
    if (card.id.startsWith("HW")) assert.ok(motion.includes("one continuous shot, no cuts"));
    if (card.id.startsWith("WN")) assert.match(motion, /镜头一 0–(\d+) 秒.*镜头二 \1–\d+ 秒.*无背景音乐/u);
    for (const [, body] of prompts) {
      assert.ok(body.trim().length > 0);
      assert.doesNotMatch(body, /https?:|\.png|\.mp4|KL\d\d/u);
    }
  }
  assert.equal(sources.size, cards.length);
  await assert.rejects(readStyleCards(["KL01@r1"]), /current revision is r2/u);
});

test("visual styles select across sources, deduplicate aliases and keep drama stills distinct", async () => {
  const cards = inventory.filter(card => card.style);
  assert.equal(cards.length, 50);
  assert.equal(new Set(cards.map(card => card.family)).size, 6);
  for (const card of cards) {
    assert.ok(card.stylePrompt.length > 30);
    assert.ok((await readStyleCards([card.style])).some(item => item.id === card.id));
  }
  const result = await readStyleCards(["三渲二", "国风水墨", "偶像韩剧", "中式古装", "中式仙侠", "红黑剪影", "绯黑断墨·剪影搏击", "碧水天门·仙境飞越"]);
  assert.deepEqual(result.map(c => c.id), ["HW01","MG07","HW04","KR01","SD02","WN01","KF02","KL02"]);
  const still = result.find(c => c.id === "KR01").text;
  assert.equal([...still.matchAll(/\[[ABC] 1200×\d+\]\(https:\/\/dnm\.nflximg\.net\//gu)].length, 3);
  assert.doesNotMatch(still, /#t=/u);
  assert.equal(still.split("\x60\x60\x60text").length, 3);
});

test("screenplay cues return relevant visual references, including cross-document anime and drama stills", async () => {
  for (const [brief,id] of [
    ["仙侠 师徒 宗门 御剑 飞升","WN01"], ["北宋 宫女 家书 母女","SD02"],
    ["前任 重逢 递伞","KR01"], ["虚拟偶像 舞台 抬眼","HW01"],
    ["水墨 送别 孤舟 渡口","MG07"], ["水墨 武侠 剑客 比武","HW04"],
    ["日常番 放学 同桌 毕业","KL05"], ["国漫 修仙 觉醒 法器 群像","WN08"],
    ["野生动物 林间 觅食","SD07"], ["美妆广告 精华液 瓶身","WN05"],
  ]) {
    const candidates = await recommendStyles(brief);
    assert.equal(candidates[0]?.id,id,brief);
    assert.ok(candidates.length <= 3);
    assert.equal(new Set(candidates.map(c => c.style)).size,candidates.length);
    assert.match(candidates[0].source, id==="KR01" ? /netflix\.com/u : /#t=/u);
    assert.ok(candidates[0].stylePrompt);
  }
  assert.deepEqual(await recommendStyles("深蓝 暖光 夜晚 15秒 Kling"),[]);
});

test("recommendation respects medium and explicit exclusions without frequency bias", async () => {
  const mixed = "赛车 决赛 弯道 " + "前任 重逢 ".repeat(15);
  const ids = async (text, options) => (await recommendStyles(text,options)).map(item => item.id);
  assert.deepEqual(await ids(mixed),["KF01","KR01"]);
  assert.deepEqual(await ids(mixed,{exclude:["赛车电影"]}),["KR01"]);
  assert.deepEqual(await ids(mixed,{exclude:["KF01","偶像韩剧"]}),[]);
  assert.deepEqual(await ids("武侠 师徒 交手",{medium:"真人"}),["SD08"]);
  assert.deepEqual(await ids("武侠 师徒 交手",{medium:"二维"}),["HW04"]);
  await assert.rejects(recommendStyles(mixed,{exclude:["无此画法"]}),/Unknown style exclusion/u);
  await assert.rejects(recommendStyles(mixed,{medium:"other"}),/Unknown medium/u);
  const helper = fileURLToPath(new URL("scripts/read-style-card.mjs",root));
  const result = spawnSync(process.execPath,[helper,"--json","--recommend","--medium=真人","--exclude=KF01",mixed],{cwd:tmpdir(),encoding:"utf8"});
  assert.equal(result.status,0,result.stderr);
  assert.deepEqual(JSON.parse(result.stdout).map(c => c.id),["KR01"]);
});

test("name punctuation and directory aliases resolve to current independent cards without restoring retired makeup", async () => {
  const selected = await readStyleCards(["宋韵清雅古偶柔光", "杏露薄妆 清雅日常"]);
  assert.deepEqual(selected.map(card => `${card.id}@r${card.revision}`), ["CG11@r2", "MU14@r3"]);
  assert.deepEqual((await readStyleCards(["章节主色·东方写意（r1）"])).map(c => `${c.id}@r${c.revision}`), ["CG05@r2"]);
  const [current] = await readStyleCards(["黛眉朱砂·古城端丽"]);
  assert.equal(current.revision, 3);
  assert.equal(current.name, "杏露薄妆·清雅日常");
  assert.deepEqual((await readStyleCards(["CG11"])).map(c => c.id), ["CG11"]);
  assert.deepEqual((await readStyleCards(["MU28"])).map(c => c.id), ["MU28"]);
});

test("unknown, retired revision and ambiguous names fail explicitly with no partial successful selection", async () => {
  await assert.rejects(readStyleCards(["CG11", "not-a-card"]), /Unknown card/u);
  await assert.rejects(readStyleCards(["MU14@r1"]), /current revision is r3/u);
  const temporary = await mkdtemp(resolve(tmpdir(), "cw-card-reader-"));
  try {
    await mkdir(resolve(temporary, "references/optional"), {recursive:true});
    await writeFile(resolve(temporary, STYLE_DOCUMENTS[0]), "## CG01 同一名称\n**卡片修订：**1。\n色彩规则\n");
    await writeFile(resolve(temporary, STYLE_DOCUMENTS[1]), "## MU01 同一名称\n卡片修订1；\n妆容规则");
    for (const file of STYLE_DOCUMENTS.slice(2)) await writeFile(resolve(temporary, file), "");
    await assert.rejects(readStyleCards(["同一名称"], {skillRoot:temporary}), /Ambiguous card/u);
    const [last] = await readStyleCards(["MU01"], {skillRoot:temporary});
    assert.equal(last.endLine, 3);
  } finally { await rm(temporary, {recursive:true,force:true}); }
});

test("reader CLI works from another cwd, emits only requested full cards, and does not modify source", async () => {
  const helper = new URL("scripts/read-style-card.mjs", root);
  const before = await Promise.all(documents.map(doc => readFile(new URL(doc.path, root))));
  const result = spawnSync(process.execPath, [fileURLToPath(helper), "CG11", "MU14"], {cwd:tmpdir(),encoding:"utf8"});
  assert.ifError(result.error); assert.equal(result.status,0,result.stderr);
  assert.equal(result.stdout,formatStyleCards(await readStyleCards(["CG11","MU14"])));
  assert.equal((result.stdout.match(/^## (?:CG|MU)\d{2} /gmu)??[]).length,2);
  for (let i=0;i<documents.length;i++) assert.deepEqual(await readFile(new URL(documents[i].path,root)),before[i]);
});

test("section measurement includes nested expression guidance and stops before unrelated scenario stages", async () => {
  const text = await readFile(new URL("references/optional/prompt-detail-standard.md",root),"utf8");
  const span = selectSection(text,"人物"), selected = text.slice(span.start,span.end);
  assert.ok(selected.includes("### 人物情绪与表情生成"));
  assert.equal(selected.includes("## 场景"),false);
  assert.equal(selected.includes("## 图生视频"),false);
  assert.throws(()=>selectSection(text,"镜头与分镜"),/resolve once/u);
});

test("AN01 resolves the animated short separately from endurance sports",async()=>{
  const selected=await readStyleCards(["马拉松风格","Marathon","Marathon 美术","Marathon style","图形科幻动画","AN01@r1"]);
  assert.deepEqual(selected.map(c=>c.id),["AN01"]);
  const {text}=selected[0];
  assert.equal(new Set([...text.matchAll(/\[[ABC] 2500×1251\]\((https:\/\/images\.squarespace-cdn\.com\/[^)]+)\)/gu)].map(m=>m[1])).size,3);
  assert.doesNotMatch(text,/#t=/u);
  assert.equal(text.split("```text").length,3);
  for(const brief of ["跑者穿过补给站，参考 Marathon 画风","马拉松风格","参考《Marathon》动画短片","Marathon 美术","Marathon style","按 Marathon 动画短片的风格","采用《Marathon》的动画短片画风","仿生人穿过检修通道，义体贴着工业导视","用工程图与硬边色面表现仿生关节，科幻动画","机械眼的剖面做成平面构成"]){
    const [card]=await recommendStyles(brief,{medium:"动画"});
    assert.equal(card?.id,"AN01",brief);
    assert.match(card.source,/albertomielgo\.com\/marathon/u);
  }
  for(const [brief,options] of [
    ["马拉松比赛，长跑选手在补给站喝水",{}],
    ["城市马拉松美术设计，跑者与配速员",{}],
    ["马拉松美术，为跑团设计完赛奖牌",{}],
    ["只把图形科幻动画翻译成英文",{}],
    ["机械眼特写，真人实拍",{}],
    ["北京马拉松美术设计，奖牌与号码布",{}],
    ["马拉松动画短片，配速员陪最后一名跑者冲线",{}],
    ["只拍纯真人，义体与几何剖面",{}],
    ["Marathon runners at the finish line",{}],
    ["不要马拉松风格，做水墨",{}],
    ["仿生人走过工业导视",{medium:"真人"}],
    ["义体进入检修通道",{exclude:["Marathon"]}],
  ]) assert.ok(!(await recommendStyles(brief,options)).some(c=>c.id==="AN01"),brief);
});
