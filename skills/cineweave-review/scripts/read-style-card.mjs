#!/usr/bin/env node
// Read-only projection of the authored cards; no second formula or alias registry.
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { resolve, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const STYLE_DOCUMENTS = Object.freeze([
  "references/optional/color-grading-presets.md",
  "references/optional/makeup-style-presets.md",
  "references/optional/animation-reference-directions.md",
  "references/optional/video-style-presets.md",
]);
export const VIDEO_MODELS = Object.freeze({
  SD: "Seedance 2.5", MG: "MAGI-2", HW: "HappyWan", WN: "Wan 3.0", KF: "Kling 4.0", KL: "Kling 4.5 Preview",
});
const cardId = "(?:CG|MU|KR|AN|" + Object.keys(VIDEO_MODELS).join("|") + ")\\d{2}";
const cardHeading = new RegExp("^(" + cardId + ") (.+)$", "u");
const cardRow = new RegExp("^\\| (" + cardId + ")(?:@r\\d+)? \\| ([^|]+) \\|([^|]*)\\|", "u");
const cardVersion = new RegExp("^(" + cardId + ")@r(\\d+)$", "iu");
const exactId = new RegExp("^" + cardId + "$", "u");
const normalize = value => value.normalize("NFKC").toLowerCase().replace(/[\s\p{P}\p{S}]/gu, "");
const hash = value => createHash("sha256").update(value).digest("hex");

export function parseStyleDocument(text, path) {
  const lines = text.split("\n");
  const sourceSha256 = hash(text);
  const headings = [...text.matchAll(/^## (.+)$/gmu)];
  const cards = [];
  for (let i = 0; i < headings.length; i++) {
    const match = cardHeading.exec(headings[i][1].trim());
    if (!match) continue;
    const start = headings[i].index, end = headings[i + 1]?.index ?? text.length;
    const body = text.slice(start, end);
    const revisions = [...body.matchAll(/(?:\*\*卡片修订：\*\*|卡片修订|原创卡@r)(\d+)/gu)];
    if (revisions.length !== 1 || Number(revisions[0][1]) < 1) throw new Error(`${match[1]} must declare exactly one positive card revision`);
    const startLine = text.slice(0, start).split("\n").length;
    const endLine = startLine + body.split("\n").length - (body.endsWith("\n") ? 2 : 1);
    cards.push({ id: match[1], name: match[2], revision: Number(revisions[0][1]), path,
      startLine, endLine, sourceSha256, aliases: [], text: body });
  }
  for (const line of lines) {
    const row = cardRow.exec(line);
    if (!row) continue;
    const card = cards.find(value => value.id === row[1]);
    if (!card) throw new Error(`Directory points to missing ${row[1]}`);
    card.aliases.push(row[2].trim().replace(/（[^）]*动画[^）]*）/gu, ""));
    if (VIDEO_MODELS[card.id.slice(0, 2)]) card.aliases.push(row[3].trim());
    if (card.id.startsWith("CG")) {
      const alias = row[3].trim().replace(/（r\d+）/gu, "");
      if (!["无", "同主名称"].includes(alias)) card.aliases.push(alias, row[3].trim());
    }
  }
  for (const card of cards) {
    if (!VIDEO_MODELS[card.id.slice(0, 2)] && !/^(?:KR|AN)/u.test(card.id)) continue;
    card.family = card.text.match(/^\*\*视觉门类\*\*　(.+)$/mu)?.[1];
    card.style = card.name.split("·")[0];
    card.stylePrompt = card.text.match(/^\*\*风格提示词\*\*　(.+)$/mu)?.[1];
    const aliases = card.text.match(/^<!-- 检索别名 (.+) -->$/mu)?.[1].split("、") ?? [];
    card.aliases = [...new Set([card.name, ...card.aliases, ...aliases])];
    if (!card.family || !card.stylePrompt) throw new Error("Missing visual style: " + card.id);
  }
  // A retired makeup name resolves to its current card, never its retired formula.
  for (const migration of text.matchAll(/(MU\d{2}) 旧版「([^」]+)」/gu)) {
    const card = cards.find(value => value.id === migration[1]);
    if (!card) throw new Error(`Migration points to missing ${migration[1]}`);
    card.aliases.push(migration[2]);
  }
  return cards;
}

async function readDocuments(skillRoot, paths) {
  const documents = await Promise.all(paths.map(async path => ({ path, text: await readFile(resolve(skillRoot, path), "utf8") })));
  const cards = documents.flatMap(doc => parseStyleDocument(doc.text, doc.path));
  if (new Set(cards.map(card => card.id)).size !== cards.length) throw new Error("Duplicate card ID");
  return {documents, cards};
}

export async function readStyleInventory({skillRoot=ROOT}={}) {
  const {documents,cards} = await readDocuments(skillRoot,STYLE_DOCUMENTS);
  // The cross-model index also points to KL and AN cards authored in the animation guide.
  const index = documents.find(doc => doc.path.endsWith("/video-style-presets.md")).text;
  const byId = new Map(cards.filter(card => card.style).map(card => [card.id, card]));
  for (const row of index.split("\n")) {
    const id = row.match(/· ([A-Z]{2}\d{2})\]\(/u)?.[1];
    if (!id) continue;
    const [, style, , , media, subjects, beats] = row.split("|").map(s => s.trim());
    const card = byId.get(id);
    if (!card || card.style !== style || card.fit || !media || !subjects || !beats) throw new Error("Invalid visual style index: " + id);
    card.fit = { media: media.split("/"), subjects: subjects.split("、"), beats: beats.split("、") };
    if (card.fit.media.some(value => !Object.hasOwn(mediaGroups,value)) ||
        Object.values(card.fit).some(list=>list.some(term=>!term.trim()) || new Set(list).size!==list.length)) {
      throw new Error("Invalid media or cue list: " + id);
    }
  }
  for (const card of byId.values()) if (!card.fit) throw new Error("Missing visual style index: " + card.id);
  return cards;
}

const mediaGroups = {
  真人: ["真人"], 动画: ["动画", "二维", "三维", "三渲二", "定格", "绘画"],
  二维: ["二维", "绘画"], 三维: ["三维"], 三渲二: ["三渲二"], 定格: ["定格"], 绘画: ["绘画"],
};

const matcherVersion = "5";
function documentFor(id) {
  return STYLE_DOCUMENTS[{CG:0,MU:1,KL:2,AN:2}[id.slice(0,2)] ?? 3];
}

export async function createStyleIndex(skillRoot=ROOT) {
  const inventory=await readStyleInventory({skillRoot});
  const names=new Map();
  for (const c of inventory) {
    if (c.path!==documentFor(c.id)) throw Error("Card in wrong document: "+c.id);
    for (const name of [c.id,c.name,...c.aliases]) {
      const key=normalize(name);
      if (!key || (names.has(key) && names.get(key)!==c.id)) throw Error("Duplicate or empty style alias: "+name);
      names.set(key,c.id);
    }
  }
  const sources={};
  const cards=inventory.filter(c=>c.fit).map(c=>{
    if (names.has(normalize(c.style)) || !c.text.split("\n").some(line=>line.startsWith("[") && line.includes("[A ") && line.includes("[B ") && line.includes("[C "))) {
      throw Error("Ambiguous style group or missing references: "+c.id);
    }
    sources[c.path]=c.sourceSha256;
    const {id,revision,style,name,family,aliases,fit}=c;
    return {id,revision,style,name,family,aliases,fit};
  });
  const payload = {format:"cineweave-style-index/v1",sources,cards};
  return {...payload,digest:hash(JSON.stringify(payload))};
}

const indexFile = "resources/style-index.json";
function parseIndex(raw) {
  const data=JSON.parse(raw);
  if(!data || typeof data!=="object" || Array.isArray(data)) throw Error("Expected an index object");
  const {digest,...index}=data;
  if(index.format!=="cineweave-style-index/v1" || hash(JSON.stringify(index))!==digest)
    throw Error("Invalid style index digest");
  if(!Array.isArray(index.cards) || !index.cards.length || !index.sources || typeof index.sources!=="object")
    throw Error("Missing cards or sources");
  const ids=new Set();
  const text=v=>typeof v==="string" && v.trim().length>0;
  const strings=v=>Array.isArray(v) && v.every(text);
  for(const [i,c] of index.cards.entries()) {
    if(!c || ![c.id,c.style,c.family,c.name].every(text) || ids.has(c.id) ||
       !Number.isInteger(c.revision) || !strings(c.aliases) || !strings(c.fit?.media) ||
       !strings(c.fit?.subjects) || !strings(c.fit?.beats) || !text(index.sources[documentFor(c.id)]))
      throw Error("Invalid card or missing source at cards["+i+"]");
    ids.add(c.id);
  }
  return data;
}

async function loadIndex(skillRoot, optional=false) {
  let raw;
  try {
    raw=await readFile(resolve(skillRoot,indexFile),"utf8");
  } catch(error) {
    if(error.code!=="ENOENT") throw error;
    return optional ? null : createStyleIndex(skillRoot);
  }
  try {
    return parseIndex(raw);
  } catch(error) {
    if(optional) return null;
    throw Error(indexFile+": "+error.message,{cause:error});
  }
}

function matches(card,query) {
  return [card.id,card.style,card.family,...card.aliases].some(name=>normalize(name)===normalize(query));
}

// Only rank positive story evidence. A scope instruction is distinct from a
// negated action in the story (e.g. 主人公不愿松手).
function resolveMarathon(text) {
  // A named visual reference can accompany a race. An event brief alone
  // supplies neither the artwork nor a preference for science fiction.
  const race=/马拉松(?:赛|选手|运动员|训练)|跑者|配速|长跑|补给站|跑团|全马|半马|奖牌|号码布|起跑|冲线|完赛|路跑|半程|全程马拉松|城市马拉松|国际马拉松|越野马拉松/u.test(text);
  return text.replace(/《(?:marathon|马拉松)》(?:的)?(?:动画短片|动画|短片|游戏|美术|画风|风格|视觉设计)?|(?:\bmarathon|马拉松)\s*(?:的)?(?:动画短片|美术|视觉设计|视觉风格|动画风格|画风|风格|style\b)/gu,
    (term,offset)=>{
      const lead=text.slice(Math.max(0,offset-12),offset);
      const named=term.startsWith("《") || /(?:参考|采用|借鉴|沿用|使用|按照|按|套用|致敬|类似|游戏|短片|借用|模仿)\s*$/u.test(lead);
      return named || !race ? "工业图形动画" : "长跑赛事";
    });
}

function storyEvidence(brief) {
  const text=resolveMarathon(brief.normalize("NFKC").toLowerCase());
  // Keep editorial requests out of recommendation, even if a film title
  // or quoted phrase contains an exact style or genre.
  const editing=/(?:只|仅)(?:需|要|做|请|帮我)?(?:翻译|纠错|校对|改错|润色|提取|统计|转写|输出正文|给正文|[^,。!?;]{0,8}(?:台词|对白|译文|错字|错别字|字幕|标点|字数|断句|译成|翻成|文件名|时间码|拼音|原文|片名|分辨率|语法|出处|格式))/u;
  const decline=/(?:请勿|不要|不需(?:要)?|无需|禁止|不做|不作|不必|暂不|别|先不)(?:再|给我|进行)?(?:推荐(?:风格|画风|视觉方向)?|选型|选风格|风格建议|定风格|指定画风|提供风格|选画风)(?=[,。!?;\s]|$)/u;
  // Names in a schedule, glossary or sound edit describe the material being
  // edited. An explicit request to choose visuals can accompany such a task.
  const select=/(?:推荐|挑选|选择|匹配|比较|确定).{0,8}(?:画风|风格|视觉方向|美术方向|参考图)/u;
  const administrative=/(?:文件夹名|文件名|目录名)|(?:表格|预算表|排期表|电子表|拍摄日期|通告单|立项表).{0,26}(?:删|修改|更改|改成|改为|调整|填入|替换|排序|移除)/u;
  const nonVisual=/(?:音轨|音量|响度).{0,10}(?:调|降低|提高|减|加)|(?:画面不动|只调声音|只做混音|只做降噪)|(?:写|给|改|补)(?:[一二两三四五六七八九十0-9]+[句段行条])[^,。!?;]{0,12}(?:台词|旁白|对白|口播)|(?:解释|说明|介绍).{0,16}(?:这个词|术语|含义|意思)|(?:什么是|是什么意思|的定义|有何区别)|(?:只|仅)(?:要|需|给|改|调|调整|输出)?(?:配色|色调|口播|文案|文字|技术参数)/u;
  const utility=/(?:计算|换算|算一下|求出).{0,35}(?:帧|秒|时长|码率|大小|费用)|(?:拼音|首字母|文件大小|修改时间|文件类型).{0,10}(?:排序|排列|升序|降序)|(?:录音|音频|音轨).{0,15}(?:噪声|噪音|杂音|底噪).{0,6}(?:消除|去掉|压低|降低|清除)/u;
  const textOnly=/(?:翻译|转译|译成|翻成)(?:为|成)?(?:英|中|日|韩|法|德|西班牙)(?:语|文)|(?:标注|标|注|转成)拼音|(?:^|请|帮我)统计(?:一下|以下|这些)|(?:只需|只要|仅需|仅要)(?:要)?(?:列出|整理|给出|输出).{0,10}(?:清单|预算|时间表|名单)|从(?:候选|备选|选项)(?:中|里)?(?:去掉|移除|删除|剔除)/u;
  const outOfScope=(textOnly.test(text) || administrative.test(text) || nonVisual.test(text) || utility.test(text)) && !select.test(text);
  if(editing.test(text) || decline.test(text) || outOfScope) return {text:"",skip:true};
  const clauses=text.split(/[,。!?;\n]|而是|改成|换成|改为/u);
  const background=/(?:只在|仅在|仅仅是|只是|只作|只当|仅作|仅为|只作为|充当|仅作为).{0,12}(?:背景|道具|陪衬|台词|电视|海报|屏幕|反例|装饰|片中片|举例|例子|字样)/u;
  const exclusion=/(?:请勿|不要|不想(?:用|做|拍|要|选|走)|谢绝|别用|别做|别选|别走|排除|避免|禁用|不是|不用|不拍|别拍|不再|不做|不得使用|不考虑|拒绝|而非|不选|不走|不许|不可用|不采用|不涉及|禁止|去掉|剔除|反例).*/u;
  const positive=clauses.map(part=>background.test(part)?"":part
    .replace(/(?:电视|屏幕|海报|广告牌)(?:里|中|上)?(?:正在|正|在)?(?:重播|播放|出现|印着|写着|是|播着|显示).*/u,"")
    .replace(/(?:在影院|在电影院|在电视上)(?:看了|看完|看着).*/u,"")
    .replace(exclusion,""));
  return {text:positive.join(" "),skip:false};
}

function rank(cards,brief) {
  // Stage performance uses fighting vocabulary as choreography.
  const text=/武生|花旦|一桌二椅|戏曲|京剧|昆曲/u.test(brief)
    ? brief.replace(/这(?:一)?(?:身|整套|套|手)功夫/gu,"身段") : brief;
  // A graphic treatment of mechanical anatomy needs evidence on both axes.
  // Score the actual words rather than injecting a fictional genre keyword.
  const machine=text.match(/义[体肢]|机械(?:眼|臂|手|关节|脊柱)|仿生|合成躯壳|液压|人机接口|装甲|机能装备/u)?.[0];
  const graphic=text.match(/导视|工业标识|标贴|色标|平涂|几何|剖面|剖视|工程图|分解图|爆炸图|平面构成|图形化|硬边色面|矢量/u)?.[0];
  // A reunion, a shared umbrella and a station describe blocking, not a relationship.
  const relationship=text
    .replace(/相亲相爱|热爱人民|关爱他人|复合材料/gu," ")
    .replace(/(?:没有|无|不含|不带|并非|非)(?:任何|一条|明显的)?(?:都市|现代|韩式|职场)?(?:爱情|恋爱|感情线|恋情|暧昧|浪漫)/gu," ")
    .replace(/前任(?:站长|校长|队长|局长|厂长|院长|主任|经理|主管|教练|负责人)/gu," ");
  const romance=relationship.match(/爱情|恋爱|恋人|情侣|初恋|暗恋|旧爱|旧情|前任|前男友|前女友|相亲(?!相爱)|求婚|热恋|分手|相恋|相爱|爱人|夫妻|伴侣/u)?.[0];
  function hits(words,source=text) {
    const found=words.filter(word=>source.includes(word.toLowerCase()));
    return found.filter(word=>!found.some(other=>other!==word && other.includes(word)));
  }
  return cards.map(card=>{
    const cues=card.id==="KR01"?relationship:text;
    const subjects=hits([...new Set([card.style,...card.fit.subjects])],cues);
    const beats=hits(card.fit.beats,cues).filter(word=>!subjects.some(topic=>topic.includes(word)));
    if(card.id==="KR01" && subjects.every(s=>s==="都市情感")){
      if(!romance) return {...card,score:0,subjects,beats:[]};
      if(!beats.includes(romance)) beats.push(romance);
    }
    const graphicSciFi=card.id==="AN01" && machine && graphic;
    if(graphicSciFi){
      for(const cue of [machine,graphic]){
        if(![...subjects,...beats].some(word=>word.includes(cue))) beats.push(cue);
      }
    }
    // Broad genre alone cannot support a specific chase or street camera choice.
    const broadOnly=subjects.length===1 && ["悬疑","动作片"].includes(subjects[0]) && !beats.length;
    const score=broadOnly || (!subjects.length && beats.length<2) ? 0 :
      (graphicSciFi?6:subjects.length?4:0)+Math.min(3,beats.length)*2+(subjects.includes(card.style)?2:0)+(subjects.length>1?1:0);
    return {...card,score,subjects,beats};
  }).sort((a,b)=>b.score-a.score || b.beats.length-a.beats.length || a.id.localeCompare(b.id));
}

export async function explainStyles(brief,{medium,style,exclude=[],skillRoot=ROOT,briefOnly=false}={}) {
  if (medium!==undefined && !Object.hasOwn(mediaGroups,medium)) throw Error("Unknown medium: "+medium);
  const index=await loadIndex(skillRoot);
  const omitted=new Set();
  for(const term of exclude){
    const rejected=index.cards.filter(c=>matches(c,term));
    if (!rejected.length) throw Error("Unknown style exclusion: "+term);
    for(const c of rejected) omitted.add(c.id);
  }
  const liveOnly=/(?:只拍|只用|只要|仅限|限定|必须是|坚持)(?:纯)?真人|纯真人实拍/u.test(brief);
  if(liveOnly && medium===undefined) medium="真人";
  const compatible=c=>!medium || c.fit.media.some(m=>mediaGroups[medium].includes(m));
  const evidence=storyEvidence(brief);
  const ranked=rank(index.cards.filter(c=>!omitted.has(c.id)),evidence.text);
  const lock=style ?? (medium==="三渲二"?medium:null);
  const matchesLock=c=>!lock || matches(c,lock);
  const eligible=ranked.filter(c=>compatible(c)&&matchesLock(c));
  if(style!==undefined && (!style || !eligible.length)) throw Error("Unavailable or conflicting style: "+style);
  const candidates=evidence.skip?[]:eligible.filter(c=>c.score>0 || lock);
  const chosen=candidates.filter((c,i)=>candidates.findIndex(other=>c.style===other.style)===i).slice(0,3);
  const results=[];
  const loaded=new Map();
  for(const c of chosen) {
    const {id,revision,name,style,subjects,beats}=c;
    const row={id,revision,name,style,subjects,beats,basis:c.score?"story":"locked-style"};
    if (!briefOnly) {
      const path=documentFor(id);
      if(!loaded.has(path)) loaded.set(path,(await readDocuments(skillRoot,[path])).cards);
      const original=loaded.get(path).find(item=>item.id===id);
      if(!original || original.sourceSha256!==index.sources[path]) throw Error("Stale style index: "+path);
      row.stylePrompt=original.stylePrompt;
      row.source=original.text.split("\n").find(line=>line.startsWith("[") && line.includes("[A "));
    }
    results.push(row);
  }
  // A borrowed composition can never replace the locked representation.
  const borrow=!liveOnly && (lock || !results.length) ? ranked.filter(c=>c.score && (!compatible(c)||!matchesLock(c)))
    .slice(0,2).map(({id,name,subjects,beats})=>({id,name,subjects,beats,scope:"仅参考空间、构图或动作，保留指定媒介与画法"})) : [];
  return {matcherVersion,indexDigest:index.digest,constraints:{medium:medium??null,style:lock,exclude},
    excluded:[...omitted],candidates:results,borrow,
    alternatives:candidates.filter(c=>!chosen.includes(c)&&chosen.some(item=>item.style===c.style)).map(c=>c.id),
    status:evidence.skip?"suppressed":results.length?(results[0].basis==="story"?"matched":"style-only"):"insufficient"};
}

export async function recommendStyles(brief,options) {
  return (await explainStyles(brief,options)).candidates;
}

export async function readStyleCards(queries, options) {
  if (!Array.isArray(queries) || queries.length === 0) throw new Error("Specify a card ID or exact name/alias");
  const skillRoot=options?.skillRoot ?? ROOT;
  const ids=queries.map(q=>(cardVersion.exec(q)?.[1]??q).toUpperCase());
  const exact=ids.every(id=>exactId.test(id));
  const paths=exact?[...new Set(ids.map(documentFor))]:STYLE_DOCUMENTS;
  // Exact IDs never require an unrelated domain or the derived recommendation index.
  const {cards}=await readDocuments(skillRoot,paths);
  for (const path of paths) options?.onRead?.(path);
  const selected = [];
  for (const query of queries) {
    const versioned = cardVersion.exec(query);
    const key = normalize(versioned?.[1] ?? query);
    const group = cards.filter(card => card.style && normalize(card.style) === key);
    if (group.length) {
      for (const card of group) if (!selected.includes(card)) selected.push(card);
      continue;
    }
    const matches = cards.filter(card => [card.id, card.name, ...card.aliases].some(name => normalize(name) === key));
    if (matches.length !== 1) throw new Error(matches.length ? `Ambiguous card: ${query}; use ${matches.map(c => c.id).join(", ")}` : `Unknown card: ${query}; inspect the authored directory, do not invent a formula`);
    const card = matches[0];
    if (versioned && Number(versioned[2]) !== card.revision) throw new Error(`${card.id} current revision is r${card.revision}, not r${versioned[2]}`);
    if (!selected.some(value => value.id === card.id)) selected.push(card);
  }
  if (options?.includeFit!==false && selected.some(c=>c.style)) {
    const index=await loadIndex(skillRoot,true);
    if (index) {
      options?.onRead?.("resources/style-index.json");
      for (const card of selected) {
        if (index.sources[card.path]===card.sourceSha256) card.fit=index.cards.find(c=>c.id===card.id)?.fit;
      }
    }
  }
  return selected;
}

export function formatStyleCards(cards) {
  return cards.map(card => `<!-- ${card.id}@r${card.revision}; source: ${card.path}:${card.startLine}-${card.endLine}; sha256: ${card.sourceSha256} -->\n${card.text}`).join("\n");
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const args = process.argv.slice(2);
    const json = args[0] === "--json";
    if (json) args.shift();
    if (args[0] === "--recommend") {
      args.shift();
      let medium,style,explain=false,briefOnly=false;
      const exclude = [], brief = [];
      for (const arg of args) {
        if (arg==="--explain") explain=true;
        else if (arg==="--brief") briefOnly=true;
        else if (arg.startsWith("--style=")) style=arg.slice(8);
        else if (arg.startsWith("--medium=")) medium = arg.slice(9);
        else if (arg.startsWith("--exclude=")) exclude.push(arg.slice(10));
        else if (arg.startsWith("--")) throw new Error("Unknown option: " + arg);
        else brief.push(arg);
      }
      if (!brief.join("").trim() && !style && medium!=="三渲二") throw new Error("Specify positive genre and story cues");
      const report=await explainStyles(brief.join(" "),{medium,style,exclude,briefOnly});
      const lines=report.candidates.map(c=>[
        c.id+" "+c.name, c.basis==="story"?"匹配线索　"+[...c.subjects,...c.beats].join("、"):"画法已定，题材参考不足",
        c.stylePrompt,c.source].filter(Boolean).join("\n"));
      if (!lines.length) lines.push(report.status==="suppressed"?"当前请求跳过风格推荐。":"线索不足，按剧本主线与媒介另拟方向。");
      if (explain) {
        for (const c of report.borrow) lines.push(c.id+" "+c.name+"　"+c.scope);
        if (report.alternatives.length) lines.push("同类实例　"+report.alternatives.join("、"));
        lines.push("检索版本 "+report.matcherVersion+"　目录 "+report.indexDigest+"　约束 "+JSON.stringify(report.constraints));
      }
      process.stdout.write((json?JSON.stringify(explain?report:report.candidates,null,2):lines.join("\n\n"))+"\n");
    } else {
      if (args.some(arg => arg.startsWith("--"))) throw new Error("Usage: node scripts/read-style-card.mjs [--json] <ID/name/alias> [...]");
      const cards = await readStyleCards(args,{includeFit:json});
      process.stdout.write(json ? `${JSON.stringify(cards, null, 2)}\n` : formatStyleCards(cards));
    }
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 2;
  }
}
