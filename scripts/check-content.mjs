#!/usr/bin/env node
/**
 * 内容校验：把"内容契约"变成可执行的检查。
 *
 * 为什么必须有：这个库的页面、自测题、双向索引全靠 Markdown 的结构约定驱动，
 * 一次手滑（少个 field / 题目编号断了）就会静默出错——站点不会报错，只是内容缺失。
 *
 * 用法：node scripts/check-content.mjs          错误→退出码 1；警告→仅提示
 *       node scripts/check-content.mjs --strict 警告也算失败
 */
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { execSync } from 'node:child_process';

const STRICT = process.argv.includes('--strict');

const errors = [];
const warnings = [];
const err = (m) => errors.push(m);
const warn = (m) => warnings.push(m);

/* ---------------- 基础设施 ---------------- */

function frontmatter(text) {
  const m = text.match(/^---\n([\s\S]*?)\n---/);
  if (!m) return null;
  const out = {};
  const lines = m[1].split('\n');
  const unquote = (v) => {
    v = v.trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
      return v.slice(1, -1);
    }
    return v;
  };
  for (let i = 0; i < lines.length; i++) {
    const kv = lines[i].match(/^(\w+):\s*(.*)$/);
    if (!kv) continue;
    const key = kv[1];
    let v = kv[2].trim();
    // 块列表：key: 后面为空，接着是多行 "  - item"
    if (v === '') {
      const items = [];
      let j = i + 1;
      while (j < lines.length && /^\s+-\s+/.test(lines[j])) {
        items.push(unquote(lines[j].replace(/^\s+-\s+/, '')));
        j++;
      }
      if (items.length) {
        out[key] = items;
        i = j - 1;
        continue;
      }
    }
    if (v.startsWith('[') && v.endsWith(']')) {
      out[key] = v.slice(1, -1).split(',').map(unquote).filter(Boolean);
    } else out[key] = unquote(v);
  }
  return out;
}

/**
 * 用 `-z`（NUL 分隔）+ core.quotepath=false：
 * CI 上 git 默认会把中文文件名转义成 "\346\226..."，直接 open 会 ENOENT。
 */
const gitFiles = (pattern) =>
  execSync(`git -c core.quotepath=false ls-files -z "${pattern}"`, { encoding: 'utf8' })
    .split('\0')
    .filter(Boolean);

/* ---------------- 1. 原理层 ---------------- */

const GROUPS = ['method', 'stability', 'data', 'domain', 'performance', 'evolution', 'concurrency', 'database', 'security'];

const SUB_PRINCIPLES = ['cache', 'async', 'shard', 'quota', 'lock', 'push', 'dtx', 'consistency'];

const principleFiles = gitFiles('00-principles/*.md');
const principleIds = new Set();
const principleOrders = new Map();

for (const f of principleFiles) {
  const text = readFileSync(f, 'utf8');
  const fm = frontmatter(text);
  if (!fm) {
    err(`${f}: 缺少 frontmatter`);
    continue;
  }
  for (const k of ['id', 'label', 'order']) {
    if (!fm[k]) err(`${f}: frontmatter 缺少 ${k}`);
  }
  if (fm.id) {
    if (principleIds.has(fm.id)) err(`${f}: 原理 id 重复「${fm.id}」`);
    principleIds.add(fm.id);
  }
  if (fm.order) {
    const o = String(fm.order);
    if (principleOrders.has(o)) err(`${f}: 原理序号 ${o} 与 ${principleOrders.get(o)} 重复`);
    principleOrders.set(o, f);
  }
  // 速查卡依赖 frontmatter 的 tldr / checks——缺了速查卡那一条就是空的
  if (!GROUPS.includes(fm.group)) err(`${f}: group 非法「${fm.group}」（应为 ${GROUPS.join('/')}）`);
  if (!fm.tldr) err(`${f}: 缺少 tldr（速查卡会缺一句话原则）`);
  if (!Array.isArray(fm.checks) || fm.checks.length < 3) {
    err(`${f}: checks 至少 3 条（速查卡的关键判据）`);
  }
  if (text.split('\n').length < 40) warn(`${f}: 正文偏短（< 40 行）`);
}

/* ---------------- 2. 案例层 ---------------- */

const caseFiles = gitFiles('01-cases/*/*/README.md');
const questionFiles = gitFiles('01-cases/*/*/questions.md');

const TYPES = ['design', 'diagnose', 'pitfall', 'model', 'scenario'];
const LAYERS = [
  'business',
  'persistence',
  'middleware',
  'integration',
  'runtime',
  'security',
  'quality',
  'overview',
];
const STAGES = ['worked', 'half', 'full'];

