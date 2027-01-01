#!/usr/bin/env node
// Read-only projection of the authored cards; no second formula or alias registry.
import { lstat, readFile } from "node:fs/promises";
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

const matcherVersion = "6";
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
      // Use the actual visual style name, so incidental face details cannot
      // outrank this authored animation reference by counting two beat words.
      return named || !race ? "图形科幻动画" : "长跑赛事";
    });
}

function storyEvidence(brief,{camera=false}={}) {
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
  if(!camera && (editing.test(text) || decline.test(text) || outOfScope)) return {text:"",skip:true};
  const clauses=text.split(/[,。!?;\n]|而是|改成|换成|改为/u);
  const background=/(?:只在|仅在|仅仅是|只是|只作|只当|仅作|仅为|只作为|充当|仅作为).{0,12}(?:背景|道具|陪衬|台词|电视|海报|屏幕|反例|装饰|片中片|举例|例子|字样)/u;
  const exclusion=/(?:请勿|不要|不想(?:用|做|拍|要|选|走)|谢绝|别用|别做|别选|别走|排除|避免|禁用|不是|不用|不拍|别拍|不再|不做|不得使用|不考虑|拒绝|而非|不选|不走|不许|不可用|不采用|不涉及|禁止|去掉|剔除|反例).*/u;
  const positive=clauses.map(part=>background.test(part)?"":part
    .replace(/(?:电视|屏幕|海报|广告牌)(?:里|中|上)?(?:正在|正|在)?(?:重播|播放|出现|印着|写着|是|播着|显示).*/u,"")
    .replace(/(?:在影院|在电影院|在电视上)(?:看了|看完|看着).*/u,"")
    .replace(exclusion,""));
  return {text:positive.join(" "),skip:false,hasExclusion:exclusion.test(text)};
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

// A short drawing technique can narrow an animation brief when the full style
// name was not supplied. Only search already eligible cards, and never replace
// a more specific match. A depicted paper object or a drawing class is not a style.
function drawingReference(eligible,text,medium) {
  if (!["动画","二维"].includes(medium) && !/动画|二维/u.test(text)) return;
  if (/真人|实拍|定格|三维|立体|3d|三渲二/u.test(text)) return;
  const term=text.match(/(?:^|\s|二维|动画|采用|画法)(纸艺|手绘)(?=$|\s|动画|画风|风格|质感|表现)/u)?.[1];
  if (!term) return;
  // At this point every drawing card has at most one matching beat.
  // Let the first action in the supplied brief break ties, not card ID.
  const card=term==="手绘"
    ? eligible.filter(c=>c.style.endsWith(term) && c.beats.length===1)
        .sort((a,b)=>text.indexOf(a.beats[0])-text.indexOf(b.beats[0]))[0]
    : eligible.find(c=>c.style==="民俗剪纸" && (medium==="二维" || /二维|纸艺动画|纸艺画风|纸艺风格/u.test(text)));
  if (card) return {...card,subjects:[term],score:1,approximate:true};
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
  if (!evidence.skip && !evidence.hasExclusion && !lock && !candidates.length) {
    const suggestion=drawingReference(eligible,evidence.text,medium);
    if (suggestion) candidates.push(suggestion);
  }
  const chosen=candidates.filter((c,i)=>candidates.findIndex(other=>c.style===other.style)===i).slice(0,3);
  const results=[];
  const loaded=new Map();
  for(const c of chosen) {
    const {id,revision,name,style,subjects,beats}=c;
    const row={id,revision,name,style,subjects,beats,basis:c.score?"story":"locked-style"};
    if (c.approximate) row.approximate=true;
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

// Local media never enter the distribution. Resolve the original citation from
// its authored card first. A missing or stale gallery only affects the preview.
async function openGallery(skillRoot, gallery) {
  const parent=resolve(skillRoot,"../..");
  const dirs=gallery ? [resolve(gallery)] : [
    resolve(".build/video-style-library"),
    resolve(parent,".build/video-style-library"),
    ...(/[\\/]\.agents$/u.test(parent) ? [resolve(parent,"../.build/video-style-library")] : []),
  ];
  for (const dir of new Set(dirs)) {
    try {
      const file=resolve(dir,"frames.json"), info=await lstat(file);
      if (!info.isFile() || info.size>4194304 || !(await lstat(resolve(dir,"frames"))).isDirectory()) continue;
      const rows=JSON.parse(await readFile(file,"utf8"));
      if (Array.isArray(rows)) return {dir,rows};
    } catch { /* Optional gallery is unreadable. Keep the original citation. */ }
  }
}

// Some stills are served as WebP despite a .jpg URL. Read the actual header
// and dimensions without re-encoding anything. This is not a visual review.
export function matchesFrameHeader(bytes, width, height, still) {
  if (bytes.length<30 || !Number.isSafeInteger(width) || !Number.isSafeInteger(height) ||
      width<=0 || height<=0) return false;
  if (!still) return bytes.subarray(0,8).toString("hex")==="89504e470d0a1a0a" &&
    bytes.toString("ascii",12,16)==="IHDR" && bytes.readUInt32BE(16)===width && bytes.readUInt32BE(20)===height;
  if (bytes.toString("ascii",0,4)==="RIFF" && bytes.toString("ascii",8,12)==="WEBP" &&
      bytes.readUInt32LE(4)+8===bytes.length) {
    switch (bytes.toString("ascii",12,16)) {
      case "VP8X": return bytes.readUIntLE(24,3)+1===width && bytes.readUIntLE(27,3)+1===height;
      case "VP8L": return bytes[20]===0x2f && (bytes.readUInt32LE(21)&0x3fff)+1===width &&
        ((bytes.readUInt32LE(21)>>>14)&0x3fff)+1===height;
      case "VP8 ": return bytes.readUIntBE(23,3)===0x9d012a && (bytes.readUInt16LE(26)&0x3fff)===width &&
        (bytes.readUInt16LE(28)&0x3fff)===height;
      default: return false;
    }
  }
  if (bytes.readUInt16BE()!==0xffd8 || bytes.readUInt16BE(bytes.length-2)!==0xffd9) return false;
  for (let i=2;i+9<bytes.length && bytes[i]===0xff;) {
    const marker=bytes[i+1], length=bytes.readUInt16BE(i+2);
    if (marker===0xda || length<2 || i+2+length>bytes.length) return false;
    if ([0xc0,0xc1,0xc2].includes(marker)) return length>=8 &&
      bytes.readUInt16BE(i+5)===height && bytes.readUInt16BE(i+7)===width;
    i+=length+2;
  }
  return false;
}

async function localPreview(library, card, label, url, still) {
  if (!library) return null;
  // Construct names from validated identifiers, never from the manifest.
  const name="frames/"+card.id+"-"+label+(still?".jpg":".png");
  const entries=library.rows.filter(row=>row?.file===name);
  if (entries.length!==1) return null;
  const [row]=entries;
  const source=still ? row.image : row.clip+"#t="+row.seconds;
  if (row.id!==card.id || row.name!==card.name || row.revision!==card.revision ||
      source!==url || !card.text.includes("]("+row.source+")") || !row.sha256) return null;
  const file=resolve(library.dir,name);
  try {
    const info=await lstat(file);
    if (!info.isFile() || info.size<24 || info.size>64*1024*1024) return null;
    const bytes=await readFile(file);
    if (hash(bytes)!==row.sha256 || !matchesFrameHeader(bytes,row.width,row.height,still)) return null;
    const size=row.width+"×"+row.height;
    if (!card.text.includes(still?"["+label+" "+size+"]("+url+")":" · "+size+" · [A ")) return null;
    const path=file.replaceAll("\\","/").replace(/[\u0000-\u0020%#()?<>]/gu,
      c=>"%"+c.charCodeAt(0).toString(16).toUpperCase().padStart(2,"0"));
    return "!["+card.id+" "+label+" "+card.name+"]("+path+")";
  } catch { return null; }
}

// Rank the three published captions within the selected card only. Counting
// shared character pairs keeps the result deterministic across ICU versions.
// Break caption ties on visible cues only. Do not apply these words to genre ranking.
const FRAME_CUES=[
  /抬眼|抬起眼|抬眸|眼睛上抬|目光上移/u,
  /抬头|仰头|抬起脸|仰起脸|抬起头/u,
  /背影|背对镜头|背向镜头|从背后拍/u,
  /肩线|肩部轮廓|肩膀边缘/u,
  /对视|四目相接|目光相遇|目光交汇/u,
  /俯看|俯视|俯拍|往下拍/u,
  /仰看|仰视|仰拍|往上拍/u,
  /虚化|失焦|焦外/u,
  /银发|白发|头发花白|两鬓斑白/u,
  /细纹|鱼尾纹|眼纹/u,
  /泪光|含泪|泪水|眼泪/u,
  /横穿|横过|横向穿过/u,
  /手掌张开|张开手掌|五指张开|摊开掌心/u,
  /双手捧|两手捧|双手托住/u,
];
function captionMatches(caption, cues) {
  const matches=new Set();
  for (const [,pair] of caption.matchAll(/(?=(\p{Script=Han}{2}))/gu)) {
    if (cues.includes(pair)) matches.add(pair);
  }
  const near=FRAME_CUES.filter(cue=>cue.test(caption) && cue.test(cues)).length;
  return matches.size*(FRAME_CUES.length+1)+near;
}

export async function referenceFrames(queries, {skillRoot=ROOT,gallery=process.env.CW_STYLE_LIBRARY,all=true,brief="",offerTies=false}={}) {
  const cards=await readStyleCards(queries,{skillRoot,includeFit:false});
  const library=await openGallery(skillRoot,gallery);
  const cues=all || !brief ? "" : storyEvidence(brief).text;
  const results=[];
  for (const card of cards) {
    const refs=[...card.text.matchAll(/\[([ABC]) (?:[\d.]+s|\d+×\d+)\]\((https:\/\/[^)\s]+)\)/gu)];
    if (refs.map(r=>r[1]).join("")!=="ABC") throw Error("Expected three frame references: "+card.id);
    const frames=refs.map(([,label,url])=>{
      const still=!url.includes("#t=");
      const kind=still?"独立图片":"视频时间点";
      const caption=card.text.split("\n").find(s=>s.startsWith("- "+label))?.slice(3).trim();
      if (!caption) throw Error("Missing frame caption: "+card.id+" "+label);
      const link="["+card.id+" "+kind+"（未复看）]("+url+")";
      return {label,kind,caption,link,url,still,score:cues?captionMatches(caption,cues):0};
    });
    if (cues) frames.sort((a,b)=>b.score-a.score);
    // In a first draft the director can resolve ambiguity by comparing the top
    // card's equally relevant frames. Keep the short single-result API intact.
    const compare=offerTies && !all && !results.length;
    const selected=[];
    let fallback, bestLocalScore;
    for (const {label,kind,caption,link,url,still,score} of frames) {
      if (!all && selected.length && (!compare || score<bestLocalScore)) break;
      const preview=await localPreview(library,card,label,url,still);
      const result={label,kind,caption,link,preview};
      fallback ??= result;
      if (all || preview) {
        selected.push(result);
        bestLocalScore ??= score;
      }
      if (!all && !library) break;
    }
    results.push({id:card.id,revision:card.revision,name:card.name,frames:selected.length?selected:[fallback]});
  }
  return results;
}

function frameText(cards) {
  return cards.map(card=>[card.id+"@r"+card.revision+" "+card.name,
    ...card.frames.flatMap(f=>[f.label+" · "+f.caption,f.preview,f.link].filter(Boolean)),
  ].join("\n")).join("\n\n");
}

// The searchable cues, alternatives and rejection criteria live together in
// the handbook. A matching word selects reading material, never a shot lock.
function cameraOptions(source,brief) {
  const dictionary=new Map();
  for (const block of source.split(/^#### /mu)) {
    const name=block.match(/^(K\d{2}) ([^（\n]+)/u);
    if (!name) continue;
    const action=block.match(/^- \*\*机制：\*\*(.+)/mu)?.[1];
    const intent=block.match(/^- \*\*作用：\*\*(.+)/mu)?.[1];
    if (!action || !intent) throw Error("Incomplete camera technique: "+name[1]);
    dictionary.set(name[1],"| "+[name[1],name[2],action,intent].join(" | ")+" |");
  }
  for (const [row,id] of source.matchAll(/^\| ([CMFE]\d{2}) \|.*$/gmu)) dictionary.set(id,row);
  const table=source.split(/^### 镜头决策矩阵\s*$/mu)[1]?.split(/^#/mu)[0];
  const rows=table?.split(/\r?\n/u).filter(row=>row.startsWith("| ")).slice(2);
  if (!rows?.length) throw Error("Missing camera decision table");
  const text=storyEvidence(brief,{camera:true}).text.replace(/(?:无|没有|不含|不带)(?:任何)?(?:对白|对话|台词|追逐|反转)/gu," ");
  const fixed=/固定(?:机位|镜位|镜头|摄影机|(?:大|中)?(?:远景|全景|近景|特写)|中景)|机位不动|锁死机位|静止镜头/u.test(text) ||
    /(?:不要|不用|不做|禁止|无)(?:任何)?(?:运镜|移动机位|镜头运动)/u.test(brief);
  const continuous=/一镜到底|单一?(?:长镜头|镜头?)|一个镜头拍完|一镜完成/u.test(text) || /(?:不要|不用|禁止|不)(?:切镜|切换镜头|剪辑|切画面)/u.test(brief);
  const allowed=id=>!(fixed && /^(?:K0[46]|M(?!11))/u.test(id)) && !(continuous && id.startsWith("E"));
  const matches=rows.map(row=>{
    const [,question,choices,reject,keywords]=row.split("|").map(x=>x.trim());
    const ids=choices?.match(/[KCMFE]\d{2}/gu);
    if (!keywords || !ids?.length || ids.some(id=>!dictionary.has(id))) throw Error("Invalid camera decision: "+row);
    const score=keywords.split("、").filter(word=>word && text.includes(word)).length;
    return {question,reject,score,ids:ids.filter(allowed)};
  }).filter(item=>item.score && item.ids.length).sort((a,b)=>b.score-a.score).slice(0,2);
  const ids=matches.length ? [...new Set(matches.flatMap(item=>item.ids))].slice(0,6)
    : ["M11","F01","E01","E02"].filter(allowed);
  return [
    ...matches.map(item=>item.question+"。若"+item.reject+"，换方案。"),
    ...ids.map(id=>dictionary.get(id)),
  ].join("\n");
}

async function firstDraftGuides({board,story,skillRoot,brief}) {
  const parts=[];
  async function section(path,title) {
    const text=await readFile(resolve(skillRoot,"references",path+".md"),"utf8");
    const block=text.split(/^## /mu).find(x=>x.startsWith(title+"\n"));
    if (!block) throw Error("Missing section: "+path+" / "+title);
    return block.trim();
  }
  if (story) parts.push(await section("routes/story","故事基础"));
  if (board) {
    parts.push(await section("routes/storyboard-rhythm","首次从剧情起分镜"));
    const text=await readFile(resolve(skillRoot,"references/optional/cinematic-patterns.md"),"utf8");
    parts.push(cameraOptions(text,brief));
  }
  return parts;
}

export async function firstDraft(brief, {story=false,board=false,noStyle=false,skillRoot=ROOT,gallery,...options}={}) {
  if (!story && !board) throw Error("Specify --story or --board");
  const parts=await firstDraftGuides({story,board,skillRoot,brief});
  if (!noStyle) {
    const report=await explainStyles(brief,{...options,skillRoot,briefOnly:true});
    if (report.candidates.length) {
      const queries=report.candidates.slice(0,2).map(card=>card.id+"@r"+card.revision);
      const cards=await referenceFrames(queries,{skillRoot,gallery,all:false,brief,offerTies:true});
      if (report.candidates[0].approximate)
        parts.push("画法为近似参考。只借匹配的材质或动作，保留原题的媒介、角色与场景。");
      parts.push("对照卡注与关键动作，只选最贴合的一张。原样附上这一张的图片行和紧接的出处行，保留“未复看”。缺图只附出处。",frameText(cards));
    } else if (report.status==="suppressed") parts.push("跳过推荐。");
    else {
      const canChoose=!report.excluded.length && !storyEvidence(brief).hasExclusion;
      parts.push("暂无匹配样片。"+(canChoose
        ?"若已能据动作选定具体画法，保留全部限制，原命令加上画法名再查一次。命中只借画法，注明非同题。"
        :"")+"仍无匹配就给原创画法，勿虚构参考。");
    }
  }
  return parts.join("\n\n");
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const args = process.argv.slice(2);
    const json = args[0] === "--json";
    if (json) args.shift();
    if (args[0] === "--frames") {
      args.shift();
      if (args.some(x=>x.startsWith("--"))) throw Error("Specify card IDs or names after --frames");
      const cards=await referenceFrames(args);
      process.stdout.write((json?JSON.stringify(cards,null,2):frameText(cards))+"\n");
    } else if (["--recommend","--story","--board"].includes(args[0])) {
      const draft=args[0]!=="--recommend";
      if (!draft) args.shift();
      let medium,style,explain=false,briefOnly=false,story=false,board=false,noStyle=false;
      const exclude = [], brief = [];
      for (const arg of args) {
        if (draft && arg==="--board") board=true;
        else if (draft && arg==="--story") story=true;
        else if (draft && arg==="--no-style") noStyle=true;
        else if (arg==="--explain") explain=true;
        else if (arg==="--brief") briefOnly=true;
        else if (arg.startsWith("--style=")) style=arg.slice(8);
        else if (arg.startsWith("--medium=")) medium = arg.slice(9);
        else if (arg.startsWith("--exclude=")) exclude.push(arg.slice(10));
        else if (arg.startsWith("--")) throw new Error("Unknown option: " + arg);
        else brief.push(arg);
      }
      if (draft) {
        if (json || briefOnly || explain) throw Error("Draft modes return a short text guide");
        process.stdout.write(await firstDraft(brief.join(" "),{medium,style,exclude,story,board,noStyle})+"\n");
      } else {
        if (!brief.join("").trim() && !style && medium!=="三渲二") throw new Error("Specify positive genre and story cues");
        const report=await explainStyles(brief.join(" "),{medium,style,exclude,briefOnly});
        const lines=report.candidates.map(c=>[
          c.id+" "+c.name+(c.approximate?"（近似参考）":""), c.basis==="story"?"匹配线索　"+[...c.subjects,...c.beats].join("、"):"画法已定，题材参考不足",
          c.stylePrompt,c.source].filter(Boolean).join("\n"));
        if (!lines.length) lines.push(report.status==="suppressed"?"当前请求跳过风格推荐。":"线索不足，按剧本主线与媒介另拟方向。");
        if (explain) {
          for (const c of report.borrow) lines.push(c.id+" "+c.name+"　"+c.scope);
          if (report.alternatives.length) lines.push("同类实例　"+report.alternatives.join("、"));
          lines.push("检索版本 "+report.matcherVersion+"　目录 "+report.indexDigest+"　约束 "+JSON.stringify(report.constraints));
        }
        process.stdout.write((json?JSON.stringify(explain?report:report.candidates,null,2):lines.join("\n\n"))+"\n");
      }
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
