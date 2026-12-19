#!/usr/bin/env node
/**
 * 把正文里的「同 001」「见 026」「原理 16」这类纯文本引用，改写成真链接。
 *
 * 为什么在「源码层」改而不是构建时插件改：
 *   Markdown 是唯一真实源，源码里的链接在 Gitee 预览、编辑器、任何渲染器里都有效；
 *   构建时改写只在这个站点里有意义。
 *
 * 用法：
 *   node scripts/linkify.mjs          # 改写（幂等，已链接的不会再改）
 *   node scripts/linkify.mjs --dry    # 只看会改什么
 *   node scripts/linkify.mjs --check  # 只校验现有链接是否有效（CI 用）
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { globSync } from 'node:fs';
import { execSync } from 'node:child_process';

const DRY = process.argv.includes('--dry');
const CHECK = process.argv.includes('--check');

/* ---------- 1. 建立 id/序号 -> slug 的映射 ---------- */

function frontmatter(text) {
  const m = text.match(/^---\n([\s\S]*?)\n---/);
  if (!m) return {};
  const out = {};
  for (const line of m[1].split('\n')) {
    const kv = line.match(/^(\w+):\s*(.*)$/);
    if (!kv) continue;
    let v = kv[2].trim();
    if (v.startsWith('"') && v.endsWith('"')) v = v.slice(1, -1);
    out[kv[1]] = v;
  }
  return out;
}

// `-z` + core.quotepath=false：避免中文文件名被 git 转义（CI 上默认行为），否则会 ENOENT
const files = execSync(
  'git -c core.quotepath=false ls-files -z "01-cases/**/README.md" "00-principles/*.md" "04-notes/*.md" "02-playbook/*.md"',
  { encoding: 'utf8' },
)
  .split('\0')
  .filter(Boolean);

const caseById = new Map(); // "001" -> slug
const principleByNo = new Map(); // "16" -> id
const principleById = new Map(); // "request-chain" -> order

for (const f of files) {
  const fm = frontmatter(readFileSync(f, 'utf8'));
  if (f.startsWith('01-cases/') && fm.slug && fm.id) {
    caseById.set(fm.id, fm.slug);
  }
  if (f.startsWith('00-principles/') && fm.id && fm.order) {
    principleByNo.set(String(fm.order), fm.id);
    principleById.set(fm.id, String(fm.order));
  }
}

/* ---------- 2. 改写规则 ---------- */

// 「同 001」/「见 026」/「参 019」：不区分前后字符，但不能已经是链接
const CASE_REF = /(?<![\[\w])(同|见|参)\s(0\d{2})(?![0-9\]])/g;
// 「原理 16」/「原理 05」：只在没有前置「-」「/」时替换（避开 `05-幂等` 这类文件名）
const PRINCIPLE_REF = /(?<![\[\/`\w-])(原理)\s(\d{1,2})(?![0-9\-])/g;

/** 只在正文行上做替换：跳过标题行（避免把 H1「原理 01」变成自链接）与代码块 */
function mapBodyLines(text, fn) {
  let inFence = false;
  return text
    .split('\n')
    .map((line) => {
      if (/^```/.test(line.trim())) {
        inFence = !inFence;
        return line;
      }
      if (inFence || /^#{1,6}\s/.test(line)) return line;
      return fn(line);
    })
    .join('\n');
}

function replaceCaseRefs(text) {
  return mapBodyLines(text, (line) => line.replace(CASE_REF, (whole, verb, id) => {
    const slug = caseById.get(id);
    if (!slug) return whole;
    return `[${verb} ${id}](/cases/${slug})`;
  }));
}

function replacePrincipleRefs(text) {
  return mapBodyLines(text, (line) => line.replace(PRINCIPLE_REF, (whole, word, no) => {
    const id = principleByNo.get(String(Number(no)));
    if (!id) return whole;
    return `[${word} ${Number(no)}](/principles/${id})`;
  }));
}

/* ---------- 3. 校验现有链接 ---------- */

function checkLinks(file, text) {
  const bad = [];
  const re = /\]\((\/(?:cases|principles)\/[^)#]+)(#[^)]*)?\)/g;
  let m;
  while ((m = re.exec(text))) {
    const path = m[1];
    const seg = path.split('/').filter(Boolean); // ['cases','seckill']
    if (seg[0] === 'cases' && !caseById.has([...caseById.entries()].find(([, s]) => s === seg[1])?.[0])) {
      // slug 反查
      const known = [...caseById.values()].includes(seg[1]);
      if (!known) bad.push(path);
    }
    if (seg[0] === 'principles' && !principleById.has(seg[1])) bad.push(path);
  }
  return bad;
}

/* ---------- 4. 主流程 ---------- */

if (CHECK) {
  let bad = 0;
  for (const f of files) {
    const bads = checkLinks(f, readFileSync(f, 'utf8'));
    if (bads.length) {
      bad += bads.length;
      console.error(`✗ ${f}`);
      for (const p of new Set(bads)) console.error(`   失效链接: ${p}`);
    }
  }
  console.log(bad === 0 ? `✓ 全部内部链接有效（检查 ${files.length} 个文件）` : `✗ 共 ${bad} 条失效链接`);
  process.exit(bad === 0 ? 0 : 1);
}

let changed = 0;
const report = [];
for (const f of files) {
  const src = readFileSync(f, 'utf8');
  const next = replacePrincipleRefs(replaceCaseRefs(src));
  if (next !== src) {
    changed += 1;
    const before = (src.match(CASE_REF) || []).length + (src.match(PRINCIPLE_REF) || []).length;
    report.push(`  ${f}  (+${before} 处)`);
    if (!DRY) writeFileSync(f, next);
  }
}

console.log(
  `${DRY ? '[dry] 将' : '已'}改写 ${changed} 个文件` +
    (report.length ? `\n${report.slice(0, 12).join('\n')}${report.length > 12 ? `\n  …还有 ${report.length - 12} 个` : ''}` : ''),
);