const caseIds = new Map(); // id -> file
const caseSlugs = new Map(); // slug -> file
const caseOrders = new Map(); // order -> file
const knownPrinciple = new Set([...principleIds, ...SUB_PRINCIPLES]);

for (const f of caseFiles) {
  const text = readFileSync(f, 'utf8');
  const fm = frontmatter(text);
  const rel = f.replace('01-cases/', '');

  if (!fm) {
    err(`${rel}: 缺少 frontmatter`);
    continue;
  }

  for (const k of ['id', 'slug', 'title', 'layer', 'stage', 'order', 'principles']) {
    if (fm[k] === undefined || fm[k] === '') err(`${rel}: frontmatter 缺少 ${k}`);
  }

  // 题型目录
  const type = f.split('/')[1];
  if (!TYPES.includes(type)) err(`${rel}: 目录「${type}」不是合法题型（${TYPES.join('/')}）`);
  if (!LAYERS.includes(fm.layer)) err(`${rel}: layer「${fm.layer}」非法`);
  if (!STAGES.includes(fm.stage)) err(`${rel}: stage「${fm.stage}」非法`);

  // 唯一性
  if (caseIds.has(fm.id)) err(`${rel}: 案例 id「${fm.id}」与 ${caseIds.get(fm.id)} 重复`);
  else caseIds.set(fm.id, f);
  if (caseSlugs.has(fm.slug)) err(`${rel}: slug「${fm.slug}」与 ${caseSlugs.get(fm.slug)} 重复`);
  else caseSlugs.set(fm.slug, f);
  const o = String(fm.order);
  if (caseOrders.has(o)) err(`${rel}: order ${o} 与 ${caseOrders.get(o)} 重复`);
  else caseOrders.set(o, f);

  // 原理引用有效
  for (const p of fm.principles ?? []) {
    if (!knownPrinciple.has(p)) err(`${rel}: 引用了不存在的原理「${p}」`);
  }
  if ((fm.principles ?? []).length < 2) warn(`${rel}: 只引用 ${(fm.principles ?? []).length} 条原理，可能是孤立案例`);

  // 正文必备段落（按题型）
  const REQUIRED = {
    design: [/^##\s+S1|^##\s+一、|一句话/m, /迁移|同构|迁移提示/],
    diagnose: [/^##\s+T0|^##\s+T1|止血|分流/m, /根因|预防|治理/],
    pitfall: [/为什么错|机制|现象|判据/m, /正确写法|正确做法|正确设计|正确修法|正确建模|各层|怎么做|排查/m],
    model: [/为什么错|约束|四层|类型|概念/m, /正确|迁移/m],
    scenario: [/拆解|链条还原|算清楚/m, /取舍|决策|组合|修复|切入顺序|陷阱/m, /评审|评分点|证明/m],
  };
  for (const re of REQUIRED[type] ?? []) {
    if (!re.test(text)) warn(`${rel}: 缺少应有段落（匹配 ${re}）`);
  }

  // 迁移提示（沉淀"应变能力"的关键）
  if (!/迁移提示|迁移/.test(text)) warn(`${rel}: 缺少「迁移提示」——这是同构能力的出口`);

  // 占位符
  if (/\bTODO\b|\bFIXME\b|待补充|此处省略/.test(text)) warn(`${rel}: 含占位文本`);
}

/* ---------------- 3. 题目层 ---------------- */

const questionDirs = new Set(questionFiles.map((f) => f.replace('/questions.md', '')));
for (const f of caseFiles) {
  const dir = f.replace('/README.md', '');
  if (!questionDirs.has(dir)) err(`${dir}: 缺少 questions.md`);
}

const GROUP_HEAD = /^##\s+([A-Z])\s*组\s*·\s*(.+)$/;
for (const f of questionFiles) {
  const rel = f.replace('01-cases/', '');
  const text = readFileSync(f, 'utf8');
  const lines = text.split('\n');

  const groups = [];
  let cur = null;
  for (const raw of lines) {
    const line = raw.trim();
    const g = line.match(GROUP_HEAD);
    if (g) {
      cur = { letter: g[1], title: g[2], items: [] };
      groups.push(cur);
      continue;
    }
    if (line.startsWith('## ')) {
      cur = null;
      continue;
    }
    if (!cur) continue;
    const item = line.match(/^(\d+)\.\s+(.+)$/);
    if (item) {
      if (item[2].trim().length < 6) err(`${rel}: ${cur.letter} 组第 ${item[1]} 题内容过短`);
      cur.items.push(item[2]);
    }
  }

  if (groups.length < 4) err(`${rel}: 题组数 ${groups.length}，至少需要 4 组（A–D）`);

  const letters = groups.map((g) => g.letter);
  if (new Set(letters).size !== letters.length) err(`${rel}: 题组字母重复（${letters.join(',')}）`);

  const total = groups.reduce((n, g) => n + g.items.length, 0);
  const isScenario = f.includes('/scenario/');
  const min = isScenario ? 20 : 16;
  if (total < min) err(`${rel}: 共 ${total} 题，${isScenario ? '综合题' : '常规题'}要求 ≥ ${min}`);
  if (total > 24) warn(`${rel}: 共 ${total} 题，可能过长`);

  for (const g of groups) {
    if (g.items.length < 2) err(`${rel}: ${g.letter} 组只有 ${g.items.length} 题`);
  }

  // 参考答案覆盖（警告而非错误：允许先写题后补答案）
  {
    let asked = 0, answered = 0;
    let inFence = false;
    for (let i = 0; i < lines.length; i++) {
      const raw = lines[i];
      if (/^```/.test(raw.trim())) { inFence = !inFence; continue; }
      if (inFence) continue;
      if (/^\d+\.\s+/.test(raw)) {
        asked++;
        // 向后找是否紧跟缩进的 <details> 答案块
        let j = i + 1;
        while (j < lines.length && lines[j].trim() === '') j++;
        if (j < lines.length && /^\s{3,}\S/.test(lines[j])) answered++;
      }
    }
    if (answered < asked) warn(`${rel}: ${asked - answered}/${asked} 题还没有参考答案`);
  }

  // 编号连续性
  const nums = lines
    .map((l) => l.trim().match(/^(\d+)\.\s+/))
    .filter(Boolean)
    .map((m) => Number(m[1]));
  for (let i = 1; i < nums.length; i++) {
    if (nums[i] !== nums[i - 1] + 1) {
      warn(`${rel}: 编号不连续（${nums[i - 1]} → ${nums[i]}）`);
      break;
    }
  }
}

/* ---------------- 4. 内部链接 ---------------- */

const allMd = [...caseFiles, ...principleFiles];
const knownCaseSlugs = new Set(caseSlugs.keys());
const knownPrincipleIds = new Set(principleIds);
for (const f of allMd) {
  const text = readFileSync(f, 'utf8');
  const re = /\]\((\/(?:cases|principles)\/[^)#]+)/g;
  let m;
  while ((m = re.exec(text))) {
    const seg = m[1].split('/').filter(Boolean);
    if (seg[0] === 'cases' && !knownCaseSlugs.has(seg[1])) err(`${f}: 失效链接 ${m[1]}`);
    if (seg[0] === 'principles' && !knownPrincipleIds.has(seg[1])) err(`${f}: 失效链接 ${m[1]}`);
  }
}

/* ---------------- 4b. 工具页（04-notes） ---------------- */

const noteFiles = [...gitFiles('04-notes/*.md'), ...gitFiles('02-playbook/*.md')];
for (const f of noteFiles) {
  const text = readFileSync(f, 'utf8');
  const fm = frontmatter(text);
  if (!fm || !fm.title) err(`${f}: 缺少 frontmatter.title`);
  if (text.split('\n').length < 20) warn(`${f}: 内容偏短`);
}

/* ---------------- 5. 站点文件 ---------------- */

for (const p of ['src/content.config.ts', 'src/pages/index.astro', 'astro.config.mjs']) {
  if (!existsSync(p)) err(`缺少站点文件 ${p}`);
}

/* ---------------- 汇总 ---------------- */

const stats = {
  原理: principleFiles.length,
  案例: caseFiles.length,
  题目文件: questionFiles.length,
  题型: TYPES.map((t) => `${t}=${[...caseIds.keys()].length ? '' : ''}${caseFiles.filter((f) => f.startsWith(`01-cases/${t}/`)).length}`).join(' '),
};

console.log('内容规模:', JSON.stringify(stats, null, 0).replace(/"/g, ''));
if (warnings.length) {
  console.log(`\n⚠ ${warnings.length} 条警告`);
  for (const w of warnings) console.log('  ' + w);
}
if (errors.length) {
  console.log(`\n✗ ${errors.length} 条错误`);
  for (const e of errors) console.log('  ' + e);
}

const failed = errors.length > 0 || (STRICT && warnings.length > 0);
console.log(
  failed ? `\n内容校验失败（错误 ${errors.length} / 警告 ${warnings.length}）` : '\n✓ 内容校验通过',
);
process.exit(failed ? 1 : 0);
